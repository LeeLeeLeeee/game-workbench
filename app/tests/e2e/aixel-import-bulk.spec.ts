// M53 review: many big 스킬 그림 묶음 must not hold back the import list or another bundle's import plan. Effect row
// thumbnails read their sheets only once the row is in view, one row at a time.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import { newEffectLayer } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const LIBRARY_ID = 'library-bulk'
const CHARACTER = '6a1f0c2e-3b7d-4e55-9a10-6c2b8d4e7f01'
const BUNDLES = 24

test.skip(!existsSync(SOURCE), `needs ${SOURCE}`)

let root = ''
let app: ElectronApplication
let page: Page

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const data = (value: unknown): Buffer => Buffer.from(JSON.stringify(value))
const setId = (n: number): string => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')

/** Writes `files` under `folder` and its export.json listing them. */
function publish(folder: string, manifest: Record<string, unknown>, files: Record<string, Buffer>): void {
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(join(folder, path, '..'), { recursive: true })
    writeFileSync(join(folder, path), bytes)
  }
  writeFileSync(join(folder, 'export.json'), JSON.stringify({ version: 2, libraryId: LIBRARY_ID, exportVersion: 1, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false }, ...manifest,
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])) }))
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-bulk-'))
  const game = join(root, 'game')
  const library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="sprite-lab"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '큰 묶음 작업실', createdAt: new Date().toISOString() }))

  const layout = JSON.parse(readFileSync(join(SOURCE, 'asset.json'), 'utf8')) as { motions: Record<string, unknown> }
  const motions = ['기준그림', 'idle', 'walk']
  publish(join(library, 'exports', CHARACTER), {
    version: 1, assetId: CHARACTER, kind: 'character', name: '용암 주술사',
    motions: Object.fromEntries(motions.map((name, i) => [name, { motionId: `0000000${i}-1111-4111-8111-111111111111` }]))
  }, {
    'asset.json': data({ version: 1, kind: 'character', motions: Object.fromEntries(motions.map((name) => [name, layout.motions[name]])) }),
    ...Object.fromEntries(motions.map((name) => [`${name}.png`, readFileSync(join(SOURCE, `${name}.png`))]))
  })

  // Big layer sheets that compress badly: 1024×1024 each, three per effect.
  const png = new PNG({ width: 1024, height: 1024 })
  for (let i = 0; i < png.data.length; i += 4) {
    const x = (i / 4) % 1024
    const y = Math.floor(i / 4096)
    png.data[i] = (x * 23 + y * 17) % 256
    png.data[i + 1] = (x * 41 + y * 13) % 256
    png.data[i + 2] = (x * 11 + y * 29) % 256
    png.data[i + 3] = 255
  }
  const sheetPng = PNG.sync.write(png)
  const layers = ['body', 'glow', 'sparks'].map((id) => newEffectLayer(id, { style: 'sheet', sheet: {
    file: `layers/${id}.png`, frameWidth: 128, frameHeight: 1024, frameCount: 8,
    durations: Array(8).fill(100), loop: true, anchor: { x: 64, y: 512 }
  } }))
  for (let n = 0; n < BUNDLES; n++) {
    const child = '20000000-0000-4000-8000-' + String(n).padStart(12, '0')
    const childFiles = { 'asset.json': data({ version: 1, kind: 'effect' }),
      'effect.json': data({ version: 2, id: 'bulk', name: '대형 그림', description: '', seed: 5, layers }),
      ...Object.fromEntries(layers.map((layer) => [`layers/${layer.id}.png`, sheetPng])) }
    const folder = join(library, 'exports', setId(n))
    const subpath = `effects/${child}`
    publish(join(folder, subpath), { assetId: child, kind: 'effect', name: '대형 그림' }, childFiles)
    publish(folder, { assetId: setId(n), kind: 'effect-set', name: `대형 스킬 그림 ${n}` }, {
      'asset.json': data({ version: 1, kind: 'effect-set' }),
      'set.json': data({ version: 1, phases: { hit: child, cast: null, travel: null, end: null } }),
      [`${subpath}/export.json`]: readFileSync(join(folder, subpath, 'export.json')),
      ...Object.fromEntries(Object.entries(childFiles).map(([path, bytes]) => [`${subpath}/${path}`, bytes]))
    })
  }

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'sprite-lab', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  if (app) await app.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('24 big 스킬 그림 묶음 do not hold back another bundle\'s import plan; off-screen rows read nothing', async () => {
  // Note every picture the import list asks the main process for.
  await app.evaluate(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const read = handlers.get(channel)!
    const asked: string[] = []
    ;(globalThis as typeof globalThis & { askedImages?: string[] }).askedImages = asked
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, ...args) => { asked.push((args[1] as { path: string }).path); return read(event, ...args) })
  }, IPC.aixelImage)
  const asked = () => app.evaluate(() => (globalThis as typeof globalThis & { askedImages?: string[] }).askedImages ?? [])

  const start = Date.now()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  const character = page.getByRole('button', { name: /용암 주술사/ })
  await character.waitFor()
  const listed = Date.now()
  await character.click()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  const planned = Date.now()
  console.log(JSON.stringify({ listedMs: listed - start, planMs: planned - listed }))
  // Before the fix every row read its three 1024px sheets at once: about 4.3 s to list and 4.6 s to plan.
  expect(listed - start).toBeLessThan(2000)
  expect(planned - listed).toBeLessThan(2000)

  // The list shows the newest bundles first and the character last; a row in the middle was never in view.
  const middle = setId(BUNDLES / 2)
  const hidden = page.getByRole('button', { name: new RegExp(`대형 스킬 그림 ${BUNDLES / 2}`) })
  await expect(hidden).not.toBeInViewport()
  expect((await asked()).filter((path) => path.includes(middle))).toEqual([])

  // Scrolled into view, its thumbnail reads its sheets and draws.
  await hidden.scrollIntoViewIfNeeded()
  await expect.poll(async () => (await asked()).filter((path) => path.includes(middle)).length).toBe(3)
  await expect.poll(() => hidden.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, i) => i % 4 === 3 && value > 0)
  })).toBe(true)
})
