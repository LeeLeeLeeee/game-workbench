import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { sameRegisteredRoom } from '../../src/main/maker/roomEditor'
import { mapTerrainsWithoutLabels, readMapOutput, writeMapOutput } from '../../src/shared/maker/map'
import { roomSceneLayout } from '../../src/shared/maker/room'
import { withMapHeight } from '../../src/shared/maker/roomHeight'
import { tilesetRoom } from '../fixtures/aixel-tiles'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

it('validates nullable links and the hidden-first terrain permutation consistently in TS and Python', () => {
  const legacy = tilesetRoom('ground')
  const terrains = legacy.terrains.map((terrain) => ({ ...terrain, draw: terrain.id !== 'water' }))
  const linked = writeMapOutput({ ...legacy, terrains, view: 'quarter' }, {})
  const overlay = { ...linked, tilesets: [{ name: 'ground', upper: 'stone', lower: null }] }
  const order = ['water', 'stone']
  const layouts = [
    linked,
    overlay,
    { ...overlay, terrainOrder: order },
    withMapHeight({ ...overlay, terrainOrder: order }, {
      heightStep: 8, heights: ['10000000', ...Array<string>(7).fill('00000000')], stairs: [], heightFaces: 'ground'
    }),
    { ...overlay, terrainOrder: order, terrains: [...terrains, terrains[1]] },
    { ...overlay, terrainOrder: ['stone', 'water'] },
    { ...overlay, terrainOrder: ['water', 'water'] },
    { ...overlay, terrainOrder: ['water'] },
    { ...overlay, terrainOrder: ['water', 'other'] },
    { ...overlay, terrainOrder: null },
    { ...overlay, tilesets: [{ name: 'ground', upper: 'stone' }] },
    { ...overlay, tilesets: [{ name: 'ground', upper: 'stone', lower: 'stone' }] },
    { ...overlay, tilesets: [{ name: 'ground', upper: 'stone', lower: 'other' }] }
  ]
  const { size, view, tileSize } = linked
  const settings = { size, view, tileSize, tilesets: ['ground'], props: [], description: '' }
  const expected = [true, true, true, true, false, false, false, false, false, false, false, false, false]
  expect(layouts.map((layout) => readMapOutput(layout, settings) !== null)).toEqual(expected)
  const python = execFileSync('python3', ['-c', [
    'import json, sys',
    'from map_geometry import valid_layout',
    'settings, layouts = json.load(sys.stdin)',
    'print(json.dumps([valid_layout(settings, layout, {"stone", "water"}) for layout in layouts]))'
  ].join('\n')], {
    input: JSON.stringify([settings, layouts]), encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL',
    env: { ...process.env, PYTHONPATH: resolve('../tools/map') }
  })
  expect(JSON.parse(python)).toEqual(expected)
})

it('registers a change of front wall height in either direction and treats omission as high', () => {
  const room = { ...tilesetRoom('ground'), view: 'quarter' as const }
  const low = { ...room, lowFrontWalls: true }
  expect(sameRegisteredRoom(room, { ...room, lowFrontWalls: false })).toBe(true)
  expect(sameRegisteredRoom(room, low)).toBe(false)
  expect(sameRegisteredRoom(low, room)).toBe(false)
  expect(sameRegisteredRoom(low, low)).toBe(true)
})

it('preserves the legacy scene hash and detects a changed layer order in a registered room', () => {
  const room = tilesetRoom('ground')
  const legacyKey = JSON.stringify([room.size, room.tileSize, room.view, room.terrain,
    mapTerrainsWithoutLabels(room.terrains), room.tilesets, room.walls, room.wallPieces, room.wallSets,
    room.props, room.actors, room.feet, room.exits, room.pass])
  const hash = (key: string) => createHash('sha256').update(key).digest('hex')
  expect(hash(roomSceneLayout(room))).toBe(hash(legacyKey))
  expect(sameRegisteredRoom({ ...room }, room)).toBe(true)
  const layered = { ...room, terrainOrder: ['water', 'stone'] }
  const reordered = { ...layered, terrainOrder: ['stone', 'water'] }
  expect(hash(roomSceneLayout(layered))).not.toBe(hash(roomSceneLayout(room)))
  expect(hash(roomSceneLayout(reordered))).not.toBe(hash(roomSceneLayout(layered)))
  expect(sameRegisteredRoom({ ...room }, layered)).toBe(false)
  expect(sameRegisteredRoom({ ...layered }, reordered)).toBe(false)
  expect(sameRegisteredRoom({ ...layered }, layered)).toBe(true)
})
