import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { readGameMap } from '../../src/main/maker/gameMap'
import { createBlankRoom, openRoom, saveRoom, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { gameFindings } from '../../src/shared/gameCheck'
import { roomCellFoot } from '../../src/shared/maker/room'
import { STANDIN_HERO, STANDIN_ENEMY } from '../../src/shared/maker/standin'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.'), getPath: () => tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {}, ipcMain: {} }))

it.each(['side', 'top-down', 'quarter'] as const)('offers shapes in a new %s game, only adding them on request', (view) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-standin-'))
  onTestFinished(() => rmSync(game, { recursive: true, force: true }))
  mkdirSync(join(game, '.workbench'))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Room"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16, characterHeightRatio: 2 }))
  const made = createBlankRoom(game, { view, tileSize: 16, size: [40, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const room = openRoom(game, made.room)
  const { placement } = room
  expect(placement.actors).toEqual([])
  expect(room.actors[STANDIN_HERO].image.height).toBe(32)
  const findings = () => gameFindings({ map: readGameMap(game, [640, 360]), overview: null, notices: null, rooms: [], assets: [], unused: [] })
    .filter(f => f.title.includes('임시 캐릭터'))
  expect(findings()).toEqual([])
  const y = view === 'side' ? 11 : 7
  placement.actors = [
    { asset: STANDIN_HERO, at: roomCellFoot(placement, [9, y]), scale: 1, tag: 'player', order: 0 },
    { asset: STANDIN_ENEMY, at: roomCellFoot(placement, [16, y]), scale: 1.25, tag: 'enemy', order: 1, override: { speed: 55 }, lunge: { warnMs: 650, cells: 3 } }
  ]
  const saved = saveRoom(game, made.room, randomUUID(), room.revision, placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const next = openRoom(game, made.room)
  expect(next.placement.actors).toEqual(placement.actors)
  expect(findings()).toMatchObject([{ says: expect.stringContaining('임시 주인공, 임시 적') }])
  const tried = tryRoomVersion(game, made.room, next.revision, resolve('../godot/addons/workbench_play'))
  if (!tried.ok) throw new Error(tried.message)
  const data = JSON.parse(readFileSync(join(game, tried.scene.path, '../map.json'), 'utf8'))
  for (const { asset } of placement.actors) expect(data.actorAssets[asset].standin).toEqual(room.actors[asset].standin)
  expect(readdirSync(join(game, 'assets/characters'))).toEqual([])
})
