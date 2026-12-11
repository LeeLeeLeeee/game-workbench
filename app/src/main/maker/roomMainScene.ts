import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeGymProject } from '../gym/playConnection'
import { writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../../shared/validators'

/** The main scene this app last wrote into project.godot: while project.godot still names it, the app may move it on. */
const RECORD = '.workbench/main-scene.json'
const application = /^(\[application\][^\r\n]*)([\s\S]*?)(?=^\[|(?![\s\S]))/m
const mainScene = /^[ \t]*run\/main_scene[ \t]*=[ \t]*([^\r\n]*?)[ \t]*$/m

/** The raw `run/main_scene` value of `[application]`, quotes included, or null without one. */
export function projectMainScene(text: string): string | null {
  return mainScene.exec(application.exec(text)?.[2] ?? '')?.[1] ?? null
}

/** project.godot with `run/main_scene` set to `scene` in `[application]`, other lines kept. */
export function withMainScene(text: string, scene: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const line = `run/main_scene=${JSON.stringify(scene)}`
  const section = application.exec(text)
  if (!section) return text + (text && !text.endsWith('\n') ? eol : '') + (text ? eol : '') + `[application]${eol}${eol}${line}${eol}`
  const body = section[2]
  const start = section.index + section[1].length
  const existing = mainScene.exec(body)
  if (existing) return text.slice(0, start + existing.index) + line + text.slice(start + existing.index + existing[0].length)
  const trailing = body.search(/\r?\n[ \t\r\n]*$/)
  const end = start + (trailing === -1 ? body.length : trailing)
  return text.slice(0, end) + eol + line + text.slice(end)
}

function recorded(game: string): string | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(game, RECORD), 'utf8'))
    return isRecord(raw) && typeof raw.scene === 'string' ? raw.scene : null
  } catch { return null }
}

/**
 * After 「Godot에서 해 보기」: a game without a main scene gets this room scene, so Godot's ▶ opens it too. A main scene
 * this app wrote follows the newest tried room; one the user chose is left alone. True when the game had none before.
 * Never throws: an open Godot editor or a changed project.godot only leaves it for the next try.
 */
export function adoptRoomMainScene(game: string, scene: string): boolean {
  try {
    const project = join(game, 'project.godot')
    if (!existsSync(project)) return false
    const original = readFileSync(project)
    const text = original.toString('utf8')
    const current = projectMainScene(text)
    const mine = recorded(game)
    if (current === JSON.stringify(scene)) return false
    if (current !== null && (mine === null || current !== JSON.stringify(mine))) return false
    writeGymProject(game, original, withMainScene(text, scene))
    writeJsonAtomic(join(game, RECORD), { scene })
    return current === null
  } catch {
    return false
  }
}
