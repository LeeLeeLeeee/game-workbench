import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { join } from 'node:path'
import type { StatusFile } from '../../src/shared/maker/files'
import { sha256File } from '../../src/main/infra/jsonStore'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'

export const legacyRoom = 'draft_cave_arena'
export const roomTiles = 'draft_cave_tiles'
export const floor = 'asset:draft_cave_stone'
export const lava = 'words:Dark cooled lava crust with sparse warm orange fissures.'
export const registeredRoomPath = (game: string, room: string) => join(game, 'assets/characters', room)
export const placementPath = (game: string, room: string) => join(game, 'art/make', room, '05-map/placement.json')
export const readPlacement = (game: string, room: string): RoomPlacement =>
  JSON.parse(readFileSync(placementPath(game, room), 'utf8'))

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
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room editor"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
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
  const map = writeMapOutput(JSON.parse(readFileSync(mapFile, 'utf8')) as MapOutput, {})
  map.props[0].x += 1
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
