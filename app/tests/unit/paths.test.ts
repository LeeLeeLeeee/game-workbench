import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PATH_PLACEMENT, normalizeMeaning, parsePath, pathApplies, pathPixelColumn, pathPointAt, pathScale, pathValue,
  placePathPoint, reversePath, simplifyStroke, type TimedPath
} from '../../src/shared/paths'

export const crescent: TimedPath = {
  version: 1, id: 'crescent', revision: 1, name: '반달', createdAt: '2026-12-02T05:00:00.000Z',
  meaning: '칼끝이 발밑으로 내려가는 길', preset: 'weaponTip', view: 'side', anchor: 'actorFeet',
  backdrop: { width: 96, height: 80, characterId: 'knight', heightPx: 64 }, kind: 'timed',
  points: [{ x: 4, y: -42, tMs: 0 }, { x: 22, y: -35, tMs: 60 }, { x: 29, y: -17, tMs: 120 }, { x: 17, y: -2, tMs: 180 }]
}

describe('drawing paths', () => {
  it('keeps free text independent of the example calculation rule', () => {
    expect(normalizeMeaning('  글\r\n뜻\u0000 😀  ')).toBe('글 뜻 😀')
    expect(parsePath({ ...crescent, meaning: '😀'.repeat(300), preset: undefined }).ok).toBe(true)
    expect(parsePath({ ...crescent, meaning: '😀'.repeat(301) }).ok).toBe(false)
    expect(parsePath({ ...crescent, meaning: '' }).ok).toBe(false)
    expect(pathValue(parsePath({ ...crescent, meaning: '달을 그리는 칼등' })).preset).toBe('weaponTip')
    expect(pathValue(parsePath({ ...crescent, meaning: '무기 끝이 지나는 길', preset: undefined })).preset).toBeUndefined()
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

  it('simplifies in time, preserving pauses, speed changes and the two ends', () => {
    const points = [
      { x: 0, y: 0, tMs: 0 }, { x: 1, y: 0, tMs: 0 }, { x: 4, y: 0, tMs: 10 },
      { x: 8, y: 0, tMs: 20 }, { x: 8, y: 0, tMs: 40 }, { x: 8, y: 0, tMs: 60 },
      { x: 9, y: 0, tMs: 80 }, { x: 10, y: 0, tMs: 100 }
    ]
    const simple = pathValue(simplifyStroke(points))
    expect(simple.map(({ tMs }) => tMs)).toEqual([0, 20, 60, 100])
    expect(pathPointAt(simple, 40)).toEqual({ x: 8, y: 0 })
    expect(pathPointAt(simple, 80)).toEqual({ x: 9, y: 0 })
    const backwards = reversePath(simple)
    expect(backwards.map(({ tMs }) => tMs)).toEqual([0, 40, 80, 100])
    expect(pathPointAt(backwards, 20)).toEqual({ x: 9, y: 0 })
    expect(reversePath(backwards)).toEqual(simple)
    expect(simplifyStroke([points[0], { x: 1, y: 0, tMs: 10001 }]).ok).toBe(false)
    expect(simplifyStroke(Array.from({ length: 1025 }, (_, tMs) => ({ x: tMs, y: 2 * (tMs % 2), tMs }))).ok).toBe(false)
  })

  it('combines character height, manual placement and independent mirror rules', () => {
    const half = { ...DEFAULT_PATH_PLACEMENT, targetHeightPx: 32 }
    const larger = { ...half, targetHeightPx: 96 }
    expect(pathScale(crescent, half)).toBe(0.5)
    expect(pathScale(crescent, larger)).toBe(1.5)
    expect(placePathPoint(crescent.points[0], crescent, { ...larger, scale: 2, offsetX: 1, offsetY: -2 }, true))
      .toEqual({ x: -13, y: -128 })
    expect(pathScale({ ...crescent, backdrop: { width: 10, height: 10 } }, half)).toBe(1)
    expect([0, 2, -2, 0.5].map((x) => pathPixelColumn(x, true))).toEqual([-1, -3, 1, -2])
    expect(pathApplies('side', crescent)).toBe(true)
    expect(pathApplies('quarter', { ...crescent, view: 'quarter' })).toBe(false)
    expect(pathApplies('top-down', crescent)).toBe(false)
  })
})
