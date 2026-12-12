import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import type { StatusFile } from '../../src/shared/maker/files'
import { registerMake } from '../../src/main/assets/transfer'
import { sha256File } from '../../src/main/infra/jsonStore'
import { writeMapOutput, type MapOutput, type MapV2 } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { copyPreparedFixture } from './fixture-tree'

export const legacyRoom = 'draft_cave_arena'
export const roomTiles = 'draft_cave_tiles'
export const wallRoom = 'test_room'
export const wallActorColor = [224, 224, 224, 255]
export const floor = 'asset:draft_cave_stone'
export const lava = 'words:Dark cooled lava crust with sparse warm orange fissures.'
export const registeredRoomPath = (game: string, room: string) => join(game, 'assets/characters', room)
export const placementPath = (game: string, room: string) => join(game, 'art/make', room, '05-map/placement.json')
export const readPlacement = (game: string, room: string): RoomPlacement =>
  JSON.parse(readFileSync(placementPath(game, room), 'utf8'))

/** A game palette in the settings, as 게임 설정 › 게임 팔레트 leaves it: the new-room form starts from it. */
export function setGamePalette(game: string) {
  mkdirSync(join(game, 'palettes'), { recursive: true })
  writeFileSync(join(game, 'palettes/game.gpl'), ['GIMP Palette', 'Name: game', '#', ' 26  28  44', '232 176  75', '106 190  48', '244 244 244', ''].join('\n'))
  const path = join(game, '.workbench/settings.json')
  const settings: unknown = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(path, JSON.stringify({ ...(settings as Record<string, unknown>), palette: 'palettes/game.gpl' }))
}

export function copyRoomExample(appDir: string, game: string) {
  const names = ['draft_cave_stone', roomTiles, legacyRoom, 'draft_cave_rock', 'knight']
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  for (const name of names) {
    cpSync(join(appDir, '../examples/sprite-lab/assets/characters', name), registeredRoomPath(game, name), { recursive: true })
  }
  const rock = registeredRoomPath(game, 'draft_cave_rock')
  const extra = registeredRoomPath(game, 'extra_rock')
  mkdirSync(extra)
  cpSync(join(rock, 'prop.json'), join(extra, 'prop.json'))
  cpSync(join(rock, 'draft_cave_rock.png'), join(extra, 'extra_rock.png'))
  cpSync(join(appDir, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room editor"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
}

export function makeWallRoom(appDir: string, game: string, b8 = false) {
  execFileSync('python3', [join(appDir, '../tools/map/tests/map_wall/wall_fixture.py'), game, ...(b8 ? ['--b8'] : [])], { timeout: 60_000, killSignal: 'SIGKILL' })
  const folder = registeredRoomPath(game, wallRoom)
  const file = join(folder, 'map.json')
  const map = JSON.parse(readFileSync(file, 'utf8')) as MapV2
  map.walls = map.walls.map((row) => row.map(() => null))
  map.wallPieces = map.wallPieces.map((row) => row.map(() => -1))
  map.wallSets = []
  map.exits = []
  map.props = []
  map.passEdits = []
  map.pass = map.pass.map(() => '........')
  writeFileSync(file, JSON.stringify(map))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'map', displayName: wallRoom,
    motions: { 'map-preview': { frameWidth: 256, frameHeight: 128, frameCount: 1 } } }))
  cpSync(join(folder, 'map-ground.png'), join(folder, 'map-preview.png'))
  const actor = registeredRoomPath(game, 'wall_actor')
  mkdirSync(actor)
  writeFileSync(join(actor, 'asset.json'), JSON.stringify({ version: 1, kind: 'character',
    motions: { idle: { frameWidth: 80, frameHeight: 56, frameCount: 1, anchor: [40, 48] } } }))
  const idle = new PNG({ width: 80, height: 56 })
  for (let i = 0; i < idle.data.length; i += 4) idle.data.set(wallActorColor, i)
  writeFileSync(join(actor, 'idle.png'), PNG.sync.write(idle))
  const project = join(game, 'project.godot')
  writeFileSync(project, readFileSync(project, 'utf8').replace('viewport_width=480', 'viewport_width=256')
    .replace('viewport_height=270', 'viewport_height=128\nwindow/dpi/allow_hidpi=false'))
}

export function copyWallRoom(appDir: string, game: string, b8 = false) {
  copyPreparedFixture(['wall room', resolve(appDir), b8], game, path => makeWallRoom(appDir, path, b8))
}

export function copyFinishedRoomTiles(appDir: string, game: string) {
  cpSync(join(appDir, '../examples/sprite-lab/art/make', roomTiles), join(game, 'art/make', roomTiles), { recursive: true })
  rmSync(registeredRoomPath(game, roomTiles), { recursive: true, force: true })
  const registration = registerMake(game, roomTiles)
  if (!registration.ok) throw new Error(registration.message)
}

const makerFolder = (game: string) => join(game, 'art/make', legacyRoom)

export function copyLegacyRoomMake(appDir: string, game: string) {
  const maker = makerFolder(game)
  cpSync(join(appDir, '../examples/sprite-lab/art/make', legacyRoom), maker, { recursive: true })
  const statusFile = join(maker, 'status.json')
  const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  // This fixture copies the exported result without the original dependency folders.
  delete status.steps['05-map'].inputs
  writeFileSync(statusFile, JSON.stringify(status))
  writeFileSync(join(maker, 'registered.json'), JSON.stringify({
    version: 1, asset: legacyRoom, dir: 'assets/characters/' + legacyRoom, at: status.updatedAt,
    files: { 'placement.json': sha256File(join(registeredRoomPath(game, legacyRoom), '05-map/placement.json')) }
  }))
}

export function prepareRevisedRoom(game: string, state: 'done' | 'needs_review' = 'done') {
  const maker = makerFolder(game)
  const mapFile = join(maker, 'map.json')
  const source = JSON.parse(readFileSync(mapFile, 'utf8')) as MapOutput
  source.props[0].x += 1
  const map = writeMapOutput(source, {})
  writeFileSync(mapFile, JSON.stringify(map))
  const [width, height] = map.ground.size
  const ground = new PNG({ width, height })
  writeFileSync(join(maker, 'map-ground.png'), PNG.sync.write(ground))
  const statusFile = join(maker, 'status.json')
  const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  const final = status.steps['05-map']
  final.state = state
  final.outputs.push({ file: 'map-ground.png', label: '바닥' })
  writeFileSync(statusFile, JSON.stringify(status))
}
