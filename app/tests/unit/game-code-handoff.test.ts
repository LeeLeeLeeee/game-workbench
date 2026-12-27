import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { gameCodeHandoff } from '../../src/main/assets/gameCodeHandoff'
import { writeSettings } from '../../src/main/workbench'
import type { GameEntry } from '../../src/shared/contracts/shell'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { legacyRoom, placementPath, registeredRoomPath } from '../fixtures/rooms'

let game: GameEntry

beforeEach(() => {
  const path = mkdtempSync(join(tmpdir(), 'wb-code-handoff-'))
  const room = registeredRoomPath(path, legacyRoom)
  mkdirSync(room, { recursive: true })
  cpSync(resolve('../examples/sprite-lab', 'assets/characters', legacyRoom, 'map.json'), join(room, 'map.json'))
  writeFileSync(join(room, 'asset.json'), JSON.stringify({ version: 1, kind: 'map' }))
  writeSettings(path, { characterDir: 'assets/characters', palette: null })
  game = { path, id: 'cave', name: '동굴', godotPath: null }
})
afterEach(() => rmSync(game.path, { recursive: true, force: true }))

function writeAsset(name: string, info: { kind: 'character' | 'prop' | 'item'; role: 'enemy' | 'prop' | 'item'; gameScale: number }) {
  const dir = registeredRoomPath(game.path, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, ...info }))
}

it('includes registered roles, character gameScale, placed items, effects and the scale rule for code AI', () => {
  writeAsset('knight', { kind: 'character', role: 'enemy', gameScale: 1.5 })
  writeAsset('boulder', { kind: 'prop', role: 'prop', gameScale: 3 })
  writeAsset('potion', { kind: 'item', role: 'item', gameScale: 2 })
  const file = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const original = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  const item = { asset: 'potion', at: [44, 56], order: 2 }
  const effect = { asset: 'rain', at: [44, 56], order: 3, front: false, repeat: true, when: 'always' }
  writeFileSync(file, JSON.stringify({ ...writeMapOutput(original, {}), items: [item], effects: [effect] }))

  const lines = gameCodeHandoff(game).split('\n')
  const assetLine = (name: string) => lines.find(line => line.startsWith(`- ${name} ·`))
  expect(assetLine('knight')).toContain('· 적 · res://assets/characters/knight · 게임 크기 1.5배 (gameScale)')
  expect(assetLine('boulder')).toContain('· 소품 · 소품 · res://assets/characters/boulder')
  expect(assetLine('potion')).toContain('· 아이템 · res://assets/characters/potion')
  expect(lines.filter(line => line.startsWith('- ') && line.includes('(gameScale)'))).toEqual([assetLine('knight')])
  expect(lines).toContain(`  아이템 배치 ${JSON.stringify([item])}`)
  expect(lines).toContain(`  이펙트 배치 ${JSON.stringify([effect])}`)
  expect(lines.filter((line) => line.includes('links.item_count(이름)') && line.includes('links.item_received(이름, 수)'))).toHaveLength(1)
  expect(lines).toContain('방에 배치된 캐릭터는 배치의 scale을 그대로 최종 배율로 쓰고, 소환이나 스폰으로 새로 만드는 캐릭터는 gameScale을 쓰세요.')
})

it('labels placed props as 소품 in the code handoff', () => {
  const file = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const original = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  const props = [{ name: 'boulder', x: 2, y: 3 }]
  writeFileSync(file, JSON.stringify({ ...writeMapOutput(original, {}), props }))

  expect(gameCodeHandoff(game).split('\n')).toContain(`  소품 배치 ${JSON.stringify(props)}`)
})

it('includes what was set for a character and for one of them in a room', () => {
  writeAsset('knight', { kind: 'character', role: 'enemy', gameScale: 1 })
  const plain = gameCodeHandoff(game)
  writeFileSync(join(game.path, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { knight: {} } }))
  expect(gameCodeHandoff(game)).toBe(plain)

  writeFileSync(join(game.path, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { knight: { hp: 7, attacks: [{ skill: 'slash', to: 2 }] } } }))
  const file = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const actors = [{ asset: 'knight', at: [44, 56] as [number, number], scale: 1, tag: 'enemy', order: 0, override: { hp: 9 } },
    { asset: 'knight', at: [60, 56] as [number, number], scale: 1, tag: 'enemy', order: 1 }]
  writeFileSync(file, JSON.stringify({ ...writeMapOutput(JSON.parse(readFileSync(file, 'utf8')) as MapOutput, {}), actors }))
  const text = gameCodeHandoff(game)
  expect(text).toContain('- knight {"hp":7,"attacks":[{"skill":"slash","to":2}]}')
  expect(text.split('"hp":7')).toHaveLength(2)
  expect(text).toContain('drops는 적과 보스가 쓰러질 때 떨어뜨리는 아이템')
  expect(text.split('"override":{"hp":9}')).toHaveLength(2)
  expect(text).toContain('배치의 override는 그 한 명에게만 쓰는 값입니다')
})

it('only includes the game screen line when the game has a screen setting', () => {
  expect(gameCodeHandoff(game)).not.toContain('게임 내부 화면')
  expect(gameCodeHandoff({ ...game, screen: { width: 320, height: 180, scale: 3 } }))
    .toContain('게임 내부 화면 320×180px · 정수 배율 3배')
})

it('uses the registered map for the current room when differences are limited to working metadata', () => {
  const file = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const original = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  const map = writeMapOutput(original, {})
  writeFileSync(file, JSON.stringify(map))
  const work = { ...map, items: [], designBackground: true, preview: { ...map.preview, origin: [8, 8] as [number, number] } }
  const maker = join(game.path, 'art/make', legacyRoom)
  mkdirSync(join(maker, '05-map'), { recursive: true })
  cpSync(resolve('../examples/sprite-lab/art/make', legacyRoom, 'spec.json'), join(maker, 'spec.json'))
  writeFileSync(join(maker, '05-map/placement.json'), JSON.stringify(work))

  const registeredLine = `- ${legacyRoom} · res://assets/characters/${legacyRoom}/map.json · 형식 v2`
  expect(gameCodeHandoff(game, legacyRoom)).toContain(registeredLine)
  const handoff = gameCodeHandoff(game, legacyRoom, work)
  expect(handoff).toContain(registeredLine)
  expect(handoff).toContain('ground.file이 가리키는 map-ground.png')
  expect(handoff).toContain('walls[y][x]')
  expect(handoff).toContain('wallPieces[y][x]')
  expect(handoff).toContain('pass에서 #은 막힘')
  expect(handoff).toContain('actors의 at은 캐릭터 발 위치')

  const actor = { asset: 'knight', at: [44, 56] as [number, number], scale: 1, tag: 'player', order: 0 }
  const revised = gameCodeHandoff(game, legacyRoom, { ...work, actors: [actor] })
  expect(revised).toContain('map.json (확정 예정) · 형식 v2')
  expect(revised).toContain(`캐릭터 배치와 꼬리표 ${JSON.stringify([actor])}`)
  expect(revised).not.toContain('facings(tag)')
  expect(gameCodeHandoff(game, legacyRoom, { ...work, actors: [{ ...actor, facing: 'right' }] })).not.toContain('facings(tag)')

  const left = { ...actor, facing: 'left' as const }
  expect(gameCodeHandoff(game, legacyRoom, { ...work, actors: [left] }))
    .toContain('map.gd의 facings(tag)로 보는 쪽을 읽으세요. 같은 꼬리표(tag)의 spots(tag)와 순서가 같으므로, 값이 -1인 캐릭터는 그림을 좌우로 뒤집고(예: flip_h), 1이면 원래 그림을 쓰세요.')
})

it('marks the current room planned when only a working picture has changed', () => {
  const registered = registeredRoomPath(game.path, legacyRoom)
  const registeredMap = join(registered, 'map.json')
  const original = JSON.parse(readFileSync(registeredMap, 'utf8')) as MapOutput
  const picture = { id: 'cloud', file: 'pictures/cloud.png', layer: 'back' as const, at: [16, 16] as [number, number], order: 0 }
  const map = { ...writeMapOutput(original, {}), pictures: [picture] }
  const placement = placementPath(game.path, legacyRoom)
  mkdirSync(join(dirname(placement), 'pictures'), { recursive: true })
  mkdirSync(join(registered, 'pictures'), { recursive: true })
  cpSync(resolve('../examples/sprite-lab/art/make', legacyRoom, 'spec.json'), join(dirname(dirname(placement)), 'spec.json'))
  writeFileSync(registeredMap, JSON.stringify(map))
  writeFileSync(placement, JSON.stringify(map))
  const installed = join(registered, picture.file)
  const working = join(dirname(placement), picture.file)
  const png = new PNG({ width: 1, height: 1 })
  png.data.set([24, 32, 56, 255])
  writeFileSync(installed, PNG.sync.write(png))
  cpSync(installed, working)

  expect(gameCodeHandoff(game, legacyRoom)).toContain('map.json · 형식 v2')
  png.data.set([80, 98, 121, 255])
  writeFileSync(working, PNG.sync.write(png))

  expect(gameCodeHandoff(game, legacyRoom)).toContain('map.json (확정 예정) · 형식 v2')
  expect(gameCodeHandoff(game, legacyRoom, map)).toContain('map.json (확정 예정) · 형식 v2')
})

it('explains empty wall cells and v3 height data in the map guide', () => {
  const registeredMap = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const v3 = resolve('tests/fixtures/height-room/map.json')
  expect(gameCodeHandoff(game)).not.toContain('heights[y][x]')
  cpSync(v3, registeredMap)

  const handoff = gameCodeHandoff(game)
  expect(handoff).toContain('walls[y][x]가 null이거나 wallPieces[y][x]가 -1이면 벽이 없는 칸입니다.')
  expect(handoff).toContain('heights[y][x]는 칸의 높이 단계(0–3)이고, heightStep은 한 단의 픽셀 높이입니다.')
  expect(handoff).toContain('heightFaces는 단과 계단 옆면에 쓰는 벽 세트 이름입니다.')
  expect(handoff).toContain('stairs의 cell은 계단 칸, up은 오르는 방향(N은 북쪽, W는 서쪽)입니다.')
  expect(handoff).toContain('계단은 낮은 쪽의 heights 값에서 up 쪽 가장자리까지 한 단 올라갑니다.')
})
