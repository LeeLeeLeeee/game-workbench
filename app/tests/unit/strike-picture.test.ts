import { expect, it } from 'vitest'
import type { CharacterView, MotionView } from '../../src/shared/contracts/assets'
import { centeredBand, firstStrikeBox, pickedBox, strikePictures, strikeReach, weaponTip } from '../../src/shared/strikePicture'

const current = { x: 2, y: -19, width: 48, height: 38 }
const reach = { start: 56, end: 89 }

it('covers a picked hammer without shifting the four-way centre line or treating height as distance', () => {
  expect(centeredBand(current)).toEqual(current)
  const wide = pickedBox(current, reach, { dir: 's', x: -51, y: 2 }, true, false)
  expect(wide).toEqual({ x: 2, width: 87, y: -52, height: 104 })
  expect(pickedBox(wide, reach, { dir: 'n', x: 33, y: -113 }, true, false)).toEqual(wide)
  expect(pickedBox(wide, reach, { dir: 'e', x: 36, y: -113 }, true, false)).toEqual(wide)
  const long = pickedBox(wide, reach, { dir: 'w', x: -100, y: -30 }, true, false)
  expect(long).toEqual({ ...wide, width: 115 })
  expect(pickedBox(long, reach, { dir: 's', x: -12, y: 0 }, true, false)).toEqual(long)
})

it('keeps both edges of a lopsided lantern box, except when isolating the head', () => {
  const box = { x: 2, y: -33, width: 60, height: 43 }
  const mark = { dir: 's', x: 12, y: -36 } as const
  const tip = { start: 28, end: 53 }
  expect(pickedBox(box, tip, mark, true, false)).toMatchObject({ y: -33, height: 66 })
  expect(pickedBox(box, tip, mark, true, true)).toEqual({ x: 28, width: 25, y: -25, height: 26 })
  expect(pickedBox(box, tip, { ...mark, dir: 'e', x: 44 }, false, true)).toEqual({ x: 31, width: 26, y: -49, height: 26 })
})

function cut(left: number, right: number) {
  const data = new Uint8Array(80 * 12 * 4)
  for (let y = 3; y < 9; y++) for (let x = left; x < right; x++) data[(y * 80 + x) * 4 + 3] = 255
  return { width: 80, height: 12, data, feet: 12 }
}

it('finds only the tip extending past the idle outline and ignores empty or identical pictures', () => {
  const idle = cut(34, 46)
  expect(weaponTip(cut(34, 66), idle, 0.5)).toEqual({ left: 8.5, right: 13, top: -4.5, bottom: -1.5 })
  expect(weaponTip(idle, idle, 1)).toBeUndefined()
  expect(weaponTip(idle, cut(0, 0), 1)).toBeUndefined()
})

it('seeds new attacks from both side pictures, not the right edge of the front picture', () => {
  const badge = { text: '', tier: 'done' } as const
  const motion = (name: string, dir?: MotionView['dir']): MotionView => ({
    name, file: name, of: dir && '공격', dir, expectedFrames: 1, hasVisibleFrames: true, framesLabel: '1', fps: 8,
    sheet: { image: '', sheetWidth: 80, frameWidth: 80, sheetHeight: 12, frameHeight: 12, frameCount: 1 },
    checks: [], autoBadge: badge, colors: [], offPalette: [], offPixels: [], offSummary: null, light: null, normalIssuePixels: []
  })
  const attack = motion('공격')
  const actor: CharacterView = { name: '', dir: '', summary: '', paletteName: null, paletteIssue: null, paletteSwatches: [], badge,
    weaponPart: false, directions: { set: 'top-down', base: 's', drawn: ['s', 'e', 'w', 'n'], flip: {} },
    motions: [motion('기준그림'), attack, motion('공격-e', 'e'), motion('공격-w', 'w'), motion('공격-n', 'n')] }
  const read = (m: MotionView) => m.dir === 'e' ? cut(34, 66) : m.dir === 'w' ? cut(8, 46) : m.name === '기준그림' ? cut(34, 46) : cut(34, 80)
  expect(strikeReach(strikePictures(actor, attack, 0, read))?.end).toBe(32)
  expect(firstStrikeBox(actor, attack, 0, read, current)).toEqual({ ...current, width: 30 })
  expect(firstStrikeBox(actor, attack, 0, () => undefined, current)).toEqual(current)
})
