import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyPartMoves, type ToolRun } from '../../src/main/maker/partEdits'
import { emptyDecisions, parseDecisions } from '../../src/shared/maker/files'
import { fixProblem } from '../../src/shared/maker/review'

const NOW = '2026-11-18T09:00:00.000Z'
const moves = [{ part: 'head', cells: [[3, 4], [4, 4]] as [number, number][] }, { part: 'weapon', cells: [[9, 9]] as [number, number][] }]

/** A stand-in for the repository's tools: answers by script and records every call in order. */
function tools(answers: Partial<Record<string, { code: number | null; stdout?: string; stderr?: string }>>): { run: ToolRun; calls: string[][] } {
  const calls: string[][] = []
  const run: ToolRun = async (script, args) => {
    calls.push([script, ...args])
    const answer = answers[`${script} ${args[0] === undefined ? '' : args.find((a) => !a.startsWith('/')) ?? ''}`.trim()] ?? answers[script] ?? { code: 0 }
    return { code: answer.code, stdout: answer.stdout ?? '', stderr: answer.stderr ?? '' }
  }
  return { run, calls }
}

describe('부위 고치기 applied by the app (partEdits.ts)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-part-edits-'))
  mkdirSync(join(dir, '06-parts', 'review'), { recursive: true })
  writeFileSync(join(dir, '06-parts', 'recompose.png'), '')
  writeFileSync(join(dir, '06-parts', 'hero.aseprite'), '')

  it('runs the agent\'s own steps in its order and records the moves in the review check', async () => {
    const { run, calls } = tools({ 'status.py prepare': { code: 0, stdout: JSON.stringify({ next: '06-parts', stop: null }) } })
    expect(await applyPartMoves(dir, 'hero', moves, run)).toEqual({ ok: true })
    expect(calls.map((c) => c.slice(0, 2))).toEqual([['status.py', 'prepare'], ['status.py', 'start'], ['split.py', dir], ['status.py', 'finish']])
    expect(calls[2]).toEqual(['split.py', dir, '--recut'])
    const finish = calls[3]
    expect(finish.slice(2, 5)).toEqual([dir, '06-parts', 'needs_review'])
    // Only the outputs that exist are listed.
    expect(finish).toContain('06-parts/recompose.png')
    expect(finish).toContain('06-parts/hero.aseprite')
    expect(finish).not.toContain('06-parts/review/stand-4x.png')
    expect(finish.at(-1)).toBe('앱의 부위 고치기로 바로 적용: head 2칸, weapon 1칸')
  })

  it('finishes with failing picture checks shown (split exit 1), but stops on a crash or a prepare that does not reach 부위', async () => {
    const shown = tools({ 'status.py prepare': { code: 0, stdout: JSON.stringify({ next: '06-parts' }) }, 'split.py': { code: 1 } })
    expect(await applyPartMoves(dir, 'hero', moves, shown.run)).toEqual({ ok: true })
    const crashed = tools({ 'status.py prepare': { code: 0, stdout: JSON.stringify({ next: '06-parts' }) }, 'split.py': { code: 2, stderr: 'Traceback\nValueError: bad rig' } })
    const result = await applyPartMoves(dir, 'hero', moves, crashed.run)
    expect(result.ok ? '' : result.problems[0].message).toContain('ValueError: bad rig')
    expect(crashed.calls.at(-1)?.slice(0, 4)).toEqual(['status.py', 'finish', dir, '06-parts'])
    expect(crashed.calls.at(-1)?.[4]).toBe('failed')
    const stopped = tools({ 'status.py prepare': { code: 0, stdout: JSON.stringify({ next: null, stop: '입력이 바뀌었습니다.' }) } })
    const refused = await applyPartMoves(dir, 'hero', moves, stopped.run)
    expect(refused.ok ? '' : refused.problems[0].message).toBe('입력이 바뀌었습니다.')
    expect(stopped.calls).toHaveLength(1)
  })

  it('reads several parts in one 06 fix, the old single part too, and checks every part and cell', () => {
    const fix = (edits: unknown) => ({ id: 'd1', step: '06-parts', kind: 'fix', edits, reason: null, choice: null, at: NOW })
    const parse = (edits: unknown) => parseDecisions({ ...emptyDecisions('hero'), decisions: [fix(edits)] }).ok
    expect(parse({ moves })).toBe(true)
    expect(parse({ cells: [[1, 1]], part: 'head' })).toBe(true)
    for (const bad of [{ moves: [] }, { moves: [{ part: 'head', cells: [] }] }, { moves: [{ part: '', cells: [[1, 1]] }] }, { moves, cells: [[1, 1]] }, { moves: [{ ...moves[0], extra: 1 }] }]) expect(parse(bad)).toBe(false)
    expect(fixProblem({ moves }, [16, 16], [], ['head', 'weapon'])).toBeNull()
    expect(fixProblem({ moves }, [16, 16], [], ['head'])).toBe('목록에서 부위를 골라 주세요.')
    expect(fixProblem({ moves: [{ part: 'head', cells: [[16, 0]] }] }, [16, 16], [], ['head'])).toBe('그림 안의 칸을 칠해 주세요.')
  })
})
