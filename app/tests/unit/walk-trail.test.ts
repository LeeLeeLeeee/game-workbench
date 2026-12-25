import { expect, it } from 'vitest'
import { readMovementTrail, readSnakeTrail, type WalkTrail } from '../../src/shared/snakeTrail'
import { readTrailSettings } from '../../src/shared/characterSettings'

const walk: WalkTrail = {
  kind: 'walk', count: 2, stride: 12,
  body: { width: 12, height: 8 },
  head: { width: 8, height: 4, front: [1, 1], back: [6, 2] },
  tail: { width: 4, height: 8, front: [1, 1], back: [1, 7] },
  legs: [{ hip: [5, 1], foot: [4, -6], bend: 1 }, { hip: [5, 6], foot: [4, 13], bend: -1 }]
}

it('accepts complete pairs, including feet outside the body and non-horizontal segments', () => {
  expect(readSnakeTrail(walk)).toBeNull()
  for (const count of [2, 4, 6, 8]) {
    const value = { ...walk, count, legs: Array.from({ length: count }, (_, i) => walk.legs[i % 2]) }
    expect(readMovementTrail(value)).toEqual(value)
  }
})

it('does not let invalid movement data reach either solver', () => {
  const leg = walk.legs[0]
  for (const change of [
    { kind: 'crab' }, { count: 4 }, { count: 1, legs: [leg] }, { stride: 0 }, { stride: 257 },
    { body: { ...walk.body, path: 'body.png' } }, { head: { ...walk.head, back: walk.head.front } },
    { tail: { ...walk.tail, back: [1, 8] } }, { legs: null }, { other: true },
    ...[{ hip: [12, 1] }, { foot: [-1025, 10] }, { foot: [2.2, 3] }, { bend: 0 }, { extra: 1 }]
      .map(bad => ({ legs: [leg, { ...leg, ...bad }] }))
  ]) expect(readMovementTrail({ ...walk, ...change })).toBeNull()
})

it('validates a local stride without replacing the original asset', () => {
  for (const stride of [1, 256]) expect(readTrailSettings({ enabled: true, stride })).toEqual({ enabled: true, stride })
  for (const stride of [0, 257, 2.5, '12']) expect(readTrailSettings({ enabled: true, stride })).toBeNull()
})

it('keeps the head and body boxes independently when the movement type changes', () => {
  const both = { enabled: true, box: [-3, -2, 4, 5], walkBox: [-15, -8, 14, 12] }
  expect(readTrailSettings(both)).toEqual(both)
  expect(readTrailSettings({ ...both, walkBox: [1, -2, 1, 2] })).toBeNull()
})
