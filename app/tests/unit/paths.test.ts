import { describe, expect, it } from 'vitest'
import { baseAt, buildTimeline, DEFAULT_B } from '../../src/renderer/gym/effects'
import { pathEffectPixels, planPathEffect } from '../../src/shared/pathEffectPixels'
import {
  DEFAULT_PATH_PLACEMENT, normalizeMeaning, parsePath, pathApplies, pathPixelColumn, pathPointAt, pathScale, pathValue,
  placePathPoint, retimeFolds, retimePath, reversePath, simplifyStroke, skillPathRange, type TimedPath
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

  it('retimes the whole stroke while keeping the proportions of moves and pauses', () => {
    const points = [
      { x: 0, y: 0, tMs: 0 }, { x: 20, y: 0, tMs: 300 },
      { x: 20, y: 0, tMs: 600 }, { x: 45, y: 10, tMs: 1500 }
    ]
    const short = retimePath(points, 250)
    expect(short).toEqual(points.map((point) => ({ ...point, tMs: point.tMs / 6 })))
    expect(pathPointAt(short, 75)).toEqual({ x: 20, y: 0 })
    expect(retimePath(short, 1500)).toEqual(points)
    const dense = retimePath(Array.from({ length: 41 }, (_, tMs) => ({ x: tMs, y: 0, tMs })), 20)
    expect(dense).toEqual(Array.from({ length: 21 }, (_, tMs) => ({ x: tMs * 2, y: 0, tMs })))
  })

  it('tells when a short clock folds a there-and-back stroke into one point, and the shortest clock that keeps it', () => {
    // shared 2 (w26-poteto-shared.md): 0 → 10 → 0 over 100ms is valid; 1ms keeps only its two ends, both at x 0.
    const there = [{ x: 0, y: 0, tMs: 0 }, { x: 10, y: 0, tMs: 50 }, { x: 0, y: 0, tMs: 100 }]
    expect(retimeFolds(there, 1)).toBe(2)
    expect(retimeFolds(there, 2)).toBeNull()
    expect(retimeFolds(there, 300)).toBeNull()
    expect(retimeFolds([{ x: 0, y: 0, tMs: 0 }, { x: 10, y: 0, tMs: 100 }], 1)).toBeNull()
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

describe('slash frame table and pixels', () => {
  it('holds the start, reaches the endpoint and fades the tail in four frames', () => {
    const plan = pathValue(planPathEffect(crescent, DEFAULT_PATH_PLACEMENT))
    expect(plan.frames.map(({ tMs }) => tMs)).toEqual([0, 36, 72, 108, 144, 180, 180, 180, 180, 180])
    expect(plan.sheet.durations).toEqual([36, 36, 36, 36, 36, 40, 40, 40, 40, 40])
    const { anchor, frameWidth } = plan.sheet
    const headAlpha = (i: number): number => {
      const { x, y } = plan.frames[i].head
      const offset = ((Math.round(y) + anchor.y) * frameWidth + Math.round(x) + anchor.x) * 4
      return pathEffectPixels(plan, i)[offset + 3]
    }
    expect(plan.frames.map((_, i) => headAlpha(i))).toEqual([255, 255, 255, 255, 255, 255, 191, 128, 64, 0])
    expect(pathEffectPixels(plan, plan.frames.length - 1).some(Boolean)).toBe(false)
  })

  it('mirrors each column about the foot boundary without changing timing or drawing order', () => {
    const path = { ...crescent, points: [{ x: 4, y: -8, tMs: 0 }, { x: 10, y: -4, tMs: 80 }] }
    const plan = pathValue(planPathEffect(path, DEFAULT_PATH_PLACEMENT))
    const { frameWidth: w, frameHeight: h, anchor } = plan.sheet
    expect(w).toBe(13)
    expect(anchor.x).toBe(0)
    for (let i = 0; i < plan.frames.length; i++) {
      const right = pathEffectPixels(plan, i)
      const left = pathEffectPixels(plan, i, true)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const a = (y * w + x) * 4
          const b = (y * w + w - x - 1) * 4
          expect(left.subarray(b, b + 4)).toEqual(right.subarray(a, a + 4))
        }
      }
    }
    expect(pathValue(planPathEffect({ ...path, points: reversePath(path.points) }, DEFAULT_PATH_PLACEMENT)).frames[0].head)
      .toEqual({ x: 10, y: -4 })
  })

  it('rejects short or oversized exports and limits long strokes to 64 frames', () => {
    const withDuration = (tMs: number): TimedPath => ({ ...crescent, points: [crescent.points[0], { ...crescent.points[1], tMs }] })
    expect(planPathEffect(withDuration(19), DEFAULT_PATH_PLACEMENT).ok).toBe(false)
    expect(pathValue(planPathEffect(withDuration(20), DEFAULT_PATH_PLACEMENT)).sheet.durations[0]).toBe(20)
    const long = pathValue(planPathEffect(withDuration(10_000), DEFAULT_PATH_PLACEMENT))
    expect(long.sheet.frameCount).toBe(64)
    expect(long.sheet.durations.every((ms) => ms >= 20 && Number.isInteger(ms))).toBe(true)
    expect(long.frames[59].tMs).toBe(10_000)
    expect(planPathEffect(crescent, { ...DEFAULT_PATH_PLACEMENT, scale: 16, offsetX: 1024 }).ok).toBe(false)
    expect(planPathEffect(withDuration(10_000), { ...DEFAULT_PATH_PLACEMENT, offsetX: 900, offsetY: 900 }).ok).toBe(false)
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
