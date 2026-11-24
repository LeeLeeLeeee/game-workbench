import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SCENE, type CombatRunInput, type CombatView } from '../../shared/combat'
import type { SkillAgentReport } from '../../shared/gymAgent'
import { bundleOf, canonical, parseSkill } from '../../shared/playAssets'
import type { ActionResult } from '../../shared/types'
import { listPlayAssets } from '../assets/playAssets'
import { writeJsonAtomic } from '../workbench'
import { sha256 } from './arenaRuntime'
import { CheckConflict, skillChecksDir, writeSkillChecks } from './checks'
import { proposeCombatCases, runCombat } from './combat'
import { parseSkillCases, readSkillCases } from './combatCases'
import type { GymGame } from './service'

function skillFile(game: string, id: string) {
  const dir = skillChecksDir(game, id)
  if (!dir) throw new Error('저장된 스킬을 찾을 수 없습니다.')
  const file = join(dir, 'skill.json')
  if (!existsSync(file) || !lstatSync(file).isFile()) throw new Error('저장된 스킬을 찾을 수 없습니다.')
  return { dir, file }
}

function skillInput(game: string, id: string, target: string) {
  const { dir, file } = skillFile(game, id)
  const bytes = readFileSync(file)
  const skill = parseSkill(JSON.parse(bytes.toString('utf8')))
  if (!skill.ok) throw new Error(skill.problems.join(' · '))
  if (skill.value.id !== id) throw new Error('스킬 파일과 폴더의 ID가 다릅니다.')
  const effects = new Map(listPlayAssets(game).effects.flatMap((row) => row.effect ? [[row.id, row.effect]] : []))
  const input: CombatRunInput = { bundle: bundleOf(skill.value, effects), scene: DEFAULT_SCENE, target }
  return { dir, input, skillSha256: sha256(bytes) }
}

function reportPath(game: string, id: string): string {
  return join(game, '.workbench', 'combat-runs', `agent-${id}.json`)
}

export function readSkillAgentReport(game: string, id: string): SkillAgentReport | null {
  try {
    const { file } = skillFile(game, id)
    const path = reportPath(game, id)
    if (!lstatSync(path).isFile()) return null
    const report = JSON.parse(readFileSync(path, 'utf8')) as SkillAgentReport
    if (report.skillId !== id || !Array.isArray(report.results)) return null
    report.checks = parseSkillCases(report.checks)
    return { ...report, outdated: report.outdated || sha256(readFileSync(file)) !== report.skillSha256 }
  } catch {
    return null
  }
}

export function proposeSkillCases(game: GymGame, args: { skillId: string; targetAsset: string; view?: CombatView; intent?: string }) {
  const { skillId, targetAsset, view, intent } = args
  const { skillSha256, input } = skillInput(game.path, skillId, targetAsset)
  const checks = proposeCombatCases({ ...game, view: view ?? game.view }, input, intent ?? '')
  const proposal = { skillId, skillSha256, checks, notApplicable: checks.unavailable ?? [] }
  writeJsonAtomic(reportPath(game.path, skillId), { ...proposal, intent, results: [], mutations: [], outdated: false } satisfies SkillAgentReport)
  return proposal
}

export async function runSkillCases(game: GymGame, repo: string, args: {
  skillId: string; caseIds?: string[]; scope?: 'skill' | 'common' | 'both'; checks?: unknown; targetAsset?: string
}) {
  const { skillId, caseIds, targetAsset, scope = 'skill' } = args
  const { dir, input, skillSha256 } = skillInput(game.path, skillId, targetAsset ?? '')
  const explicit = args.checks === undefined ? undefined : parseSkillCases(args.checks)
  const saved = scope === 'common' || explicit ? null : readSkillCases(join(dir, 'checks.json'))
  if (scope !== 'common' && !explicit && !saved && !targetAsset) throw new Error('기본 배치를 만들 피격자 에셋(targetAsset)을 고르세요.')
  const checks = scope === 'common' ? undefined : explicit ?? saved ?? proposeCombatCases(game, input)
  const previous = readSkillAgentReport(game.path, skillId)
  const report = await runCombat(game, repo, input, undefined, { scope, caseIds, checks, mutations: true })
  if (!report.ok) throw new Error(report.message)
  if (checks) {
    const current = readSkillAgentReport(game.path, skillId)
    // A proposal written while Godot was running belongs to the next run.
    if (canonical(current?.checks ?? null) === canonical(previous?.checks ?? null)) {
      const sameProposal = previous?.skillSha256 === skillSha256 && canonical(previous.checks.cases) === canonical(checks.cases)
      const mutationResults = report.checks.filter((row) => row.scope === 'skill')
      const results = caseIds && sameProposal
        ? [...previous.results.filter((row) => !mutationResults.some((fresh) => fresh.caseId === row.caseId)), ...mutationResults] : mutationResults
      writeJsonAtomic(reportPath(game.path, skillId), {
        skillId, skillSha256, checks: { ...checks, createdAt: checks.createdAt ?? new Date().toISOString() },
        notApplicable: checks.unavailable ?? [], intent: sameProposal ? previous.intent : undefined,
        results, mutations: report.mutations, outdated: report.outdated ?? false
      } satisfies SkillAgentReport)
    }
  }
  return { runId: report.runId, dir: report.dir, passed: report.passed, results: report.checks, mutations: report.mutations, outdated: report.outdated }
}

export function adoptSkillCase(game: string, id: string, caseId: unknown, hash: unknown, proposedAt: unknown): ActionResult {
  try {
    const report = readSkillAgentReport(game, id)
    if (!report || report.outdated || report.skillSha256 !== hash || report.checks.createdAt !== proposedAt) throw new CheckConflict('스킬 또는 에이전트 제안이 바뀌었습니다. 검사 보기를 다시 여세요.')
    const entry = report.checks.cases.find((row) => row.id === caseId)
    if (!entry) throw new Error('제안에서 검사 상황을 찾을 수 없습니다.')
    const file = join(skillFile(game, id).dir, 'checks.json')
    const saved = readSkillCases(file)
    const defaults = new Set(['inside', 'outside', 'wall', 'empty'])
    const source = saved ?? {
      ...report.checks,
      cases: report.checks.cases.filter((row) => defaults.has(row.id)),
      unavailable: report.checks.unavailable?.filter((row) => defaults.has(row.id))
    }
    const contents = (row: typeof entry) => canonical({ ...row, id: '' })
    if (source.cases.some((row) => contents(row) === contents(entry)) && saved) return { ok: true }
    const ids = new Set([...source.cases, ...(source.unavailable ?? [])].map((row) => row.id))
    let newId = entry.id
    for (let n = 2; ids.has(newId); n++) newId = `${entry.id}-${n}`
    const cases = source.cases.some((row) => contents(row) === contents(entry)) ? source.cases : [...source.cases, { ...entry, id: newId }]
    writeSkillChecks(game, id, { ...source, cases }, saved ? sha256(readFileSync(file)) : report.skillSha256)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
