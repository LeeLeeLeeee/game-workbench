import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { propLightOldMessage, roomValuesProblem, valuesLoaderOldMessage } from '../../src/main/assets/mapPictures'
import { newPropChange } from '../../src/shared/maker/prop'
import { readMapOutput, readMapPictures, roomActorNames, roomItemNames, writeMapOutput, type EditableMap, type MapOutput, type MapPicture, type MapSettings } from '../../src/shared/maker/map'
import { roomPropNames } from '../../src/main/maker/roomMaterialRevisions'
import { roomSprites, type RoomPlacement, type RoomSnapshot } from '../../src/shared/maker/room'
import { roomLit } from '../../src/shared/maker/roomLight'
import { wall } from '../fixtures/quarter-box-wall.json'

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
  for (const brightness of [0, 50]) expect(readMapPictures([{ ...picture, brightness }])).toEqual([{ ...picture, brightness }])
  expect(readMapPictures([{ ...picture, brightness: 100 }])).toEqual([picture])
  for (const brightness of [-1, 50.3, 101, '50']) expect(readMapPictures([{ ...picture, brightness }])).toBeNull()
  expect(room({ backdrop: '#102030' })).toMatchObject({ backdrop: '#102030' })
  for (const backdrop of ['102030', '#10203', '#1020300', '#10203G', 5]) expect(room({ backdrop })).toBeNull()
})

it('W159: lights a top-down room only once it has its own empty space', () => {
  expect(['side', 'quarter', 'top-down'].map((view) => roomLit({ view }))).toEqual([true, true, false])
  expect(roomLit({ view: 'top-down', backdrop: '#102030' })).toBe(true)
})

it('W159: reads how a picture repeats, is cut, flows and passes', () => {
  const front = { ...picture, layer: 'front' }
  for (const kept of [{ ...picture, repeat: 'x' }, { ...picture, crop: [3, 0, 10, 4], repeat: 'x' }, { ...front, prop: 'mist', parallax: 1.3 },
    { ...front, parallax: 2.5 }, { ...front, parallax: 0.5 }]) expect(readMapPictures([kept])).toEqual([kept])
  for (const extra of [{ repeat: 'y' }, { repeat: true }, { crop: [0, 0, 0, 4] }, { crop: [-1, 0, 4, 4] }, { crop: [0, 0, 4] }, { crop: [0, 0, 1.5, 4] },
    { prop: '' }, { prop: '../mist' }, { prop: 'mist', crop: [0, 0, 4, 4] }, { parallax: 1.3 }]) {
    expect(readMapPictures([{ ...picture, ...extra }]), JSON.stringify(extra)).toBeNull()
  }
  expect(readMapPictures([{ ...front, parallax: 2.6 }])).toBeNull()
  expect(roomPropNames({ pictures: [{ ...front, prop: 'mist' } as MapPicture] })).toEqual(new Set(['mist']))
})

it('W159 H1: reads what makes a prop change and what it leaves, and refuses other values', () => {
  const withChange = (change: unknown) => room({ props: [{ name: 'chest', x: 1, y: 1, change }] })
  for (const change of [{ to: 'open', light: 'on' }, { to: 'broken', light: 'off' }, { to: 'open' }, { to: 'broken', by: 'hit', hp: 99, pass: 'walk' }, { to: 'flipped', by: 'use', pass: 'platform', drop: { asset: 'gem' } },
    { to: 'open', drop: { asset: 'gold', role: 'key' } }]) {
    expect(withChange(change)?.props[0], JSON.stringify(change)).toEqual({ name: 'chest', x: 1, y: 1, change })
  }
  for (const change of [{ to: 'open', light: true }, { to: 'open', light: 'dim' }, {}, null, 'open', { to: 'closed' }, { to: 'open', by: 'touch' }, { to: 'broken', hp: 0 }, { to: 'broken', hp: 100 }, { to: 'broken', hp: 1.5 },
    { to: 'open', pass: 'fly' }, { to: 'open', drop: 'gem' }, { to: 'open', drop: { asset: '' } }, { to: 'open', drop: { asset: 'gem', role: 'treasure' } }]) {
    expect(withChange(change), JSON.stringify(change)).toBeNull()
  }
  expect(newPropChange(['broken', 'flipped'])).toEqual({ to: 'broken' })
  expect(newPropChange(undefined)).toBeUndefined()
  expect([...roomItemNames({ props: [{ name: 'chest', x: 0, y: 0, change: { to: 'open', drop: { asset: 'gem' } } }] })]).toEqual(['gem'])
})

it('W159 H2: reads which enemies come in and how often, only at a spot for it', () => {
  const at = (spawn: unknown, tag = 'spawn') => room({ actors: [{ asset: 'bat', at: [10, 20], scale: 1, tag, order: 0, spawn }] })
  const spawn = { list: ['bat', 'bat', 'spear'], gapMs: 2000 }
  expect(at(spawn)).toMatchObject({ actors: [{ spawn }] })
  expect(at(spawn, 'enemy')).toBeNull()
  for (const wrong of [{}, { list: [], gapMs: 500 }, { list: Array(31).fill('bat'), gapMs: 500 }, { list: ['../bat'], gapMs: 500 }, { list: ['bat'] },
    { list: ['bat'], gapMs: 0 }, { list: ['bat'], gapMs: 750 }, { list: ['bat'], gapMs: 8500 }]) expect(at(wrong), JSON.stringify(wrong)).toBeNull()
  expect([...roomActorNames(at(spawn) as EditableMap)]).toEqual(['bat', 'spear'])
})

it('reads the chosen idle only on characters that can talk, even without dialogue', () => {
  const at = (idleMotion: unknown, tag = 'npc') => room({ actors: [{ asset: 'elder', at: [10, 20], scale: 1, tag, order: 0, idleMotion }] })
  expect(at('숨쉬기')).toMatchObject({ actors: [{ idleMotion: '숨쉬기' }] })
  for (const tag of ['player', 'enemy', 'boss', 'spawn']) expect(at('숨쉬기', tag)).toBeNull()
  for (const wrong of [null, 1, '  ']) expect(at(wrong)).toBeNull()
})

it('W159 J3: reads what a character says, but not of the hero and enemies', () => {
  const at = (talk: unknown, tag = 'npc') => room({ actors: [{ asset: 'elder', at: [10, 20], scale: 1, tag, order: 0, talk }] })
  expect(at({ lines: ['안녕'] })).toMatchObject({ actors: [{ talk: { lines: ['안녕'] } }] })
  expect([...roomActorNames(at({ lines: ['안녕'], face: 'elder_face' }) as EditableMap)]).toEqual(['elder', 'elder_face'])
  for (const tag of ['player', 'enemy', 'boss', 'spawn']) expect(at({ lines: ['안녕'] }, tag), tag).toBeNull()
  for (const wrong of [{}, { lines: [] }, { lines: [''] }, { lines: ['  '] }, { lines: [1] }, { lines: Array(21).fill('안녕') }, { lines: ['가'.repeat(201)] },
    { lines: ['안녕'], face: '../a' }]) expect(at(wrong), JSON.stringify(wrong)).toBeNull()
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
    const spot = { asset: 'bat', at: [10, 20], scale: 1, tag: 'spawn', order: 0 }
    expect(roomValuesProblem(game, map({ actors: [spot] }))).toBeUndefined()
    expect(roomValuesProblem(game, map({ actors: [{ ...spot, spawn: { list: ['bat'], gapMs: 500 } }] }))).toBe(valuesLoaderOldMessage)
    expect(roomValuesProblem(game, map({ actors: [{ ...spot, tag: 'npc', talk: { lines: ['안녕'] } }] }))).toBe(valuesLoaderOldMessage)
    expect(roomValuesProblem(game, map({ props: [{ name: 'chest', x: 1, y: 1 }] }))).toBeUndefined()
    expect(roomValuesProblem(game, map({ props: [{ name: 'chest', x: 1, y: 1, change: { to: 'open' } }] }))).toBe(valuesLoaderOldMessage)
    for (const extra of [{ repeat: 'x' }, { crop: [0, 0, 4, 4] }, { prop: 'mist' }, { layer: 'front', parallax: 1.3 }]) {
      expect(roomValuesProblem(game, map({ pictures: [{ ...picture, ...extra }] }))).toBe(valuesLoaderOldMessage)
    }
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 1\n')
    expect(roomValuesProblem(game, map({ backdrop: '#102030' }))).toBeUndefined()
    const lamp = map({ props: [{ name: 'lamp', x: 1, y: 1, change: { to: 'flipped', light: 'off' } }] })
    expect(roomValuesProblem(game, lamp)).toBe(propLightOldMessage)
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 1\nconst PROP_LIGHT_API := 1\n')
    expect(roomValuesProblem(game, lamp)).toBeUndefined()
    const dim = map({ pictures: [{ ...picture, brightness: 50 }] })
    expect(roomValuesProblem(game, dim)).toBe(valuesLoaderOldMessage)
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 2\n')
    expect(roomValuesProblem(game, dim)).toBeUndefined()
    const lunge = map({ actors: [{ ...spot, tag: 'enemy', lunge: { warnMs: 500, cells: 4 } }] })
    expect(roomValuesProblem(game, lunge)).toBe(valuesLoaderOldMessage)
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 3\n')
    expect(roomValuesProblem(game, lunge)).toBeUndefined()
    mkdirSync(join(game, 'assets/characters/crate'), { recursive: true })
    writeFileSync(join(game, 'assets/characters/crate/wall.json'), JSON.stringify(wall))
    const raised = (heightFaces: string) => ({ ...map({}), view: 'quarter', version: 3, heightFaces }) as unknown as EditableMap // Only what is asked.
    for (const faces of ['', 'crate']) expect(roomValuesProblem(game, raised(faces)), faces).toBe(valuesLoaderOldMessage)
    expect(roomValuesProblem(game, raised('stone'))).toBeUndefined()
    loader('const PICTURE_API := 1\nconst ROOM_VALUES_API := 4\n')
    for (const faces of ['', 'crate']) expect(roomValuesProblem(game, raised(faces)), faces).toBeUndefined()
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('W159: reads a door that blocks the way over it in side rooms only', () => {
  const exits = [{ id: 'gate', cell: [2, 2], opens: 'key', tall: true }]
  expect(room({ exits })).toMatchObject({ exits })
  expect(room({ exits: [{ ...exits[0], tall: false }] })).toBeNull()
})

it('W159: draws the hero over enemies in a side room and under a prop kept in front', () => {
  const image = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4) }
  const actors = { hero: { image, anchor: [8, 16] }, boss: { image, anchor: [8, 16] } } as unknown as RoomSnapshot['actors'] // Only what is drawn.
  const props = { bush: { image, anchor: [8, 16], footprint: [1, 1] } } as unknown as RoomSnapshot['props'] // Only what is drawn.
  const drawn = (view: MapSettings['view']) => roomSprites({ ...room({
    props: [{ name: 'bush', x: 1, y: 1, order: 0, front: true }],
    actors: [{ asset: 'hero', at: [20, 32], scale: 1, tag: 'player', order: 1 }, { asset: 'boss', at: [20, 32], scale: 1, tag: 'boss', order: 2 }]
  }), view } as unknown as RoomPlacement, props, actors).map(({ kind, index }) => `${kind}${index}`) // The other views need no more here.
  expect(drawn('side')).toEqual(['actor1', 'actor0', 'prop0'])
  expect(drawn('top-down')).toEqual(['prop0', 'actor0', 'actor1'])
})
