import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { gameCodeHandoff } from '../../src/main/assets/gameCodeHandoff'
import { writeSettings } from '../../src/main/workbench'
import type { GameEntry } from '../../src/shared/contracts/shell'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { legacyRoom, registeredRoomPath } from '../fixtures/rooms'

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

it('includes registered roles, character gameScale, placed items and the scale rule for code AI', () => {
  writeAsset('knight', { kind: 'character', role: 'enemy', gameScale: 1.5 })
  writeAsset('boulder', { kind: 'prop', role: 'prop', gameScale: 3 })
  writeAsset('potion', { kind: 'item', role: 'item', gameScale: 2 })
  const file = join(registeredRoomPath(game.path, legacyRoom), 'map.json')
  const original = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  const item = { asset: 'potion', at: [44, 56], order: 2 }
  writeFileSync(file, JSON.stringify({ ...writeMapOutput(original, {}), items: [item] }))

  const lines = gameCodeHandoff(game).split('\n')
  const assetLine = (name: string) => lines.find(line => line.startsWith(`- ${name} ·`))
  expect(assetLine('knight')).toContain('· 적 · res://assets/characters/knight · 게임 크기 1.5배 (gameScale)')
  expect(assetLine('boulder')).toContain('· 프롭 · res://assets/characters/boulder')
  expect(assetLine('potion')).toContain('· 아이템 · res://assets/characters/potion')
  expect(lines.filter(line => line.startsWith('- ') && line.includes('(gameScale)'))).toEqual([assetLine('knight')])
  expect(lines).toContain(`  아이템 배치 ${JSON.stringify([item])}`)
  expect(lines).toContain('방에 배치된 캐릭터는 배치의 scale을 그대로 최종 배율로 쓰고, 소환이나 스폰으로 새로 만드는 캐릭터는 gameScale을 쓰세요.')
})

it('only includes the game screen line when the game has a screen setting', () => {
  expect(gameCodeHandoff(game)).not.toContain('게임 내부 화면')
  expect(gameCodeHandoff({ ...game, screen: { width: 320, height: 180, scale: 3 } }))
    .toContain('게임 내부 화면 320×180px · 정수 배율 3배')
})
