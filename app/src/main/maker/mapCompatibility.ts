import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectSection } from '../infra/projectGodot'
import { isRecord } from '../../shared/validators'
import { ROOM_LOADER_FEATURES, type MapCompatibility } from '../../shared/maker/mapCompatibility'
import { sha256 } from '../infra/jsonStore'
import { projectMainScene } from './roomMainScene'
import { resolveInside } from '../infra/pathGuard'

/** The room versions the app's own loader (addons/workbench_play/map.gd) opens. */
export const PLAY_ADDON_MAPS = [2, 3]

const marker = (game: string) => resolveInside(game, 'workbench-map.json', { label: 'workbench-map.json' })

/** The app's add-on carries the room loader: Godot's 해 보기 and the game's start room open rooms with it. */
function hasRoomLoader(game: string): boolean {
  try { return existsSync(join(game, 'addons/workbench_play/map.gd')) } catch { return false }
}

/** Confirm that the declared script is attached to a node of the start scene or registered as an autoload. */
function readOwnRoomLoader(game: string, declaration: unknown, evidence: Map<string, string>): MapCompatibility['ownRoomLoader'] {
  if (!isRecord(declaration) || typeof declaration.script !== 'string' || !/^res:\/\/.+\.gd$/.test(declaration.script) ||
      declaration.script === 'res://addons/workbench_play/map.gd') return undefined
  const script = declaration.script
  const reads = new Map<string, string>()
  const read = (path: string) => {
    const bytes = readFileSync(resolveInside(game, path, { mustBeFile: true }))
    reads.set(path, sha256(bytes))
    return bytes.toString('utf8')
  }
  try {
    const project = read('project.godot')
    const autoload = projectSection(project, 'autoload').join('\n')
    const autoloaded = [...autoload.matchAll(/^[\w]+\s*=\s*"\*?(res:\/\/[^"\r\n]+)"[ \t]*\r?$/gm)]
      .some(([, path]) => path === script)
    if (!autoloaded) {
      const main = projectMainScene(project)
      if (!main?.startsWith('"res://') || !main.endsWith('.tscn"')) return undefined
      const scene = read(main.slice(7, -1))
      const resource = scene.split(/\r?\n/).find((line) =>
        line.startsWith('[ext_resource ') && line.includes('type="Script"') && line.includes(`path="${script}"`))
      const id = resource && /\bid="([^"]+)"/.exec(resource)?.[1]
      const attached = id && scene.split(/(?=^\[)/m).some((block) =>
        block.startsWith('[node ') && block.split(/\r?\n/).some((line) => line.trim() === `script = ExtResource("${id}")`))
      if (!attached) return undefined
    }
    read(script.slice(6))
    for (const [path, hash] of reads) evidence.set(path, hash)
    const features: unknown[] = Array.isArray(declaration.features) ? declaration.features : []
    return { features: ROOM_LOADER_FEATURES.filter((feature) => features.includes(feature)) }
  } catch { return undefined }
}

export function readMapCompatibility(game: string, evidence = new Map<string, string>()): MapCompatibility {
  const roomLoader = hasRoomLoader(game) ? { roomLoader: true as const } : {}
  try {
    const bytes = readFileSync(marker(game))
    const data: unknown = JSON.parse(bytes.toString('utf8'))
    if (isRecord(data) && data.version === 1 && Array.isArray(data.maps) &&
        data.maps.every((version: unknown) => typeof version === 'number' && Number.isSafeInteger(version) && version > 0)) {
      const ownRoomLoader = readOwnRoomLoader(game, data.loader, evidence)
      if (ownRoomLoader) evidence.set('workbench-map.json', sha256(bytes))
      return { maps: data.maps, ...roomLoader, ...(ownRoomLoader && { ownRoomLoader }) }
    }
    return { maps: [], problem: 'workbench-map.json의 version 또는 maps 형식이 올바르지 않습니다.', ...roomLoader }
  } catch (error) {
    // W60d: no marker beside the app's add-on reads like registration's missing marker, without the code handoff.
    if (isRecord(error) && error.code === 'ENOENT') return { maps: [], missing: true, ...roomLoader }
    return { maps: [], problem: error instanceof SyntaxError
      ? 'workbench-map.json을 JSON으로 읽을 수 없습니다.'
      : '게임 폴더의 workbench-map.json을 열 수 없습니다.', ...roomLoader }
  }
}

/**
 * W60d: a game the app makes is marked with the room versions its add-on opens. An existing game added to the app gets
 * `maps: []` when the app first puts the add-on in (W60d review 1): its own code may not open rooms yet, so the code
 * handoff stays, as before. A marker already there is the game's own and stays. False when nothing was written.
 */
export function writeMapCompatibility(game: string, maps: number[] = PLAY_ADDON_MAPS): boolean {
  try {
    writeFileSync(marker(game), `${JSON.stringify({ version: 1, maps })}\n`, { flag: 'wx' })
    return true
  } catch {
    return false
  }
}
