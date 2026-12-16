import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { roomHeightImages } from '../../src/shared/maker/heightImage'
import { roomWallSprites } from '../../src/shared/maker/room'
import type { RoomImage } from '../../src/shared/maker/roomGround'
import { picture, quarterRoom } from '../fixtures/quarter-sides'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('matches the editor pixel for pixel on the base, wall foot and each raised band and keeps actor order', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-quarter-sides-'))
  const png = (file: string, pic: RoomImage) => writeFileSync(join(root, file), PNG.sync.write(
    Object.assign(new PNG({ width: pic.width, height: pic.height }), { data: Buffer.from(pic.data) })))
  const cases = { flat: quarterRoom(), thin: quarterRoom(2), thick: quarterRoom(6, '#cd8309') }
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Quarter sides"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    copyFileSync(join(__dirname, '../fixtures/quarter-sides.gd'), join(root, 'test.gd'))
    mkdirSync(join(root, 'assets/stone'), { recursive: true })
    png('assets/stone/wall.png', cases.flat.wall)
    const art = { file: 'wall.png', height: 4 }
    writeFileSync(join(root, 'assets/stone/wall.json'), JSON.stringify({
      tileWidth: 8, tileHeight: 4, high: art, low: art, pieces: [{ index: 0, mask: 65, atlas: [0, 0] }]
    }))
    for (const [label, room] of Object.entries(cases)) {
      mkdirSync(join(root, label))
      writeFileSync(join(root, label, 'map.json'), JSON.stringify(label === 'flat' ? room.map : room.raised))
      png(label + '/map-ground.png', label === 'flat' ? room.flat : room.ground)
    }
    const result = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    const line = result.stdout.split('\n').find(s => s.startsWith('QUARTER_SIDES:'))
    expect(line).toBeDefined()
    const output = JSON.parse(line!.slice('QUARTER_SIDES:'.length))
    for (const [label, room] of Object.entries(cases)) {
      const actual = output[label]
      expect(actual).toMatchObject({ actors: [9, 11], sort: true, z: -3 })
      const match = (file: string, image: RoomImage) => {
        const pic = PNG.sync.read(readFileSync(join(root, label, file + '.png')))
        expect([pic.width, pic.height], label + file).toEqual([image.width, image.height])
        expect(pic.data, label + file).toEqual(Buffer.from(image.data))
      }
      const frame = label === 'flat' ? { ground: picture('expected'), sprites: [] } : roomHeightImages(room.ground, room.raised, room.walls)
      match('ground', frame.ground)
      const [wall] = roomWallSprites(room.map, room.walls, room.flat.floor)
      expect(actual.pictures[0]).toEqual(['wall', wall.x, wall.y, wall.sortY])
      match('wall', wall.prop.image)
      expect(actual.pictures.length).toBe(frame.sprites.length + 1)
      for (const [file, x, y, sortY] of actual.pictures.slice(1)) {
        const sprite = frame.sprites.find(s => s.x === x && s.y === y && s.sortY === sortY)
        expect(sprite, file).toBeDefined()
        match(file, sprite!.image)
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
