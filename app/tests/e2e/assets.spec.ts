// 에셋 목록 · 에셋 한 장 · 새 에셋 · 여러 개 한꺼번에 (2026-11-14) with the fake agent as both CLIs: no real claude / codex.
// Agents are played by tests/unit/fixtures/agents/fake-agent.mjs; where an agent would write status.json, the test does.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { AUTO_RUN_LIMIT } from '../../src/shared/agents'
import type { DecisionsFile, ManifestFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const SHOTS = join(APP_DIR, 'test-results', 'assets-shots')

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const dir = (char: string): string => join(game, 'art', 'make', char)
const REVIEW_READY = '.test-review-ready'
const scriptFile = (): string => join(root, 'agent-script.json')
const argsFile = (): string => join(root, 'agent-args.json')
const home = (): Locator => page.getByRole('main', { name: '에셋 목록' })
const section = (name: string): Locator => home().getByRole('region', { name, exact: true })
const card = (where: Locator, name: string): Locator => where.getByRole('button', { name: new RegExp(`^${name}`) })
const decisions = (char: string): DecisionsFile['decisions'] => (JSON.parse(readFileSync(join(dir(char), 'decisions.json'), 'utf8')) as DecisionsFile).decisions
/** A top-bar menu (할 일 also carries its count in its name). */
const toMenu = async (name: string): Promise<void> => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()

function picture(): Buffer {
  const png = new PNG({ width: 24, height: 24 })
  for (let y = 2; y < 22; y++) for (let x = 7; x < 13; x++) png.data.set([128, 128, 128, 255], (y * 24 + x) * 4)
  return PNG.sync.write(png)
}

/** status.json as an agent writes it: the step `at` in `state`, the ones before done. */
function status(char: string, at: string, state: StepRecord['state'], patch: Partial<StepRecord> = {}): string {
  const bytes = readFileSync(join(dir(char), 'requests/manifest.json'))
  const manifest = JSON.parse(bytes.toString('utf8')) as ManifestFile
  const index = manifest.steps.findIndex((s) => s.id === at)
  const updatedAt = new Date().toISOString()
  const file: StatusFile = {
    version: 1, char, updatedAt, manifestSha256: createHash('sha256').update(bytes).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((s, i): [string, StepRecord] => [s.id, {
      state: i < index ? 'done' : i === index ? state : 'pending', attempt: 1, startedAt: updatedAt, endedAt: updatedAt, handled: [], candidates: [], outputs: [], checks: [], message: null,
      ...(i === index ? patch : {})
    }]))
  }
  return JSON.stringify(file, null, 2)
}

/** What an agent leaves at the first gate: two design candidates to pick from. */
function designReview(char: string): void {
  mkdirSync(join(dir(char), '01-design'), { recursive: true })
  for (const n of [1, 2]) writeFileSync(join(dir(char), `01-design/design-v${n}.png`), picture())
  writeFileSync(join(dir(char), 'status.json'), status(char, '01-design', 'needs_review', { candidates: ['01-design/design-v1.png', '01-design/design-v2.png'] }))
}

async function makeItem(char: string): Promise<void> {
  const result = await page.evaluate(async (name) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const created = await wb.makerCreate('assets-game', name, { kind: 'item', item: { size: 24, held: false } })
    if (!created.ok) return created
    const view = await wb.makerGet('assets-game', name)
    if (view === null) throw new Error('아이템을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria('assets-game', name, { ...view.spec.criteria, description: 'A red potion.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend('assets-game', name)
  }, char)
  expect(result.ok).toBe(true)
}

const setAuto = (autoContinue: boolean): Promise<unknown> => page.evaluate(async ({ fake, auto }) => {
  const { wb } = globalThis as unknown as { wb: WorkbenchApi }
  await wb.saveAgentSettings({ defaultAgent: 'claude', claudePath: fake, codexPath: fake, autoContinue: auto, notify: false })
}, { fake: FAKE, auto: autoContinue })

test.beforeAll(async () => {
  chmodSync(FAKE, 0o755)
  root = mkdtempSync(join(tmpdir(), 'wb-assets-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Assets Test"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 10 }))
  const hero = join(game, 'assets/characters/hero')
  mkdirSync(hero, { recursive: true })
  const png = new PNG({ width: 4, height: 4 })
  png.data.set([128, 128, 128, 255], 5 * 4)
  png.data.set([16, 16, 16, 255], 6 * 4)
  writeFileSync(join(hero, 'base.png'), PNG.sync.write(png))
  writeFileSync(join(hero, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '영웅', motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'assets-game', path: game, name: 'Assets Test', godotPath: null }],
    godotPath: null,
    last: { gameId: 'assets-game', tab: 'assets', item: null },
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, autoContinue: false, notify: false }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  writeFileSync(scriptFile(), JSON.stringify([{ out: { type: 'system', subtype: 'init', model: 'fake' } }, { waitInScope: REVIEW_READY }]))
  mkdirSync(SHOTS, { recursive: true })
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: scriptFile(), FAKE_AGENT_ARGS: argsFile() } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  for (const char of ['alpha_item', 'gamma_item']) await makeItem(char)
  designReview('alpha_item')
  writeFileSync(join(dir('gamma_item'), 'status.json'), status('gamma_item', '01-design', 'failed', { message: '후보를 만들지 못했습니다.' }))
})

test.afterAll(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
    await app.close()
  }
  if (root) rmSync(root, { recursive: true, force: true })
})

test('에셋 목록: made assets by 할 일\'s state, and the ones in the game', async () => {
  await expect(card(section('내 차례'), 'alpha_item')).toContainText('내 차례')
  await expect(card(section('내 차례'), 'alpha_item')).toContainText('디자인 후보 2장 중 하나를 고르세요')
  await expect(card(section('문제 있음'), 'gamma_item')).toContainText('디자인 실패: 후보를 만들지 못했습니다')
  await expect(card(section('게임에 들어간 것'), '영웅')).toContainText('캐릭터 · 기준 그림')
  await expect(home().getByRole('group', { name: '종류' }).getByRole('button', { name: '아이템 2' })).toBeVisible()
  // The same groups as 할 일, from the same rules.
  const pairs = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const [todo, overview] = await Promise.all([wb.todoList('assets-game'), wb.assetOverview('assets-game')])
    return todo.items.flatMap((item) => item.target.kind === 'make' ? [[item.group, overview.makes.find((row) => row.char === (item.target.kind === 'make' ? item.target.char : ''))?.state]] : [])
  })
  expect(pairs.length).toBe(2)
  for (const [group, state] of pairs) expect(state).toBe(group)
  // The kind filter and the search narrow the cards.
  await home().getByRole('group', { name: '종류' }).getByRole('button', { name: '캐릭터 1' }).click()
  await expect(card(home(), 'alpha_item')).toHaveCount(0)
  await home().getByRole('group', { name: '종류' }).getByRole('button', { name: /^전체/ }).click()
  await home().getByLabel('이름 검색').fill('gamma')
  await expect(card(home(), 'alpha_item')).toHaveCount(0)
  await expect(card(home(), 'gamma_item')).toBeVisible()
  await home().getByLabel('이름 검색').fill('')
  await page.screenshot({ path: join(SHOTS, '1440-assets-home.png') })
  // A registered asset opens its player; back returns to this list.
  await card(section('게임에 들어간 것'), '영웅').click()
  await expect(page.getByRole('heading', { name: '영웅' })).toBeVisible()
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await expect(home()).toBeVisible()
})

test('에셋 한 장: the stages, 지금 상태 and the same decision as 할 일', async () => {
  await card(section('내 차례'), 'alpha_item').click()
  const sheet = page.getByRole('region', { name: '에셋 한 장' })
  await expect(sheet.getByRole('list', { name: '제작 단계' }).getByRole('listitem').first()).toHaveText('1 디자인 · 내 차례')
  await expect(sheet.getByRole('list', { name: '제작 단계' })).toContainText('완성')
  // 2026-11-25 (ux-redesign U2): what to do is the 화면 머리's 상태 한 줄; picking says its keys (U1 review).
  await expect(sheet.locator('.screen-head-status')).toContainText('후보 하나 고르기 (1–2)')
  // Candidates side by side with their own pick (Progress, as on 할 일); the key 2 picks the second one too.
  await expect(sheet.getByRole('button', { name: '후보 1로 진행 (1)' })).toBeVisible()
  await sheet.getByRole('button', { name: '후보 2로 진행 (2)' }).click()
  await expect.poll(() => decisions('alpha_item').at(-1)).toMatchObject({ step: '01-design', kind: 'pick', choice: '01-design/design-v2.png' })
  // 자동 이어서 실행 is off here: the 상태 한 줄 says to run and what I decide next.
  await expect(sheet.locator('.screen-head-status')).toHaveText('실행 기다림 · 후보를 골랐습니다. 실행을 눌러 다음 단계를 시작하세요 · 다음에 내가 할 일: 픽셀 그림의 외곽선과 색을 보고 확정합니다')
  await expect(sheet.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: '에셋', exact: true }).click()
  await expect(home()).toBeVisible()
})

test('새 에셋: one screen, and 만들기 시작 saves the request and starts the agent', async () => {
  await setAuto(true)
  rmSync(argsFile(), { force: true })
  await home().getByRole('button', { name: '새 에셋' }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: '아이템' }).click()
  const fileId = form.getByRole('textbox', { name: '파일 ID', exact: true })
  await expect(fileId).toHaveAttribute('placeholder', 'lamp_oil')
  const title = form.getByRole('textbox', { name: '보이는 이름', exact: true })
  await expect(title).toHaveAttribute('placeholder', '등불 기름병')
  await title.fill('빨간 물약')
  await fileId.fill('potion_item')
  await form.getByRole('textbox', { name: '설명' }).fill('A small red potion in a round glass bottle.')
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  await form.getByRole('radiogroup', { name: '아이콘 크기' }).getByLabel('16px').check()
  // The last asset's palette comes along (같은 게임에서 지난번에 쓴 값).
  await expect(form.getByText('같은 게임에서 지난번 에셋에 쓴 값을 가져왔습니다.', { exact: true })).toBeVisible()
  await expect(form.getByRole('complementary', { name: '진행 순서' }).getByRole('listitem')).toHaveCount(3)
  await page.screenshot({ path: join(SHOTS, '1440-new-asset.png') })
  await form.getByRole('button', { name: '만들기 시작' }).click()
  const sheet = page.getByRole('region', { name: '에셋 한 장' })
  await expect(sheet.getByRole('heading', { name: '빨간 물약' })).toBeVisible()
  await expect.poll(() => existsSync(argsFile())).toBe(true)
  expect((JSON.parse(readFileSync(argsFile(), 'utf8')) as { args: string[] }).args[1]).toContain(JSON.stringify(dir('potion_item')))
  await expect(sheet).toContainText('Claude Code 작업 중')
  const spec = JSON.parse(readFileSync(join(dir('potion_item'), 'spec.json'), 'utf8')) as { kind: string; item: { size: number }; criteria: { description: string; palette: { colors: string[] } } }
  expect(spec).toMatchObject({ kind: 'item', item: { size: 16 }, criteria: { description: 'A small red potion in a round glass bottle.', palette: { colors: ['#101010', '#808080'] } } })
  expect(existsSync(join(dir('potion_item'), 'requests/manifest.json'))).toBe(true)
  await sheet.getByRole('button', { name: '에셋', exact: true }).click()
  await expect(card(section('작업 중'), '빨간 물약')).toContainText('작업 중')
})

test('여러 개 한꺼번에: one line each; over the agent limit they wait, then each stops at its first gate on 할 일', async () => {
  await home().getByRole('button', { name: '새 에셋' }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: '아이템' }).click()
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  await form.getByRole('button', { name: /여러 개 한꺼번에/ }).click()
  // The lock note keeps its room at the right of the label's line, not as an empty line above the box (lead's app check).
  const label = (await form.getByText(/^한 줄에 하나씩: /).boundingBox())!
  const lock = (await form.locator('.na-batch-lock').boundingBox())!
  expect(lock.x).toBeGreaterThanOrEqual(label.x + label.width)
  expect(Math.abs((lock.y + lock.height / 2) - (label.y + label.height / 2))).toBeLessThanOrEqual(4)
  const names = ['herb_item', 'key_item', 'gem_item', 'scroll_item']
  await form.getByRole('textbox', { name: '한 줄에 하나씩' }).fill(['herb_item (약초): A green healing herb.', 'key_item (열쇠): An old iron key.', 'Bad Line', 'gem_item: A blue gem.', 'scroll_item (두루마리): A rolled paper scroll.'].join('\n'))
  const table = form.getByRole('table', { name: '만들 에셋' })
  await expect(table).toContainText('3번째 줄')
  await expect(form.getByRole('button', { name: /개 만들기 시작/ })).toBeDisabled()
  await form.getByRole('textbox', { name: '한 줄에 하나씩' }).fill(['herb_item (약초): A green healing herb.', 'key_item (열쇠): An old iron key.', 'gem_item: A blue gem.', 'scroll_item (두루마리): A rolled paper scroll.'].join('\n'))
  await form.getByRole('button', { name: '4개 만들기 시작' }).click()
  const results = form.getByRole('list', { name: '한꺼번에 만든 결과' })
  await expect(results.getByRole('listitem')).toHaveCount(4)
  // potion_item still runs: AUTO_RUN_LIMIT - 1 start now, the rest wait in order.
  const started = AUTO_RUN_LIMIT - 1
  for (const [i, name] of names.entries()) await expect(results.getByRole('listitem').nth(i)).toContainText(i < started ? '에이전트가 시작했습니다' : '대기')
  await page.screenshot({ path: join(SHOTS, '1440-batch.png') })
  // The results sit under the input in the form; the side panel says only how many (U2 review): one place scrolls at most.
  await expect(form.getByRole('complementary', { name: '진행 순서' })).toContainText(`시작 ${names.length} · 안 됨 0`)
  const scrolling = await form.evaluate((root) => [...root.querySelectorAll('*')].filter((el) => {
    const style = getComputedStyle(el)
    return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1
  }).length)
  expect(scrolling).toBeLessThanOrEqual(1)
  await expect(page.getByRole('status').filter({ hasText: `에이전트 ${AUTO_RUN_LIMIT}건 작업 중 · 대기 ${names.length - started}건` })).toBeVisible()
  await form.locator('.screen-head').getByRole('button', { name: '에셋', exact: true }).click()
  await expect(section('작업 중').getByText('대기', { exact: true })).toHaveCount(names.length - started)
  // A waiting asset's page shows its place and 대기 취소, not a plain 실행 that would go past the limit.
  await card(section('작업 중'), '두루마리').click()
  const waitingPage = page.getByRole('region', { name: '에셋 한 장' })
  await expect(waitingPage).toContainText('이 게임에서 2번째 · 전체 2번째 · 에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.')
  await expect(waitingPage.getByRole('button', { name: '대기 취소' })).toBeVisible()
  await expect(waitingPage.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
  await waitingPage.getByRole('button', { name: '에셋', exact: true }).click()
  // Each fake agent waits for this run's review output before exiting, freeing a slot for the queue.
  const run = (char: string) => page.evaluate(async (char) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return await wb.agentRunGet({ kind: 'make', gameId: 'assets-game', char })
  }, char)
  for (const name of ['potion_item', ...names]) {
    await expect.poll(async () => (await run(name))?.state).toBe('running')
    designReview(name)
    writeFileSync(join(dir(name), REVIEW_READY), '')
    await expect.poll(() => run(name)).toMatchObject({ state: 'succeeded', reason: null })
  }
  await toMenu('할 일')
  const review = page.getByRole('complementary', { name: '할 일 목록' }).getByRole('region', { name: '내가 확인할 것' })
  for (const title of ['약초', '열쇠', 'gem_item', '두루마리']) await expect(review).toContainText(title)
  for (const name of names) expect(decisions(name)).toEqual([])
})

test('동작 확인: 고칠 점 sits under its label, as wide as the side panel', async () => {
  await setAuto(false)
  const made = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return wb.animationCreate('assets-game', 'hero', { motion: 'wave', sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '손 흔들기' })
  })
  expect(made.ok).toBe(true)
  await toMenu('할 일')
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /영웅 · wave/ }).click()
  const redo = page.getByRole('complementary', { name: '옆 패널' }).getByRole('region', { name: '다시 요청' })
  const label = redo.locator('label')
  const field = redo.getByRole('textbox', { name: '고칠 점', exact: true })
  await expect(field).toBeVisible()
  const [labelBox, fieldBox, redoBox] = [await label.boundingBox(), await field.boundingBox(), await redo.boundingBox()]
  expect(fieldBox!.y).toBeGreaterThan(labelBox!.y + 8)
  expect(fieldBox!.width).toBeGreaterThan(labelBox!.width - 4)
  expect(fieldBox!.width).toBeGreaterThan(redoBox!.width - 40)
  // The side panel itself is 360px on a wide window and 300px on a narrow one (Main.dc.html, Todo-Review-1100.dc.html).
  const panelWidth = (): Promise<number> => page.locator('.review-screen .side-panel').evaluate((el) => el.getBoundingClientRect().width)
  const size = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize())
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 928))
  await expect.poll(panelWidth).toBe(360)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
  await expect.poll(panelWidth).toBe(300)
  expect((await field.boundingBox())!.width).toBeGreaterThan(260)
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), size)
})
