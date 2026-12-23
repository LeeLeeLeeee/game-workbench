// Electron smoke test of the plan-v1 completion criteria against the built app and real Godot:
// asset tab checks + keyboard judgment, then the gym loop (play session → save → reproduced failure → fix → R → pass)
// and a no-input item. A human cannot play in CI, so the play session is seeded on disk as the add-on writes it.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig, AssetManifest, Attempt, InputPress, Judgments, RunVerdict } from '../../src/shared/types'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { captureDir } from '../fixtures/test-run'
import { toAssetPictures } from '../fixtures/asset-pictures'

const GODOT = requirePrereqs('godot').godot ?? ''
// Playwright compiles specs to CommonJS, so __dirname (not import.meta) is available.
const APP_DIR = join(__dirname, '..', '..')
const EXAMPLE = join(APP_DIR, '..', 'examples', 'pixel-knights')
const SHOTS = captureDir('WB_SHOTS', 'shots', APP_DIR)

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

/** `yyyyMMdd-HHmmss` in local time, like the app's play session ids. */
function sessionId(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function attempt(
  session: string,
  n: number,
  frames: number,
  presses: InputPress[],
  verdict: RunVerdict,
  judge: { when: number; at: number; velocityY: number } | null
): Attempt {
  return {
    version: 1,
    item: 'coyote_time',
    fps: 60,
    seed: 1234,
    frames,
    actions: ['move_left', 'move_right', 'jump'],
    presses,
    attempt: n,
    session,
    lengthSec: Math.round((frames / 60) * 10) / 10,
    verdict,
    judgeFrame: judge?.at ?? null,
    reason: judge ? { whenFrame: judge.when, within: 3, judgeFrame: judge.at, values: { velocity_y: judge.velocityY } } : null
  }
}

/** Screenshot at the artboard's size (1440 wide, 1x) so it can be laid next to the design. */
async function shot(name: string, height: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height, deviceScaleFactor: 1, mobile: false })
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]))
    .toEqual([1440, height, 1])
  await page.screenshot({ path: join(SHOTS, name) })
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await cdp.detach()
}

function judgments(): Judgments {
  return JSON.parse(readFileSync(join(game, '.workbench', 'judgments.json'), 'utf8')) as Judgments
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-e2e-'))
  game = join(root, 'pixel-knights')
  cpSync(EXAMPLE, game, { recursive: true, filter: (src) => !src.startsWith(join(EXAMPLE, '.godot')) })
  // A fresh copy needs one import for class_name scripts and textures.
  const imported = spawnSync(GODOT, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 120_000 })
  expect(imported.status).toBe(0)

  // The example has five attack frames. Give the asset check a mismatch in its copy.
  const manifestPath = join(game, 'assets', 'characters', 'knight', 'asset.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as AssetManifest
  manifest.motions.attack.frameCount = 6
  writeFileSync(manifestPath, JSON.stringify(manifest))

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'pixel-knights', path: game, name: 'Pixel Knights', godotPath: null }],
    godotPath: GODOT,
    agents: MANUAL_AGENTS, last: { gameId: 'pixel-knights', tab: 'assets', item: 'knight' }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  mkdirSync(SHOTS, { recursive: true })

  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('asset tab: motion checks and 확인 badge', async () => {
  await expect(page.getByRole('heading', { name: 'knight' })).toBeVisible()
  await toAssetPictures(page)

  // The attack has 5 selectable frames where 6 are expected, so the frame-count check fails.
  const attackRow = page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack/ })
  await expect(attackRow).toContainText('실패 1')

  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(attackRow).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('group', { name: '컷', exact: true }).getByRole('button')).toHaveCount(5)
  await expect(page.getByRole('region', { name: '자동 검사' }).getByText('5개 · 기대 6개')).toBeVisible()
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()

  // walk: the palette check names the two off-palette colors.
  await expect(page.getByRole('region', { name: '자동 검사' }).getByText('팔레트 밖 2색 · 3픽셀 (프레임 5, 6)')).toBeVisible()
  // 2026-11-15: the game list counts what 할 일 counts (내가 확인할 것), not the motions judged on this tab; this game
  // has nothing on 할 일, so no 확인 count (it was 확인 4 from the motion judgments before).
  await expect(page.getByRole('combobox', { name: '게임', exact: true })).not.toHaveValue(/확인/)

  // Frame 5 like the Main artboard (→ steps and pauses).
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(page.locator('.read-bar').getByText('5 / 8', { exact: true })).toBeVisible()
  await shot('asset.png', 1080)
})

test('gym: play session → save → reproduced failure → fix → R → 통과', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
  // 2차 V4 (Logic-Scene.dc.html): the 상태 줄 says the next step, the 주 버튼 is it; 입력 and 결과 are the stage's tabs.
  const item = page.getByRole('region', { name: 'coyote_time 검사 장면' })
  const status = item.locator('.screen-head-status')
  await expect(item).toBeVisible()
  await expect(status).toContainText('미확인 · 다음: 직접 해 보기')
  await expect(item.locator('.screen-head').getByRole('button', { name: /^R 검사/ })).toBeDisabled()
  // Why it is off is its title (and "?"), not a line under it (2차 V4 lead decision).
  await expect(item.locator('.screen-head').getByRole('button', { name: /^R 검사/ })).toHaveAttribute('title', '저장한 시도 없음')
  await shot('gym-first.png', 1400)

  // Seed the play session as the add-on writes it (Attempts artboard: 1 통과, 2 실패, 3 판정 없음).
  const session = sessionId(new Date())
  const dir = join(game, '.workbench', 'attempts', 'coyote_time', session)
  mkdirSync(dir, { recursive: true })
  const attempts = [
    attempt(session, 1, 144, [['move_right', 0, 96], ['jump', 95, 98]], 'pass', { when: 95, at: 96, velocityY: -280 }),
    // Walk off the ledge (frame 94), jump 5 frames later (98): COYOTE_FRAMES = 3 → fails at 101.
    attempt(session, 2, 108, [['move_right', 0, 96], ['jump', 98, 101]], 'fail', { when: 98, at: 101, velocityY: 160 }),
    attempt(session, 3, 186, [['move_right', 0, 120]], 'not_triggered', null)
  ]
  for (const a of attempts) writeFileSync(join(dir, `attempt-${a.attempt}.json`), JSON.stringify(a, null, 2))

  // attempts/ is not watched (the play window's exit refreshes it); re-select the item to refresh.
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await list.locator('.logic-row').filter({ hasText: 'enemy_chase' }).click()
  await list.locator('.logic-row').filter({ hasText: 'coyote_time' }).click()
  await expect(item.getByText(/직접 해 본 시도 · \d\d:\d\d · 3개/)).toBeVisible()
  await expect(status).toContainText('다음: 시도 2 저장 → 검사')

  // 판단 (선택) by keyboard: F, then M + memo.
  await page.keyboard.press('KeyF')
  await page.keyboard.press('KeyM')
  await page.keyboard.type('떨어지고 5프레임 뒤 점프하면 뜨지 않음')
  await page.keyboard.press('Escape')
  await expect.poll(() => judgments().gym.coyote_time?.[0]?.memo).toBe('떨어지고 5프레임 뒤 점프하면 뜨지 않음')

  await item.locator('.screen-head').getByRole('button', { name: '시도 2 저장' }).click()
  const inputCard = item.getByRole('region', { name: '입력', exact: true })
  await expect(item.getByRole('region', { name: '실패 리포트' })).toBeVisible({ timeout: 60_000 })
  const report = item.getByRole('region', { name: '실패 리포트' })
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByRole('button', { name: '애드온 폴더 열기', exact: true })).toBeVisible()
  await expect(report.getByRole('button', { name: '새 검사 애드온 폴더 열기', exact: true })).toBeVisible()
  // 656ce16c: the old add-on is replaced from 로직 검사's own button, not by copying the app's folder.
  await expect(report.getByText('로직 검사에서 [앱 것으로 바꾸기]를 누른 뒤 다시 검사하세요.', { exact: true })).toBeVisible()
  await expect(report.getByText('기록 없음', { exact: true })).toBeVisible()
  // The reproduced failure opens 결과 and supplies the default request.
  const head = item.locator('.screen-head')
  const ask = head.locator('.btn-primary')
  await expect(ask).toHaveAccessibleName('에이전트에게 맡기기')
  await expect(ask).toBeEnabled()
  await expect(status).toContainText('실패 · 다음: 에이전트에게 맡기기')
  await expect(head.getByRole('button', { name: /^R 검사/ })).toBeEnabled()
  await expect(item.getByRole('button', { name: /에이전트에게 맡기기/ })).toHaveCount(1)
  const askField = item.getByLabel('에이전트에게 맡길 것')
  const experiments = (): number => existsSync(join(game, 'gym/experiments')) ? readdirSync(join(game, 'gym/experiments')).length : 0
  const before = experiments()
  await askField.fill('발판 끝에서 늦게 눌러도 점프되게')
  await expect(ask).toBeEnabled()
  // The 상태 줄's 다음 names the 주 버튼.
  await expect(status).toContainText('실패 · 다음: 에이전트에게 맡기기 → 검사')
  // Enter in the field asks nothing (only the button does, as the first request on an experiment page).
  await askField.press('Enter')
  await expect(ask).toBeEnabled()
  expect(experiments()).toBe(before)
  await askField.fill('')
  await item.getByRole('button', { name: '입력', exact: true }).click()
  await expect(inputCard.getByText('재현됨')).toBeVisible()
  await expect(inputCard.getByText('저장함 →')).toBeVisible()
  await item.getByRole('group', { name: '검사 장면 보기' }).getByRole('button', { name: /^결과/ }).click()
  const result = item.getByRole('region', { name: '결과', exact: true })
  await expect(result.getByText('판정 프레임 101')).toBeVisible()
  await expect(result).toContainText('프레임 98부터 3프레임 안에 기대 결과가 나오지 않았습니다. 프레임 101: velocity_y = +160')
  await expect(list.locator('.logic-row').filter({ hasText: 'coyote_time' })).toContainText('실패')
  await shot('gym-failed.png', 1760)

  // Fix the bug in the temp copy and press R.
  const hero = join(game, 'actors', 'hero.gd')
  const source = readFileSync(hero, 'utf8')
  expect(source).toMatch(/COYOTE_FRAMES\s*:?=\s*3\b/)
  writeFileSync(hero, source.replace(/(COYOTE_FRAMES\s*:?=\s*)3\b/, '$16'))
  await page.keyboard.press('KeyR')
  await expect(status).toContainText('저장한 입력 1개가 모두 통과합니다', { timeout: 60_000 })
  await expect(result.getByText('판정 프레임 99')).toBeVisible()
  await expect(result).toContainText('프레임 98부터 1프레임 만에 기대 결과가 나왔습니다. 프레임 99: velocity_y = −280')
  await expect(list.locator('.logic-row').filter({ hasText: 'coyote_time' })).toContainText('통과')
  await shot('gym-passed.png', 1760)
})

test('gym: enemy_chase runs without input → 통과 with a distance_to_hero graph', async () => {
  const gym = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true })
  if (await gym.getAttribute('aria-current') !== 'page') await gym.click()
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await list.locator('.logic-row').filter({ hasText: 'enemy_chase' }).click()
  const item = page.getByRole('region', { name: 'enemy_chase 검사 장면' })
  const status = item.locator('.screen-head-status')
  await expect(status).toContainText('다음: 검사')
  await page.keyboard.press('KeyR')
  await expect(status).toContainText('입력 없이 돌려 통과했습니다', { timeout: 60_000 })
  await item.getByRole('group', { name: '검사 장면 보기' }).getByRole('button', { name: /^결과/ }).click()
  const result = item.getByRole('region', { name: '결과', exact: true })
  await expect(result.locator('svg')).toContainText('distance_to_hero')
  await expect(list.locator('.logic-row').filter({ hasText: 'enemy_chase' })).toContainText('통과')
})
