import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeGymProject } from '../gym/projectFile'
import { writeJsonAtomic } from '../infra/jsonStore'
import { projectValue } from '../infra/projectGodot'
import type { RoomStartState } from '../../shared/maker/roomVersions'
import { isRecord } from '../../shared/validators'

/** The main scene this app last wrote into project.godot: while project.godot still names it, the app may move it on. */
const RECORD = '.workbench/main-scene.json'
const application = /^(\[application\][^\r\n]*)([\s\S]*?)(?=^\[|(?![\s\S]))/m
const mainScene = /^[ \t]*run\/main_scene[ \t]*=[ \t]*([^\r\n]*?)[ \t]*$/m

/** The raw `run/main_scene` value of `[application]`, quotes included, or null without one. */
export function projectMainScene(text: string): string | null {
  return projectValue(text, 'application', 'run/main_scene')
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

/** The scene 「게임에 넣기」 makes for a room: exits lead into it, and the game starts in it when it is the start room. */
export const publishedRoomScene = (room: string): string => `res://generated/rooms/${room}/published.tscn`
const roomScene = /^res:\/\/generated\/rooms\/([^/]+)\/(?:published|(\d+)\/room)\.tscn$/

/** The room a scene path belongs to: its published scene, or a version's scene (「Godot에서 해 보기」). */
export function sceneRoom(scene: string): { room: string; version?: number } | null {
  const match = roomScene.exec(scene)
  if (!match) return null
  return match[2] === undefined ? { room: match[1] } : { room: match[1], version: Number(match[2]) }
}

function unquoted(value: string): string {
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'string' ? parsed : value
  } catch { return value }
}

interface MainScene {
  original: Buffer
  text: string
  /** The scene project.godot names, quotes removed, or null without one. */
  current: string | null
  /** No main scene, or the one this app wrote last: the app may move it. */
  ours: boolean
}

function readMainScene(game: string): MainScene | null {
  const project = join(game, 'project.godot')
  if (!existsSync(project)) return null
  const original = readFileSync(project)
  const text = original.toString('utf8')
  const raw = projectMainScene(text)
  const mine = recorded(game)
  return { original, text, current: raw === null ? null : unquoted(raw), ours: raw === null || (mine !== null && raw === JSON.stringify(mine)) }
}

function writeMainScene(game: string, { original, text }: MainScene, scene: string): void {
  writeGymProject(game, original, withMainScene(text, scene))
  writeJsonAtomic(join(game, RECORD), { scene })
}

/**
 * After 「Godot에서 해 보기」: a game without a main scene gets this room scene, so Godot's ▶ opens it too. A main scene
 * this app wrote follows the newest tried room unless it is a room's published scene (the game's start room); one the
 * user chose is left alone. True when the game had none before.
 * Never throws: an open Godot editor or a changed project.godot only leaves it for the next try.
 */
export function adoptRoomMainScene(game: string, scene: string): boolean {
  try {
    const main = readMainScene(game)
    if (!main || main.current === scene || !main.ours) return false
    const from = main.current === null ? null : sceneRoom(main.current)
    if (from && from.version === undefined) return false
    writeMainScene(game, main, scene)
    return main.current === null
  } catch {
    return false
  }
}

/**
 * After 「게임에 넣기」: a game without a main scene, or one whose app-written main scene is a tried version of this
 * room, starts in the room's published scene instead. Other rooms and a main scene the user chose are left alone.
 * True when the main scene changed. Throws when project.godot cannot be written (an open Godot editor).
 */
export function adoptPublishedRoomScene(game: string, room: string): boolean {
  const scene = publishedRoomScene(room)
  if (!existsSync(join(game, scene.slice('res://'.length)))) return false
  const main = readMainScene(game)
  if (!main || main.current === scene || !main.ours) return false
  if (main.current !== null) {
    const from = sceneRoom(main.current)
    if (from?.room !== room || from.version === undefined) return false
  }
  writeMainScene(game, main, scene)
  return true
}

/** The user set the main scene themselves: the app asks before it changes that. */
export const mainSceneChosen = (game: string): boolean => {
  const main = readMainScene(game)
  return !!main && main.current !== null && !main.ours
}

/** Where the game starts when its main scene is a room's scene; a version scene is an old 「해 보기」 one. */
export function gameStartRoom(game: string): { room: string; version?: number } | null {
  try {
    const current = readMainScene(game)?.current
    return current ? sceneRoom(current) : null
  } catch { return null }
}

export function startSceneOf(game: string): string | null {
  try { return readMainScene(game)?.current ?? null } catch { return null }
}

/** The start scene when it is not a room of this app; null for a new game without one. */
export function codeStartScene(game: string): string | null {
  const current = startSceneOf(game)
  return current !== null && !sceneRoom(current) ? current : null
}

/**
 * 「게임 시작 방으로 정하기」: the main scene becomes the room's published scene. A main scene the user chose
 * themselves is replaced only with `replaceChosen`; without it the answer names that scene so the screen can ask.
 */
export function setGameStartRoom(game: string, room: string, inGame: boolean, replaceChosen = false):
  { ok: true } | { ok: false; message: string; chosen?: string } {
  const scene = publishedRoomScene(room)
  if (!inGame || !existsSync(join(game, scene.slice('res://'.length)))) return { ok: false, message: startRoomBlocked }
  try {
    const main = readMainScene(game)
    if (!main) return { ok: false, message: 'project.godot를 찾을 수 없습니다.' }
    if (main.current === scene) {
      if (!main.ours) writeJsonAtomic(join(game, RECORD), { scene })
      return { ok: true }
    }
    if (!main.ours && !replaceChosen) return { ok: false, message: `게임 시작 장면을 직접 정해 두었습니다(${main.current}).`, chosen: main.current ?? '' }
    writeMainScene(game, main, scene)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** What the room screen shows about the start room: this room is it, or an old tried scene of it is, or why not. */
export function roomStartState(game: string, room: string, inGame: boolean): RoomStartState {
  const start = gameStartRoom(game)
  const here = start?.room === room ? start : null
  const publishable = inGame && existsSync(join(game, publishedRoomScene(room).slice('res://'.length)))
  return { start: here !== null && here.version === undefined, ...(here?.version !== undefined ? { tried: here.version } : {}),
    ...(publishable ? {} : { blocked: startRoomBlocked }) }
}

export const startRoomBlocked = '게임에 넣은 방만 시작 방으로 정할 수 있습니다. 먼저 게임에 넣으세요.'
