import { expect, test } from 'vitest'
import { FrameTimer, onStops, pullStop, rangeStops } from '../../src/renderer/skills/stage/skillGif'

const seen = (pictures: string, end = pictures.length * 10): [string, number, number][] => {
  const timer = new FrameTimer<string>((a, b) => a === b)
  ;[...pictures].forEach((picture, index) => timer.see(index * 10, picture))
  timer.end(end)
  return timer.frames.map(({ picture, at, ms }) => [picture, at, ms])
}

test('그림이 달라질 때만 새 컷을 만들고, 20ms보다 짧은 컷은 만들지 않으며, 전체 시간은 그대로다', () => {
  expect(seen('aaabbbb')).toEqual([['a', 0, 30], ['b', 30, 40]])
  // Another picture each 10ms: what is there once the one before had its time.
  expect(seen('abcdef')).toEqual([['a', 0, 20], ['c', 20, 20], ['e', 40, 20]])
  // Too short a rest at the end goes to the cut before.
  expect(seen('aaaab')).toEqual([['a', 0, 50]])
  expect(seen('a')).toEqual([['a', 0, 10]])
})

test('구간의 끝은 컷 경계에 붙고, 서로 지나치지 않으며, 스킬이 바뀌면 남은 경계로 옮겨 간다', () => {
  const stops = rangeStops(500, [0, 100, 270], 450, 950)
  expect(stops).toEqual([-500, 0, 100, 270, 450, 950])
  expect(rangeStops(0, [0, 100], 100, 100)).toEqual([0, 100])
  const span = { from: 0, to: 270 }
  expect(pullStop(stops, span, 'to', 390)).toEqual({ from: 0, to: 450 })
  expect(pullStop(stops, span, 'to', -400)).toEqual({ from: 0, to: 100 })
  expect(pullStop(stops, span, 'from', 9000)).toEqual({ from: 100, to: 270 })
  expect(onStops([0, 80, 160], { from: 270, to: 450 })).toEqual({ from: 80, to: 160 })
  expect(onStops(stops, span)).toEqual(span)
})
