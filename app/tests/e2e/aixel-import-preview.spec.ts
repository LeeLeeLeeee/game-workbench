// M53 가져오기 화면 미리 보기: a character bundle's motions play before install without moving the screen, and value
// effects and 스킬 그림 묶음 get a list thumbnail. Looking installs nothing.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const SHOTS = process.env.AIXEL_SHOTS ?? join(APP_DIR, 'test-results', 'aixel-import-shots')
const LIBRARY_ID = 'library-preview'
const CHARACTER = '6a1f0c2e-3b7d-4e55-9a10-6c2b8d4e7f01'
const VALUE = '7b2e1d3f-4c8e-4f66-8b21-7d3c9e5f8a12'
const SET = '8c3f2e4a-5d9f-4a77-9c32-8e4dae6a9b23'
const INNER = '9d4a3f5b-6eaa-4b88-8d43-9f5ebf7bac34'

test.describe.configure({ mode: 'serial' })
test.skip(!existsSync(SOURCE), `needs ${SOURCE}`)

let root = ''
let game = ''
let library = ''
let app: ElectronApplication
let page: Page

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }
const data = (value: unknown): Buffer => Buffer.from(JSON.stringify(value))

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

const valueEffect = (id: string, name: string) => ({ version: 2, id, name, description: '', seed: 5,
  layers: [{ ...newEffectLayer('body', TEMPLATES.orb), follow: 'anchor' }] })

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-preview-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="sprite-lab"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '미리 보기 작업실', createdAt: new Date().toISOString() }))
  mkdirSync(join(library, 'profiles'))
  writeFileSync(join(library, 'profiles', 'sprite-lab.json'), JSON.stringify({ gameId: 'sprite-lab', referenceHeight: 57 }))

  const layout = JSON.parse(readFileSync(join(SOURCE, 'asset.json'), 'utf8')) as { motions: Record<string, unknown> }
  const motions = ['기준그림', 'idle', 'walk']
  const asset = data({ version: 1, kind: 'character', motions: Object.fromEntries(motions.map((name) => [name, layout.motions[name]])) })
  publish(join(library, 'exports', CHARACTER), {
    version: 1, assetId: CHARACTER, kind: 'character', name: '용암 주술사',
    profile: { gameId: 'sprite-lab', version: 1 },
    motions: Object.fromEntries(motions.map((name, i) => [name, { motionId: `0000000${i}-1111-4111-8111-111111111111` }]))
  }, { 'asset.json': asset, ...Object.fromEntries(motions.map((name) => [`${name}.png`, readFileSync(join(SOURCE, `${name}.png`))])) })

  publish(join(library, 'exports', VALUE), { assetId: VALUE, kind: 'effect', name: '푸른 구슬' },
    { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data(valueEffect('orb', '푸른 구슬')) })

  const inner = { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data(valueEffect('hit', '맞는 빛')) }
  const innerFiles = Object.fromEntries(Object.entries(inner).map(([path, bytes]) => [`effects/${INNER}/${path}`, bytes]))
  innerFiles[`effects/${INNER}/export.json`] = data({ version: 2, libraryId: LIBRARY_ID, assetId: INNER, exportVersion: 1, kind: 'effect', name: '맞는 빛',
    profile: null, motions: {}, rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(inner).map(([path, bytes]) => [path, sha(bytes)])) })
  publish(join(library, 'exports', SET), { assetId: SET, kind: 'effect-set', name: '빛 내려찍기' }, {
    'asset.json': data({ version: 1, kind: 'effect-set' }),
    'set.json': data({ version: 1, phases: { cast: null, travel: null, hit: INNER, end: null } }), ...innerFiles
  })

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'sprite-lab', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  mkdirSync(SHOTS, { recursive: true })
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  if (app) await app.close()
  if (root && !process.env.AIXEL_KEEP) rmSync(root, { recursive: true, force: true })
})

/** Opaque pixels drawn on the row's effect canvas. */
const painted = (row: Locator): Promise<number> => row.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  let count = 0
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) count++
  return count
})

test('M53 plays a character bundle\'s motions before install, without moving the screen or installing', async () => {
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await page.getByRole('button', { name: /용암 주술사/ }).click()
  await expect(page.locator('.ai-scale')).toContainText('1.19배')
  await expect(page.getByText(/용암 주술사 · 게임 배율 1\.19배/)).toBeVisible()
  const player = page.getByRole('region', { name: '동작 재생' })
  await expect(player.getByRole('button', { name: 'idle 8컷' })).toHaveAttribute('aria-pressed', 'true')
  await expect(player.getByRole('button', { name: 'walk 8컷' })).toBeVisible()
  const at = player.locator('.ai-play-at')
  await expect(at).toContainText('재생 중')
  const stage = player.locator('.ai-frame')
  const name = page.getByRole('textbox')
  const before = { player: await player.boundingBox(), stage: await stage.boundingBox(), name: await name.boundingBox() }
  const first = await at.textContent()
  await expect(at).not.toHaveText(first ?? '')
  await player.getByRole('button', { name: 'walk 8컷' }).click()
  await expect(player.getByRole('button', { name: 'walk 8컷' })).toHaveAttribute('aria-pressed', 'true')
  await expect(at).toContainText('/ 8컷')
  expect({ player: await player.boundingBox(), stage: await stage.boundingBox(), name: await name.boundingBox() }).toEqual(before)
  await shot('m53-motion-play')

  await player.getByRole('button', { name: '멈춤' }).click()
  await expect(at).toContainText('· 멈춤')
  const held = await at.textContent()
  await page.waitForTimeout(400)
  await expect(at).toHaveText(held ?? '')
  await expect(player.getByRole('button', { name: '재생' })).toBeVisible()

  expect(existsSync(join(game, 'assets/characters'))).toBe(false)
  expect(existsSync(join(game, '.workbench/aixel-imports'))).toBe(false)
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
})

test('M53 shows list thumbnails for a value effect and a 스킬 그림 묶음', async () => {
  for (const name of [/푸른 구슬/, /빛 내려찍기/]) {
    const row = page.getByRole('button', { name })
    await expect(row.locator('canvas')).toHaveCount(1)
    await expect.poll(() => painted(row)).toBeGreaterThan(0)
  }
  await shot('m53-effect-thumbs')
})

