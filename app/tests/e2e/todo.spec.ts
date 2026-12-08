// 할 일 (2026-11-14) with a fake agent (tests/unit/fixtures/agents/fake-agent.mjs) as both CLIs: no real claude / codex.
// The game is minimal so the list holds only the items made here.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { AUTO_RUN_LIMIT, type AgentTarget } from '../../src/shared/agents'
import type { CheckIssue, DecisionsFile, ManifestFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import { tileDimensions, tileEntries, tilesetCanvas, type TilesetOutput, type TilesetSettings } from '../../src/shared/maker/tileset'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'
import { emptyAseprite } from '../fixtures/aseprite'

const APP_DIR = join(__dirname, '..', '..')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const dir = (char: string, gameDir = game): string => join(gameDir, 'art', 'make', char)
const scriptFile = (): string => join(root, 'agent-script.json')
const argsFile = (): string => join(root, 'agent-args.json')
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

function script(steps: unknown[]): void {
  rmSync(argsFile(), { force: true })
  writeFileSync(scriptFile(), JSON.stringify(steps))
}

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

async function makeItem(char: string, gameId = 'todo-game'): Promise<void> {
  const result = await page.evaluate(async ({ name, gameId }) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const created = await wb.makerCreate(gameId, name, { kind: 'item', item: { size: 24, held: false } })
    if (!created.ok) return created
    const view = await wb.makerGet(gameId, name)
    if (view === null) throw new Error('아이템을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria(gameId, name, { ...view.spec.criteria, description: 'A red potion.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend(gameId, name)
  }, { name: char, gameId })
  expect(result.ok).toBe(true)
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
  chmodSync(FAKE, 0o755)
  root = mkdtempSync(join(tmpdir(), 'wb-todo-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Todo Test"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 10 }))
  for (const id of ['other-game', 'batch-game', 'batch-refresh-game', 'batch-next-game', 'batch-opening-game']) {
    const fixture = join(root, id)
    mkdirSync(fixture)
    cpSync(join(game, 'project.godot'), join(fixture, 'project.godot'))
    cpSync(join(game, '.workbench'), join(fixture, '.workbench'), { recursive: true })
  }
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [
      { id: 'todo-game', path: game, name: 'Todo Test', godotPath: null },
      { id: 'other-game', path: join(root, 'other-game'), name: 'Other Game', godotPath: null },
      { id: 'batch-game', path: join(root, 'batch-game'), name: 'Batch Game', godotPath: null },
      { id: 'batch-refresh-game', path: join(root, 'batch-refresh-game'), name: 'Batch Refresh Game', godotPath: null },
      { id: 'batch-next-game', path: join(root, 'batch-next-game'), name: 'Batch Next Game', godotPath: null },
      { id: 'batch-opening-game', path: join(root, 'batch-opening-game'), name: 'Batch Opening Game', godotPath: null }
    ],
    godotPath: null,
    last: { gameId: 'todo-game', tab: 'assets', item: null },
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, autoContinue: false, notify: false }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  script([])
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: scriptFile(), FAKE_AGENT_ARGS: argsFile() } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  for (const char of ['alpha_item', 'beta_item', 'gamma_item', 'delta_item', 'epsilon_item']) await makeItem(char)
  // A: two design candidates (oldest), B: a pixel picture to confirm, C: a failed design.
  const png = picture()
  mkdirSync(join(dir('alpha_item'), '01-design'), { recursive: true })
  // Three candidates with their dry-run notes, as a real design step leaves them (tools/make/steps/01-design.md).
  for (const n of [1, 2, 3]) {
    writeFileSync(join(dir('alpha_item'), `01-design/design-v${n}.png`), png)
    writeFileSync(join(dir('alpha_item'), `01-design/design-v${n}.preview.json`), JSON.stringify({ version: 1, ok: n !== 3, height: n === 3 ? 18 : 24, targetHeight: 24, block: [6, 6], fits: n !== 3,
      problems: n === 3 ? ['키가 18px로 줄어 기준 키에 모자랍니다.', '가장자리에 반투명 칸이 많아 외곽선이 흐려집니다.'] : [] }))
  }
  writeFileSync(join(dir('alpha_item'), 'status.json'), status('alpha_item', '01-design', 'needs_review', '2026-11-14T01:00:00.000Z', { candidates: ['01-design/design-v1.png', '01-design/design-v2.png', '01-design/design-v3.png'] }))
  mkdirSync(join(dir('beta_item'), '04-touch'), { recursive: true })
  writeFileSync(join(dir('beta_item'), '04-touch/base.png'), png)
  writeFileSync(join(dir('beta_item'), 'status.json'), status('beta_item', '04-touch', 'needs_review', '2026-11-14T02:00:00.000Z', {
    outputs: [{ file: '04-touch/base.png', label: '픽셀 그림' }], checks: [{ id: 'fits', ok: true, detail: '24×24' }]
  }))
  // C's two tries failed their dry run, so the agent listed no candidate (G-069: the night's quarter-view tileset).
  mkdirSync(join(dir('gamma_item'), '01-design'), { recursive: true })
  for (const n of [1, 2]) {
    writeFileSync(join(dir('gamma_item'), `01-design/design-v${n}.png`), png)
    writeFileSync(join(dir('gamma_item'), `01-design/design-v${n}.preview.json`), JSON.stringify({ version: 1, ok: false, height: null, targetHeight: null, block: [4.24, 4.26], fits: true,
      problems: ['견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다.'] }))
  }
  writeFileSync(join(dir('gamma_item'), 'status.json'), status('gamma_item', '01-design', 'failed', '2026-11-14T03:00:00.000Z', { message: '후보를 만들지 못했습니다.' }))

  // Seed the review items before enabling auto-continue so their requests cannot consume the test's agent script.
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: true, notify: false })
  }, FAKE)
})

test.afterAll(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
    await app.close()
  }
  if (root) rmSync(root, { recursive: true, force: true })
})

test('describes whether the previous experiment attempt returns to the list', async () => {
  const repo = join(APP_DIR, '..')
  const request = { want: '피격 검사', problem: '', keep: '' }
  for (const [state, message] of [
    ['waiting', '이전 시도(결과 1)가 목록에 다시 나타납니다'],
    ['rejected', '이전 시도(결과 1)로 돌아갑니다. 할 일 목록에는 나오지 않습니다.']
  ]) {
    const name = `이전 시도 ${state}`
    const created = createExperiment(game, { name, kind: 'logic', targetLabel: '피격', scene: 'hit', staging: null, importedFrom: null })
    if (!created.ok) throw new Error(created.message)
    expect(saveRequest(game, repo, created.id, request, null).ok).toBe(true)
    if (state === 'rejected') expect(setVerdict(game, repo, created.id, 'a1', { kind: 'reject', reason: '사용 안 함' }).ok).toBe(true)
    expect(saveRequest(game, repo, created.id, request, 'a1').ok).toBe(true)
    await list().getByRole('button', { name: new RegExp(name) }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '실험 시도 삭제' })
    await expect(dialog.getByText(message, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '취소', exact: true }).click()
  }
})
