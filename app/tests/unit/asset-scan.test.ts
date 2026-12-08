import { mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getCharacter, registeredAssets } from '../../src/main/assets/scan'
import { registerAssetsIpc } from '../../src/main/assets/ipc'
import { createAnimation, listAnimations } from '../../src/main/assets/animation'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'
import { readJudgments, updateJudgments, writeSettings } from '../../src/main/workbench'
import { IPC } from '../../src/shared/ipc'

const h = vi.hoisted(() => ({
  root: '',
  trash: vi.fn<(dir: string) => Promise<void>>(),
  handlers: new Map<string, (event: null, ...args: unknown[]) => unknown>()
}))
vi.mock('../../src/main/config', async (original) => ({
  ...await original<typeof import('../../src/main/config')>(),
  getGame: (id: string) => ({ id, path: h.root, name: 'Game', godotPath: null })
}))
vi.mock('electron', () => ({
  app: { getAppPath: () => '/workbench/app', getPath: () => h.root },
  BrowserWindow: {}, dialog: {}, shell: { trashItem: h.trash },
  ipcMain: { handle: (channel: string, handler: (event: null, ...args: unknown[]) => unknown) => h.handlers.set(channel, handler) }
}))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, openSync: vi.fn(fs.openSync), readSync: vi.fn(fs.readSync), readFileSync: vi.fn(fs.readFileSync) }
})

const png = PNG.sync.write(new PNG({ width: 32, height: 16 }))

function makeAsset(name: string, kind: string, bytes = png): void {
  const dir = join(h.root, 'assets', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind }))
  writeFileSync(join(dir, 'idle.png'), bytes)
}

beforeEach(() => {
  h.root = mkdtempSync(join(tmpdir(), 'wb-asset-scan-'))
  writeSettings(h.root, { characterDir: 'assets', palette: null, defaultFps: 10 })
})
afterEach(() => {
  vi.clearAllMocks()
  h.handlers.clear()
  rmSync(h.root, { recursive: true, force: true })
})

it('reads 24 bytes only for asset rows that show picture dimensions', () => {
  makeAsset('hero', 'character')
  makeAsset('torch', 'prop')
  makeAsset('broken', 'prop', png.subarray(0, 23))
  expect(registeredAssets(h.root).assets).toMatchObject([
    { name: 'broken', detail: '그림 없음' }, { name: 'hero', detail: '동작 1개' }, { name: 'torch', detail: '32×16' }
  ])
  expect(vi.mocked(readFileSync).mock.calls.filter(([file]) => String(file).endsWith('.png'))).toHaveLength(0)
  expect(vi.mocked(openSync).mock.calls.filter(([file]) => String(file).endsWith('.png')).map(([file]) => file))
    .toEqual([join(h.root, 'assets/broken/idle.png'), join(h.root, 'assets/torch/idle.png')])
  expect(vi.mocked(readSync).mock.calls.map(([, , opts]) => opts?.length)).toEqual([24, 24])
})

it('reads a weapon part from a registered rig slot', () => {
  makeAsset('hero', 'character')
  const dir = join(h.root, 'assets/hero/06-parts')
  expect(getCharacter(h.root, 'hero')).toMatchObject({ body: null, weaponPart: false, hasPartRig: false })
  mkdirSync(dir)
  const rig = join(dir, 'rig.json')
  writeFileSync(rig, JSON.stringify({ body: 'biped', slots: [
    { name: 'sword-flash', part: 'flash', fx: true }, { name: 'shield', part: null }, { name: 'hand', part: 'glove' }
  ] }))
  expect(getCharacter(h.root, 'hero')).toMatchObject({ body: 'biped', weaponPart: false, hasPartRig: true })
  writeFileSync(rig, JSON.stringify({ slots: [{ name: 'right-hand', part: 'long-sword' }] }))
  expect(getCharacter(h.root, 'hero')).toMatchObject({ body: null, weaponPart: true, hasPartRig: true })
})

it('preserves an alternative draft saved while another request is being trashed', async () => {
  const art = new PNG({ width: 32, height: 16 })
  art.data.set([48, 64, 80, 255])
  makeAsset('hero', 'character', PNG.sync.write(art))
  writeFileSync(join(h.root, 'assets/hero/asset.json'), JSON.stringify({
    version: 1, kind: 'character', motions: { idle: { frameWidth: 32, frameHeight: 16, frameCount: 1 } }
  }))
  const requests = Array.from({ length: 3 }, () => createAnimation(h.root, 'hero', {
    motion: 'attack', sourceMotion: 'idle', sourceFrame: 0, frameCount: 2, durationMs: 100,
    route: 'sheet', loop: false, direction: '기준 방향', brief: '회수 동작'
  }))
  for (const result of requests) if (!result.ok) throw new Error(result.message)
  const [job, first, second] = listAnimations(h.root, 'hero', '/workbench')
    .sort((a, b) => a.spec.id.localeCompare(b.spec.id))
  const dir = join(h.root, job.dir)
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const sheet = new PNG({ width: job.spec.frameWidth * 2, height: job.spec.frameHeight })
  sheet.data.set([48, 64, 80, 255])
  sheet.data.set([48, 64, 80, 255], (job.spec.frameWidth + 1) * 4)
  const sheetBytes = PNG.sync.write(sheet)
  const draft = Buffer.from('reviewed editor file')
  writeFileSync(join(dir, 'sheet.png'), sheetBytes)
  writeFileSync(join(dir, 'draft.aseprite'), draft)
  writeFileSync(join(dir, 'result.json'), JSON.stringify({
    version: 1, requestSha256: sha(readFileSync(join(dir, 'request.json'))), pngSha256: sha(sheetBytes),
    asepriteSha256: sha(draft), durations: [100, 100], review: '회수 동작을 확인했습니다.'
  }))
  writeFileSync(join(dir, 'status.json'), '{"version":1,"state":"review"}')
  const secondDraft = join(h.root, second.dir, 'draft.aseprite')
  writeFileSync(secondDraft, 'earlier draft')
  let moving!: () => void
  const moved = new Promise<void>(resolve => { moving = resolve })
  let release!: () => void
  const released = new Promise<void>(resolve => { release = resolve })
  h.trash.mockImplementation(async folder => {
    moving()
    await released
    rmSync(folder, { recursive: true })
  })
  registerAssetsIpc({ runOf: () => null, waiting: () => null } as unknown as AgentOrchestrator)
  const invoke = h.handlers.get(IPC.animationPublish)!
  const result = Promise.resolve(invoke(null, 'game', 'hero', job.spec.id))
  await Promise.race([moved, result])
  writeFileSync(secondDraft, 'saved by the user')
  release()
  const published = await result
  if (published && typeof published === 'object' && 'ok' in published && !published.ok && 'message' in published) throw new Error(String(published.message))
  expect(published).toMatchObject({ ok: true, trashed: 1 })
  expect(h.trash.mock.calls).toEqual([[join(h.root, first.dir)]])
  expect(readFileSync(secondDraft, 'utf8')).toBe('saved by the user')
})

it('accepts only integer FPS from 1 through 60 through the main IPC handler', () => {
  registerAssetsIpc({} as AgentOrchestrator)
  const invoke = h.handlers.get(IPC.setFps)!
  for (const fps of [1, 60]) {
    invoke(null, 'game', 'hero', 'idle', fps)
    expect(readJudgments(h.root).fps['hero/idle']).toBe(fps)
  }
  for (const fps of [0, 61, 10.5, '20', null]) {
    expect(() => invoke(null, 'game', 'hero', 'idle', fps)).toThrow(/1.*60/)
    expect(readJudgments(h.root).fps['hero/idle']).toBe(60)
  }
})

it('uses the default speed only for motions with invalid stored FPS', () => {
  makeAsset('hero', 'character')
  writeFileSync(join(h.root, 'assets/hero/walk.png'), png)
  updateJudgments(h.root, (value) => { value.fps = { 'hero/idle': 0, 'hero/walk': 50 } })
  expect(getCharacter(h.root, 'hero')?.motions.map(({ name, fps }) => [name, fps]))
    .toEqual([['idle', 12], ['walk', 50]])
})

it('keeps direction references and variants in the character view and counts only motions', () => {
  makeAsset('hero', 'character')
  const dir = join(h.root, 'assets/hero')
  const directions = { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } }
  const frame = { frameWidth: 32, frameHeight: 16, frameCount: 1 }
  const clip = { ...frame, frameWidth: 16, frameCount: 2 }
  const manifest = { version: 1, directions, motions: {
    idle: clip, 'idle-s': { ...clip, of: 'idle', dir: 's' }, '기준그림-s': { ...frame, of: '기준그림', dir: 's' }
  } }
  for (const name of Object.keys(manifest.motions)) writeFileSync(join(dir, `${name}.png`), png)
  const file = join(dir, 'asset.json')
  writeFileSync(file, JSON.stringify(manifest))
  expect(getCharacter(h.root, 'hero')).toMatchObject({ directions, motions: expect.arrayContaining([
    expect.objectContaining({ name: 'idle-s', of: 'idle', dir: 's' }),
    expect.objectContaining({ name: '기준그림-s', of: '기준그림', dir: 's' })
  ]) })
  expect(getCharacter(h.root, 'hero')?.summary).toContain('동작 2개 · 방향 그림 1개')
  expect(registeredAssets(h.root).assets).toMatchObject([{ name: 'hero', detail: '동작 2개 · 방향 그림 1개' }])

  writeFileSync(file, JSON.stringify({ ...manifest, directions: { ...directions, flip: { w: 'ne' } } }))
  expect(getCharacter(h.root, 'hero')).not.toHaveProperty('directions')
  expect(getCharacter(h.root, 'hero')?.motions).toHaveLength(3)
})

it('opens a character from the default registration directory when characterDir is unset', () => {
  writeSettings(h.root, { characterDir: null, palette: null, defaultFps: 10 })
  makeAsset('characters/hero', 'character')
  expect(getCharacter(h.root, 'hero')?.motions.map((motion) => motion.name)).toEqual(['idle'])
})
