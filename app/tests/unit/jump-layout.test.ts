import { describe, expect, test } from 'vitest'
import { around, boxAround, floorRuns, placeAll, type Placed } from '../../src/renderer/assets/character/jumpLayout'

describe('「뛰어 보기」의 자리', () => {
  test('바닥과 발판을 찾고, 어느 끝에서 떨어지는지 안다', () => {
    expect(floorRuns(['......', '..==..', '.....#', '######'], 10)).toEqual([
      { from: 20, to: 40, y: 10, openLeft: true, openRight: true },
      { from: 50, to: 60, y: 20, openLeft: true, openRight: false },
      { from: 0, to: 50, y: 30, openLeft: false, openRight: false },
    ])
  })

  test('글은 손잡이와 다른 글을 가리지 않는 가장 가까운 자리로 간다', () => {
    const area = { x: 0, y: 0, w: 900, h: 600 }, handle = boxAround([300, 300], 30, 30)
    const text = (id: string): Placed => ({ id, w: 150, h: 20, spots: around([300, 300]) })
    const last = new Map<string, number>()
    const placed = placeAll(['a', 'b', 'c'].map(text), [handle], area, last)
    const boxes = [handle, ...[...placed.values()].map((spot) => boxAround(spot, 150, 20))]
    expect(boxes).toHaveLength(4)
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) =>
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)))
    expect(placeAll([text('a')], [], area, last).get('a')).toEqual([300, 300])
  })

  test('들어갈 자리가 없는 글은 뺀다', () => {
    expect(placeAll([{ id: 'a', w: 200, h: 20, spots: around([50, 10]) }], [], { x: 0, y: 0, w: 100, h: 100 }, new Map()).size).toBe(0)
  })
})
