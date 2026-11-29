import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { recoverAssetRegistrations, registerMake, registrationPreview } from '../../src/main/assets/transfer'
import type { RegistrationCheckpoint } from '../../src/main/assets/registrationTransaction'
import { makeEntries } from '../../src/main/maker/agentTarget'
import type { StatusFile } from '../../src/shared/maker/files'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { copyV1RegistrationGame } from '../fixtures/registration-game'

const asset = 'archive_room'
const maker = 'art/make/' + asset
const dest = 'assets/characters/' + asset
const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture() {
  const game = mkdtempSync(join(tmpdir(), 'wb-map-registration-'))
  copies.push(game)
  const source = join(homedir(), 'agent-lab/games/ink-archive')
  copyV1RegistrationGame(source, game, asset, ['art/make', 'assets/characters', 'palettes', '.workbench/settings.json'])
  cpSync(join(game, dest), join(game, 'assets/characters/next_room'), { recursive: true })
  mkdirSync(join(game, 'generated/rooms', asset), { recursive: true })
  writeFileSync(join(game, 'generated/rooms', asset, 'room.tscn'), 'Godot addon output')
  writeFileSync(join(game, dest, 'my-scene.tscn'), 'user scene')
  if (!existsSync(join(game, dest, 'map-preview.png.import'))) {
    writeFileSync(join(game, dest, 'map-preview.png.import'), 'Godot import settings')
  }
  return game
}

function snapshot(game: string) {
  return Object.fromEntries(['assets', 'generated'].flatMap(root =>
    readdirSync(join(game, root), { recursive: true, withFileTypes: true }).filter(file => file.isFile())
      .map(file => {
        const path = join(file.parentPath, file.name)
        return [path.slice(game.length + 1), readFileSync(path).toString('base64')]
      })))
}

function revise(game: string, previewWidth = 448) {
  const path = join(game, maker, 'map.json')
  const map = writeMapOutput(JSON.parse(readFileSync(path, 'utf8')) as MapOutput, {})
  map.props[0].x = (map.props[0].x + 1) % map.size[0]
  map.preview.size[0] = previewWidth
  writeFileSync(path, JSON.stringify(map))
  for (const [file, [width, height]] of [
    ['map-preview.png', map.preview.size], ['map-ground.png', map.ground.size]
  ] as const) {
    const png = new PNG({ width, height })
    png.data.fill(80)
    writeFileSync(join(game, maker, file), PNG.sync.write(png))
  }
  const statusPath = join(game, maker, 'status.json')
  const status = JSON.parse(readFileSync(statusPath, 'utf8')) as StatusFile
  if (!status.steps['05-map'].outputs.some(output => output.file === 'map-ground.png')) {
    status.steps['05-map'].outputs.push({ file: 'map-ground.png', label: '바닥' })
  }
  writeFileSync(statusPath, JSON.stringify(status))
}

it.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')('requires approval before the first v1 migration of an already registered room', () => {
  const game = fixture()
  const before = snapshot(game)
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(readV2(game, maker, asset)).toBeUndefined()
  expect(snapshot(game)).toEqual(before)
  expect(existsSync(join(game, dest, 'map-ground.png'))).toBe(false)
})

const room = it.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')
const record = (game: string) => readV2(game, maker, asset)
const registration = (game: string) => registrationPreview(game, asset)
const task = (game: string) => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
  .find(entry => entry.char === asset)
const mapFiles = ['map-ground.png', 'map-preview.png', 'map.json']

function migrate(game: string) {
  const before = snapshot(game)
  const previous = readFileSync(join(game, maker, 'registered.json'))
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'migrate', approval: expect.any(String) })
  expect(registerMake(game, asset, { approval: preview?.approval })).toEqual({ ok: true })
  const { [dest + '/.workbench-registration']: marker, ...after } = snapshot(game)
  expect(marker).toBeDefined()
  expect(after).toEqual(before)
  expect(readFileSync(join(game, maker, 'registered.json'))).toEqual(previous)
  expect(Object.keys(record(game)!.files).sort()).toEqual(['map-preview.png', 'map.json'])
  expect(registration(game)?.state).toBe('current')
}

room('updates exactly three game files for the edited room', () => {
  const game = fixture()
  expect(task(game)?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
  migrate(game)
  expect(task(game)).toMatchObject({ place: 'registered', item: null })

  const before = snapshot(game)
  const previous = record(game)!
  revise(game)
  expect(registration(game)?.state).toBe('update')
  expect(task(game)?.item).toMatchObject({ group: 'review', task: '제작본이 게임보다 새로움 · 게임에 다시 넣으세요' })
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(snapshot(game)).toEqual({
    ...before,
    ...Object.fromEntries(mapFiles.map(file => [dest + '/' + file, readFileSync(join(game, maker, file)).toString('base64')]))
  })
  expect(Object.keys(record(game)!.files).sort()).toEqual(mapFiles)
  expect(record(game)).toMatchObject({ revision: previous.revision + 1, registrationId: previous.registrationId })
  expect(registration(game)?.state).toBe('current')
  expect(task(game)).toMatchObject({ place: 'registered', item: null })
  const committed = record(game)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(record(game)).toEqual(committed)
})

room('installs only the three map exports and registration metadata on first registration', () => {
  const game = fixture()
  rmSync(join(game, dest), { recursive: true })
  rmSync(join(game, maker, 'registered.json'))
  revise(game)
  expect(registration(game)?.state).toBe('new')
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(readdirSync(join(game, dest)).sort()).toEqual(['.workbench-registration', 'asset.json', ...mapFiles])
  expect(record(game)).toMatchObject({ revision: 1, kind: 'map' })
  expect(registration(game)?.state).toBe('current')
})

room('widens the automatic preview frame from 448 to 896 and keeps the rest of asset.json', () => {
  const game = fixture()
  migrate(game)
  const layoutPath = join(game, dest, 'asset.json')
  const before = JSON.parse(readFileSync(layoutPath, 'utf8'))
  expect(before.motions['map-preview'].frameWidth).toBe(448)
  revise(game, 896)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  before.motions['map-preview'].frameWidth = 896
  expect(JSON.parse(readFileSync(layoutPath, 'utf8'))).toEqual(before)
  expect(record(game)?.assetJsonFields).toContainEqual(expect.objectContaining({ motion: 'map-preview', field: 'frameWidth', value: 896 }))
})

room('blocks a new preview with an incompatible manual frame width before publication', () => {
  const game = fixture()
  migrate(game)
  const layoutPath = join(game, dest, 'asset.json')
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
  layout.motions['map-preview'].frameWidth = 447
  writeFileSync(layoutPath, JSON.stringify(layout))
  const before = snapshot(game)
  const previous = record(game)
  revise(game, 896)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('motions.map-preview') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
  expect(record(game)).toEqual(previous)
})

room('preserves a user file that occupies the newly required ground PNG path', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  cpSync(join(game, maker, 'map-ground.png'), join(game, dest, 'map-ground.png'))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('map-ground.png') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
})

const checkpoints = [
  'before-originals', 'after-originals', 'before-publish', 'after-publish', 'before-commit', 'after-commit'
] as const satisfies readonly RegistrationCheckpoint[]

room.each(checkpoints)('recovers the complete map generation after interruption at %s', point => {
  const game = fixture()
  migrate(game)
  const before = snapshot(game)
  const previous = record(game)!
  revise(game)
  expect(registerMake(game, asset, { checkpoint: at => { if (at === point) throw new Error('interrupted') } })).toEqual({
    ok: false, message: 'interrupted'
  })
  expect(registration(game)?.state).toBe('recovery-needed')
  expect(task(game)?.item?.group).toBe('stopped')
  recoverAssetRegistrations([{ path: game }])
  const committed = point === 'after-commit'
  expect(record(game)?.revision).toBe(previous.revision + Number(committed))
  expect(snapshot(game)).toEqual(committed ? {
    ...before,
    ...Object.fromEntries(mapFiles.map(file => [dest + '/' + file, readFileSync(join(game, maker, file)).toString('base64')]))
  } : before)
  expect(registration(game)?.state).toBe(committed ? 'current' : 'update')
})
