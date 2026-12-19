import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SavedInput } from '../../src/shared/contracts/gym'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const KNIGHTS = join(APP_DIR, '..', 'examples/pixel-knights')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-p1-logic-new-'))
  game = join(root, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), readFileSync(join(KNIGHTS, 'project.godot'), 'utf8'))
  cpSync(join(APP_DIR, '..', 'godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
  mkdirSync(join(game, 'gym/inputs'), { recursive: true })
  writeFileSync(join(game, 'gym/old_scene.tscn'), '[gd_scene format=3]\n\n[node name="OldScene" type="Node2D"]\n')
  const savedInput: SavedInput = {
    version: 1, item: 'jeompeu_siheom', name: 'jeompeu_siheom-1', fps: 60, seed: 1, frames: 30,
    actions: ['jump'], presses: [['jump', 1, 2]], savedFrom: { session: 's1', attempt: 1 }, fingerprint: '', savedAt: '',
  }
  writeFileSync(join(game, 'gym/inputs', `${savedInput.name}.json`), JSON.stringify(savedInput))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'logic', path: game, name: 'Logic', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'logic', tab: 'gym', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
})

test.afterEach(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('새 검사 장면은 입력한 이름을 표시하고, 옛 장면은 파일 이름으로 표시한다', async () => {
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await expect(list.getByRole('button', { name: /^old_scene/ })).toBeVisible()
  await list.getByRole('button', { name: '새 검사 장면', exact: true }).click()
  const create = list.getByRole('button', { name: '만들기', exact: true })
  await expect(create).toBeDisabled()
  await list.getByLabel('새 검사 장면 이름').fill('점프 시험')
  await create.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Godot 실행 파일을 찾을 수 없습니다' })).toBeVisible()
  await expect(list.getByRole('button', { name: /^점프 시험/ }).and(list.locator('[aria-current="true"]'))).toBeVisible()
  await expect(page.getByRole('heading', { name: '점프 시험', exact: true })).toBeVisible()
  expect(existsSync(join(game, 'gym/jeompeu_siheom.tscn'))).toBe(true)

  const godot = join(root, 'godot')
  const args = join(root, 'editor-args')
  writeFileSync(godot, `#!/bin/sh\nprintf "%s\\n" "$@" >> "${args}"\n`, { mode: 0o755 })
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, godot)
  await page.getByRole('button', { name: 'Godot 실행 파일 고르기' }).click()
  await expect(page.getByRole('button', { name: 'Godot 실행 파일 고르기' })).toHaveCount(0)
  await expect.poll(() => existsSync(args) ? readFileSync(args, 'utf8').trim().split('\n') : []).toEqual(['--path', game, '-e', 'res://gym/jeompeu_siheom.tscn'])

  const item = page.getByRole('region', { name: '점프 시험 검사 장면' })
  const ask = item.getByRole('button', { name: '에이전트에게 맡기기', exact: true })
  await item.getByLabel('에이전트에게 맡길 것').fill('점프를 검사해 주세요')
  await ask.click()
  await item.getByText('이 장면에 맡긴 요청 1개').click()
  await expect(item.getByText(/^점프 시험 고치기 ·/)).toBeVisible()
  const experiment = JSON.parse(readFileSync(join(game, 'gym/experiments/jeompeu-siheom-1/experiment.json'), 'utf8'))
  expect(experiment).toMatchObject({ name: 'jeompeu_siheom 고치기', target: { scene: 'jeompeu_siheom', label: 'jeompeu_siheom' },
    start: { logic: { scene: 'jeompeu_siheom' } } })

  await item.getByRole('button', { name: '버그 메모', exact: true }).click()
  await item.getByRole('button', { name: '버그 메모 추가' }).click()
  const memo = item.getByRole('dialog', { name: '버그 메모' })
  await expect(memo.getByText('장면 · 점프 시험', { exact: true })).toBeVisible()
  await memo.getByLabel('기대 결과').fill('점프한다')
  await memo.getByLabel('문제', { exact: true }).fill('움직이지 않는다')
  await memo.getByRole('button', { name: '메모 저장' }).click()
  const bugs = join(game, 'gym/bugs')
  await expect(item.getByRole('button', { name: /^점프한다/ })).toBeVisible()
  await expect.soft(item.getByText('입력 연결 필요', { exact: true })).toHaveCount(1, { timeout: 1500 })
  await expect.soft(item.getByRole('button', { name: '고침 확인', exact: true })).toBeHidden({ timeout: 1500 })
  await expect.soft(ask).toBeHidden({ timeout: 1500 })
  await page.screenshot({ path: test.info().outputPath('unlinked-bug.png') })
  const tabs = item.getByRole('group', { name: '검사 장면 보기' })
  for (const label of ['입력', /^결과 /]) {
    await tabs.getByRole('button', { name: label, exact: true }).click()
    await expect.soft(ask).toBeVisible({ timeout: 1500 })
    await expect.soft(item.getByLabel('에이전트에게 맡길 것')).toBeVisible({ timeout: 1500 })
  }
  await tabs.getByRole('button', { name: '버그 메모', exact: true }).click()
  await expect(memo.getByLabel('문제', { exact: true })).toHaveValue('움직이지 않는다')
  await expect(ask).toBeHidden()
  const sceneRequest = item.getByLabel('에이전트에게 맡길 것')
  await tabs.getByRole('button', { name: '입력', exact: true }).click()
  await sceneRequest.fill('일반 요청 초안')
  await tabs.getByRole('button', { name: '버그 메모', exact: true }).click()
  await expect(sceneRequest).toBeHidden()
  await tabs.getByRole('button', { name: /^결과 / }).click()
  await expect(sceneRequest).toHaveValue('일반 요청 초안')
  await page.screenshot({ path: test.info().outputPath('scene-request-with-unlinked-memo.png') })
  await tabs.getByRole('button', { name: '버그 메모', exact: true }).click()
  await memo.getByLabel('입력 기록').selectOption('jeompeu_siheom-1')
  await memo.getByRole('button', { name: '메모 저장' }).click()
  await expect(memo.getByRole('button', { name: '고침 확인', exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(join(bugs, readdirSync(bugs).find((name) => name.endsWith('.json'))!), 'utf8'))).toMatchObject({
    item: 'jeompeu_siheom', input: 'jeompeu_siheom-1',
  })
  await ask.click()
  await expect(item.getByText('이 장면에 맡긴 요청 2개')).toBeVisible()
  await expect(item.getByText(/^버그 메모 · 점프 시험 ·/)).toBeVisible()

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '할 일', exact: true }).click()
  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  await expect(todo.getByRole('button', { name: /버그 메모 · 점프 시험/ })).toBeVisible()
  await todo.getByRole('button', { name: /점프 시험 고치기/ }).click()
  await expect(page.getByRole('heading', { name: '실험 · 점프 시험 고치기' })).toBeVisible()
  await expect(page.getByRole('region', { name: '실제 Godot 검사' }).getByText('점프 시험', { exact: true })).toBeVisible()
})
