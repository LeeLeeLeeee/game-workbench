import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createAnimation, listAnimations, publishAnimation } from '../../src/main/assets/animation'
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

function reviewed(name = 'attack', asset = 'hero', sourceMotion = 'base') {
  const made = createAnimation(game, asset, { motion: name, sourceMotion, sourceFrame: 0, frameCount: 2,
    durationMs: 100, loop: false, route: 'sheet', direction: '기준 방향', brief: '예비와 회수' })
  if (!made.ok) throw new Error(made.message)
  const job = listAnimations(game, asset, '/repo').find((entry) => entry.spec.id === made.id)!
  const dir = join(game, job.dir)
  const sheet = png(job.spec.frameWidth, job.spec.frameHeight, 2, job.spec.source.palette[0])
  const draft = Buffer.from('reviewed editor file')
  writeFileSync(join(dir, 'sheet.png'), sheet)
  writeFileSync(join(dir, 'draft.aseprite'), draft)
  writeFileSync(join(dir, 'result.json'), JSON.stringify({
    version: 1, requestSha256: sha(readFileSync(join(dir, 'request.json'))), pngSha256: sha(sheet), asepriteSha256: sha(draft),
    durations: [100, 100], review: '두 프레임의 접지와 회수 동작을 확인했습니다.'
  }))
  writeFileSync(join(dir, 'status.json'), '{"version":1,"state":"review"}')
  expect(listAnimations(game, asset, '/repo').find((entry) => entry.spec.id === made.id)?.canPublish).toBe(true)
  return { id: made.id, receipt: join(dir, 'published.json'), publish: () => publishAnimation(game, asset, made.id, '/repo') }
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

it('rejects publish and hurtbox writes in another process while the registration paths are locked, then retries', () => {
  const job = reviewed()
  const before = readFileSync(file('asset.json'))
  const existing = readdirSync(file(''))
  withRegistrationLock(game, maker, dest, () => {
    expect(other('publish', 'hero', job.id)).toEqual(busy)
    expect(other('hurt', 'hero', 'walk')).toEqual(busy)
    expect(readFileSync(file('asset.json'))).toEqual(before)
    expect(readdirSync(file(''))).toEqual(existing)
    expect(existsSync(job.receipt)).toBe(false)
  })
  expect(other('hurt', 'hero', 'walk')).toEqual({ ok: true })
  expect(other('publish', 'hero', job.id)).toMatchObject({ ok: true })
  expect(manifest()).toMatchObject({ custom: 'preserve', motions: { walk: { ...motion, hurtboxes: [box] }, attack: { frameCount: 2 } } })
  expect(existsSync(job.receipt)).toBe(true)
})

function crashAt(point: 'sheet' | 'manifest', id: string) {
  const child = spawnSync(process.execPath, [executable, game, `crash-after-${point}`, 'hero', id],
    { encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_PATH: resolve('node_modules') } })
  expect(child.status, child.stderr || child.stdout).toBe(77)
  expect(existsSync(file('attack.png'))).toBe(true)
}

it('retries an animation after an interrupted sheet publication', () => {
  const job = reviewed()
  const before = readFileSync(file('asset.json'))
  crashAt('sheet', job.id)
  expect(existsSync(job.receipt)).toBe(false)
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(other('publish', 'hero', job.id)).toEqual({ ok: true, id: job.id })
  expect(manifest().motions.attack.frameCount).toBe(2)
  expect(JSON.parse(readFileSync(job.receipt, 'utf8'))).toMatchObject({ version: 1, motion: 'attack' })
})

it('restores the receipt after an interrupted manifest publication without rewriting the motion', () => {
  const job = reviewed()
  crashAt('manifest', job.id)
  expect(manifest().motions.attack.frameCount).toBe(2)
  expect(existsSync(job.receipt)).toBe(false)
  const before = readFileSync(file('asset.json'))
  const edited = Buffer.from('player edited the Aseprite copy after publication')
  writeFileSync(file('attack.aseprite'), edited)
  expect(listAnimations(game, 'hero', '/repo').find(({ spec }) => spec.id === job.id)).toMatchObject({ state: 'published' })
  expect(JSON.parse(readFileSync(job.receipt, 'utf8'))).toEqual({ version: 1, motion: 'attack', at: expect.any(String) })
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readFileSync(file('attack.aseprite'))).toEqual(edited)
})

it('keeps settings and hurtbox writes out until the publish receipt commits, then retries', () => {
  const job = reviewed()
  const before = readFileSync(file('asset.json'))
  const existing = readdirSync(file(''))
  const settings = join(game, '.workbench/settings.json')
  const settingsBefore = readFileSync(settings)
  let beforeLink: ActionResult[] = []
  let beforeReceipt: ActionResult | undefined
  hooks.link = (to) => {
    if (to !== file('attack.png')) return
    beforeLink = [other('settings', 'other'), other('hurt', 'hero', 'walk')]
    expect(readdirSync(file('')).filter(name => name !== '.workbench-animation-publish')).toEqual(existing)
    expect(readFileSync(file('asset.json'))).toEqual(before)
  }
  hooks.rename = (to) => {
    if (to === job.receipt) beforeReceipt = other('settings', 'other')
  }
  expect(job.publish()).toMatchObject({ ok: true })
  expect(beforeLink).toEqual([busy, busy])
  expect(beforeReceipt).toEqual(busy)
  expect(readFileSync(settings)).toEqual(settingsBefore)
  expect(other('hurt', 'hero', 'walk')).toEqual({ ok: true })
  expect(manifest().motions).toMatchObject({ walk: { ...motion, hurtboxes: [box] }, attack: { frameCount: 2 } })
  expect(other('settings', 'other')).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(settings, 'utf8')).characterDir).toBe('other')
})

it.skipIf(skipUnlessRegistrationGames('ink-archive'))('serializes real re-registration and publication in both orders across processes', () => {
  const asset = 'archive_hero'
  const maker = 'art/make/' + asset
  const destination = 'assets/characters/' + asset
  copyV1RegistrationGame('ink-archive', game, asset, [maker, destination, 'palettes', '.workbench/settings.json'])
  expect(registerMake(game, asset, { approval: registrationPreview(game, asset)?.approval })).toEqual({ ok: true })
  const job = reviewed('dodge', asset, 'idle')
  const installed = (name: string) => join(game, destination, name)
  const manifest = () => JSON.parse(readFileSync(installed('asset.json'), 'utf8'))
  const editor = '04-touch/base.aseprite'
  const source = join(game, maker, editor)
  const basis = installed('기준그림.png')
  const basisBytes = readFileSync(basis)
  const before = manifest()
  writeFileSync(installed('asset.json'), JSON.stringify({ ...before, custom: 'hand edit' }))
  const frames = ['idle.png', 'attack.png', 'walk.png'].map((name) => readFileSync(installed(name)))
  const revised = emptyAseprite()
  writeFileSync(source, revised)
  const snapshot = () => Object.fromEntries(readdirSync(join(game, destination), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [path, readFileSync(path)]
    }))
  let publishDuringRegister: ActionResult | undefined
  expect(registerMake(game, asset, { beforeWrite: () => {
    const before = snapshot()
    publishDuringRegister = other('publish', asset, job.id)
    expect(snapshot()).toEqual(before)
    expect(existsSync(job.receipt)).toBe(false)
  } })).toEqual({ ok: true })
  expect(publishDuringRegister).toEqual(busy)
  expect(readFileSync(installed(editor))).toEqual(revised)

  const revisedAgain = emptyAseprite()
  revisedAgain.writeUInt16LE(2, 8)
  writeFileSync(source, revisedAgain)
  rmSync(basis)
  const repair = registrationPreview(game, asset)
  expect(repair).toMatchObject({ state: 'repair', approval: expect.any(String) })
  let registerDuringPublish: ActionResult | undefined
  hooks.link = (to) => {
    if (to !== installed('dodge.png')) return
    const before = snapshot()
    registerDuringPublish = other('register', asset, repair?.approval)
    expect(snapshot()).toEqual(before)
  }
  expect(job.publish()).toMatchObject({ ok: true })
  expect(registerDuringPublish).toEqual(busy)
  expect(readFileSync(installed(editor))).toEqual(revised)
  expect(existsSync(basis)).toBe(false)
  const dodge = readFileSync(installed('dodge.png'))
  expect(other('register', asset, registrationPreview(game, asset)?.approval)).toEqual({ ok: true })
  expect(readFileSync(basis)).toEqual(basisBytes)
  expect(other('register', asset)).toEqual({ ok: true })
  expect(readFileSync(installed(editor))).toEqual(revisedAgain)
  expect(readFileSync(installed('dodge.png'))).toEqual(dodge)
  expect(['idle.png', 'attack.png', 'walk.png'].map((name) => readFileSync(installed(name)))).toEqual(frames)
  expect(manifest()).toMatchObject({ custom: 'hand edit', motions: { ...before.motions, dodge: { frameCount: 2 } } })
  expect(existsSync(job.receipt)).toBe(true)
}, 15_000)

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

it('rejects both writers while another process saves the registration folder', () => {
  const job = reviewed()
  const before = readFileSync(file('asset.json'))
  const existing = readdirSync(file(''))
  const settings = join(game, '.workbench/settings.json')
  const next = join(game, 'other/hero')
  cpSync(file(''), next, { recursive: true })
  let competing: ActionResult[] = []
  hooks.rename = (to) => {
    if (to === settings) competing = [other('publish', 'hero', job.id), other('hurt', 'hero', 'walk')]
  }
  saveRegistrationSettings(game, { characterDir: 'other' })
  expect(competing).toEqual([busy, busy])
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readdirSync(file(''))).toEqual(existing)
  expect(existsSync(job.receipt)).toBe(false)
  expect(other('publish', 'hero', job.id)).toMatchObject({ ok: true })
  expect(existsSync(join(next, 'attack.png'))).toBe(true)
  expect(readdirSync(file(''))).toEqual(existing)
})

it.each(['publish', 'hurt'])('rejects %s if settings change just before locking the destination', (action) => {
  const job = reviewed()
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
  expect(action === 'publish' ? job.publish() : save('walk')).toMatchObject({ ok: false, message: expect.stringContaining('폴더 설정이 바뀌었습니다') })
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readFileSync(join(next, 'asset.json'))).toEqual(before)
  expect(readdirSync(file(''))).toEqual(existing)
  expect(readdirSync(next)).toEqual(existing)
  expect(existsSync(job.receipt)).toBe(false)

  expect(action === 'publish' ? job.publish() : save('walk')).toMatchObject({ ok: true })
  const retried = JSON.parse(readFileSync(join(next, 'asset.json'), 'utf8'))
  if (action === 'publish') {
    expect(retried.motions.attack).toMatchObject({ frameCount: 2 })
    expect(existsSync(join(next, 'attack.png'))).toBe(true)
    expect(existsSync(job.receipt)).toBe(true)
  } else {
    expect(retried.motions.walk.hurtboxes).toEqual([box])
  }
  expect(readFileSync(file('asset.json'))).toEqual(before)
  expect(readdirSync(file(''))).toEqual(existing)
})
