import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseDecisions } from '../../src/shared/maker/files'
import { fixProblem } from '../../src/shared/maker/review'

const NOW = '2026-11-18T09:00:00.000Z'
const moves = [{ part: 'head', cells: [[3, 4], [4, 4]] as [number, number][] }, { part: 'weapon', cells: [[9, 9]] as [number, number][] }]

describe('부위 고치기 applied by the app (partEdits.ts)', () => {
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
