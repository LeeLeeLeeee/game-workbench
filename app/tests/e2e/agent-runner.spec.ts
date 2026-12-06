// 실행 in the app (agent runner) with fake-agent.mjs configured for all CLI paths. The fake writes status.json like /make would.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { ManifestFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const EXAMPLE = join(REPO, 'examples', 'sprite-lab')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const CHAR = 'probe_potion'

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page
let closed = false

const charDir = (): string => join(game, 'art', 'make', CHAR)
const scriptFile = (): string => join(root, 'agent-script.json')
const argsFile = (): string => join(root, 'agent-args.json')
const handoff = (): Locator => page.getByRole('region', { name: '에이전트 실행', exact: true })
/** 실행, the 화면 머리's 주 버튼 when it is next (2026-11-25); the agent to run with is chosen in the side panel's handoff. */
const runButton = (): Locator => page.locator('.review-screen .screen-head').getByRole('button', { name: '실행', exact: true })
// 2026-11-25 (ux-redesign U2): 에셋 한 장 is the review screen: what to do in its 상태 한 줄, the run in its side panel.
const nextTask = (): Locator => page.getByRole('region', { name: '에셋 한 장' })
const designRow = (): Locator => page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^1 디자인/ })
/** A card in 에셋 목록: `make:<char>` (에셋 한 장) or `registered:<name>` (its player). */
const openCard = (card: string): Promise<void> => page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="${card}"]`).click()

function script(steps: unknown[]): void {
  rmSync(argsFile(), { force: true })
  writeFileSync(scriptFile(), JSON.stringify(steps))
}

/** status.json as the agent writes it: every step of the saved manifest, one of them in `state`. */
function status(state: Partial<StepRecord> & Pick<StepRecord, 'state'>): string {
  const manifestBytes = readFileSync(join(charDir(), 'requests', 'manifest.json'))
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as ManifestFile
  const empty: StepRecord = { state: 'pending', attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [], candidates: [], checks: [], message: null }
  const file: StatusFile = {
    version: 1, char: CHAR, manifestSha256: createHash('sha256').update(manifestBytes).digest('hex'), updatedAt: new Date().toISOString(),
    steps: Object.fromEntries(manifest.steps.map((s, i) => [s.id, i === 0 ? { ...empty, startedAt: new Date().toISOString(), ...state } : { ...empty }]))
  }
  return JSON.stringify(file, null, 2)
}

const init = { out: { type: 'system', subtype: 'init', model: 'fake-model' } }
const bash = (command: string) => ({ out: { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${command.length}`, name: 'Bash', input: { command } }] } } })

async function sendPotion(char: string): Promise<void> {
  const sent = await page.evaluate(async (char) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const created = await wb.makerCreate('sprite-lab', char, { kind: 'item', item: { size: 24, held: false } })
    if (!created.ok) return created
    const view = await wb.makerGet('sprite-lab', char)
    if (view === null) throw new Error('아이템을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria('sprite-lab', char, { ...view.spec.criteria, description: 'A red potion.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend('sprite-lab', char)
  }, char)
  expect(sent.ok).toBe(true)
}

test.beforeAll(async () => {
  chmodSync(FAKE, 0o755)
  root = mkdtempSync(join(tmpdir(), 'wb-agent-runner-'))
  game = join(root, 'sprite-lab')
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
  script([])
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: scriptFile(), FAKE_AGENT_ARGS: argsFile() } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The watcher scans the copied game after launch: wait until it reports a change in art/make, before and after
  // the new asset folder exists, so the screen follows the fake agent's status.json.
  await page.evaluate(() => {
    const g = globalThis as unknown as { wb: WorkbenchApi; makerChanges: number }
    g.makerChanges = 0
    g.wb.onChanged((e) => { if (e.scope === 'maker') g.makerChanges++ })
  })
  const changes = (): Promise<number> => page.evaluate(() => (globalThis as unknown as { makerChanges: number }).makerChanges)
  const touch = async (file: string): Promise<number> => {
    writeFileSync(file, readFileSync(file))
    return changes()
  }
  const existing = join(game, 'art', 'make', 'bat_cave', 'decisions.json')
  await expect.poll(() => touch(existing), { timeout: 60_000, intervals: [500] }).toBeGreaterThan(0)
  await sendPotion(CHAR)
  await page.waitForTimeout(600) // the debounced events of the writes above
  const seen = await changes()
  await expect.poll(() => touch(join(charDir(), 'requests', 'manifest.json')), { timeout: 30_000, intervals: [500] }).toBeGreaterThan(seen)
  const png = new PNG({ width: 8, height: 8 })
  png.data.fill(200)
  mkdirSync(join(charDir(), '01-design'), { recursive: true })
  writeFileSync(join(charDir(), '01-design', 'design-v1.png'), PNG.sync.write(png))
})

async function quitApp(): Promise<void> {
  if (!app || closed) return
  // Choose 앱 종료 in the native confirmation if an agent is still running.
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
  await app.close()
  closed = true
}

test.afterAll(async () => {
  await quitApp()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('제작: 실행 starts the default agent, follows status.json while it works, and shows how it ended', async () => {
  const showLongActivity = join(root, 'long-activity')
  const longActivity = '디자인 견본의 색과 실루엣을 나란히 비교하고 있습니다. '.repeat(5).trim()
  const go = join(root, 'go-1')
  const statusFile = join(charDir(), 'status.json')
  script([
    init,
    bash(`tools/agent/run python3 tools/make/status.py prepare ${charDir()}`),
    { write: [statusFile, status({ state: 'running' })] },
    { wait: showLongActivity },
    { out: { type: 'assistant', message: { content: [{ type: 'text', text: longActivity }] } } },
    { wait: go },
    { out: { type: 'assistant', message: { content: [{ type: 'text', text: '디자인 견본을 만들었습니다.' }] } } },
    { write: [statusFile, status({ state: 'needs_review', endedAt: new Date().toISOString(), candidates: ['01-design/design-v1.png'] })] },
    { out: { type: 'result', subtype: 'success', is_error: false, result: '확인 지점에서 **멈췄습니다**. `status.py` 확인을 마쳤습니다.', permission_denials: [] } }
  ])
  await openCard(`make:${CHAR}`)
  await expect(nextTask().locator('.screen-head-status')).toContainText('실행 기다림 · 실행을 눌러 다음 단계를 시작하세요')
  const destination = handoff().locator('.handoff-destination')
  await expect(destination).toContainText('자동 실행 꺼짐')
  await expect(destination.getByRole('combobox', { name: '실행할 에이전트' })).toHaveValue('claude')
  await expect(handoff().getByRole('button', { name: 'Codex 명령 복사' })).toBeHidden()
  const sidePanel = page.locator('.side-panel').filter({ has: handoff() })
  await expect(sidePanel).toHaveCSS('width', '360px')
  const manual = handoff().getByText('직접 실행하기', { exact: true })
  await manual.click()
  const details = handoff().getByText('상세 보기', { exact: true })
  await details.click()
  await expect(handoff().getByRole('button', { name: 'Codex 명령 복사' })).toBeVisible()
  for (const section of [sidePanel, handoff().locator('.handoff-details')]) {
    const { scrollWidth, clientWidth } = await section.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }))
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
  }
  await details.click()
  await manual.click()

  await runButton().click()
  const state = handoff().getByRole('status', { name: '에이전트 실행 상태' })
  await expect(state).toContainText('Claude Code 작업 중')
  await expect(state).toContainText('단계 확인')
  await expect(state).toContainText('디자인 · 1분 미만')
  const activity = state.locator('.handoff-activity')
  const stop = state.getByRole('button', { name: '멈추기', exact: true })
  const initialActivity = await activity.boundingBox()
  const initialStop = await stop.boundingBox()
  writeFileSync(showLongActivity, '')
  await expect(activity).toHaveText(`에이전트: ${longActivity}`)
  expect((await activity.boundingBox())?.height).toBe(initialActivity?.height)
  expect((await stop.boundingBox())?.y).toBe(initialStop?.y)
  const note = page.locator('.mk-working-note')
  await expect(note).toContainText('다른 에셋을 작업해도 됩니다.')
  await note.getByRole('button', { name: '알림 켜기' }).click()
  await expect(note).toContainText('끝나면 할 일에 올라오고 알림이 뜹니다.')
  await expect(note.getByRole('button', { name: '알림 켜기' })).toBeHidden()
  await expect(designRow()).toContainText('작업 중')
  await expect(nextTask()).toContainText('에이전트가 디자인을 만들고 있습니다')

  // The same arguments the runner builds from the launch: headless, refused unless allowed, writes only the asset folder.
  await expect.poll(() => existsSync(argsFile())).toBe(true)
  const { args, cwd, scope } = JSON.parse(readFileSync(argsFile(), 'utf8')) as { args: string[]; cwd: string; scope: string }
  expect(cwd).toBe(REPO)
  expect(JSON.parse(scope)).toEqual({ dirs: [charDir()] })
  expect(args.slice(0, 2)).toEqual(['-p', expect.stringContaining(JSON.stringify(charDir()))])
  expect(args).toEqual(expect.arrayContaining(['--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', `Edit(/${charDir()}/**)`, 'Bash(tools/agent/run python3 tools/make/status.py *)', '--add-dir', charDir()]))
  expect(args.filter((a) => a.startsWith('Bash(')).every((a) => a.startsWith('Bash(tools/agent/run '))).toBe(true)
  expect(args).not.toContain('--dangerously-skip-permissions')

  // 화면을 떠났다 돌아와도: the run is kept in main.
  await page.getByRole('region', { name: '에셋 한 장' }).locator('.screen-head').getByRole('button', { name: '에셋', exact: true }).click()
  await openCard(`make:${CHAR}`)
  await expect(handoff().getByRole('status', { name: '에이전트 실행 상태' })).toContainText('Claude Code 작업 중')

  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.getByRole('dialog')
  await settings.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
  const remove = settings.getByRole('button', { name: '게임 목록에서 빼기', exact: true })
  await expect(remove).toBeDisabled()
  await expect(remove).toHaveAccessibleDescription(new RegExp(CHAR))
  await expect(page.evaluate(() => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return wb.removeGame('sprite-lab')
  })).rejects.toThrow(/멈추거나 끝날 때까지 기다린/)

  writeFileSync(go, '')
  await expect(remove).toBeEnabled()
  await settings.getByRole('button', { name: '닫기', exact: true }).last().click()
  await expect(designRow()).toContainText('내 차례')
  await expect(handoff()).toContainText('지난 실행')
  const result = handoff().locator('.handoff-result')
  await expect(result.getByText('끝남', { exact: true })).toBeVisible()
  await expect(result.getByText('제작 결과가 준비됐습니다 · 확인하세요')).toBeVisible()
  const report = result.locator('.handoff-report')
  await expect(report).toBeHidden()
  await result.getByText('자세히', { exact: true }).click()
  await expect(report).toBeVisible()
  await expect(report).toHaveText('확인 지점에서 멈췄습니다. status.py 확인을 마쳤습니다.')
  // The run is done and the next step is the person's: 실행 beside the agent's choice is outlined, so the screen has at
  // most one white button and it is in the 화면 머리 (remeasure 29, U2-9).
  await expect(handoff().getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await expect(handoff().getByRole('button', { name: '실행', exact: true })).not.toHaveClass(/btn-primary/)
  const whites = page.locator('.review-screen .btn-primary')
  expect(await whites.count()).toBeLessThanOrEqual(1)
  for (const white of await whites.all()) expect(await white.evaluate((el) => el.closest('.screen-head') !== null)).toBe(true)
  const logButton = handoff().getByRole('button', { name: '작업 기록 보기' })
  await logButton.click()
  await expect(logButton).toHaveAttribute('aria-pressed', 'true')
  // (2026-11-17) The log floats in its own panel over the screen; it still sits inside this handoff.
  const panel = handoff().getByRole('dialog', { name: '에이전트 작업 기록' })
  const log = panel.getByRole('list', { name: '작업 기록' })
  await expect(log).toContainText(`명령 실행: tools/agent/run python3 tools/make/status.py prepare ${charDir()}`)
  await expect(log).toContainText(`에이전트: ${longActivity}`)
  await expect(log).toContainText('에이전트: 디자인 견본을 만들었습니다.')
  await expect(log).toContainText('종료: 성공 (코드 0)')
  // Its close button is the same as toggling the log off, and the next tests use the screen under it.
  await panel.getByRole('button', { name: '에이전트 작업 기록 닫기' }).click()
  await expect(panel).toHaveCount(0)
  await expect(logButton).toHaveAttribute('aria-pressed', 'false')
})

test('제작: 멈추기 stops the agent, and a step it left running is shown as cut off', async () => {
  // A picked candidate is the agent's turn again.
  writeFileSync(join(charDir(), 'decisions.json'), JSON.stringify({ version: 1, char: CHAR, decisions: [{ id: 'd1', step: '01-design', kind: 'pick', reason: null, choice: '01-design/design-v1.png', at: new Date().toISOString() }] }, null, 2))
  await expect(nextTask().locator('.screen-head-status')).toContainText('실행 기다림 · 후보를 골랐습니다. 실행을 눌러 다음 단계를 시작하세요')
  script([init, { write: [join(charDir(), 'status.json'), status({ state: 'running', attempt: 2, handled: ['d1'] })] }, { wait: join(root, 'never') }])
  await runButton().click()
  const state = handoff().getByRole('status', { name: '에이전트 실행 상태' })
  await expect(state).toContainText('시작했습니다 · fake-model')
  await expect(designRow()).toContainText('작업 중')
  await state.getByRole('button', { name: '멈추기' }).click()
  await expect(handoff().locator('.handoff-result').getByText('진행 없음', { exact: true })).toBeVisible()
  await expect(handoff()).toContainText('사용자가 멈췄습니다.')
  await expect(designRow()).toContainText('응답 없음')
  await expect(nextTask()).toContainText('에이전트는 끝났는데 이 단계를 마쳤다는 기록이 없습니다')
})

test('제작: a failed agent and a missing CLI are explained in one line', async () => {
  // Codex JSON this time: the other agent chosen for one run.
  script([{ out: { type: 'thread.started', thread_id: 't' } }, { out: { type: 'turn.failed', error: { message: 'Not logged in · Please run codex login' } } }, { exit: 1 }])
  await handoff().getByRole('combobox', { name: '실행할 에이전트' }).selectOption('codex')
  await runButton().click()
  const result = handoff().locator('.handoff-result')
  await expect(result.getByText('진행 없음', { exact: true })).toBeVisible()
  await expect(result).toContainText('단계가 끝나지 않았습니다 · Not logged in · Please run codex login')
  await expect(result.getByText('종료 코드 1', { exact: true })).toBeHidden()
  await result.getByText('자세히', { exact: true }).click()
  await expect(result.getByText('종료 코드 1', { exact: true })).toBeVisible()

  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: `${fake}-missing`, codexPath: fake, agyPath: fake, autoContinue: false, notify: false })
  }, FAKE)
  await handoff().getByRole('combobox', { name: '실행할 에이전트' }).selectOption('claude')
  // With "?" open over the side panel, the failed start closes it so its reason shows (U2 re-review P2).
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toBeVisible()
  await runButton().click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  // Started from the 화면 머리 (2026-11-25): why it did not start is the screen's alert in the side panel.
  await expect(nextTask().getByRole('alert').filter({ hasText: '경로에 실행 파일이 없습니다' })).toHaveText(`설정한 Claude Code 경로에 실행 파일이 없습니다: ${FAKE}-missing`)
  await page.evaluate(async (fake) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, agyPath: fake, autoContinue: false, notify: false })
  }, FAKE)
})

test('제작: a blocked run shows its reason before opening details', async () => {
  const reason = 'Aseprite를 찾을 수 없습니다.'
  script([init, { out: { type: 'result', subtype: 'success', result: JSON.stringify({ outcome: 'blocked', reason }) } }])
  await runButton().click()
  const result = handoff().locator('.handoff-result')
  await expect(result.getByText('막힘', { exact: true })).toBeVisible()
  await expect(result.locator('.handoff-reason')).toHaveText(`단계가 끝나지 않았습니다 · ${reason}`)
  await result.getByText('자세히', { exact: true }).click()
  await expect(result.getByText('종료 코드 0', { exact: true })).toBeVisible()
  await expect(result.getByText(`도구 오류 · ${reason}`, { exact: true })).toHaveCount(0)
})

test('제작: a command refused after recording failure only appears in the log', async () => {
  const go = join(root, 'go-after-failure')
  const command = 'tools/agent/run ls -la'
  const reason = '무기 길이가 아이콘보다 깁니다.'
  const statusFile = join(charDir(), 'status.json')
  const previousStatus = readFileSync(statusFile)
  script([
    init,
    { wait: go },
    bash(command),
    { out: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${command.length}`,
      is_error: true, content: 'Permission to use Bash has been denied' }] } } },
    { out: { type: 'result', subtype: 'success', result: `Unable to run ${command}` } }
  ])
  await runButton().click()
  await expect(handoff().getByRole('status', { name: '에이전트 실행 상태' })).toContainText('시작했습니다 · fake-model')
  writeFileSync(statusFile, status({ state: 'failed', attempt: 2, handled: ['d1'], endedAt: new Date().toISOString(), message: reason }))
  writeFileSync(go, '')

  const result = handoff().locator('.handoff-result')
  await expect(result.getByText('단계 실패', { exact: true })).toBeVisible()
  await expect(result).toContainText(reason)
  await expect(result.getByText(`Unable to run ${command}`, { exact: true })).toBeHidden()
  await handoff().getByRole('button', { name: '작업 기록 보기' }).click()
  const panel = handoff().getByRole('dialog', { name: '에이전트 작업 기록' })
  await expect(panel.getByRole('list', { name: '작업 기록' })).toContainText(`권한 없음: Bash: ${command}`)
  await panel.getByRole('button', { name: '에이전트 작업 기록 닫기' }).click()
  writeFileSync(statusFile, previousStatus)
})

test('애니메이션: 실행 gives the agent the request folder, the animate tools and nothing else to write', async () => {
  script([init, { out: { type: 'result', subtype: 'success', is_error: false, result: '재생 검토에서 멈췄습니다.' } }])
  await page.getByRole('region', { name: '에셋 한 장' }).locator('.screen-head').getByRole('button', { name: '에셋', exact: true }).click()
  await openCard('registered:knight')
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  const animations = join(game, 'art', 'make', '.animations')
  const requests = (): string[] => existsSync(animations) ? readdirSync(animations).flatMap((a) => readdirSync(join(animations, a)).map((id) => join(animations, a, id))) : []
  const before = requests()
  // 2차 V1: the request is a side-panel form sent by the 화면 머리; its review screen has 실행 as the 주 버튼.
  const form = page.getByRole('region', { name: '새 동작 요청' })
  const head = page.locator('.review-screen .screen-head')
  await form.getByRole('radio', { name: '에이전트에게 맡기기', exact: true }).click()
  await head.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()
  const box = page.getByRole('complementary', { name: '옆 패널' }).getByRole('region', { name: '에이전트 실행' })
  await head.getByRole('button', { name: '실행', exact: true }).click()
  const result = box.locator('.handoff-result')
  await expect(result.getByText('진행 없음', { exact: true })).toBeVisible()
  await result.locator('summary').click()
  await expect(result.getByText('재생 검토에서 멈췄습니다.', { exact: true })).toBeVisible()
  const dir = requests().find((d) => !before.includes(d))!
  const { args, cwd } = JSON.parse(readFileSync(argsFile(), 'utf8')) as { args: string[]; cwd: string }
  expect(cwd).toBe(REPO)
  expect(args[1]).toContain(join(dir, 'request.md'))
  expect(args).toEqual(expect.arrayContaining([`Edit(/${dir}/**)`, 'Bash(tools/agent/run python3 tools/animate/clip.py *)', 'Bash(tools/agent/run tools/make/gen.sh *)', '--add-dir', dir]))
  expect(args.filter((a) => a.startsWith('Edit('))).toEqual([`Edit(/${dir}/**)`])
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
  // Emptied again: no argument, the programs' own defaults (the next test runs the agent as before).
  await model().selectOption('')
  await effort().selectOption('')
  await expect.poll(saved).toMatchObject({ claudeModel: null, claudeEffort: null })
  await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
})

test('제작: agy passes the permission preflight and shows a denied action as a failure with exit code zero', async () => {
  script([
    { out: { event: 'init', init: { permission_mode: 'request-review', model: 'gemini-fake' } } },
    { out: { event: 'result', result: { status: 'SUCCESS', response: '', denied_actions: [{ action: 'write_file' }] } } }
  ])
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await openCard(`make:${CHAR}`)
  const picker = handoff().getByRole('combobox', { name: '실행할 에이전트' })
  await picker.selectOption('agy')
  await handoff().getByText('직접 실행하기', { exact: true }).click()
  await handoff().getByText('상세 보기', { exact: true }).click()
  await expect(handoff().getByRole('button', { name: 'agy 명령 복사' })).toBeVisible()
  await runButton().click()
  const result = handoff().locator('.handoff-result')
  await expect(result.getByText('막힘', { exact: true })).toBeVisible()
  await expect(result.getByText(/write_file/).first()).toBeHidden()
  await result.getByText('자세히', { exact: true }).click()
  await expect(result.getByText('종료 코드 0', { exact: true })).toBeVisible()
  await expect(result.getByText('도구 오류 · agy가 허용되지 않은 일(write_file)을 하려다 멈췄습니다.')).toBeVisible()
  const { args } = JSON.parse(readFileSync(argsFile(), 'utf8')) as { args: string[] }
  expect(args).toContain('stream-json')
  expect(existsSync(args[args.indexOf('--settings') + 1])).toBe(false)
  await picker.selectOption('claude')
})

test('제작: a failure before the first status write matches the to-do row', async () => {
  const char = 'failed_potion'
  await sendPotion(char)
  script([init, { exit: 1 }])
  const nav = page.getByRole('navigation', { name: '주 메뉴' })
  await nav.getByRole('button', { name: '에셋', exact: true }).click()
  await openCard(`make:${char}`)
  const head = nextTask().locator('.screen-head-status')
  const reason = '실행 실패: 종료 코드 1로 끝났습니다'
  const task = `${reason} · 실행을 눌러 다음 단계를 시작하세요`
  await expect(head.locator('b')).toHaveText('실행 기다림')
  await runButton().click()
  await expect(head.locator('b')).toHaveText('멈춤')
  await expect(head).toContainText(`${task} · 다음에 내가 할 일: 디자인 후보를 보고 하나를 고릅니다`)
  expect(existsSync(join(game, 'art', 'make', char, 'status.json'))).toBe(false)

  await nav.getByRole('button', { name: /^할 일/ }).click()
  const row = page.getByRole('complementary', { name: '할 일 목록' }).locator('.todo-row').filter({ hasText: char })
  await expect(row.locator('.todo-chip')).toHaveText('멈춤')
  await expect(row.locator('.todo-row-task')).toHaveText(task)
  await expect(row).toHaveAttribute('title', `${char} · ${task}`)
  await row.click()
  await expect(page.getByRole('main', { name: '결정' })).toBeVisible()
  const decisionHead = page.getByRole('banner').filter({ has: page.getByRole('heading', { name: char, exact: true }) }).locator('.screen-head-status')
  await expect(decisionHead.locator('b')).toHaveText('멈춤')
  await expect(decisionHead).toContainText(reason)
})

test('앱 종료: quitting stops a running agent and what it started, and records why', async () => {
  const pidFile = join(root, 'grandchild.pid')
  script([init, { child: pidFile }, { wait: join(root, 'never') }])
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await openCard(`make:${CHAR}`)
  await runButton().click()
  await expect.poll(() => existsSync(pidFile) && existsSync(argsFile())).toBe(true)
  const agent = (JSON.parse(readFileSync(argsFile(), 'utf8')) as { pid: number }).pid
  const grandchild = Number(readFileSync(pidFile, 'utf8'))
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
  expect(alive(agent) && alive(grandchild)).toBe(true)
  await quitApp()
  await expect.poll(() => alive(agent) || alive(grandchild)).toBe(false)
  const runs = join(root, 'userData', 'agent-runs')
  const records = readdirSync(runs).flatMap((t) => readdirSync(join(runs, t)).map((r) => JSON.parse(readFileSync(join(runs, t, r, 'run.json'), 'utf8')) as { state: string; reason: string | null; startedAt: string }))
  const last = records.sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1)
  expect(last).toMatchObject({ state: 'stopped', reason: '앱을 종료하며 멈췄습니다.' })
})
