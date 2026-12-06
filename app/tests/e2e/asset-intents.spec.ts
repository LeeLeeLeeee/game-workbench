import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { LabEntry } from '../../src/shared/lab'
import type { AppConfig, AssetManifest } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab/assets/characters/bat_cave')
const SHOTS = '/tmp/wb-registered-reference'
let root = ''
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-asset-intents-ui-'))
  const game = join(root, 'game')
  const bat = join(game, 'assets/characters/bat_cave')
  const legacy = join(game, 'assets/characters/legacy')
  mkdirSync(bat, { recursive: true })
  mkdirSync(legacy)
  const manifest = JSON.parse(readFileSync(join(SOURCE, 'asset.json'), 'utf8')) as AssetManifest
  copyFileSync(join(SOURCE, 'asset.json'), join(bat, 'asset.json'))
  for (const [name, motion] of Object.entries(manifest.motions)) {
    copyFileSync(join(SOURCE, `${name}.png`), join(bat, `${name}.png`))
    if (!motion.keyPoses) continue
    mkdirSync(join(bat, 'references'), { recursive: true })
    copyFileSync(join(SOURCE, motion.keyPoses.file), join(bat, motion.keyPoses.file))
  }
  copyFileSync(join(SOURCE, '기준그림.png'), join(legacy, 'idle.png'))
  writeFileSync(join(legacy, 'asset.json'), JSON.stringify({ version: 1, motions: { idle: manifest.motions.기준그림 } }))
  const sparse = join(game, 'assets/characters/poses_only')
  mkdirSync(join(sparse, 'references'), { recursive: true })
  copyFileSync(join(SOURCE, 'walk.png'), join(sparse, 'walk.png'))
  const colors = new PNG({ width: 8, height: 4 })
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
    const offset = (y * 8 + x) * 4
    colors.data[offset] = x < 4 ? 255 : 0
    colors.data[offset + 2] = x < 4 ? 0 : 255
    colors.data[offset + 3] = 255
  }
  writeFileSync(join(sparse, 'references/walk.png'), PNG.sync.write(colors))
  writeFileSync(join(sparse, 'asset.json'), JSON.stringify({ version: 1, motions: { walk: {
    ...manifest.motions.walk, keyPoses: { file: 'references/walk.png', columns: 2, frames: [1, 5] }
  } } }))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 12 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: 'bat_cave' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  mkdirSync(SHOTS, { recursive: true })
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('Gym keeps the selected asset, motion and impact frame, saves the game-local profile and returns to that frame', async () => {
  const asset = join(root, 'game/assets/characters/bat_cave')
  const original = readFileSync(join(asset, 'walk.png'))
  const manifest = readFileSync(join(asset, 'asset.json'))
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
  await page.getByRole('group', { name: '프레임', exact: true }).getByRole('button', { name: /^프레임 6,/ }).click()
  // 검사 장면에서 시험 moved into the asset head's 더 보기 (W40).
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '더 보기', exact: true }).first().click()
  await page.getByRole('menuitem', { name: '검사 장면에서 시험', exact: true }).click()
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  // The asset page's motion and frame become the attacker and its hit frame; another registered asset is hit.
  await expect(lab.getByLabel('공격자 에셋', { exact: true })).toHaveValue('bat_cave')
  await expect(lab.getByLabel('공격자 동작', { exact: true })).toHaveValue('walk')
  await expect(lab.getByLabel('맞는 프레임', { exact: true })).toHaveValue('5')
  await expect(lab.getByLabel('피격자 에셋', { exact: true })).toHaveValue('legacy')
  await expect(lab.getByLabel('피격자 동작', { exact: true })).toHaveValue('idle')
  await expect(lab.getByRole('img', { name: /연출 미리보기/ })).toHaveCount(1)
  await expect(lab.getByRole('group', { name: '선택한 프레임' })).toContainText('타격 정지 중 · 가장 접은 상승')
  await lab.getByRole('button', { name: '강하게', exact: true }).click()
  await expect(lab.getByRole('slider', { name: /^타격 정지/ })).toHaveValue('120')
  // 2차 V2 (FX-Lab.dc.html): the name is in the side panel's 저장 tab; 값 저장 is the 화면 머리's 주 버튼.
  const tabs = lab.getByRole('group', { name: '옆 패널 탭' })
  await tabs.getByRole('button', { name: '저장', exact: true }).click()
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('walk 6 강하게')
  await lab.getByRole('button', { name: '값 저장', exact: true }).click()
  await expect(lab.getByRole('status').filter({ hasText: '“walk 6 강하게”을 게임 폴더(gym/lab)에 저장했습니다.' })).toBeVisible()
  const labDir = join(root, 'game/gym/lab')
  const files = readdirSync(labDir).filter((file) => file.endsWith('.json'))
  expect(files).toHaveLength(1)
  expect(existsSync(join(labDir, '.gdignore'))).toBe(true)
  const stored: LabEntry = JSON.parse(readFileSync(join(labDir, files[0]), 'utf8'))
  expect(stored).toMatchObject({ name: 'walk 6 강하게', attacker: { name: 'bat_cave', motion: 'walk' }, hitFrame: 5, B: { hitstop: 120 } })
  // 2026-11-15: leaving 자유 실험 for the 스킬·이펙트 list and coming back (its button there) keeps the values.
  await lab.getByRole('button', { name: '스킬·이펙트', exact: true }).first().click()
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  await expect(lab.getByRole('slider', { name: /^타격 정지/ })).toHaveValue('120')
  await tabs.getByRole('button', { name: '저장', exact: true }).click()
  await expect(lab.getByRole('button', { name: 'walk 6 강하게 불러오기' })).toBeVisible()
  const canvas = lab.getByRole('img', { name: /연출 미리보기/ })
  await expect(canvas).toHaveAttribute('data-contact-x', /\d/)
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const pixels = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await page.waitForTimeout(120)
  expect(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(pixels)
  // 이 프레임을 에셋에서 보기 is in the 화면 머리's 더 보기.
  await lab.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '이 프레임을 에셋에서 보기', exact: true }).click()
  // 2차 V1: what the frame does is in the 읽는 줄, after the frame number.
  await expect(page.locator('.read-bar')).toContainText('6 / 8')
  await expect(page.locator('.read-bar')).toContainText('가장 접은 상승')
  await expect(page.getByRole('navigation', { name: '동작' }).locator('[aria-current=true]')).toContainText('walk')
  expect(readFileSync(join(asset, 'walk.png'))).toEqual(original)
  expect(readFileSync(join(asset, 'asset.json'))).toEqual(manifest)
})

test('reference, per-frame intent and transitions stay in sync without clipping at different window sizes', async () => {
  await expect(page.getByRole('heading', { name: '동굴 박쥐', exact: true })).toBeVisible()
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
  const player = page.getByRole('main', { name: '그림 작업 공간' })
  const intent = player.locator('.read-bar')
  const frames = player.getByRole('group', { name: '프레임', exact: true })
  await frames.getByRole('button', { name: /^프레임 6,/ }).click()
  await expect(intent).toContainText('6 / 8')
  await expect(intent).toContainText('가장 접은 상승')
  await expect(intent).toContainText('→ 날개가 다시 열리기 시작')
  await expect(frames.locator('.as-frame-intent')).toHaveCount(8)
  const reference = player.getByRole('img', { name: 'bat_cave walk 핵심 자세 6, 프레임 6 기준', exact: true })
  const current = player.getByRole('img', { name: /6번 프레임/ })
  await expect(reference).toBeVisible()

  for (const [width, scalesAtWidth] of [[1440, [1, 2, 3]], [1100, [1, 2]], [1920, [2, 3, 4]]] as const) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size, 960), width)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
    const scales = player.getByRole('group', { name: '배율' })
    // The stage's ResizeObserver updates the scale buttons after innerWidth changes.
    await expect(scales.getByRole('button')).toHaveText(scalesAtWidth.map((scale) => `${scale}배`))
    for (const scale of scalesAtWidth) {
      const button = scales.getByRole('button', { name: `${scale}배`, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      const stage = await player.locator('.as-stage').boundingBox()
      const a = await current.boundingBox()
      const b = await reference.boundingBox()
      if (!a || !b || !stage) throw new Error('Missing comparison canvas')
      expect(a.width).toBe(94 * scale)
      expect(a.height).toBe(74 * scale)
      expect(b.width).toBe(a.width)
      expect(b.height).toBe(a.height)
      expect(a.x + a.width).toBeLessThanOrEqual(b.x)
      for (const image of [a, b]) {
        expect(image.x).toBeGreaterThanOrEqual(stage.x)
        expect(image.x + image.width).toBeLessThanOrEqual(stage.x + stage.width)
        expect(image.y).toBeGreaterThanOrEqual(stage.y)
        expect(image.y + image.height).toBeLessThanOrEqual(stage.y + stage.height)
      }
    }
    await expect.poll(() => player.locator('.as-frames').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: join(SHOTS, `${width}.png`) })
  }

  await player.getByRole('button', { name: '기준 그림', exact: true }).click()
  await expect(player.getByRole('img', { name: 'bat_cave 기준 그림', exact: true })).toBeVisible()
  await expect(reference).toHaveCount(0)
  await player.getByRole('button', { name: '핵심 자세', exact: true }).click()
  await expect(reference).toBeVisible()
  const sourceFrame6 = await reference.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await player.getByRole('button', { name: '다음 프레임', exact: true }).click()
  await expect(intent).toContainText('7 / 8')
  await expect(intent).toContainText('다시 펼침')
  const sourceFrame7 = player.getByRole('img', { name: 'bat_cave walk 핵심 자세 7, 프레임 7 기준', exact: true })
  await expect(sourceFrame7).toBeVisible()
  await expect.poll(() => sourceFrame7.evaluate((el: HTMLCanvasElement) => el.toDataURL())).not.toBe(sourceFrame6)
  await player.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(() => intent.textContent()).not.toContain('7 / 8')
  await player.getByRole('button', { name: '재생', exact: true }).click()
  const label = await player.locator('.as-sprite canvas').getAttribute('aria-label')
  const shown = label?.match(/(\d+)번 프레임/)?.[1]
  await expect(player.locator('.as-reference canvas')).toHaveAttribute('aria-label', `bat_cave walk 핵심 자세 ${shown}, 프레임 ${shown} 기준`)
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack/ }).click()
  await frames.getByRole('button', { name: /^프레임 8,/ }).click()
  await expect(intent).toContainText('준비 유지')
  await expect(intent).toContainText('→ 마지막 자세 유지')
  await expect(player.getByRole('img', { name: 'bat_cave attack 핵심 자세 8, 프레임 8 기준', exact: true })).toBeVisible()

  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^기준 그림/ }).click()
  await expect(reference).toHaveCount(0)
  await expect(intent).not.toContainText('→')
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:legacy"]').click()
  await expect(page.getByRole('heading', { name: 'legacy', exact: true })).toBeVisible()
  await expect(player.locator('.as-reference')).toHaveCount(0)
  await expect(intent).not.toContainText('→')
})

test('sparse key poses show the correct source cell and distinguish intermediate frames without a Base image', async () => {
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:poses_only"]').click()
  await expect(page.getByRole('heading', { name: 'poses_only', exact: true })).toBeVisible()
  const player = page.getByRole('main', { name: '그림 작업 공간' })
  const frames = player.getByRole('group', { name: '프레임', exact: true })
  const reference = player.locator('.as-reference canvas')
  for (const [frame, pose, at, color] of [[1, 1, 1, [255, 0, 0, 255]], [4, 1, 1, [255, 0, 0, 255]],
    [5, 2, 5, [0, 0, 255, 255]], [8, 2, 5, [0, 0, 255, 255]]] as const) {
    await frames.getByRole('button', { name: new RegExp(`^프레임 ${frame},`) }).click()
    await expect(reference).toHaveAttribute('aria-label', `poses_only walk 핵심 자세 ${pose}, 프레임 ${at} 기준`)
    await expect.poll(() => reference.evaluate((el: HTMLCanvasElement) => {
      const pixel = el.getContext('2d')!.getImageData(Math.floor(el.width / 2), Math.floor(el.height / 2), 1, 1).data
      return [...pixel]
    })).toEqual(color)
    if (frame !== at) await expect(player.locator('.as-reference figcaption')).toContainText('지금 프레임은 그 사이')
  }
  await expect(player.getByRole('group', { name: '비교', exact: true })).toHaveCount(0)
})
