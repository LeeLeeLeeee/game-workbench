import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig, Attempt, GymFailure, RunMeta, RunResult } from '../../src/shared/types'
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
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T
const runDir = (scene: string) => join(game, '.workbench/runs', scene)
const runs = (scene: string): RunMeta[] => readdirSync(runDir(scene))
  .filter((file) => file.endsWith('.meta.json')).sort().map((file) => read<RunMeta>(join(runDir(scene), file)))
const result = (meta: RunMeta): RunResult => read(join(runDir(meta.item), `${meta.runId}.json`))

function seedCoyoteAttempt(scene: string): void {
  writeFileSync(join(game, `gym/${scene}.gd`), `extends GymItem

func judge(g: GymJudge) -> void:
	g.expect_values_within(
		func(): return g.pressed("jump") and g.value("frames_since_floor") <= 5,
		3, {"velocity_y": {"op": "<", "value": 0}})
`)
  const attempt = read<Attempt>(join(APP_DIR, 'tests/unit/fixtures/gym/attempt-2.json'))
  const attempts = join(game, '.workbench/attempts', scene, attempt.session)
  mkdirSync(attempts, { recursive: true })
  writeFileSync(join(attempts, 'attempt-2.json'), JSON.stringify(attempt))
}

function godotCalls(): string[][] {
  const log = join(root, 'godot-calls.jsonl')
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
}

function expectHeadless(from: number, checks: number): void {
  const calls = godotCalls().slice(from)
  expect(calls.filter((args) => args.includes('--gym-mode=run'))).toHaveLength(checks)
  for (const args of calls) {
    expect(args).toContain('--headless')
    expect(args).not.toContain('--gym-mode=replay')
  }
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-logic-failure-'))
  game = join(root, 'game')
  cpSync(EXAMPLE, game, { recursive: true, filter: (path) => !['.godot', '.workbench'].some((dir) => path.startsWith(join(EXAMPLE, dir))) })
  cpSync(join(REPO, 'godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const godot = join(root, 'godot')
  writeFileSync(godot, `#!/usr/bin/env python3
import json, os, sys
with open(os.environ["WB_TEST_GODOT_LOG"], "a") as log:
    log.write(json.dumps(sys.argv[1:]) + "\\n")
binary = os.environ["WB_TEST_GODOT_BINARY"]
env = dict(os.environ)
# /usr/bin/env dropped DYLD_*: put the quiet-Godot library back (QUIET_WINDOW, see src/main/infra/quietGodot.ts).
if env.get("QUIET_GODOT_LIBRARY"):
    env["DYLD_INSERT_LIBRARIES"] = env["QUIET_GODOT_LIBRARY"]
os.execve(binary, [binary, *sys.argv[1:]], env)
`, { mode: 0o755 })
  const config: AppConfig = { games: [{ id: 'knights', name: 'Pixel Knights', path: game, godotPath: null }], godotPath: godot,
    agents: MANUAL_AGENTS, last: { gameId: 'knights', tab: 'logic', item: 'coyote_time' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, WB_TEST_GODOT_BINARY: GODOT, WB_TEST_GODOT_LOG: join(root, 'godot-calls.jsonl') } })
  page = await app.firstWindow()
})

test.afterEach(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('saved input: pass at 6, fail at 3, capture frame 100 only on request and hand off the same run', async () => {
  const scene = 'coyote_time'
  const hero = join(game, 'actors/hero.gd')
  const code = readFileSync(hero, 'utf8')
  expect(code).toMatch(/COYOTE_FRAMES\s*:?=\s*3\b/)
  writeFileSync(hero, code.replace(/(COYOTE_FRAMES\s*:?=\s*)3\b/, (_, assignment) => assignment + '6'))
  // Save a failure recorded at 3 after increasing the window to 6.
  seedCoyoteAttempt(scene)
  const item = page.getByRole('region', { name: `${scene} 검사 장면` })
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await list.locator('.logic-row').filter({ hasText: 'enemy_chase' }).click()
  await list.locator('.logic-row').filter({ hasText: scene }).click()
  await item.locator('.screen-head').getByRole('button', { name: '시도 2 저장' }).click()
  const leaf = list.locator('.gym-tree-input').filter({ hasText: 'coyote_time-1' })
  await expect(leaf).toContainText(/통과 · \d+ms/, { timeout: 90_000 })
  await expect.poll(() => runs(scene).length).toBe(2)
  expectHeadless(0, 2)
  expect(godotCalls().some((args) => args.includes('--import'))).toBe(true)
  const afterSave = godotCalls().length
  const passed = runs(scene).at(-1)!
  expect(passed.durationMs).toBeGreaterThan(0)
  expect(result(passed)).toMatchObject({ verdict: 'pass', judgeFrame: 99, failedFrame: null, expected: null, actual: null, snapshotPath: null })

  writeFileSync(hero, code)
  await item.getByRole('button', { name: 'R 검사', exact: true }).click()
  await expect(leaf).toContainText(/실패 · \d+ms/, { timeout: 60_000 })
  expectHeadless(afterSave, 1)
  const afterCheck = godotCalls().length
  const failed = runs(scene).at(-1)!
  expect(failed).toMatchObject({ input: 'coyote_time-1', outcome: 'fail', fingerprint: passed.fingerprint, inputSha256: passed.inputSha256 })
  expect(failed.codeSha256).toMatch(/^[a-f0-9]{64}$/)
  expect(failed.codeSha256).not.toBe(passed.codeSha256)
  expect(result(failed)).toMatchObject({ failedFrame: 101, expected: { velocity_y: { op: '<', value: 0 } }, actual: { velocity_y: 160 }, snapshotPath: null })
  expect(readdirSync(runDir(scene)).filter((file) => file.endsWith('.frames'))).toEqual([])

  const bound = list.getByRole('button', { name: `${scene} 결과 접기` })
  await bound.click()
  await expect(leaf).toHaveCount(0)
  await list.getByRole('button', { name: `${scene} 결과 펼치기` }).click()
  for (const [width, listWidth] of [[1440, 240], [1100, 200]]) {
    await app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setContentSize(value, 960), width)
    await expect.poll(async () => Math.round((await list.boundingBox())?.width ?? 0)).toBe(listWidth)
    await expect(leaf.locator('.gym-tree-name')).toHaveText('coyote_time-1')
    await expect(leaf.locator('.gym-tree-meta')).toHaveText(/실패 · \d+ms/)
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  await expect.poll(async () => Math.round((await list.boundingBox())?.width ?? 0)).toBe(240)
  await leaf.click()
  await expect(item.getByText('판정 프레임 101 (0부터)', { exact: true })).toBeVisible()
  await expect(item.getByRole('region', { name: '결과 탭' })).toBeVisible()
  const report = item.getByRole('region', { name: '실패 리포트' })
  await expect(report.getByText('실패 프레임 101 (0부터)', { exact: true })).toBeVisible()
  const velocity = report.getByRole('row').filter({ hasText: 'velocity_y' })
  await expect(velocity.getByRole('cell')).toHaveText(['< 0', '160'])

  const capture = report.getByRole('button', { name: '직전 프레임 그림 만들기' })
  const savedInput = join(game, 'gym/inputs/coyote_time-1.json')
  const savedBytes = readFileSync(savedInput)
  writeFileSync(savedInput, Buffer.concat([savedBytes, Buffer.from('\n')]))
  await capture.click()
  await expect(report.getByText('검사한 뒤 저장한 입력이 없어졌거나 내용이 바뀌었습니다.')).toBeVisible()
  writeFileSync(savedInput, savedBytes)
  const sceneFile = join(game, `gym/${scene}.tscn`)
  const sceneBytes = readFileSync(sceneFile)
  writeFileSync(sceneFile, Buffer.concat([sceneBytes, Buffer.from('\n')]))
  await capture.click()
  await expect(report.getByText('검사한 뒤 검사 장면의 맵이나 배치가 바뀌었습니다.')).toBeVisible()
  writeFileSync(sceneFile, sceneBytes)

  // A changed script blocks the old run. Rechecking follows the same input's new result.
  writeFileSync(hero, code + '\n# Changed since the selected check.\n')
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByText('검사한 뒤 게임 코드가 바뀌었습니다.')).toBeVisible()
  await expect(velocity.getByRole('cell')).toHaveText(['< 0', '160'])
  expect(result(failed).snapshotPath).toBeNull()
  expect(godotCalls()).toHaveLength(afterCheck)
  await report.getByRole('button', { name: '다시 검사' }).click()
  await expect.poll(() => runs(scene).length).toBe(4)
  const current = runs(scene).at(-1)!
  await expect(report.getByText('검사한 뒤 게임 코드가 바뀌었습니다.')).toHaveCount(0)
  await expect(leaf).toHaveAttribute('aria-current', 'true')
  expectHeadless(afterCheck, 1)
  const beforePicture = godotCalls().length
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByRole('img', { name: /프레임 100 그림/ })).toBeVisible({ timeout: 90_000 })
  const picture = result(current).snapshotPath!
  expect(picture).toMatch(new RegExp(`/${current.runId}\\.frames/100-[a-f0-9]{12}\\.png$`))
  expect(readFileSync(join(game, picture)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(result(failed).snapshotPath).toBeNull()
  const image = report.getByRole('img')
  const captureCalls = godotCalls().slice(beforePicture)
  expect(captureCalls).toHaveLength(1)
  expect(captureCalls[0]).toContain('--gym-mode=replay')
  expect(captureCalls[0]).not.toContain('--headless')
  await expect(report.getByText('직전 프레임 100 · 누르면 폴더 열기', { exact: true })).toBeVisible()
  await expect(report.getByRole('button', { name: '직전 프레임 100 그림 · 폴더 열기' })).toBeVisible()
  await expect(item.locator('.gym-graph svg')).toBeInViewport({ ratio: 0.1 })
  const pictureBox = (await image.boundingBox())!
  const table = report.getByRole('table')
  const tableBox = await table.boundingBox()
  expect(pictureBox.width).toBeLessThanOrEqual((await report.boundingBox())!.width / 2)

  await report.getByRole('button', { name: '실패 요약 복사' }).click()
  await expect(report.getByText('실패 요약 복사함')).toBeVisible()
  expect(await image.boundingBox()).toEqual(pictureBox)
  expect(await table.boundingBox()).toEqual(tableBox)
  const copy = await app.evaluate(({ clipboard }) => clipboard.readText())
  for (const line of ['게임: Pixel Knights', `장면: ${scene}`, `실행 ID: ${current.runId}`, '입력: gym/inputs/coyote_time-1.json',
    `결과: .workbench/runs/${scene}/${current.runId}.json`, '실패 프레임: 101 (0부터)', '기대값: velocity_y < 0', '실제값: velocity_y = 160', `그림: ${picture}`]) {
    expect(copy).toContain(line)
  }
  await expect(item.getByLabel('에이전트에게 맡길 것')).toHaveValue('')
  const handoff = item.locator('.screen-head').getByRole('button', { name: '에이전트에게 맡기기' })
  await expect(handoff).toBeDisabled()
  await leaf.click()
  await expect(handoff).toBeEnabled()
  await handoff.click()
  const experiments = join(game, 'gym/experiments')
  const requests = () => existsSync(experiments)
    ? readdirSync(experiments, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    : []
  await expect.poll(() => requests().length).toBe(1)
  const path = join(experiments, requests()[0], 'attempts/a1')
  await expect.poll(() => existsSync(join(path, 'request.md'))).toBe(true)
  expect(read<{ logic: { run: GymFailure } }>(join(path, 'input.json')).logic.run).toMatchObject({
    runId: current.runId, failedFrame: 101, expected: { velocity_y: { op: '<', value: 0 } }, actual: { velocity_y: 160 }, snapshotPath: picture
  })
  expect(readFileSync(join(path, 'request.md'), 'utf8')).toContain('이 실패를 고쳐 주세요')
  execFileSync('python3', [join(REPO, 'tools/gym/gym.py'), 'start', path], { timeout: 60_000 })
})

test('a no-input run records every declared key, including missing keys, and can capture its previous frame', async () => {
  const scene = 'enemy_chase'
  writeFileSync(join(game, `gym/${scene}.gd`), `extends GymItem

func judge(g: GymJudge) -> void:
	g.expect_values_within(func(): return true, 2, {
		"distance_to_hero": {"min": -5, "max": 0},
		"missing": {"op": "==", "value": true},
	})
`)
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await list.locator('.logic-row').filter({ hasText: scene }).click()
  const item = page.getByRole('region', { name: `${scene} 검사 장면` })
  await item.getByRole('button', { name: 'R 검사', exact: true }).click()
  const leaf = list.locator('.gym-tree-input').filter({ hasText: '입력 없음' })
  await expect(leaf.locator('.gym-tree-meta')).toHaveText(/실패 · \d+ms/, { timeout: 90_000 })
  const failed = runs(scene)[0]
  expect(failed.input).toBeNull()
  expect(result(failed)).toMatchObject({ failedFrame: 2, expected: { distance_to_hero: { min: -5, max: 0 } },
    actual: { distance_to_hero: expect.any(Number), missing: null }, snapshotPath: null })
  expect(readdirSync(runDir(scene)).filter((file) => file.endsWith('.frames'))).toEqual([])
  await leaf.click()
  const report = item.getByRole('region', { name: '실패 리포트' })
  await expect(report.getByRole('row').filter({ hasText: 'missing' }).getByRole('cell')).toHaveText(['== true', 'null'])
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByRole('img', { name: /프레임 1 그림/ })).toBeVisible({ timeout: 90_000 })
  expect(result(failed).snapshotPath).toMatch(/\/1-[a-f0-9]{12}\.png$/)

  const sceneFile = join(game, `gym/${scene}.tscn`)
  writeFileSync(sceneFile, readFileSync(sceneFile, 'utf8').replace('uses_input = false', 'uses_input = false\nmax_frames = 1'))
  await item.getByRole('button', { name: 'R 검사', exact: true }).click()
  await expect.poll(() => runs(scene).length).toBe(2)
  const capped = runs(scene).at(-1)!
  expect(result(capped)).toMatchObject({ failedFrame: 0, actual: { distance_to_hero: expect.any(Number), missing: null }, snapshotPath: null })
  await leaf.click()
  await expect(report.getByText('실패 프레임 0 (0부터)', { exact: true })).toBeVisible()
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByText('실패 프레임이 0이어서 직전 프레임이 없습니다.')).toBeVisible()
  expect(result(capped).snapshotPath).toBeNull()
})

test('forked input keeps its editor and its memo does not attach the default failure', async () => {
  const scene = 'coyote_time'
  seedCoyoteAttempt(scene)
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  const sceneButton = list.locator('.logic-row').filter({ hasText: scene })
  const otherScene = list.locator('.logic-row').filter({ hasText: 'enemy_chase' })
  const item = page.getByRole('region', { name: `${scene} 검사 장면` })
  const report = item.getByRole('region', { name: '실패 리포트' })
  const inputTab = item.getByRole('button', { name: '입력', exact: true })
  const resultTab = item.getByRole('button', { name: /^결과 \d+$/ })
  const inputs = item.getByRole('region', { name: '입력', exact: true })
  await otherScene.click()
  await sceneButton.click()
  await item.locator('.screen-head').getByRole('button', { name: '시도 2 저장' }).click()
  await expect(report).toBeVisible({ timeout: 90_000 })
  expectHeadless(0, 2)
  const failed = runs(scene).at(-1)!
  await inputTab.click()
  await inputs.locator('.gym-input-select').filter({ hasText: 'coyote_time-1' }).click()
  await expect(inputs.getByRole('heading', { name: '입력 표 · coyote_time-1' })).toBeVisible()
  // W77 review P1: a fork keeps only the edits from the chosen frame on, and says how many earlier ones it drops.
  await inputs.locator('button[data-frame="2"]').first().click()
  await expect(inputs.getByText(/앞 수정/)).toHaveCount(0)
  await inputs.getByLabel('게임 프레임', { exact: true }).fill('5')
  await expect(inputs.getByText('게임 프레임 5 앞 수정 1프레임은 새 기록에서 빠짐', { exact: true })).toBeVisible()
  await inputs.getByRole('button', { name: '여기서 갈라 새 기록' }).click()
  await expect(inputs.getByRole('heading', { name: '입력 표 · coyote_time-2' })).toBeVisible()
  await expect(inputTab).toHaveAttribute('aria-pressed', 'true')
  const fork = list.locator('.gym-tree-input').filter({ hasText: 'coyote_time-2' })
  await expect(fork).toContainText('검사 안 함')
  await fork.click()
  await expect(resultTab).toHaveAttribute('aria-pressed', 'true')
  await expect(item.getByText('검사 결과 없음', { exact: true })).toBeVisible()
  await expect(report).toHaveCount(0)

  await sceneButton.click()
  await resultTab.click()
  await expect(report.getByText('실패 프레임 101 (0부터)', { exact: true })).toBeVisible()
  await inputTab.click()
  await inputs.locator('.gym-input-row').filter({ hasText: 'coyote_time-2' })
    .getByRole('button', { name: '버그 메모', exact: true }).click()
  const panel = item.getByRole('region', { name: '버그 메모', exact: true })
  await expect(panel.getByLabel('입력 기록')).toHaveValue('coyote_time-2')
  await panel.getByLabel('기대 결과').fill('갈라 만든 입력에서 점프합니다.')
  await panel.getByLabel('문제', { exact: true }).fill('발판에서 떨어집니다.')
  await panel.getByRole('button', { name: '메모 저장', exact: true }).click()
  await item.getByRole('button', { name: /^(에이전트에게 맡기기|에이전트에게 고쳐 달라고 하기)$/ }).click()
  const experiments = join(game, 'gym/experiments')
  const requests = () => readdirSync(experiments, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  await expect.poll(() => existsSync(experiments) && requests().length).toBe(1)
  const attempt = join(experiments, requests()[0].name, 'attempts/a1')
  const requestFile = join(attempt, 'request.md')
  await expect.poll(() => existsSync(requestFile)).toBe(true)
  const { logic } = read<{ logic: { bug: { input: string }; run?: GymFailure } }>(join(attempt, 'input.json'))
  expect(logic.bug.input).toBe('coyote_time-2')
  expect(logic).not.toHaveProperty('run')
  expect(readFileSync(requestFile, 'utf8')).not.toContain('고른 실패 실행')

  // Keep the actual failed result JSON and simulate a process error after Godot wrote it.
  const line = 'res://actors/hero.gd:42 · Error after verdict'
  const metaFile = join(runDir(scene), `${failed.runId}.meta.json`)
  const originalMeta = readFileSync(metaFile)
  writeFileSync(metaFile, JSON.stringify({
    ...failed, outcome: 'error', judgeFrame: null, error: { line, frame: 101 }, log: ['Late Godot error']
  } satisfies RunMeta))
  await otherScene.click()
  await sceneButton.click()
  await resultTab.click()
  await item.locator('button.gym-history-row').filter({ hasText: 'coyote_time-1' }).click()
  await expect(item.locator('.gym-result .gym-reason').filter({ hasText: line })).toBeVisible()
  await item.getByRole('button', { name: '로그 보기' }).click()
  await expect(item.getByText('Late Godot error')).toBeVisible()
  await expect(report.getByRole('row').filter({ hasText: 'velocity_y' }).getByRole('cell')).toHaveText(['< 0', '160'])
  await expect(report.getByRole('button', { name: '직전 프레임 그림 만들기' })).toBeDisabled()
  await expect(report.getByRole('paragraph').filter({ hasText: '이 실행은 오류로 멈춰 직전 프레임 그림을 만들 수 없습니다.' })).toBeVisible()

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 960))
  await expect.poll(async () => Math.round((await list.boundingBox())?.width ?? 0)).toBe(200)
  writeFileSync(metaFile, originalMeta)
  const beforeBatch = godotCalls().length
  await list.getByRole('button', { name: /^모두 검사/ }).click()
  const summary = list.locator('.gym-runall-summary')
  await expect(summary).toHaveText(/통과 \d+ · 실패 [1-9]\d* · 건너뜀 \d+/, { timeout: 90_000 })
  expectHeadless(beforeBatch, 3)
  const counts = summary.locator(':scope > span')
  await expect(counts).toHaveText([/^\d\d:\d\d$/, /통과 \d+/, /실패 \d+/, /건너뜀 \d+/])
  expect(await counts.evaluateAll((groups) => groups.every((group) => {
    const range = document.createRange()
    range.selectNodeContents(group)
    const fragments = Array.from(range.getClientRects())
    return fragments.length > 0
      && Math.max(...fragments.map((fragment) => fragment.top)) < Math.min(...fragments.map((fragment) => fragment.bottom))
  }))).toBe(true)
})
