import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { createRoom, makeRoomScene, openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { mapTileHeight, readMapOutput, writeMapOutput, type MapGroundMotion, type MapSettings } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { motionStrip, tileJson } from '../fixtures/aixel-tiles'
import { copyRoomExample, floor, lava, legacyRoom, placementPath, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))
vi.mock('../../src/main/config', async (original) => ({
  ...await original<typeof import('../../src/main/config')>(),
  getGame: () => ({ path: game })
}))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: () => process.env }))

// G2a bakes the real blocks; G2b only carries whatever comes back. This fixed answer follows contract 7-3.
const water = vi.hoisted(() => ({ on: false }))
const fixedMotion = (settings: MapSettings, tileset: string): MapGroundMotion => ({
  version: 1, file: 'map-ground-motion.png', block: [settings.tileSize, mapTileHeight(settings)],
  groups: [{ tileset, durations: [400, 400, 400, 400], rows: [0, 1], places: [[0, 0, 0], [settings.tileSize, 0, 0]] }]
})
vi.mock('../../src/main/maker/roomGroundMotion', async (original) => {
  const real = await original<typeof import('../../src/main/maker/roomGroundMotion')>()
  return {
    ...real,
    roomGroundMotion: (settings: MapSettings, _map: unknown, sets: readonly { name: string }[]) => {
      if (!water.on || !sets.length) return null
      const [w, h] = [settings.tileSize, mapTileHeight(settings)]
      return { image: { width: 4 * w, height: h, data: new Uint8Array(4 * w * h * 4).fill(180) }, motion: fixedMotion(settings, sets[0].name) }
    }
  }
})

let root: string, game: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-ground-motion-'))
  game = join(root, 'game')
  copyRoomExample(resolve('.'), game)
  water.on = false
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function confirmedRoom() {
  openRoom(game, legacyRoom)
  expect(createRoom(game, legacyRoom, 'lake_room', [8, 9])).toEqual({ ok: true })
  const room = openRoom(game, 'lake_room')
  const { passCheck: _passCheck, ...confirmed } = room.placement
  confirmed.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const saved = saveRoom(game, 'lake_room', randomUUID(), room.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  return { settings: room.settings, placement: confirmed as RoomPlacement, revision: saved.revision }
}

function publish(revision: string) {
  const first = publishRoom(game, 'lake_room', revision)
  const result = first.ok || !first.approval ? first : publishRoom(game, 'lake_room', first.revision ?? revision, undefined, first.approval)
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

it('keeps ground.motion through writeMapOutput and readMapOutput and rejects a broken table', () => {
  const { settings, placement } = confirmedRoom()
  const motion = fixedMotion(settings, roomTiles)
  const map = writeMapOutput({ ...placement, ground: { ...placement.ground, motion } }, {})
  expect(map.ground.motion).toEqual(motion)
  expect(readMapOutput(JSON.parse(JSON.stringify(map)), settings)).toMatchObject({ ground: { motion } })
  const broken: unknown[] = [
    { ...motion, version: 2 },
    { ...motion, file: 'other.png' },
    { ...motion, block: [settings.tileSize, settings.tileSize * 2] },
    { ...motion, groups: [] },
    { ...motion, groups: [{ ...motion.groups[0], tileset: 'not_in_room' }] },
    { ...motion, groups: [{ ...motion.groups[0], durations: [400, 400, 400] }] },
    { ...motion, groups: [{ ...motion.groups[0], durations: [19, 400, 400, 400] }] },
    { ...motion, groups: [{ ...motion.groups[0], rows: [1, 1] }] },
    { ...motion, groups: [{ ...motion.groups[0], places: [[3, 0, 0]] }] },
    { ...motion, groups: [{ ...motion.groups[0], places: [[0, 0, 1]] }] },
    { ...motion, groups: [{ ...motion.groups[0], places: [[settings.tileSize, 0, 0], [0, 0, 0]] }] },
    { ...motion, groups: [{ ...motion.groups[0], places: [[0, 100_000, 0]] }] }
  ]
  for (const bad of broken) expect(readMapOutput({ ...map, ground: { ...map.ground, motion: bad } }, settings), JSON.stringify(bad)).toBeNull()
  const resized = writeMapOutput({ ...map, size: [9, 9], terrain: map.terrain.map((row) => [...row, row[0]]) }, {})
  expect(resized.ground.motion).toBeUndefined()
})

it('puts map-ground-motion.png into the game only while the room moves and removes it afterwards', () => {
  const { revision } = confirmedRoom()
  water.on = true
  publish(revision)
  const registered = registeredRoomPath(game, 'lake_room')
  const maker = join(game, 'art/make/lake_room')
  const map = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  expect(map.ground).toMatchObject({ file: 'map-ground.png', motion: { file: 'map-ground-motion.png', groups: [{ tileset: roomTiles }] } })
  expect(readFileSync(join(registered, 'map-ground-motion.png'))).toEqual(readFileSync(join(maker, 'map-ground-motion.png')))
  expect(readV2(game, 'art/make/lake_room', 'lake_room')?.files['map-ground-motion.png']).toMatchObject({ role: 'output', state: 'active' })

  water.on = false
  const opened = openRoom(game, 'lake_room')
  const edited = { ...opened.placement, terrain: opened.placement.terrain.map((row, y) => y ? row : row.map(() => lava)) }
  const saved = saveRoom(game, 'lake_room', randomUUID(), opened.revision, edited, false)
  if (!saved.ok) throw new Error(saved.message)
  publish(saved.revision)
  expect(JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8')).ground).not.toHaveProperty('motion')
  expect(existsSync(join(registered, 'map-ground-motion.png'))).toBe(false)
  expect(existsSync(join(maker, 'map-ground-motion.png'))).toBe(false)
  expect(readV2(game, 'art/make/lake_room', 'lake_room')?.files).not.toHaveProperty(['map-ground-motion.png'])
})

it('asks again when moving water returns to a room whose edited strip was kept', () => {
  const { revision } = confirmedRoom()
  water.on = true
  publish(revision)
  const strip = join(registeredRoomPath(game, 'lake_room'), 'map-ground-motion.png')
  const edited = Buffer.concat([readFileSync(strip), Buffer.from('edited')])
  writeFileSync(strip, edited)
  const flood = (on: boolean) => {
    water.on = on
    const opened = openRoom(game, 'lake_room')
    const terrain = opened.placement.terrain.map((row, y) => y ? row : row.map(() => on ? floor : lava))
    const saved = saveRoom(game, 'lake_room', randomUUID(), opened.revision, { ...opened.placement, terrain }, false)
    if (!saved.ok) throw new Error(saved.message)
    const asked = publishRoom(game, 'lake_room', saved.revision)
    if (asked.ok || !asked.revision || !asked.registration?.fileChoices) throw new Error(JSON.stringify(asked))
    return (decision: 'keep' | 'replace') => publishRoom(game, 'lake_room', asked.revision!, undefined, { phase: 'prepared',
      token: JSON.stringify({ token: asked.registration!.fileChoices!.token, files: { 'map-ground-motion.png': decision } }) })
  }
  expect(flood(false)('keep')).toMatchObject({ ok: true })
  const answer = flood(true)
  expect(readFileSync(strip)).toEqual(edited)
  expect(answer('replace')).toMatchObject({ ok: true })
  expect(readFileSync(strip)).toEqual(readFileSync(join(game, 'art/make/lake_room/map-ground-motion.png')))
})

it('saves a CLI-baked room after unlinking its moving tileset', () => {
  const { settings } = confirmedRoom()
  const file = placementPath(game, 'lake_room')
  const work = readPlacement(game, 'lake_room')
  writeFileSync(file, tileJson({ ...work, ground: { ...work.ground, motion: fixedMotion(settings, roomTiles) } }))
  const room = openRoom(game, 'lake_room')
  expect(room.placement.ground.motion).toBeDefined()
  const edited = writeMapOutput({ ...room.placement, tilesets: [] }, {})
  const saved = saveRoom(game, 'lake_room', randomUUID(), room.revision, { ...edited, unusedTilesets: [roomTiles] }, false)
  expect(saved).toMatchObject({ ok: true })
  expect(readPlacement(game, 'lake_room')).toMatchObject({ tilesets: [], unusedTilesets: [roomTiles] })
  expect(readPlacement(game, 'lake_room').ground.motion).toBeUndefined()
})

it.each(['unused', 'linked'] as const)('publishes with a missing strip when the moving tileset is %s', (use) => {
  const { settings } = confirmedRoom()
  const name = use === 'linked' ? roomTiles : 'unused_tiles'
  const folder = registeredRoomPath(game, name)
  mkdirSync(join(folder, 'motion'), { recursive: true })
  const source = registeredRoomPath(game, roomTiles)
  const still = readFileSync(join(source, 'tiles.png'))
  const meta = JSON.parse(readFileSync(join(source, 'tileset.json'), 'utf8'))
  writeFileSync(join(folder, 'tiles.png'), still)
  writeFileSync(join(folder, 'motion/tiles.png'), motionStrip(still, 4))
  writeFileSync(join(folder, 'tileset.json'), tileJson({ ...meta, motion: {
    version: 1, side: 'lower', cuts: 4, durations: [400, 400, 400, 400],
    files: { tiles: 'motion/tiles.png', lower: 'motion/lower.png' }
  } }))
  const room = openRoom(game, 'lake_room')
  expect(room.tiles[name]).toBeDefined()
  expect(room.tiles[name].motion).toBeUndefined()
  expect(room.tiles[name].motionProblem).toContain('물결 그림을 읽지 못해')
  publish(room.revision)
  const map = JSON.parse(readFileSync(join(registeredRoomPath(game, 'lake_room'), 'map.json'), 'utf8'))
  const output = readMapOutput(map, settings)
  expect(output).toMatchObject({ version: 2, ground: { file: 'map-ground.png' } })
  expect(output).not.toHaveProperty('ground.motion')
})

it('bakes the water strip into the Godot scene and makes a new scene when the tileset motion changes', () => {
  const { revision } = confirmedRoom()
  water.on = true
  const scripts = resolve('../godot/addons/workbench_play')
  const first = makeRoomScene(game, 'lake_room', revision, scripts)
  if (!first.ok) throw new Error(first.message)
  const folder = join(game, dirname(first.scene.path))
  expect(existsSync(join(folder, 'map-ground-motion.png'))).toBe(true)
  expect(JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8')).ground.motion).toMatchObject({ groups: [{ tileset: roomTiles }] })

  const tiles = registeredRoomPath(game, roomTiles)
  const meta = JSON.parse(readFileSync(join(tiles, 'tileset.json'), 'utf8'))
  mkdirSync(join(tiles, 'motion'))
  writeFileSync(join(tiles, 'motion/tiles.png'), motionStrip(readFileSync(join(tiles, 'tiles.png')), 4))
  writeFileSync(join(tiles, 'motion/lower.png'), motionStrip(readFileSync(join(tiles, 'lower.png')), 4))
  writeFileSync(join(tiles, 'tileset.json'), tileJson({ ...meta, motion: { version: 1, side: 'lower', cuts: 4, durations: [400, 400, 400, 400],
    files: { tiles: 'motion/tiles.png', lower: 'motion/lower.png' } } }))
  const room = openRoom(game, 'lake_room')
  expect(room.tiles[roomTiles].motion?.cuts).toHaveLength(4)
  const second = makeRoomScene(game, 'lake_room', room.revision, scripts)
  if (!second.ok) throw new Error(second.message)
  expect(second.scene.content).not.toBe(first.scene.content)
})
