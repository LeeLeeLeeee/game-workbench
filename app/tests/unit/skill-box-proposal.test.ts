import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { proposeSkillBoxes } from '../../src/main/gym/skillBoxProposal'
import { writeSettings } from '../../src/main/workbench'
import { newSkill, parseSkill, skillDefinition } from '../../src/shared/playAssets'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'

/** A hero holding a pick in a 6-frame attack (7×8 cells); `gameScale` goes in the hero's asset.json. */
function weaponGame(game: string, gameScale?: number, directionGroundY?: number) {
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  const hero = join(game, 'assets/characters/hero')
  const item = join(game, 'assets/characters/pick')
  mkdirSync(hero, { recursive: true })
  mkdirSync(item)
  const hand: MotionHand = { version: 1, source: 'marked', frames: [
    { at: [0, 0], pose: 'held', layer: 'front' },
    { at: [1, 1], pose: 'raised', layer: 'back' },
    null,
    { at: [6, 2], pose: 'swing_a', layer: 'front' },
    { at: [5, 7], pose: 'swing_b', layer: 'front' },
    { at: [6, 7], pose: 'swing_b', layer: 'front' }
  ] }
  writeFileSync(join(hero, 'attack.png'), PNG.sync.write(new PNG({ width: 42, height: 8 })))
  writeFileSync(join(hero, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', ...(gameScale !== undefined && { gameScale }),
    motions: { attack: { frameWidth: 7, frameHeight: 8, frameCount: 6, hand, directionGroundY } } }))
  const png = new PNG({ width: 64, height: 16 })
  const pixel = (cell: number, x: number, y: number, alpha: number) => {
    const i = (y * png.width + cell * 16 + x) * 4
    png.data[i] = 255
    png.data[i + 3] = alpha
  }
  pixel(1, 0, 0, 1)
  pixel(1, 4, 3, 255)
  pixel(1, 15, 15, 0)
  pixel(2, 5, 1, 255)
  pixel(2, 7, 4, 255)
  pixel(3, 4, 5, 255)
  writeFileSync(join(item, 'pick.poses.png'), PNG.sync.write(png))
  writeFileSync(join(item, 'asset.json'), JSON.stringify({ version: 1, kind: 'item' }))
  writeFileSync(join(item, 'item.json'), JSON.stringify({ size: 16, poseSet: {
    version: 1, sheet: 'pick.poses.png', madeFor: 'hero', poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) =>
      [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [3, 5], tip: [4, 5] }]))
  } }))
  return { ...newSkill('strike', 'Strike', 'hero', 'attack', 6, 1, 'melee'), activeEnd: 4 }
}

it('covers every nontransparent weapon pixel in the active frames without needing a rig', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-weapon-boxes-'))
  try {
    const skill = weaponGame(game)
    const result = proposeSkillBoxes(game, { skill, attackPart: { item: 'pick' } })
    expect(result).toEqual({ ok: true, frames: [
      null, { x: -5, y: -12, width: 5, height: 4 }, null, { x: 5, y: -10, width: 3, height: 4 },
      { x: 3, y: -1, width: 1, height: 1 }, null
    ].map((attack, frame) => ({ frame, attack, hurt: null, ground: { frame, x: 0, y: 0 } })) })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('proposes raster and equipped weapon boxes relative to the motion foot row', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-foot-row-boxes-'))
  try {
    const skill = weaponGame(game, undefined, 2)
    const weapon = proposeSkillBoxes(game, { skill, attackPart: { item: 'pick' } })
    expect(weapon).toMatchObject({ ok: true, frames: [expect.anything(),
      { attack: { x: -5, y: -6, width: 5, height: 4, groundY: 2 } }, ...Array(4).fill(expect.anything())] })

    const png = new PNG({ width: 16, height: 16 })
    png.data.set([255, 0, 0, 255], (5 * 16 + 8) * 4)
    const hero = join(game, 'assets/characters/hero')
    writeFileSync(join(hero, 'attack.png'), PNG.sync.write(png))
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ version: 1, kind: 'character',
      motions: { attack: { frameWidth: 16, frameHeight: 16, frameCount: 1, directionGroundY: 10 } } }))
    const single = newSkill('strike', 'Strike', 'hero', 'attack', 1, 0, 'melee')
    const frames = proposeSkillBoxes(game, { skill: single })
    const box = { x: 0, y: -5, width: 1, height: 1, groundY: 10 }
    expect(frames).toEqual({ ok: true, frames: [{ frame: 0, attack: box, hurt: box, ground: { frame: 0, x: 1, y: 0 } }] })
    if (!frames.ok || !frames.frames[0].attack) throw new Error('Expected a proposed attack box')
    const hitboxes = [{ id: 'attack', from: 0, to: 0, group: 1, box: frames.frames[0].attack }]
    expect(parseSkill(skillDefinition({ ...single, hitboxes }))).toMatchObject({ ok: true, value: { hitboxes } })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

// The game applies character scale to the art while storing boxes in world pixels.
it('scales proposed boxes by the character\'s game scale', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-weapon-boxes-scaled-'))
  try {
    const skill = weaponGame(game, 0.5)
    const weapon = proposeSkillBoxes(game, { skill, attackPart: { item: 'pick' } })
    expect(weapon).toEqual({ ok: true, frames: [
      null, { x: -3, y: -6, width: 3, height: 2 }, null, { x: 2, y: -5, width: 2, height: 2 },
      { x: 1, y: -1, width: 1, height: 1 }, null
    ].map((attack, frame) => ({ frame, attack, hurt: null, ground: { frame, x: 0, y: 0 } })) })

    // No rig: the frames' own pixels. One frame, pixels (2,2) and (5,6) of an 8×8 cell: x -2..2, y -6..-1 at 1×.
    const sheet = new PNG({ width: 8, height: 8 })
    for (const [x, y] of [[2, 2], [5, 6]]) sheet.data.set([255, 0, 0, 255], (y * 8 + x) * 4)
    const blob = join(game, 'assets/characters/blob')
    mkdirSync(blob)
    writeFileSync(join(blob, 'hit.png'), PNG.sync.write(sheet))
    writeFileSync(join(blob, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', gameScale: 0.5,
      motions: { hit: { frameWidth: 8, frameHeight: 8, frameCount: 1 } } }))
    const frames = proposeSkillBoxes(game, { skill: newSkill('bump', 'Bump', 'blob', 'hit', 1, 0, 'melee') })
    expect(frames).toEqual({ ok: true, frames: [{ frame: 0,
      attack: { x: -1, y: -3, width: 2, height: 3 }, hurt: { x: -1, y: -3, width: 2, height: 3 }, ground: { frame: 0, x: 0, y: 0 }
    }] })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
