// 게임 설정 › 게임 화풍 (W79 plan 1절): the game names one saved version of a library style in its settings and its
// profile (`styleRef`); a newer version is only announced, and an older profile without the field still reads.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { writeProfile } from '../../src/main/aixel/profile'
import { styleChoices, styleToUse, syncPendingStyle, withStyleLock } from '../../src/main/aixel/styles'
import { saveRegistrationSettings } from '../../src/main/assets/registrationTransaction'
import { normalizeSettings, readSettings } from '../../src/main/workbench'

let root = ''
let game = ''
let library = ''

const json = (file: string, value: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}
const read = (file: string): Record<string, unknown> => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>

/** A content hash as aixel names style pictures; `id` is one hex digit. */
const hash = (id: string): string => id.repeat(64)
const picture = (id: string): string => join(library, 'styles', 'ink', 'images', `${hash(id)}.png`)

/** Saves a version the way aixel does (src/core/styles.ts): the archived copy, then the current file. */
function style(styleId: string, version: number, name: string, values: { shades?: number; edgeMidtones?: boolean; images?: string[]; palette?: { paletteId: string; version: number } | null } = {}): void {
  const doc = {
    schemaVersion: 1, styleId, version, name, description: '굵은 먹선', updatedAt: '2026-12-15T00:00:00Z',
    ...(values.shades === undefined ?
      { pixelization: { outline: { mode: 'one-color', color: '#1010af' }, dithering: 'off', edgeMidtones: values.edgeMidtones ?? false } } :
      {
        drawing: { outline: { mode: 'one-color', color: '#1010AF' }, shadingSteps: values.shades, lightDirection: 'upper-left', proportions: 'mannequin', detail: 'normal' },
        pixelization: { dithering: 'off', edgeMidtones: false }
      }),
    representativeImages: (values.images ?? ['a', 'b']).map((id) => ({ hash: hash(id), ext: 'png', name: `${id}.png`, width: 64, height: 64 })),
    paletteRef: values.palette ?? null
  }
  json(join(library, 'styles', styleId, `v${version}.json`), doc)
  json(join(library, 'styles', `${styleId}.json`), doc)
}
const tests = (records: { version: number | null; id: string; at: string }[]): unknown => ({
  schemaVersion: 1, nextNumber: records.length + 1,
  records: records.map(({ version, id, at }) => ({ version, image: { hash: hash(id), ext: 'png', name: 'test.png', width: 64, height: 64 }, createdAt: at }))
})
const choices = (written?: { styleId: string; version: number } | null) => styleChoices({ aixelLibrary: library }, readSettings(game), written)
const pick = (styleId: string | null): void => {
  const ref = styleId === null ? null : styleToUse(library, styleId)
  if (ref !== null && 'message' in ref) throw new Error(ref.message)
  saveRegistrationSettings(game, { aixelStyle: ref })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aixel-styles-'))
  game = join(root, 'game')
  library = join(root, 'library')
  json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null })
  writeFileSync(join(game, 'project.godot'), '')
  json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '작업실', createdAt: '2026-12-01T00:00:00.000Z' })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('tells an unlinked library, no styles and unreadable ones apart', () => {
  expect(styleChoices({ aixelLibrary: null }, readSettings(game), undefined)).toMatchObject({ library: null, styles: [], chosen: null })
  expect(choices()).toMatchObject({ library, styles: [], unreadable: [], chosen: null, unwritten: false })
  style('ink', 2, '먹선')
  style('flat', 1, '색면', { shades: 2 })
  json(join(library, 'styles', 'broken.json'), { schemaVersion: 1, styleId: 'other' })
  // Values aixel would refuse (src/core/styleValues.ts) make a style unreadable, by the name it carries.
  json(join(library, 'styles', 'empty.json'), { schemaVersion: 1, styleId: 'empty', version: 1, name: '빈 값', description: '', drawing: {}, pixelization: {}, representativeImages: [], paletteRef: null })
  json(join(library, 'styles', 'ink', 'tests.json'), tests([{ version: 2, id: 'f', at: '2026-12-15T01:00:00Z' }]))
  const list = choices()
  expect(list.styles).toEqual([{ styleId: 'ink', name: '먹선', version: 2, tests: 1 }, { styleId: 'flat', name: '색면', version: 1, tests: 0 }])
  expect(list.unreadable).toEqual(['빈 값', '이름을 읽을 수 없는 화풍'])
  expect(list.failed).toBeUndefined()
  // A styles path that cannot be listed is a failure, not 「화풍 없음」.
  rmSync(join(library, 'styles'), { recursive: true })
  writeFileSync(join(library, 'styles'), 'not a folder')
  expect(choices()).toMatchObject({ styles: [], failed: expect.any(String) })
})

it('saves the current version, writes styleRef into the profile and keeps the older style field null', () => {
  style('ink', 2, '먹선', { palette: { paletteId: 'rust', version: 1 } })
  json(join(library, 'palettes', 'rust', 'v1.json'), { schemaVersion: 1, paletteId: 'rust', name: '녹슨 종탑', version: 1, colors: ['#000000', '#ffffff'] })
  json(join(library, 'palettes', 'rust.json'), { schemaVersion: 1, paletteId: 'rust', name: '녹슨 종탑 새 이름', version: 2, colors: ['#000000', '#fefefe'] })
  json(join(library, 'styles', 'ink', 'tests.json'), tests([
    { version: 2, id: 'c', at: '2026-12-15T01:00:00Z' },
    { version: null, id: 'd', at: '2026-12-15T03:00:00Z' },
    { version: 2, id: 'e', at: '2026-12-15T02:00:00Z' }
  ]))
  pick('ink')
  expect(readSettings(game).aixelStyle).toEqual({ styleId: 'ink', version: 2, name: '먹선' })
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 1 })
  expect(read(join(library, 'profiles', 'pk.json'))).toMatchObject({ style: null, styleRef: { styleId: 'ink', version: 2 } })
  const chosen = choices({ styleId: 'ink', version: 2 })
  expect(chosen.unwritten).toBe(false)
  expect(chosen.chosen).toEqual({
    styleId: 'ink', name: '먹선', version: 2, latest: 2, found: true, changedValues: 0,
    test: picture('e'),
    examples: [picture('a'), picture('b')],
    palette: { name: '녹슨 종탑', same: false }
  })
  // The recommended version itself is gone: no other version's name stands in.
  rmSync(join(library, 'palettes', 'rust', 'v1.json'))
  expect(choices().chosen?.palette).toEqual({ name: null, same: false })
})

it('hands on the screen height a game sets, at the same version', () => {
  const file = join(library, 'profiles', 'pk.json')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 1 })
  expect(read(file)).not.toHaveProperty('screenHeight')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'unchanged', version: 1 })
  writeFileSync(join(game, 'project.godot'), '[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 1 })
  expect(read(file)).toMatchObject({ version: 1, screenHeight: 360 })
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'unchanged', version: 1 })
  writeFileSync(join(game, 'project.godot'), '')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 1 })
  expect(read(file)).not.toHaveProperty('screenHeight')
})

it('announces a newer version with the changed values and moves only when picked again', () => {
  style('ink', 2, '먹선', { shades: 3 })
  pick('ink')
  writeProfile(game, 'pk', library)
  style('ink', 3, '먹선', { edgeMidtones: true, images: ['a', 'b', 'c'] })
  const chosen = choices({ styleId: 'ink', version: 2 }).chosen
  expect(chosen).toMatchObject({ version: 2, latest: 3, found: true, changedValues: 2 })
  // The pictures are still those of the saved version.
  expect(chosen?.examples).toHaveLength(2)
  expect(readSettings(game).aixelStyle?.version).toBe(2)
  pick('ink')
  expect(readSettings(game).aixelStyle?.version).toBe(3)
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 2 })
  expect(read(join(library, 'profiles', 'pk.json'))).toMatchObject({ styleRef: { styleId: 'ink', version: 3 } })
})

it('keeps the saved name and version when the library no longer has them', () => {
  style('ink', 2, '먹선')
  pick('ink')
  rmSync(join(library, 'styles'), { recursive: true })
  expect(choices().chosen).toMatchObject({ styleId: 'ink', name: '먹선', version: 2, latest: null, found: false, examples: [], test: null })
  // A current file whose archived version is gone: the saved one is still missing, the newer one is not offered.
  style('ink', 3, '먹선 새 이름')
  expect(choices().chosen).toMatchObject({ name: '먹선', version: 2, latest: 3, found: false })
  rmSync(join(library, 'styles', 'ink', 'v3.json'))
  expect(styleToUse(library, 'ink')).toEqual({ message: '화풍 먹선 새 이름의 3판 보관본 없음 · aixel에서 다시 저장하세요.' })
  expect(styleToUse(library, 'gone')).toEqual({ message: '고른 화풍이 aixel에 없음 · 목록을 다시 읽었습니다.' })
  // Only the archive left: aixel cannot read it without the current file, so it is missing here too.
  style('ink', 2, '먹선')
  rmSync(join(library, 'styles', 'ink.json'))
  expect(choices().chosen).toMatchObject({ version: 2, latest: null, found: false })
})

it('records 「고르지 않음」 as null and tells it from a profile that does not name the choice yet', () => {
  style('ink', 2, '먹선')
  writeProfile(game, 'pk', library)
  // Never chosen: the profile has no styleRef and nothing is pending.
  expect(read(join(library, 'profiles', 'pk.json'))).not.toHaveProperty('styleRef')
  expect(choices(undefined).unwritten).toBe(false)
  pick('ink')
  expect(choices(undefined).unwritten).toBe(true)
  pick(null)
  expect(readSettings(game)).toMatchObject({ aixelStyle: null })
  expect(choices(undefined).unwritten).toBe(true)
  writeProfile(game, 'pk', library)
  expect(read(join(library, 'profiles', 'pk.json'))).toMatchObject({ styleRef: null })
  expect(choices(null).unwritten).toBe(false)
})

it('reads older settings and drops a style reference it cannot use', () => {
  expect(normalizeSettings({ palette: null })).not.toHaveProperty('aixelStyle')
  expect(normalizeSettings({ aixelStyle: null }).aixelStyle).toBeNull()
  expect(normalizeSettings({ aixelStyle: { styleId: '../x', version: 1 } })).not.toHaveProperty('aixelStyle')
  expect(normalizeSettings({ aixelStyle: { styleId: '-ink', version: 1 } })).not.toHaveProperty('aixelStyle')
  expect(normalizeSettings({ aixelStyle: { styleId: 'ink', version: 0 } })).not.toHaveProperty('aixelStyle')
  expect(normalizeSettings({ aixelStyle: { styleId: 'ink', version: 2 } }).aixelStyle).toEqual({ styleId: 'ink', version: 2, name: 'ink' })
  // A palette change keeps the style.
  saveRegistrationSettings(game, { aixelStyle: { styleId: 'ink', version: 2, name: '먹선' } })
  saveRegistrationSettings(game, { palette: 'palettes/game.gpl' })
  expect(readSettings(game).aixelStyle).toEqual({ styleId: 'ink', version: 2, name: '먹선' })
})

it('keeps a pending record while the profile does not name the style, under the lock aixel deletes with', async () => {
  style('ink', 2, '먹선')
  const pending = join(library, 'styles', 'game-defaults', 'pk.json')
  pick('ink')
  await withStyleLock(library, () => syncPendingStyle(library, 'pk', game, readSettings(game), '녹슨 종탑'))
  expect(read(pending)).toEqual({ schemaVersion: 1, gameId: 'pk', styleRef: { styleId: 'ink', version: 2 }, name: '녹슨 종탑', folderName: 'game' })
  expect(existsSync(join(library, 'styles', '.lock'))).toBe(false)
  // Once the profile names it, the record goes; 「고르지 않음」 leaves none either.
  writeProfile(game, 'pk', library)
  await withStyleLock(library, () => syncPendingStyle(library, 'pk', game, readSettings(game)))
  expect(existsSync(pending)).toBe(false)
  pick(null)
  await withStyleLock(library, () => syncPendingStyle(library, 'pk', game, readSettings(game)))
  expect(existsSync(pending)).toBe(false)
})

it('waits for a live holder of the style lock and clears one left by a stopped process', async () => {
  const lock = join(library, 'styles', '.lock')
  mkdirSync(join(lock, `${process.pid}-00000000-0000-4000-8000-000000000000`), { recursive: true })
  let done = false
  const waiting = withStyleLock(library, () => { done = true })
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(done).toBe(false)
  rmSync(lock, { recursive: true })
  await waiting
  expect(done).toBe(true)
  mkdirSync(join(lock, '999999-00000000-0000-4000-8000-000000000000'), { recursive: true })
  await withStyleLock(library, () => { done = false })
  expect(done).toBe(false)
  expect(existsSync(lock)).toBe(false)
})

it('ignores retired drawing values and counts a change to the normalized outline', () => {
  style('ink', 1, '먹선', { shades: 2 })
  pick('ink')
  style('ink', 2, '먹선', { shades: 5 })
  expect(choices().chosen).toMatchObject({ latest: 2, changedValues: 0 })
  const path = join(library, 'styles', 'ink.json')
  const newer = { ...read(path), pixelization: { outline: { mode: 'none' }, dithering: 'off', edgeMidtones: false } }
  json(path, newer)
  json(join(library, 'styles', 'ink', 'v2.json'), newer)
  expect(choices().chosen).toMatchObject({ latest: 2, changedValues: 1 })
  expect(read(path)).toEqual(newer)
})

it('goes on from the newest version folder when the profile cannot be read, and leaves no half-made folder', () => {
  const file = join(library, 'profiles', 'pk.json')
  mkdirSync(join(library, 'profiles', 'pk', 'v7'), { recursive: true })
  writeFileSync(file, '{"version": 7,')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 8 })

  // A folder a stopped write left, which cannot be replaced.
  const stuck = join(library, 'profiles', 'pk', 'v9')
  mkdirSync(stuck)
  writeFileSync(join(stuck, 'keep'), '')
  chmodSync(stuck, 0o500)
  style('ink', 1, '먹선')
  pick('ink')
  try { expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'failed' }) } finally { chmodSync(stuck, 0o700) }
  expect(readdirSync(join(library, 'profiles', 'pk')).filter((name) => name.endsWith('.tmp'))).toEqual([])
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 9 })
})
