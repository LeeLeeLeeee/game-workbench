import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { roomBackgroundLayers } from '../../src/main/maker/roomBackground'
import { alignPicture, alignTerrain, coveredTop, floorHeight, floorLabelX, standingLine } from '../../src/renderer/assets/maker/floorLine'
import { mergeRoomDraft } from '../../src/main/maker/roomDraftMerge'
import { cleanRoomLayers, createBlankRoom, importRoomPicture, keepRoomDraft, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { pictureAt } from '../../src/shared/display'
import { mapPictureFile, type MapPicture } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { backgroundWarnings, replaceSingleBackground, placeBackground, roomFitsScreen } from '../../src/renderer/assets/maker/pictureEdit'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

const game = mkdtempSync(join(tmpdir(), 'wb-layers-'))
let name: string
let room: RoomPlacement
beforeAll(() => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  const made = createBlankRoom(game, { view: 'side', tileSize: 15, size: [64, 36] }, 'left')
  if (!made.ok) throw new Error(made.message)
  name = made.room
  room = openRoom(game, name).placement
})
afterAll(() => rmSync(game, { recursive: true, force: true }))

function copy(assetId: string, skySpeed: number, ...ids: string[]) {
  const bytes = PNG.sync.write(new PNG({ width: 10, height: 270 }))
  const result = importRoomPicture(game, name, { bytes, pixel: true, depth: {
    assetId, exportVersion: 2, screenHeight: 270, skySpeed,
    layers: ids.map(id => ({ id, bytes, speed: 0.1, repeat: true, front: false }))
  } })
  if (!result.ok || !result.layers) throw new Error('copy')
  return result.layers
}

it('한 화면에 필요한 칸 수를 올림하고 가로나 세로가 한 칸만 더 커도 구분한다', () => {
  const fits = (width: number, height: number) =>
    roomFitsScreen({ size: [width, height], tileSize: 16 }, [480, 270])
  expect(fits(30, 17)).toBe(true)
  expect(fits(31, 17)).toBe(false)
  expect(fits(30, 18)).toBe(false)
})

it('새 하늘의 밑면을 유지하고 빠르기 1도 보존한다', () => {
  for (const speed of [0.1, 1]) {
    const [{ picture, image }] = copy('sky', speed, 'sky')
    const old: MapPicture = { ...picture, id: 'old', at: [0, -27] }
    const h = image.image.height
    const [sky] = placeBackground([old], [picture], { old: h + 27, [picture.id]: h })
    expect(sky.at[1] + h).toBe(270 + speed * 270)
    for (let y = 0; y <= 270; y++) {
      const top = pictureAt({ x: 0, y: sky.at[1] }, { x: 0, y }, sky).y - y
      expect(top <= 0 && top + h >= 270).toBe(true)
    }
  }
})

it('새 판의 배경으로 바꿔도 겹마다 정한 밝기를 지킨다', () => {
  const [sky, far] = copy('dusk', 0.1, 'sky', 'far')
  const heights = Object.fromEntries([sky, far].flatMap(({ picture, image }) => [[picture.id, image.image.height], [`old-${picture.id}`, image.image.height]]))
  const old = [{ ...sky.picture, id: `old-${sky.picture.id}`, brightness: 50 }, { ...far.picture, id: `old-${far.picture.id}` }]
  expect(placeBackground(old, [sky.picture, far.picture], heights).map(({ id, brightness }) => [id, brightness]))
    .toEqual([[sky.picture.id, 50], [far.picture.id, undefined]])
})

it('뒤 그림을 교체하거나 동시에 지워도 합친 그림의 순서를 지킨다', () => {
  const p: MapPicture = { id: 'p', at: [0, 0], file: mapPictureFile('p'), layer: 'back', order: 0 }
  const q = { ...p, id: 'q' }
  const bg = { ...p, id: 'bg', background: { assetId: 'a', exportVersion: 1, layer: 'sky' } }
  const next = { ...bg, id: 'next' }
  const withRows = (...pictures: MapPicture[]) => ({ ...room, pictures })
  const merge = (base: RoomPlacement, saved: RoomPlacement, draft: RoomPlacement) =>
    mergeRoomDraft(base, saved, draft, [], () => undefined).next.pictures
  expect(merge(withRows(p, bg), withRows(p, bg), withRows(next, p))).toEqual([next, p])
  expect(merge(withRows(p), withRows(q), withRows(bg, p))).toEqual([bg, q])
  expect(merge(withRows(bg, p), withRows(bg, p), withRows(p, bg))).toEqual([p, bg])
})

it('기둥의 불투명한 칸만 가리고 천장과 무관하게 풀만 내린다', () => {
  const data = new Uint8Array(80 * 60 * 4)
  const dot = (x: number, y: number) => { data[(y * 80 + x) * 4 + 3] = 255 }
  dot(1, 1)
  dot(12, 39)
  const front: MapPicture = { id: 'f', file: mapPictureFile('f'), layer: 'front', at: [0, 0], order: 0,
    background: { assetId: 'a', layer: 'grass', exportVersion: 1 } }
  const map = { ...room, tileSize: 10, size: [8, 6] as [number, number], pictures: [front], pass: ['........', '........', '........', '........', '########', '########'] }
  const warning = () => backgroundWarnings(map, { f: { hash: '', image: { width: 80, height: 60, data } } }, [40, 60], 10).covered
  expect(warning()).toEqual([{ id: 'f', feet: [[10, 40]], lower: 1 }])
  dot(12, 29)
  expect(warning()[0].lower).toBeNull()
  front.parallax = 2
  expect(warning()[0].feet).toEqual([[10, 40]])
})

it('한 번 묻고 복사본만 지우며 다른 방, 손수정, 되돌리기와 취소를 지킨다', () => {
  const [unused, other, edited, undo] = copy('clean', 0, 'one', 'two', 'three', 'four').map(row => row.picture)
  const path = (row: MapPicture) => join(game, 'art/make', name, '05-map', row.file)
  mkdirSync(join(game, 'art/make/other'))
  writeFileSync(join(game, 'art/make/other/map.json'), JSON.stringify({ pictures: [other] }))
  writeFileSync(path(edited), 'changed')
  const ask = vi.fn(() => false)
  cleanRoomLayers(game, name, [undo.id], ask)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(existsSync(path(unused))).toBe(true)
  cleanRoomLayers(game, name, [undo.id], () => true)
  expect([unused, other, edited, undo].map(row => existsSync(path(row)))).toEqual([false, true, true, true])
})


it('같은 자리를 옮기고 새 판으로 바꾼 두 창에서 고른 쪽 한 장과 다른 자리만 남긴다', () => {
  const picture = (id: string, exportVersion: number): MapPicture => ({
    id, file: mapPictureFile(id), layer: 'back', order: 0, at: [0, 0],
    singleBackground: { libraryId: 'lib', assetId: 'sea', name: '바다', exportVersion }
  })
  const first = picture('one', 1), other = picture('other', 1)
  const base = { ...room, pictures: [first, other] }
  const saved = { ...room, pictures: [{ ...first, at: [10, 32] as [number, number] }, other] }
  const size = { width: 640, height: 320 }
  const second = replaceSingleBackground(base.pictures, first.id, picture('two', 2), size)
  const draft = { ...room, pictures: replaceSingleBackground(second, 'two', picture('three', 3), size) }
  expect(mergeRoomDraft(base, saved, draft, [], () => 'saved').next.pictures).toEqual(saved.pictures)
  expect(mergeRoomDraft(base, saved, draft, [], () => 'mine').next.pictures).toEqual(draft.pictures)
})

it('서 있는 캐릭터 사이에서 화면에 보이는 가장 넓은 곳에 두 선의 이름을 둔다', () => {
  const actors = [{ x: 300, width: 50 }, { x: 50, width: 40 }]
  expect(floorLabelX(0, 400, actors, 1)).toBe(195)
  expect(floorLabelX(400, 1200, actors, 2)).toBe(950)
  expect(floorLabelX(100, 800, [], 1)).toBe(450)
})

it('그림의 서는 선은 잘라낸 위치와 해상도를 반영하고 맞추기 전에는 겹을 옮기지 않는다', () => {
  const folder = join(game, 'floor')
  mkdirSync(folder)
  const layers = [{ id: 'land', name: '모래', standingY: 101 }, { id: 'sky', name: '하늘', standingY: -1 }]
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({ layers }))
  const [land, sky] = roomBackgroundLayers(folder)
  expect(sky.standingY).toBeUndefined()
  const [back, ground] = copy('floor', 0, 'sky', 'land')
  const picture: MapPicture = { ...ground.picture, at: [0, 4], crop: [0, 21, 10, 200], resolution: 2 }
  expect(standingLine(picture, 270, land.standingY)).toBe(44)
  expect(standingLine(picture, 270, 221)).toBeUndefined()
  const next = alignPicture({ ...room, pictures: [back.picture, picture] }, picture, 28)
  expect(picture.at).toEqual([0, 4])
  expect(next.pictures).toEqual([back.picture, { ...picture, at: [0, 32] }])
})

it('이미 맞춘 배경을 다시 가져와도 옮긴 거리를 두 번 더하지 않고 새 선과의 차이만 제안한다', () => {
  const [sky, land] = copy('again', 0, 'sky', 'land')
  const heights = Object.fromEntries([sky, land].flatMap(({ picture, image }) =>
    [[picture.id, image.image.height], ['new-' + picture.id, image.image.height]]))
  const old = [sky.picture, land.picture]
  const start = standingLine(land.picture, 270, 242)!
  const aligned = alignPicture({ ...room, pictures: old }, land.picture, 300 - start).pictures!
  expect(standingLine(aligned[1], 270, 242)).toBe(300)
  const next = placeBackground(aligned, old.map(row => ({ ...row, id: 'new-' + row.id, background: { ...row.background!, exportVersion: 3 } })), heights)
  expect(next[1].at).toEqual(aligned[1].at)
  expect(standingLine(next[1], 270, 242)).toBe(300)
  expect(standingLine(next[1], 270, 245)).toBe(303)
})

it('바닥 지형을 올리면 캐릭터와 통행도 함께 옮기고 물건이 잘리면 막는다', () => {
  const floor = floorHeight(room)!
  expect(floor).toBeGreaterThan(30)
  const map: RoomPlacement = { ...room, actors: [{ tag: 'player', asset: 'a', at: [90, floor], order: 0, scale: 1 }],
    passEdits: [{ x: 2, y: 10, pass: 'block' }], pictures: [copy('fixed', 0, 'sky')[0].picture] }
  const next = alignTerrain(map, -2, {}, {})!
  expect(next.size).toEqual(map.size)
  expect(next.actors[0].at).toEqual([90, floor - 30])
  expect(next.passEdits[0].y).toBe(8)
  expect(next.pictures).toEqual(map.pictures)
  expect(next.passCheck).toBe('needed')
  expect(floorHeight(next)).toBe(floor - 30)
  expect(alignTerrain({ ...map, passEdits: [{ x: 2, y: 0, pass: 'block' }] }, -2, {}, {})).toBeUndefined()
})

it('그림을 내린 자리에 반복되는 하늘이 있는지, 투명한 줄이 남는지 가린다', () => {
  const [sky, land] = copy('strip', 0, 'sky', 'land')
  const map: RoomPlacement = { ...room, pictures: [{ ...sky.picture, repeat: 'x', at: [0, 0] }, land.picture] }
  const covered = () => coveredTop(map, land.picture, { [sky.picture.id]: sky.image }, [480, 270], land.picture.at[1] + 28)
  sky.image.image.data.fill(255)
  expect(covered()).toBe(true)
  sky.image.image.data.fill(0)
  expect(covered()).toBe(false)
})

it('칠한 기록이 있는 방의 지형도 올리고 내리며 그림은 그대로 둔다', () => {
  const [picture] = copy('painted', 0, 'land').map(row => row.picture)
  const terrainEdits = room.terrain.flatMap((row, y) => row.map((terrain, x) => ({ x, y, terrain })))
  const map: RoomPlacement = { ...room, terrainEdits, pictures: [picture] }
  for (const rows of [-1, 1]) {
    const next = alignTerrain(map, rows, {}, {})!
    expect(floorHeight(next)).toBe(floorHeight(room)! + rows * 15)
    expect(next.pictures).toEqual(map.pictures)
    expect(next.terrainEdits!.every(({ x, y, terrain }) => next.terrain[y][x] === terrain)).toBe(true)
  }
})

it('세로로 긴 방에서 느린 뒤 겹의 투명한 윗부분이 드러나면 덮는다고 보지 않는다', () => {
  const [far, land] = copy('tall', 0.5, 'far', 'land')
  const height = 540
  const image = { width: 480, height, data: new Uint8Array(480 * height * 4) }
  image.data.fill(255, 200 * 480 * 4)
  const ground: MapPicture = { ...land.picture, at: [0, 200], parallax: undefined }
  const covered = (parallax: number) => coveredTop({ ...room, pictures: [{ ...far.picture, at: [0, 0], repeat: 'x', parallax }, ground] },
    ground, { [far.picture.id]: { hash: '', image } }, [480, 270], 228)
  expect(covered(1)).toBe(true)
  expect(covered(0.5)).toBe(false)
})

it('두 창에서 그림과 다른 것을 고치면 합치고, 지형을 맞춘 방은 어느 쪽을 쓸지 묻고 맞춘 그대로 복구한다', () => {
  const made = createBlankRoom(game, { view: 'side', tileSize: 15, size: [64, 36] }, 'left')
  if (!made.ok) throw new Error(made.message)
  const added = importRoomPicture(game, made.room, { bytes: PNG.sync.write(new PNG({ width: 10, height: 270 })), pixel: true })
  if (!added.ok) throw new Error(added.message)
  const store = (next: RoomPlacement) => {
    const saved = saveRoom(game, made.room, randomUUID(), openRoom(game, made.room).revision, next, false)
    if (!saved.ok) throw new Error(saved.message)
  }
  store({ ...openRoom(game, made.room).placement, pictures: [added.picture] })
  const base = openRoom(game, made.room).placement
  const picture = base.pictures![0]
  const draft = keepRoomDraft(game, made.room, randomUUID(), alignPicture(base, picture, 28), base)
  store({ ...base, brightness: 80 })
  const merged = openRoom(game, made.room, draft).placement
  expect([merged.brightness, merged.pictures![0].at]).toEqual([80, [picture.at[0], picture.at[1] + 28]])

  const lifted = alignTerrain(merged, -2, {}, {})!
  const alone = openRoom(game, made.room, keepRoomDraft(game, made.room, randomUUID(), lifted, merged))
  expect([alone.recovery, floorHeight(alone.placement)]).toEqual([undefined, floorHeight(merged)! - 30])
  expect(alone.placement.pictures).toEqual(merged.pictures)

  const now = alone.placement
  const other = keepRoomDraft(game, made.room, randomUUID(), alignPicture(now, now.pictures![0], 5), now)
  store(alignTerrain(now, 1, {}, {})!)
  expect(openRoom(game, made.room, other).recovery?.conflicts.map(({ kind }) => kind)).toEqual(['room'])
})
