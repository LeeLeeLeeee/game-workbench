import { describe, expect, it } from 'vitest'
import { baseAt, buildTimeline, DEFAULT_B } from '../../src/renderer/gym/effects'
import {
  DEFAULT_PATH_PLACEMENT, parsePath, pathPointAt, pathScale, pathValue, placePathPoint, skillPathRange,
  type TimedPath
} from '../../src/shared/paths'

export const crescent: TimedPath = {
  version: 1, id: 'crescent', revision: 1, name: '반달', createdAt: '2026-12-02T05:00:00.000Z',
  meaning: '칼끝이 발밑으로 내려가는 길', preset: 'weaponTip', view: 'side', anchor: 'actorFeet',
  backdrop: { width: 96, height: 80, characterId: 'knight', heightPx: 64 }, kind: 'timed',
  points: [{ x: 4, y: -42, tMs: 0 }, { x: 22, y: -35, tMs: 60 }, { x: 29, y: -17, tMs: 120 }, { x: 17, y: -2, tMs: 180 }]
}

describe('drawing paths', () => {
  it('keeps free text independent of the example calculation rule', () => {
    expect(parsePath({ ...crescent, meaning: '  글\r\n뜻\u0000 😀  ' }).ok).toBe(false)
    expect(parsePath({ ...crescent, meaning: '😀'.repeat(300), preset: undefined }).ok).toBe(true)
    expect(parsePath({ ...crescent, meaning: '😀'.repeat(301) }).ok).toBe(false)
    expect(parsePath({ ...crescent, meaning: '' }).ok).toBe(false)
    expect(pathValue(parsePath({ ...crescent, meaning: '달을 그리는 칼등' })).preset).toBe('weaponTip')
    expect(pathValue(parsePath({ ...crescent, meaning: '무기 끝이 지나는 길', preset: undefined })).preset).toBeUndefined()
    // 몸이 움직이는 길 is no longer offered (M35c), but an old revision naming it still reads.
    expect(pathValue(parsePath({ ...crescent, preset: 'bodyMotion' })).preset).toBe('bodyMotion')
  })

  it('rejects bad geometry, ordering, limits, metadata, and timed samples in shapes', () => {
    const [first, second] = crescent.points
    for (const edit of [
      { id: '../bad' }, { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { createdAt: 'yesterday' },
      { anchor: 'foot' }, { backdrop: { width: 4097, height: 64 } },
      { points: [{ ...first, x: Infinity }, second] }, { points: [{ ...first, y: -4097 }, second] },
      { points: [{ ...first, tMs: 1 }, second] }, { points: [first, { ...second, tMs: 10001 }] },
      { points: [first, second, { ...second, tMs: 60 }] }, { points: [first, { ...first, tMs: 80 }] },
      { points: Array.from({ length: 1025 }, (_, tMs) => ({ x: tMs, y: 0, tMs })) },
      { kind: 'shape' }, { kind: 'shape', closed: true, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }
    ]) expect(parsePath({ ...crescent, ...edit }).ok, JSON.stringify(edit)).toBe(false)
    expect(parsePath({
      ...crescent, kind: 'shape', closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
    }).ok).toBe(true)
  })

  it('combines character height and manual placement, and mirrors to the left', () => {
    const half = { ...DEFAULT_PATH_PLACEMENT, targetHeightPx: 32 }
    const larger = { ...half, targetHeightPx: 96 }
    expect(pathScale(crescent, half)).toBe(0.5)
    expect(pathScale(crescent, larger)).toBe(1.5)
    expect(placePathPoint(crescent.points[0], crescent, { ...larger, scale: 2, offsetX: 1, offsetY: -2 }, true))
      .toEqual({ x: -13, y: -128 })
    expect(pathScale({ ...crescent, backdrop: { width: 10, height: 10 } }, half)).toBe(1)
  })
})

it('holds the skill path head through hitstop and clips its range to the motion', () => {
  const tl = buildTimeline([60, 80, 100], 1, { ...DEFAULT_B, hitstop: 40 }, true)
  const full = skillPathRange(crescent, 0, baseAt(tl, tl.motionEnd))
  expect(full).toEqual({ end: 180, clipped: 0 })
  const start = baseAt(tl, tl.starts[2])
  expect(skillPathRange(crescent, start, baseAt(tl, tl.motionEnd))).toEqual({ end: 240, clipped: 80 })
  const seeks = [20, 60, 90, 125, 20].map((t) => pathPointAt(crescent.points, baseAt(tl, t)))
  expect(seeks[1]).toEqual(seeks[2])
  expect(seeks[3]).not.toEqual(seeks[2])
  expect(seeks[4]).toEqual(seeks[0])
})
