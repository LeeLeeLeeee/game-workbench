// 게임 설정 › 게임 팔레트 › aixel 팔레트 (aixel docs/contracts/palettes.md 6절): the game keeps a .gpl copy of one
// library palette version, its profile names that version, and a newer version is only announced.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readNotices } from '../../src/main/aixel/library'
import { paletteChoices, paletteUpdate, unlinkPalette, writePaletteCopy } from '../../src/main/aixel/palettes'
import { paletteRefProblem } from '../../src/shared/aixelImport'
import { writeProfile } from '../../src/main/aixel/profile'
import { saveRegistrationSettings } from '../../src/main/assets/registrationTransaction'
import { readPaletteFile } from '../../src/main/maker/palette'
import { readSettings } from '../../src/main/workbench'

let root = ''
let game = ''
let library = ''

const json = (file: string, value: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}
const palette = (paletteId: string, version: number, colors: string[], name = 'Pixel Knights 기본'): void =>
  json(join(library, 'palettes', `${paletteId}.json`), { schemaVersion: 1, paletteId, name, version, colors, updatedAt: '2026-12-10T09:00:00Z' })

/** What the 「aixel 팔레트」 choice does in the main process: copy, then save the settings. */
function use(paletteId: string): void {
  const copy = writePaletteCopy(game, library, paletteId)
  if ('message' in copy) throw new Error(copy.message)
  saveRegistrationSettings(game, { palette: copy.file, aixelPalette: { paletteId, version: copy.palette.version } })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aixel-palettes-'))
  game = join(root, 'game')
  library = join(root, 'library')
  json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null })
  writeFileSync(join(game, 'project.godot'), '')
  json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '작업실', createdAt: '2026-12-01T00:00:00.000Z' })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('lists the library palettes by name and names the unreadable ones', () => {
  palette('pixel-knights', 3, ['#101018', '#ece8d0', '#c03030'])
  palette('swamp', 1, ['#203020', '#80a060'], 'A 늪')
  json(join(library, 'palettes', 'broken.json'), { schemaVersion: 1, paletteId: 'other' })
  const choices = paletteChoices({ path: game, aixelLibrary: library }, readSettings(game))
  expect(choices.palettes.map((p) => [p.paletteId, p.version])).toEqual([['swamp', 1], ['pixel-knights', 3]])
  expect(choices.unreadable).toEqual(['broken'])
  expect(choices.linked).toBeNull()
  expect(paletteChoices({ path: game, aixelLibrary: null }, readSettings(game)).library).toBeNull()
})

it('copies the picked version into the game, links it in the settings and the profile', () => {
  palette('pixel-knights', 3, ['#101018', '#ece8d0', '#c03030'])
  use('pixel-knights')
  const settings = readSettings(game)
  expect(settings).toMatchObject({ palette: 'palettes/aixel/pixel-knights.gpl', aixelPalette: { paletteId: 'pixel-knights', version: 3 } })
  expect(readPaletteFile(game, 'palettes/aixel/pixel-knights.gpl')).toEqual({ ok: true, colors: ['#101018', '#ece8d0', '#c03030'] })
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 1 })
  const profile = JSON.parse(readFileSync(join(library, 'profiles', 'pk.json'), 'utf8')) as Record<string, unknown>
  expect(profile).toMatchObject({ palette: ['#101018', '#ece8d0', '#c03030'], paletteRef: { paletteId: 'pixel-knights', version: 3 } })
  expect(paletteChoices({ path: game, aixelLibrary: library }, settings).linked).toEqual(
    { paletteId: 'pixel-knights', name: 'Pixel Knights 기본', version: 3, latest: 3, changedColors: 0 })
})

it('announces a newer library version and replaces the copy only when asked', () => {
  palette('pixel-knights', 3, ['#101018', '#ece8d0', '#c03030'])
  use('pixel-knights')
  const game1 = { id: 'pk', path: game, aixelLibrary: library }
  expect(readNotices(game1).palette).toBeUndefined()
  palette('pixel-knights', 4, ['#101018', '#f0f0e0', '#c03030', '#3050c0'])
  expect(readNotices(game1).palette).toEqual({ paletteId: 'pixel-knights', name: 'Pixel Knights 기본', version: 3, latest: 4, changedColors: 2 })
  // Nothing changes until 「게임 팔레트 갱신」.
  expect(readPaletteFile(game, 'palettes/aixel/pixel-knights.gpl')).toMatchObject({ colors: ['#101018', '#ece8d0', '#c03030'] })
  use('pixel-knights')
  expect(readSettings(game).aixelPalette).toEqual({ paletteId: 'pixel-knights', version: 4 })
  expect(readPaletteFile(game, 'palettes/aixel/pixel-knights.gpl')).toMatchObject({ colors: ['#101018', '#f0f0e0', '#c03030', '#3050c0'] })
  expect(paletteUpdate(game1, readSettings(game))).toBeUndefined()
})

it('a plain file path drops the aixel link, and a palette the game cannot check is refused', () => {
  palette('pixel-knights', 3, ['#101018', '#ece8d0'])
  use('pixel-knights')
  saveRegistrationSettings(game, { palette: 'palettes/squad.gpl' })
  expect(readSettings(game).aixelPalette).toBeUndefined()
  palette('huge', 1, Array.from({ length: 65 }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`))
  expect(writePaletteCopy(game, library, 'huge')).toMatchObject({ message: expect.stringContaining('64색 이하') })
  expect(writePaletteCopy(game, library, 'gone')).toMatchObject({ message: expect.stringContaining('찾을 수 없습니다') })
  expect(writePaletteCopy(game, library, '../x')).toMatchObject({ message: expect.stringContaining('올바르지') })
})

// B01·B02 (W99): the game names 도토리-굴 3판 while the linked library has no such palette, or only up to 2판. The game
// settings, the library link and the profile write say so, and the person picks again or lets the reference go (the
// .gpl copy stays, and the profile then carries only its colours).
it('says when the linked library lacks the game palette or has only older versions, and lets the reference go', () => {
  palette('dotori', 3, ['#1e1614', '#ece8d0'])
  use('dotori')
  rmSync(join(library, 'palettes', 'dotori.json'))
  const settings = readSettings(game)
  const missing = paletteChoices({ path: game, aixelLibrary: library }, settings).linked
  expect(missing && paletteRefProblem(missing)).toBe('게임 팔레트 「dotori」 3판 · 이 라이브러리에 없음')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', paletteProblem: '게임 팔레트 「dotori」 3판 · 이 라이브러리에 없음' })
  palette('dotori', 2, ['#000000', '#ece8d0'])
  const older = paletteChoices({ path: game, aixelLibrary: library }, settings).linked
  expect(older && paletteRefProblem(older)).toBe('게임 3판 · 여기엔 2판까지')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'unchanged', paletteProblem: '게임 3판 · 여기엔 2판까지' })
  // A newer library version is 「게임 팔레트 갱신」, not a problem.
  palette('dotori', 4, ['#000000', '#ece8d0'])
  const newer = paletteChoices({ path: game, aixelLibrary: library }, settings).linked
  expect(newer && paletteRefProblem(newer)).toBeNull()
  expect(writeProfile(game, 'pk', library)).not.toHaveProperty('paletteProblem')

  rmSync(join(library, 'palettes', 'dotori.json'))
  unlinkPalette(game)
  expect(readSettings(game)).toMatchObject({ palette: 'palettes/aixel/dotori.gpl' })
  expect(readSettings(game).aixelPalette).toBeUndefined()
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written', version: 2 })
  const profile = JSON.parse(readFileSync(join(library, 'profiles', 'pk.json'), 'utf8')) as Record<string, unknown>
  expect(profile.palette).toEqual(['#1e1614', '#ece8d0'])
  expect(profile).not.toHaveProperty('paletteRef')
})

// W99 g1 review 7: with the profile not written by itself, a palette picked or let go leaves aixel on the old reference
// until 「게임 프로필 지금 쓰기」; the choices say so (with automatic writes the profile follows on its own).
it('says when the profile still names another palette and is not written by itself', () => {
  palette('dotori', 3, ['#1e1614', '#ece8d0'])
  use('dotori')
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written' })
  const choices = (auto: boolean) => paletteChoices({ id: 'pk', path: game, aixelLibrary: library, aixelProfileAuto: auto }, readSettings(game))
  expect(choices(false).unwritten).toBe(false)
  unlinkPalette(game)
  expect(choices(false).unwritten).toBe(true)
  expect(choices(true).unwritten).toBe(false)
  expect(writeProfile(game, 'pk', library)).toMatchObject({ status: 'written' })
  expect(choices(false).unwritten).toBe(false)
})
