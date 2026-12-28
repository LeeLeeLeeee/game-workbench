import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync, type Stats } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type { PlayAddonState, PlayAddonUpdateResult } from '../../shared/gymPlayConnection'
import { GROUND_MOTION_API, PROP_LAYER_API } from '../../shared/maker/prop'
import { OUTSIDE_API } from '../../shared/maker/roomLight'
import { writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import versions from './playAddonVersions.json'
import gymVersions from './gymAddonVersions.json'

export type AddonName = 'workbench_play' | 'gym'
/**
 * Written before the old add-on moves out; removed only once the new add-on, or the old one put back, passes the full
 * check. While it is there, reading only reports it and the user puts the old add-on back.
 */
const addonJournal = (addon: AddonName) => addon === 'gym' ? '.workbench/addon-update-gym.json' : '.workbench/addon-update.json'

export const addonBackups = '.workbench/addon-backups'
/** Created exclusively while an update or a put-back runs, so two windows never move the same folders. */
const lock = '.workbench/addon-update.lock'
const changedMessage = '확인한 뒤 애드온 파일이 바뀌었습니다. 바뀐 목록을 다시 보고 누르세요.'
const stoppedMessage = '애드온 바꾸기가 중간에 멈췄습니다.'
const lockedMessage = `다른 창이 애드온을 바꾸는 중입니다. 그런 창이 없으면 ${lock}을 지운 뒤 다시 누르세요.`
const manualNote = (addon: AddonName, backup?: string) => `손으로 되돌리려면 addons/${addon}가 있으면 다른 곳으로 옮기고, ${backup ?? addonBackups + ' 안의 가장 최근 폴더'}/${addon}를 addons/${addon}로 옮긴 뒤 ${addonJournal(addon)}을 지우세요(Finder에서 숨은 폴더 보기: ⌘⇧.).`

const sha256 = (content: Buffer | string) => createHash('sha256').update(content).digest('hex')
const gamePath = (game: string, path: string) => relative(game, path).split(sep).join('/')

/** A `const NAME := 3` marker, with spaces and an end-of-line comment allowed; 0 when missing. roomEditor uses it too. */
export function addonApi(text: string, name: string): number {
  const line = new RegExp(`^[ \\t]*const[ \\t]+${name}[ \\t]*:=[ \\t]*(\\d+)[ \\t]*(?:#[^\\r\\n]*)?\\r?$`, 'm')
  return Number(line.exec(text)?.[1] ?? 0)
}

export const supportsOutsideFloor = (loader: string): boolean => addonApi(loader, 'OUTSIDE_API') >= OUTSIDE_API
export const PICTURE_API = 1
/** Values a newer room can hold; map.gd without the marker would draw the room as if they were missing. */
export const supportsRoomValues = (loader: string, version = 1): boolean => addonApi(loader, 'ROOM_VALUES_API') >= version
export const supportsPortraits = (talk: string): boolean => addonApi(talk, 'PORTRAIT_API') >= 1
export const supportsRoomPictures = (loader: string): boolean => addonApi(loader, 'PICTURE_API') >= PICTURE_API

const supportsPropLayers = (loader: string): boolean => addonApi(loader, 'PROP_LAYER_API') >= PROP_LAYER_API
/** baked_effects.gd plays layer effects (layers/ sheets, lasts, blend); the marker sits in workbench_play.gd. */
export const EFFECT_LAYER_API = 1
const supportsEffectLayers = (main: string): boolean => addonApi(main, 'EFFECT_LAYER_API') >= EFFECT_LAYER_API
export function needsSmoothScreenUpdate(game: string, required = 1): boolean {
  try {
    const addon = gameDir(game, 'addons/workbench_play', false)
    if (!addon) return false
    const file = join(addon, 'pixel_screen.gd')
    return !look(file)?.isFile() || addonApi(readFileSync(file, 'utf8'), 'SMOOTH_SCREEN_API') < required
  } catch {
    // An unreadable add-on must not prevent access to the game's settings.
    return false
  }
}

const supportsOwnScreen = (screen: string): boolean => addonApi(screen, 'OWN_SCREEN_API') >= 1
const supportsQuarterFloor = (loader: string): boolean => addonApi(loader, 'QUARTER_FLOOR_API') >= 1
export const supportsShadowFreeRoom = (loader: string): boolean => addonApi(loader, 'SHADOW_FREE_ROOM_API') >= 1
export const wallAddonApis = (loader: string): PlayAddonState['wallApis'] => ({
  TOP_WALL_API: addonApi(loader, 'TOP_WALL_API'),
  BOX_WALL_API: addonApi(loader, 'BOX_WALL_API')
})
const supportsGroundMotion = (loader: string): boolean => addonApi(loader, 'GROUND_MOTION_API') >= GROUND_MOTION_API

/** An edited file whose `*_API` marker is missing or lower than the app's is still older than the app. */
function olderMarkers(mine: string, app: string): boolean {
  return [...app.matchAll(/^[ \t]*const[ \t]+(\w+_API)[ \t]*:=/gm)].some(([, name]) => addonApi(mine, name) < addonApi(app, name))
}

/** Scripts first, then the rest, each by name. */
const ordered = (files: string[]) => [...files].sort((a, b) =>
  Number(!a.endsWith('.gd')) - Number(!b.endsWith('.gd')) || (a < b ? -1 : a > b ? 1 : 0))

function addonFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return []
    const file = prefix + entry.name
    if (entry.isDirectory()) return addonFiles(join(dir, entry.name), `${file}/`)
    return entry.isFile() ? [file] : []
  })
}

/** lstat, or null only when nothing is there; any other error stops the caller before it writes. */
function look(path: string): Stats | null {
  try { return lstatSync(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * A folder below the game root whose every part is a real folder, not a link to somewhere else. With
 * `create`, missing parts are made one at a time under a checked parent; without it, null when one is missing.
 */
export function gameDir(game: string, folder: string, create: boolean): string | null {
  let path = game
  for (const part of folder.split('/')) {
    path = join(path, part)
    const stat = look(path)
    if (!stat && !create) return null
    if (!stat) {
      mkdirSync(path)
      continue
    }
    if (stat.isSymbolicLink()) throw new Error(`게임 안의 ${folder} 경로에 링크가 있어 애드온을 바꾸지 않습니다.`)
    if (!stat.isDirectory()) throw new Error(`게임 안의 ${folder}이 폴더가 아니어서 애드온을 바꾸지 않습니다.`)
  }
  return path
}

/** The registered game folder is still there and is a Godot project. */
export function checkGame(game: string): void {
  if (!look(game) || !statSync(game).isDirectory()) throw new Error('게임 폴더를 찾을 수 없습니다. 게임을 옮겼다면 설정에서 다시 고르세요.')
  if (!look(join(game, 'project.godot'))?.isFile()) throw new Error('게임 폴더에 project.godot가 없어 애드온을 바꾸지 않습니다.')
}

type Tree = Record<string, string>

/** Every file under a game folder (dot files too) with its SHA-256; links and other non-files are refused. */
function gameTree(folder: string, prefix = ''): Tree {
  const tree: Tree = {}
  for (const entry of readdirSync(folder).sort()) {
    const path = join(folder, entry)
    const stat = look(path)
    if (!stat) continue
    if (stat.isSymbolicLink()) throw new Error(`링크인 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
    if (stat.isDirectory()) Object.assign(tree, gameTree(path, `${prefix}${entry}/`))
    else if (stat.isFile()) tree[prefix + entry] = sha256(readFileSync(path))
    else throw new Error(`일반 파일이 아닌 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
  }
  return tree
}
const sameTree = (a: Tree, b: Tree) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
const treeToken = (tree: Tree | null) => sha256(JSON.stringify(tree && Object.entries(tree).sort()))
const appTree = (source: string): Tree => Object.fromEntries(addonFiles(source).map((file) => [file, sha256(readFileSync(join(source, file)))]))

/** Copies one file into a folder this update made, and checks the copy. */
function copyChecked(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
  if (!readFileSync(to).equals(readFileSync(from))) throw new Error(`애드온 파일을 옮겨 담지 못했습니다: ${from}`)
}

/** The newest backup folder that holds an old add-on, relative to the game. */
function latestBackup(game: string, addon: AddonName): string | undefined {
  const backups = gameDir(game, addonBackups, false)
  if (!backups) return undefined
  const names = readdirSync(backups).filter((name) => name.startsWith(`${addon}-`) && look(join(backups, name, addon))?.isDirectory()).sort()
  return names.length ? `${addonBackups}/${names.at(-1)}` : undefined
}

interface Journal { staging: string; backup: string | null; before: Tree | null }
/** A stopped update as the journal tells it; `problem` when it cannot be trusted, and then nothing may be moved. */
interface Stop { journal?: Journal; backup?: string; problem?: string }

/** A folder the journal names: every part from the game root a real folder; its absence is allowed. */
function journalFolder(game: string, folder: string, required: boolean): string | undefined {
  let path = game
  for (const part of folder.split('/')) {
    path = join(path, part)
    const stat = look(path)
    if (!stat && !required) return undefined
    if (!stat) return `${folder}이 없습니다.`
    if (stat.isSymbolicLink()) return `${folder} 경로에 링크가 있습니다.`
    if (!stat.isDirectory()) return `${folder}이 폴더가 아닙니다.`
  }
  return undefined
}

/** Reads the journal of a stopped update without changing anything; null when there is none. */
function readStop(game: string, addon: AddonName): Stop | null {
  const journal = addonJournal(addon)
  if (!gameDir(game, '.workbench', false) || !look(join(game, journal))) return null
  let data: unknown
  try { data = JSON.parse(readFileSync(join(game, journal), 'utf8')) } catch {
    return { problem: `${journal}을 읽을 수 없습니다.` }
  }
  const backup = isRecord(data) && typeof data.backup === 'string' && new RegExp(`^\\.workbench/addon-backups/${addon}-[\\w-]+$`).test(data.backup) ? data.backup : undefined
  const staging = isRecord(data) && typeof data.staging === 'string' && new RegExp(`^addons/\\.${addon}-update-[\\w-]+$`).test(data.staging) ? data.staging : undefined
  const before = isRecord(data) && isRecord(data.before) && Object.values(data.before).every((hash) => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash))
    ? data.before as Tree : null
  const firstInstall = isRecord(data) && data.backup === null && data.before === null
  if (!isRecord(data) || data.version !== 1 || !staging || (!firstInstall && (!backup || !before))) {
    return { backup, problem: `${journal}에 필요한 값이 없습니다.` }
  }
  const problem = journalFolder(game, 'addons', true) ?? journalFolder(game, staging, false) ??
    (backup ? journalFolder(game, `${backup}/${addon}`, true) : undefined) ?? journalFolder(game, `addons/${addon}`, false)
  return problem ? { backup, problem } : { journal: { staging, backup: backup ?? null, before }, backup }
}

const hasSkillPath = (script: string): boolean => /^static[ \t]+func[ \t]+skill_path[ \t]*\(/m.test(script)

/** How the game's addons/workbench_play compares with the app's (`source`). Reading never moves or removes a file. */
export function readPlayAddon(game: string, source: string, addon: AddonName = 'workbench_play'): PlayAddonState {
  const stop = readStop(game, addon)
  const files = addonFiles(source)
  const knownVersions: Record<string, string[]> = addon === 'gym' ? gymVersions : versions
  const target = gameDir(game, `addons/${addon}`, false)
  const tree = target ? gameTree(target) : null
  const old: string[] = []
  const edited: string[] = []
  const skillPath = addon === 'workbench_play' && !!target && !!tree?.['assets.gd'] &&
    hasSkillPath(readFileSync(join(target, 'assets.gd'), 'utf8'))
  for (const file of files) {
    const hash = tree?.[file]
    const app = readFileSync(join(source, file))
    if (!hash) old.push(file)
    if (!hash || hash === sha256(app)) continue
    if (knownVersions[file]?.includes(hash)) {
      old.push(file)
      continue
    }
    edited.push(file)
    const appScript = app.toString('utf8')
    const missingSkillPath = addon === 'workbench_play' && file === 'assets.gd' && !skillPath && hasSkillPath(appScript)
    if (missingSkillPath || olderMarkers(readFileSync(join(target!, file), 'utf8'), appScript)) old.push(file)
  }
  // What the user is shown, files only the game has included, so the update can tell when it changed.
  const loader = target && tree?.['map.gd'] ? readFileSync(join(target, 'map.gd'), 'utf8') : ''
  const main = target && tree?.['workbench_play.gd'] ? readFileSync(join(target, 'workbench_play.gd'), 'utf8') : ''
  const screen = target && tree?.['pixel_screen.gd'] ? readFileSync(join(target, 'pixel_screen.gd'), 'utf8') : ''
  const layout = target && tree?.['screen_layout.gd'] ? readFileSync(join(target, 'screen_layout.gd'), 'utf8') : ''
  const talk = target && tree?.['room_talk.gd'] ? readFileSync(join(target, 'room_talk.gd'), 'utf8') : ''
  const objects = target && tree?.['room_objects.gd'] ? readFileSync(join(target, 'room_objects.gd'), 'utf8') : ''
  const fight = target && tree?.['side_fight.gd'] ? readFileSync(join(target, 'side_fight.gd'), 'utf8') : ''
  const top = target && tree?.['top_fight.gd'] ? readFileSync(join(target, 'top_fight.gd'), 'utf8') : ''
  const combat = target && tree?.['combat.gd'] ? readFileSync(join(target, 'combat.gd'), 'utf8') : ''
  // The first release already passed the callback along, before these scripts had an API marker.
  const nearMiss = !!tree?.['near_miss.gd'] &&
    (addonApi(fight, 'NEAR_MISS_API') >= 1 || fight.includes('options.nearMiss = _near.attack.bind(')) &&
    (addonApi(main, 'NEAR_MISS_API') >= 1 || main.includes('rules.nearMiss = options.nearMiss.bind(')) &&
    (addonApi(combat, 'NEAR_MISS_API') >= 1 || combat.includes('rules.nearMiss.call('))
  const state: PlayAddonState = {
    goalTime: addonApi(loader, 'ROOM_GOAL_API') >= 3,
    task: addonApi(loader, 'TASK_API') >= 1,
    waves: addonApi(loader, 'TASK_API') >= 2,
    actionEffect: addonApi(loader, 'ACTION_EFFECT_API') >= 1,
    threadSound: addonApi(loader, 'ROOM_SOUND_API') >= 2,
    stitch: addonApi(loader, 'STITCH_API') >= 1,
    footpath: !!tree?.['footpath.gd'],
    nearMiss, standinItems: objects.includes('func standin_texture('),
    installed: !!target, skillPath, portraits: supportsPortraits(talk), bubbles: addonApi(talk, 'BUBBLE_API') >= 1, talkAfter: addonApi(talk, 'AFTER_API') >= 1, talkBodies: addonApi(talk, 'BODY_API') >= 1, idleBodies: addonApi(talk, 'IDLE_API') >= 1, screenApis: [...layout.matchAll(/^const (\w+_API) := \d+/gm)].map(([, api]) => api), outsideFloor: supportsOutsideFloor(loader), roomPictures: supportsRoomPictures(loader), propLayers: supportsPropLayers(loader), propLight: addonApi(loader, 'PROP_LIGHT_API') >= 1, effectLayers: supportsEffectLayers(main), groundMotion: supportsGroundMotion(loader), roomEffects: addonApi(loader, 'ROOM_EFFECTS_API') >= 1, roomGoal: addonApi(loader, 'ROOM_GOAL_API') >= 1, roomArrival: addonApi(loader, 'ROOM_GOAL_API') >= 2, roomSound: addonApi(loader, 'ROOM_SOUND_API') >= 1, trail: addonApi(loader, 'TRAIL_API') >= 1, walk: addonApi(loader, 'WALK_API') >= 1, trailViews: addonApi(loader, 'TRAIL_VIEWS_API') >= 1, quarterFloor: supportsQuarterFloor(loader), bossHands: addonApi(main, 'TARGET_BODY_API') >= 1, wallApis: wallAddonApis(loader), touch: addonApi(fight, 'TOUCH_API') >= 1,
    follow: addonApi(fight, 'FOLLOW_API') >= 1 && addonApi(top, 'TOP_FOLLOW_API') >= 1 && !!tree?.['pursuit.gd'],
    hitMs: addonApi(combat, 'HIT_MS_API') >= 1,
    noLaunch: addonApi(fight, 'LAUNCH_API') >= 2,
    timedProps: [main, loader].every(source => addonApi(source, 'TIMED_PROPS_API') >= 1),
    slip: [main, loader].every((source) => addonApi(source, 'SLIP_API') >= 1),
    standLine: addonApi(loader, 'STAND_LINE_API') >= 1,
    touchPickup: addonApi(loader, 'TOUCH_PICKUP_API') >= 1,
    shadowLift: addonApi(loader, 'SHADOW_LIFT_API') >= 1,
    flatShadows: addonApi(loader, 'FLAT_SHADOW_API') >= 1,
    returnTarget: addonApi(fight, 'LAUNCH_API') >= 3 && addonApi(combat, 'LAUNCH_API') >= 2 && addonApi(top, 'TOP_LAUNCH_API') >= 2,
    launch: [main, fight, combat].every((source) => addonApi(source, 'LAUNCH_API') >= 1) && addonApi(top, 'TOP_LAUNCH_API') >= 1,
    shadowFreeRoom: supportsShadowFreeRoom(loader), ownScreen: supportsOwnScreen(screen), status: addonApi(main, 'STATUS_API') >= 1, statusEffect: addonApi(main, 'STATUS_API') >= 2, screenFeel: addonApi(main, 'SCREEN_FEEL_API') >= 1, sounds: addonApi(main, 'SOUND_API') >= 1, old: ordered(old), edited: ordered(edited), token: treeToken(tree), backup: latestBackup(game, addon)
  }
  if (!stop) return state
  let gameProblem: string | undefined
  try { checkGame(game) } catch (error) { gameProblem = error instanceof Error ? error.message : String(error) }
  const problem = stop.problem ?? gameProblem
  return { ...state, interrupted: { ...(stop.backup ? { backup: stop.backup } : {}), restorable: !problem, ...(problem ? { problem: `${problem} ${manualNote(addon, stop.backup)}` } : {}) } }
}

/** The add-on is whole and the app's: what the room editor checks before it puts a room in after an update. */
export function addonProblem(game: string, source: string): string | undefined {
  const state = readPlayAddon(game, source)
  if (state.interrupted) return `${stoppedMessage} 되돌린 뒤 다시 넣으세요.`
  const different = [...new Set([...state.old, ...state.edited])]
  return different.length ? `게임의 애드온 파일이 앱 것과 다릅니다: ${different.join(', ')}` : undefined
}

/** Runs `work` holding the game's update lock, created exclusively. */
export function withAddonLock<T>(game: string, work: () => T): T {
  const path = join(gameDir(game, '.workbench', true)!, 'addon-update.lock')
  try { writeFileSync(path, `${process.pid}\n`, { flag: 'wx' }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(lockedMessage)
    throw error
  }
  try { return work() } finally { rmSync(path, { force: true }) }
}

const failure = (game: string, source: string, error: unknown, addon: AddonName): PlayAddonUpdateResult => {
  const message = error instanceof Error ? error.message : String(error)
  try { return { ok: false, message, state: readPlayAddon(game, source, addon) } } catch { return { ok: false, message } }
}

/**
 * Makes the game's add-on the app's, if its files are still the ones the user saw (`token`). The app files are copied
 * into a hidden staging folder; a journal is written; the old folder moves whole into a new hidden backup folder; the
 * files only the game has are copied from there (so a save made up to the move is in); and the staging folder takes the
 * add-on's place. The journal goes only when the result passes the full check; otherwise the stopped update stays for
 * the user to put back. Godot skips folders starting with a dot, so no copy defines a script twice.
 */
export function updatePlayAddon(game: string, source: string, token: string, addon: AddonName = 'workbench_play'): PlayAddonUpdateResult {
  try {
    checkGame(game)
    return withAddonLock(game, () => updateAddonFiles(game, source, token, addon))
  } catch (error) {
    return failure(game, source, error, addon)
  }
}

/** Caller holds the game’s add-on lock. */
export function updateAddonFiles(game: string, source: string, token: string, addon: AddonName): PlayAddonUpdateResult {
  const journal = addonJournal(addon)
  try {
  const state = readPlayAddon(game, source, addon)
  if (state.interrupted) return { ok: false, message: `${stoppedMessage} 먼저 되돌리세요.`, state }
  if (state.token !== token) return { ok: false, message: changedMessage, state }
  if (state.installed && !state.old.length && !state.edited.length) return { ok: true, state }
  const addons = gameDir(game, 'addons', true)!
  const backups = gameDir(game, addonBackups, true)!
  const target = join(addons, addon)
  const app = appTree(source)
  let staging: string | undefined = mkdtempSync(join(addons, `.${addon}-update-`))
  let backup: string | undefined
  try {
    for (const file of Object.keys(app)) copyChecked(join(source, file), join(staging, file))
    // The game may have saved an add-on file while the app files were copied.
    const before = state.installed ? gameTree(target) : null
    if (treeToken(before) !== token) {
      rmSync(staging, { recursive: true, force: true })
      return { ok: false, message: changedMessage, state: readPlayAddon(game, source, addon) }
    }
    // A new folder for every update, so two updates never share one.
    backup = before ? mkdtempSync(join(backups, `${addon}-${new Date().toISOString().replace(/[:.]/g, '-')}-`)) : undefined
    writeJsonAtomic(join(game, journal), { version: 1, staging: gamePath(game, staging), backup: backup ? gamePath(game, backup) : null, before })
  } catch (error) {
    // Nothing has moved yet: the staging folder and an empty backup folder are this update's own.
    rmSync(staging, { recursive: true, force: true })
    if (backup) rmdirSync(backup)
    throw error
  }
  const expected: Tree = { ...app }
  if (backup) {
    const old = join(backup, addon)
    renameSync(target, old)
    // Files only the game has come from the moved folder (lead design 5).
    for (const [file, hash] of Object.entries(gameTree(old))) {
      if (Object.hasOwn(app, file)) continue
      copyChecked(join(old, file), join(staging, file))
      expected[file] = hash
    }
  }
  renameSync(staging, target)
  staging = undefined
  // The journal goes only when the add-on is exactly what this update meant to put there.
  if (!sameTree(gameTree(target), expected)) {
    return { ok: false, message: `${stoppedMessage} 새 애드온이 기대와 다릅니다. 되돌리기를 누르세요.`, state: readPlayAddon(game, source, addon) }
  }
  rmSync(join(game, journal))
  return { ok: true, backup: backup && gamePath(game, backup), state: readPlayAddon(game, source, addon) }
  } catch (error) {
    return failure(game, source, error, addon)
  }
}

/**
 * Puts the old add-on of a stopped update back, only when asked: a folder standing in the add-on's place moves aside
 * into the backup folder first. Staging, the moved-aside app copy and the journal are removed only after the old add-on
 * matches what the journal recorded. A journal that cannot be trusted moves nothing.
 */
export function restorePlayAddon(game: string, source: string, addon: AddonName = 'workbench_play'): PlayAddonUpdateResult {
  const journal = addonJournal(addon)
  try {
    checkGame(game)
    return withAddonLock(game, () => {
      const stop = readStop(game, addon)
      if (!stop) return { ok: false, message: '되돌릴 애드온 바꾸기가 없습니다.', state: readPlayAddon(game, source, addon) }
      if (!stop.journal) return { ok: false, message: `${stop.problem} ${manualNote(addon, stop.backup)}`, state: readPlayAddon(game, source, addon) }
      const { staging, backup, before } = stop.journal
      const target = join(game, `addons/${addon}`)
      const app = appTree(source)
      const standing = look(target)
      if (backup && before) {
        const aside = join(game, backup, `${addon}-new`)
        if (standing && look(aside)) return { ok: false, message: `${backup}/${addon}-new가 이미 있습니다. ${manualNote(addon, backup)}`, state: readPlayAddon(game, source, addon) }
        if (standing) renameSync(target, aside)
        renameSync(join(game, backup, addon), target)
        if (!sameTree(gameTree(target), before)) {
          return { ok: false, message: `되돌린 애드온이 바꾸기 전과 다릅니다. ${manualNote(addon, backup)}`, state: readPlayAddon(game, source, addon) }
        }
        // The moved-aside folder goes only when it holds nothing but the app files and copies of the game's own files.
        const copies: Tree = { ...Object.fromEntries(Object.entries(before).filter(([file]) => !Object.hasOwn(app, file))), ...app }
        if (look(aside) && sameTree(gameTree(aside), copies)) rmSync(aside, { recursive: true })
      } else if (standing) {
        // A first install: the folder goes only when it is exactly the app's add-on.
        if (!sameTree(gameTree(target), app)) return { ok: false, message: `addons/${addon}에 앱 것이 아닌 파일이 있습니다. ${manualNote(addon)}`, state: readPlayAddon(game, source, addon) }
        rmSync(target, { recursive: true })
      }
      if (look(join(game, staging))) rmSync(join(game, staging), { recursive: true })
      if (backup && !readdirSync(join(game, backup)).length) rmdirSync(join(game, backup))
      rmSync(join(game, journal))
      return { ok: true, state: readPlayAddon(game, source, addon) }
    })
  } catch (error) {
    return failure(game, source, error, addon)
  }
}
