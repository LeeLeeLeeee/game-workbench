// A minimal game with two experiment histories for the 할 일 deletion dialog.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { agentTargetKey, AUTO_RUN_LIMIT, type AgentTarget } from '../../src/shared/agents'
import type { CheckIssue, DecisionsFile, ManifestFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import { tileDimensions, tileEntries, tilesetCanvas, type TilesetOutput, type TilesetSettings } from '../../src/shared/maker/tileset'
import { newSpec } from '../../src/shared/maker/spec'
import type { TodoView } from '../../src/shared/todo'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { emptyAseprite } from '../fixtures/aseprite'

const APP_DIR = join(__dirname, '..', '..')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const previousAttempts = [
  { state: 'waiting', name: '이전 시도 대기', message: '이전 시도(결과 1)로 돌아갑니다. 할 일에 다시 표시됩니다.' },
  { state: 'rejected', name: '이전 시도 제외', message: '이전 시도(결과 1)로 돌아갑니다. 할 일에서는 숨겨집니다.' }
]

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const dir = (char: string, gameDir = game): string => join(gameDir, 'art', 'make', char)
const list = (): Locator => page.getByRole('complementary', { name: '할 일 목록' })
const group = (name: string): Locator => list().getByRole('region', { name })
// 2026-11-25 (ux-redesign U1): the review screen's 화면 머리 holds the item's name (h1) and its 상태 한 줄 (state · what to do).
const head = (): Locator => page.locator('.review-screen .screen-head')
const title = (): Locator => head().locator('h1')
const stateLine = (): Locator => head().locator('.screen-head-status')
/** The item's review screen is open (the 화면 머리 already shows the name while it loads; its keys work once this is there). */
const opened = (): Promise<void> => expect(page.getByRole('list', { name: '제작 단계' })).toBeVisible()
const decisions = (char: string): DecisionsFile['decisions'] => (JSON.parse(readFileSync(join(dir(char), 'decisions.json'), 'utf8')) as DecisionsFile).decisions

/** Typing ends: keys go to the page again. */
const blur = (): Promise<void> => page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })

type Frames = { heldFrames: FrameRequestCallback[]; releaseFrames: () => void; requestAnimationFrame: typeof requestAnimationFrame }
/** Animation frames wait until released, as in a busy or covered window (the full e2e run). */
const holdFrames = (): Promise<void> => page.evaluate(() => {
  const g = globalThis as unknown as Frames
  const original = g.requestAnimationFrame.bind(g)
  g.heldFrames = []
  g.requestAnimationFrame = (callback) => { g.heldFrames.push(callback); return 0 }
  g.releaseFrames = () => {
    g.requestAnimationFrame = original
    for (const callback of g.heldFrames.splice(0)) callback(performance.now())
  }
})
const releaseFrames = (): Promise<void> => page.evaluate(() => (globalThis as unknown as Frames).releaseFrames())

function holdAgentPreparation(release: string): string {
  const delayedAgent = `${release}.mjs`
  writeFileSync(delayedAgent, `#!/usr/bin/env node
import { existsSync } from 'node:fs'
if (process.argv[2] === '-p' && process.argv[3] === '/permissions') {
  while (!existsSync(${JSON.stringify(release)})) await new Promise(resolve => setTimeout(resolve, 25))
}
await import(${JSON.stringify(pathToFileURL(FAKE).href)})
`, { mode: 0o755 })
  return delayedAgent
}

function picture(): Buffer {
  const png = new PNG({ width: 24, height: 24 })
  for (let y = 2; y < 22; y++) for (let x = 7; x < 13; x++) png.data.set([128, 128, 128, 255], (y * 24 + x) * 4)
  return PNG.sync.write(png)
}

/** status.json as an agent writes it: the step `at` in `state`, the ones before done. */
function status(char: string, at: string, state: StepRecord['state'], updatedAt: string, patch: Partial<StepRecord> = {}, manifestSha256?: string, gameDir = game): string {
  const bytes = readFileSync(join(dir(char, gameDir), 'requests/manifest.json'))
  const manifest = JSON.parse(bytes.toString('utf8')) as ManifestFile
  const index = manifest.steps.findIndex((s) => s.id === at)
  const file: StatusFile = {
    version: 1, char, updatedAt, manifestSha256: manifestSha256 ?? createHash('sha256').update(bytes).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((s, i): [string, StepRecord] => [s.id, {
      state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1, startedAt: updatedAt, endedAt: updatedAt, handled: [], candidates: [], outputs: [], checks: [], message: null,
      ...(i === index ? patch : {})
    }]))
  }
  return JSON.stringify(file, null, 2)
}

/** An item at its last step (05-item) waiting for review, with the files the step leaves. */
function finished(char: string, updatedAt: string, manifestSha256?: string): void {
  mkdirSync(join(dir(char), '04-touch'), { recursive: true })
  writeFileSync(join(dir(char), '04-touch/base.png'), picture())
  writeFileSync(join(dir(char), `${char}.png`), picture())
  writeFileSync(join(dir(char), 'item.json'), JSON.stringify({ size: 24, grip: null }))
  writeFileSync(join(dir(char), `${char}.aseprite`), emptyAseprite())
  writeFileSync(join(dir(char), 'status.json'), status(char, '05-item', 'needs_review', updatedAt, {
    outputs: [{ file: `${char}.png`, label: '아이콘' }, { file: 'item.json', label: '아이템 정보' }],
    checks: [{ id: 'fits', ok: true, detail: '24×24, 1px 여백' }]
  }, manifestSha256))
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-todo-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Todo Test"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 10 }))
  const repo = join(APP_DIR, '..')
  const request = { want: '피격 검사', problem: '', keep: '' }
  for (const { state, name } of previousAttempts) {
    const created = createExperiment(game, { name, kind: 'logic', targetLabel: '피격', scene: 'hit', staging: null, importedFrom: null })
    if (!created.ok) throw new Error(created.message)
    expect(saveRequest(game, repo, created.id, request, null)).toEqual({ ok: true, id: 'a1' })
    if (state === 'rejected') {
      expect(setVerdict(game, repo, created.id, 'a1', { kind: 'reject', reason: '사용 안 함' })).toEqual({ ok: true, id: 'a1' })
    }
    expect(saveRequest(game, repo, created.id, request, 'a1')).toEqual({ ok: true, id: 'a2' })
  }
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'todo-game', path: game, name: 'Todo Test', godotPath: null }],
    godotPath: null,
    last: { gameId: 'todo-game', tab: 'todo', item: null },
    agents: MANUAL_AGENTS
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
    await app.close()
  }
  if (root) rmSync(root, { recursive: true, force: true })
})

test('describes whether the previous experiment attempt returns to the list', async () => {
  for (const { name, message } of previousAttempts) {
    await list().getByRole('button', { name: new RegExp(name) }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '실험 시도 삭제' })
    await expect(dialog.getByText(message, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '취소', exact: true }).click()
  }
})

test('recovers a selected room whose spec could not be read', async () => {
  const char = 'broken_room'
  const target = { kind: 'make', gameId: 'todo-game', char } as const
  const specFile = join(dir(char), 'spec.json')
  mkdirSync(dir(char), { recursive: true })
  writeFileSync(specFile, '{')
  const todo: TodoView = { gameId: target.gameId, items: [{
    key: agentTargetKey(target), target, group: 'review', title: '복구 시험 방', task: '확인 필요', run: null, updatedAt: new Date().toISOString()
  }] }
  // Simulate a row already loaded before spec.json became unreadable.
  await app.evaluate(({ ipcMain, shell, BrowserWindow }, { list, todo }) => {
    ipcMain.removeHandler(list)
    ipcMain.handle(list, () => todo)
    shell.showItemInFolder = (file) => {
      void BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
        `document.body.dataset.revealedSpec = ${JSON.stringify(file)}`
      )
    }
  }, { list: IPC.todoList, todo })
  await page.reload()
  await list().getByRole('button', { name: /복구 시험 방/ }).click()
  await expect(page.getByRole('alert')).toContainText('spec.json을 고쳐 다시 여세요.')
  await page.getByRole('button', { name: 'spec.json 위치 열기', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-revealed-spec', specFile)

  const fixed = newSpec(char, { kind: 'map', map: { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '복구한 방' } }, new Date().toISOString())
  if (!fixed.ok) throw new Error(JSON.stringify(fixed.problems))
  const retry = page.getByRole('button', { name: '다시 열기', exact: true })
  await expect(retry).toBeVisible()
  writeFileSync(specFile, JSON.stringify(fixed.value))
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByRole('main', { name: '결정' }).getByRole('list', { name: '제작 단계' })).toBeVisible()
})
