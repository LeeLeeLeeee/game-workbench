import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mergeRoomDraft } from '../../src/main/maker/roomDraftMerge'
import { cleanRoomLayers, createBlankRoom, importRoomPicture, openRoom } from '../../src/main/maker/roomEditor'
import { pictureAt } from '../../src/shared/display'
import { mapPictureFile, type MapPicture } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { backgroundWarnings, placeBackground, roomFitsScreen } from '../../src/renderer/assets/maker/pictureEdit'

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

