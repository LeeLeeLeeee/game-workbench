import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readLibraryView, readNotices } from '../../src/main/aixel/library'
import { planAixelImport } from '../../src/main/assets/aixelImport'
import { readAixelBundle } from '../../src/main/assets/aixelBundle'
import { installFont, installUiSet, readScreenLook } from '../../src/main/maker/screenLook'
import { GAME_FONTS } from '../../src/shared/gameFonts'
import { readGameScreen } from '../../src/shared/gameScreen'
import { barCut, fontTimes, inkOver, needsUiFit, nineSlice, readUiParts, uiFiles } from '../../src/shared/screenUi'
import { publishAixelBundle } from '../fixtures/aixel-publish'

const resources = join(__dirname, '../../resources'), basic = join(resources, 'ui/basic')
const SET = '20900000-0000-4000-8000-000000000001'
let root: string, game: string, library: string
const entry = () => ({ id: 'mine', path: game, aixelLibrary: library })
const layout = JSON.parse(readFileSync(join(basic, 'asset.json'), 'utf8'))
const pictures = () => Object.fromEntries(readdirSync(basic).filter((file) => file.endsWith('.png')).map((file) => [file, readFileSync(join(basic, file))]))
const png = (width: number, height: number) => PNG.sync.write(new PNG({ width, height, fill: true }))
const send = (changes: { exportVersion?: number; gameId?: string; asset?: object; files?: Record<string, Buffer> } = {}) =>
  publishAixelBundle(join(library, 'exports', SET), 'lib', { assetId: SET, kind: 'ui', name: '노을 UI', exportVersion: changes.exportVersion ?? 1,
    exportedAt: '2026-12-24T00:00:00.000Z', profile: changes.gameId ? { gameId: changes.gameId, version: 1 } : null },
    { 'asset.json': Buffer.from(JSON.stringify(changes.asset ?? layout)), ...pictures(), ...changes.files })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-screen-look-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: '작업실', createdAt: '2026-12-23T00:00:00.000Z' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('reads drawn parts, a pixel font and bar heights, and refuses what the game would refuse', () => {
  const bar = { at: { left: 8, top: 8 }, style: 'bar', width: 80, height: 20 }
  const good = { version: 1, health: bar, boss: { at: { center: 0, top: 8 }, width: 200, height: 12 },
    ui: { health: { set: 'basic', part: 'bar' }, talk: { set: 'ui-20900000-1', part: 'window' } }, font: { id: 'neodgm', sizes: { damage: 2 } } }
  expect(readGameScreen(good)).toEqual(good)
  expect(readGameScreen({ version: 1, health: { at: { left: 8, top: 8 }, style: 'hearts' } })).not.toBeNull()
  for (const wrong of [
    { ui: {} }, { ui: { health: { set: 'basic', part: 'window' } } }, { ui: { hero: { set: 'basic', part: 'bar' } } }, { ui: { health: { set: '../basic', part: 'bar' } } },
    { font: {} }, { font: { id: 'neodgm', sizes: {} } }, { font: { id: 'neodgm', sizes: { damage: 1.5 } } }, { font: { id: 'neodgm', sizes: { damage: 5 } } },
    { health: { ...bar, height: 0 } }, { minimap: { at: { right: 8, top: 8 }, width: 84, height: 9 } }
  ]) expect(readGameScreen({ version: 1, ...wrong }), JSON.stringify(wrong)).toBeNull()
})

it('builds a box from whole dots: corners as drawn, the rest repeated and cut', () => {
  const pieces = nineSlice([8, 8], [2, 2, 3, 3], [12, 9])
  expect(pieces.filter(({ from }) => from[0] === 5 && from[1] === 5)).toEqual([{ from: [5, 5], to: [9, 6], size: [3, 3] }])
  expect(pieces.reduce((sum, { size }) => sum + size[0] * size[1], 0)).toBe(12 * 9)
  expect(pieces.filter(({ from, to }) => from[1] === 0 && to[1] === 0).map(({ to, size }) => [to[0], size[0]])).toEqual([[0, 2], [2, 3], [5, 3], [8, 1], [9, 3]])
  expect([barCut(74, 1), barCut(74, 0.5), barCut(74, 0.001), barCut(74, 0)]).toEqual([74, 37, 1, 0])
  expect(inkOver([240, 240, 240, 255], [1, 1], [0, 0, 0, 0])).not.toBe(inkOver([20, 20, 20, 255], [1, 1], [0, 0, 0, 0]))
  expect([fontTimes({ id: 'neodgm' }, 16, 'end'), fontTimes({ id: 'galmuri11' }, 12, 'end'), fontTimes({ id: 'neodgm', sizes: { end: 1 } }, 16, 'end')]).toEqual([2, 2, 1])
})

it('copies the app\'s set and a font with its licence into the game once, and never over a changed file', () => {
  expect(readScreenLook(entry(), basic)).toMatchObject({ sets: [{ key: 'basic', folder: null }], problems: [] })
  expect(existsSync(join(game, 'assets'))).toBe(false)
  expect(installUiSet(entry(), basic, 'basic')).toBe('basic')
  const window = join(game, 'assets/ui/basic/window.png')
  expect(readFileSync(window)).toEqual(readFileSync(join(basic, 'window.png')))
  writeFileSync(window, png(24, 24))
  installUiSet(entry(), basic, 'basic')
  expect(readFileSync(window)).toEqual(png(24, 24))
  expect(readScreenLook(entry(), basic).sets.map(({ key, folder }) => [key, folder])).toEqual([['game:basic', 'basic']])

  for (const font of GAME_FONTS) {
    installFont(game, join(resources, 'fonts'), font.id)
    const folder = join(game, 'assets/fonts', font.id)
    expect(readdirSync(folder).sort()).toEqual([font.file, 'OFL.txt', 'font.json'].sort())
    const about = JSON.parse(readFileSync(join(folder, 'font.json'), 'utf8'))
    expect(about).toMatchObject({ id: font.id, file: font.file, px: font.px, copyright: font.copyright })
    expect(about.license).toContain('SIL OPEN FONT LICENSE Version 1.1')
  }
  expect(() => installFont(game, join(resources, 'fonts'), '../neodgm')).toThrow('앱에 없는 글꼴')
  expect(readdirSync(join(game, 'assets/ui'))).toEqual(['basic'])
})

it('offers a UI set sent from aixel on the game screen only, each version in a folder of its own', () => {
  send()
  expect(readAixelBundle(join(library, 'exports', SET))).toMatchObject({ kind: 'ui', name: '노을 UI', parts: layout.parts })
  expect(readLibraryView(entry(), { gameId: 'mine' })).toMatchObject({
    entries: [], direct: [{ kind: 'ui', name: '노을 UI', source: { assetId: SET, exportVersion: 1 } }]
  })
  expect(readNotices(entry())).toMatchObject({ fresh: 0, newVersions: [] })
  expect(planAixelImport(join(library, 'exports', SET), game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('게임 화면') })
  const offered = () => readScreenLook(entry(), basic).sets.filter(({ aixel }) => aixel).map(({ key, folder, aixel }) => [key, folder, aixel!.exportVersion])
  expect(offered()).toEqual([[`aixel:${SET}`, null, 1]])
  expect(installUiSet(entry(), basic, `aixel:${SET}`)).toBe('ui-20900000-1')
  expect(offered()).toEqual([['game:ui-20900000-1', 'ui-20900000-1', 1]])
  send({ exportVersion: 2 })
  expect(offered()).toEqual([['game:ui-20900000-1', 'ui-20900000-1', 1], [`aixel:${SET}`, null, 2]])
  expect(installUiSet(entry(), basic, `aixel:${SET}`)).toBe('ui-20900000-2')
  expect(readdirSync(join(game, 'assets/ui')).sort()).toEqual(['ui-20900000-1', 'ui-20900000-2'])
  send({ gameId: 'other', exportVersion: 3 })
  expect(offered()).toHaveLength(2)
})

it('requires a visible tail below the overlap and keeps the selection mark within 12 pixels', () => {
  const bubble = { file: 'bubble.png', tail: { file: 'tail.png' }, slice: [4, 4, 4, 4] }
  const pointer = { file: 'pointer.png' }
  const asset = { ...layout, parts: { ...layout.parts, bubble, pointer } }
  const ui = { pointer: { set: 'basic', part: 'pointer' }, bubble: { set: 'basic', part: 'bubble' } }
  expect(readGameScreen({ version: 1, ui })).toEqual({ version: 1, ui })
  expect(readGameScreen({ version: 1, ui: { pointer: ui.bubble } })).toBeNull()
  expect(readUiParts({ parts: { bubble: { ...bubble, tail: undefined } } })).toBeNull()
  for (const [width, height, message] of [[13, 8, '고른 단추 표시'], [8, 4, '꼬리'], [8, 33, '꼬리']] as const) {
    send({ asset, files: { 'bubble.png': png(16, 16), 'tail.png': png(12, height), 'pointer.png': png(width, 9) } })
    expect(() => readAixelBundle(join(library, 'exports', SET))).toThrow(message)
  }
})

it('says which picture of a set is wrong, and still offers the others', () => {
  expect(uiFiles(readUiParts(layout)!)).toHaveLength(7)
  for (const [files, asset, why] of [
    [{ 'window.png': png(4, 4) }, layout, 'window.png'],
    [{ 'button-hover.png': png(30, 16) }, layout, '단추'],
    [{ 'bar-frame.png': Buffer.from('not a picture') }, layout, 'bar-frame.png'],
    [{}, { ...layout, parts: {} }, 'asset.json'],
    [{}, { ...layout, parts: { window: { file: '../window.png', slice: [1, 1, 1, 1] } } }, 'asset.json']
  ] as [Record<string, Buffer>, object, string][]) {
    send({ files, asset })
    expect(() => readAixelBundle(join(library, 'exports', SET)), why).toThrow(why)
    const { sets, problems } = readScreenLook(entry(), basic)
    expect(sets.map(({ key }) => key)).toEqual(['basic'])
    expect(problems.join()).toContain(why)
  }
})

it('같은 ID의 UI가 두 보관함에 있으면 임의로 고르거나 이미 받은 한 벌을 바꾸지 않는다', () => {
  send()
  const key = `aixel:${SET}`
  installUiSet(entry(), basic, key)
  const other = join(root, 'other')
  publishAixelBundle(join(other, 'exports', SET), 'other', { assetId: SET, kind: 'ui', name: '바다 UI' },
    { 'asset.json': Buffer.from(JSON.stringify(layout)), ...pictures() })
  writeFileSync(join(other, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'other', name: '바다' }))
  const pair = { ...entry(), aixelExtraLibraries: [other] }
  expect(readLibraryView(pair, { gameId: pair.id })).toMatchObject({ direct: [{ conflict: true }] })
  expect(() => installUiSet(pair, basic, key)).toThrow('찾을 수 없습니다')
  expect(() => installUiSet({ ...entry(), aixelLibrary: other }, basic, key)).toThrow('출처')
  expect(readScreenLook(pair, basic).sets[0].name).toBe('노을 UI')
})

it('installs the four-times originals, validates the pair and keeps one whole game pixel while alive', () => {
  const heart = { full: { file: 'full.png' }, empty: { file: 'empty.png' } }
  const bubble = { file: 'bubble.png', slice: [64, 64, 64, 64], tail: { file: 'tail.png' } }
  const parts = { ...layout.parts, heart, bubble, pointer: { file: 'pointer.png' } }
  const asset = { ...layout, display: 'smooth', parts }
  const files = { 'full.png': png(56, 56), 'empty.png': png(56, 56), 'pointer.png': png(48, 48), 'bubble.png': png(129, 129), 'tail.png': png(128, 128) }
  const read = () => readAixelBundle(join(library, 'exports', SET))
  send({ asset, files })
  expect(read()).toMatchObject({ display: 'smooth', parts })
  const folder = installUiSet(entry(), basic, `aixel:${SET}`)
  expect(readScreenLook(entry(), basic).sets.find(set => set.folder === folder)).toMatchObject({ display: 'smooth', parts })
  expect(readFileSync(join(game, 'assets/ui', folder, 'full.png')).equals(files['full.png'])).toBe(true)
  expect([0, .01, .5, 1].map(share => barCut(336, share, 4))).toEqual([0, 4, 168, 336])
  expect(readUiParts({ ...asset, parts: { heart: { full: heart.full } } })).toBeNull()
  expect(readUiParts({ ...asset, display: 'other' })).toBeNull()
  for (const [changes, message] of [
    [{ 'empty.png': png(55, 56) }, '같아야'],
    [{ 'full.png': png(57, 56), 'empty.png': png(57, 56) }, '56×56'],
    [{ 'pointer.png': png(49, 48) }, '48×48'],
    [{ 'tail.png': png(128, 129) }, '128×128']
  ] as [Record<string, Buffer>, string][]) {
    send({ asset, files: { ...files, ...changes } })
    expect(read).toThrow(message)
  }
  send({ asset: { ...layout, parts }, files })
  expect(read).toThrow('14×14')
  send({ asset: { ...asset, parts: { ...parts, heart: { full: heart.full } } }, files })
  expect(read).toThrow('parts.heart')
  send({ asset: { ...asset, parts: { ...parts, window: { ...layout.parts.window, slice: [1.5, 0, 0, 0] } } }, files })
  expect(read).toThrow('parts.window')
  send({ asset: { ...asset, parts: { ...parts, pointer: { file: 'none.png' } } }, files })
  expect(read).toThrow('none.png')
  send({ asset: { ...asset, display: '4x' }, files })
  expect(read).toThrow('display')
})

it('keeps stretch and tail overlap independent from the protected corners', () => {
  const bubble = { file: 'bubble.png', slice: [4, 4, 4, 4], stretch: true, tail: { file: 'tail.png', overlap: 2 } }
  const ui = { version: 1, kind: 'ui', parts: { bubble } }
  expect(readUiParts(ui)).toEqual(ui.parts)
  expect(readUiParts({ ...ui, parts: { bubble: { ...bubble, stretch: 1 } } })).toBeNull()
  for (const overlap of [-1, 1.2, 17]) {
    expect(readUiParts({ ...ui, parts: { bubble: { ...bubble, tail: { ...bubble.tail, overlap } } } })).toBeNull()
  }
  const parts = readUiParts(ui)!, plain = readUiParts({ ...ui, parts: { bubble: { ...bubble, stretch: false, tail: { file: 'tail.png' } } } })!
  expect([needsUiFit(parts, 'bubble'), needsUiFit(plain, 'bubble'), needsUiFit(parts, 'bar')]).toEqual([true, false, false])
  expect(nineSlice([5, 5], [1, 1, 1, 1], [8, 5], false)).toEqual(nineSlice([5, 5], [1, 1, 1, 1], [8, 5]))
  const scaled = nineSlice([5, 5], [1, 1, 1, 1], [8, 5], true)
  expect(scaled).toHaveLength(9)
  expect(scaled).toContainEqual({ from: [1, 1], to: [1, 1], size: [6, 3], sourceSize: [3, 3] })
})
