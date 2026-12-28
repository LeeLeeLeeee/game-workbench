import { expect, it } from 'vitest'
import { strikeMismatch } from '../../src/main/assets/aixelStrike'
import { newSkill } from '../../src/shared/playAssets'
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

it('measures the punch even when the opposite foot sticks out farther', () => {
  const idle = cut(34, 46)
  expect(weaponTip(cut(2, 56), idle, 1, 'e')).toEqual(weaponTip(cut(34, 56), idle, 1, 'e'))
  expect(weaponTip(cut(24, 78), idle, 1, 'w')).toEqual(weaponTip(cut(24, 46), idle, 1, 'w'))
  expect(weaponTip(cut(2, 46), idle, 1, 'e')).toBeUndefined()
  expect(weaponTip(cut(34, 78), idle, 1, 'nw')).toBeUndefined()
})

it('covers the connected side-view glove up to its soft edge, without adding the arm or a detached pixel', () => {
  const idle = cut(34, 46), punch = cut(34, 56)
  // In the standing pose the glove overlaps the top of the punching glove.
  for (let y = 1; y < 5; y++) for (let x = 46; x < 56; x++) idle.data[(y * 80 + x) * 4 + 3] = 255
  for (let x = 51; x < 55; x++) punch.data[(2 * 80 + x) * 4 + 3] = 48
  punch.data[53 * 4 + 3] = 255
  expect(weaponTip(punch, idle, 1, 'e')).toEqual({ left: 8, right: 16, top: -5, bottom: -3 })
  expect(weaponTip(punch, idle, 1, 'e', true)).toEqual({ left: 8, right: 16, top: -10, bottom: -3 })
})

it('does not take the stepping foot for the strike when the weapon is behind', () => {
  const body = [34, 20, 46, 60]
  const draw = (...rects: number[][]) => {
    const data = new Uint8Array(80 * 60 * 4)
    for (const [l, t, r, b] of rects) for (let y = t; y < b; y++) for (let x = l; x < r; x++) data[(y * 80 + x) * 4 + 3] = 255
    return { width: 80, height: 60, data, feet: 60 }
  }
  const idle = draw(body), foot = [46, 54, 53, 60]
  expect(weaponTip(draw(body, foot, [8, 28, 34, 36]), idle, 1)).toBeUndefined()
  expect(weaponTip(draw(body, foot, [24, 2, 38, 14]), idle, 1)).toBeUndefined()
  // A kick, a body slam and a punch keep their box, also with a leg trailing farther behind.
  const leg = [18, 54, 34, 60]
  expect(weaponTip(draw(body, leg, [46, 40, 64, 48]), idle, 1)).toMatchObject({ right: 24, top: -20 })
  expect(weaponTip(draw(leg, [34, 24, 60, 60]), idle, 1)).toMatchObject({ right: 20, top: -36 })
  expect(weaponTip(draw(body, leg, [46, 32, 60, 40]), idle, 1)).toMatchObject({ right: 20, top: -28 })
  // Both hands slammed down at the same distance are still the strike.
  expect(weaponTip(draw(body, [20, 52, 34, 60], [46, 52, 59, 60]), idle, 1)).toMatchObject({ right: 19, top: -8 })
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
  // A small tip near the feet must not leave a new attack almost without reach.
  const small = (m: MotionView) => m.name === '기준그림' ? cut(34, 41) : cut(34, 46)
  expect(firstStrikeBox(actor, attack, 0, small, current)).toEqual({ ...current, width: 12 })
  // In a side room only the right-facing picture counts, at the distance it is drawn, also for a diagonal one.
  const right = strikePictures(actor, attack, 0, read, false, true)
  expect(right).toMatchObject([{ dir: 'e', motion: { dir: 'e' } }])
  const quarter = { ...actor, directions: { ...actor.directions!, set: 'quarter' as const, base: 'se' as const } }
  expect(strikeReach(strikePictures(quarter, attack, 0, m => m.name === '기준그림' ? cut(34, 46) : cut(34, 66), false, true))?.end).toBe(26)
  // The left picture is compared with the standing picture the game mirrors, not with the right-facing one.
  const mirror = { ...actor, directions: { ...actor.directions!, flip: { w: 'e' as const } }, motions: [...actor.motions, motion('기준그림-e', 'e')] }
  const lean = (m: MotionView) => m.name === '기준그림-e' ? cut(34, 60) : m.dir === 'w' ? cut(8, 46) : cut(34, 66)
  expect(strikePictures(mirror, attack, 0, lean).find(p => p.dir === 'w')?.tip?.right).toBeLessThanOrEqual(-25)
})

it('tells about a box only when the new picture moves away from it, and never by a picture a side room does not show', () => {
  const skill = { ...newSkill('hit', '때리기', 'hero', '공격', 1, 0, 'melee', 'top') }
  skill.hitboxes = [{ ...skill.hitboxes![0], box: { x: 2, y: -6, width: 8, height: 12 } }]
  const sheet = (right: number) => {
    const { data } = cut(20, right)
    return { png: { width: 80, height: 12, data }, ref: { frameWidth: 80, frameHeight: 12, frameCount: 1 } } as unknown as Parameters<typeof strikeMismatch>[1]
  }
  const { hitbox: _, ...raw } = skill
  const told = (before: number, after: number, dir: 'e' | 's', view: 'top' | 'side') => strikeMismatch(raw, sheet(before), sheet(after), dir, 1, view, frame => frame)
  expect(told(50, 65, 'e', 'top')).toBe(true)
  expect(told(75, 65, 'e', 'top')).toBe(false)
  expect(told(50, 65, 's', 'top')).toBe(true)
  expect(told(50, 65, 's', 'side')).toBe(false)
})
