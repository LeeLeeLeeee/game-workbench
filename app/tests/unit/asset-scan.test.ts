import { mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkedAsset } from '../../src/shared/gameCheck'
import { getCharacter, listCharacters, offGamePaletteAssets, registeredAssets, registeredThumb, standingAssets } from '../../src/main/assets/scan'
import { registerAssetsIpc } from '../../src/main/assets/ipc'
import type { AgentOrchestrator } from '../../src/main/agents/orchestrator'
import { readJudgments, updateJudgments, writeSettings } from '../../src/main/workbench'
import { IPC } from '../../src/shared/ipc'
import { BOX_WALL_SET, boxWallSetFiles } from '../fixtures/box-wall'
import { quarterBoxWallFiles } from '../fixtures/quarter-box-wall'

const h = vi.hoisted(() => ({
  root: '',
  trash: vi.fn<(dir: string) => Promise<void>>(),
  handlers: new Map<string, (event: null, ...args: unknown[]) => unknown>()
}))
vi.mock('../../src/shared/motionNames.json?asset', () => ({
  default: fileURLToPath(new URL('../../src/shared/motionNames.json', import.meta.url))
}))
vi.mock('../../src/main/config', async (original) => ({
  ...await original<typeof import('../../src/main/config')>(),
  getGame: (id: string) => ({ id, path: h.root, name: 'Game', godotPath: null })
}))
vi.mock('electron', () => ({
  app: { getAppPath: () => '/workbench/app', getPath: () => h.root },
  BrowserWindow: {}, dialog: {}, shell: { trashItem: h.trash },
  ipcMain: { on: vi.fn(), handle: (channel: string, handler: (event: null, ...args: unknown[]) => unknown) => h.handlers.set(channel, handler) }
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

it('keeps off-palette counts and frames but defers coordinates for room images', () => {
  writeFileSync(join(h.root, 'game.gpl'), 'GIMP Palette\n0 0 0\n')
  writeSettings(h.root, { characterDir: 'assets', palette: 'game.gpl', defaultFps: 10 })
  const image = new PNG({ width: 32, height: 16 })
  image.data.fill(255)
  for (const kind of ['character', 'prop', 'map']) {
    makeAsset(kind, kind, PNG.sync.write(image))
    const motion = getCharacter(h.root, kind)!.motions[0]
    expect(motion.offSummary).toBe('팔레트 밖 1색 · 512픽셀')
    expect(motion.offPalette).toMatchObject([{ hex: '#ffffff', pixels: 512, frames: [1] }])
    expect(motion.checks.find(c => c.id === 'palette')?.status).toBe('fail')
    const count = kind === 'map' ? 0 : 512
    expect(motion.offPixels).toHaveLength(count)
    expect(motion.offPalette[0].positions).toHaveLength(count)
  }
})

it('bounds room swatches without changing game inspection, including a colour past the last button', () => {
  writeFileSync(join(h.root, 'game.gpl'), 'GIMP Palette\n0 0 0\n')
  writeSettings(h.root, { characterDir: 'assets', palette: 'game.gpl', defaultFps: 10 })
  const image = new PNG({ width: 2048, height: 1 })
  for (let i = 0; i < image.width; i++) image.data.writeUInt32BE(i * 256 + 255, i * 4)
  for (const kind of ['map', 'prop']) makeAsset(kind, kind, PNG.sync.write(image))
  const motion = getCharacter(h.root, 'map')!.motions[0]
  expect(motion.colors).toHaveLength(1000)
  expect(motion.offPalette).toHaveLength(1000)
  expect(motion.colorStats).toEqual({ colors: 2048, pixels: 2048, offColors: 2047, offPixels: 2047, offFrames: [1] })
  expect(motion.checkColors).toBeUndefined()
  expect(motion.offSummary).toBe('팔레트 밖 2047색 · 2047픽셀')
  const inspect = (kind: string) => checkedAsset(getCharacter(h.root, kind, true)!).motions
  expect(inspect('map')).toEqual(inspect('prop'))
  expect(inspect('map')[0].off.at(-1)).toBe('#0007ff')
  for (const kind of ['map', 'prop']) {
    writeFileSync(join(h.root, 'assets', kind, 'asset.json'), JSON.stringify({ version: 1, kind, palette: { file: null, colors: ['#000001', '#000002'] } }))
  }
  expect(inspect('map')).toEqual(inspect('prop'))
  expect(getCharacter(h.root, 'map')!.motions[0].gamePaletteDifference).toEqual({ colors: 2047, pixels: 2047 })
})

it('shrinks a smooth thumbnail from the first cut only and keeps the nearest pixel for dots', () => {
  const image = new PNG({ width: 256, height: 2 })
  for (let i = 0; i < image.width * image.height; i++) {
    const x = i % image.width
    image.data.set([x < 128 ? (x % 2) * 240 : 0, x < 128 ? 0 : 255, 0, 255], i * 4)
  }
  for (const name of ['smooth', 'dot']) {
    makeAsset(name, 'prop', PNG.sync.write(image))
    writeFileSync(join(h.root, 'assets', name, 'asset.json'), JSON.stringify({
      version: 1, kind: 'prop', motions: { idle: { frameWidth: 128, frameHeight: 2, frameCount: 2 } }
    }))
  }
  writeFileSync(join(h.root, 'assets/smooth/prop.json'), JSON.stringify({ display: 'smooth' }))
  const last = (name: string) => {
    const thumb = registeredThumb(h.root, name)!
    const pixels = PNG.sync.read(Buffer.from(thumb.image.split(',')[1], 'base64'))
    expect(pixels.width).toBe(64)
    return [...pixels.data.subarray(-4)]
  }
  expect(last('dot')).toEqual([0, 0, 0, 255])
  expect(last('smooth')).toEqual([120, 0, 0, 255])
})

it('skips game palette and transparency on smooth props in the list, detail and game checks without awarding a pass', () => {
  writeFileSync(join(h.root, 'game.gpl'), 'GIMP Palette\n0 0 0\n')
  writeSettings(h.root, { characterDir: 'assets', palette: 'game.gpl', defaultFps: 10 })
  const image = new PNG({ width: 32, height: 16 })
  image.data.fill(255)
  image.data[3] = 128
  const manifest = { version: 1, kind: 'prop', motions: { idle: { frameWidth: 32, frameHeight: 16, frameCount: 1 } } }
  for (const name of ['smooth', 'dot']) {
    makeAsset(name, 'prop', PNG.sync.write(image))
    writeFileSync(join(h.root, 'assets', name, 'asset.json'), JSON.stringify(manifest))
  }
  writeFileSync(join(h.root, 'assets/smooth/prop.json'), JSON.stringify({ display: 'smooth' }))
  const view = getCharacter(h.root, 'smooth')!
  expect(view.motions[0].sheet.display).toBe('smooth')
  expect(registeredThumb(h.root, 'smooth')?.display).toBe('smooth')
  expect(registeredThumb(h.root, 'dot')).not.toHaveProperty('display')
  makeAsset('floor', 'tileset', PNG.sync.write(new PNG({ width: 16, height: 16 })))
  writeFileSync(join(h.root, 'assets/floor/tileset.json'), JSON.stringify({ display: 'smooth' }))
  expect(registeredThumb(h.root, 'floor')?.display).toBe('smooth')
  const sizes = standingAssets(h.root, ['prop'])
  expect(sizes.find(s => s.name === 'smooth')?.display).toBe('smooth')
  expect(sizes.find(s => s.name === 'dot')).not.toHaveProperty('display')
  expect(view.motions[0].checks.map(c => c.id)).toEqual(['size', 'frameCount'])
  expect(checkedAsset(view).motions[0]).toMatchObject({ bad: [], off: [] })
  expect(listCharacters(h.root).characters.find(c => c.name === 'smooth')?.badge.text).not.toBe('통과')
  expect(getCharacter(h.root, 'dot')!.motions[0].autoBadge.text).toBe('실패 2')
  expect(offGamePaletteAssets(h.root)).toEqual(['dot'])
  writeFileSync(join(h.root, 'assets/smooth/asset.json'), JSON.stringify({ ...manifest, palette: { file: null, colors: ['#000000', '#000001'] } }))
  expect(checkedAsset(getCharacter(h.root, 'smooth')!).motions[0]).toMatchObject({ off: [], productionOff: ['#ffffff'] })
  expect(offGamePaletteAssets(h.root)).toEqual(['dot'])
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

it('W56c: gives the character view its game scale so previews draw it the size the game does', () => {
  makeAsset('rat', 'character')
  writeFileSync(join(h.root, 'assets/rat/asset.json'), JSON.stringify({ version: 1, kind: 'character', gameScale: 4 / 9 }))
  makeAsset('hero', 'character')
  expect(getCharacter(h.root, 'rat')?.gameScale).toBe(4 / 9)
  expect(getCharacter(h.root, 'hero')?.gameScale).toBeUndefined()
})

// W99 g3 s2-F11: wall.json declares shade.png a semi-transparent shade (export-bundle-spec 그늘 shade), checked by its own size.
it('W99 g3: a box wall set checks its shade.png as a shade: half-transparent pixels pass, the size comes from wall.json', () => {
  for (const [path, bytes] of Object.entries(boxWallSetFiles())) {
    mkdirSync(join(h.root, path, '..'), { recursive: true })
    writeFileSync(join(h.root, path), bytes)
  }
  const shade = () => getCharacter(h.root, BOX_WALL_SET)?.motions.find(({ name }) => name === 'shade')
  expect(shade()?.autoBadge).not.toBe('fail')
  expect(shade()?.checks.find(({ id }) => id === 'transparency')).toMatchObject({ status: 'pass' })
  expect(shade()?.checks.find(({ id }) => id === 'transparency')?.detail).toContain('그늘 · 반투명 허용')
  expect(shade()?.checks.some(({ id }) => id === 'palette')).toBe(false)
  // walls.png keeps the ordinary checks.
  expect(getCharacter(h.root, BOX_WALL_SET)?.motions.find(({ name }) => name === 'walls')?.checks.some(({ id }) => id === 'palette')).toBe(true)

  writeFileSync(join(h.root, 'assets', BOX_WALL_SET, 'shade.png'), PNG.sync.write(new PNG({ width: 8, height: 8 })))
  expect(shade()?.checks.find(({ id }) => id === 'size')).toMatchObject({ status: 'fail' })
  expect(shade()?.checks.find(({ id }) => id === 'size')?.detail).toContain('그늘 규격')
})

// W99 g3 review 4: only a wall.json the box reader accepts makes shade.png a shade; a broken one names no shade at all.
it('W99 g3 review: a broken wall.json naming walls.png as its shade leaves walls.png and shade.png their ordinary checks', () => {
  for (const [path, bytes] of Object.entries(boxWallSetFiles())) {
    mkdirSync(join(h.root, path, '..'), { recursive: true })
    writeFileSync(join(h.root, path), bytes)
  }
  const wallJson = join(h.root, 'assets', BOX_WALL_SET, 'wall.json')
  const broken = { ...JSON.parse(readFileSync(wallJson, 'utf8')) as object, shade: { file: 'walls.png' }, columns: -1 }
  writeFileSync(wallJson, JSON.stringify(broken))
  const motion = (name: string) => getCharacter(h.root, BOX_WALL_SET)?.motions.find((entry) => entry.name === name)
  for (const name of ['walls', 'shade']) {
    expect(motion(name)?.checks.some(({ id }) => id === 'palette')).toBe(true)
    expect(motion(name)?.checks.find(({ id }) => id === 'transparency')?.detail ?? '').not.toContain('그늘')
  }
})

it('W99 g3: a quarter box wall set checks its shade.png as a shade of 4 cells × the tile height', () => {
  const dir = join(h.root, 'assets', 'quarter_stone')
  mkdirSync(dir, { recursive: true })
  for (const [file, bytes] of quarterBoxWallFiles()) writeFileSync(join(dir, file), bytes)
  const shade = getCharacter(h.root, 'quarter_stone')?.motions.find(({ name }) => name === 'shade')
  expect(shade?.checks.find(({ id }) => id === 'size')).toMatchObject({ status: 'pass' })
  expect(shade?.checks.find(({ id }) => id === 'transparency')).toMatchObject({ status: 'pass' })
})
