import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { PartMoveChange, PartMoveResult, PartReviewSnapshot } from '../../shared/contracts/maker'
import { partEditOf, type PartEdit } from '../../shared/maker/stages'
import { isFixEdits, type Decision, type PartMove } from '../../shared/maker/files'
import type { MakerActionResult } from '../../shared/types'
import { isRecord } from '../../shared/validators'
import type { MakeAssetRepo } from './ports'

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
type PartMoveRefusal = Extract<MakerActionResult, { ok: false }>
type PartFixRecords = Pick<MakeAssetRepo, 'readStatus' | 'readDecisions' | 'writeDecisions'>
export const partMoveRefusal = (message: string): PartMoveRefusal => ({ ok: false, problems: [{ field: 'parts', message }] })

/** Whether a failed 06 can be fixed in the parts screen now, by the screen's own reading (null on any other step). */
export function failedPartEdit(dir: string, char: string, step: { id: string; state: string; attempt: number } | undefined): PartEdit {
  if (step?.id !== partsStep || step.state !== 'failed') return null
  try { return partEditOf(readPartReview(dir, char, step.attempt)) } catch { return null }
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
  const crumbs = Array.isArray(review) ? review.find((check) => isRecord(check) && check.id === 'crumbs') : undefined
  for (const file of ['spec.json', 'skeleton.json', '04-touch/base.png', '04-touch/base.aseprite', '04-touch/touch.json', '05-joints/fit.json', '06-parts/edits.json']) {
    if (existsSync(join(dir, file))) read(file)
  }
  const aseprite = join(partsStep, `${char}.aseprite`)
  const record = join(partsStep, 'aseprite-sha256.json')
  const saved = existsSync(join(dir, aseprite)) ? createHash('sha256').update(read(aseprite)).digest('hex') : null
  const receipt = existsSync(join(dir, record)) ? json(record) : undefined
  const changed = receipt !== undefined && (!isRecord(receipt) || receipt.sha256 !== saved)
  const hasClusters = isRecord(crumbs) && Array.isArray(crumbs.clusters)
  const canPrepare = saved !== null && Array.isArray(review) && (receipt === undefined || !hasClusters)
  if (canPrepare) {
    for (const name of Object.keys(parts)) {
      const layer = join(partsStep, 'layers', `${name}.png`)
      if (existsSync(join(dir, layer))) read(layer)
    }
  }
  const problem = saved === null ? '부위 Aseprite 파일을 읽을 수 없습니다.'
    : canPrepare ? '칸을 고치려면 이 시도를 먼저 준비하세요.'
      : changed ? 'Aseprite에서 고친 내용이 있어 칸 옮기기를 막았습니다'
        : !hasClusters || receipt === undefined ? '부위 검사 기록을 읽을 수 없습니다.' : null
  return { basis: { attempt, fingerprint: hash.digest('hex') }, rig, parts, checks: review, problem, canPrepare }
}

export async function preparePartReview(dir: string, run: ToolRun, validate: () => string | null): Promise<MakerActionResult> {
  const scratch = mkdtempSync(join(dir, '.parts-'))
  try {
    const staging = join(scratch, 'staged')
    const result = await run('split.py', [dir, '--prepare-part-review', '--staging', staging])
    if (result.code !== 0) return partMoveRefusal(lastLine(result) || '이 시도의 부위 그림을 준비하지 못했습니다.')
    const problem = validate()
    if (problem !== null) return partMoveRefusal(problem)
    for (const file of ['checks.json', 'aseprite-sha256.json']) renameSync(join(staging, file), join(dir, partsStep, file))
    return { ok: true }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function isMoveChange(value: unknown): value is PartMoveChange {
  if (!isRecord(value)) return false
  const { cell, from, to, cleared, overwritten } = value
  return Array.isArray(cell) && cell.length === 2 && cell.every(Number.isSafeInteger)
    && (from === null || typeof from === 'string') && typeof to === 'string'
    && Array.isArray(cleared) && cleared.every((part) => typeof part === 'string')
    && (overwritten === null || (isRecord(overwritten) && typeof overwritten.before === 'string' && typeof overwritten.after === 'string'))
}

export async function previewPartMoves(dir: string, moves: readonly PartMove[], run: ToolRun, validate: () => string | null): Promise<PartMoveResult> {
  const scratch = mkdtempSync(join(tmpdir(), 'wb-part-moves-'))
  try {
    const input = join(scratch, 'moves.json')
    writeFileSync(input, JSON.stringify(moves))
    const result = await run('split.py', [dir, '--move-cells', input, '--move-mode', 'preview'])
    if (result.code !== 0) return partMoveRefusal(lastLine(result) || '함께 정리할 칸을 미리 보지 못했습니다.')
    const preview: unknown = JSON.parse(result.stdout)
    if (!isRecord(preview) || !Array.isArray(preview.changes) || !preview.changes.every(isMoveChange)) {
      return partMoveRefusal('함께 정리할 칸을 읽지 못했습니다.')
    }
    const problem = validate()
    return problem === null ? { ok: true, changes: preview.changes } : partMoveRefusal(problem)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function partFixFailure(records: PartFixRecords, char: string, live: string, attempt: number, decision: Decision,
  expectedEdits: unknown[], message: string): PartMoveRefusal {
  let guidance = '고친 칸 결정은 되돌리지 않았으니 같은 칸을 다시 적용하기 전에 부위 단계의 상태를 확인하세요.'
  try {
    const status = records.readStatus(char)
    const handled = status && Object.values(status.steps).some((step) => step.handled.includes(decision.id))
    const archived = lstatSync(join(live, `_attempt-${attempt}`), { throwIfNoEntry: false }) !== undefined
    if (archived) {
      guidance = '이전 시도의 보관이 시작됐으니 같은 칸을 다시 적용하기 전에 부위 단계의 상태를 확인하세요.'
      if (handled && isDeepStrictEqual(readJson(join(live, 'edits.json')), expectedEdits)) {
        guidance = '이전 시도는 보관했고 고친 칸은 기록했으니 같은 칸을 다시 적용하지 말고 부위 단계를 다시 실행하세요.'
      }
    } else if (handled) {
      guidance = '고친 칸 결정이 제작 기록에서 처리됐으니 같은 칸을 다시 적용하기 전에 부위 단계의 상태를 확인하세요.'
    } else if (status) {
      const current = records.readDecisions(char)
      // prepare can start archiving before it records the decision in status.json.
      if (isDeepStrictEqual(current.decisions.at(-1), decision)) {
        records.writeDecisions(char, { ...current, decisions: current.decisions.slice(0, -1) })
        return partMoveRefusal(`${message} 고친 칸 결정을 되돌렸으니 다시 적용할 수 있습니다.`)
      }
    }
  } catch { /* Keep the saved decision if its progress cannot be verified or rollback fails. */ }
  return { ok: false, problems: [{ field: 'parts-retry', message: `${message} ${guidance}` }] }
}

/** Check a scratch cut before saving the fix. Only prepare may archive the old 06 files. */
export async function applyPartMoves(dir: string, char: string, attempt: number, moves: readonly PartMove[], run: ToolRun,
  records: PartFixRecords, saveFix: (moves: PartMove[]) => PartMoveRefusal | { ok: true; decision: Decision },
  includeExtra = false): Promise<MakerActionResult> {
  const fail = partMoveRefusal
  const live = join(dir, partsStep)
  let applyFailed: ((message: string) => PartMoveRefusal) | undefined
  const scratch = mkdtempSync(join(dir, '.parts-'))
  try {
    const input = join(scratch, 'moves.json')
    const staging = join(scratch, 'staged')
    writeFileSync(input, JSON.stringify(moves))
    const cut = await run('split.py', [dir, '--move-cells', input, '--staging', staging, ...(includeExtra ? ['--move-mode', 'together'] : [])])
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
    const editFile = join(live, 'edits.json')
    const before = existsSync(editFile) ? readJson(editFile) : []
    const after = readJson(join(staging, 'edits.json'))
    const rig = readJson(join(staging, 'rig.json'))
    if (!Array.isArray(before) || !Array.isArray(after) || !isRecord(rig)
      || !isDeepStrictEqual(after.slice(0, before.length), before) || !isDeepStrictEqual(rig.edits, after)) {
      return fail('부위 고침 기록을 읽지 못했습니다.')
    }
    const edits: unknown = { moves: after.slice(before.length) }
    if (!isFixEdits(partsStep, edits) || !('moves' in edits) || edits.moves.length !== moves.length
      || !moves.every((move, i) => {
        const applied = edits.moves[i]
        return applied.part === move.part && applied.eraseHidden === move.eraseHidden
          && isDeepStrictEqual(applied.cells.slice(0, move.cells.length), move.cells)
      })) {
      return fail('부위 고침 기록을 읽지 못했습니다.')
    }
    const saved = saveFix(edits.moves)
    if (!saved.ok) return saved

    applyFailed = (message) => partFixFailure(records, char, live, attempt, saved.decision, after, message)
    const prepared = await run('status.py', ['prepare', dir])
    if (prepared.code !== 0) return applyFailed(lastLine(prepared) || '제작 기록을 정리하지 못했습니다.')
    const next: unknown = JSON.parse(prepared.stdout)
    if (!isRecord(next) || next.next !== partsStep) {
      return applyFailed(isRecord(next) && typeof next.stop === 'string' && next.stop ? next.stop : '부위 단계를 다시 시작할 수 없습니다.')
    }
    if (next.attempt !== attempt + 1 || !Array.isArray(next.handled) || !next.handled.includes(saved.decision.id)) {
      return applyFailed('고친 칸을 반영할 새 부위 시도를 확인하지 못했습니다.')
    }

    const files = readdirSync(staging)
    const occupied = new Set(readdirSync(live))
    for (const name of files) {
      if (!occupied.has(name)) continue
      if (name === 'edits.json' && isDeepStrictEqual(readJson(join(staging, name)), readJson(join(live, name)))) continue
      return applyFailed('부위 작업 폴더에 새 파일이 생겼습니다.')
    }
    for (const name of files) {
      if (!occupied.has(name)) renameSync(join(staging, name), join(live, name))
    }
    const outputs = [...OUTPUTS, [`${partsStep}/${char}.aseprite`, 'Aseprite 파일'] as const].filter(([file]) => existsSync(join(dir, file)))
    const chosen = moves.reduce((sum, m) => sum + m.cells.length, 0)
    const extra = edits.moves.reduce((sum, m) => sum + m.cells.length, 0) - chosen
    const notice = `고른 칸 ${chosen}칸, 함께 정리한 칸 ${extra}칸`
    const moved = edits.moves.map((m) => `${m.part} ${m.cells.length}칸${m.eraseHidden ? ' 가려진 부스러기 지움' : ''}`).join(', ')
    const state = crumbs.ok ? 'needs_review' : 'failed'
    const finished = await run('status.py', ['finish', dir, partsStep, state, ...outputs.flatMap(([file, label]) => ['--output', file, label]),
      '--checks', join(live, 'checks.json'), '--check', 'review', 'ok', `앱의 부위 고치기로 바로 적용: ${moved} · ${notice}`,
      ...(state === 'failed' && typeof crumbs.detail === 'string' ? ['--message', crumbs.detail] : [])])
    if (finished.code !== 0) return applyFailed(lastLine(finished) || '부위 결과를 기록하지 못했습니다.')
    return { ok: true, notice }
  } catch (error) {
    if (!applyFailed) throw error
    return applyFailed('부위 결과를 적용하지 못했습니다.')
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
