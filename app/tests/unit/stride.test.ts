import { expect, it } from 'vitest'
import { airCut, readGrounded, readStrides, spedUp, walkCut } from '../../src/shared/stride'
import cases from '../fixtures/stride-cases.json'

// The same questions and answers are read by tests/godot/stride.test.ts and by aixel.
it.each(cases.walk)('거리로 고르기: $name', ({ strides, px, cut }) => {
  expect(walkCut(strides, px)).toBe(cut)
})

it.each(cases.air)('속도로 고르기: $name', ({ grounded, vy, leap, cut }) => {
  expect(airCut(grounded, vy, leap)).toBe(cut)
})

it.each(cases.read)('읽기: $name', ({ count, entry, strides, grounded }) => {
  const value: { strides?: unknown; grounded?: unknown } = entry
  expect(readStrides(value.strides, count) ?? []).toEqual(strides)
  expect(readGrounded(value.grounded, count) ?? []).toEqual(grounded)
})

it('reaches its speed in 0.08 s, stops in 0.06 s and stops before it turns', () => {
  const after = (from: number, wanted: number, ms: number): number => {
    let velocity = from
    for (let at = 0; at < ms; at++) velocity = spedUp(velocity, wanted, 160, 1)
    return velocity
  }
  expect(after(0, 160, 79)).toBeLessThan(160)
  expect(after(0, 160, 81)).toBe(160)
  expect(after(160, 0, 59)).toBeGreaterThan(0)
  expect(after(160, 0, 61)).toBe(0)
  expect(after(160, -160, 61)).toBeCloseTo(0, 0)
  expect(after(160, -160, 142)).toBe(-160)
})
