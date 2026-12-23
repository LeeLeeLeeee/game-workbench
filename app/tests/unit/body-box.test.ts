import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { setRegisteredAssetMetadata } from '../../src/main/assets/transfer'
import { areBodyBoxes, bodyBoxes, fitBodyBoxes, moveBodyBoxes, type BodySheet } from '../../src/shared/bodyBox'

type Rect = [x: number, y: number, width: number, height: number]
/** Cells of 100x60 standing on their last row, one list of painted rectangles a frame. */
function sheet(...frames: Rect[][]): BodySheet {
  const frameWidth = 100, frameHeight = 60, data = new Uint8Array(frameWidth * frames.length * frameHeight * 4)
  frames.forEach((rects, frame) => { for (const [left, top, width, height] of rects) for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
    data[(y * frameWidth * frames.length + frame * frameWidth + x) * 4 + 3] = 255
  } })
  return { data, frameWidth, frameHeight, frameCount: frames.length, feet: frameHeight }
}
const body: Rect = [42, 20, 16, 40]
const measure = (motion: BodySheet, long = false, standing = motion) => bodyBoxes(standing, new Map([['m', motion]]), long).m

describe('맞는 범위 (W176)', () => {
  it('takes the trunk, not a spear, a scarf, a feather or an arm held out', () => {
    expect(measure(sheet([body, [62, 8, 2, 52], [30, 30, 12, 4], [48, 12, 2, 8], [58, 32, 30, 5]])))
      .toEqual([{ id: 'body', from: 0, to: 0, box: { x: -8, y: -40, width: 16, height: 40, groundY: 60 } }])
  })
  it('keeps the standing width, and gets lower when the body crouches or falls', () => {
    const boxes = measure(sheet([body], [body], [[40, 36, 22, 24]], [[20, 52, 44, 8]]), false, sheet([body]))
    expect(boxes.map(({ from, to, box }) => [from, to, box.width, box.height])).toEqual([[0, 1, 16, 40], [2, 2, 16, 24], [3, 3, 16, 8]])
    expect(new Set(boxes.map(({ id }) => id)).size).toBe(3)
  })
  it('lies along a body on four legs', () => {
    const [{ box }] = measure(sheet([[30, 34, 40, 12], [32, 46, 4, 14], [62, 46, 4, 14], [66, 26, 12, 12], [16, 36, 14, 2]]), true)
    expect(box.width).toBeGreaterThan(40)
    expect(box.width).toBeGreaterThan(box.height)
  })
  it('is the body itself for an enemy, and smaller around the same middle for a hero', () => {
    const boxes = measure(sheet([body]))
    expect(fitBodyBoxes(boxes, 'boss', 1.5, 'side')[0].box).toEqual({ x: -12, y: -60, width: 24, height: 60, groundY: 60 })
    expect(fitBodyBoxes(boxes, 'player', 1.5, 'side')[0].box).toEqual({ x: -9, y: -48, width: 19, height: 48, groundY: 60 })
  })
  it('is the floor under the body from above, half as deep as wide and never under 16px, and does not turn', () => {
    const boxes = measure(sheet([body], [[40, 36, 22, 24]]), false, sheet([body])), wide = boxes[0].box.width
    expect(boxes).toHaveLength(2)
    expect(fitBodyBoxes(boxes, 'boss', 10, 'top')).toEqual([{ id: 'body', from: 0, to: 1, box: { x: -wide * 5, y: 8 - wide * 5, width: wide * 10, height: wide * 5, groundY: 60, turn: false } }])
    expect(fitBodyBoxes(boxes, 'player', 0.5, 'top')[0].box).toMatchObject({ x: -8, y: -8, width: 16, height: 16, turn: false })
  })
  it('stays on its cuts on a new sheet and leaves no cut without a box', () => {
    const boxes = measure(sheet([body], [body], [[40, 36, 22, 24]], [[20, 52, 44, 8]]), false, sheet([body]))
    expect(areBodyBoxes(boxes)).toBe(true)
    // Cut 1 is gone, and one was put in before the fall and one after it.
    const moved = moveBodyBoxes(boxes, (frame) => [0, null, 1, 3][frame], 5)
    expect(moved.map(({ id, from, to, box }) => [id, from, to, box.height])).toEqual([['body', 0, 0, 40], ['body-2', 1, 2, 24], ['body-3', 3, 4, 8]])
    expect(areBodyBoxes([...boxes, { ...boxes[0], id: 'head' }])).toBe(false)
  })
  it('gives nothing for an empty picture', () => expect(bodyBoxes(sheet([]), new Map(), false)).toEqual({}))
})

it('W176: hurt boxes, filled or drawn by a person, grow and shrink with the character', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-body-scale-')), dir = join(game, 'assets/characters/giant')
  try {
    mkdirSync(join(game, '.workbench'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    writeFileSync(join(dir, 'walk.png'), PNG.sync.write(new PNG({ width: 16, height: 16 })))
    const box = (id: string, x: number, y: number, width: number, height: number) => ({ id, from: 0, to: 0, box: { x, y, width, height, groundY: 14 } })
    const walk = { frameWidth: 16, frameHeight: 16, frameCount: 1 }
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', gameScale: 2,
      motions: { walk: { ...walk, hurtboxes: [box('body', -10, -40, 20, 40), box('head', -4, -60, 9, 20)] }, idle: walk } }))
    const saved = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')) as Record<string, unknown>

    expect(setRegisteredAssetMetadata(game, 'giant', { gameScale: 3 })).toEqual({ ok: true })
    // The ground row is a row of the picture, so it stays.
    expect(saved()).toMatchObject({ gameScale: 3, motions: { walk: { hurtboxes: [box('body', -15, -60, 30, 60), box('head', -6, -90, 14, 30)] }, idle: walk } })
    const before = saved()
    expect(setRegisteredAssetMetadata(game, 'giant', { role: 'boss' })).toEqual({ ok: true })
    expect(saved()).toEqual({ ...before, role: 'boss' })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
