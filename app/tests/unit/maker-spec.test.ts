// CharacterSpec rules: newSpec, setCriteria, sendProblems (architecture §1-4, §6-1).
import { legacyCharacterSpec, legacyStaticSpec } from '../fixtures/maker'
import { describe, expect, it } from 'vitest'
import { parseSpec, type Criteria } from '../../src/shared/maker/files'
import type { Result } from '../../src/shared/maker/result'
import { mustKeepProblem, newSpec, sendProblems, setCriteria, type CharacterSpec } from '../../src/shared/maker/spec'

const AT = '2026-11-03T05:00:00.000Z'

function value<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.value
}

const goblin = (): CharacterSpec => legacyCharacterSpec('goblin_sword', AT, 'small')
const criteria = (patch: Partial<Criteria>): Criteria => ({ ...goblin().criteria, ...patch })

describe('newSpec', () => {
  it.each(['', ' ', '한글', 'two words', 'Goblin', 'g', '_presets', '1goblin', 'goblin-sword', 'a'.repeat(33)])('refuses the name %s', (name) => {
    const r = newSpec(name, { kind: 'map', map: { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '방' } }, AT)
    expect(r.ok ? null : r.problems[0].field).toBe('char')
  })
})

describe('setCriteria', () => {
  it('lowercases colours and trims lists', () => {
    const r = setCriteria(
      goblin(),
      criteria({ palette: { file: null, colors: ['#38323E', ' #505a35'] }, description: ' 고블린 ', equipment: ['칼', ' '], mustKeep: [{ text: ' 송곳니 ', color: ' #505A35' }, { text: ' ', color: null }] })
    )
    expect(r.ok ? r.value.criteria : null).toMatchObject({
      palette: { colors: ['#38323e', '#505a35'] },
      description: '고블린',
      equipment: ['칼'],
      mustKeep: [{ text: '송곳니', color: '#505a35' }]
    })
  })

  it('refuses a 꼭 남길 디테일 colour that is not #rrggbb', () => {
    const bad = setCriteria(goblin(), criteria({ mustKeep: [{ text: 'eyes', color: 'yellow' }] }))
    expect(bad.ok ? [] : bad.problems.map((p) => p.message)).toEqual(['꼭 남길 디테일의 색은 #rrggbb 꼴로 적습니다: yellow'])
  })

  it('refuses one colour, bad colour text and grids outside 16–256', () => {
    const one = setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#000000'] } }))
    expect(one.ok ? [] : one.problems.map((p) => p.message)).toEqual(['팔레트는 2–64색으로 정합니다.'])
    const bad = setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#000000', 'red'] } }))
    expect(bad.ok ? [] : bad.problems.map((p) => p.message)).toEqual(['색은 #rrggbb 꼴로 적습니다: red'])
    const grid = setCriteria(goblin(), criteria({ grid: { cols: 8, rows: 64 } }))
    expect(grid.ok ? [] : grid.problems.map((p) => p.field)).toEqual(['criteria.grid'])
  })

  it('keeps each colour once and counts distinct colours: two unchanged grey swatches are one colour', () => {
    const twice = setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#808080', '#808080'] } }))
    expect(twice.ok ? [] : twice.problems.map((p) => p.message)).toEqual(['팔레트는 2–64색으로 정합니다.'])
    const kept = setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#808080', '#000000', '#808080'] } }))
    expect(kept.ok ? kept.value.criteria.palette.colors : null).toEqual(['#808080', '#000000'])
  })
})

describe('mustKeep with a colour', () => {
  const palette = { file: null, colors: ['#101010', '#e8c45a'] }

  it('reads an old spec\'s plain strings as details without a colour', () => {
    const old = { ...goblin(), criteria: { ...goblin().criteria, mustKeep: ['yellow eyes', { text: 'tusk', color: '#e8c45a' }] } }
    const read = value(parseSpec(old))
    expect(read.criteria.mustKeep).toEqual([{ text: 'yellow eyes', color: null }, { text: 'tusk', color: '#e8c45a' }])
    expect(parseSpec({ ...old, criteria: { ...old.criteria, mustKeep: [{ text: 'eyes' }] } }).ok).toBe(false)
  })

  it('asks a character for at least one detail in a palette colour, and other kinds for none', () => {
    const withKeep = (mustKeep: Criteria['mustKeep']): CharacterSpec => ({ ...goblin(), criteria: { ...goblin().criteria, palette, mustKeep } })
    expect(mustKeepProblem(withKeep([]))?.field).toBe('criteria.mustKeep')
    expect(mustKeepProblem(withKeep([{ text: 'eyes', color: null }]))?.field).toBe('criteria.mustKeep')
    expect(mustKeepProblem(withKeep([{ text: 'eyes', color: '#ff0000' }]))?.field).toBe('criteria.mustKeep')
    expect(mustKeepProblem(withKeep([{ text: 'tusk', color: null }, { text: 'eyes', color: '#e8c45a' }]))).toBeNull()
    const item = value(legacyStaticSpec('red_gem', { kind: 'item', item: { size: 16, held: false } }, AT))
    expect(mustKeepProblem(item)).toBeNull()
  })

  it('blocks sending a detail whose colour left the palette', () => {
    const spec = { ...goblin(), criteria: { ...goblin().criteria, palette, description: '고블린', mustKeep: [{ text: 'eyes', color: '#ff0000' }] } }
    expect(sendProblems(spec).map((p) => p.message)).toEqual(['꼭 남길 디테일 ‘eyes’의 색이 팔레트에 없습니다 (#ff0000). 팔레트 색에서 다시 고르세요.'])
    expect(sendProblems({ ...spec, criteria: { ...spec.criteria, mustKeep: [{ text: 'eyes', color: '#e8c45a' }] } })).toEqual([])
  })
})

describe('sendProblems', () => {
  const filled = (): CharacterSpec =>
    value(setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#000000', '#ffffff'] }, description: '고블린 칼잡이' })))

  it('blocks sending without a description or a palette', () => {
    expect(sendProblems(goblin()).map((p) => p.field)).toEqual(['criteria.description', 'criteria.palette'])
  })

  it('lets a filled spec through', () => {
    expect(sendProblems(filled())).toEqual([])
  })

})
