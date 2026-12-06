import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openRoom } from '../../src/main/maker/roomEditor'
import { readRoomMapOutput, writeMapOutput, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { snapSideRoomFoot } from '../../src/shared/maker/room'
import { copyRoomExample, legacyRoom, registeredRoomPath } from '../fixtures/rooms'

const settings: MapSettings = { view: 'side', size: [8, 8], tileSize: 16, props: [], tilesets: [], description: '' }
const size = [128, 128] satisfies MapOutput['preview']['size']
const room = writeMapOutput({
  version: 1, view: settings.view, size: settings.size, tileSize: settings.tileSize, props: [],
  preview: { size, origin: [0, 0] }, missingTilesets: [], junctions: 0,
  terrain: Array.from({ length: 8 }, (_, y) => Array<string>(8).fill(y < 3 ? 'air' : 'floor')),
  terrains: [{ id: 'air', name: '공기', color: '#ececec' }, { id: 'floor', name: '땅', color: '#433221' }]
}, {})
room.terrains[1].pass = 'block'
let game: string

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-room-items-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('keeps the character on the clicked column and seats its feet on top of side-view ground', () => {
  const ground = writeMapOutput(room, {})
  expect(snapSideRoomFoot(ground, [39, 20])).toEqual([39, 48])
})

it('writes item positions and drawing order to map.json and reads them back', () => {
  const items = [{ asset: 'potion', at: [47, 48], order: 3 }, { asset: 'key', at: [91, 48], order: 7 }] satisfies typeof room.items
  const file = join(game, 'map.json')
  writeFileSync(file, JSON.stringify(writeMapOutput({ ...room, items }, {})))

  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
  expect(raw).toMatchObject({ items })
  expect(readRoomMapOutput(raw, settings)).toMatchObject({ items })
})

it('opens a registered legacy room without item placements or terrain material links', () => {
  copyRoomExample(resolve('.'), game)
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(file, 'utf8')
  const raw = JSON.parse(before) as MapOutput
  expect(raw).not.toHaveProperty('items')
  expect(raw.terrains.every(terrain => terrain.material === undefined)).toBe(true)

  const { placement } = openRoom(game, legacyRoom)
  expect(placement.terrain).toEqual(raw.terrain)
  expect(placement.props).toEqual(expect.arrayContaining(raw.props.map(prop => expect.objectContaining(prop))))
  expect(placement.items ?? []).toEqual([])
  expect(placement.terrains.every(terrain => terrain.material === undefined)).toBe(true)
  expect(readFileSync(file, 'utf8')).toBe(before)
})
