import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { PartReviewSnapshot } from '../../shared/contracts/maker'
import type { PartMove } from '../../shared/maker/files'
import type { MakerActionResult } from '../../shared/types'
import { isRecord } from '../../shared/validators'

/** One run of a repository tool (`tools/make/<script>`): its exit code (null when it could not run) and its output. */
export type ToolRun = (script: string, args: string[]) => Promise<{ code: number | null; stdout: string; stderr: string }>

/** The 06 pictures the 06-parts.md finish command lists, relative to the asset folder. */
const OUTPUTS: readonly [string, string][] = [
  ['06-parts/recompose.png', '다시 합친 그림'], ['06-parts/review/joints-4x.png', '그림에 맞춘 관절'], ['06-parts/review/parts-sheet.png', '부위 하나씩'],
  ['06-parts/review/order.png', '겹침 순서'], ['06-parts/review/misassigned-4x.png', '잘못 배정 의심'], ['06-parts/review/stand-4x.png', '기본 자세 변환 점검'],
  ['06-parts/review/whole-4x.png', '부위 하나씩(온전한 모양)'], ['06-parts/review/flex-4x.png', '크게 꺾어 보기']
]

const partsStep = '06-parts'
const lastLine = (r: { stdout: string; stderr: string }): string => (r.stderr.trim() || r.stdout.trim()).split('\n').at(-1) ?? ''
const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))
export const partMoveRefusal = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: 'parts', message }] })

function asepriteProblem(dir: string, char: string): string | null {
  const record = join(dir, partsStep, 'aseprite-sha256.json')
  if (!existsSync(record)) return 'Aseprite 저장 기록이 없어 칸을 옮길 수 없습니다. 다시 요청해 부위를 새로 자르세요.'
  try {
    const receipt = readJson(record)
    const hash = createHash('sha256').update(readFileSync(join(dir, partsStep, `${char}.aseprite`))).digest('hex')
    if (isRecord(receipt) && receipt.sha256 === hash) return null
  } catch { /* Missing, unreadable or changed Aseprite data is unsafe to replace. */ }
  return 'Aseprite에서 고친 내용이 있어 칸 옮기기를 막았습니다'
}

/** The displayed part maps and their fingerprint come from the same reads. */
export function readPartReview(dir: string, char: string, attempt: number): PartReviewSnapshot {
  const hash = createHash('sha256')
  const read = (file: string): Buffer => {
    const bytes = readFileSync(join(dir, file))
    hash.update(JSON.stringify([file, bytes.length])).update(bytes)
    return bytes
  }
  const json = (file: string): unknown => JSON.parse(read(file).toString('utf8'))
  const rig = json(`${partsStep}/rig.json`)
  const parts = Object.fromEntries(readdirSync(join(dir, partsStep, 'parts')).filter((file) => file.endsWith('.json')).sort()
    .map((file) => [file.slice(0, -5), json(`${partsStep}/parts/${file}`)]))
  const checks = join(partsStep, 'checks.json')
  const review = existsSync(join(dir, checks)) ? json(checks) : null
  for (const file of ['spec.json', 'skeleton.json', '04-touch/base.png', '05-joints/fit.json', '06-parts/edits.json',
    '06-parts/aseprite-sha256.json']) {
    if (existsSync(join(dir, file))) read(file)
  }
  return { basis: { attempt, fingerprint: hash.digest('hex') }, rig, parts, checks: review, problem: asepriteProblem(dir, char) }
}

/** Check a scratch cut before saving the fix. Only prepare may archive the old 06 files. */
export async function applyPartMoves(dir: string, char: string, moves: readonly PartMove[], run: ToolRun,
  saveFix: () => MakerActionResult): Promise<MakerActionResult> {
  const fail = partMoveRefusal
  const scratch = mkdtempSync(join(dir, '.parts-'))
  try {
    const input = join(scratch, 'moves.json')
    const staging = join(scratch, 'staged')
    writeFileSync(input, JSON.stringify(moves))
    const cut = await run('split.py', [dir, '--move-cells', input, '--staging', staging])
    const checksFile = join(staging, 'checks.json')
    if ((cut.code !== 0 && cut.code !== 1) || !existsSync(checksFile)) {
      return fail(`부위를 다시 자르지 못했습니다: ${lastLine(cut) || '검사 결과가 없습니다.'}`)
    }
    const checks = readJson(checksFile)
    const check = (id: string) => (Array.isArray(checks) ? checks : []).filter(isRecord).find((item) => item.id === id)
    const crumbs = check('crumbs')
    for (const id of ['recompose', 'aseprite']) {
      const finding = check(id)
      if (finding?.ok !== true) {
        return fail(typeof finding?.detail === 'string' ? finding.detail : '부위 검사 결과를 읽지 못했습니다.')
      }
    }
    if (typeof crumbs?.ok !== 'boolean' || !existsSync(join(staging, `${char}.aseprite`))) {
      return fail('부위 검사 결과를 읽지 못했습니다.')
    }
    const saved = saveFix()
    if (!saved.ok) return saved

    const prepared = await run('status.py', ['prepare', dir])
    if (prepared.code !== 0) return fail(`제작 기록을 정리하지 못했습니다: ${lastLine(prepared)}`)
    const next: unknown = JSON.parse(prepared.stdout)
    if (!isRecord(next) || next.next !== partsStep) {
      return fail(isRecord(next) && typeof next.stop === 'string' && next.stop ? next.stop : '부위 단계를 다시 시작할 수 없습니다.')
    }

    const live = join(dir, partsStep)
    const files = readdirSync(staging)
    const occupied = new Set(readdirSync(live))
    for (const name of files) {
      if (!occupied.has(name)) continue
      if (name === 'edits.json' && isDeepStrictEqual(readJson(join(staging, name)), readJson(join(live, name)))) continue
      return fail('부위 작업 폴더에 새 파일이 생겼습니다. 확인한 뒤 다시 요청하세요.')
    }
    for (const name of files) {
      if (!occupied.has(name)) renameSync(join(staging, name), join(live, name))
    }
    const outputs = [...OUTPUTS, [`${partsStep}/${char}.aseprite`, 'Aseprite 파일'] as const].filter(([file]) => existsSync(join(dir, file)))
    const moved = moves.map((m) => `${m.part} ${m.cells.length}칸`).join(', ')
    const state = crumbs.ok ? 'needs_review' : 'failed'
    const finished = await run('status.py', ['finish', dir, partsStep, state, ...outputs.flatMap(([file, label]) => ['--output', file, label]),
      '--checks', join(live, 'checks.json'), '--check', 'review', 'ok', `앱의 부위 고치기로 바로 적용: ${moved}`,
      ...(state === 'failed' && typeof crumbs.detail === 'string' ? ['--message', crumbs.detail] : [])])
    if (finished.code !== 0) return fail(`결과를 기록하지 못했습니다: ${lastLine(finished)}`)
    return { ok: true }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
