import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { roomValuesProblem, valuesLoaderOldMessage } from '../../src/main/assets/mapPictures'
import { readMapOutput, readMapPictures, writeMapOutput, type EditableMap, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { roomLit } from '../../src/shared/maker/roomLight'

const settings: MapSettings = { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
const room = (extra: object = {}): MapOutput | null => {
  const v1 = readMapOutput({ version: 1, size: [8, 8], tileSize: 16, view: 'side', terrain: Array.from({ length: 8 }, () => Array(8).fill('a')),
    terrains: [{ id: 'a', name: 'a', color: '#000000' }], props: [], missingTilesets: [], junctions: 0, preview: { size: [128, 128], origin: [0, 0] } }, settings)!
  return readMapOutput({ ...writeMapOutput(v1, {}), ...extra }, settings)
}
const picture = { id: 'hill', file: 'pictures/hill.png', at: [0, 0], layer: 'back', order: 0 }

it('W159: keeps a picture without new values as it was saved', () => {
  expect(readMapPictures([picture])).toEqual([picture])
  expect(room()).not.toHaveProperty('backdrop')
})

it('W159: reads the light of a picture and the empty space, and refuses other values', () => {
  expect(readMapPictures([{ ...picture, lit: true }])).toEqual([{ ...picture, lit: true }])
  expect(readMapPictures([{ ...picture, lit: false }])).toEqual([{ ...picture, lit: false }])
  expect(readMapPictures([{ ...picture, lit: 1 }])).toBeNull()
  expect(room({ backdrop: '#102030' })).toMatchObject({ backdrop: '#102030' })
  for (const backdrop of ['102030', '#10203', '#1020300', '#10203G', 5]) expect(room({ backdrop })).toBeNull()
})

it('W159: lights a top-down room only once it has its own empty space', () => {
  expect(['side', 'quarter', 'top-down'].map((view) => roomLit({ view }))).toEqual([true, true, false])
  expect(roomLit({ view: 'top-down', backdrop: '#102030' })).toBe(true)
})

it('W159: asks for the app add-on only when a room holds a new value', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-values-'))
  try {
    mkdirSync(join(game, 'addons/workbench_play'), { recursive: true })
    const loader = (text: string) => writeFileSync(join(game, 'addons/workbench_play/map.gd'), text)
    const map = (extra: object) => room(extra) as EditableMap
    loader('const PICTURE_API := 1\n')
    expect(roomValuesProblem(game, map({ pictures: [picture], brightness: 50 }))).toBeUndefined()
    expect(roomValuesProblem(game, map({ pictures: [{ ...picture, lit: true }] }))).toBe(valuesLoaderOldMessage)
    expect(roomValuesProblem(game, map({ backdrop: '#102030' }))).toBe(valuesLoaderOldMessage)
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 1\n')
    expect(roomValuesProblem(game, map({ backdrop: '#102030' }))).toBeUndefined()
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('W159: reads a door that blocks the way over it in side rooms only', () => {
  const exits = [{ id: 'gate', cell: [2, 2], opens: 'key', tall: true }]
  expect(room({ exits })).toMatchObject({ exits })
  expect(room({ exits: [{ ...exits[0], tall: false }] })).toBeNull()
})
