import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished, vi } from 'vitest'
import { readGameMap } from '../../src/main/maker/gameMap'
import { assetOverview } from '../../src/main/assets/overview'
import { createBlankRoom, openRoom, publishRoom, saveRoom, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { exportRooms } from '../../src/shared/overview'
import { gameFindings } from '../../src/shared/gameCheck'
import { roomCellFoot } from '../../src/shared/maker/room'
import { replaceStandinItem } from '../../src/shared/maker/roomGoal'
import { mapCellPosition, mapTileHeight } from '../../src/shared/maker/map'
import { registeredRoomGround, renderRoomGround } from '../../src/shared/maker/roomGround'
import { STANDIN_HERO, STANDIN_ENEMY, STANDIN_ITEM } from '../../src/shared/maker/standin'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.'), getPath: () => tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {}, ipcMain: {} }))

it.each(['side', 'top-down', 'quarter'] as const)('offers shapes in a new %s game, only adding them on request', (view) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-standin-'))
  onTestFinished(() => rmSync(game, { recursive: true, force: true }))
  mkdirSync(join(game, '.workbench'))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Room"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16, characterHeightRatio: 2 }))
  const made = createBlankRoom(game, { view, tileSize: 16, size: [40, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const room = openRoom(game, made.room)
  const { placement } = room
  expect(placement.actors).toEqual([])
  expect(room.actors[STANDIN_HERO].image.height).toBe(32)
  const findings = () => gameFindings({ map: readGameMap(game, [640, 360]), overview: null, notices: null, rooms: [], assets: [], unused: [] })
    .filter(f => f.title.includes('임시 캐릭터'))
  expect(findings()).toEqual([])
  const y = view === 'side' ? 11 : 7
  placement.actors = [
    { asset: STANDIN_HERO, at: roomCellFoot(placement, [9, y]), scale: 1, tag: 'player', order: 0 },
    { asset: STANDIN_ENEMY, at: roomCellFoot(placement, [16, y]), scale: 1.25, tag: 'enemy', order: 1, override: { speed: 55 }, lunge: { warnMs: 650, cells: 3 } }
  ]
  expect(placement.items ?? []).toEqual([])
  expect(room.items?.[STANDIN_ITEM]?.standin).toBeDefined()
  placement.items = [{ asset: STANDIN_ITEM, at: roomCellFoot(placement, [11, y]), order: 2 },
    { asset: STANDIN_ITEM, at: roomCellFoot(placement, [14, y]), role: 'key', order: 3 }]
  placement.goal = { item: STANDIN_ITEM, count: 1, area: [22, y, 1, 1] }
  placement.passEdits.push({ x: 2, y, pass: 'block' }, { x: 3, y, pass: 'hazard' })
  const saved = saveRoom(game, made.room, randomUUID(), room.revision, placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const next = openRoom(game, made.room)
  expect(next.placement.actors).toEqual(placement.actors)
  expect(findings()).toMatchObject([{ says: expect.stringContaining('임시 주인공, 임시 적') }])
  const tried = tryRoomVersion(game, made.room, next.revision, resolve('../godot/addons/workbench_play'))
  if (!tried.ok) throw new Error(tried.message)
  const data = JSON.parse(readFileSync(join(game, tried.scene.path, '../map.json'), 'utf8'))
  for (const { asset } of placement.actors) expect(data.actorAssets[asset].standin).toEqual(room.actors[asset].standin)
  expect(data.itemAssets[STANDIN_ITEM].standin).toEqual(room.items?.[STANDIN_ITEM]?.standin)
  expect(readdirSync(join(game, 'assets/characters'))).toEqual([])
  const ground = PNG.sync.read(readFileSync(join(game, tried.scene.path, '../map-ground.png')))
  const pixel = (x: number, image = ground.data) => {
    const [left, top] = mapCellPosition(room.settings, x, y)
    return image.readUInt32BE(((top + mapTileHeight(room.settings) / 2) * ground.width + left + 8) * 4)
  }
  expect(new Set([pixel(2), pixel(3), pixel(4)]).size).toBe(3)
  const drawn = renderRoomGround(room.settings, placement, []).image
  expect(ground.data.equals(drawn.data)).toBe(true)
  const walled = structuredClone(placement)
  walled.walls[y][2] = 'wall'
  expect(pixel(2, Buffer.from(renderRoomGround(room.settings, walled, []).image.data))).toBe(pixel(4))

  // Stand-in colors end with the first art: a picture, a material or a wall anywhere, or ground drawn by hand.
  const plain = (extra: object) => {
    const drawing = (passEdits: typeof placement.passEdits) => renderRoomGround(room.settings, { ...placement, ...extra, passEdits }, []).image
    return Buffer.from(drawing(placement.passEdits).data).equals(Buffer.from(drawing([]).data))
  }
  expect(plain({})).toBe(false)
  expect(plain({ pictures: [{ id: 'sky', file: 'pictures/sky.png', at: [0, 0], layer: 'back', order: 0 }] })).toBe(true)
  expect(plain({ terrains: placement.terrains.map(terrain => ({ ...terrain, material: 'grass' })) })).toBe(true)
  expect(plain({ walls: walled.walls })).toBe(true)
  if (view === 'side') {
    const art = { ...drawn, data: drawn.data.map((_, i) => i % 4 === 3 ? 255 : i % 251) }
    expect(registeredRoomGround(room.settings, placement, { ...art, hiddenTerrains: [], side: placement })?.data).toEqual(art.data)
    expect(registeredRoomGround(room.settings, placement, { ...drawn, hiddenTerrains: [], side: { ...placement, passEdits: [] } })?.data).toEqual(drawn.data)
  }
  expect(gameFindings({ map: readGameMap(game, [640, 360]), overview: null, notices: null, rooms: [], assets: [], unused: [] })
    .filter(f => f.title.includes('임시 아이템'))).toHaveLength(1)

  const folder = join(game, 'assets/characters/star')
  mkdirSync(folder)
  writeFileSync(join(folder, 'item.json'), '{}')
  writeFileSync(join(folder, 'star.png'), PNG.sync.write(new PNG({ width: 8, height: 8 })))
  const imported = openRoom(game, made.room)
  expect(Object.keys(imported.items ?? {}).sort()).toEqual([STANDIN_ITEM, 'star'])
  expect(imported.placement.items).toEqual(placement.items)
  const replaced = replaceStandinItem(imported.placement, 'star')
  expect(replaced.items).toEqual(placement.items.map(item => ({ ...item, asset: 'star' })))
  expect(replaced.goal).toEqual({ ...placement.goal, item: 'star' })
  expect(saveRoom(game, made.room, randomUUID(), imported.revision, replaced, false).ok).toBe(true)
  expect(openRoom(game, made.room).items?.[STANDIN_ITEM]).toBeUndefined()
})

it('tells the export that a room in the game still has the stand-in item', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-standin-'))
  onTestFinished(() => rmSync(game, { recursive: true, force: true }))
  for (const folder of ['.workbench', 'art/make', 'assets/characters']) mkdirSync(join(game, folder), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Room"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view: 'top-down' }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'top-down', tileSize: 16, characterHeightRatio: 2 }))
  const made = createBlankRoom(game, { view: 'top-down', tileSize: 16, size: [20, 12] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const { placement, revision } = openRoom(game, made.room)
  placement.items = [{ asset: STANDIN_ITEM, at: roomCellFoot(placement, [5, 5]), order: 0 }]
  expect(saveRoom(game, made.room, randomUUID(), revision, placement, false).ok).toBe(true)
  expect(publishRoom(game, made.room, openRoom(game, made.room).revision).ok).toBe(true)
  expect(exportRooms(assetOverview('game', game, () => null))?.standins).toEqual([{ name: made.room, title: '새 방' }])
})
