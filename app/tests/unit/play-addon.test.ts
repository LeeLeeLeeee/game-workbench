import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { addonApi, readPlayAddon, updatePlayAddon } from '../../src/main/gym/playAddon'

const repo = resolve(__dirname, '../../..')
const source = join(repo, 'godot/addons/workbench_play')
let dir = ''
let game = ''
let addon = ''

/** The first committed version of an add-on file: map.gd then had no LIGHT_API. */
function firstVersion(file: string): string {
  const commits = execFileSync('git', ['-C', source, 'log', '--format=%H', '--', file], { encoding: 'utf8' }).trim().split('\n')
  return execFileSync('git', ['-C', source, 'show', `${commits.at(-1)}:./${file}`], { encoding: 'utf8' })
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
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, old: [], edited: [] })
  const result = update()
  expect(result).toMatchObject({ ok: true })
  expect(result.ok && result.backup).toBeUndefined()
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
  // No staging folder or journal is left.
  expect(readdirSync(join(game, 'addons'))).toEqual(['workbench_play'])
  expect(existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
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
  const log = execFileSync('git', ['-C', source, 'log', '-m', '--format=', '--raw', '--no-abbrev', '--relative', '--', '.'], { encoding: 'utf8' })
  const blobs = [...log.matchAll(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^\t\n]+)$/gm)]
    .flatMap(([, before, after, file]) => [before, after].filter((blob) => !/^0+$/.test(blob)).map((blob) => ({ file, blob })))
  const listed: Record<string, string[]> = existsSync(versionList) ? JSON.parse(readFileSync(versionList, 'utf8')) : {}
  for (const { file, blob } of blobs) {
    const content = execFileSync('git', ['-C', source, 'cat-file', 'blob', blob])
    expect(listed[file], `${file} ${blob}: run npm run addon-versions`).toContain(createHash('sha256').update(content).digest('hex'))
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

it('puts the old add-on back when the app stopped between moving it out and moving the new one in (astra P1-2)', () => {
  writeFileSync(join(addon, 'map.gd'), firstVersion('map.gd'))
  const before = tree(addon)
  // The state an interrupted update leaves: the journal, the old folder in its backup, a finished staging folder.
  const backup = '.workbench/addon-backups/workbench_play-stopped'
  const staging = 'addons/.workbench_play-update-stopped'
  mkdirSync(join(game, backup), { recursive: true })
  cpSync(source, join(game, staging), { recursive: true })
  cpSync(addon, join(game, backup, 'workbench_play'), { recursive: true })
  rmSync(addon, { recursive: true })
  writeFileSync(join(game, '.workbench/addon-update.json'), JSON.stringify({ version: 1, staging, backup }))
  expect(readPlayAddon(game, source)).toMatchObject({ installed: true, old: ['map.gd'] })
  expect(tree(addon)).toEqual(before)
  expect(readdirSync(join(game, 'addons'))).toEqual(['workbench_play'])
  expect(existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
  expect(statSync(join(game, '.workbench/addon-backups')).isDirectory()).toBe(true)
})
