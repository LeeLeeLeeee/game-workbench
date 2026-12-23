import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import versions from '../gym/playAddonVersions.json'
import { isGeneratedRoomScene } from '../gym/tscn'
import { gameStartRoom } from './roomMainScene'
import { sha256 } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

/** The scripts room_preview.gd can load from its own folder (W59). */
export const previewScripts = ['assets.gd', 'map.gd', 'side_body.gd', 'side_fight.gd', 'top_fight.gd', 'room_links.gd', 'room_objects.gd', 'drop_spots.gd', 'room_spawns.gd', 'room_talk.gd', 'room_end.gd', 'player_life.gd', 'directions.gd', 'character_settings.gd', 'character_shadow.gd', 'character_motion.gd', 'held.gd', 'weapons.gd', 'status.gd', 'status_art.gd', 'status_look.gd', 'pixel_screen.gd', 'screen_layout.gd', 'screen_minimap.gd', 'screen_hud.gd', 'room_preview.gd']
export const legacyInstalledRoomRuntime = 'generated/rooms/_runtime'
export const installedRoomRuntime = 'generated/workbench_room_runtime'
const installedRoomRuntimes = [legacyInstalledRoomRuntime, installedRoomRuntime] as const
const backupFolder = '.workbench/room-runtime-backups'
const runtimePaths = '.workbench/room-runtime-paths'
const legacyScript = `path="res://${legacyInstalledRoomRuntime}/room_preview.gd"`
const dedicatedScript = `path="res://${installedRoomRuntime}/room_preview.gd"`

function runtimePathRecord(game: string, room: string): string {
  return resolveInside(game, join(runtimePaths, room))
}

export function runtimeForRoomPublication(game: string, room: string, scene: string | undefined): typeof installedRoomRuntimes[number] {
  const record = runtimePathRecord(game, room)
  if (scene?.includes(legacyScript) && !existsSync(record)) return legacyInstalledRoomRuntime
  writeGeneratedFile(record, installedRoomRuntime + '\n')
  return installedRoomRuntime
}

/** Older Workbench versions recreate published.tscn. Retain the intended runtime outside that file. */
export function restorePublishedRoomRuntime(game: string, room: string, scripts: string): void {
  if (!existsSync(runtimePathRecord(game, room))) return
  const path = resolveInside(game, join('generated/rooms', room, 'published.tscn'))
  if (!existsSync(path)) return
  const scene = readFileSync(path, 'utf8')
  const updated = scene.replace(/^[ \t]*\[ext_resource[^\r\n]*\]/gm, resource => {
    if (!resource.includes(legacyScript)) return resource
    return resource.replace(legacyScript, dedicatedScript).replace(/[ \t]+uid="[^"]*"/, '')
  })
  if (updated === scene) return
  writeInstalledRoomRuntime(game, scripts, installedRoomRuntime)
  writeGeneratedFile(path, updated)
}
const knownVersions: Record<string, string[]> = versions

let notifyBackup: ((directory: string, files: string[], game: string) => void) | undefined

export function onRoomRuntimeBackup(notify: typeof notifyBackup): void {
  notifyBackup = notify
}

export function roomRuntimeBackupDetail(directory: string, files: string[], game: string): string {
  const groups = new Map<string, string[]>()
  for (const file of files) {
    const folder = posix.dirname(file)
    const names = groups.get(folder) ?? []
    names.push(posix.basename(file))
    groups.set(folder, names)
  }
  const groupsText = Array.from(groups, ([folder, names]) => [`${folder}/`, ...names.map(name => `  ${name}`)].join('\n'))
  const backupPath = relative(game, directory).split(sep).join('/\n')
  return [...groupsText, `보관 폴더 (게임 폴더 기준)\n${backupPath}`].join('\n\n')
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

export function writeInstalledRoomRuntime(game: string, scripts: string, runtime: typeof installedRoomRuntimes[number]): void {
  resolveInside(game, runtime)
  const files = previewScripts.map((file) => {
    const target = resolveInside(game, join(runtime, file))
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
      const originalFolder = join(directory, runtime)
      mkdirSync(originalFolder, { recursive: true })
      for (const { file, original } of edited) writeFileSync(join(originalFolder, file), original, { flag: 'wx' })
    } catch (error) {
      throw new Error(`직접 고친 방 실행 파일을 보관하지 못했습니다. 게임 폴더 안 ${backupFolder} 경로를 확인하세요.`, { cause: error })
    }
    notifyBackup?.(directory, edited.map(({ file }) => `${runtime}/${file}`), game)
  }
  for (const { target, bytes } of files) writeGeneratedFile(target, bytes)
}

/** Pixel scaling moves the room canvas. Existing customized rooms need to be adapted by their author. */
export function assertRoomPixelScreenCompatible(game: string): void {
  const folder = 'generated/rooms'
  const rooms = resolveInside(game, folder)
  if (!existsSync(rooms)) return
  const publishedScripts = installedRoomRuntimes.map(runtime => `${runtime}/room_preview.gd`)
  for (const script of publishedScripts) {
    const preview = resolveInside(game, script)
    if (existsSync(preview) && !knownVersions['room_preview.gd'].includes(sha256(readFileSync(preview)))) {
      throw new Error(`직접 고친 실행 코드가 있어 자동 적용 불가 · ${preview}`)
    }
  }

  const scenes = readdirSync(rooms, { withFileTypes: true })
    .filter(entry => entry.name !== '_runtime' && (entry.isDirectory() || entry.isSymbolicLink()))
    .map(entry => ({ scene: `${folder}/${entry.name}/published.tscn`, scripts: publishedScripts }))
  const start = gameStartRoom(game)
  if (start?.version !== undefined) {
    const path = `${folder}/${start.room}/${start.version}`
    scenes.push({ scene: `${path}/room.tscn`, scripts: [`${path}/room_preview.gd`] })
  }
  for (const item of scenes) {
    const path = resolveInside(game, item.scene)
    if (!existsSync(path)) continue
    const scene = readFileSync(path, 'utf8')
    if (!item.scripts.some(script => isGeneratedRoomScene(scene, `res://${script}`))) {
      throw new Error(`직접 고친 방 장면이 있어 자동 적용 불가 · ${path}`)
    }
  }
}

/** The published scenes keep their registered map data and point to the shared scripts by path. */
export function refreshInstalledRoomRuntime(game: string, scripts: string): void {
  try {
    for (const runtime of installedRoomRuntimes) {
      if (lstatSync(join(game, runtime), { throwIfNoEntry: false })) writeInstalledRoomRuntime(game, scripts, runtime)
    }
    const records = resolveInside(game, runtimePaths)
    if (existsSync(records)) {
      for (const entry of readdirSync(records, { withFileTypes: true })) {
        if (entry.isFile()) restorePublishedRoomRuntime(game, entry.name, scripts)
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`게임에 넣은 방의 실행 코드를 갱신하지 못했습니다. ${detail}`, { cause: error })
  }
}
