import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig, Attempt, GymFailure, RunMeta } from '../../src/shared/types'
import type { BugMemo } from '../../src/shared/bugMemos'
import { MANUAL_AGENTS } from './agents-off'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const EXAMPLE = join(REPO, 'examples/pixel-knights')
const GODOT = requirePrereqs('python', 'godot').godot ?? ''
test.skip(!existsSync(GODOT), 'Godot is not installed')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const memo = (): BugMemo => read<BugMemo>(join(game, 'gym/bugs', readdirSync(join(game, 'gym/bugs'))[0]))
const runs = (): RunMeta[] => readdirSync(join(game, '.workbench/runs/coyote_time')).filter((file) => file.endsWith('.meta.json')).map((file) => read<RunMeta>(join(game, '.workbench/runs/coyote_time', file)))

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-bug-memos-'))
  game = join(root, 'game')
  cpSync(EXAMPLE, game, { recursive: true, filter: (src) => !src.startsWith(join(EXAMPLE, '.godot')) })
  const imported = spawnSync(GODOT, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 120_000 })
  expect(imported.status).toBe(0)
  // Reuse the add-on's recorded attempt fixture; no interactive player is needed.
  const attempt = read<Attempt>(join(APP_DIR, 'tests/unit/fixtures/gym/attempt-2.json'))
  const now = new Date(), p = (n: number): string => String(n).padStart(2, '0')
  attempt.session = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  const dir = join(game, '.workbench/attempts/coyote_time', attempt.session)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'attempt-2.json'), JSON.stringify(attempt))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'bugs', path: game, name: '버그 메모 검사', godotPath: null }], godotPath: GODOT,
    agents: MANUAL_AGENTS, last: { gameId: 'bugs', tab: 'logic', item: 'coyote_time' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('bug memo: saved input → existing fix request → R → 고침 확인 → fixed-scene recheck', async () => {
  // 2차 V4 (Logic-Scene.dc.html): the scene is a review screen; its 주 버튼 is the next step, 시도 2 저장.
  const item = page.getByRole('region', { name: 'coyote_time 검사 장면' })
  await item.locator('.screen-head').getByRole('button', { name: '시도 2 저장', exact: true }).click()
  await expect(item.getByRole('region', { name: '실패 리포트' })).toBeVisible({ timeout: 60_000 })
  await item.getByRole('button', { name: '입력', exact: true }).click()
  const inputs = item.getByRole('region', { name: '입력', exact: true })
  await expect(inputs.getByText('재현됨', { exact: true })).toBeVisible({ timeout: 60_000 })
  const inputFile = join(game, 'gym/inputs/coyote_time-1.json')
  const bytes = readFileSync(inputFile)
  expect(runs()).toHaveLength(2)
  await inputs.getByRole('button', { name: '버그 메모', exact: true }).click()
  const panel = item.getByRole('region', { name: '버그 메모', exact: true })
  // (2026-11-17) The editor floats in its own panel over the page; it still sits inside the 버그 메모 card.
  await expect(panel.getByRole('dialog', { name: '버그 메모' })).toBeVisible()
  await expect(panel.getByLabel('입력 기록')).toHaveValue('coyote_time-1')
  await panel.getByLabel('기대 결과').fill('발판 끝에서 조금 늦게 눌러도 점프해야 합니다.')
  await panel.getByLabel('문제', { exact: true }).fill('점프하지 않고 떨어집니다.')
  await panel.getByLabel('문제', { exact: true }).press('KeyR')
  await panel.getByLabel('문제', { exact: true }).press('Enter')
  expect(runs()).toHaveLength(2)
  await panel.getByLabel('문제', { exact: true }).fill('점프하지 않고 떨어집니다.')
  // An unsaved memo comes first (V4b re-review P3): the 상태 줄 says so and the head's 주 버튼 waits.
  await expect(item.locator('.screen-head-status')).toContainText('다음: 메모 저장')
  await expect(item.locator('.screen-head .btn-primary')).toBeDisabled()
  await panel.getByRole('button', { name: '메모 저장', exact: true }).click()
  await expect.poll(() => memo().state).toBe('open')
  await expect(panel.getByRole('button', { name: '고침 확인', exact: true })).toBeDisabled()
  expect(memo()).toMatchObject({ item: 'coyote_time', input: 'coyote_time-1' })
  expect(memo()).not.toHaveProperty('presses')
  expect(memo()).not.toHaveProperty('result')
  await expect(item.getByLabel('에이전트에게 맡길 것')).toHaveValue(memo().expected)
  // After a reproduced failure the head asks (V4b review P2); the 상태 줄's 다음 names that 주 버튼, and the screen's
  // Enter (focus off the fields) runs it, as its keycap says (V4b re-review P3).
  const ask = item.locator('.screen-head .btn-primary')
  await expect(ask).toHaveAccessibleName('에이전트에게 맡기기')
  await expect(ask).toHaveAttribute('aria-keyshortcuts', 'Enter')
  await expect(item.locator('.screen-head-status')).toContainText('다음: 에이전트에게 맡기기')
  await item.getByRole('heading', { name: 'coyote_time', exact: true }).click()
  await page.keyboard.press('Enter')
  await expect.poll(() => memo().experiment).toBeTruthy()
  const attemptDir = join(game, 'gym/experiments', memo().experiment!, 'attempts/a1')
  const { logic } = read<{ logic: { bug: { id: string; input: string }; run: GymFailure } }>(join(attemptDir, 'input.json'))
  expect(logic.bug).toEqual({ id: memo().id, input: 'coyote_time-1' })
  expect(logic.run).toMatchObject({ item: 'coyote_time', failedFrame: 101, expected: null, actual: { velocity_y: 160 }, snapshotPath: null })
  expect(readFileSync(join(attemptDir, 'request.md'), 'utf8')).toContain('gym/inputs/coyote_time-1.json')

  // Leave the same files as an agent does through the existing tool. Real agent CLIs stay disabled.
  const tool = join(REPO, 'tools/gym/gym.py'), hero = join(game, 'actors/hero.gd')
  const original = readFileSync(hero, 'utf8')
  expect(original).toMatch(/COYOTE_FRAMES\s*:?=\s*3\b/)
  execFileSync('python3', [tool, 'start', attemptDir], { timeout: 60_000, killSignal: 'SIGKILL' })
  writeFileSync(hero, original.replace(/(COYOTE_FRAMES\s*:?=\s*)3\b/, '$16'))
  const judge = join(game, 'gym/coyote_time.gd')
  writeFileSync(judge, readFileSync(judge, 'utf8').replace('func judge(g: GymJudge) -> void:', [
    'var warned := false',
    '',
    'func judge(g: GymJudge) -> void:',
    '\tif not warned:',
    '\t\twarned = true',
    '\t\tprinterr("WARNING: test diagnostic")'
  ].join('\n')))
  execFileSync('python3', [tool, 'result', attemptDir, '--summary', '발판을 벗어난 뒤 점프할 시간을 늘렸습니다.', '--file', 'actors/hero.gd'], { timeout: 60_000, killSignal: 'SIGKILL' })
  // Focus leaves the memo panel (clicking the item's own title; the top bar's corner is the 게임 설정 button).
  await item.getByRole('heading', { name: 'coyote_time', exact: true }).click()
  await page.keyboard.press('KeyR')
  await expect(item.locator('.screen-head-status')).toContainText('판정은 통과했고', { timeout: 60_000 })
  await expect(panel.getByRole('button', { name: '고침 확인', exact: true })).toBeEnabled()
  await panel.getByRole('button', { name: '고침 확인', exact: true }).click()
  await expect.poll(() => memo().state).toBe('verified')
  const verifiedRun = memo().verifiedRun
  expect(runs().find((run) => run.runId === verifiedRun)).toMatchObject({ input: 'coyote_time-1', outcome: 'pass_with_warnings', logCounts: { errors: 0, warnings: 1 }, inputSha256: expect.any(String) })
  expect(readFileSync(inputFile)).toEqual(bytes)

  const fixed = page.getByRole('button', { name: '고친 버그 다시 확인', exact: true })
  const count = runs().length
  await fixed.click()
  await expect.poll(() => runs().length, { timeout: 60_000 }).toBe(count + 1)
  await expect(fixed).toBeEnabled()
  expect(memo().verifiedRun).toBe(verifiedRun)
  await expect(panel.getByRole('button', { name: /고침 확인.*경고와 함께 통과/ })).toBeVisible()
  expect(readdirSync(join(game, 'gym/inputs')).filter((name) => name.endsWith('.json'))).toEqual(['coyote_time-1.json'])
  expect(readFileSync(inputFile)).toEqual(bytes)
  // A regression changes the display, while preserving the user's original verification evidence.
  writeFileSync(hero, original)
  await fixed.click()
  await expect(panel.getByRole('button', { name: /다시 실패/ })).toBeVisible({ timeout: 60_000 })
  expect(memo().state).toBe('verified')
  expect(memo().verifiedRun).toBe(verifiedRun)
  await panel.getByRole('button', { name: '안 고침으로 되돌리기', exact: true }).click()
  await expect.poll(() => memo().state).toBe('open')

  // 장면 구성 opens from the 화면 머리's 더 보기 in its own panel over the page.
  await item.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '장면 구성', exact: true }).click()
  const configPanel = item.getByRole('dialog', { name: '장면 구성' })
  await expect(configPanel.getByRole('button', { name: 'Godot에서 검사 장면 열기', exact: true })).toBeVisible()
  await configPanel.getByRole('button', { name: '장면 구성 닫기', exact: true }).click()
  await expect(configPanel).toHaveCount(0)
})
