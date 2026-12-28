import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { sha256 } from '../../src/main/infra/jsonStore'
import { readBackgrounds, readLibraryView, readNotices } from '../../src/main/aixel/library'
import { planAixelImport } from '../../src/main/assets/aixelImport'
import { readAixelBundle } from '../../src/main/assets/aixelBundle'
import { identifyRoomBackgrounds, importRoomBackground, roomBackgroundLayers } from '../../src/main/maker/roomBackground'
import { roomChangeCount, sameRoomVersion } from '../../src/shared/maker/roomVersions'
import { createBlankRoom, sameRegisteredRoom, importRoomPicture, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { mapCanvas } from '../../src/shared/maker/map'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { placementPath } from '../fixtures/rooms'

const MINE = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
let root: string, game: string, library: string, room: string
const png = (width: number, height: number, color: (x: number, y: number) => number[] = () => [90, 120, 60, 255]): Buffer => {
  const image = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set(color(x, y), (y * width + x) * 4)
  return PNG.sync.write(image)
}
const send = (assetId: string, gameId: string, picture = png(640, 200), asset: object = { version: 1, kind: 'background' }) =>
  publishAixelBundle(join(library, 'exports', assetId), 'lib', { assetId, kind: 'background', name: '숲 배경', profile: { gameId, version: 1 } },
    { 'asset.json': Buffer.from(JSON.stringify(asset)), 'background.png': picture })
const entry = () => ({ id: 'mine', path: game, aixelLibrary: library })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-pictures-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: '작업실', createdAt: '2026-12-23T00:00:00.000Z' }))
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [40, 20] }, 'right')
  if (!made.ok) throw new Error(made.message)
  room = made.room
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('이미 놓은 배경도 겹 ID로 aixel 이름을 찾을 수 있다', () => {
  const layers = [{ id: 'sky', name: '하늘' }, { id: 'mill', name: '풍차 건물' }]
  send(MINE, 'mine', png(10, 10), { version: 1, kind: 'background', layers })
  const [{ folder }] = readBackgrounds(entry())
  expect(roomBackgroundLayers(folder)).toEqual(layers)
  writeFileSync(join(folder, 'asset.json'), '{}')
  expect(roomBackgroundLayers(folder)).toEqual([])
})

it('W159: copies a background sent for this game into the room, byte for byte', () => {
  const picture = png(640, 200, (x) => [x % 256, 3, 4, x % 9 ? 255 : 3])
  send(MINE, 'mine', picture)
  send(OTHER, 'other')
  expect(readBackgrounds(entry()).map(({ source }) => source.assetId)).toEqual([MINE])
  const placed = importRoomBackground(entry(), room, MINE)
  expect(placed).toMatchObject({ ok: true, picture: { id: 'background', file: 'pictures/background.png', at: [0, 0], layer: 'back', order: 0, lit: true } })
  expect(readFileSync(join(dirname(placementPath(game, room)), 'pictures/background.png'))).toEqual(picture)
  expect(importRoomBackground(entry(), room, MINE)).toMatchObject({ ok: true, picture: { id: 'background-2' } })
  expect(importRoomBackground(entry(), room, OTHER)).toMatchObject({ ok: false, message: expect.stringContaining('찾을 수 없습니다') })
})

it('keeps the name of a replaced background taken after the room is copied without its first picture', () => {
  const path = placementPath(game, room)
  const first = importRoomPicture(game, room, { bytes: png(640, 320) })
  if (!first.ok) throw new Error(first.message)
  const slot = first.picture.id
  const next = { ...first.picture, id: 'next', file: 'pictures/next.png',
    singleBackground: { slot, libraryId: 'lib', assetId: MINE, name: '바다', exportVersion: 2 } }
  renameSync(join(dirname(path), first.picture.file), join(dirname(path), next.file))
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), pictures: [next] }))
  const added = importRoomPicture(game, room, { bytes: png(640, 320) })
  if (!added.ok) throw new Error(added.message)
  expect(added.picture.id).not.toBe(slot)
  const opened = openRoom(game, room)
  expect(saveRoom(game, room, '99999999-9999-4999-8999-999999999999', opened.revision,
    { ...opened.placement, pictures: [...opened.placement.pictures!, added.picture] }, false)).toMatchObject({ ok: true })
})

it('W175: a background larger than the room is shrunk to it, and one drawn in pixels stays at 1×', () => {
  const wide = png(1280, 360)
  send(MINE, 'mine', wide)
  expect(importRoomBackground(entry(), room, MINE)).toMatchObject({ ok: true, picture: { display: 'smooth', resolution: 2 } })
  send(MINE, 'mine', wide, { version: 1, kind: 'background', pixel: true })
  const placed = importRoomBackground(entry(), room, MINE)
  expect(placed).toMatchObject({ ok: true, picture: { id: 'background-2', at: [0, 0] }, image: { image: { width: 1280, height: 360 } } })
  expect(placed.ok && placed.picture).not.toHaveProperty('display')
  expect(placed.ok && placed.picture).not.toHaveProperty('resolution')
})

it('W190: a pixel drawing a little larger than the room stays at 1×, and a painting is shrunk to it', () => {
  const place = (picture: Buffer) => {
    const source = join(root, 'ground.png')
    writeFileSync(source, picture)
    const placed = importRoomPicture(game, room, source)
    if (!placed.ok) throw new Error(placed.message)
    return placed.picture
  }
  // The room is 640×320.
  const dots = place(png(640, 360, (x, y) => y < 40 ? [0, 0, 0, 0] : [(x % 16) * 16, (y % 16) * 16, 40, 255]))
  expect(dots).toMatchObject({ at: [0, 0], layer: 'back' })
  expect(dots).not.toHaveProperty('display')
  expect(dots).not.toHaveProperty('resolution')
  const shrunk = { display: 'smooth', resolution: 1.2 }
  expect(place(png(640, 360, (x, y) => [x % 256, y % 256, 40, 255]))).toMatchObject(shrunk)
  // Few colours, but partly see-through: not drawn dot by dot.
  expect(place(png(640, 360, (x) => [90, 120, 60, x % 2 ? 255 : 128]))).toMatchObject(shrunk)
})

it('W159: a background is not an asset to import, so the list and its count leave it out', () => {
  send(MINE, 'mine')
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'mine' })).toMatchObject({ state: 'ready', entries: [] })
  expect(readNotices(entry())).toMatchObject({ fresh: 0, newVersions: [] })
  expect(JSON.stringify(planAixelImport(join(library, 'exports', MINE), game))).toContain('방 그림')
})

it('W159: refuses a background whose files do not match their record', () => {
  const folder = join(library, 'exports', MINE)
  send(MINE, 'mine', png(4, 4), { version: 1, kind: 'prop' })
  expect(() => readAixelBundle(folder)).toThrow('배경 종류')
  send(MINE, 'mine', Buffer.from('not a picture'))
  expect(() => readAixelBundle(folder)).toThrow('PNG')
  send(MINE, 'mine')
  writeFileSync(join(folder, 'background.png'), png(640, 201))
  expect(() => readAixelBundle(folder)).toThrow('SHA-256')
  expect(importRoomBackground(entry(), room, MINE)).toMatchObject({ ok: false })
})

function writeDesign(folder: string, width: number, height: number, box: number[]) {
  mkdirSync(join(folder, '01-design'), { recursive: true })
  mkdirSync(join(folder, '02-pixel'), { recursive: true })
  writeFileSync(join(folder, '01-design/design.png'), png(width, height))
  writeFileSync(join(folder, '02-pixel/terrain.json'), JSON.stringify({ designBox: [...box, width, height] }))
  const status = JSON.parse(readFileSync(join(folder, 'status.json'), 'utf8')) as { steps: Record<string, object> }
  status.steps['01-design'] = { state: 'done', attempt: 1, startedAt: '2026-12-23T00:00:00.000Z', endedAt: '2026-12-23T00:00:00.000Z',
    handled: [], outputs: [{ file: '01-design/design.png', label: '디자인' }], candidates: [], checks: [], message: null }
  writeFileSync(join(folder, 'status.json'), JSON.stringify(status))
}

it('rebuilds a quarter design at 1× without replacing a saved picture', () => {
  const made = createBlankRoom(game, { view: 'quarter', tileSize: 16, size: [20, 12] }, 'left')
  if (!made.ok) throw new Error(made.message)
  const name = made.room
  writeDesign(join(game, 'art/make', name), 288, 160, [16, 16, 256, 128])
  const old = importRoomPicture(game, name, null)
  if (!old.ok) throw new Error(old.message)
  const previous = join(dirname(placementPath(game, name)), old.picture.file)
  const bytes = png(256, 128)
  writeFileSync(previous, bytes)
  const opened = openRoom(game, name)
  const next = importRoomPicture(game, name, null)
  if (!next.ok) throw new Error(next.message)
  expect(next.picture.at).toEqual([-16, -16])
  expect(next.picture).not.toHaveProperty('resolution')
  expect(next.image.image).toMatchObject({ width: 288, height: 160 })
  expect(readFileSync(previous)).toEqual(bytes)
  expect(saveRoom(game, name, '99999999-9999-4999-8999-999999999999', opened.revision,
    { ...opened.placement, pictures: [next.picture] }, false)).toMatchObject({ ok: true })
  expect(importRoomPicture(game, name, null)).toMatchObject({ ok: false })
})

it('W159: places the whole design so that the part under the floor stays on the floor', () => {
  const folder = join(game, 'art/make', room)
  const [width, height] = mapCanvas(openRoom(game, room).placement)
  expect([width, height]).toEqual([640, 320])
  writeDesign(folder, 1600, 1000, [160, 100, 1280, 640])
  expect(importRoomPicture(game, room, 'concept')).toMatchObject({ ok: true,
    picture: { id: 'concept', at: [-80, -50], display: 'smooth', resolution: 2, lit: true }, image: { image: { width: 1600, height: 1000 } } })
  // A design smaller than the room is enlarged in the copy.
  writeDesign(folder, 400, 250, [40, 25, 320, 160])
  const small = importRoomPicture(game, room, 'concept')
  expect(small).toMatchObject({ ok: true, picture: { id: 'concept-2', at: [-80, -50] }, image: { image: { width: 800, height: 500 } } })
  expect(small.ok && small.picture).not.toHaveProperty('resolution')
  // The design cut to the floor stays as it was.
  expect(importRoomPicture(game, room, null)).toMatchObject({ ok: true, picture: { id: 'design-background', at: [0, 0] }, image: { image: { width, height } } })
})

it('W159: a cut that leaves its picture is reported and keeps the room from going into the game', () => {
  send(MINE, 'mine')
  const placed = importRoomBackground(entry(), room, MINE)
  if (!placed.ok) throw new Error(placed.message)
  const opened = openRoom(game, room)
  const saved = saveRoom(game, room, '99999999-9999-4999-8999-999999999999', opened.revision,
    { ...opened.placement, pictures: [{ ...placed.picture, crop: [600, 0, 41, 10] }] }, false)
  expect(saved).toMatchObject({ ok: true })
  expect(openRoom(game, room)).toMatchObject({ warnings: [expect.stringContaining('그림 밖')] })
})

it('한 장 배경의 원본과 판을 보존하고, 기록이 없으면 유일하게 일치하는 파일만 알아본다', () => {
  send(MINE, 'mine')
  const placed = importRoomBackground(entry(), room, MINE)
  if (!placed.ok) throw new Error(placed.message)
  const source = { libraryId: 'lib', assetId: MINE, name: '숲 배경', exportVersion: 1 }
  expect(placed.picture.singleBackground).toEqual(source)
  const opened = openRoom(game, room)
  expect(saveRoom(game, room, '99999999-9999-4999-8999-999999999999', opened.revision,
    { ...opened.placement, pictures: [placed.picture] }, false)).toMatchObject({ ok: true })
  const saved = openRoom(game, room)
  expect(saved.placement.pictures?.[0].singleBackground).toEqual(source)
  const legacy = () => {
    const snapshot = structuredClone(saved)
    delete snapshot.placement.pictures![0].singleBackground
    identifyRoomBackgrounds(entry(), snapshot)
    return snapshot.placement.pictures![0].singleBackground
  }
  expect(legacy()).toEqual(source)
  const bare = structuredClone(saved.placement)
  delete bare.pictures![0].singleBackground
  expect(sameRoomVersion(bare, saved.placement)).toBe(true)
  expect(roomChangeCount(bare, saved.placement)).toBe(0)
  expect(sameRegisteredRoom({ ...bare }, saved.placement)).toBe(true)
  send(OTHER, 'mine')
  expect(legacy()).toBeUndefined()
  const ambiguous = structuredClone(saved)
  ambiguous.placement = bare
  identifyRoomBackgrounds(entry(), ambiguous)
  expect(ambiguous.pictures![placed.picture.id].chooseBackground).toBe(true)
  send(MINE, 'mine', png(300, 150))
  ambiguous.pictures![placed.picture.id].copiedAt = Date.now() - 60000
  identifyRoomBackgrounds(entry(), ambiguous)
  expect(bare.pictures![0].singleBackground).toBeUndefined()
  send(OTHER, 'mine', png(100, 100))
  writeFileSync(join(library, 'exports', MINE, 'background.png'), png(200, 100))
  expect(legacy()).toBeUndefined()
  identifyRoomBackgrounds(entry(), saved)
  expect(saved.placement.pictures?.[0].singleBackground).toEqual(source)
})

it.each(['top-down', 'quarter', 'side'] as const)('%s 방에서 한 장으로 놓은 겹 배경만 원본을 알아본다', view => {
  const picture = png(64, 32)
  const layers = ['sky', 'sea'].map(id => ({ id, name: id, file: `layer-${id}.png`, speed: 0.2, sha256: sha256(picture) }))
  publishAixelBundle(join(library, 'exports', MINE), 'lib', { assetId: MINE, kind: 'background', name: '바다', profile: { gameId: 'mine', version: 1 } },
    { 'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'background', layers })), 'background.png': picture })
  for (const layer of layers) writeFileSync(join(library, 'exports', MINE, layer.file), picture)
  expect(readAixelBundle(readBackgrounds(entry())[0].folder).kind).toBe('background')
  const snapshot = openRoom(game, room)
  const placed = importRoomPicture(game, room, { bytes: picture })
  if (!placed.ok) throw new Error(placed.message)
  snapshot.placement.view = view
  snapshot.placement.pictures = [placed.picture]
  snapshot.pictures = { [placed.picture.id]: placed.image }
  identifyRoomBackgrounds(entry(), snapshot)
  expect(placed.picture.singleBackground?.assetId).toBe(view === 'side' ? undefined : MINE)
})
