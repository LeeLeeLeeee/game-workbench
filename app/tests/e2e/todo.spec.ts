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

test('할 일 lists what I decide, what agents do and what stopped, with the top-bar count', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await expect(group('내가 확인할 것')).toContainText('alpha_item')
  await expect(group('내가 확인할 것')).toContainText('beta_item')
  await expect(group('멈춘 것')).toContainText('gamma_item')
  // A stopped line says why, then what to do.
  await expect(group('멈춘 것')).toContainText('디자인 실패: 후보를 만들지 못했습니다 · 이유를 보고 다시 요청하세요')
  await expect(group('에이전트가 작업 중').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByLabel('내가 확인할 것 2건')).toHaveText('2')
  // The latest review opens first. Select alpha to check its candidate layout.
  await expect(title()).toHaveText('beta_item')
  await group('내가 확인할 것').getByRole('button', { name: /alpha_item/ }).click()
  await expect(title()).toHaveText('alpha_item')
  // Picking a candidate: the 상태 한 줄 says what to do and its keys (U1 review); no white button on the candidates.
  await expect(stateLine()).toHaveText('다음 · 후보 하나 고르기 (1–3)')
  // 1100×800 (U1 review): three candidates stay side by side, each picture tall enough to judge; notes are one line.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
  const pictures = page.locator('.mk-candidate .mk-img-stage')
  await expect(pictures).toHaveCount(3)
  await expect.poll(async () => Math.min(...await pictures.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))).toBeGreaterThan(300)
  const tops = await pictures.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  expect(new Set(tops).size).toBe(1)
  await expect(page.locator('.mk-candidate').nth(2)).toContainText('키가 18px로 줄어')
  // Its warnings are read in full: not cut sideways or below, inside the window (U1 review).
  const warnings = page.locator('.mk-candidate').nth(2).locator('.mk-preview-problem')
  await expect(warnings).toHaveCount(2)
  for (const warning of await warnings.all()) {
    await expect(warning).toBeInViewport({ ratio: 1 })
    expect(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('candidates-1100x800.png') })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 928))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1440)
  await expect(page.getByRole('list', { name: '제작 단계' })).toContainText('디자인')
  // No big 에이전트에게 전달 box here: at most the one-line run strip.
  await expect(page.locator('.agent-handoff:not(.compact)')).toHaveCount(0)
})

test('keys in the ? help stay in it: 1, R and Enter decide nothing; closing gives the focus back', async () => {
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  // alpha: its candidates are picked with 1/2 on the screen behind the help.
  await expect(title()).toContainText('alpha_item')
  await helpButton.click()
  await help.getByRole('button', { name: '도움말 닫기', exact: true }).focus()
  await page.keyboard.press('1')
  await page.keyboard.press('r')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(helpButton).toBeFocused()
  // The full guide opens at the review screen's topic (그림 만들기), not the list's (U1 review).
  await helpButton.click()
  await help.getByRole('button', { name: '전체 가이드 열기', exact: true }).click()
  const guide = page.getByRole('dialog', { name: '사용자 가이드' })
  await expect(guide.getByRole('navigation', { name: '가이드 목차' }).getByRole('button', { name: /그림 만들기/ })).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
  await helpButton.click()
  await expect(help).toHaveCount(0)
  // Opened with the pointer the focus stays on "?": 1 and R still decide nothing while the help is open (U1 review).
  await helpButton.click()
  await expect(help).toBeVisible()
  await expect(helpButton).toBeFocused()
  await page.keyboard.press('1')
  await page.keyboard.press('r')
  await page.waitForTimeout(300)
  expect(decisions('alpha_item')).toHaveLength(0)
  await expect(page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox')).not.toBeFocused()
  await helpButton.click()
  await expect(help).toHaveCount(0)
  // Opened from the keyboard the focus goes into the help.
  await helpButton.focus()
  await page.keyboard.press('Enter')
  await expect(help.getByRole('button', { name: '도움말 닫기', exact: true })).toBeFocused()
  await page.keyboard.press('1')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(helpButton).toBeFocused()
  expect(decisions('alpha_item')).toHaveLength(0)
  // beta: Enter confirms it. Enter on 도움말 닫기 closes the help; the next Enters stay on "?" (U0 review P1).
  await group('내가 확인할 것').getByRole('button', { name: /beta_item/ }).click()
  await expect(title()).toContainText('beta_item')
  await opened()
  await helpButton.click()
  await help.getByRole('button', { name: '도움말 닫기', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(help).toHaveCount(0)
  await expect(helpButton).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(help).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(help).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(decisions('alpha_item')).toHaveLength(0)
  expect(decisions('beta_item')).toHaveLength(0)
  // 다시 요청 with a reason written: R typed in the help does not send it (U0 review).
  await page.keyboard.press('r')
  const why = page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox')
  await expect(why).toBeFocused()
  await why.fill('보내지 않을 이유')
  await helpButton.click()
  await expect(helpButton).toBeFocused()
  await page.keyboard.press('r')
  await help.getByRole('button', { name: '도움말 닫기', exact: true }).focus()
  await page.keyboard.press('r')
  await page.waitForTimeout(300)
  expect(decisions('beta_item')).toHaveLength(0)
  await expect(why).toHaveValue('보내지 않을 이유')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  // Opened from the keyboard (the focus goes into the help), Esc closes it right away and gives the focus back.
  await helpButton.focus()
  await page.keyboard.press('Enter')
  await expect(help).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(helpButton).toBeFocused()
  await why.fill('')
  await group('내가 확인할 것').getByRole('button', { name: /alpha_item/ }).click()
  await expect(title()).toContainText('alpha_item')
  await opened()
})

test('a decision starts the agent and keeps the item selected; keys 1/2, Enter and R, never while typing', async () => {
  const go = join(root, 'go-alpha')
  script([
    { out: { type: 'system', subtype: 'init', model: 'fake' } },
    { write: [join(dir('alpha_item'), 'status.json'), status('alpha_item', '02-pixel', 'running', new Date().toISOString(), {}, undefined).replace('"handled": []', '"handled": ["d1"]')] },
    { wait: go },
    { write: [join(dir('alpha_item'), 'status.json'), status('alpha_item', '04-touch', 'needs_review', new Date(Date.now() + 60_000).toISOString(), {
      outputs: [{ file: '04-touch/base.png', label: '픽셀 그림' }], checks: [{ id: 'fits', ok: true, detail: '24×24' }]
    }).replace('"handled": []', '"handled": ["d1"]')] },
    { out: { type: 'result', subtype: 'success', is_error: false, result: '확인 지점에서 멈췄습니다.', permission_denials: [{ tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'rm -rf /tmp/x' } }] } }
  ])
  mkdirSync(join(dir('alpha_item'), '04-touch'), { recursive: true })
  writeFileSync(join(dir('alpha_item'), '04-touch/base.png'), picture())
  await expect(title()).toHaveText('alpha_item')
  await opened()
  await page.keyboard.press('2')
  await expect.poll(() => decisions('alpha_item').at(-1)).toMatchObject({ step: '01-design', kind: 'pick', choice: '01-design/design-v2.png' })
  // 자동 이어서 실행: the default agent started on alpha with the RUNBOOK instruction.
  await expect.poll(() => existsSync(argsFile())).toBe(true)
  expect((JSON.parse(readFileSync(argsFile(), 'utf8')) as { args: string[] }).args[1]).toContain(JSON.stringify(dir('alpha_item')))
  await expect(group('에이전트가 작업 중')).toContainText('alpha_item')
  await expect(page.getByText('에이전트 1건 작업 중')).toBeVisible()
  await expect(title()).toHaveText('alpha_item')
  await group('내가 확인할 것').getByRole('button', { name: /beta_item/ }).click()
  await expect(title()).toHaveText('beta_item')
  await expect(stateLine()).toHaveText('내 차례 · 픽셀 그림을 확인하고 확정하거나 다시 요청하세요')
  await opened()
  await expect(head().getByRole('button', { name: 'beta_item 확정하고 이어서 실행', exact: true })).toBeEnabled()

  // R puts the cursor in 다시 요청 (the side panel's foot); typing there (R, Enter) is text, not a decision.
  await page.keyboard.press('r')
  const reason = page.getByLabel('고칠 점', { exact: true })
  await expect(reason).toBeFocused()
  await reason.pressSequentially('R2 ')
  await reason.press('Enter')
  await expect(reason).toHaveValue('R2 \n')
  expect(decisions('beta_item')).toHaveLength(0)
  await blur()
  script([{ out: { type: 'system', subtype: 'init', model: 'fake' } }, { wait: join(root, 'never') }])
  await page.keyboard.press('Enter')
  await expect.poll(() => decisions('beta_item').at(-1)).toMatchObject({ step: '04-touch', kind: 'confirm' })
  await expect(group('에이전트가 작업 중')).toContainText('beta_item')
  await expect(page.getByText('에이전트 2건 작업 중')).toBeVisible()
  const quitWarning = await app.evaluate(({ app, dialog }) => {
    const show = dialog.showMessageBoxSync
    let warning: unknown
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      warning = args.at(-1)
      return 0
    }
    try {
      app.quit()
      return warning
    } finally { dialog.showMessageBoxSync = show }
  })
  expect(quitWarning).toMatchObject({
    message: '에이전트가 작업 중입니다.', detail: expect.stringContaining('2건'),
    buttons: ['계속 작업', '앱 종료'], defaultId: 0
  })
  await expect(page.getByText('에이전트 2건 작업 중')).toBeVisible()
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.agentRunStop({ kind: 'make', gameId: 'todo-game', char: 'beta_item' })
  })

  // alpha's run ends with a refused tool after writing its new review: the review is mine, the refusal only a note.
  writeFileSync(go, '')
  await expect.poll(() => page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const log = await wb.agentRunLog({ kind: 'make', gameId: 'todo-game', char: 'alpha_item' })
    return log?.lines.map(({ text }) => text)
  })).toEqual(expect.arrayContaining([
    '권한 없음: Bash: rm -rf /tmp/x',
    '종료: 성공 (코드 0)'
  ]))
  const review = group('내가 확인할 것').getByRole('button', { name: /alpha_item/ })
  await expect(review).toBeVisible()
  await expect(review).not.toContainText('허용되지 않아 건너뛴 명령')
  await expect(group('멈춘 것')).not.toContainText('alpha_item')
})

test('a failed design shows the tries its check kept off the candidates, each with 검사에 떨어짐 and why (G-069)', async ({}, testInfo) => {
  await group('멈춘 것').getByRole('button', { name: /gamma_item/ }).click()
  await expect(title()).toContainText('gamma_item')
  await opened()
  const tries = page.locator('.mk-candidate')
  await expect(tries).toHaveCount(2)
  for (const [i, one] of (await tries.all()).entries()) {
    await expect(one.getByRole('img', { name: `떨어진 후보 ${i + 1}`, exact: true })).toBeVisible()
    await expect(one.getByText('검사에 떨어짐', { exact: true })).toBeVisible()
    await expect(one.getByText('견본 면에 빈 칸이 있거나 마름모 밖에 색이 있습니다.', { exact: true })).toBeVisible()
  }
  await expect(page.getByText('아직 결과가 없습니다', { exact: true })).toHaveCount(0)
  // No candidates can be picked. Write a reason in the side panel to ask for the design again.
  await expect(page.getByRole('button', { name: /^후보 \d+로/ })).toHaveCount(0)
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo.getByRole('button', { name: /^다시 요청(?: R)?$/ })).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('failed-design-tries.png') })
})

test('with 자동 이어서 실행 off, a decision waits for 실행', async () => {
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: false, notify: false })
  }, FAKE)
  rmSync(argsFile(), { force: true })
  await group('멈춘 것').getByRole('button', { name: /gamma_item/ }).click()
  await expect(title()).toContainText('gamma_item')
  await opened()
  // R puts the cursor in the reason at once, not on a later frame: a late frame must not pull the cursor back after
  // the user left the field, or the next R is typed into it instead of sending (failed 2 of 4 full runs).
  await holdFrames()
  await page.keyboard.press('r')
  const reason = page.getByLabel('고칠 점', { exact: true })
  await expect(reason).toBeFocused()
  await reason.fill('더 둥근 병으로')
  await blur()
  await releaseFrames()
  await expect(reason).not.toBeFocused()
  await page.keyboard.press('r')
  await expect.poll(() => decisions('gamma_item').at(-1)).toMatchObject({ step: '01-design', kind: 'redo', reason: '더 둥근 병으로' })
  await page.waitForTimeout(500)
  expect(existsSync(argsFile())).toBe(false)
  await expect(group('실행 기다림')).toContainText('gamma_item')
  await expect(group('멈춘 것')).not.toContainText('gamma_item')
  // 다시 요청 stays on the asset (G-103): its 실행 is the next thing to press, not another item's decision.
  await expect(title()).toHaveText('gamma_item')
  await expect(head().getByRole('button', { name: '실행', exact: true })).toBeVisible()
})

test('확정하고 게임에 넣기 registers the asset; when it cannot, the reason stays on screen', async () => {
  // epsilon: a record from another request, so its last confirm cannot be recorded and the asset is not put in the game.
  finished('epsilon_item', '2026-11-14T04:00:00.000Z', '0'.repeat(64))
  finished('delta_item', '2026-11-14T05:00:00.000Z')
  await makeItem('next_item')
  finished('next_item', '2026-11-14T05:01:00.000Z')
  const assetRole = page.getByRole('dialog', { name: '에셋 역할 고르기' })
  await group('내가 확인할 것').getByRole('button', { name: /epsilon_item/ }).click()
  await expect(title()).toContainText('epsilon_item')
  await opened()
  await page.getByRole('button', { name: 'epsilon_item 확정하고 게임에 넣기', exact: true }).click()
  await assetRole.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '확정했지만 게임에 넣지 못했습니다' })).toBeVisible()
  await expect(title()).toContainText('epsilon_item')
  expect(existsSync(join(game, 'assets/characters/epsilon_item'))).toBe(false)
  // The confirm is recorded: no agent is needed, 게임에 넣기 can be pressed again (it stays refused for this record).
  await expect(stateLine()).toContainText('게임에 넣기를 다시 누르세요')
  await expect(group('멈춘 것')).toContainText('epsilon_item')
  await head().getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '확정했지만 게임에 넣지 못했습니다' })).toBeVisible()

  await group('내가 확인할 것').getByRole('button', { name: /delta_item/ }).click()
  await expect(title()).toContainText('delta_item')
  await opened()
  await head().getByRole('button', { name: 'delta_item 확정하고 게임에 넣기', exact: true }).click()
  await assetRole.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect.poll(() => existsSync(join(game, 'assets/characters/delta_item/delta_item.png'))).toBe(true)
  await expect(list()).not.toContainText('delta_item')
  await expect(stateLine()).toHaveText('게임에 넣었습니다', { timeout: 3000 })
  await expect(title()).toHaveText('delta_item')
  const picture = page.getByRole('img', { name: '등록한 에셋 그림' })
  await expect(picture).toBeVisible()
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => {
    const drawing = img.getBoundingClientRect()
    const workspace = img.closest('.todo-receipt-picture')!.getBoundingClientRect()
    const main = img.closest('main')!.getBoundingClientRect()
    return {
      fillsWorkspace: workspace.height > main.height * 0.8 && workspace.width > main.width * 0.8,
      enlarged: drawing.width > img.naturalWidth,
      wholePixels: drawing.width % img.naturalWidth === 0 && drawing.height / img.naturalHeight === drawing.width / img.naturalWidth,
      centered: Math.abs(drawing.left + drawing.width / 2 - (workspace.left + workspace.width / 2)) < 1 &&
        Math.abs(drawing.top + drawing.height / 2 - (workspace.top + workspace.height / 2)) < 2,
      rendering: getComputedStyle(img).imageRendering
    }
  })).toEqual({ fillsWorkspace: true, enlarged: true, wholePixels: true, centered: true, rendering: 'pixelated' })
  await expect(head().getByRole('button', { name: '에셋에서 보기' })).toBeVisible()
  await expect(head().getByRole('button', { name: '첫 동작 요청' })).toHaveCount(0)
  await head().getByRole('button', { name: '다음 내 차례', exact: true }).click()
  await expect(title()).toHaveText('next_item')
  await expect(stateLine()).toContainText('내 차례')
  rmSync(dir('next_item'), { force: true, recursive: true })
})

test('one asset\'s animation requests fold into one row that opens to decide them one by one', async () => {
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: false, notify: false })
  }, FAKE)
  const hero = join(game, 'assets/characters/hero')
  mkdirSync(hero, { recursive: true })
  const png = new PNG({ width: 4, height: 4 })
  png.data.set([128, 128, 128, 255], 5 * 4)
  writeFileSync(join(hero, 'base.png'), PNG.sync.write(png))
  // The list names the asset as the user does (G-064), not by its folder.
  writeFileSync(join(hero, 'asset.json'), JSON.stringify({ version: 1, displayName: '용사', motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
  for (const motion of ['walk', 'jump']) {
    const made = await page.evaluate(async (name) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      return wb.animationCreate('todo-game', 'hero', { motion: name, sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
    }, motion)
    expect(made.ok).toBe(true)
    if (motion === 'walk') {
      await expect(group('실행 기다림').getByRole('button', { name: /^실행 기다림 용사 · 걷기 \(walk\)/ })).toBeVisible()
    }
  }
  const folded = group('실행 기다림').getByRole('button', { name: /용사 · 새 동작 2개/ })
  await expect(folded).toHaveAttribute('aria-expanded', 'false')
  await expect(folded.locator('.todo-chip')).toHaveText('실행 기다림')
  await folded.click()
  await expect(folded).toHaveAttribute('aria-expanded', 'true')
  await expect(title()).toHaveText(/^용사 · (걷기 \(walk\)|jump)$/)
  await expect(stateLine()).toHaveText('실행 기다림 · 실행 전입니다 · 실행하세요')
  await group('실행 기다림').getByRole('button', { name: /^실행 기다림 걷기 \(walk\)/ }).click()
  await expect(title()).toHaveText('용사 · 걷기 (walk)')
  await group('실행 기다림').getByRole('button', { name: /^실행 기다림 jump/ }).click()
  await expect(title()).toHaveText('용사 · jump')
  await expect(stateLine()).toHaveText('실행 기다림 · 실행 전입니다 · 실행하세요')
  // A request to run shows the one-line run strip, not the big box.
  await expect(page.locator('.review-screen .agent-handoff.compact')).toBeVisible()
  await expect(page.locator('.review-screen .agent-handoff:not(.compact)')).toHaveCount(0)
  const jump = group('실행 기다림').getByRole('button', { name: /^실행 기다림 jump/ })
  const original = await jump.getAttribute('data-key')
  await page.getByLabel('고칠 점', { exact: true }).fill('착지 자세를 낮춰 주세요.')
  await page.getByRole('complementary', { name: '옆 패널' }).getByRole('button', { name: /^다시 요청(?: R)?$/ }).click()
  await expect(title()).toHaveText('용사 · jump')
  await expect(head()).toContainText('2번째 요청')
  const selectedJump = jump.and(page.locator('[aria-current="true"]'))
  await expect(selectedJump).toBeVisible()
  await expect(selectedJump).not.toHaveAttribute('data-key', original!)
})

// T7 review P2-6, P3-2: the item picked before leaves the list; 다시 요청 on the item shown stays on that item.
test('다시 요청 stays on the item it was sent from, also when the one picked before has left the list', async () => {
  for (const [n, char] of ['zeta_item', 'eta_item', 'theta_item'].entries()) {
    await makeItem(char)
    mkdirSync(join(dir(char), '04-touch'), { recursive: true })
    writeFileSync(join(dir(char), '04-touch/base.png'), picture())
    writeFileSync(join(dir(char), 'status.json'), status(char, '04-touch', 'needs_review', `2026-11-13T0${n}:00:00.000Z`, {
      outputs: [{ file: '04-touch/base.png', label: '픽셀 그림' }], checks: [{ id: 'fits', ok: true, detail: '24×24' }]
    }))
  }
  await group('내가 확인할 것').getByRole('button', { name: /theta_item/ }).click()
  await expect(title()).toHaveText('theta_item')
  // theta leaves the list (its folder goes); the screen shows another item to review.
  rmSync(dir('theta_item'), { recursive: true, force: true })
  await expect(list()).not.toContainText('theta_item')
  await expect(title()).not.toHaveText('theta_item')
  await opened()
  const shown = (await title().textContent()) ?? ''
  // A newer result arriving does not take the screen (Wave 27 D1): the title and the named confirm button stay.
  const confirmShown = head().getByRole('button', { name: new RegExp(`^${shown} 확정`) })
  await expect(confirmShown).toBeVisible()
  const confirmName = await confirmShown.getAttribute('aria-label')
  await makeItem('iota_item')
  mkdirSync(join(dir('iota_item'), '04-touch'), { recursive: true })
  writeFileSync(join(dir('iota_item'), '04-touch/base.png'), picture())
  writeFileSync(join(dir('iota_item'), 'status.json'), status('iota_item', '04-touch', 'needs_review', '2026-12-01T00:00:00.000Z', {
    outputs: [{ file: '04-touch/base.png', label: '픽셀 그림' }], checks: [{ id: 'fits', ok: true, detail: '24×24' }]
  }))
  await expect(group('내가 확인할 것')).toContainText('iota_item')
  await expect(title()).toHaveText(shown)
  await expect(head().getByRole('button', { name: confirmName ?? '', exact: true })).toBeVisible()
  // The list's help says where 다시 요청 stays.
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('에셋 제작 항목에서 후보를 고르거나 확정하거나 다시 요청하면 그 항목에 머뭅니다')
  await page.keyboard.press('Escape')
  await blur()
  await page.keyboard.press('r')
  const reason = page.getByLabel('고칠 점', { exact: true })
  await reason.fill('조금 더 밝게')
  await blur()
  await page.keyboard.press('r')
  await expect.poll(() => decisions(shown).at(-1)).toMatchObject({ kind: 'redo', reason: '조금 더 밝게' })
  // The list has read the request (the item left 내가 확인할 것) and the screen is still on it.
  await expect(group('내가 확인할 것')).not.toContainText(shown)
  await expect(title()).toHaveText(shown)
  rmSync(dir('iota_item'), { recursive: true, force: true })
})

// U2-2 (G-073): a failed 재질 경계 check says which colours it read as which material, in which tiles (U-format issues).
test('a failed tileset finish shows the colours its material check misread, per tile and on the tile under the pointer', async ({}, testInfo) => {
  const settings: TilesetSettings = { tileSize: 32, view: 'side', layout: 16, upper: { source: 'words', description: '회색 바위' }, lower: { source: 'words', description: '어두운 갱도' } }
  const result = await page.evaluate(async (tileset) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const created = await wb.makerCreate('todo-game', 'iota_tiles', { kind: 'tileset', tileset })
    if (!created.ok) return created
    const view = await wb.makerGet('todo-game', 'iota_tiles')
    if (view === null) throw new Error('타일셋을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria('todo-game', 'iota_tiles', { ...view.spec.criteria, description: 'Rock over a mine floor.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend('todo-game', 'iota_tiles')
  }, settings)
  expect(result.ok).toBe(true)
  const char = 'iota_tiles'
  const waiting = group('실행 기다림').getByRole('button', { name: /iota_tiles/ })
  await expect(waiting).toContainText('실행 전입니다')
  await expect(group('멈춘 것')).not.toContainText(char)
  // The settings as saved (the game's view and tile size can differ from what was asked).
  const saved = (JSON.parse(readFileSync(join(dir(char), 'spec.json'), 'utf8')) as { tileset: TilesetSettings }).tileset
  const [w, h] = tileDimensions(saved)
  const [iw, ih] = tilesetCanvas(saved)
  mkdirSync(join(dir(char), '05-tileset/review'), { recursive: true })
  writeFileSync(join(dir(char), 'tiles.png'), PNG.sync.write(new PNG({ width: w * 8, height: h * 2 })))
  writeFileSync(join(dir(char), '05-tileset/review/island.png'), PNG.sync.write(new PNG({ width: iw, height: ih })))
  const output: TilesetOutput = { version: 1, layout: saved.layout, view: saved.view, tileSize: saved.tileSize, tileWidth: w, tileHeight: h, columns: 8, tiles: tileEntries(saved), pairs: 24, mismatches: [] }
  writeFileSync(join(dir(char), 'tileset.json'), JSON.stringify(output))
  // The night's mine_tiles: rock shadows (#2a1e17, #35302f) read as the lower material; five more colours fold.
  const issues: CheckIssue[] = [{ tile: 4, color: '#35302f', material: 'lower' }, { tile: 7, color: '#35302f', material: 'lower' }, { tile: 4, color: '#2a1e17', material: 'lower' },
    ...['#111111', '#222222', '#333333', '#444444', '#555555'].map((color): CheckIssue => ({ tile: 9, color, material: 'lower' }))]
  writeFileSync(join(dir(char), 'status.json'), status(char, '05-tileset', 'failed', '2026-11-14T06:00:00.000Z', {
    message: '모서리·변 재질 검사에 떨어졌습니다.',
    outputs: [{ file: 'tiles.png', label: '타일 모음' }, { file: 'tileset.json', label: '연결 검사' }, { file: '05-tileset/review/island.png', label: '검토 섬' }],
    checks: [{ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5, 8, 10', issues }, { id: 'neighbours', ok: true, detail: '이웃 24쌍 중 경계가 다른 0쌍' }]
  }))
  await group('멈춘 것').getByRole('button', { name: /iota_tiles/ }).click()
  await expect(waiting).toHaveCount(0)
  await expect(title()).toHaveText('iota_tiles')
  const finish = page.getByRole('region', { name: '타일셋 마무리', exact: true })
  const where = finish.getByRole('region', { name: '검사에 걸린 곳', exact: true })
  await expect(finish).toContainText('모든 이웃 타일의 경계가 이어집니다.')
  await expect(where).toContainText('타일 모서리·변 재질에 걸린 곳:')
  await expect(where.getByRole('listitem').first()).toHaveText('#35302f · 아래 재질로 읽힘 · 타일 5, 8')
  await expect(where.getByText('#2a1e17 · 아래 재질로 읽힘 · 타일 5', { exact: true })).toBeVisible()
  await expect(where.getByText('나머지 2가지', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('tileset-masks-colours.png') })
  await finish.getByRole('button', { name: '타일 모음', exact: true }).click()
  await finish.getByLabel('타일 모음과 수정 표시', { exact: true }).getByRole('button', { name: '타일 5, 가로 0 세로 1', exact: true }).hover()
  await expect(finish.getByLabel('타일 연결 값', { exact: true })).toContainText('검사에 걸린 색: #35302f 아래 재질로 읽힘, #2a1e17 아래 재질로 읽힘')
  // At the smallest window the line under the sheet may wrap; what is below it stays put between tiles (U2 review P3-3).
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 720))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
  const sheet = finish.getByLabel('타일 모음과 수정 표시', { exact: true })
  const below = finish.getByText('수정 표시 없음', { exact: true })
  const tops: number[] = []
  for (const name of ['타일 1, 가로 0 세로 0', '타일 10, 가로 1 세로 2', '타일 5, 가로 0 세로 1', '타일 1, 가로 0 세로 0']) {
    await sheet.getByRole('button', { name, exact: true }).hover()
    await expect(finish.getByLabel('타일 연결 값', { exact: true })).toContainText(name.split(',')[0])
    tops.push(Math.round((await below.boundingBox())!.y))
  }
  await expect(finish.getByLabel('타일 연결 값', { exact: true })).not.toContainText('검사에 걸린')
  expect(new Set(tops).size, tops.join(', ')).toBe(1)
  // An old check without issues adds nothing: its detail is the reason, as before.
  writeFileSync(join(dir(char), 'status.json'), status(char, '05-tileset', 'failed', '2026-11-14T06:01:00.000Z', {
    message: '모서리·변 재질 검사에 떨어졌습니다.',
    outputs: [{ file: 'tiles.png', label: '타일 모음' }, { file: 'tileset.json', label: '연결 검사' }, { file: '05-tileset/review/island.png', label: '검토 섬' }],
    checks: [{ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5, 8, 10' }]
  }))
  await expect(where).toHaveCount(0)
  await expect(finish.getByLabel('타일 연결 값', { exact: true })).not.toContainText('검사에 걸린')
})

test('retries an Aseprite tool failure with the current touch files from Todo', async () => {
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: false, notify: false })
  }, FAKE)
  const char = 'touch_retry_item'
  await makeItem(char)
  const touch = join(dir(char), '04-touch')
  mkdirSync(touch, { recursive: true })
  const edited = emptyAseprite()
  writeFileSync(join(touch, 'base.aseprite'), edited)
  writeFileSync(join(dir(char), 'status.json'), status(char, '04-touch', 'failed', '2026-12-01T00:00:00Z', {
    cause: 'tool', message: 'Aseprite에서 내보내기에 실패했습니다.'
  }))

  await expect(group('멈춘 것').locator('.todo-chip').getByText('막힘', { exact: true })).toBeVisible()
  await expect(group('멈춘 것')).toContainText('Aseprite에서 내보내기에 실패했습니다.')
  await group('멈춘 것').getByRole('button', { name: /touch_retry_item/ }).click()
  await opened()
  await page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('button', { name: '현재 손질 파일로 재시도', exact: true }).click()
  await expect.poll(() => decisions(char)).toMatchObject([{ step: '04-touch', kind: 'redo', resumeTouch: true }])
  expect(readFileSync(join(touch, 'base.aseprite'))).toEqual(edited)
})

test('can retry the current touch work with a note after a tool failure', async () => {
  const char = 'touch_restart_item'
  await makeItem(char)
  writeFileSync(join(dir(char), 'status.json'), status(char, '04-touch', 'failed', '2026-12-01T00:00:00Z', {
    cause: 'tool', message: 'Aseprite에서 내보내기에 실패했습니다.'
  }))
  await group('멈춘 것').getByRole('button', { name: /touch_restart_item/ }).click()
  await opened()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  const retry = redo.getByRole('button', { name: '현재 손질 파일로 재시도', exact: true })
  await expect(retry).toBeEnabled()
  await expect(redo).toContainText('현재 손질 파일을 이어서 검사합니다.')
  await redo.getByRole('textbox').fill('내보내기 설정을 다시 확인해 주세요.')
  await retry.click()
  await expect.poll(() => decisions(char)).toMatchObject([{
    step: '04-touch', kind: 'redo', reason: '내보내기 설정을 다시 확인해 주세요.', resumeTouch: true
  }])
})

test('opens the same deletion menu by keyboard and right click, then focuses the next visible row', async () => {
  const first = 'delete_first'
  const next = 'delete_next'
  await makeItem(first)
  await makeItem(next)
  const row = list().getByRole('button', { name: new RegExp(first) })
  const nextRow = list().getByRole('button', { name: new RegExp(next) })
  const more = row.locator('..').getByRole('button', { name: '더 보기', exact: true })
  await row.focus()
  await expect(more).toHaveCSS('opacity', '1')
  await more.press('Enter')
  const remove = page.getByRole('menuitem', { name: '삭제', exact: true })
  await expect(remove).toBeFocused()
  await remove.press('Escape')
  await expect(more).toBeFocused()
  await row.click({ button: 'right' })
  await remove.click()
  const dialog = page.getByRole('dialog', { name: '에셋 삭제' })
  await expect(dialog).toContainText(first)
  await dialog.getByRole('button', { name: '휴지통으로 이동' }).click()
  await expect(row).toHaveCount(0)
  await expect(nextRow).toBeFocused()
  expect(existsSync(dir(first))).toBe(false)
  expect(existsSync(dir(next))).toBe(true)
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

test('uses a single neutral chip for a bundle with both working and queued requests', async () => {
  script([{ wait: join(root, 'keep-mixed-bundle-working') }])
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: true, notify: false })
  }, FAKE)
  const targets: AgentTarget[] = []
  try {
    for (let i = 0; i < AUTO_RUN_LIMIT + 2; i++) {
      const result = await page.evaluate(async (motion) => {
        const { wb } = globalThis as unknown as { wb: WorkbenchApi }
        return wb.animationCreate('todo-game', 'hero', { motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
      }, `mix_${i}`)
      if (!result.ok) throw new Error(result.message)
      targets.push({ kind: 'animation', gameId: 'todo-game', asset: 'hero', id: result.id })
    }
    const notices = await page.evaluate(async () => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      const jobs = (await wb.animationList('todo-game', 'hero')).filter(({ spec }) => spec.motion.startsWith('mix_'))
      return Object.fromEntries(jobs.map(({ spec, message }) => [spec.motion, message]))
    })
    expect(notices.mix_0).toBe('요청을 저장했습니다.')
    expect(notices[`mix_${AUTO_RUN_LIMIT}`]).toBe('요청을 저장했습니다. 앞 작업이 끝나면 시작합니다.')
    const bundle = group('에이전트가 작업 중').getByRole('button', { name: new RegExp(`용사 · 새 동작 ${targets.length}개`) })
    await expect(bundle.locator('.todo-chip')).toHaveText('여러 상태')
    await bundle.click()
    await expect(group('에이전트가 작업 중').locator('.todo-row.child .todo-chip')).toHaveText([
      ...Array.from({ length: AUTO_RUN_LIMIT }, () => '작업 중'), '대기 · 이 게임에서 1번째 · 전체 1번째', '대기 · 이 게임에서 2번째 · 전체 2번째'
    ])
  } finally {
    for (const target of targets.reverse()) {
      await page.evaluate(async (target) => {
        const { wb } = globalThis as unknown as { wb: WorkbenchApi }
        await wb.agentRunStop(target)
      }, target)
    }
  }
})

test('counts running agents in other games without counting their queued requests', async () => {
  const other = join(root, 'other-game', 'assets', 'characters')
  mkdirSync(other, { recursive: true })
  cpSync(join(game, 'assets', 'characters', 'hero'), join(other, 'hero'), { recursive: true })
  script([{ wait: join(root, 'keep-other-game-working') }])
  const ids: string[] = []
  try {
    for (let i = 0; i <= AUTO_RUN_LIMIT; i++) {
      const result = await page.evaluate(async (motion) => {
        const { wb } = globalThis as unknown as { wb: WorkbenchApi }
        return wb.animationCreate('other-game', 'hero', { motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
      }, `other_${i}`)
      if (!result.ok) throw new Error(result.message)
      ids.push(result.id)
      expect(result.autoRun?.state).toBe(i === AUTO_RUN_LIMIT ? 'queued' : 'started')
    }
    await expect(page.locator('.topbar-actions').getByRole('status')).toHaveText(`다른 게임에서 에이전트 ${AUTO_RUN_LIMIT}건 작업 중`)
  } finally {
    for (const id of ids.reverse()) {
      await page.evaluate(async (id) => {
        const { wb } = globalThis as unknown as { wb: WorkbenchApi }
        await wb.agentRunStop({ kind: 'animation', gameId: 'other-game', asset: 'hero', id })
      }, id)
    }
  }
  await expect(page.locator('.topbar-actions').getByRole('status')).toHaveCount(0)
})

test('reads another game on opening the chooser and follows external changes after switching', async () => {
  const picker = page.getByRole('combobox', { name: '게임', exact: true })
  const option = (name: string) => page.getByRole('listbox', { name: '게임' }).getByRole('option', { name: new RegExp(name) })
  await picker.click()
  await expect(option('Other Game')).not.toContainText('확인할 것')
  await picker.press('Escape')

  const folder = join(root, 'other-game', 'art', 'make', 'alpha_item')
  cpSync(dir('alpha_item'), folder, { recursive: true })
  rmSync(join(folder, 'decisions.json'), { force: true })
  const file = join(folder, 'status.json')
  const candidates = ['01-design/design-v1.png', '01-design/design-v2.png', '01-design/design-v3.png']
  writeFileSync(file, status('alpha_item', '01-design', 'needs_review', new Date().toISOString(), { candidates }))

  await picker.press('ArrowDown')
  await expect(option('Other Game')).toContainText('확인할 것 1')
  await option('Other Game').click()
  await expect(picker).toHaveValue('Other Game · 확인할 것 1')
  await expect(group('내가 확인할 것')).toContainText('alpha_item')

  writeFileSync(file, status('alpha_item', '01-design', 'failed', new Date().toISOString(), { message: '후보를 만들지 못했습니다.' }))
  await expect(group('멈춘 것')).toContainText('alpha_item')
  await expect(picker).toHaveValue('Other Game')

  await picker.click()
  await option('Todo Test').click()
  await expect(picker).toHaveValue(/^Todo Test/)
  await expect(group('멈춘 것')).not.toContainText('alpha_item')
})

test('retries and partially accepts a batch of first runs across all three task kinds', async () => {
  const gameId = 'batch-game'
  const batchGame = join(root, gameId)
  const hero = join(batchGame, 'assets/characters/hero')
  mkdirSync(hero, { recursive: true })
  for (const file of ['asset.json', 'base.png']) cpSync(join(game, 'assets/characters/hero', file), join(hero, file))
  const release = join(root, 'release-mixed-first-runs')
  script([{ wait: release }])
  await page.evaluate(fake => window.wb.saveAgentSettings({
    defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: false, notify: false
  }), FAKE)
  try {
    await makeItem('batch_item', gameId)
    const motionIds: string[] = []
    for (const motion of ['batch_one', 'batch_two', 'batch_three']) {
      const made = await page.evaluate(({ gameId, motion }) => window.wb.animationCreate(gameId, 'hero', {
        motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: true, route: 'sheet',
        direction: '기준 방향', brief: '제자리 동작'
      }), { gameId, motion })
      if (!made.ok) throw new Error(made.message)
      motionIds.push(made.id)
    }
    const name = '묶음 실행 피격 검사'
    const experiment = createExperiment(batchGame, { name, kind: 'logic', targetLabel: '피격', scene: 'hit', staging: null, importedFrom: null })
    if (!experiment.ok) throw new Error(experiment.message)
    expect(saveRequest(batchGame, join(APP_DIR, '..'), experiment.id, { want: name, problem: '', keep: '' }, null).ok).toBe(true)

    await page.getByRole('combobox', { name: '게임', exact: true }).click()
    await page.getByRole('option', { name: /^Batch Game/ }).click()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1100, height: 960 }))
    await expect(list()).toHaveCSS('width', '200px')
    const idle = group('실행 기다림')
    const folded = idle.getByRole('button', { name: /용사 · 새 동작 3개/ })
    await expect(folded).toHaveAttribute('aria-expanded', 'false')
    const batch = idle.getByRole('button', { name: '실행 기다림 5건 모두 실행' })
    await expect(batch).toBeEnabled()
    const action = idle.locator('.run-batch-action')
    const status = action.getByRole('status')
    const height = () => action.evaluate(element => element.getBoundingClientRect().height)
    const rowTop = () => folded.evaluate(element => element.getBoundingClientRect().top)
    const beforeHeight = await height()
    const beforeTop = await rowTop()

    const jobs = await page.evaluate(gameId => window.wb.animationList(gameId, 'hero'), gameId)
    const obsolete = join(batchGame, jobs.find(job => job.spec.id === motionIds[2])!.dir, 'superseded.json')
    await app.evaluate(({ ipcMain }, { channel, obsolete }) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, game: string, targets: AgentTarget[]) => unknown
      const handler = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)
      if (!handler) throw new Error('Missing batch IPC handler')
      ipcMain.removeHandler(channel)
      let refuse = true
      ipcMain.handle(channel, (event, game, targets: AgentTarget[]) => {
        if (refuse) {
          refuse = false
          return handler(event, game, [])
        }
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler)
        // The list still shows this request when it is replaced just before the real handler runs.
        process.getBuiltinModule('node:fs')!.writeFileSync(obsolete, '{}')
        return handler(event, game, targets)
      })
    }, { channel: IPC.agentRunEnqueue, obsolete })

    await batch.click()
    await expect(status).toHaveText('실행을 기다리는 새 요청이 없습니다.')
    const buttonBox = (await batch.boundingBox())!
    expect((await status.boundingBox())!.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height)
    await expect(batch).toBeEnabled()
    expect(await rowTop()).toBe(beforeTop)
    await batch.click()
    const partial = '4건 넣음 · 1건은 이미 실행됐거나 바뀌어 뺐습니다'
    await expect(status).toHaveText(partial)
    await expect(status).toHaveAttribute('title', partial)
    await expect(idle.getByRole('heading')).toHaveText('실행 기다림 0')
    await expect(idle.getByRole('button', { name: /모두 실행/ })).toHaveCount(0)
    expect(await height()).toBe(beforeHeight)

    const active = group('에이전트가 작업 중')
    await active.getByRole('button', { name: /용사 · 새 동작 2개/ }).click()
    await expect(active.locator('.todo-chip', { hasText: /^작업 중$/ })).toHaveCount(4) // Three rows plus the bundle.
    const waiting = active.getByRole('button', { name: new RegExp(name) })
    await expect(waiting).toContainText('대기 · 이 게임에서 1번째 · 전체 1번째')
    await waiting.click()
    await expect(page.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: '대기 취소' }).click()
    await expect(idle.getByRole('button', { name: new RegExp(name) })).toBeVisible()
  } finally {
    writeFileSync(release, '')
  }
})

test('keeps the batch disabled until the refreshed list shows only one candidate', async () => {
  const gameId = 'batch-refresh-game'
  const agentRelease = join(root, 'release-first-run-after-refresh')
  script([{ wait: agentRelease }])
  await page.evaluate(fake => window.wb.saveAgentSettings({
    defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: false, notify: false
  }), FAKE)
  await makeItem('start_item', gameId)
  await makeItem('remaining_item', gameId)
  await page.getByRole('combobox', { name: '게임', exact: true }).click()
  await page.getByRole('option', { name: /^Batch Refresh Game/ }).click()
  const idle = group('실행 기다림')
  const batch = idle.getByRole('button', { name: '실행 기다림 2건 모두 실행' })
  await expect(batch).toBeEnabled()

  const marker = join(root, 'batch-todo-read-started')
  const release = 'release-batch-todo-read'
  await app.evaluate(({ ipcMain }, { enqueue, todoList, marker, release }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Parameters<Electron.IpcMain['handle']>[1]> })._invokeHandlers
    const enqueueHandler = handlers.get(enqueue)
    const listHandler = handlers.get(todoList)
    if (!enqueueHandler || !listHandler) throw new Error('Missing batch or to-do IPC handler')
    let hold = false
    const gate = new Promise<void>((resolve) => ipcMain.once(release, () => {
      ipcMain.removeHandler(todoList)
      ipcMain.handle(todoList, listHandler)
      resolve()
    }))
    ipcMain.removeHandler(todoList)
    ipcMain.handle(todoList, async (event, gameId: string) => {
      if (hold) {
        process.getBuiltinModule('node:fs')!.writeFileSync(marker, '')
        await gate
      }
      return listHandler(event, gameId)
    })
    ipcMain.removeHandler(enqueue)
    ipcMain.handle(enqueue, (event, gameId: string, targets: AgentTarget[]) => {
      ipcMain.removeHandler(enqueue)
      ipcMain.handle(enqueue, enqueueHandler)
      hold = true
      return enqueueHandler(event, gameId, targets.slice(0, 1))
    })
  }, { enqueue: IPC.agentRunEnqueue, todoList: IPC.todoList, marker, release })

  const releaseRead = () => app.evaluate(({ ipcMain }, event) => { ipcMain.emit(event) }, release)
  try {
    await batch.click()
    await expect(idle.getByRole('status')).toContainText('1건 넣음')
    await expect.poll(() => existsSync(marker)).toBe(true)
    await expect(batch).toBeDisabled({ timeout: 2_000 })
    await releaseRead()
    await expect(idle.getByRole('heading')).toHaveText('실행 기다림 1')
    await expect(idle.getByRole('button', { name: /모두 실행/ })).toHaveCount(0)
    await expect(idle.getByRole('status')).toContainText('1건 넣음')
  } finally {
    await releaseRead()
    writeFileSync(agentRelease, '')
  }
})


test('runs picked and confirmed maker continuations in order from Todo', async () => {
  const gameId = 'batch-next-game'
  const gameDir = join(root, gameId)
  const release = join(root, 'release-maker-continuations')
  const releasePreparation = join(root, 'release-maker-agent-preparation')
  // Let the detail screen refresh while the real start is still checking permissions.
  const delayedAgent = holdAgentPreparation(releasePreparation)
  script([{ wait: release }])
  await page.evaluate(({ fake, delayedAgent }) => window.wb.saveAgentSettings({
    defaultAgent: 'agy', agyPath: delayedAgent, claudePath: fake, codexPath: fake, autoContinue: false, notify: false
  }), { fake: FAKE, delayedAgent })

  const target = (char: string): AgentTarget => ({ kind: 'make', gameId, char })
  const blockers = ['blocker_one', 'blocker_two', 'blocker_three'].map(target)
  try {
    for (const blocker of blockers) {
      if (blocker.kind !== 'make') throw new Error('Expected make target')
      await makeItem(blocker.char, gameId)
      expect((await page.evaluate(target => window.wb.agentRunStart(target, 'claude'), blocker)).ok).toBe(true)
    }
    for (const [char, step, file, at] of [
      ['picked_item', '01-design', '01-design/design-v1.png', '2026-11-14T04:00:00.000Z'],
      ['confirmed_item', '04-touch', '04-touch/base.png', '2026-11-14T05:00:00.000Z']
    ] as const) {
      await makeItem(char, gameId)
      const folder = dir(char, gameDir)
      mkdirSync(join(folder, step), { recursive: true })
      writeFileSync(join(folder, file), picture())
      const patch = step === '01-design' ? { candidates: [file] }
        : { outputs: [{ file, label: '픽셀 그림' }], checks: [{ id: 'fits', ok: true, detail: '24×24' }] }
      const data = JSON.parse(status(char, step, 'needs_review', at, patch, undefined, gameDir)) as StatusFile
      for (const record of Object.values(data.steps)) {
        if (record.state === 'pending') {
          record.startedAt = null
          record.endedAt = null
        }
      }
      writeFileSync(join(folder, 'status.json'), JSON.stringify(data))
      const saved = await page.evaluate(({ gameId, char, step, file }) => step === '01-design'
        ? window.wb.makerPick(gameId, char, step, file)
        : window.wb.makerConfirm(gameId, char, step), { gameId, char, step, file })
      expect(saved.ok).toBe(true)
    }

    await page.getByRole('combobox', { name: '게임', exact: true }).click()
    await page.getByRole('option', { name: /^Batch Next Game/ }).click()
    const idle = group('실행 기다림')
    await expect(idle.getByRole('button', { name: /picked_item/ })).toBeVisible()
    await expect(idle.getByRole('button', { name: /confirmed_item/ })).toBeVisible()
    await idle.getByRole('button', { name: '실행 기다림 2건 모두 실행' }).click()

    const active = group('에이전트가 작업 중')
    const picked = active.getByRole('button', { name: /picked_item/ })
    const confirmed = active.getByRole('button', { name: /confirmed_item/ })
    await expect(picked).toContainText('대기 · 이 게임에서 1번째 · 전체 1번째')
    await expect(confirmed).toContainText('대기 · 이 게임에서 2번째 · 전체 2번째')
    await picked.click()
    await opened()
    await expect(title()).toHaveText('picked_item')
    await expect(stateLine()).toContainText('대기')
    const run = page.getByRole('button', { name: '실행', exact: true })
    await expect(run).toHaveCount(0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
    await expect(page.getByRole('button', { name: '대기 취소' })).toBeVisible()
    const belowQueue = page.locator('.review-side .review-fold > summary')
    const top = () => belowQueue.evaluate(el => el.getBoundingClientRect().top)
    const queuedTop = await top()

    expect((await page.evaluate(target => window.wb.agentRunStop(target), blockers[0])).ok).toBe(true)
    await expect.poll(() => page.evaluate(target => window.wb.agentWaiting(target), target('picked_item'))).toBe('starting')
    await expect(confirmed).toContainText('대기 · 이 게임에서 1번째 · 전체 1번째')
    await expect(page.getByText('에이전트 실행을 준비하고 있습니다.', { exact: true })).toBeVisible({ timeout: 2_000 })
    await expect(run).toHaveCount(0)
    expect(await top()).toBe(queuedTop)

    writeFileSync(releasePreparation, '')
    await expect.poll(() => page.evaluate(target => window.wb.agentRunGet(target), target('picked_item'))).toMatchObject({ state: 'running' })
    await expect(picked).toContainText('작업 중')
    expect((await page.evaluate(target => window.wb.agentRunStop(target), blockers[1])).ok).toBe(true)
    await expect.poll(() => page.evaluate(target => window.wb.agentRunGet(target), target('confirmed_item'))).toMatchObject({ state: 'running' })
    await expect(confirmed).toContainText('작업 중')
  } finally {
    writeFileSync(releasePreparation, '')
    writeFileSync(release, '')
  }
})

test('reserves the maker action while the first waiting reply is held', async () => {
  const gameId = 'batch-opening-game'
  const char = 'opening_item'
  const releasePreparation = join(root, 'release-opening-agent-preparation')
  const delayedAgent = holdAgentPreparation(releasePreparation)
  const releaseAgent = join(root, 'release-opening-agent')
  script([{ wait: releaseAgent }])
  await page.evaluate(({ fake, delayedAgent }) => window.wb.saveAgentSettings({
    defaultAgent: 'agy', agyPath: delayedAgent, claudePath: fake, codexPath: fake, autoContinue: false, notify: false
  }), { fake: FAKE, delayedAgent })
  await makeItem(char, gameId)
  const target: AgentTarget = { kind: 'make', gameId, char }

  const marker = join(root, 'opening-waiting-read-started')
  const release = 'release-opening-waiting-read'
  const releaseRead = () => app.evaluate(({ ipcMain }, event) => { ipcMain.emit(event) }, release)
  try {
    expect((await page.evaluate(target => window.wb.agentRunEnqueue(target.gameId, [target]), target)).ok).toBe(true)
    expect(await page.evaluate(target => window.wb.agentWaiting(target), target)).toBe('starting')
    await app.evaluate(({ ipcMain }, { channel, gameId, char, marker, release }) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Parameters<Electron.IpcMain['handle']>[1]> })._invokeHandlers
      const handler = handlers.get(channel)
      if (!handler) throw new Error('Missing agent waiting IPC handler')
      const gate = new Promise<void>(resolve => ipcMain.once(release, () => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler)
        resolve()
      }))
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (event, target: AgentTarget) => {
        if (target.kind === 'make' && target.gameId === gameId && target.char === char) {
          process.getBuiltinModule('node:fs')!.writeFileSync(marker, '')
          await gate
        }
        return handler(event, target)
      })
    }, { channel: IPC.agentWaiting, gameId, char, marker, release })

    await page.getByRole('combobox', { name: '게임', exact: true }).click()
    await page.getByRole('option', { name: /^Batch Opening Game/ }).click()
    await list().getByRole('button', { name: new RegExp(char) }).click()
    await opened()
    await expect(title()).toHaveText(char)
    await expect.poll(() => existsSync(marker)).toBe(true)
    const run = page.getByRole('button', { name: '실행', exact: true })
    await expect(run).toHaveCount(0, { timeout: 500 })
    await expect(page.getByText('실행 상태를 읽고 있습니다.', { exact: true })).toBeVisible()
    const belowQueue = page.locator('.review-side .review-fold > summary')
    const top = () => belowQueue.evaluate(el => el.getBoundingClientRect().top)
    const readingTop = await top()

    await releaseRead()
    await expect(page.getByText('에이전트 실행을 준비하고 있습니다.', { exact: true })).toBeVisible()
    await expect(run).toHaveCount(0)
    await expect(page.getByRole('button', { name: '멈추기' })).toBeEnabled()
    expect(await top()).toBe(readingTop)
  } finally {
    await releaseRead()
    writeFileSync(releasePreparation, '')
    writeFileSync(releaseAgent, '')
  }
})
