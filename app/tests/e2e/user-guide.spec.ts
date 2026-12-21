import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TOPICS } from '../../src/renderer/guide/guideTopics'
import { MCP_TOOL_NAMES } from '../../src/shared/mcpCatalog'
import type { AppConfig, AssetManifest } from '../../src/shared/types'
import { captureDir } from '../fixtures/test-run'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab/assets/characters')
const SHOTS = join(captureDir('WB_SHOTS', 'captures', join(__dirname, '../..')), 'user-guide')
let root = ''
let userData = ''
let app: ElectronApplication | null = null
let page: Page

async function launch(config: AppConfig): Promise<void> {
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

async function resize(width: number, height: number): Promise<void> {
  await app?.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
  // The floating guide moves inside the new window on the next render: measure it only after that frame.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

/** The guide fits: no sideways scrolling in the topic, the panel inside the window. */
async function fits(): Promise<void> {
  const content = page.locator('.guide-content')
  await expect.poll(() => content.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const box = await page.getByRole('dialog', { name: '사용자 가이드' }).boundingBox()
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  if (!box) throw new Error('no guide')
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(size.width)
  expect(box.y + box.height).toBeLessThanOrEqual(size.height)
}

/** The guide floats (2026-11-17). A window made smaller keeps only its title bar on screen: drag it back by that bar. */
async function intoView(): Promise<void> {
  const box = await page.getByRole('dialog', { name: '사용자 가이드' }).boundingBox()
  const width = await page.evaluate(() => window.innerWidth)
  if (!box) throw new Error('no guide')
  const over = Math.ceil(box.x + box.width - (width - 8))
  if (over <= 0) return
  await page.mouse.move(box.x + 120, box.y + 18)
  await page.mouse.down()
  await page.mouse.move(box.x + 120 - over, box.y + 18, { steps: 5 })
  await page.mouse.up()
}

/** 2026-11-25 (ux-redesign U0): the top menu's "?" opens this screen's help in the side panel; the full guide opens from there.
 * W77 renamed its button 「전체 가이드 열기」 → 「사용자 가이드 열기」. */
const GUIDE_BUTTON = '사용자 가이드 열기'
async function openGuide(): Promise<void> {
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  if (await help.count() === 0) await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await help.getByRole('button', { name: GUIDE_BUTTON }).click()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-guide-'))
  userData = join(root, "user data's")
  mkdirSync(userData)
  mkdirSync(SHOTS, { recursive: true })
})

test.afterEach(async () => {
  await app?.close()
  app = null
  if (root) rmSync(root, { recursive: true, force: true })
})

test('screen guide works without a game and preserves real MCP connection commands and status', async () => {
  await launch({ games: [], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: null, tab: 'assets', item: null } })
  await resize(1440, 960)
  // W77 G10: the start screen is one step, 게임 폴더 추가; the aixel → 가져오기 → Godot flow lives in the guide.
  await expect(page.getByRole('heading', { name: '게임 폴더 추가' })).toBeVisible()
  await expect(page.getByRole('button', { name: '게임 폴더 추가' })).toBeVisible()
  await openGuide()
  const guide = page.getByRole('dialog', { name: '사용자 가이드' })
  const toc = guide.getByRole('navigation', { name: '가이드 목차' })
  await expect(toc.getByRole('button')).toHaveCount(TOPICS.length)
  await expect(guide.locator('.guide-screen image')).toHaveCount(1)
  // Without a game there is no menu to open, so the guide offers no 「… 열기」 buttons.
  await expect(guide.getByRole('group', { name: '메뉴 열기' })).toHaveCount(0)
  await expect(guide.getByRole('button', { name: '작업할 게임 선택' })).toBeVisible()
  const screen = guide.locator('.guide-screen > svg')
  const full = await screen.getAttribute('viewBox')
  await guide.getByRole('button', { name: '작업할 게임 선택' }).click()
  await expect(screen).not.toHaveAttribute('viewBox', full ?? '')
  await guide.getByRole('button', { name: '전체 화면', exact: true }).click()
  await expect(screen).toHaveAttribute('viewBox', full ?? '')
  await fits()
  await page.screenshot({ path: join(SHOTS, '1440-guide-start.png') })

  await toc.getByRole('button', { name: /AI와 연결하기/ }).click()
  await guide.getByRole('button', { name: 'Claude Code 연결 명령 복사' }).click()
  await expect(guide.getByRole('status').filter({ hasText: '복사됨' })).toBeVisible()
  const copied = await app?.evaluate(({ clipboard }) => clipboard.readText()) ?? ''
  expect(copied.startsWith('claude mcp add --scope user workbench -- ')).toBe(true)
  // The copied command must preserve spaces and apostrophes in the actual user-data path.
  const args = execFileSync('/bin/sh', ['-c', `printf '%s\\n' ${copied.slice(copied.indexOf(' -- ') + 4)}`], { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' }).trimEnd().split('\n')
  expect(args).toEqual(['node', join(APP_DIR, 'out/main/mcp.js'), '--user-data', userData])
  await guide.getByRole('group', { name: '연결할 AI' }).getByRole('button', { name: 'Codex', exact: true }).click()
  await guide.getByRole('button', { name: 'Codex 연결 명령 복사' }).click()
  await expect.poll(() => app?.evaluate(({ clipboard }) => clipboard.readText())).toContain('codex mcp add workbench -- node ')
  await expect(guide.locator('.guide-status')).toContainText('AI 호출 기록 없음')
  await expect(guide).not.toContainText(String(JSON.parse(readFileSync(join(userData, 'workbench-mcp.json'), 'utf8')).token))
  const client = new Client({ name: 'guide-e2e', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(APP_DIR, 'out/main/mcp.js'), '--user-data', userData], cwd: tmpdir(), stderr: 'pipe' }))
    const status = await client.callTool({ name: 'workbench_status', arguments: {} })
    expect(status.isError).not.toBe(true)
  } finally { await client.close() }
  await expect(guide.locator('.guide-status')).toContainText('workbench_status · 성공')
  await guide.getByLabel('예시 요청', { exact: true }).selectOption({ label: '타격감 개선 시도' })
  await guide.getByRole('button', { name: '타격감 개선 시도 복사' }).click()
  await expect.poll(() => app?.evaluate(({ clipboard }) => clipboard.readText())).toContain('새 Gym 시도')
  await guide.getByText(`AI가 이 앱에서 할 수 있는 일 · ${MCP_TOOL_NAMES.length}가지`, { exact: true }).click()
  await expect(guide.locator('.guide-table th small')).toHaveText([...MCP_TOOL_NAMES])
  await expect(guide).toContainText('결과 선택 기록·스킬에 반영·에셋 등록: 앱에서 사용자가 합니다.')
  await guide.getByText('연결이 안 될 때 · 빌드와 확인 명령', { exact: true }).click()
  await expect(guide.getByRole('button', { name: '빌드 복사', exact: true })).toBeVisible()
  for (const size of [{ width: 1440, height: 960 }, { width: 1100, height: 720 }]) {
    await resize(size.width, size.height)
    await intoView()
    await guide.locator('.guide-content').evaluate((el) => { el.scrollTop = 0 })
    await fits()
    await page.screenshot({ path: join(SHOTS, `${size.width}-guide-ai.png`) })
  }
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
})

test('walkthroughs show loaded actual screens, zoom controls and action/result steps without losing the app', async () => {
  const game = join(root, 'game')
  const to = join(game, 'assets/characters/bat_cave')
  mkdirSync(to, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(SOURCE, 'bat_cave', 'asset.json'), 'utf8')) as AssetManifest
  for (const file of ['asset.json', ...Object.keys(manifest.motions).map((motion) => `${motion}.png`)]) copyFileSync(join(SOURCE, 'bat_cave', file), join(to, file))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  await launch({ games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'gym', item: null } })
  await resize(1440, 960)
  await openGuide()
  const guide = page.getByRole('dialog', { name: '사용자 가이드' })
  // Esc closes the guide right after it opens, before anything in it was clicked (audit 09).
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
  await openGuide()
  const toc = guide.getByRole('navigation', { name: '가이드 목차' })
  const walkthrough = async (count: number, label: string): Promise<void> => {
    const steps = guide.getByRole('group', { name: '따라 하기 단계' }).getByRole('button')
    await expect(steps).toHaveCount(count)
    for (let index = 0; index < count; index++) {
      await steps.nth(index).click()
      await expect(steps.nth(index)).toHaveAttribute('aria-pressed', 'true')
      // Verify screenshot URLs emitted by Vite really resolve, rather than a blank SVG image.
      const loaded = await guide.locator('.guide-screen image').evaluate((el) => new Promise<boolean>((resolve) => {
        const image = new Image()
        image.onload = () => resolve(image.naturalWidth > 0)
        image.onerror = () => resolve(false)
        image.src = el.getAttribute('href') ?? ''
      }))
      expect(loaded).toBe(true)
      await expect(guide.locator('.guide-action b')).not.toBeEmpty()
      await expect(guide.locator('.guide-action > span')).not.toBeEmpty()
      await guide.locator('.guide-pins button').first().click()
      await expect(guide.getByRole('button', { name: '전체 화면', exact: true })).toBeEnabled()
      await fits()
      if (index === count - 1) {
        await guide.getByRole('button', { name: '전체 화면', exact: true }).click()
        await guide.locator('.guide-content').evaluate((el) => { el.scrollTop = 0 })
        await page.screenshot({ path: join(SHOTS, `1440-guide-${label}.png`) })
      }
    }
    await expect(guide.getByRole('button', { name: '다음 →', exact: true })).toBeDisabled()
    const previous = guide.getByRole('button', { name: '← 이전', exact: true })
    if (count === 1) {
      await expect(previous).toBeDisabled()
    } else {
      await previous.click()
      await expect(steps.nth(count - 2)).toHaveAttribute('aria-pressed', 'true')
      await expect(guide.getByRole('button', { name: '전체 화면', exact: true })).toBeDisabled()
    }
  }
  for (const [topic, count] of [['그림 만들기', 1], ['동작 확인·추가', 1], ['이펙트와 스킬', 3]] as const) {
    await toc.getByRole('button', { name: new RegExp(topic) }).click()
    await walkthrough(count, topic)
  }
  await toc.getByRole('button', { name: /타격감 다듬기/ }).click()
  const tasks = guide.getByRole('navigation', { name: '타격감 다듬기 작업' })
  await expect(tasks.getByRole('button')).toHaveCount(5)
  for (const [task, count] of [['처음 시험', 3], ['직접 조작·맵', 3], ['피격·연타', 3], ['비교·저장', 4], ['Godot에서 확인', 2]] as const) {
    await tasks.getByRole('button', { name: new RegExp(task) }).click()
    await expect(guide.getByRole('group', { name: '따라 하기 단계' }).getByRole('button').first()).toHaveAttribute('aria-pressed', 'true')
    await walkthrough(count, task)
    if (task === '직접 조작·맵') await guide.locator('.guide-diagram').screenshot({ path: join(SHOTS, 'guide-gym-controls-diagram.png') })
  }
  await tasks.getByRole('button', { name: /피격·연타/ }).click()
  await expect(guide.getByRole('img', { name: /피해량 8로 280/ })).toBeVisible()
  await guide.locator('.guide-diagram').first().screenshot({ path: join(SHOTS, 'guide-gym-hit-diagram.png') })
  await guide.getByText('공격·피격 설정의 뜻과 조절 순서', { exact: true }).click()
  await expect(guide).toContainText('무적 시간은 장면 시작부터 계산')
  await fits()
  await tasks.getByRole('button', { name: /비교·저장/ }).click()
  await expect(guide.getByLabel('저장과 반영의 차이')).toContainText('조건·입력·이전 시도 보관')
  await guide.locator('.guide-diagram').screenshot({ path: join(SHOTS, 'guide-gym-adoption-diagram.png') })
  await guide.getByText('실험을 다시 찾기 · 반영되는 범위', { exact: true }).click()
  await expect(guide).toContainText('별도의 게임 개발 작업 필요')
  for (const size of [{ width: 1100, height: 720 }]) {
    await resize(size.width, size.height)
    await intoView()
    await fits()
    await guide.locator('.guide-content').evaluate((el) => { el.scrollTop = 0 })
    await page.screenshot({ path: join(SHOTS, `${size.width}-guide-gym-save.png`) })
  }
  await resize(1100, 800)
  await toc.getByRole('button', { name: /AI와 연결하기/ }).click()
  const content = guide.locator('.guide-content')
  await guide.getByText(`AI가 이 앱에서 할 수 있는 일 · ${MCP_TOOL_NAMES.length}가지`, { exact: true }).click()
  await content.evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
  await toc.getByRole('button', { name: /화면 둘러보기/ }).click()
  expect(await guide.locator('.guide-content').evaluate((el) => el.scrollTop)).toBe(0)
  await expect(guide.getByRole('heading', { name: '화면 둘러보기', exact: true })).toBeInViewport()
  await fits()
  await page.screenshot({ path: join(SHOTS, '1100-guide-start.png') })
  await toc.getByRole('button', { name: /막혔을 때/ }).click()
  await guide.getByText('작업 오류 · 기록 위치 · 보존 규칙', { exact: true }).click()
  await expect(guide).toContainText('AI가 오류라고 해도 파일은 이미 바뀌었을 수 있습니다')
  // The guide follows its panel's width: a narrow panel puts the topics above the text, still without sideways scrolling.
  // Narrowed by dragging its left edge, as a person would.
  const panelBox = await guide.boundingBox()
  const edge = await guide.locator('.floating-panel-size-w').boundingBox()
  if (!panelBox || !edge) throw new Error('no guide edge')
  const grab = edge.x + edge.width / 2
  await page.mouse.move(grab, edge.y + edge.height / 2)
  await page.mouse.down()
  await page.mouse.move(panelBox.x + panelBox.width - 520 + (grab - panelBox.x), edge.y + edge.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs(Math.round((await guide.boundingBox())?.width ?? 0) - 520)).toBeLessThanOrEqual(2)
  await expect.poll(() => toc.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
  await fits()
  await page.screenshot({ path: join(SHOTS, '1100-guide-narrow.png') })
  // A corner resizes both ways at once, even grabbed right at the tip of the rounded corner; a top corner keeps the bottom.
  for (const [right, bottom, dx, dy] of [[true, true, -40, -30], [true, false, -30, 20]] as const) {
    const box = await guide.boundingBox()
    if (!box) throw new Error('no guide')
    const at = { x: right ? box.x + box.width - 2 : box.x + 2, y: bottom ? box.y + box.height - 2 : box.y + 2 }
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + dx, at.y + dy, { steps: 4 })
    await page.mouse.up()
    const after = await guide.boundingBox()
    if (!after) throw new Error('no guide')
    expect(Math.abs(after.width - (box.width + dx))).toBeLessThanOrEqual(2)
    expect(Math.abs(after.height - (box.height + (bottom ? dy : -dy)))).toBeLessThanOrEqual(2)
    expect(Math.abs(after.y + after.height - (box.y + box.height + (bottom ? dy : 0)))).toBeLessThanOrEqual(2)
  }
  // It does not block the app: the screen under it keeps working while it stays open.
  const assets = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true })
  await assets.click()
  await expect(assets).toHaveAttribute('aria-current', 'page')
  await expect(guide).toBeVisible()
  // 전체 가이드 열기 again from another screen moves the open guide to that screen's topic (U0 review). The guide may
  // float over the help, so its button is pressed without the pointer.
  const again = page.getByRole('region', { name: '이 화면 도움말' }).getByRole('button', { name: GUIDE_BUTTON })
  await again.dispatchEvent('click')
  await expect(toc.getByRole('button', { name: /그림 만들기/ })).toHaveAttribute('aria-current', 'true')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await again.dispatchEvent('click')
  await expect(toc.getByRole('button', { name: /이펙트와 스킬/ })).toHaveAttribute('aria-current', 'true')
  // A topic opens the screen it talks about (W77 GG): 화면 둘러보기 opens a menu, the menu stays under the open guide.
  await toc.getByRole('button', { name: /화면 둘러보기/ }).click()
  await guide.getByRole('group', { name: '메뉴 열기' }).getByRole('button', { name: '검사 열기' }).dispatchEvent('click')
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true })).toHaveAttribute('aria-current', 'page')
  await guide.getByRole('button', { name: '가이드 닫기' }).click()
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true })).toBeVisible()
})
