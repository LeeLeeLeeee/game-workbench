import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished, vi } from 'vitest'
import { filmRoom } from '../../src/main/maker/filmRoom'
import { firstAxis } from '../../src/shared/maker/filmRoom'
import { roomImage } from '../../src/shared/maker/roomGround'

vi.mock('../../src/main/maker/roomEditor', () => ({ installedFilmRoom: () => {
  const ground = roomImage(400, 180)
  const image = roomImage(4, 2)
  image.data.set([1, 2, 3, 255, 4, 5, 6, 255], 16)
  return { title: '개울', edition: 2, placement: { view: 'top-down', props: [] },
    frame: { ground, sprites: [] }, geometry: { size: [400, 180], origin: [0, 0] }, image: ground, ground,
    water: { image, motion: { block: [1, 1], groups: [{ rows: [1, 1], durations: [70, 140], places: [[15, 8, 0], [16, 8, 0]] }] } } }
} }))

it('첫 화면을 방 안에 맞추고 방이 더 작으면 가운데에 놓는다', () => {
  expect([-8, 3.6, 310].map(x => firstAxis(x, 80))).toEqual([0, 4, 80])
  expect(firstAxis(0, -40)).toBe(-20)
})

it('미리 보기와 잘못된 요청은 쓰지 않고, 보내면 물의 컷과 시간, 두 자리와 첫 화면을 남긴다', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-film-'))
  vi.stubEnv('FILM_ROOMS', root)
  onTestFinished(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }) })
  const game = { id: 'one', name: '시내', path: '/private/game' }
  const { revision } = filmRoom(game, 'creek')
  expect(() => filmRoom(game, 'creek', { revision, first: [81, 0] })).toThrow('첫 화면')
  expect(() => filmRoom(game, 'creek', { revision: 'old', first: [0, 0] })).toThrow('바뀌었습니다')
  expect(readdirSync(root)).toEqual([])
  filmRoom(game, 'creek', { revision, first: [70, 0] })
  const dir = join(root, readdirSync(root)[0])
  const raw = readFileSync(join(dir, 'room.json'), 'utf8')
  expect(raw).not.toContain(game.path)
  const room = JSON.parse(raw)
  expect(room).toMatchObject({ version: 1, edition: 2, first: [70, 0], room: '개울' })
  const [, a, b] = room.layers
  expect(a).toMatchObject({ at: [15, 8], durations: [70, 140] })
  expect(b).toMatchObject({ at: [16, 8], file: a.file })
  expect([...PNG.sync.read(readFileSync(join(dir, a.file))).data]).toEqual([1, 2, 3, 255, 4, 5, 6, 255])
})
