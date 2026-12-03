import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { deliveryOf } from '../../shared/arena'
import { canonical, parseSkill, PLAY_ID, skillDefinition } from '../../shared/playAssets'
import type { SkillLookInput, SkillLookReport, SkillLookResult } from '../../shared/skillAgentTools'
import { runReview, type Reviewer } from '../agents/review'
import { providerOf } from '../agents/providers'
import { AGENT_IDS, REVIEW_AGENTS } from '../../shared/agents'
import { assetFile } from '../assets/transfer'
import { agentSettings } from '../config'
import { workbenchDir, writeJsonAtomic } from '../workbench'
import { within } from '../infra/pathGuard'

const deliveries = ['melee', 'dash', 'projectile', 'area', 'unknown'] as const
const agent = z.enum(AGENT_IDS)
const capture = z.object({
  timeMs: z.number().int().min(0).max(15000),
  frame: z.number().int().min(0).max(255).nullable(),
  image: z.string().max(1_500_000).regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/)
})
const captures = z.array(capture).min(2).max(8)
const answer = z.object({ description: z.string().trim().min(1).max(800), delivery: z.enum(deliveries), shot: z.number().int().min(1).max(8).nullable() })
const match = z.enum(['same', 'different', 'unclear'])
const reportSchema = z.object({
  at: z.iso.datetime(), reviewer: z.enum(REVIEW_AGENTS), basis: z.string(), read: answer, captures,
  comparison: z.object({ delivery: match, timing: match }),
  expected: z.object({ description: z.string(), delivery: z.enum(deliveries), frame: z.number().int() })
})

function pathFor(game: string, skill: string): string {
  if (!PLAY_ID.test(skill)) throw new Error('스킬 ID를 확인해 주세요.')
  const file = join(workbenchDir(game), 'skill-look', skill + '.json')
  let parent = dirname(file)
  while (!existsSync(parent)) parent = dirname(parent)
  if (!within(realpathSync(parent), realpathSync(game))) throw new Error('게임 폴더 안에 판독을 저장할 수 있습니다.')
  return file
}

export function readSkillLook(game: string, skill: string): SkillLookReport | null {
  try {
    const file = assetFile(game, pathFor(game, skill))
    if (!file) return null
    const parsed = reportSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    return parsed.success ? parsed.data : null
  } catch { return null }
}

export async function checkSkillLook(game: string, input: SkillLookInput, review: Reviewer = runReview): Promise<SkillLookResult> {
  let dir: string | undefined
  try {
    const parsed = parseSkill(input.skill)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    const skill = parsed.value
    const file = pathFor(game, skill.id)
    const pictures = captures.safeParse(input.captures)
    if (!pictures.success || pictures.data.some(({ timeMs }, i) => i > 0 && timeMs <= pictures.data[i - 1].timeMs)) {
      return { ok: false, message: '시각 순서대로 찍은 맵 재생 PNG 2~8장이 필요합니다.' }
    }
    const author = agent.safeParse(input.author)
    // The first eligible reviewer who did not author the skill reads the pictures.
    const by = author.success ? author.data : agentSettings().defaultAgent
    const reviewer = REVIEW_AGENTS.find((id) => id !== by) ?? REVIEW_AGENTS[0]
    const { model, effort } = providerOf(reviewer).reviewModel
    dir = mkdtempSync(join(tmpdir(), 'workbench-skill-look-'))
    const captureDir = dir
    const files = pictures.data.map(({ image }, i) => {
      const file = join(captureDir, `shot-${i + 1}.png`)
      writeFileSync(file, Buffer.from(image.slice('data:image/png;base64,'.length), 'base64'))
      return file
    })
    const output = await review({ by: reviewer, model, effort, picturesOnly: true, dir, pictures: files,
      prompt: '맵 전투 캡처를 번호순으로 보세요. 보이는 그림만으로 어떤 공격인지, 어느 장에서 처음 맞는지 한국어로 짧게 적으세요. delivery는 직접 때림 melee, 돌진 dash, 날아가는 물체 projectile, 범위에 남는 공격 area, 구별 불가 unknown입니다. shot에는 처음 맞는 그림의 번호(1부터)를 쓰고, 맞는 장면을 알아보기 어려우면 null을 쓰세요. 제공된 그림 외의 파일은 열지 마세요.',
      schema: { type: 'object', additionalProperties: false, required: ['description', 'delivery', 'shot'], properties: {
        description: { type: 'string' }, delivery: { type: 'string', enum: deliveries }, shot: { type: ['integer', 'null'] }
      } } })
    if (output.returncode !== 0) return { ok: false, message: '다른 모델의 판독이 끝나지 않았습니다. 설정에서 실행 계정을 확인해 주세요.' }
    const result = answer.safeParse(JSON.parse(output.text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')))
    if (!result.success || (result.data.shot !== null && result.data.shot > files.length)) {
      return { ok: false, message: '판독 답변에서 공격 방식이나 캡처 번호를 읽지 못했습니다.' }
    }
    const expected = { description: skill.description, delivery: deliveryOf(skill)?.kind ?? 'unknown', frame: skill.hitFrame } as const
    const read = result.data
    const observed = read.shot === null ? undefined : pictures.data[read.shot - 1]
    const report: SkillLookReport = { at: new Date().toISOString(), reviewer, basis: canonical(skillDefinition(input.skill)), expected,
      read, captures: pictures.data, comparison: {
        delivery: read.delivery === 'unknown' || expected.delivery === 'unknown' ? 'unclear' : read.delivery === expected.delivery ? 'same' : 'different',
        timing: !observed ? 'unclear' : observed.frame === expected.frame ? 'same' : 'different'
      } }
    pathFor(game, skill.id)
    writeJsonAtomic(file, report)
    return { ok: true, report }
  } catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) } }
  finally { if (dir) rmSync(dir, { recursive: true, force: true }) }
}
