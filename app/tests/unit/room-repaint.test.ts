import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBlankRoom, importRoomPicture, openRoom, readRoomVersionPlacement, saveRoom, saveRoomVersion } from '../../src/main/maker/roomEditor'
import { normalizeRepaint, repaintHero, roomRepaint } from '../../src/main/maker/roomRepaint'
import { writeMapOutput } from '../../src/shared/maker/map'
import type { CameraView } from '../../src/shared/maker/kinds'
import { paintRoomTerrain, type RoomPlacement } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import { repaintEdges, repaintSource, repaintPrompt, replaceRepaint, type RepaintRequest } from '../../src/shared/maker/roomRepaint'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: async () => process.env }))

function png(width: number, height: number, color: (x: number, y: number) => number[]) {
  const picture = new PNG({ width, height })
  for (let i = 0; i < width * height; i++) picture.data.set(color(i % width, Math.floor(i / width)), i * 4)
  return PNG.sync.write(picture)
}

it('투명한 바깥은 지우고 반투명한 색은 살리며 빈 곳과 검은 번짐에 가장 가까운 새 색을 쓴다', () => {
  const old = roomImage(6, 1)
  old.data.fill(255)
  old.data[3] = 0
  old.data[7] = 153
  const result = normalizeRepaint(png(6, 1, x => [
    [50, 40, 10, 255], [9, 23, 70, 54], [80, 90, 100, 251],
    [100, 10, 5, 0], [0, 0, 0, 40], [140, 150, 160, 255]
  ][x]), old)
  expect(result.restoredPercent).toBe(0)
  expect([...result.image.data]).toEqual([0, 0, 0, 0, 9, 23, 70, 153, 80, 90, 100, 255,
    80, 90, 100, 255, 140, 150, 160, 255, 140, 150, 160, 255])
})

it('안쪽이 크게 비면 원래 색으로 복구해 알리고 비율이나 형식이 다르면 거절한다', () => {
  const old = roomImage(32, 16)
  old.data.fill(255)
  const result = normalizeRepaint(png(32, 16, x => [80, 90, 100, x < 4 || x >= 28 ? 255 : 0]), old)
  expect(result.restoredPercent).toBe(25)
  expect(result.image.data[16 * 4]).toBe(255)
  expect(() => normalizeRepaint(png(16, 16, () => [0, 0, 0, 0]), old)).toThrow('비율')
  expect(() => normalizeRepaint(Buffer.from('oops'), old)).toThrow('PNG')
})

let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-repaint-'))
  writeFileSync(join(game, 'project.godot'), '')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  // Use a local response instead of invoking the image provider.
  mkdirSync(join(game, 'tools/map'), { recursive: true })
  writeFileSync(join(game, 'tools/map/gen.sh'), 'cp "$1/../../../answer.png" "$2.png" && echo "{}" > "$2.json"')
  writeFileSync(join(game, 'answer.png'), png(64, 32, () => [60, 120, 90, 255]))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const run = (room: string, request: RepaintRequest) => roomRepaint(game, room, request, join(game, 'jobs'), game)
function save(room: string, placement: RoomPlacement) {
  const saved = saveRoom(game, room, randomUUID(), openRoom(game, room).revision, placement, true)
  if (!saved.ok) throw new Error(saved.message)
  return openRoom(game, room)
}
function setup(view: CameraView) {
  const made = createBlankRoom(game, { view, tileSize: 16, size: [20, 12] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const { room } = made
  const bg = importRoomPicture(game, room, { bytes: png(32, 16, () => [255, 125, 0, 255]), repaintDesign: true })
  if (!bg.ok) throw new Error(bg.message)
  const { revision, placement } = save(room, { ...openRoom(game, room).placement, pictures: [bg.picture] })
  const request = { action: 'start' as const, hash: bg.image.hash, revision, prompt: '밤 풍경으로' }
  return { room, placement, request, bg }
}

it.each(['side', 'top-down', 'quarter'] as const)('%s 방의 최신 통행과 지형을 지키고 새 판과 직전 판을 모두 복원한다', async view => {
  const { room, placement, request, bg } = setup(view)
  expect(repaintHero(game, room)).toBeNull()
  const started = await run(room, request)
  if (started.status !== 'running') throw new Error(started.status)
  expect(started.prompt).not.toContain('두 번째 그림')
  await expect(run(room, request)).rejects.toThrow('이전 배경')
  const palette = { ...placement, terrains: [...placement.terrains, { ...placement.terrains[0], id: 'sand', name: '모래' }] }
  const latest = save(room, writeMapOutput({
    ...paintRoomTerrain(palette, [[1, 1]], 'sand'), passEdits: [{ x: 3, y: 2, pass: 'block' }]
  }, {}))
  expect(latest.placement.terrainEdits).toHaveLength(1)
  expect(latest.placement.passEdits).toHaveLength(1)
  const { token } = started
  await vi.waitFor(async () => expect(await run(room, { action: 'status' })).toMatchObject({
    status: 'ready', token, size: [64, 32], image: { width: 32, height: 16 }
  }))
  await expect(run(room, { action: 'apply', token, revision: request.revision })).rejects.toThrow('바뀌었습니다')
  const applied = await run(room, { action: 'apply', token, revision: latest.revision })
  if (applied.status !== 'applied' || !applied.result.ok) throw new Error(JSON.stringify(applied))
  const next = replaceRepaint(latest.placement, bg.picture.id, applied.result.picture)
  const saved = save(room, next)
  expect(saved.placement).toEqual({ ...latest.placement, pictures: next.pictures })
  expect(saved.pictures?.[applied.result.picture.id].image.data[0]).toBe(60)
  const version = saveRoomVersion(game, room, saved.revision)
  if (!version.ok) throw new Error(version.message)
  const [after, before] = version.versions.versions
  expect(readRoomVersionPlacement(game, room, after.version)).toEqual(saved.placement)
  const original = readRoomVersionPlacement(game, room, before.version)
  expect(original).toEqual(latest.placement)
  expect(save(room, original!).placement).toEqual(latest.placement)
  expect(await run(room, { action: 'discard', token })).toEqual({ status: 'idle' })
})

it('여러 겹 옆뷰는 Paint로 안내하고 실패한 요청은 원본을 보존하고 지울 수 있다', async () => {
  const { room, placement, bg, request } = setup('side')
  expect(repaintSource({ ...placement, pictures: [bg.picture, { ...bg.picture, id: 'another' }] })).toBe('paint')
  writeFileSync(join(game, 'tools/map/gen.sh'), 'exit 1')
  const started = await run(room, request)
  if (started.status !== 'running') throw new Error(started.status)
  await vi.waitFor(async () => expect(await run(room, { action: 'status' })).toMatchObject({ status: 'failed' }))
  expect(openRoom(game, room).placement).toEqual(placement)
  expect(await run(room, { action: 'discard', token: started.token })).toEqual({ status: 'idle' })
})

it('비율이 다른 결과는 실패로 표시하고 다시 요청할 수 있다', async () => {
  const { room, placement, request } = setup('top-down')
  writeFileSync(join(game, 'answer.png'), png(16, 16, () => [60, 120, 90, 255]))
  const started = await run(room, request)
  if (started.status !== 'running') throw new Error(started.status)
  await vi.waitFor(async () => expect(await run(room, { action: 'status' })).toMatchObject({
    status: 'failed', message: expect.stringContaining('비율')
  }))
  expect(openRoom(game, room).placement).toEqual(placement)
  await run(room, { action: 'discard', token: started.token })
  writeFileSync(join(game, 'answer.png'), png(64, 32, () => [60, 120, 90, 255]))
  expect(await run(room, request)).toMatchObject({ status: 'running' })
  await vi.waitFor(async () => expect(await run(room, { action: 'status' })).toMatchObject({ status: 'ready' }))
})

it('받는 동안 배경을 바꾸면 최신 방을 열어도 이전 결과로 덮지 않는다', async () => {
  const { room, placement, request } = setup('quarter')
  const started = await run(room, request)
  if (started.status !== 'running') throw new Error(started.status)
  const next = importRoomPicture(game, room, { bytes: png(32, 16, () => [80, 60, 30, 255]), repaintDesign: true })
  if (!next.ok) throw new Error(next.message)
  const latest = save(room, { ...placement, pictures: [next.picture] })
  await vi.waitFor(async () => expect(await run(room, { action: 'status' })).toMatchObject({ status: 'ready' }))
  await expect(run(room, { action: 'apply', token: started.token, revision: latest.revision })).rejects.toThrow('바뀌었습니다')
  expect(openRoom(game, room).placement).toEqual(latest.placement)
})

it('길처럼 변한 위험 칸만 찾는다', () => {
  const { placement, bg } = setup('top-down')
  const map = { ...placement, pass: ['.!'] }
  const before = roomImage(32, 16), after = roomImage(32, 16)
  for (let i = 0; i < 512; i++) before.data.set(i % 32 < 16 ? [255, 255, 255, 255] : [0, 0, 80, 255], i * 4)
  after.data.fill(255)
  expect(repaintEdges(map, bg.picture, before, before).cells).toEqual([])
  expect(repaintEdges(map, bg.picture, before, after).cells).toEqual([[1, 0]])
})

it('그림 전체의 밝기만 바뀌면 위험 칸을 알리지 않고, 밝아진 그림에서도 길이 된 칸은 찾는다', () => {
  const { placement, bg } = setup('top-down')
  const map = { ...placement, pass: ['.!!!', '.!!!', '.!!!', '.!!!'] }
  const paint = (land: number, sea: number, lost = -1) => {
    const image = roomImage(64, 64)
    for (let i = 0; i < 4096; i++) {
      const x = Math.floor(i % 64 / 16), y = Math.floor(i / 1024)
      const c = !x || (x === 1 && y === lost) ? land : sea
      image.data.set([c, c, c, 255], i * 4)
    }
    return image
  }
  const before = paint(140, 60)
  expect(repaintEdges(map, bg.picture, before, paint(230, 150)).cells).toEqual([])
  expect(repaintEdges(map, bg.picture, before, paint(230, 150, 2)).cells).toEqual([[1, 2]])
  expect(repaintEdges(map, bg.picture, before, paint(70, 5, 2)).cells).toEqual([[1, 2]])
})

it('옆으로 되풀이되는 배경만 양 끝을 이어 달라고 부탁한다', () => {
  expect(repaintPrompt('밤', 32, 16, false)).not.toContain('왼쪽 끝')
  expect(repaintPrompt('밤', 32, 16, false, true)).toContain('왼쪽 끝과 오른쪽 끝')
})

it('동시에 두 번 부탁하면 한 번만 보내고, 끝나지 않는 요청은 시간이 지나면 지울 수 있다', async () => {
  const { room, request } = setup('quarter')
  writeFileSync(join(game, 'tools/map/gen.sh'), 'sleep 5')
  const sent = await Promise.allSettled([run(room, request), run(room, request)])
  expect(sent.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(await run(room, { action: 'status' })).toMatchObject({ status: 'running' })
  const record = join(game, 'jobs', readdirSync(join(game, 'jobs'))[0], 'job.json')
  const job = JSON.parse(readFileSync(record, 'utf8'))
  writeFileSync(record, JSON.stringify({ ...job, at: job.at - 21 * 60_000 }))
  expect(await run(room, { action: 'status' })).toMatchObject({ status: 'failed' })
  expect(await run(room, { action: 'discard', token: job.token })).toEqual({ status: 'idle' })
  const other = setup('quarter')
  expect(await run(other.room, { action: 'status' })).toEqual({ status: 'idle' })
})

it('AI가 같은 비율로 그릴 수 없는 긴 배경은 보내기 전에 막는다', async () => {
  const { room, placement } = setup('side')
  const long = importRoomPicture(game, room, { bytes: png(128, 16, () => [80, 60, 30, 255]) })
  if (!long.ok) throw new Error(long.message)
  const { revision } = save(room, { ...placement, pictures: [long.picture] })
  await expect(run(room, { action: 'start', hash: long.image.hash, revision, prompt: '밤' })).rejects.toThrow('3배')
  expect(await run(room, { action: 'status' })).toEqual({ status: 'idle' })
})
