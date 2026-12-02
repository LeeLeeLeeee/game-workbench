import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig, Attempt, GymFailure, RunMeta, RunResult } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const EXAMPLE = join(REPO, 'examples/pixel-knights')
const GODOT = process.env.WB_TEST_GODOT ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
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

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-logic-failure-'))
  game = join(root, 'game')
  cpSync(EXAMPLE, game, { recursive: true, filter: (path) => !['.godot', '.workbench'].some((dir) => path.startsWith(join(EXAMPLE, dir))) })
  cpSync(join(REPO, 'godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'knights', name: 'Pixel Knights', path: game, godotPath: null }], godotPath: GODOT,
    agents: MANUAL_AGENTS, last: { gameId: 'knights', tab: 'logic', item: 'coyote_time' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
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
  writeFileSync(join(game, `gym/${scene}.gd`), `extends GymItem

func judge(g: GymJudge) -> void:
	g.expect_values_within(
		func(): return g.pressed("jump") and g.value("frames_since_floor") <= 5,
		3, {"velocity_y": {"op": "<", "value": 0}})
`)
  // Save a failure recorded at 3 after increasing the window to 6.
  const attempt = read<Attempt>(join(APP_DIR, 'tests/unit/fixtures/gym/attempt-2.json'))
  const attempts = join(game, '.workbench/attempts', scene, attempt.session)
  mkdirSync(attempts, { recursive: true })
  writeFileSync(join(attempts, 'attempt-2.json'), JSON.stringify(attempt))
  const item = page.getByRole('region', { name: `${scene} 검사 장면` })
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await list.locator('.logic-row').filter({ hasText: 'enemy_chase' }).click()
  await list.locator('.logic-row').filter({ hasText: scene }).click()
  await item.locator('.screen-head').getByRole('button', { name: '시도 2 저장' }).click()
  const leaf = list.locator('.gym-tree-input').filter({ hasText: 'coyote_time-1' })
  await expect(leaf).toContainText(/통과 · \d+ms/, { timeout: 90_000 })
  await expect.poll(() => runs(scene).length).toBe(2)
  const passed = runs(scene).at(-1)!
  expect(passed.durationMs).toBeGreaterThan(0)
  expect(result(passed)).toMatchObject({ verdict: 'pass', judgeFrame: 99, failedFrame: null, expected: null, actual: null, snapshotPath: null })

  writeFileSync(hero, code)
  await item.getByRole('button', { name: 'R 자동 확인', exact: true }).click()
  await expect(leaf).toContainText(/실패 · \d+ms/, { timeout: 60_000 })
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
  await leaf.click()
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
  await report.getByRole('button', { name: '다시 검사' }).click()
  await expect.poll(() => runs(scene).length).toBe(4)
  const current = runs(scene).at(-1)!
  await expect(report.getByText('검사한 뒤 게임 코드가 바뀌었습니다.')).toHaveCount(0)
  await expect(leaf).toHaveAttribute('aria-current', 'true')
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByRole('img', { name: /프레임 100 그림/ })).toBeVisible({ timeout: 90_000 })
  const picture = result(current).snapshotPath!
  expect(picture).toMatch(new RegExp(`/${current.runId}\\.frames/100-[a-f0-9]{12}\\.png$`))
  expect(readFileSync(join(game, picture)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(result(failed).snapshotPath).toBeNull()
  const image = report.getByRole('img')
  expect((await image.boundingBox())!.width).toBeLessThanOrEqual((await report.boundingBox())!.width)

  await report.getByRole('button', { name: '실패 요약 복사' }).click()
  await expect(report.getByText('실패 요약을 복사했습니다.')).toBeVisible()
  const copy = await app.evaluate(({ clipboard }) => clipboard.readText())
  for (const line of ['게임: Pixel Knights', `장면: ${scene}`, `실행 ID: ${current.runId}`, '입력: gym/inputs/coyote_time-1.json',
    `결과: .workbench/runs/${scene}/${current.runId}.json`, '실패 프레임: 101 (0부터)', '기대값: velocity_y < 0', '실제값: velocity_y = 160', `그림: ${picture}`]) {
    expect(copy).toContain(line)
  }
  await expect(item.getByLabel('에이전트에게 고쳐 달라고 할 것')).toHaveValue('')
  await item.locator('.screen-head').getByRole('button', { name: '에이전트에게 맡기기' }).click()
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
  await item.getByRole('button', { name: 'R 자동 확인', exact: true }).click()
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
  await item.getByRole('button', { name: 'R 자동 확인', exact: true }).click()
  await expect.poll(() => runs(scene).length).toBe(2)
  const capped = runs(scene).at(-1)!
  expect(result(capped)).toMatchObject({ failedFrame: 0, actual: { distance_to_hero: expect.any(Number), missing: null }, snapshotPath: null })
  await leaf.click()
  await expect(report.getByText('실패 프레임 0 (0부터)', { exact: true })).toBeVisible()
  await report.getByRole('button', { name: '직전 프레임 그림 만들기' }).click()
  await expect(report.getByText('실패 프레임이 0이어서 직전 프레임이 없습니다.')).toBeVisible()
  expect(result(capped).snapshotPath).toBeNull()
})
