import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import versions from '../gym/playAddonVersions.json'
import { isGeneratedRoomScene } from '../gym/tscn'
import { gameStartRoom } from './roomMainScene'
import { sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

/** The scripts room_preview.gd can load from its own folder (W59). */
export const previewScripts = ['assets.gd', 'map.gd', 'side_body.gd', 'side_fight.gd', 'top_fight.gd', 'room_links.gd', 'room_objects.gd', 'player_life.gd', 'directions.gd', 'character_motion.gd', 'pixel_screen.gd', 'room_preview.gd']
export const installedRoomRuntime = 'generated/rooms/_runtime'
const backupFolder = '.workbench/room-runtime-backups'
const knownVersions: Record<string, string[]> = versions

let notifyBackup: ((directory: string, files: string[]) => void) | undefined

export function onRoomRuntimeBackup(notify: typeof notifyBackup): void {
  notifyBackup = notify
}

export function writeGeneratedFile(path: string, bytes: Buffer | string): void {
  const content = typeof bytes === 'string' ? Buffer.from(bytes) : bytes
  if (existsSync(path) && readFileSync(path).equals(content)) return
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, content, { flag: 'wx' })
    renameSync(temporary, path)
  } finally { rmSync(temporary, { force: true }) }
}

export function writeInstalledRoomRuntime(game: string, scripts: string): void {
  resolveInside(game, installedRoomRuntime)
  const files = previewScripts.map((file) => {
    const target = resolveInside(game, join(installedRoomRuntime, file))
    const bytes = readFileSync(join(scripts, file))
    const original = lstatSync(target, { throwIfNoEntry: false }) ? readFileSync(target) : undefined
    return { file, target, bytes, original }
  })
  const edited = files.flatMap(({ file, bytes, original }) =>
    original && !original.equals(bytes) && !knownVersions[file]?.includes(sha256(original)) ? [{ file, original }] : [])
  if (edited.length) {
    let directory: string
    try {
      resolveInside(game, '.workbench')
      const root = resolveInside(game, backupFolder)
      mkdirSync(root, { recursive: true })
      directory = mkdtempSync(join(root, 'runtime-'))
      for (const { file, original } of edited) writeFileSync(join(directory, file), original, { flag: 'wx' })
    } catch (error) {
      throw new Error(`직접 고친 방 실행 파일을 보관하지 못했습니다. 게임 폴더 안 ${backupFolder} 경로를 확인하세요.`, { cause: error })
    }
    notifyBackup?.(directory, edited.map(({ file }) => file))
  }
  for (const { target, bytes } of files) writeGeneratedFile(target, bytes)
}

/** Pixel scaling moves the room canvas. Existing customized rooms need to be adapted by their author. */
export function assertRoomPixelScreenCompatible(game: string): void {
  const folder = 'generated/rooms'
  const rooms = resolveInside(game, folder)
  if (!existsSync(rooms)) return
  const script = installedRoomRuntime + '/room_preview.gd'
  const preview = resolveInside(game, script)
  if (existsSync(preview) && !knownVersions['room_preview.gd'].includes(sha256(readFileSync(preview)))) {
    throw new Error(`직접 고친 실행 코드가 있어 자동 적용 불가 · ${preview}`)
  }

  const scenes = readdirSync(rooms, { withFileTypes: true })
    .filter(entry => entry.name !== '_runtime' && (entry.isDirectory() || entry.isSymbolicLink()))
    .map(entry => ({ scene: `${folder}/${entry.name}/published.tscn`, script }))
  const start = gameStartRoom(game)
  if (start?.version !== undefined) {
    const path = `${folder}/${start.room}/${start.version}`
    scenes.push({ scene: `${path}/room.tscn`, script: `${path}/room_preview.gd` })
  }
  for (const item of scenes) {
    const path = resolveInside(game, item.scene)
    if (existsSync(path) && !isGeneratedRoomScene(readFileSync(path, 'utf8'), `res://${item.script}`)) {
      throw new Error(`직접 고친 방 장면이 있어 자동 적용 불가 · ${path}`)
    }
  }
}

/** The published scenes keep their registered map data and point to the shared scripts by path. */
export function refreshInstalledRoomRuntime(game: string, scripts: string): void {
  try {
    if (!lstatSync(join(game, installedRoomRuntime), { throwIfNoEntry: false })) return
    writeInstalledRoomRuntime(game, scripts)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`게임에 넣은 방의 실행 코드를 갱신하지 못했습니다. ${detail}`, { cause: error })
  }
}
