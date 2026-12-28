import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { addonApi, addonProblem, readPlayAddon, restorePlayAddon, updatePlayAddon } from '../../src/main/gym/playAddon'

const repo = resolve(__dirname, '../../..')
const source = join(repo, 'godot/addons/workbench_play')
let dir = ''
let game = ''
let addon = ''

/** The first committed version of an add-on file: map.gd then had no LIGHT_API. */
function firstVersion(file: string): string {
  const commits = execFileSync('git', ['-C', source, 'log', '--format=%H', '--', file], { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' }).trim().split('\n')
  return execFileSync('git', ['-C', source, 'show', `${commits.at(-1)}:./${file}`], { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' })
}
const versionList = join(__dirname, '../../src/main/gym/playAddonVersions.json')
const appFiles = () => readdirSync(source).filter((name) => !name.startsWith('.'))
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
/** Every file under a folder with its content hash, to see that nothing changed. */
function tree(folder: string, prefix = ''): Record<string, string> {
  if (!existsSync(folder)) return {}
  return Object.assign({}, ...readdirSync(folder, { withFileTypes: true }).map((entry) => entry.isDirectory()
    ? tree(join(folder, entry.name), `${prefix}${entry.name}/`) : { [prefix + entry.name]: sha(join(folder, entry.name)) }))
}
const update = () => updatePlayAddon(game, source, readPlayAddon(game, source).token)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-play-addon-'))
  game = join(dir, 'game')
  addon = join(game, 'addons/workbench_play')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Copy"\n')
  cpSync(source, addon, { recursive: true })
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

it('sees nothing to update when the game has the app add-on', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, outsideFloor: true, roomPictures: true, propLayers: true, groundMotion: true, roomGoal: true, roomSound: true, quarterFloor: true, old: [], edited: [] })
  const result = update()
  expect(result).toMatchObject({ ok: true })
  expect(result.ok && result.backup).toBeUndefined()
})

it.each([
  { marker: 'OUTSIDE_API', outsideFloor: false, roomPictures: true },
  { marker: 'PICTURE_API', outsideFloor: true, roomPictures: false },
  { marker: 'PROP_LAYER_API', outsideFloor: true, roomPictures: true },
  { marker: 'ROOM_GOAL_API', outsideFloor: true, roomPictures: true },
  { marker: 'TRAIL_VIEWS_API', outsideFloor: true, roomPictures: true },
  { marker: 'WALK_API', outsideFloor: true, roomPictures: true },
  { marker: 'TRAIL_API', outsideFloor: true, roomPictures: true },
  { marker: 'ROOM_SOUND_API', outsideFloor: true, roomPictures: true },
  { marker: 'GROUND_MOTION_API', outsideFloor: true, roomPictures: true },
  { marker: 'QUARTER_FLOOR_API', outsideFloor: true, roomPictures: true },
  { marker: 'SHADOW_FREE_ROOM_API', outsideFloor: true, roomPictures: true },
  { marker: 'FLAT_SHADOW_API', outsideFloor: true, roomPictures: true },
  { marker: 'SHADOW_LIFT_API', outsideFloor: true, roomPictures: true }
])('reads map loader features independently without $marker', ({ marker, outsideFloor, roomPictures }) => {
  const map = join(addon, 'map.gd')
  writeFileSync(map, readFileSync(map, 'utf8').replace(new RegExp(`^const ${marker} := .*\n`, 'm'), ''))
  expect(readPlayAddon(game, source)).toMatchObject({ outsideFloor, roomPictures, propLayers: marker !== 'PROP_LAYER_API', groundMotion: marker !== 'GROUND_MOTION_API', roomGoal: marker !== 'ROOM_GOAL_API', roomSound: marker !== 'ROOM_SOUND_API', trail: marker !== 'TRAIL_API', walk: marker !== 'WALK_API', trailViews: marker !== 'TRAIL_VIEWS_API', quarterFloor: marker !== 'QUARTER_FLOOR_API', shadowFreeRoom: marker !== 'SHADOW_FREE_ROOM_API', shadowLift: marker !== 'SHADOW_LIFT_API', flatShadows: marker !== 'FLAT_SHADOW_API', old: ['map.gd'] })
})

it('M38: reads layer effect support from workbench_play.gd', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ effectLayers: true, bossHands: true })
  const main = join(addon, 'workbench_play.gd')
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const EFFECT_LAYER_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ effectLayers: false, propLayers: true, old: ['workbench_play.gd'] })
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const TARGET_BODY_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ bossHands: false })
})

it('distinguishes launching from the room option to stay put', () => {
  const file = join(addon, 'side_fight.gd')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^const LAUNCH_API := .*$/m, 'const LAUNCH_API := 1'))
  expect(readPlayAddon(game, source)).toMatchObject({ launch: true, noLaunch: false, returnTarget: false })
  expect(update()).toMatchObject({ ok: true, state: { launch: true, noLaunch: true, returnTarget: true } })
})

it('reports an old attack runtime even with new room scripts, and updates it in place', () => {
  const combat = join(addon, 'combat.gd')
  writeFileSync(combat, firstVersion('combat.gd'))
  expect(readPlayAddon(game, source)).toMatchObject({ touch: true, launch: false, nearMiss: false, old: ['combat.gd'] })
  expect(update()).toMatchObject({ ok: true, state: { launch: true, nearMiss: true, old: [] } })
})

it.each(['side_fight.gd', 'workbench_play.gd'])('needs the near miss callback in %s too', (file) => {
  writeFileSync(join(addon, file), firstVersion(file))
  expect(readPlayAddon(game, source)).toMatchObject({ nearMiss: false, old: [file] })
})

it('recognises the first near miss release without API markers', () => {
  for (const file of ['side_fight.gd', 'workbench_play.gd', 'combat.gd']) {
    const path = join(addon, file)
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^const NEAR_MISS_API := .*\n/m, ''))
  }
  expect(readPlayAddon(game, source).nearMiss).toBe(true)
})

it('W216: reads hurting by touch from side_fight.gd', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ touch: true })
  const fight = join(addon, 'side_fight.gd')
  writeFileSync(fight, readFileSync(fight, 'utf8').replace(/^const TOUCH_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ touch: false, old: ['side_fight.gd'] })
})

it('reads from pixel_screen.gd whether a large game screen can be shown', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ ownScreen: true })
  const screen = join(addon, 'pixel_screen.gd')
  writeFileSync(screen, readFileSync(screen, 'utf8').replace(/^const OWN_SCREEN_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ ownScreen: false, old: ['pixel_screen.gd'] })
})

it('reads from workbench_play.gd whether a skill can put a status on its target', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ status: true })
  const main = join(addon, 'workbench_play.gd')
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const STATUS_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ status: false, old: ['workbench_play.gd'] })
})

it('reads from workbench_play.gd whether a skill shakes and flashes in the game', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ screenFeel: true })
  const main = join(addon, 'workbench_play.gd')
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const SCREEN_FEEL_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ screenFeel: false, old: ['workbench_play.gd'] })
})

it('reads from workbench_play.gd whether the game plays sounds on cuts and room music', () => {
  expect(readPlayAddon(game, source)).toMatchObject({ sounds: true })
  const main = join(addon, 'workbench_play.gd')
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const SOUND_API := .*\n/m, ''))
  expect(readPlayAddon(game, source)).toMatchObject({ sounds: false, old: ['workbench_play.gd'] })
})

it('replaces an add-on from an earlier app version, keeping the whole old folder in the game', () => {
  const old = firstVersion('map.gd')
  expect(old).not.toMatch(/^const LIGHT_API/m)
  writeFileSync(join(addon, 'map.gd'), old)
  rmSync(join(addon, 'room_preview.gd'))
  writeFileSync(join(addon, 'map.gd.uid'), 'uid://keep\n')
  const before = tree(addon)
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, old: ['map.gd', 'room_preview.gd'], edited: [] })

  const result = update()
  if (!result.ok) throw new Error(result.message)
  expect(result.state).toMatchObject({ old: [], edited: [], backup: result.backup })
  expect(readFileSync(join(addon, 'map.gd'), 'utf8')).toBe(readFileSync(join(source, 'map.gd'), 'utf8'))
  expect(existsSync(join(addon, 'room_preview.gd'))).toBe(true)
  // Files only the game has (Godot's .uid) stay.
  expect(readFileSync(join(addon, 'map.gd.uid'), 'utf8')).toBe('uid://keep\n')
  // The old folder, whole, sits in a hidden folder Godot does not load, so no script is defined twice.
  expect(result.backup).toMatch(/^\.workbench\/addon-backups\/workbench_play-[\w-]+$/)
  expect(tree(join(game, result.backup!, 'workbench_play'))).toEqual(before)
  // No staging folder, journal or lock is left.
  expect(readdirSync(join(game, 'addons'))).toEqual(['workbench_play'])
  expect(existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
  expect(existsSync(join(game, '.workbench/addon-update.lock'))).toBe(false)
})

it('names add-on files the game edited and still offers the update when one is older', () => {
  const combat = join(addon, 'combat.gd')
  writeFileSync(combat, readFileSync(combat, 'utf8') + '\n# my change\n')
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, old: [], edited: ['combat.gd'] })

  // An edited map.gd without the app's LIGHT_API is older too.
  const loader = join(addon, 'map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const LIGHT_API := \d+$/m, '').concat('\n# mine\n'))
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, old: ['map.gd'], edited: ['combat.gd', 'map.gd'] })

  const result = update()
  if (!result.ok) throw new Error(result.message)
  expect(readFileSync(join(game, result.backup!, 'workbench_play/combat.gd'), 'utf8')).toContain('# my change')
  expect(readFileSync(combat, 'utf8')).toBe(readFileSync(join(source, 'combat.gd'), 'utf8'))
  expect(result.state).toMatchObject({ old: [], edited: [] })
})

it('lists the scripts before the other files', () => {
  writeFileSync(join(addon, 'README.md'), firstVersion('README.md'))
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  expect(readPlayAddon(game, source).old).toEqual(['map.gd', 'README.md'])
})

it('puts the whole add-on into a game that has none', () => {
  rmSync(addon, { recursive: true })
  expect(readPlayAddon(game, source)).toMatchObject({ installed: false, edited: [] })
  expect(readPlayAddon(game, source).old.sort()).toEqual(appFiles().sort())
  expect(update()).toMatchObject({ ok: true, backup: undefined, state: { installed: true, old: [], edited: [] } })
  // Putting the add-on in does not say the game's code opens the app's rooms: only adding a game marks it (W60d review 1).
  expect(existsSync(join(game, 'workbench-map.json'))).toBe(false)
})

it('does not write through a linked add-on file', () => {
  const outside = join(dir, 'outside.gd')
  writeFileSync(outside, 'extends Node\n')
  rmSync(join(addon, 'map.gd'))
  symlinkSync(outside, join(addon, 'map.gd'))
  expect(() => readPlayAddon(game, source)).toThrow('링크')
  expect(updatePlayAddon(game, source, 'seen before the link')).toMatchObject({ ok: false, message: expect.stringContaining('링크') })
  expect(readFileSync(outside, 'utf8')).toBe('extends Node\n')
})

it.each(['addons', '.workbench', '.workbench/addon-backups'])('refuses when %s links outside the game (astra P1-1)', (linked) => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  const outside = join(dir, 'outside')
  mkdirSync(join(game, '.workbench/addon-backups'), { recursive: true })
  cpSync(join(game, linked), outside, { recursive: true })
  rmSync(join(game, linked), { recursive: true })
  symlinkSync(outside, join(game, linked))
  const before = tree(outside)
  expect(() => readPlayAddon(game, source)).toThrow('링크')
  expect(updatePlayAddon(game, source, 'seen before the link')).toMatchObject({ ok: false, message: expect.stringContaining('링크') })
  expect(tree(outside)).toEqual(before)
})

it('shows the list again when a file changed after the warning (astra P1-3)', () => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  const seen = readPlayAddon(game, source)
  expect(seen.edited).toEqual([])
  const combat = join(addon, 'combat.gd')
  writeFileSync(combat, readFileSync(combat, 'utf8') + '\n# saved after the warning\n')
  const before = tree(addon)
  const result = updatePlayAddon(game, source, seen.token)
  expect(result).toMatchObject({ ok: false, state: { old: ['map.gd'], edited: ['combat.gd'] } })
  expect(tree(addon)).toEqual(before)
  expect(existsSync(join(game, '.workbench/addon-backups'))).toBe(false)
})

it('tells old app files from edited ones without git, from the built-in version list (astra P2-4, Opus P3-1)', () => {
  const plain = join(dir, 'app-without-git')
  cpSync(source, plain, { recursive: true })
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  writeFileSync(join(addon, 'README.md'), firstVersion('README.md'))
  const combat = firstVersion('combat.gd')
  writeFileSync(join(addon, 'combat.gd'), combat)
  const expected = combat === readFileSync(join(source, 'combat.gd'), 'utf8') ? ['map.gd', 'README.md'] : ['combat.gd', 'map.gd', 'README.md']
  expect(readPlayAddon(game, plain)).toMatchObject({ old: expected, edited: [] })
})

it('lists every committed and current add-on file in the built-in version list', () => {
  const log = execFileSync('git', ['-C', source, 'log', '-m', '--format=', '--raw', '--no-abbrev', '--relative', '--', '.'], { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' })
  const blobs = [...log.matchAll(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^\t\n]+)$/gm)]
    .flatMap(([, before, after, file]) => [before, after].filter((blob) => !/^0+$/.test(blob)).map((blob) => ({ file, blob })))
  const listed: Record<string, string[]> = existsSync(versionList) ? JSON.parse(readFileSync(versionList, 'utf8')) : {}
  const ids = [...new Set(blobs.map(({ blob }) => blob))]
  const batch = execFileSync('git', ['-C', source, 'cat-file', '--batch'], {
    input: `${ids.join('\n')}\n`, maxBuffer: 64 * 1024 * 1024, timeout: 60_000, killSignal: 'SIGKILL'
  })
  const hashes = new Map<string, string>()
  let offset = 0
  for (const id of ids) {
    const newline = batch.indexOf(10, offset)
    expect(newline, id).toBeGreaterThan(offset)
    const [blob, type, size] = batch.toString('ascii', offset, newline).split(' ')
    expect([blob, type], id).toEqual([id, 'blob'])
    expect(size, id).toMatch(/^\d+$/)
    const end = newline + 1 + Number(size)
    expect(batch[end], id).toBe(10)
    hashes.set(id, createHash('sha256').update(batch.subarray(newline + 1, end)).digest('hex'))
    offset = end + 1
  }
  expect(offset).toBe(batch.length)
  for (const { file, blob } of blobs) {
    expect(listed[file], `${file} ${blob}: run npm run addon-versions`).toContain(hashes.get(blob))
  }
  for (const file of appFiles()) expect(listed[file], `${file}: run npm run addon-versions`).toContain(sha(join(source, file)))
})

it('reads version markers with spaces and end-of-line comments (astra P2-5)', () => {
  expect(addonApi('const LIGHT_API := 2 # game\n', 'LIGHT_API')).toBe(2)
  expect(addonApi('const  LIGHT_API  :=  3\t\r\n', 'LIGHT_API')).toBe(3)
  expect(addonApi('# const LIGHT_API := 4\n', 'LIGHT_API')).toBe(0)
  const loader = join(addon, 'map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const LIGHT_API := \d+$/m, 'const LIGHT_API := 2 # game'))
  expect(readPlayAddon(game, source)).toMatchObject({ old: [], edited: ['map.gd'] })
})

it('keeps two updates in the same millisecond in two backup folders (astra P2-6)', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'))
  const loader = join(addon, 'map.gd')
  writeFileSync(loader, 'extends Node2D # first\n')
  const first = update()
  writeFileSync(loader, 'extends Node2D # second\n')
  const second = update()
  if (!first.ok || !second.ok) throw new Error('update failed')
  expect(first.backup).not.toBe(second.backup)
  expect(readFileSync(join(game, first.backup!, 'workbench_play/map.gd'), 'utf8')).toBe('extends Node2D # first\n')
  expect(readFileSync(join(game, second.backup!, 'workbench_play/map.gd'), 'utf8')).toBe('extends Node2D # second\n')
})

it('does not recreate a moved game or write into a folder without project.godot (astra P3-9)', () => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  const token = readPlayAddon(game, source).token
  rmSync(join(game, 'project.godot'))
  expect(updatePlayAddon(game, source, token)).toMatchObject({ ok: false, message: expect.stringContaining('project.godot') })
  rmSync(game, { recursive: true })
  expect(updatePlayAddon(game, source, token)).toMatchObject({ ok: false })
  expect(existsSync(game)).toBe(false)
})

/**
 * The state an update stopped between moving the old add-on out and moving the new one in leaves: the journal, the old
 * folder in its backup, a finished staging folder, no add-on.
 */
function stopped(journal: Record<string, unknown> | string = {}) {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  const before = tree(addon)
  const backup = '.workbench/addon-backups/workbench_play-stopped'
  const staging = 'addons/.workbench_play-update-stopped'
  mkdirSync(join(game, backup), { recursive: true })
  cpSync(source, join(game, staging), { recursive: true })
  cpSync(addon, join(game, backup, 'workbench_play'), { recursive: true })
  rmSync(addon, { recursive: true })
  writeFileSync(join(game, '.workbench/addon-update.json'),
    typeof journal === 'string' ? journal : JSON.stringify({ version: 1, staging, backup, before, ...journal }))
  return { before, backup, staging }
}

it('only reports a stopped update when reading, and puts the old add-on back when asked (lead design 1, 4)', () => {
  const { before, backup } = stopped()
  const game0 = tree(game)
  const state = readPlayAddon(game, source)
  expect(state.interrupted).toEqual({ backup, restorable: true })
  expect(tree(game)).toEqual(game0)
  const result = restorePlayAddon(game, source)
  expect(result).toMatchObject({ ok: true, state: { installed: true, old: ['map.gd'] } })
  expect(result.state?.interrupted).toBeUndefined()
  expect(tree(addon)).toEqual(before)
  expect(readdirSync(join(game, 'addons'))).toEqual(['workbench_play'])
  expect(existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
  expect(existsSync(join(game, '.workbench/addon-update.lock'))).toBe(false)
  expect(existsSync(join(game, backup))).toBe(false)
})

it.each([
  ['a cut journal', '{"version": 1, "staging": "addons/.workb'],
  ['a journal without its backup', { backup: undefined }],
  ['a journal whose backup is gone', { backup: '.workbench/addon-backups/workbench_play-elsewhere' }]
])('moves nothing for %s and says how to put it back by hand (astra review 2 P2-1)', (_name, journal) => {
  stopped(journal)
  const game0 = tree(game)
  expect(readPlayAddon(game, source).interrupted).toMatchObject({ restorable: false })
  expect(restorePlayAddon(game, source)).toMatchObject({ ok: false })
  expect(tree(game)).toEqual(game0)
})

it('moves nothing when a path in the journal runs through a link (astra review 2 P1)', () => {
  const { staging } = stopped()
  const outside = join(dir, 'outside')
  cpSync(join(game, staging), outside, { recursive: true })
  rmSync(join(game, staging), { recursive: true })
  symlinkSync(outside, join(game, staging))
  const before = tree(outside)
  expect(readPlayAddon(game, source).interrupted).toMatchObject({ restorable: false })
  expect(restorePlayAddon(game, source)).toMatchObject({ ok: false, message: expect.stringContaining('링크') })
  expect(tree(outside)).toEqual(before)
  expect(existsSync(join(game, staging))).toBe(true)
})

it('keeps a folder made in the add-on place meanwhile and still puts the old add-on back (astra review 2 P2-2)', () => {
  const { before, backup } = stopped()
  mkdirSync(addon)
  writeFileSync(join(addon, 'extra.gd'), 'extends Node # made meanwhile\n')
  expect(readPlayAddon(game, source).interrupted).toMatchObject({ restorable: true })
  const result = restorePlayAddon(game, source)
  expect(result).toMatchObject({ ok: true })
  expect(tree(addon)).toEqual(before)
  // The folder that stood in the way is kept next to where the old add-on was.
  expect(readFileSync(join(game, backup, 'workbench_play-new/extra.gd'), 'utf8')).toBe('extends Node # made meanwhile\n')
})

it('does not put back or update while project.godot is missing (astra review 2 P2-5)', () => {
  stopped()
  rmSync(join(game, 'project.godot'))
  const game0 = tree(game)
  expect(restorePlayAddon(game, source)).toMatchObject({ ok: false, message: expect.stringContaining('project.godot') })
  expect(tree(game)).toEqual(game0)
})

it('stops when another window holds the update lock (astra review 2 P2-4)', () => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/addon-update.lock'), '123\n')
  const before = tree(addon)
  expect(update()).toMatchObject({ ok: false, message: expect.stringContaining('다른 창') })
  expect(tree(addon)).toEqual(before)
  expect(readFileSync(join(game, '.workbench/addon-update.lock'), 'utf8')).toBe('123\n')
})

it('refuses an update while a stopped one is not put back', () => {
  stopped()
  const game0 = tree(game)
  expect(updatePlayAddon(game, source, readPlayAddon(game, source).token)).toMatchObject({ ok: false, state: { interrupted: { restorable: true } } })
  expect(tree(game)).toEqual(game0)
})

it('counts files only the game has in what the user saw (astra review 2 P2-3)', () => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  writeFileSync(join(addon, 'extra.gd'), 'extends Node # v1\n')
  const seen = readPlayAddon(game, source)
  writeFileSync(join(addon, 'extra.gd'), 'extends Node # v2\n')
  const before = tree(addon)
  expect(updatePlayAddon(game, source, seen.token)).toMatchObject({ ok: false })
  expect(tree(addon)).toEqual(before)
})

it('checks every add-on file before the room is put in again after an update (astra review 2, item 8)', () => {
  expect(addonProblem(game, source)).toBeUndefined()
  rmSync(join(addon, 'room_preview.gd'))
  expect(addonProblem(game, source)).toContain('room_preview.gd')
  stopped()
  expect(addonProblem(game, source)).toContain('중간에 멈췄습니다')
})

it('updates and restores Gym independently of the existing runtime journal', () => {
  const gymSource = join(repo, 'godot/addons/gym')
  const gym = join(game, 'addons/gym')
  cpSync(gymSource, gym, { recursive: true })
  const runtime = stopped()
  const edited = join(gym, 'gym.gd')
  writeFileSync(edited, readFileSync(edited, 'utf8') + '\n# game edit\n')
  const before = tree(gym)
  const state = readPlayAddon(game, gymSource, 'gym')
  expect(state.edited).toEqual(['gym.gd'])
  const updated = updatePlayAddon(game, gymSource, state.token, 'gym')
  if (!updated.ok) throw new Error(updated.message)
  expect(updated.state).toMatchObject({ installed: true, edited: [], old: [] })
  expect(tree(join(game, updated.backup!, 'gym'))).toEqual(before)
  expect(readPlayAddon(game, source).interrupted).toEqual({ backup: runtime.backup, restorable: true })

  const staging = 'addons/.gym-update-stopped'
  cpSync(gym, join(game, staging), { recursive: true })
  rmSync(gym, { recursive: true })
  const journal = join(game, '.workbench/addon-update-gym.json')
  writeFileSync(journal, JSON.stringify({ version: 1, before, backup: updated.backup, staging }))
  expect(readPlayAddon(game, gymSource, 'gym').interrupted).toEqual({ backup: updated.backup, restorable: true })
  expect(restorePlayAddon(game, gymSource, 'gym')).toMatchObject({ ok: true })
  expect(tree(gym)).toEqual(before)
  expect(existsSync(journal)).toBe(false)
  expect(readPlayAddon(game, source).interrupted).toEqual({ backup: runtime.backup, restorable: true })
})
