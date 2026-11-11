// CharacterSpec rules: newSpec, replaceSkeleton, setCriteria, sendProblems (architecture §1-4, §6-1).
import { describe, expect, it } from 'vitest'
import type { Criteria, PresetFile } from '../../src/shared/maker/files'
import type { Result } from '../../src/shared/maker/result'
import { addBone, moveJoint, scaleHeight, type Skeleton } from '../../src/shared/maker/skeleton3d'
import { newSpec, replaceSkeleton, sendProblems, setCriteria, sideOf, type CharacterSpec } from '../../src/shared/maker/spec'
import { generateSkeleton } from '../../src/shared/maker/templates'

const AT = '2026-11-03T05:00:00.000Z'

function value<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.value
}

const goblin = (): CharacterSpec => value(newSpec('goblin_sword', { kind: 'template', template: 'small' }, AT, []))
const criteria = (patch: Partial<Criteria>): Criteria => ({ ...goblin().criteria, ...patch })
const tall = (sk: Skeleton): Skeleton => value(scaleHeight(sk, 56 / 48))
const preset = (skeleton: Skeleton): PresetFile => ({ version: 1, name: 'tall_goblin', label: '키 큰 고블린', skeleton })

describe('newSpec', () => {
  it('starts from a template with the grid at the side canvas', () => {
    const spec = goblin()
    expect(spec.skeleton).toEqual(generateSkeleton('small'))
    expect(spec.criteria.grid).toEqual({ cols: 72, rows: 64 })
    expect(spec.criteria.palette).toEqual({ file: null, colors: [] })
    expect(spec.criteria.artStyle).toBeNull()
  })

  it('starts from 빈 뼈대', () => {
    const spec = value(newSpec('blob', { kind: 'template', template: 'empty' }, AT, []))
    expect([spec.skeleton.bones.length, spec.skeleton.body, spec.criteria.grid]).toEqual([1, 'custom', { cols: 24, rows: 24 }])
  })

  it('copies a preset skeleton and marks where it came from', () => {
    const spec = value(newSpec('tall_one', { kind: 'preset', name: 'tall_goblin' }, AT, [preset(tall(generateSkeleton('small')))]))
    expect(spec.skeleton.from).toEqual({ template: 'small', preset: 'tall_goblin' })
    expect(spec.skeleton.bones).toEqual(tall(generateSkeleton('small')).bones)
    expect(spec.criteria.grid).toEqual({ cols: 84, rows: 72 })
  })

  it('refuses a missing preset, an unknown template and a broken preset skeleton', () => {
    const missing = newSpec('x_one', { kind: 'preset', name: 'nope' }, AT, [])
    expect(missing.ok ? null : missing.problems[0].message).toBe('모르는 뼈대입니다.')
    const dragon = newSpec('dragon', { kind: 'template', template: 'dragon' as 'human' }, AT, [])
    expect(dragon.ok ? null : dragon.problems[0].message).toBe('모르는 뼈대입니다.')
    const sk = generateSkeleton('human')
    const broken = { ...sk, bones: sk.bones.map((b) => (b.name === 'neck' ? { ...b, tail: b.head } : b)) }
    const r = newSpec('x_one', { kind: 'preset', name: 'tall_goblin' }, AT, [preset(broken)])
    expect(r.ok ? [] : r.problems.map((p) => p.message)).toContain('neck 뼈가 너무 짧습니다(1px 이상).')
  })

  it.each(['Goblin', 'g', '_presets', '1goblin', 'goblin-sword', 'a'.repeat(33)])('refuses the name %s', (name) => {
    const r = newSpec(name, { kind: 'template', template: 'human' }, AT, [])
    expect(r.ok ? null : r.problems[0].field).toBe('char')
  })
})

describe('replaceSkeleton', () => {
  it('moves a default grid along with the canvas', () => {
    const r = replaceSkeleton(goblin(), tall(goblin().skeleton))
    expect(r.ok ? [r.value.criteria.grid, sideOf(r.value).canvas] : null).toEqual([{ cols: 84, rows: 72 }, [84, 72]])
  })

  it('keeps a grid the user changed', () => {
    const changed = { ...goblin(), criteria: criteria({ grid: { cols: 48, rows: 48 } }) }
    const r = replaceSkeleton(changed, tall(goblin().skeleton))
    expect(r.ok ? r.value.criteria.grid : null).toEqual({ cols: 48, rows: 48 })
  })

  it('refuses a broken skeleton', () => {
    const sk = goblin().skeleton
    const r = replaceSkeleton(goblin(), { ...sk, bones: [...sk.bones, sk.bones[1]] })
    expect(r.ok ? [] : r.problems.map((p) => p.message)).toEqual(['같은 이름의 뼈가 있습니다: torso'])
  })
})

describe('setCriteria', () => {
  it('lowercases colours and trims lists', () => {
    const r = setCriteria(
      goblin(),
      criteria({ palette: { file: null, colors: ['#38323E', ' #505a35'] }, description: ' 고블린 ', equipment: ['칼', ' '], mustKeep: [' 송곳니 '] })
    )
    expect(r.ok ? r.value.criteria : null).toMatchObject({
      palette: { colors: ['#38323e', '#505a35'] },
      description: '고블린',
      equipment: ['칼'],
      mustKeep: ['송곳니']
    })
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

describe('sendProblems', () => {
  const filled = (): CharacterSpec =>
    value(setCriteria(goblin(), criteria({ palette: { file: null, colors: ['#000000', '#ffffff'] }, description: '고블린 칼잡이' })))

  it('blocks sending without a description or a palette', () => {
    expect(sendProblems(goblin()).map((p) => p.field)).toEqual(['criteria.description', 'criteria.palette'])
  })

  it('lets a filled spec through', () => {
    expect(sendProblems(filled())).toEqual([])
  })

  it('blocks a skeleton the side view cannot draw, but not one that only warns', () => {
    const toe = filled().skeleton.bones.find((b) => b.name === 'foot_near')!.tail
    const under = value(moveJoint(filled().skeleton, 'foot_near', 'tail', [toe[0], -3, toe[2]], false))
    expect(sendProblems({ ...filled(), skeleton: under }).map((p) => p.message)).toEqual(['땅 아래로 내려간 관절이 있습니다: foot_near'])
    const blob = value(addBone(generateSkeleton('empty'), 'root'))
    const lifted = value(moveJoint(blob, 'root', 'head', [0, 4, 0], false))
    expect(sendProblems({ ...filled(), skeleton: lifted })).toEqual([])
  })
})
