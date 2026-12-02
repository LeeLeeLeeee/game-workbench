// Reads one gym item's definition from disk (spec §5 Item discovery) and the add-on presence check.
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  addonVersion,
  fingerprint,
  hasEnabledGym,
  gymStateKeys,
  hasGymState,
  hasJudgeCode,
  parseItemScene,
  resToRel,
  sceneDescription,
  type ItemScene,
  type SceneActor
} from './tscn'
import { paths } from './store'

export interface ItemDef extends ItemScene {
  name: string
  /** `gym/<item>.tscn`. */
  scenePath: string
  /** Relative script path, e.g. `gym/coyote_time.gd`. */
  scriptRel: string | null
  hasJudge: boolean
  /** Root `editor_description` of the map scene (`발판 끝이 있는 작은 맵`); null when none. */
  mapDescription: string | null
  /** Actors from the item scene; when it has none, the map scene's (some maps place their own actors). */
  placement: SceneActor[]
  /** Map and placement are filled. */
  configured: boolean
  fingerprint: string
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

function resAbs(gamePath: string, res: string): string {
  return join(gamePath, resToRel(res))
}

/** null when `gym/<item>.tscn` does not exist. */
export async function loadItem(gamePath: string, name: string): Promise<ItemDef | null> {
  const sceneText = await readText(paths.scene(gamePath, name))
  if (sceneText === null) return null
  const scene = parseItemScene(sceneText)
  const script = scene.scriptPath ? await readText(resAbs(gamePath, scene.scriptPath)) : null
  const mapText = scene.mapPath ? await readText(resAbs(gamePath, scene.mapPath)) : null
  const mapScene = mapText ? parseItemScene(mapText) : null
  const placement = scene.actors.length ? scene.actors : (mapScene?.actors ?? [])
  return {
    ...scene,
    name,
    scenePath: `gym/${name}.tscn`,
    scriptRel: scene.scriptPath ? resToRel(scene.scriptPath) : null,
    hasJudge: script !== null && hasJudgeCode(script),
    mapDescription: mapText ? sceneDescription(mapText) : null,
    placement,
    configured: scene.mapPath !== null && placement.length > 0,
    fingerprint: fingerprint(sceneText, mapText ?? '')
  }
}

/** 확인 값 names the placed actors' scripts return from `gym_state()` (before any run has a series). */
export async function placementValueNames(gamePath: string, placement: SceneActor[]): Promise<string[]> {
  const names: string[] = []
  for (const actor of placement) {
    const sceneText = await readText(resAbs(gamePath, actor.scene))
    const scriptPath = sceneText ? parseItemScene(sceneText).scriptPath : null
    const script = scriptPath ? await readText(resAbs(gamePath, scriptPath)) : null
    for (const key of script ? gymStateKeys(script) : []) if (!names.includes(key)) names.push(key)
  }
  return names
}

const SKIP_DIRS = new Set(['.godot', '.workbench', 'addons', 'node_modules'])

/** Some project `.gd` file (outside addons/, .godot/, hidden folders) defines `func gym_state(`. */
export async function projectHasGymState(gamePath: string): Promise<boolean> {
  const stack = [gamePath]
  while (stack.length) {
    const dir = stack.pop() as string
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue
      const full = join(dir, e.name)
      if (e.isDirectory()) {
        stack.push(full)
        continue
      }
      if (!e.name.endsWith('.gd')) continue
      const text = await readText(full)
      if (text && hasGymState(text)) return true
    }
  }
  return false
}

export interface AddonInfo {
  /** `addons/gym/plugin.cfg` exists and project.godot has the `Gym` autoload. */
  present: boolean
  /** VERSION from the game's addons/gym/gym.gd; null when absent. */
  version: string | null
}

export function gymAddonFilesPresent(gamePath: string): boolean {
  return ['plugin.cfg', 'plugin.gd', 'gym.gd'].every((file) => existsSync(join(gamePath, 'addons', 'gym', file)))
}

export async function readAddonInfo(gamePath: string): Promise<AddonInfo> {
  const project = await readText(join(gamePath, 'project.godot'))
  const gymGd = await readText(join(gamePath, 'addons', 'gym', 'gym.gd'))
  return {
    present: project !== null && hasEnabledGym(project) && gymAddonFilesPresent(gamePath),
    version: gymGd ? addonVersion(gymGd) : null
  }
}
