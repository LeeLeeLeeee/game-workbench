import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const EXAMPLE = join(REPO, 'examples', 'sprite-lab')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
let root = ''
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  chmodSync(FAKE, 0o755)
  root = mkdtempSync(join(tmpdir(), 'wb-agent-runner-'))
  const game = join(root, 'sprite-lab')
  cpSync(EXAMPLE, game, { recursive: true, filter: (p) => !p.startsWith(join(EXAMPLE, '.godot')) })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }],
    godotPath: null,
    last: { gameId: 'sprite-lab', tab: 'assets', item: null },
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, agyPath: FAKE, autoContinue: false, notify: false }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  if (app) await app.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('설정: each agent\'s model is picked from its CLI\'s list or typed, kept when opened again, and refused when not one word', async () => {
  const saved = (): Record<string, unknown> => (JSON.parse(readFileSync(join(root, 'userData', 'config.json'), 'utf8')) as AppConfig).agents as unknown as Record<string, unknown>
  const open = async (): Promise<Locator> => {
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    // 2차 V4 (Settings.dc.html): the agents are the window's second tab.
    await page.getByRole('dialog').getByRole('group', { name: '설정 탭' }).getByRole('button', { name: '에이전트', exact: true }).click()
    // The model fields sit behind the agent tab's 자세히.
    await page.getByRole('dialog').locator('details').filter({ hasText: '모델 목록 새로 받기' }).getByText('자세히', { exact: true }).click()
    return page.getByRole('dialog')
  }
  let dialog = await open()
  const model = (): Locator => dialog.getByLabel('Claude Code 모델', { exact: true })
  const typed = (): Locator => dialog.getByLabel('Claude Code 모델 직접 입력', { exact: true })
  const effort = (): Locator => dialog.getByLabel('Claude Code 생각하는 깊이(effort)', { exact: true })
  // No list kept yet: opening 설정 asks both CLIs once (the fake answers like `claude --help` / `codex debug models`).
  await expect(model().locator('option')).toHaveText(['기본값 (비워 두면 프로그램 기본)', 'fable', 'opus', 'sonnet', '직접 입력…'])
  await expect(dialog.getByLabel('Codex 모델', { exact: true }).locator('option')).toHaveText(['기본값 (비워 두면 프로그램 기본)', 'GPT Fake (gpt-fake)', '직접 입력…'])
  await expect(dialog.getByLabel('agy 모델', { exact: true }).locator('option')).toHaveText(['기본값 (비워 두면 프로그램 기본)', 'Gemini Fake (gemini-fake)', '직접 입력…'])
  await expect(dialog.getByText(/^목록: \d+월 \d+일 \d\d:\d\d · 3개$/)).toBeVisible()
  expect(existsSync(join(root, 'userData', 'agent-models.json'))).toBe(true)
  await dialog.getByRole('button', { name: '모델 목록 새로 받기', exact: true }).click()
  // W65c (24c883f3): Codex and agy sit in the folded 「다른 AI 설정」.
  await dialog.getByText('다른 AI 설정 (Codex, agy)', { exact: true }).click()
  await expect(dialog.getByText(/^목록: \d+월 \d+일 \d\d:\d\d · 1개$/).first()).toBeVisible()

  await model().selectOption('직접 입력')
  await typed().fill('opus --permission-mode')
  await typed().blur()
  await expect(dialog.getByText('모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.')).toBeVisible()
  expect(saved().claudeModel ?? null).toBeNull()
  await typed().fill('  my-model ')
  await typed().blur()
  await expect(typed()).toHaveValue('my-model')
  await effort().selectOption('high')
  await expect.poll(saved).toMatchObject({ claudeModel: 'my-model', claudeEffort: 'high' })
  await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()

  dialog = await open()
  // A saved model the list does not have stays chosen; a listed one is saved as soon as it is picked.
  await expect(model()).toHaveValue('my-model')
  await expect(model().locator('option:checked')).toHaveText('my-model (저장된 값)')
  await expect(typed()).toHaveCount(0)
  await expect(effort()).toHaveValue('high')
  await model().selectOption('opus')
  await expect.poll(saved).toMatchObject({ claudeModel: 'opus' })
  // Emptied again: no argument, the programs' own defaults.
  await model().selectOption('')
  await effort().selectOption('')
  await expect.poll(saved).toMatchObject({ claudeModel: null, claudeEffort: null })
  await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
})
