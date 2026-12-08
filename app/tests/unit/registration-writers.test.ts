import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { saveHurtboxes } from '../../src/main/assets/hurtboxes'
import { saveRegistrationSettings, withRegistrationLock } from '../../src/main/assets/registrationTransaction'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { writeSettings } from '../../src/main/workbench'
import type { ActionResult } from '../../src/shared/types'
import { emptyAseprite } from '../fixtures/aseprite'
import { copyV1RegistrationGame, skipUnlessRegistrationGames } from '../fixtures/registration-game'

const hooks = vi.hoisted(() => ({
  read: undefined as ((file: string) => void) | undefined,
  link: undefined as ((to: string) => void) | undefined,
  rename: undefined as ((to: string) => void) | undefined
}))

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    readFileSync(...args: Parameters<typeof fs.readFileSync>) {
      const bytes = fs.readFileSync(...args)
      hooks.read?.(String(args[0]))
      return bytes
    },
    linkSync(from: string, to: string) {
      hooks.link?.(to)
      fs.linkSync(from, to)
    },
    renameSync(from: string, to: string) {
      hooks.rename?.(to)
      fs.renameSync(from, to)
    }
  }
})

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const box = { id: 'body', from: 0, to: 0, box: { x: -1, y: -1, width: 2, height: 2 } }
const motion = { frameWidth: 4, frameHeight: 4, frameCount: 1 }
const maker = 'art/make/hero'
const dest = 'assets/characters/hero'
const busy = expect.objectContaining({ ok: false, message: expect.stringMatching(/등록.*(중|기다|시도)/) })
let processDir = ''
let executable = ''
let game = ''
const file = (name: string) => join(game, dest, name)
const manifest = () => JSON.parse(readFileSync(file('asset.json'), 'utf8'))
const save = (name: string) => saveHurtboxes(game, 'hero', name, [box])

function other(action: string, arg: string, data = ''): ActionResult {
  return JSON.parse(execFileSync(process.execPath, [executable, game, action, arg, data],
    { encoding: 'utf8', timeout: 5000, env: { ...process.env, NODE_PATH: resolve('node_modules'), WB_TEST_BOXES: JSON.stringify([box]) } }))
}

function png(frameWidth: number, height: number, frames = 1, color = '#304050'): Buffer {
  const image = new PNG({ width: frameWidth * frames, height })
  const rgb = Buffer.from(color.slice(1), 'hex')
  for (let frame = 0; frame < frames; frame++) image.data.set([...rgb, 255], (frameWidth * frame + frame) * 4)
  return PNG.sync.write(image)
}

beforeAll(async () => {
  processDir = mkdtempSync(join(tmpdir(), 'wb-writers-process-'))
  executable = join(processDir, 'writer.cjs')
  const bundle = await rolldown({
    input: fileURLToPath(new URL('./fixtures/registration-writer-process.ts', import.meta.url)), platform: 'node', external: ['electron']
  })
  try { await bundle.write({ file: executable, format: 'cjs' }) } finally { await bundle.close() }
})
afterAll(() => { if (processDir) rmSync(processDir, { recursive: true, force: true }) })

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-writers-'))
  mkdirSync(file(''), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
  writeFileSync(file('base.png'), png(4, 4))
  writeFileSync(file('walk.png'), png(4, 4))
  writeFileSync(file('asset.json'), JSON.stringify({ version: 1, custom: 'preserve', motions: { base: motion, walk: motion } }))
})
afterEach(() => {
  hooks.read = hooks.link = hooks.rename = undefined
  rmSync(game, { recursive: true, force: true })
})

function crashAt(point: 'sheet' | 'manifest', id: string) {
  const child = spawnSync(process.execPath, [executable, game, `crash-after-${point}`, 'hero', id],
    { encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_PATH: resolve('node_modules') } })
  expect(child.status, child.stderr || child.stdout).toBe(77)
  expect(existsSync(file('attack.png'))).toBe(true)
}

it('keeps independent hurtbox edits on a game-only character after retry', () => {
  let competing: ActionResult | undefined
  hooks.rename = (to) => {
    if (to === file('asset.json')) competing = other('hurt', 'hero', 'walk')
  }
  expect(save('base')).toEqual({ ok: true })
  expect(competing).toEqual(busy)
  expect(manifest().motions.walk).toEqual(motion)
  expect(other('hurt', 'hero', 'walk')).toEqual({ ok: true })
  expect(manifest().motions).toEqual({ base: { ...motion, hurtboxes: [box] }, walk: { ...motion, hurtboxes: [box] } })
})

it('rejects hurtbox writes if settings change just before locking the destination', () => {
  const before = readFileSync(file('asset.json'))
  const existing = readdirSync(file(''))
  const settings = join(game, '.workbench/settings.json')
  const next = join(game, 'other/hero')
  cpSync(file(''), next, { recursive: true })
  hooks.read = (path) => {
    if (path !== settings) return
    hooks.read = undefined
    expect(other('settings', 'other')).toEqual({ ok: true })
  }
  expect(save('walk')).toMatchObject({ ok: false, message: expect.stringContaining('폴더 설정이 바뀌었습니다') })
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readFileSync(join(next, 'asset.json'))).toEqual(before)
  expect(readdirSync(file(''))).toEqual(existing)
  expect(readdirSync(next)).toEqual(existing)

  expect(save('walk')).toMatchObject({ ok: true })
  const retried = JSON.parse(readFileSync(join(next, 'asset.json'), 'utf8'))
  expect(retried.motions.walk.hurtboxes).toEqual([box])
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readdirSync(file(''))).toEqual(existing)
})
