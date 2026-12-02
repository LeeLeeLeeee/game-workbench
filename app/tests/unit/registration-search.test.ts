import { mkdirSync, mkdtempSync, readFileSync, renameSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { makeEffectMaterial } from '../../src/main/assets/effectMaterial'
import { registrationPreview, registerMake } from '../../src/main/assets/transfer'
import { readSettings, writeSettings } from '../../src/main/workbench'
import { copyV1RegistrationGame, skipUnlessRegistrationGames } from '../fixtures/registration-game'

let game: string
const char = 'archive_floor'
const maker = 'art/make/' + char
const old = 'assets/characters/' + char
const marker = '.workbench-registration'
const record = maker + '/registered-v2.json'

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-registration-search-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

function fixture() {
  copyV1RegistrationGame('ink-archive', game, char, [maker, old, 'palettes', '.workbench/settings.json'])
  const preview = registrationPreview(game, char)
  expect(registerMake(game, char, { approval: preview?.approval })).toEqual({ ok: true })
}

function move(to: string) {
  mkdirSync(dirname(join(game, to)), { recursive: true })
  renameSync(join(game, old), join(game, to))
}

const registration = it.skipIf(skipUnlessRegistrationGames('ink-archive'))

registration('requires an explicit complete search even if the old directory was deleted', async () => {
  fixture()
  rmSync(join(game, old), { recursive: true })
  expect(registrationPreview(game, char)).toMatchObject({ state: 'blocked', nextAction: 'find-registration' })
  expect(registerMake(game, char).ok).toBe(false)
  const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
  expect(await searchRegistration(game, char, 'start')).toMatchObject({ state: 'reinstall' })
  expect(registrationPreview(game, char)?.state).toBe('reinstall')
  expect(registerMake(game, char)).toEqual({ ok: true })
})

registration('finds an asset under another parent and links only at the global configured path', async () => {
  fixture()
  const before = JSON.parse(readFileSync(join(game, record), 'utf8'))
  const to = 'new-root/' + char
  move(to)
  const placed = readFileSync(join(game, to, 'tiles.png'))
  const { searchRegistration, linkRegistration } = await import('../../src/main/assets/registrationSearch')
  expect(await searchRegistration(game, char, 'start')).toMatchObject({ state: 'blocked', found: [to], expected: old })
  writeSettings(game, { ...readSettings(game), characterDir: 'new-root' })
  const found = await searchRegistration(game, char, 'start')
  expect(found).toMatchObject({ state: 'link', found: [to], expected: to, approval: expect.any(String) })
  mkdirSync(join(game, 'copy'))
  writeFileSync(join(game, 'copy', marker), readFileSync(join(game, to, marker)))
  expect(linkRegistration(game, char, found.approval).ok).toBe(false)
  expect(await searchRegistration(game, char, 'start')).toMatchObject({ state: 'blocked', found: expect.arrayContaining(['copy', to]) })
  rmSync(join(game, 'copy'), { recursive: true })
  const refreshed = await searchRegistration(game, char, 'start')
  expect(linkRegistration(game, char, refreshed.approval)).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(join(game, record), 'utf8'))).toMatchObject({ dir: to, revision: before.revision + 1, registrationId: before.registrationId })
  expect(readFileSync(join(game, to, 'tiles.png'))).toEqual(placed)
})

it.skipIf(process.platform !== 'darwin' || skipUnlessRegistrationGames('ink-archive'))(
  'links a decomposed Hangul registration path on macOS to the composed setting', async () => {
    fixture()
    const root = '그림'
    const decomposed = root.normalize('NFD')
    const to = root + '/' + char
    move(decomposed + '/' + char)
    expect(readdirSync(game)).toContain(decomposed)
    writeSettings(game, { ...readSettings(game), characterDir: root })
    const { searchRegistration, linkRegistration } = await import('../../src/main/assets/registrationSearch')
    const found = await searchRegistration(game, char, 'start')
    expect(found).toMatchObject({ state: 'link', found: [decomposed + '/' + char], expected: to })
    expect(linkRegistration(game, char, found.approval)).toEqual({ ok: true })
    expect(JSON.parse(readFileSync(join(game, record), 'utf8')).dir).toBe(to)
  }
)

registration('continues a bounded scan, ignores excluded trees and symlinks, and can cancel', async () => {
  fixture()
  const bytes = readFileSync(join(game, old, marker))
  rmSync(join(game, old), { recursive: true })
  const hidden = ['.git', '.godot', '.workbench/cache', 'art/make/another', 'folder/node_modules']
  for (const folder of hidden) {
    mkdirSync(join(game, folder), { recursive: true })
    writeFileSync(join(game, folder, marker), bytes)
  }
  symlinkSync(join(game, '.git'), join(game, 'link'))
  const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
  expect(await searchRegistration(game, char, 'start', 1)).toMatchObject({ state: 'more', remaining: expect.any(Array) })
  expect(await searchRegistration(game, char, 'cancel')).toMatchObject({ state: 'cancelled' })
  expect(registerMake(game, char).ok).toBe(false)
  expect(await searchRegistration(game, char, 'start', 1)).toMatchObject({ state: 'more' })
  expect(await searchRegistration(game, char, 'continue')).toMatchObject({ state: 'reinstall', found: [] })
})

registration('shows an unreadable marker and keeps reinstall blocked', async () => {
  fixture()
  rmSync(join(game, old), { recursive: true })
  mkdirSync(join(game, 'candidate'))
  writeFileSync(join(game, 'candidate', marker), '{')
  const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
  expect(await searchRegistration(game, char, 'start')).toMatchObject({ state: 'blocked', remaining: ['candidate/' + marker] })
  expect(registerMake(game, char).ok).toBe(false)
})

registration('protects a newly linked registration from effect material output even after the global root changes', async () => {
  fixture()
  const to = 'generated/asset-effects/character'
  const makerCharacter = 'art/make/character'
  renameSync(join(game, maker), join(game, makerCharacter))
  const characterRecord = join(game, makerCharacter, 'registered-v2.json')
  const previous = JSON.parse(readFileSync(characterRecord, 'utf8'))
  writeFileSync(characterRecord, JSON.stringify({ ...previous, asset: 'character', dir: 'assets/characters/character' }))
  move(to)
  writeSettings(game, { ...readSettings(game), characterDir: 'generated/asset-effects' })
  const { searchRegistration, linkRegistration } = await import('../../src/main/assets/registrationSearch')
  const found = await searchRegistration(game, 'character', 'start')
  expect(found).toMatchObject({ state: 'link', found: [to] })
  expect(linkRegistration(game, 'character', found.approval)).toEqual({ ok: true })
  const linked = JSON.parse(readFileSync(characterRecord, 'utf8'))
  expect(linked.dir).toBe(to)
  writeSettings(game, { ...readSettings(game), characterDir: 'assets/characters' })
  const source = join(game, 'assets/characters/source')
  mkdirSync(source, { recursive: true })
  writeFileSync(join(source, 'asset.json'), '{"version":1,"kind":"character"}')
  writeFileSync(join(source, 'walk.png'), readFileSync(join(game, to, 'tiles.png')))
  const before = readdirSync(join(game, to)).sort()
  expect(() => makeEffectMaterial(game, 'source', 'walk')).toThrow(/머티리얼 출력 위치가 등록 폴더와 겹칩니다.*generated\/asset-effects\/character/)
  expect(readdirSync(join(game, to)).sort()).toEqual(before)
})
