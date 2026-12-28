import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished, vi } from 'vitest'
import { filmRoom } from '../../src/main/maker/filmRoom'
import { firstAxis } from '../../src/shared/maker/filmRoom'
import { roomSprites } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'

vi.mock('../../src/main/maker/roomEditor', () => ({ installedFilmRoom: (_: string, name: string) => {
  const ground = roomImage(400, 180)
  const image = roomImage(4, 2)
  image.data.set([1, 2, 3, 255, 4, 5, 6, 255], 16)
  if (name === 'dusk') {
    image.data.set([200, 120, 80, 255])
    ground.data.set([140, 100, 60, 255])
    const placement = { view: 'side', props: [], pictures: [{ id: 'sky', at: [0, 0], layer: 'back', order: 0, brightness: 50, lit: false }] }
    return { title: '노을', edition: 1, placement, pictures: { sky: { image } }, frame: { ground, sprites: [] },
      geometry: { size: [400, 180], origin: [0, 0] }, image: ground, ground }
  }
  if (name === 'post' || name === 'smooth') {
    const post = roomImage(8, 24)
    post.data.fill(255)
    if (name === 'smooth') for (let i = 0; i < post.data.length; i += 8) post.data.set([0, 0, 0, 255], i)
    const props = { post: { image: post, anchor: [4, 24], footprint: [1, 1], ...(name === 'smooth' && { display: 'smooth' }) } }
    const placement = { view: 'top-down', version: 2, tileSize: 16, size: [4, 4], footShadows: true, props: [{ name: 'post', x: 1, y: 1, ...(name === 'smooth' && { scale: 0.5 }) }], actors: [], exits: [] }
    return { title: '기둥', edition: 1, placement, props, ground, image: ground, geometry: { size: [400, 180], origin: [0, 0] },
      frame: { ground, sprites: roomSprites(placement as never, props as never) } }
  }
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

it('방을 보낼 때 빛을 받지 않는 배경만 어둡게 하고 땅은 그대로 보낸다', () => {
  const { layers, pictures } = filmRoom({ id: 'one', name: '나루', path: '/private/game' }, 'dusk')
  const first = layers.map(({ file }) => [...PNG.sync.read(Buffer.from(pictures[file].split(',')[1], 'base64')).data.subarray(0, 4)])
  expect(first).toEqual([[100, 60, 40, 255], [140, 100, 60, 255]])
})

it('소품의 발밑 그림자를 소품 바로 뒤에 같은 발 높이로 보낸다', () => {
  const { layers, pictures } = filmRoom({ id: 'one', name: '시내', path: '/private/game' }, 'post')
  const [shadow, post] = layers.slice(-2)
  expect(shadow.plane).toBe(post.plane)
  const { data, width, height } = PNG.sync.read(Buffer.from(pictures[shadow.file].split(',')[1], 'base64'))
  expect([width, height]).toEqual([10, 2])
  expect([...data.subarray(16, 20)]).toEqual([0, 0, 0, 102])
})

it('매끄러운 소품은 방 화면처럼 줄여 보낸다', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-film-'))
  vi.stubEnv('FILM_ROOMS', root)
  onTestFinished(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }) })
  const game = { id: 'one', name: '시내', path: '/private/game' }
  filmRoom(game, 'smooth', { revision: filmRoom(game, 'smooth').revision, first: [0, 0] })
  const dir = join(root, readdirSync(root)[0])
  const { layers } = JSON.parse(readFileSync(join(dir, 'room.json'), 'utf8'))
  const { width, height, data } = PNG.sync.read(readFileSync(join(dir, layers.at(-1).file)))
  expect([width, height]).toEqual([4, 12])
  // Black and white columns average; picking single pixels would leave only one of them.
  expect(data[0]).toBeGreaterThan(100)
  expect(data[0]).toBeLessThan(200)
})
