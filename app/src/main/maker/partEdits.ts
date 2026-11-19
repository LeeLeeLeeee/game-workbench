import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { PartMove } from '../../shared/maker/files'
import type { MakerActionResult } from '../../shared/types'

/** One run of a repository tool (`tools/make/<script>`): its exit code (null when it could not run) and its output. */
export type ToolRun = (script: string, args: string[]) => Promise<{ code: number | null; stdout: string; stderr: string }>

/** The 06 pictures the agent's finish lists (06-parts.md step 7), relative to the asset folder. */
const OUTPUTS: readonly [string, string][] = [
  ['06-parts/recompose.png', '다시 합친 그림'], ['06-parts/review/joints-4x.png', '그림에 맞춘 관절'], ['06-parts/review/parts-sheet.png', '부위 하나씩'],
  ['06-parts/review/order.png', '겹침 순서'], ['06-parts/review/misassigned-4x.png', '잘못 배정 의심'], ['06-parts/review/stand-4x.png', '기본 자세 변환 점검']
]

const lastLine = (r: { stdout: string; stderr: string }): string => (r.stderr.trim() || r.stdout.trim()).split('\n').at(-1) ?? ''

/**
 * 부위 고치기 (2026-11-18): handing cells to other parts needs no judgement, so after the move fix is saved the app applies
 * it with the agent's own tools, in the agent's order (06-parts.md): prepare (archives 06 and carries the moves into
 * edits.json), start, split.py --recut, then finish needs_review with the cut's checks. It takes seconds, not a run.
 * A failure leaves the saved decision for the agent.
 */
export async function applyPartMoves(dir: string, char: string, moves: readonly PartMove[], run: ToolRun): Promise<MakerActionResult> {
  const fail = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: 'parts', message }] })
  const prepared = await run('status.py', ['prepare', dir])
  if (prepared.code !== 0) return fail(`제작 기록을 정리하지 못했습니다: ${lastLine(prepared)}`)
  let next: unknown = null
  let stop: unknown = null
  try {
    const out: unknown = JSON.parse(prepared.stdout)
    if (typeof out === 'object' && out !== null) ({ next = null, stop = null } = out as { next?: unknown; stop?: unknown })
  } catch {
    return fail('제작 기록을 읽지 못했습니다.')
  }
  if (next !== '06-parts') return fail(typeof stop === 'string' && stop ? stop : '부위 단계를 다시 시작할 수 없습니다.')
  const started = await run('status.py', ['start', dir, '06-parts'])
  if (started.code !== 0) return fail(`부위 단계를 시작하지 못했습니다: ${lastLine(started)}`)
  // 0 = every check holds, 1 = a picture check failed (recorded in checks.json and shown); anything else is a crash.
  const cut = await run('split.py', [dir, '--recut'])
  if (cut.code !== 0 && cut.code !== 1) {
    await run('status.py', ['finish', dir, '06-parts', 'failed', '--message', `부위를 다시 자르지 못했습니다: ${lastLine(cut)}`])
    return fail(`부위를 다시 자르지 못했습니다: ${lastLine(cut)}`)
  }
  const outputs = [...OUTPUTS, [`06-parts/${char}.aseprite`, 'Aseprite 파일'] as const].filter(([file]) => existsSync(join(dir, file)))
  const moved = moves.map((m) => `${m.part} ${m.cells.length}칸`).join(', ')
  const finished = await run('status.py', ['finish', dir, '06-parts', 'needs_review', ...outputs.flatMap(([file, label]) => ['--output', file, label]),
    '--checks', join(dir, '06-parts', 'checks.json'), '--check', 'review', 'ok', `앱의 부위 고치기로 바로 적용: ${moved}`])
  if (finished.code !== 0) return fail(`결과를 기록하지 못했습니다: ${lastLine(finished)}`)
  return { ok: true }
}
