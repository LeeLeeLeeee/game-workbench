import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, saveCriteria, sendToAgent } from '../../src/main/maker/usecases'
import type { AgentTarget } from '../../src/shared/agents'
import type { ManifestFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const GAME_ID = 'fresh'
const ASSET = 'potion'
const TARGET: AgentTarget = { kind: 'make', gameId: GAME_ID, char: ASSET }

function sendPotion(game: string): void {
  const store = createMakeStore(game)
  const at = new Date().toISOString()
  expect(createAsset(store, ASSET, { kind: 'item', item: { size: 24, held: false } }, at).ok).toBe(true)
  expect(saveCriteria(store, ASSET, {
    description: 'A red potion.',
    palette: { file: null, colors: ['#101010', '#808080'] },
    artStyle: null
  }).ok).toBe(true)
  expect(sendToAgent(store, ASSET, at).ok).toBe(true)
}

function writeFailedDesign(assetDir: string, startedAt: string, reason: string): void {
  const bytes = readFileSync(join(assetDir, 'requests', 'manifest.json'))
  const manifest = JSON.parse(bytes.toString('utf8')) as ManifestFile
  const endedAt = new Date().toISOString()
  const pending: StepRecord = {
    state: 'pending', attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [],
    candidates: [], checks: [], message: null
  }
  const failed: StepRecord = { ...pending, state: 'failed', failureCount: 2, startedAt, endedAt, message: reason }
  const status: StatusFile = {
    version: 1,
    char: ASSET,
    manifestSha256: createHash('sha256').update(bytes).digest('hex'),
    updatedAt: endedAt,
    steps: Object.fromEntries(manifest.steps.map(({ id }) => [id, id === '01-design' ? failed : pending]))
  }
  writeFileSync(join(assetDir, 'status.json'), JSON.stringify(status))
}

test('에셋 한 장 distinguishes a run without progress from a design failure and offers retry only for a mapped model', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-maker-failure-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const script = join(root, 'agent-script.json')
  const gate = join(root, 'finish-run')
  const config: AppConfig = {
    games: [{ id: GAME_ID, path: game, name: 'Fresh', godotPath: null }],
    godotPath: null, last: { gameId: GAME_ID, tab: 'assets', item: null },
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, agyPath: FAKE, claudeModel: 'sonnet', autoContinue: false, notify: false }
  }
  const env: Record<string, string> = { WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: script }
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL' && !(key in env)) env[key] = value
  }
  mkdirSync(game)
  mkdirSync(userData)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Fresh"\n')
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  writeFileSync(script, '[]')
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    sendPotion(game)
    app = await electron.launch({ args: ['.'], cwd: APP_DIR, env })
    const page = await app.firstWindow()
    const catalog = await page.evaluate(() => window.wb.agentModelsRefresh())
    expect(catalog.lists.claude.models.map(({ value }) => value)).toEqual(['fable', 'opus', 'sonnet'])
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${ASSET}"]`).click()
    const review = page.getByRole('region', { name: '에셋 한 장' })
    const head = review.locator('.screen-head')
    const status = head.locator('.screen-head-status')
    const run = head.getByRole('button', { name: '실행', exact: true })
    const handoff = page.getByRole('region', { name: '에이전트 실행', exact: true })
    const lastRun = handoff.locator('.handoff-result')
    await run.click()

    await expect(status).toContainText('멈춤 · 다시 그리지 않았습니다 · 실행을 눌러 다음 단계를 시작하세요')
    await expect(lastRun).toContainText('진행 없음')
    await expect(run).toBeEnabled()

    writeFileSync(script, JSON.stringify([{ wait: gate }]))
    await run.click()
    const getRun = () => page.evaluate(target => window.wb.agentRunGet(target), TARGET)
    await expect.poll(getRun).toMatchObject({ state: 'running' })
    const active = await getRun()
    if (active === null) throw new Error('The second run ended before the test recorded its failure')
    const reason = '디자인 후보에서 물약의 윤곽을 찾을 수 없습니다.'
    writeFailedDesign(join(game, 'art', 'make', ASSET), active.startedAt, reason)
    writeFileSync(gate, '')

    await expect(status).toContainText(reason)
    await expect(lastRun).toContainText('단계 실패')
    await expect(lastRun).toContainText(reason)
    await expect(lastRun).not.toContainText('진행 없음')

    const stronger = review.getByRole('button', { name: /^센 모델로 한 번 더/ })
    const openSettings = page.getByRole('button', { name: '게임 설정', exact: true })
    const settings = page.getByRole('dialog')
    const tab = settings.getByRole('group', { name: '설정 탭' }).getByRole('button', { name: '에이전트', exact: true })
    const model = settings.getByLabel('Claude Code 모델', { exact: true })
    const closeSettings = settings.getByRole('button', { name: '닫기', exact: true }).last()

    await expect(stronger).toHaveText('센 모델로 한 번 더 (opus)')
    await expect(stronger).toBeVisible()

    await openSettings.click()
    await tab.click()
    await settings.locator('summary:visible').filter({ hasText: /^자세히$/ }).click()
    await model.selectOption('fable')
    await expect.poll(() => page.evaluate(async () => (await window.wb.getAgentSettings()).settings.claudeModel)).toBe('fable')
    await closeSettings.click()
    await expect(status).toContainText(reason)
    await expect(handoff).toContainText('모델 fable')
    await expect(stronger).toHaveCount(0)
  } finally {
    if (app) {
      await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
      await app.close()
    }
    rmSync(root, { recursive: true, force: true })
  }
})
