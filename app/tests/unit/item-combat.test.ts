import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { weaponItems } from '../../src/main/assets/equipment'
import { saveItemCombat } from '../../src/main/assets/itemCombat'
import { writeSettings } from '../../src/main/workbench'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'

it('updates only the combat data of a registered weapon with a valid pose sheet', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-item-combat-'))
  try {
    writeSettings(game, { characterDir: 'assets/registered', palette: null })
    const dir = join(game, 'assets/registered/pick')
    mkdirSync(dir, { recursive: true })
    const manifest = JSON.stringify({ kind: 'item', version: 1 })
    writeFileSync(join(dir, 'asset.json'), manifest)
    const file = join(dir, 'item.json')
    const sheet = join(dir, 'pick.poses.png')
    const pixels = PNG.sync.write(new PNG({ width: 64, height: 16 }))
    writeFileSync(sheet, pixels)
    const poseSet = { version: 1, sheet: 'pick.poses.png', madeFor: 'pick', poses: Object.fromEntries(
      WEAPON_POSES.map((pose, cell) => [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [2, 3], tip: [5, 5] }])) }
    const item = { size: 16, grip: [2, 3], extra: { notes: 'keep' }, poseSet }
    writeFileSync(file, JSON.stringify(item))
    const combat = { damage: { add: 2, multiply: 1.5 }, skills: ['mine'] }
    expect(saveItemCombat(game, 'missing', combat).ok).toBe(false)
    expect(saveItemCombat(game, 'pick', { ...combat, damage: { add: 0, multiply: -1 } }).ok).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(item)
    expect(saveItemCombat(game, 'pick', combat)).toEqual({ ok: true })
    expect(weaponItems(game)).toMatchObject([{ name: 'pick', combat }])
    const second = { damage: { add: -20, multiply: 1.5 }, skills: [] }
    expect(saveItemCombat(game, 'pick', second)).toEqual({ ok: true })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...item, combat: second })
    expect(readFileSync(sheet)).toEqual(pixels)
    expect(readFileSync(join(dir, 'asset.json'), 'utf8')).toBe(manifest)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
