import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { equipment, saveEquipment, weaponItems } from '../../src/main/assets/equipment'
import { writeSettings } from '../../src/main/workbench'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'

it('lists only registered pose sheets and keeps equipment choices per character', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-equipment-'))
  try {
    writeSettings(game, { characterDir: 'assets/registered', palette: null })
    const register = (name: string, kind: string) => {
      const dir = join(game, 'assets/registered', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind }))
      return dir
    }
    const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) =>
      [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [2, 3], tip: [5, 5] }]))
    const combat = { damage: { add: 2, multiply: 1 }, skills: [] }
    const poseSet = { version: 1, sheet: 'pick.poses.png', poses, madeFor: 'pick' }
    for (const [name, width] of [['pick', 128], ['wrong-size', 127]] as const) {
      const dir = register(name, 'item')
      writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 32, poseSet, combat }))
      writeFileSync(join(dir, poseSet.sheet), PNG.sync.write(new PNG({ width, height: 32 })))
    }
    const plain = register('plain', 'item')
    writeFileSync(join(plain, 'item.json'), JSON.stringify({ size: 32, grip: [2, 3] }))
    register('hero', 'character')
    register('other', 'character')
    const pick = { name: 'pick', dir: 'assets/registered/pick', size: 32, poseSet, combat }
    expect(weaponItems(game)).toEqual([pick])
    writeFileSync(join(game, pick.dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '광부 곡괭이' }))
    expect(weaponItems(game)).toEqual([{ ...pick, displayName: '광부 곡괭이' }])
    writeSettings(game, { characterDir: join(game, 'assets/registered'), palette: null })
    expect(weaponItems(game).map(({ name }) => name)).toEqual(['pick'])
    expect(equipment(game)).toEqual({ held: {}, previewOnly: {} })
    expect(saveEquipment(game, 'hero', 'pick')).toEqual({ ok: true })
    expect(saveEquipment(game, 'other', 'pick')).toEqual({ ok: true })
    expect(saveEquipment(game, 'hero', 'wrong-size').ok).toBe(false)
    expect(saveEquipment(game, 'hero', null)).toEqual({ ok: true })
    const saved = { version: 1, held: { other: 'pick' } }
    expect(equipment(game)).toEqual({ held: saved.held, previewOnly: saved.held })
    const file = join(game, '.workbench/equipment.json'), written = readFileSync(file, 'utf8')
    writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { hero: { weapon: 'gone' }, other: { weapon: 'axe' } } }))
    expect(equipment(game)).toEqual({ held: { hero: 'gone', other: 'axe' }, previewOnly: saved.held })
    expect(saveEquipment(game, 'hero', null)).toEqual({ ok: true })
    expect(readFileSync(file, 'utf8')).toBe(written)
    expect(JSON.parse(readFileSync(join(game, '.workbench/equipment.json'), 'utf8'))).toEqual(saved)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
