import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readPlayAddon, restorePlayAddon, updatePlayAddon } from '../../src/main/gym/playAddon'

// The add-on update's file calls, so a test can make one of them fail like a full disk or a flaky drive would.
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return { ...real, copyFileSync: vi.fn(real.copyFileSync), renameSync: vi.fn(real.renameSync), lstatSync: vi.fn(real.lstatSync) }
})
const real = await vi.importActual<typeof import('node:fs')>('node:fs')

const source = join(resolve(__dirname, '../../..'), 'godot/addons/workbench_play')
let dir = ''
let game = ''
let addon = ''

function tree(folder: string, prefix = ''): Record<string, string> {
  if (!real.existsSync(folder)) return {}
  return Object.assign({}, ...real.readdirSync(folder, { withFileTypes: true }).map((entry) => entry.isDirectory()
    ? tree(join(folder, entry.name), `${prefix}${entry.name}/`)
    : { [prefix + entry.name]: createHash('sha256').update(real.readFileSync(join(folder, entry.name))).digest('hex') }))
}
const nothingLeft = () => {
  expect(real.readdirSync(join(game, 'addons'))).toEqual(['workbench_play'])
  expect(real.existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
  expect(real.existsSync(join(game, '.workbench/addon-update.lock'))).toBe(false)
}

beforeEach(() => {
  dir = real.mkdtempSync(join(tmpdir(), 'wb-play-addon-fail-'))
  game = join(dir, 'game')
  addon = join(game, 'addons/workbench_play')
  real.mkdirSync(game)
  real.writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Copy"\n')
  real.cpSync(source, addon, { recursive: true })
  real.writeFileSync(join(addon, 'map.gd'), 'extends Node2D # old\n')
  real.writeFileSync(join(addon, 'room_preview.gd'), 'extends Node2D # old preview\n')
  real.writeFileSync(join(addon, 'map.gd.uid'), 'uid://keep\n')
})

afterEach(() => {
  vi.mocked(fs.copyFileSync).mockImplementation(real.copyFileSync)
  vi.mocked(fs.renameSync).mockImplementation(real.renameSync)
  vi.mocked(fs.lstatSync).mockImplementation(real.lstatSync)
  real.rmSync(dir, { recursive: true, force: true })
})

it('leaves the old add-on whole when a copy fails halfway (astra P1-2)', () => {
  const before = tree(addon)
  vi.mocked(fs.copyFileSync).mockImplementation((from, to, mode) => {
    if (String(to).endsWith(`${sep}room_preview.gd`)) throw Object.assign(new Error('no space left'), { code: 'ENOSPC' })
    real.copyFileSync(from, to, mode)
  })
  expect(updatePlayAddon(game, source, readPlayAddon(game, source).token)).toMatchObject({ ok: false })
  expect(tree(addon)).toEqual(before)
  nothingLeft()
})

it('leaves a failed move for the user to put back, and puts it back when asked (astra P1-2, lead design 1)', () => {
  const before = tree(addon)
  // The old folder moves out into its backup, then moving the new one in fails.
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    if (String(to) === addon && String(from).includes('.workbench_play-update-')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    real.renameSync(from, to)
  })
  const result = updatePlayAddon(game, source, readPlayAddon(game, source).token)
  expect(result).toMatchObject({ ok: false, state: { interrupted: { restorable: true } } })
  vi.mocked(fs.renameSync).mockImplementation(real.renameSync)
  expect(restorePlayAddon(game, source)).toMatchObject({ ok: true })
  expect(tree(addon)).toEqual(before)
  nothingLeft()
})

it('puts a file only the game has, saved just before the old folder moved, into the new add-on (lead design 5)', () => {
  const extra = join(addon, 'extra.gd')
  real.writeFileSync(extra, 'extends Node # v1\n')
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    if (String(from) === addon) real.writeFileSync(extra, 'extends Node # v2\n')
    real.renameSync(from, to)
  })
  const result = updatePlayAddon(game, source, readPlayAddon(game, source).token)
  expect(result).toMatchObject({ ok: true })
  expect(real.readFileSync(extra, 'utf8')).toBe('extends Node # v2\n')
  nothingLeft()
})

it('stops before writing when a file cannot be read, other than missing (astra P2-7)', () => {
  const before = tree(addon)
  const token = readPlayAddon(game, source).token
  let failed = false
  vi.mocked(fs.lstatSync).mockImplementation(((path: fs.PathLike, options?: fs.StatSyncOptions) => {
    if (!failed && String(path).endsWith(`${sep}combat.gd`)) {
      failed = true
      throw Object.assign(new Error('i/o error'), { code: 'EIO' })
    }
    return real.lstatSync(path, options)
  }) as typeof fs.lstatSync)
  expect(updatePlayAddon(game, source, token)).toMatchObject({ ok: false })
  expect(tree(addon)).toEqual(before)
  nothingLeft()
})

it('does not replace a file the game saved while the new add-on was being prepared (astra P1-3)', () => {
  const token = readPlayAddon(game, source).token
  let saved = false
  vi.mocked(fs.copyFileSync).mockImplementation((from, to, mode) => {
    real.copyFileSync(from, to, mode)
    if (saved) return
    saved = true
    real.writeFileSync(join(addon, 'combat.gd'), 'extends Node # saved meanwhile\n')
  })
  const before = () => tree(addon)
  const result = updatePlayAddon(game, source, token)
  expect(result).toMatchObject({ ok: false, state: { edited: expect.arrayContaining(['combat.gd']) } })
  expect(real.readFileSync(join(addon, 'combat.gd'), 'utf8')).toBe('extends Node # saved meanwhile\n')
  expect(real.readFileSync(join(addon, 'map.gd'), 'utf8')).toBe('extends Node2D # old\n')
  expect(before()).toEqual(tree(addon))
  nothingLeft()
})
