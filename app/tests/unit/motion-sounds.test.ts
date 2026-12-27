import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { placeCutSound } from '../../src/renderer/assets/character/placeCutSound'
import { saveMotionSounds } from '../../src/main/assets/motionSounds'
import { writeSettings } from '../../src/main/workbench'
import { enteredCuts, footfalls, newCutClock, readMotionSounds, soundsDue, soundsOf, type MotionSound } from '../../src/shared/motionSounds'
import { pickSound, soundPitch } from '../../src/shared/sounds'
import { walkCut, walkPlace } from '../../src/shared/stride'
import cases from '../fixtures/sound-cases.json'

it('한 컷에서 함께 울리는 소리는 따로 교체하고 옮긴다', () => {
  const first = { cut: 0, sound: 'sound-1', volume: 42 }
  const second = { cut: 0, sound: 'sound-2', volume: 60 }
  const both = placeCutSound([first], 0, second.sound)
  expect(both).toEqual([first, second])
  expect(placeCutSound(both, 0, second.sound, first)).toBe(both)
  expect(placeCutSound(both, 0, 'sound-3', first)).toEqual([{ ...second, sound: 'sound-3' }, second])
  expect(placeCutSound(both, 1, first.sound, undefined, first)).toEqual([{ ...first, cut: 1 }, second])
})

// The same questions and answers are read by tests/godot/motion-sounds.test.ts.
it.each(cases.pick)('파일 고르기: $name', ({ count, last, random, at }) => expect(pickSound(count, last, random)).toBe(at))
it.each(cases.pitch)('높낮이: $name', ({ percent, random, rate }) => expect(soundPitch(percent, random)).toBeCloseTo(rate, 9))
it.each(cases.entered)('들어선 컷: $name', ({ count, from, to, cuts, ...one }) =>
  expect(enteredCuts(count, from, to, 'first' in one ? one.first : undefined)).toEqual(cuts))
it.each(cases.due)('나는 소리: $name', ({ count, sounds, steps }) => {
  const clock = newCutClock()
  for (const { at, heard, ...step } of steps) expect(soundsDue(clock, '뛰기', count, sounds, step, at).map(({ sound }) => sound), `${at}ms`).toEqual(heard)
})
it.each(cases.read)('읽기: $name', ({ count, entry, sounds }) => expect(readMotionSounds((entry as { sounds?: unknown }).sounds, count) ?? []).toEqual(sounds))

it('counts the cuts of a walk on and back from its start', () => {
  const strides = [14, 13, 8, 14, 13, 8]
  expect([0, 13.9, 14, 70, 85, -1, -70, -71].map((px) => walkPlace(strides, px))).toEqual([0, 0, 1, 6, 7, -1, -6, -7])
  for (const px of [3, 77, -5, -300]) expect((walkPlace(strides, px) % 6 + 6) % 6).toBe(walkCut(strides, px))
})

it('finds the cuts where a foot comes down, not those where it stays', () => {
  // One foot stands through three cuts while the body goes 10 px each, then the other comes down in front.
  const stands = [[[40, 50]], [[30, 40]], [[20, 30]], [[41, 50]], [[31, 40]], [[21, 30]]] as [number, number][][]
  expect(footfalls(stands, [10, 10, 10, 10, 10, 10])).toEqual([0, 3])
  // Both feet on the floor in the cut it comes down, and none in the last one: a run.
  expect(footfalls([[[40, 50], [5, 12]], [[30, 40]], [], [[40, 50]], [[30, 40]], []], [10, 10, 10, 10, 10, 10])).toEqual([0, 3])
  expect(footfalls([[], []], [10, 10])).toEqual([])
})

it('lends a motion\'s sounds to its other directions with as many cuts', () => {
  const step: MotionSound[] = [{ cut: 0, sound: 'sound-1', volume: 60 }], own: MotionSound[] = [{ cut: 2, sound: 'sound-2', volume: 60 }]
  const walk = { name: '걷기', sounds: step, sheet: { frameCount: 6 } }
  const up = { name: '위걷기', of: '걷기', sheet: { frameCount: 6 } }, short = { ...up, sheet: { frameCount: 4 } }
  expect(soundsOf([walk, up], walk)).toBe(step)
  expect(soundsOf([walk, up], up)).toBe(step)
  expect(soundsOf([walk, short], short)).toEqual([])
  expect(soundsOf([walk], { ...up, sounds: own })).toBe(own)
  expect(soundsOf([], { name: '대기', sheet: { frameCount: 1 } })).toEqual([])
})

it('saves only the sounds of one motion and takes them out again', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-motion-sounds-'))
  try {
    writeSettings(game, { characterDir: 'assets/characters', palette: null })
    const dir = join(game, 'assets/characters/hero'), file = join(dir, 'asset.json')
    mkdirSync(dir, { recursive: true })
    const motion = { frameWidth: 5, frameHeight: 8, frameCount: 2, durations: [80, 100], loop: true, custom: 'keep' }
    const manifest = { version: 1, kind: 'character', motions: { run: motion, idle: motion } }
    writeFileSync(file, JSON.stringify(manifest))
    const read = (): unknown => JSON.parse(readFileSync(file, 'utf8'))
    const one = { cut: 1, sound: 'sound-1', volume: 60 }, two = { cut: 0, sound: 'sound-1', volume: 40 }
    expect(saveMotionSounds(game, 'hero', 'run', [one, two])).toEqual({ ok: true })
    expect(read()).toEqual({ ...manifest, motions: { run: { ...motion, sounds: [two, one] }, idle: motion } })
    const other = { ...one, sound: 'sound-2', volume: 42 }
    expect(saveMotionSounds(game, 'hero', 'run', [one, other])).toEqual({ ok: true })
    expect(read()).toMatchObject({ motions: { run: { sounds: [one, other] } } })
    for (const wrong of [[{ ...one, cut: 2 }], [{ ...one, volume: 200 }], [{ ...one, sound: '../x' }], [one, { ...one, volume: 10 }]]) {
      expect(saveMotionSounds(game, 'hero', 'run', wrong).ok).toBe(false)
    }
    expect(saveMotionSounds(game, 'hero', 'none', [one]).ok).toBe(false)
    expect(saveMotionSounds(game, 'hero', 'run', null)).toEqual({ ok: true })
    expect(read()).toEqual(manifest)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
