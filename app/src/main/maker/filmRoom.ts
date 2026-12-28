import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { firstAxis, type FilmLayer, type FilmPreview } from '../../shared/maker/filmRoom'
import { roomPictureOrder } from '../../shared/maker/map'
import type { Point } from '../../shared/maker/projection'
import { roomFootShadow } from '../../shared/maker/roomFootShadow'
import { roomImage, type RoomImage } from '../../shared/maker/roomGround'
import { cropRoomPicture, lightRoomImage, lightRoomPicture, lightRoomSprite, previewPicture, roomBackdrop, roomLights, roomLit, roomOutsideFloor } from '../../shared/maker/roomLight'
import { installedFilmRoom } from './roomEditor'
import { groundMotionPng } from './roomGroundMotion'

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

export function filmRoom(game: { id: string; path: string; name: string; displayName?: string }, name: string,
  send?: { first: Point; revision: string }): FilmPreview {
  const { title, edition, placement: map, props, frame, geometry, image, ground, pictures, outside, water } = installedFilmRoom(game.path, name)
  const { origin: [ox, oy], size: [width, height] } = geometry
  const layers: FilmLayer[] = []
  const notes: string[] = []
  const pngs = new Map<string, Buffer>([['preview.png', groundMotionPng(image)]])
  const files: Record<string, string> = { 'preview.png': hash(pngs.get('preview.png')!) }
  const add = (source: RoomImage, x: number, y: number, plane: FilmLayer['plane'], speed = 1, repeat?: 'x', durations?: number[]) => {
    const png = groundMotionPng(source)
    const digest = hash(png)
    const file = hash(digest + JSON.stringify(durations ?? [])) + '.png'
    pngs.set(file, png)
    files[file] = digest
    layers.push({ file, at: [x + ox, y + oy], plane, speed, repeat, durations })
  }
  const lights = roomLit(map) ? roomLights(frame.sprites, map.view) : []
  const brightness = roomLit(map) ? map.brightness ?? 100 : 100
  const ordered = roomPictureOrder(map.pictures ?? [])
  const back = ordered.some(p => p.layer === 'back')
  function placePictures(plane: 'back' | 'front') {
    for (const pic of ordered) {
      if (pic.layer !== plane) continue
      const source = pictures?.[pic.id]
      if (!source) throw new Error('방에 쓴 그림을 찾을 수 없습니다.')
      const cut = cropRoomPicture(source.image, pic.crop)
      const r = pic.resolution ?? 1
      const scaled = r === 1 ? cut : previewPicture(cut, r, { x: 0, y: 0, width: Math.ceil(cut.width / r), height: Math.ceil(cut.height / r) }, !!pic.repeat)
      add(lightRoomPicture(scaled, { lit: pic.lit, brightness: pic.brightness }, pic.at, lights, brightness), pic.at[0], pic.at[1], plane, pic.parallax, pic.repeat)
    }
  }
  const backdrop = roomBackdrop(map, -ox, -oy, width, height, lights)
  if (backdrop) add(backdrop, -ox, -oy, 'back')
  if (map.view === 'quarter') {
    const floor = roomOutsideFloor(back ? roomImage(1, 1) : frame.ground, map, ground, -ox, -oy, width, height, outside)
    add(lightRoomImage(floor, -ox, -oy, lights, brightness), -ox, -oy, 'back')
  }
  placePictures('back')
  if (back || map.view !== 'quarter') add(lightRoomImage(frame.ground, 0, 0, lights, brightness), 0, 0, 'back')
  if (water) {
    const { block: [w, h], groups } = water.motion
    for (const { rows, durations, places } of groups) for (const [x, y, row] of places) {
      const strip = roomImage(w * durations.length, h)
      for (let i = 0; i < durations.length; i++) {
        const cut = cropRoomPicture(water.image, [w * i, (rows[0] + row) * h, w, h])
        const lit = lightRoomImage(cut, x, y, lights, brightness)
        for (let j = 0; j < h; j++) strip.data.set(lit.data.subarray(j * w * 4, (j + 1) * w * 4), (j * strip.width + i * w) * 4)
      }
      add(strip, x, y, 'back', 1, undefined, durations)
    }
  }
  for (const s of frame.sprites) {
    const plane = s.layer > 0 ? 'front' : s.layer < 0 || map.view === 'side' ? 'back' : s.sortY + oy
    const shadow = roomFootShadow(map, { actors: {}, props }, s, frame.ground)
    if (shadow) add(lightRoomSprite(shadow.image, shadow.x, shadow.y, shadow.width, shadow.height, [], 100), shadow.x, shadow.y, plane)
    add(lightRoomSprite(s.prop.image, s.x, s.y, s.width, s.height, lights, brightness, s.prop.display), s.x, s.y, plane)
  }
  placePictures('front')
  if (map.version === 3 || map.view !== 'side' && map.props.length) notes.push('발 높이로 앞뒤를 정해 큰 소품을 가로지르거나 단차를 오를 때 가림이 달라질 수 있습니다.')
  if (ordered.some(p => p.prop) || frame.sprites.some(s => s.prop.layers?.length)) notes.push('흐르는 소품은 정지 그림으로 보냅니다.')
  const data = { version: 1, game: game.displayName ?? game.name, room: title || name, edition, key: hash(JSON.stringify([game.id, name])),
    view: map.view, size: geometry.size, notes, layers, files }
  const revision = hash(JSON.stringify(data))
  if (send) {
    if (revision !== send.revision) throw new Error('게임의 방이 바뀌었습니다. 창을 닫고 다시 확인해 주세요.')
    const [x, y] = send.first
    if (firstAxis(x, width - 320) !== x || firstAxis(y, height - 180) !== y) throw new Error('첫 화면의 위치를 확인해 주세요.')
    const id = randomUUID()
    const root = process.env.FILM_ROOMS || join(homedir(), '.workbench', 'film-rooms')
    mkdirSync(root, { recursive: true })
    const tmp = mkdtempSync(join(root, '.send-'))
    try {
      for (const [file, buf] of pngs) writeFileSync(join(tmp, file), buf)
      writeFileSync(join(tmp, 'room.json'), JSON.stringify({ ...data, first: [x, y], sent: Date.now(), id }))
      renameSync(tmp, join(root, id))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  const urls = send ? {} : Object.fromEntries([...pngs].map(([file, buf]) => [file, 'data:image/png;base64,' + buf.toString('base64')]))
  return { ...data, revision, pictures: urls }
}
