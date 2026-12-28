// M53 가져오기 화면 미리 보기: a character bundle's motions play before install without moving the screen, and value
// effects and 스킬 그림 묶음 get a list thumbnail. Looking installs nothing.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { publishIdleCharacter } from '../fixtures/aixel-idle'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { materialFiles, publishTileBundle, TILE_ASSETS, tileImage, tilesetFiles } from '../fixtures/aixel-tiles'
import { captureDir } from '../fixtures/test-run'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const SHOTS = captureDir('AIXEL_SHOTS', 'aixel-import-shots', APP_DIR)
const LIBRARY_ID = 'library-preview'
const CHARACTER = '6a1f0c2e-3b7d-4e55-9a10-6c2b8d4e7f01'
const VALUE = '7b2e1d3f-4c8e-4f66-8b21-7d3c9e5f8a12'
const SET = '8c3f2e4a-5d9f-4a77-9c32-8e4dae6a9b23'
const INNER = '9d4a3f5b-6eaa-4b88-8d43-9f5ebf7bac34'
const PROP = 'af6a1e11-a431-4123-814d-fa99c86bd442'

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let library = ''
let app: ElectronApplication
let page: Page

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }
const data = (value: unknown): Buffer => Buffer.from(JSON.stringify(value))

function publishCharacter(exportVersion: number): void {
  const layout = JSON.parse(readFileSync(join(SOURCE, 'asset.json'), 'utf8')) as { motions: Record<string, unknown> }
  const motions = exportVersion === 1 ? ['기준그림', 'idle', 'walk'] : ['기준그림', 'idle', 'walk', 'attack']
  const asset = data({ version: 1, kind: 'character', motions: Object.fromEntries(motions.map((name) => [name, layout.motions[name]])) })
  const sheets = Object.fromEntries<Buffer>(motions.map((name) => [`${name}.png`, readFileSync(join(SOURCE, `${name}.png`))]))
  if (exportVersion > 1) {
    const idle = PNG.sync.read(sheets['idle.png'])
    const firstOpaque = idle.data.findIndex((alpha, i) => i % 4 === 3 && alpha > 0)
    idle.data[firstOpaque - 3] ^= 255
    sheets['idle.png'] = PNG.sync.write(idle)
  }
  publishAixelBundle(join(library, 'exports', CHARACTER), LIBRARY_ID, {
    version: 1, exportVersion, assetId: CHARACTER, kind: 'character', name: '용암 주술사',
    profile: { gameId: 'sprite-lab', version: 1 },
    motions: Object.fromEntries(motions.map((name, i) => [name, { motionId: `0000000${i}-1111-4111-8111-111111111111` }]))
  }, { 'asset.json': asset, ...sheets })
}

function publishScenery(exportVersion: number): void {
  const hue = (exportVersion - 1) * 50
  publishAixelBundle(join(library, 'exports', PROP), LIBRARY_ID, { assetId: PROP, exportVersion, kind: 'prop', name: '작은 팻말' }, {
    'asset.json': data({ version: 1, kind: 'prop' }),
    'prop.json': data({ footprint: [2, 1], tileSize: 16, anchor: [16, 16],
      collision: { x: 0, y: 8, width: 32, height: 8 }, light: { color: '#ffcc88', radius: 12, at: [16, 4] } }),
    'prop.png': tileImage(32, 16, hue)
  })
  publishTileBundle(library, 'material', exportVersion, { ...materialFiles(), 'tiles.png': tileImage(48, 16, hue) }, { libraryId: LIBRARY_ID })
  publishTileBundle(library, 'tileset', exportVersion, { ...tilesetFiles(), 'tiles.png': tileImage(128, 96, hue) }, { libraryId: LIBRARY_ID })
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

  publishCharacter(1)
  publishIdleCharacter(library, LIBRARY_ID, true)
  publishIdleCharacter(library, LIBRARY_ID, false)

  publishAixelBundle(join(library, 'exports', VALUE), LIBRARY_ID, { assetId: VALUE, kind: 'effect', name: '푸른 구슬' },
    { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data(valueEffect('orb', '푸른 구슬')) })

  const inner = { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data(valueEffect('hit', '맞는 빛')) }
  const innerFiles = Object.fromEntries(Object.entries(inner).map(([path, bytes]) => [`effects/${INNER}/${path}`, bytes]))
  innerFiles[`effects/${INNER}/export.json`] = data({ version: 2, libraryId: LIBRARY_ID, assetId: INNER, exportVersion: 1, kind: 'effect', name: '맞는 빛',
    profile: null, motions: {}, rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(inner).map(([path, bytes]) => [path, sha(bytes)])) })
  publishAixelBundle(join(library, 'exports', SET), LIBRARY_ID, { assetId: SET, kind: 'effect-set', name: '빛 내려찍기' }, {
    'asset.json': data({ version: 1, kind: 'effect-set' }),
    'set.json': data({ version: 1, phases: { cast: null, travel: null, hit: INNER, end: null } }), ...innerFiles
  })

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    // The app writes the game's own 기준 키 over this profile 2 s after the game opens, and the 57px one it is sized by here would be gone.
    games: [{ id: 'sprite-lab', path: game, name: 'sprite-lab', godotPath: null, aixelLibrary: library, aixelProfileAuto: false }],
    godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  mkdirSync(SHOTS, { recursive: true })
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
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

test('previews one standing frame before installation and keeps a base-only bundle still', async () => {
  await page.getByRole('button', { name: /서 있는 기사/ }).click()
  const player = page.getByRole('region', { name: '동작 재생' })
  await expect(player.getByRole('button', { name: '대기 1컷' })).toHaveAttribute('aria-pressed', 'true')
  await expect(player.locator('.ai-frame > span')).toBeVisible()
  const standing = await player.locator('.ai-frame > span').evaluate(el => getComputedStyle(el).backgroundImage)
  await expect(page.locator('.ai-stage-actor').last().locator('> span:not(.ai-stage-tag)')).toHaveCSS('background-image', standing)
  await expect(player.getByRole('button', { name: '재생', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: /기준만 있는 기사/ }).click()
  await expect(page.locator('.ai-stage-tag').filter({ hasText: '기준만 있는 기사' })).toBeVisible()
  await expect(player).toHaveCount(0)
})

test('M53 plays a character bundle\'s motions before install, without moving the screen or installing', async () => {
  await page.getByRole('button', { name: /용암 주술사/ }).click()
  await expect(page.locator('.ai-import-role')).toHaveText('용암 주술사 · 주인공')
  await expect(page.locator('.ai-scale')).toContainText('1배 · 키 48px')
  await expect(page.getByText(/용암 주술사 · 게임 배율 1배/)).toBeVisible()
  const player = page.getByRole('region', { name: '동작 재생' })
  await expect(player.getByRole('group', { name: '게임 쪽과 aixel 묶음 비교' })).toHaveCount(0)
  await expect(player.getByRole('button', { name: '대기 8컷' })).toHaveAttribute('aria-pressed', 'true')
  await expect(player.getByRole('button', { name: '걷기 8컷' })).toBeVisible()
  const at = player.locator('.ai-play-at')
  await expect(at).toContainText('재생 중')
  const stage = player.locator('.ai-frame')
  const name = page.getByRole('textbox')
  const before = { player: await player.boundingBox(), stage: await stage.boundingBox(), name: await name.boundingBox() }
  const first = await at.textContent()
  await expect(at).not.toHaveText(first ?? '')
  const walk = player.getByRole('button', { name: '걷기 8컷' })
  const walkBox = await walk.boundingBox()
  expect(walkBox!.height).toBeGreaterThanOrEqual(36)
  await expect(walk.getByText('· 고름')).toBeHidden()
  await walk.click()
  await expect(walk).toHaveAttribute('aria-pressed', 'true')
  await expect(walk.getByText('· 고름')).toBeVisible()
  expect(await walk.boundingBox()).toEqual(walkBox)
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

test('plays an item\'s cuts before install and stops on the last one when they do not repeat', async () => {
  const id = 'b07b2f22-b542-4234-925e-0bbad97ce553'
  publishAixelBundle(join(library, 'exports', id), LIBRARY_ID, { assetId: id, kind: 'item', name: '흔들리는 등불' }, {
    'asset.json': data({ version: 1, kind: 'item' }), 'item.png': tileImage(16, 16, 0), 'item.animation.png': tileImage(48, 16, 40),
    'item.json': data({ size: 16, grip: null, animation: { sheet: 'item.animation.png', frameCount: 3, durations: [100, 150, 100], loop: false } })
  })
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: /흔들리는 등불/ }).click()
  await expect(page.getByRole('region', { name: '그림 미리 보기' })).toContainText('움직임 3컷 · 한 번 재생')
  const player = page.getByRole('region', { name: '동작 재생' })
  const at = player.locator('.ai-play-at')
  await expect(at).toHaveText('3 / 3컷 · 100ms · 멈춤')
  await shot('item-animation')
  await player.getByRole('button', { name: '재생', exact: true }).click()
  await expect(at).toContainText('재생 중')
  await expect(at).toHaveText('3 / 3컷 · 100ms · 멈춤')
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect.poll(() => existsSync(join(game, 'assets/characters')) && readdirSync(join(game, 'assets/characters')).length).toBe(1)
  const [name] = readdirSync(join(game, 'assets/characters'))
  expect(existsSync(join(game, 'assets/characters', name, name + '.animation.png'))).toBe(true)
  rmSync(join(library, 'exports', id), { recursive: true })
  rmSync(join(game, 'assets'), { recursive: true })
  rmSync(join(game, '.workbench/aixel-imports'), { recursive: true })
  await page.getByRole('button', { name: '다시 읽기' }).click()
})

test('asks before a new icon replaces one edited in the game, after an update that only brought cuts', async () => {
  const id = 'c18c3a33-c653-4345-836f-1ccbe08df664'
  const publishItem = (exportVersion: number, durations: number[], iconHue: number) =>
    publishAixelBundle(join(library, 'exports', id), LIBRARY_ID, { assetId: id, exportVersion, kind: 'item', name: '고친 등불' }, {
      'asset.json': data({ version: 1, kind: 'item' }), 'item.png': tileImage(16, 16, iconHue), 'item.animation.png': tileImage(48, 16, 40),
      'item.json': data({ size: 16, grip: null, animation: { sheet: 'item.animation.png', frameCount: 3, durations, loop: true } })
    })
  const open = async () => {
    await page.getByRole('button', { name: '다시 읽기' }).click()
    await page.getByRole('button', { name: /고친 등불/ }).click()
  }
  const apply = page.getByRole('button', { name: '가져오기', exact: true })
  const folder = join(game, 'assets/characters')
  publishItem(1, [100, 150, 100], 0)
  await open()
  await apply.click()
  await expect.poll(() => existsSync(folder) && readdirSync(folder).length).toBe(1)
  const [name] = readdirSync(folder)
  const icon = join(folder, name, name + '.png')
  const times = () => (JSON.parse(readFileSync(join(folder, name, 'item.json'), 'utf8')) as { animation: { durations: number[] } }).animation.durations
  const edited = tileImage(16, 16, 200)
  writeFileSync(icon, edited)

  const card = page.getByRole('region', { name: '기준 그림' })
  publishItem(2, [80, 80, 80], 0)
  await open()
  await expect(apply).toBeEnabled()
  await expect(card).toHaveCount(0)
  await apply.click()
  await expect.poll(times).toEqual([80, 80, 80])
  expect(readFileSync(icon)).toEqual(edited)

  publishItem(3, [80, 80, 80], 90)
  await open()
  await expect(card).toContainText('묶음 선택 필요')
  await expect(apply).toBeDisabled()
  await shot('item-icon-conflict')
  await card.getByRole('button', { name: /게임 쪽 선택/ }).click()
  await expect(card).toContainText('게임 쪽 선택됨')
  await apply.click()
  const record = join(game, '.workbench/aixel-imports', id, 'registered-v2.json')
  await expect.poll(() => (JSON.parse(readFileSync(record, 'utf8')) as { source: { exportVersion: number } }).source.exportVersion).toBe(3)
  expect(readFileSync(icon)).toEqual(edited)
  rmSync(join(library, 'exports', id), { recursive: true })
  rmSync(join(game, 'assets'), { recursive: true })
  rmSync(join(game, '.workbench/aixel-imports'), { recursive: true })
  await page.getByRole('button', { name: '다시 읽기' }).click()
})

test('plays a prop\'s 성공 연출 before install, and asks when both sides changed it', async () => {
  const id = 'd29d4b44-d764-4456-947a-20ddcf19e775'
  const publishClock = (exportVersion: number, durations: number[] | null) => {
    rmSync(join(library, 'exports', id), { recursive: true, force: true })
    publishAixelBundle(join(library, 'exports', id), LIBRARY_ID, { assetId: id, exportVersion, kind: 'prop', name: '흔들리는 괘종시계' }, {
      'asset.json': data({ version: 1, kind: 'prop' }), 'prop.png': tileImage(16, 48, 0),
      ...(durations && { 'prop.animation.png': tileImage(16 * durations.length, 48, 40) }),
      'prop.json': data({ footprint: [1, 1], tileSize: 16, anchor: [8, 48], collision: { x: 0, y: 32, width: 16, height: 16 },
        ...(durations && { animation: { sheet: 'prop.animation.png', frameCount: durations.length, durations, loop: false } }) })
    })
  }
  const open = async () => {
    await page.getByRole('button', { name: '다시 읽기' }).click()
    await page.getByRole('button', { name: /흔들리는 괘종시계/ }).click()
  }
  const apply = page.getByRole('button', { name: '가져오기', exact: true })
  publishClock(1, [100, 150, 100])
  await open()
  await expect(page.getByRole('region', { name: '그림 미리 보기' })).toContainText('성공 연출 3컷')
  const player = page.getByRole('region', { name: '동작 재생' })
  await expect(player.getByRole('button', { name: '성공 연출 3컷' })).toBeVisible()
  const at = player.locator('.ai-play-at')
  await expect(at).toHaveText('3 / 3컷 · 100ms · 멈춤')
  await player.getByRole('button', { name: '재생', exact: true }).click()
  await expect(at).toContainText('재생 중')
  await expect(at).toHaveText('3 / 3컷 · 100ms · 멈춤')
  await shot('prop-animation')
  await apply.click()
  const folder = join(game, 'assets/characters')
  await expect.poll(() => existsSync(folder) && readdirSync(folder).length).toBe(1)
  const [name] = readdirSync(folder)
  const sheet = join(folder, name, name + '.animation.png'), edited = tileImage(48, 48, 200)
  await expect.poll(() => existsSync(sheet)).toBe(true)
  writeFileSync(sheet, edited)

  const card = page.getByRole('region', { name: '소품의 성공 연출' })
  const record = () => (JSON.parse(readFileSync(join(game, '.workbench/aixel-imports', id, 'registered-v2.json'), 'utf8')) as { source: { exportVersion: number } }).source.exportVersion
  publishClock(2, [80, 80, 80])
  await open()
  await expect(card).toContainText('묶음 선택 필요')
  await expect(apply).toBeDisabled()
  await shot('prop-animation-conflict')
  await card.getByRole('button', { name: /게임 쪽 선택/ }).click()
  await apply.click()
  await expect.poll(record).toBe(2)
  expect(readFileSync(sheet)).toEqual(edited)

  publishClock(3, null)
  await open()
  await expect(card).toContainText('aixel 묶음에 성공 연출 없음')
  await card.getByRole('button', { name: /성공 연출 지우기/ }).click()
  await shot('prop-animation-removed')
  await apply.click()
  await expect.poll(record).toBe(3)
  expect(existsSync(sheet)).toBe(false)
  rmSync(join(library, 'exports', id), { recursive: true })
  rmSync(join(game, 'assets'), { recursive: true })
  rmSync(join(game, '.workbench/aixel-imports'), { recursive: true })
  await page.getByRole('button', { name: '다시 읽기' }).click()
})

test('asks before a still prop\'s new picture and values replace ones edited in the game, after an update that kept them', async () => {
  const id = 'e7b0c5d2-64f1-4b0e-9a55-0c3d1f7a2b68'
  const publishStool = (exportVersion: number, hue: number, anchor: number, light: boolean) =>
    publishAixelBundle(join(library, 'exports', id), LIBRARY_ID, { assetId: id, exportVersion, kind: 'prop', name: '고친 걸상' }, {
      'asset.json': data({ version: 1, kind: 'prop' }), 'prop.png': tileImage(16, 16, hue),
      'prop.json': data({ footprint: [1, 1], tileSize: 16, anchor: [anchor, 16], collision: { x: 0, y: 8, width: 16, height: 8 },
        ...(light && { light: { color: '#ffcc88', radius: 12, at: [8, 4] } }) })
    })
  const open = async () => {
    await page.getByRole('button', { name: '다시 읽기' }).click()
    await page.getByRole('button', { name: /고친 걸상/ }).click()
  }
  const apply = page.getByRole('button', { name: '가져오기', exact: true })
  const recordPath = join(game, '.workbench/aixel-imports', id, 'registered-v2.json')
  const installed = () => existsSync(recordPath) ? (JSON.parse(readFileSync(recordPath, 'utf8')) as { source: { exportVersion: number } }).source.exportVersion : 0
  publishStool(1, 0, 8, false)
  await open()
  await apply.click()
  await expect.poll(installed).toBe(1)
  const folder = join(game, 'assets/characters')
  const [name] = readdirSync(folder)
  const picture = join(folder, name, name + '.png'), json = join(folder, name, 'prop.json')
  const edited = tileImage(16, 16, 200)
  writeFileSync(picture, edited)

  const pictureCard = page.getByRole('region', { name: '기준 그림' }), valueCard = page.getByRole('region', { name: '에셋 정보' })
  publishStool(2, 0, 7, false)
  await open()
  await expect(apply).toBeEnabled()
  await expect(pictureCard).toHaveCount(0)
  await apply.click()
  await expect.poll(installed).toBe(2)
  expect(readFileSync(picture)).toEqual(edited)
  const values = { ...JSON.parse(readFileSync(json, 'utf8')) as Record<string, unknown>, collision: { x: 4, y: 12, width: 8, height: 4 } }
  writeFileSync(json, JSON.stringify(values))

  publishStool(3, 90, 7, true)
  await open()
  await expect(pictureCard).toContainText('묶음 선택 필요')
  await expect(valueCard).toContainText('묶음 선택 필요')
  await expect(apply).toBeDisabled()
  await shot('prop-hand-edit-conflict')
  await pictureCard.getByRole('button', { name: /게임 쪽 선택/ }).click()
  await expect(apply).toBeDisabled()
  await valueCard.getByRole('button', { name: /게임 쪽 선택/ }).click()
  await apply.click()
  await expect.poll(installed).toBe(3)
  expect(readFileSync(picture)).toEqual(edited)
  expect(JSON.parse(readFileSync(json, 'utf8'))).toEqual(values)

  // Kept once, still asked: this time the bundle's picture is taken and the game's values stay.
  publishStool(4, 140, 7, true)
  await open()
  await expect(pictureCard).toContainText('묶음 선택 필요')
  await expect(valueCard).toHaveCount(0)
  await pictureCard.getByRole('button', { name: /aixel 묶음으로 바꾸기/ }).click()
  await apply.click()
  await expect.poll(installed).toBe(4)
  expect(readFileSync(picture)).toEqual(tileImage(16, 16, 140))
  expect(JSON.parse(readFileSync(json, 'utf8'))).toEqual(values)
  rmSync(join(library, 'exports', id), { recursive: true })
  rmSync(join(game, 'assets'), { recursive: true })
  rmSync(join(game, '.workbench/aixel-imports'), { recursive: true })
  await page.getByRole('button', { name: '다시 읽기' }).click()
})

test('M53 shows list thumbnails for a value effect and a 스킬 그림 묶음', async () => {
  for (const name of [/푸른 구슬/, /빛 내려찍기/]) {
    const row = page.getByRole('button', { name })
    await expect(row.locator('canvas')).toHaveCount(1)
    await expect.poll(() => painted(row)).toBeGreaterThan(0)
  }
  await shot('m53-effect-thumbs')
})

test('compares installed and incoming character motions and scenery before applying an update', async () => {
  publishScenery(1)
  const bundles = [CHARACTER, PROP, TILE_ASSETS.material.id, TILE_ASSETS.tileset.id].map(id => join(library, 'exports', id))
  const installed = await page.evaluate(async (paths) => {
    for (const bundle of paths) {
      const plan = await window.wb.aixelPlan('sprite-lab', bundle)
      const result = await window.wb.aixelApply('sprite-lab', {
        bundle, planHash: plan.planHash, answers: {}, ...(plan.suggested ? { gameValues: plan.suggested } : {})
      })
      if (result.status !== 'installed') return { bundle, plan: plan.why, result }
    }
    return 'installed'
  }, bundles)
  expect(installed).toBe('installed')
  publishCharacter(2)
  publishScenery(2)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: /용암 주술사.*aixel 2번째 묶음 · 게임 1번째 묶음/ }).click()

  const idle = await page.evaluate(async (bundle) => (await window.wb.aixelPlan('sprite-lab', bundle)).motions.find(({ bundleName }) => bundleName === 'idle'), bundles[0])
  expect(idle?.gameDurations).toEqual((JSON.parse(readFileSync(join(SOURCE, 'asset.json'), 'utf8')) as { motions: { idle: { durations: number[] } } }).motions.idle.durations)

  const player = page.getByRole('region', { name: '동작 재생' })
  await player.getByRole('button', { name: '대기 8컷' }).click()
  const play = player.getByRole('button', { name: '재생', exact: true })
  if (await play.isVisible()) await play.click()
  const compare = page.getByRole('group', { name: '게임 쪽과 aixel 묶음 비교' })
  const pictures = (group: Locator) => group.locator('.ai-compare-layer .ai-frame > span')
  const expectDifferentPictures = async (group: Locator) => {
    await expect(pictures(group)).toHaveCount(2)
    const images = await pictures(group).evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage))
    expect(images[0]).not.toBe(images[1])
  }
  await expectDifferentPictures(compare)
  await expect(compare.getByText('게임 쪽', { exact: true })).toBeVisible()
  await expect(compare.getByText('aixel 묶음', { exact: true })).toBeVisible()
  const stage = player.locator('.ai-compare-stage')
  const apply = page.getByRole('button', { name: '가져오기', exact: true })
  const bounds = async () => [await player.boundingBox(), await stage.boundingBox(), await apply.boundingBox()]
  const splitMode = compare.getByRole('button', { name: '밀어 보기' })
  const overlayMode = compare.getByRole('button', { name: '겹쳐 보기' })
  const splitStatus = splitMode.getByText('보는 중', { exact: true })
  const overlayStatus = overlayMode.getByText('보는 중', { exact: true })
  await expect(splitStatus).toBeVisible()
  await expect(overlayStatus).toBeHidden()
  const modeBounds = async () => [await splitMode.boundingBox(), await overlayMode.boundingBox()]
  const beforeModes = await modeBounds()
  const before = await bounds()
  const divider = compare.getByRole('slider', { name: '비교 분할선' })
  await expect(divider).toHaveAttribute('aria-valuetext', '게임 쪽 50%')
  await expect(divider).toHaveAttribute('aria-valuenow', '50')
  const dividerBox = (await divider.boundingBox())!
  const stageBox = (await stage.boundingBox())!
  const y = dividerBox.y + dividerBox.height / 2
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(stageBox.x + stageBox.width * 0.3, y)
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', '30')

  await overlayMode.click()
  await expect(splitStatus).toBeHidden()
  await expect(overlayStatus).toBeVisible()
  expect(await modeBounds()).toEqual(beforeModes)
  const opacity = compare.getByRole('slider', { name: 'aixel 묶음 투명도' })
  await expect(opacity).toHaveValue('50')
  await opacity.press('Home')
  await expect(compare.locator('.ai-compare-layer').last()).toHaveCSS('opacity', '1')
  await opacity.press('End')
  await expect(compare.locator('.ai-compare-layer').last()).toHaveCSS('opacity', '0')
  const at = player.locator('.ai-play-at')
  await expect(at).not.toHaveText((await at.textContent()) ?? '')
  expect(await bounds()).toEqual(before)

  await player.getByRole('button', { name: '공격 8컷' }).click()
  await expect(compare).toHaveCount(0)
  await expect(stage.locator('.ai-frame > span')).toHaveCount(1)
  expect(await bounds()).toEqual(before)
  await player.getByRole('button', { name: '걷기 8컷' }).click()
  await expect(pictures(compare)).toHaveCount(2)
  await expect(compare.getByRole('button', { name: '겹쳐 보기' })).toHaveAttribute('aria-pressed', 'true')
  expect(await bounds()).toEqual(before)

  for (const name of ['작은 팻말', TILE_ASSETS.material.name, TILE_ASSETS.tileset.name]) {
    await page.getByRole('button', { name: new RegExp(`${name}.*aixel 2번째 묶음 · 게임 1번째 묶음`) }).click()
    const preview = page.getByRole('region', { name: '그림 미리 보기' })
    const comparison = preview.getByRole('group', { name: '게임 쪽과 aixel 묶음 비교' })
    await expectDifferentPictures(comparison)
    await expect(comparison.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
    await comparison.getByRole('button', { name: '겹쳐 보기' }).click()
    await expect(comparison.getByRole('slider', { name: 'aixel 묶음 투명도' })).toHaveValue('50')
  }
})

