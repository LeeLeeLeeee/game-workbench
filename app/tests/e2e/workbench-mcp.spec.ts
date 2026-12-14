import { DEFAULT_COMBAT } from '../../src/shared/combat'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { MCP_TOOL_NAMES } from '../../src/shared/mcpCatalog'
import type { AppConfig, AssetManifest } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab/assets/characters')
let root = ''
let game = ''
let userData = ''
let app: ElectronApplication | null = null
let page: Page
let client: Client
const hashes = new Map<string, string>()
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

interface Called { isError: boolean; text: string; json: Record<string, unknown>; image: string | null }

async function call(name: string, args: Record<string, unknown> = {}): Promise<Called> {
  const result = await client.callTool({ name, arguments: args })
  const content = Array.isArray(result.content) ? result.content : []
  const textPart = content.find((part): part is { type: 'text'; text: string } => typeof part === 'object' && part !== null && Reflect.get(part, 'type') === 'text')
  const imagePart = content.find((part): part is { type: 'image'; data: string; mimeType: string } => typeof part === 'object' && part !== null && Reflect.get(part, 'type') === 'image')
  const text = textPart?.text ?? ''
  let json: Record<string, unknown> = {}
  if (!result.isError) json = JSON.parse(text) as Record<string, unknown>
  return { isError: result.isError === true, text, json, image: imagePart?.data ?? null }
}

const get = (value: unknown, ...path: (string | number)[]): unknown => path.reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? Reflect.get(at, key) : undefined), value)

async function launch(): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  await expect.poll(() => existsSync(join(userData, 'workbench-mcp.json'))).toBe(true)
}

function savePng(name: string, base64: string): PNG {
  const bytes = Buffer.from(base64, 'base64')
  const info = test.info()
  mkdirSync(info.outputDir, { recursive: true })
  writeFileSync(info.outputPath(`${name}.png`), bytes)
  return PNG.sync.read(bytes)
}

/** Share of pixels that clearly differ: two captures of the same screen ≈ 0; the guide panel over part of the window, clearly more. */
function differ(a: PNG, b: PNG): number {
  if (a.width !== b.width || a.height !== b.height) return 1
  let changed = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 48) changed += 1
  }
  return changed / (a.width * a.height)
}

/** differ() inside a CSS-pixel box of the window (the PNGs may be at the device's pixel ratio). */
function differIn(a: PNG, b: PNG, box: { x: number; y: number; width: number; height: number }, cssWidth: number): number {
  if (a.width !== b.width || a.height !== b.height) return 1
  const k = a.width / cssWidth
  const x0 = Math.max(0, Math.floor(box.x * k)), y0 = Math.max(0, Math.floor(box.y * k))
  const x1 = Math.min(a.width, Math.ceil((box.x + box.width) * k)), y1 = Math.min(a.height, Math.ceil((box.y + box.height) * k))
  let changed = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * a.width + x) * 4
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 48) changed += 1
  }
  return changed / Math.max(1, (x1 - x0) * (y1 - y0))
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-mcp-'))
  game = join(root, 'game')
  for (const name of ['bat_cave', 'slime_lava']) {
    const to = join(game, 'assets/characters', name)
    mkdirSync(to, { recursive: true })
    const manifest = JSON.parse(readFileSync(join(SOURCE, name, 'asset.json'), 'utf8')) as AssetManifest
    for (const file of ['asset.json', ...Object.keys(manifest.motions).map((motion) => `${motion}.png`)]) {
      copyFileSync(join(SOURCE, name, file), join(to, file))
      hashes.set(join(to, file), sha(join(to, file)))
    }
  }
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  // A space and an apostrophe: the copied commands and the server must survive both.
  userData = join(root, "user data's")
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  // The server process runs from an unrelated folder, as an MCP client would start it.
  client = new Client({ name: 'workbench-e2e', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(APP_DIR, 'out/main/mcp.js'), '--user-data', userData], cwd: tmpdir(), stderr: 'pipe' }))
})

test.afterAll(async () => {
  await client?.close()
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('stdio MCP lists the allowlisted tools and reports a missing app as a recoverable error, then reaches the app', async () => {
  const listed = await client.listTools()
  expect(listed.tools.map((tool) => tool.name).sort()).toEqual([...MCP_TOOL_NAMES].sort())
  expect(listed.tools.map((tool) => tool.name).filter((name) => /adopt|apply|register|exec|eval|shell/.test(name))).toEqual([])
  expect(listed.tools.map((tool) => tool.name)).not.toContain('save_effect')
  expect(JSON.stringify(listed.tools.find((tool) => tool.name === 'bake_effect')?.inputSchema)).toContain('"maximum":1000')
  expect(client.getInstructions()).toContain('채택·스킬 반영·에셋 등록은 사용자가 앱에서')

  const offline = await call('workbench_status')
  expect(offline.isError).toBe(true)
  expect(offline.text).toContain('app-not-running')
  expect(offline.text).toContain('npm run start')

  await launch()
  const playback = await call('control_playback')
  expect(playback.isError).toBe(true)
  expect(playback.text).toContain('open_attempt')
  const discovery = join(userData, 'workbench-mcp.json')
  expect(statSync(discovery).mode & 0o777).toBe(0o600)
  const status = await call('workbench_status')
  expect(status.isError).toBe(false)
  expect(get(status.json, 'games', 0, 'id')).toBe('sprite-lab')
  expect(status.text).not.toContain(String(get(JSON.parse(readFileSync(discovery, 'utf8')), 'token')))

  const characters = await call('list_characters', { gameId: 'sprite-lab' })
  const slime = (get(characters.json, 'characters') as { name: string; motions: { name: string; frameCount: number }[] }[]).find((item) => item.name === 'slime_lava')
  expect(slime?.motions.find((motion) => motion.name === 'attack')?.frameCount).toBe(8)
  const unknown = await call('list_characters', { gameId: 'no-such-game' })
  expect(unknown.isError).toBe(true)
  expect(unknown.text).toContain('unknown-game')

  // The bridge itself: no token → 401, a browser Origin → 403, unknown path → 404.
  const port = Number(get(JSON.parse(readFileSync(discovery, 'utf8')), 'port'))
  const post = (headers: Record<string, string>, path = '/v1/call'): Promise<number> => fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"tool":"workbench_status","args":{}}' }).then((response) => response.status)
  expect(await post({})).toBe(401)
  expect(await post({ authorization: 'Bearer wrong' })).toBe(401)
  expect(await post({ origin: 'http://example.com' })).toBe(403)
  expect(await post({}, '/v1/eval')).toBe(404)
})

test('skills are saved through the app’s own rules, using effects sent from aixel', async () => {
  // Effects are made in aixel (M35c); these files stand in for two it sent.
  for (const [id, effect] of [
    ['ring-1', { name: '주황 충격파', style: 'ring', params: { color: '#ff8a2a', lifeMs: 240, startRadius: 2, endRadius: 18, thickness: 2, squash: 80 } }],
    ['dust-1', { name: '착지 먼지', style: 'dust', params: { color: '#c4bcb0', lifeMs: 420, count: 6, spread: 18, rise: 6, size: 2 } }]
  ] as const) {
    mkdirSync(join(game, 'assets/effects', id), { recursive: true })
    writeFileSync(join(game, 'assets/effects', id, 'effect.json'), JSON.stringify({ version: 1, id, description: '', ...effect }))
  }

  const skill = { name: '용암 내려찍기', character: 'slime_lava', motion: 'attack', activeStart: 3, hitFrame: 4, activeEnd: 5,
    hitboxes: [{ id: 'attack', from: 3, to: 5, group: 1, box: { x: 8, y: -40, width: 24, height: 28 } }],
    combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' } }, damage: 1, cooldownMs: 600,
    staging: { hitstop: 70, flash: 90, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 60 },
    effects: [{ effect: 'ring-1', at: 'hit', when: 'hit', attach: 'contact' }, { effect: 'dust-1', at: 'frame', frame: 5, when: 'always', attach: 'ground' }] }
  const tooLate = await call('save_skill', { gameId: 'sprite-lab', skill: { ...skill, activeStart: 9, hitFrame: 9, activeEnd: 9, hitboxes: skill.hitboxes.map((box) => ({ ...box, from: 9, to: 9 })) } })
  expect(tooLate.isError).toBe(true)
  expect(tooLate.text).toContain('프레임 수(8)')
  const saved = await call('save_skill', { gameId: 'sprite-lab', skill })
  expect(saved.isError).toBe(false)
  expect(get(saved.json, 'id')).toBe('skill-1')
  const listed = await call('list_effects_skills', { gameId: 'sprite-lab' })
  expect(JSON.stringify(get(listed.json, 'effects', 0, 'usedBy'))).toContain('용암 내려찍기')
})

test('experiment loop: request → result via gym.py → open → frame captures → feedback → next attempt; past attempts stay as they were', async () => {
  const created = await call('create_experiment', { gameId: 'sprite-lab', name: 'Slam feels light', skillId: 'skill-1', target: { name: 'bat_cave' },
    request: { want: '묵직한 내려찍기', problem: '맞는 순간이 약함', keep: '캐릭터 그림과 모션 유지' } })
  expect(created.isError).toBe(false)
  const experimentId = String(get(created.json, 'experimentId'))
  expect(get(created.json, 'attemptId')).toBe('a1')
  const base = { gameId: 'sprite-lab', experimentId }

  const a1 = await call('get_attempt', { ...base, attemptId: 'a1' })
  const bundle = get(a1.json, 'input', 'bundle') as { skill: Record<string, unknown> & { staging: Record<string, number> }; effects: Record<string, unknown>[] }
  expect(get(a1.json, 'input', 'conditions', 'target', 'motion')).toBe('idle')
  expect(get(await call('mark_attempt', { ...base, attemptId: 'a1', status: 'working' }), 'json', 'state')).toBe('working')

  const heavier = { ...bundle, skill: { ...bundle.skill, staging: { ...bundle.skill.staging, hitstop: 140, shake: 4 } } }
  const result = await call('save_attempt_result', { ...base, attemptId: 'a1', summary: '정지 140ms·흔들림 4px', changes: [{ animFrame: 5, text: '맞는 순간 정지 길게' }], bundle: heavier })
  expect(result.isError).toBe(false)
  expect(get(result.json, 'state')).toBe('review')
  const again = await call('save_attempt_result', { ...base, attemptId: 'a1', summary: '덮어쓰기', bundle: heavier })
  expect(again.isError).toBe(true)
  expect(again.text).toContain('already-saved')
  expect(JSON.parse(readFileSync(join(game, 'gym/experiments', experimentId, 'attempts/a1/result.json'), 'utf8')).summary).toBe('정지 140ms·흔들림 4px')
  expect((await call('save_attempt_result', { ...base, attemptId: 'a9', summary: 'x', bundle: heavier })).text).toContain('unknown-attempt')

  // The app shows exactly that attempt's result, in the same Gym screen a person uses.
  const opened = await call('open_attempt', { ...base, attemptId: 'a1', show: 'result' })
  expect(opened.isError).toBe(false)
  expect(get(opened.json, 'stage', 'showing')).toBe('결과 1')
  expect(get(opened.json, 'timeline', 'hitstopMs')).toBe(140)
  // 2026-11-15: the attempt opens on its skill's sheet (스킬 한 장), its replay in place of the sheet's stage.
  await expect(page.getByRole('region', { name: '스킬 화면' })).toBeVisible()
  await expect(page.locator('.fx-miss-tag')).toHaveText('결과 1')

  const shots: Record<string, string> = {}
  for (const moment of ['start', 'before-contact', 'contact', 'after-hitstop', 'end'] as const) {
    const shot = await call('capture_attempt', { ...base, attemptId: 'a1', show: 'result', moment })
    expect(shot.isError).toBe(false)
    expect(shot.image).not.toBeNull()
    expect(get(shot.json, 'stage', 'target', 'attemptId')).toBe('a1')
    expect(get(shot.json, 'stage', 'showing')).toBe('결과 1')
    const png = savePng(`a1-result-${moment}`, shot.image ?? '')
    expect(png.width).toBeGreaterThan(200)
    shots[moment] = shot.image ?? ''
  }
  expect(new Set(Object.values(shots)).size).toBe(5)
  const contact = await call('capture_attempt', { ...base, attemptId: 'a1', show: 'result', moment: 'contact' })
  expect(get(contact.json, 'stage', 'frozen')).toBe(true)
  expect(get(contact.json, 'stage', 'animFrame')).toBe(5)
  expect(get(contact.json, 'stage', 'events')).toContain('주황 충격파')
  const input = await call('capture_attempt', { ...base, attemptId: 'a1', show: 'input', timeMs: 520 })
  expect(get(input.json, 'stage', 'showing')).toBe('요청하기 전 값')
  expect(get(input.json, 'timeline', 'hitstopMs')).toBe(70)
  savePng('a1-input-520ms', input.image ?? '')
  const same = await call('capture_attempt', { ...base, attemptId: 'a1', show: 'result', timeMs: 520 })
  expect(same.image).not.toBe(input.image)
  const windowShot = await call('capture_attempt', { ...base, attemptId: 'a1', show: 'result', moment: 'after-hitstop', area: 'window' })
  expect(windowShot.isError).toBe(false)
  savePng('a1-result-window', windowShot.image ?? '')

  expect((await call('add_feedback', { ...base, attemptId: 'a1', text: '정지 직후 먼지가 늦게 나옴', animFrame: 6, timeMs: 640, phase: '회복' })).isError).toBe(false)
  await expect(page.locator('.xp-feedback li').filter({ hasText: '정지 직후 먼지가 늦게 나옴' }).locator('.xp-ai')).toHaveText('AI')

  const next = await call('request_attempt', { ...base, request: { want: '먼지를 맞는 순간에', problem: '', keep: '정지 유지' }, fromAttempt: 'a1' })
  expect(get(next.json, 'attemptId')).toBe('a2')
  const a2 = await call('get_attempt', { ...base, attemptId: 'a2' })
  const carried = get(a2.json, 'input', 'bundle') as typeof bundle
  expect(carried.skill.staging.hitstop).toBe(140)
  expect(JSON.stringify(get(a2.json, 'input', 'inheritedFeedback'))).toContain('AI')
  const otherActor = await call('save_attempt_result', { ...base, attemptId: 'a2', summary: 'x', bundle: { ...carried, skill: { ...carried.skill, character: 'bat_cave', motion: 'attack' } } })
  expect(otherActor.text).toContain('changed-actor')
  expect(existsSync(join(game, 'gym/experiments', experimentId, 'attempts/a2/result.json'))).toBe(false)
  const flashier = { ...carried, skill: { ...carried.skill, staging: { ...carried.skill.staging, flash: 160 }, effects: (carried.skill.effects as Record<string, unknown>[]).map((item) => item.effect === 'dust-1' ? { ...item, at: 'hit', when: 'hit' } : item) } }
  expect(get((await call('save_attempt_result', { ...base, attemptId: 'a2', summary: '먼지를 맞는 순간으로', bundle: flashier })).json, 'state')).toBe('review')

  // Opening the past attempt shows attempt 1, not the newest one.
  await call('open_attempt', { ...base, attemptId: 'a1', show: 'result' })
  await expect(page.locator('.sk-history li[data-current=true]')).toContainText('내 요청 1')
  await expect(page.locator('.fx-miss-tag')).toHaveText('결과 1')
  const compare = await call('capture_attempt', { ...base, attemptId: 'a2', show: 'attempt', compareAttempt: 'a1', moment: 'contact' })
  expect(get(compare.json, 'stage', 'showing')).toBe('비교: 결과 1')
  await expect(page.locator('.sk-history li[data-current=true]')).toContainText('내 요청 2')

  // Fast calls are answered one by one, each with its own attempt.
  const [x, y] = await Promise.all([
    call('capture_attempt', { ...base, attemptId: 'a1', show: 'result', moment: 'after-hitstop' }),
    call('capture_attempt', { ...base, attemptId: 'a2', show: 'result', moment: 'after-hitstop' })
  ])
  expect(get(x.json, 'stage', 'target', 'attemptId')).toBe('a1')
  expect(get(y.json, 'stage', 'target', 'attemptId')).toBe('a2')
  savePng('a2-result-after-hitstop', y.image ?? '')

  // Playback control returns what the stage actually does; a person keeps using the same screen.
  await page.clock.install()
  const playing = await call('control_playback', { action: 'play', loop: true, speed: 0.5 })
  expect(get(playing.json, 'stage', 'playing')).toBe(true)
  expect(get(playing.json, 'stage', 'speed')).toBe(0.5)
  const paused = await call('control_playback', { action: 'pause', animFrame: 3 })
  expect(get(paused.json, 'stage', 'playing')).toBe(false)
  expect(get(paused.json, 'stage', 'animFrame')).toBe(3)
  await page.clock.runFor(200)
  expect(get((await call('control_playback', {})).json, 'stage', 'timeMs')).toBe(get(paused.json, 'stage', 'timeMs'))
  await page.getByRole('region', { name: '결과 재생' }).getByRole('button', { name: '다음 프레임', exact: true }).click()
  await expect(page.locator('.fx-readout b')).toHaveText('프레임 4')
  await page.screenshot({ path: test.info().outputPath('1440-app-after-mcp-open.png') })

  // A feedback the user is typing blocks switching to another attempt; clearing it lets the request through.
  const typing = page.getByLabel('피드백', { exact: true })
  await typing.fill('직접 쓰는 중')
  const blocked = await call('open_attempt', { ...base, attemptId: 'a1', show: 'result' })
  expect(blocked.isError).toBe(true)
  expect(blocked.text).toContain('user-editing')
  await expect(typing).toHaveValue('직접 쓰는 중')
  await typing.fill('')
  expect((await call('open_attempt', { ...base, attemptId: 'a1', show: 'result' })).isError).toBe(false)

  // The attempt the AI opened is shown once: the menu's 스킬·이펙트 opens the library again, not that attempt.
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await menu.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await expect(page.getByRole('region', { name: '스킬 화면' })).toHaveCount(0)
  await expect(page.locator('.fx-miss-tag')).toHaveCount(0)

  // Restart: the old connection is gone, the new one is found on the next call, and everything comes back from files.
  await app?.close()
  app = null
  const closed = await call('workbench_status')
  expect(closed.isError).toBe(true)
  expect(closed.text).toContain('app-not-running')
  await launch()
  const reopened = await call('get_experiment', base)
  const attempts = get(reopened.json, 'attempts') as { id: string; state: string; feedback: { by: string }[] }[]
  expect(attempts.map((item) => [item.id, item.state])).toEqual([['a1', 'review'], ['a2', 'review']])
  expect(attempts[0].feedback[0].by).toBe('AI')
  for (const [file, hash] of hashes) expect(sha(file)).toBe(hash)
})

test('the same attempt reopens in place over the guide; other dialogs stay and refuse; window captures and saves run one at a time', async () => {
  const experimentId = String(get((await call('list_experiments', { gameId: 'sprite-lab' })).json, 'experiments', 0, 'id'))
  const base = { gameId: 'sprite-lab', experimentId }
  const a2 = { ...base, attemptId: 'a2', show: 'result' }
  // 2026-11-25 (ux-redesign U0): "?" opens this screen's help in the side panel; the full guide opens from there.
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  const openGuide = async (): Promise<void> => {
    const help = page.getByRole('region', { name: '이 화면 도움말' })
    if (await help.count() === 0) await helpButton.click()
    await help.getByRole('button', { name: '사용자 가이드 열기', exact: true }).click()
  }
  const guide = page.getByRole('dialog', { name: '사용자 가이드' })
  const typing = page.getByLabel('피드백', { exact: true })
  const halfSpeed = page.getByRole('region', { name: '결과 재생' }).getByRole('group', { name: '속도' }).getByRole('button', { name: '0.5×' })
  const windowNow = async (): Promise<PNG> => PNG.sync.read(Buffer.from(await app?.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')) ?? '', 'base64'))

  // The user works on the attempt the AI opened: half speed, a feedback being typed (not saved yet).
  expect((await call('open_attempt', a2)).isError).toBe(false)
  await halfSpeed.click()
  await typing.fill('맞는 순간 고리가 작음')
  // The top bar scrolls with the page: reaching the guide button scrolls back up, so the reference is taken from there.
  await helpButton.scrollIntoViewIfNeeded()
  const reference = await call('capture_attempt', { ...a2, moment: 'contact', area: 'window' })
  expect(reference.isError).toBe(false)
  const referencePng = savePng('same-attempt-window-reference', reference.image ?? '')

  // Guide open, the AI opens the same attempt again: the guide closes and the stage is not rebuilt.
  await openGuide()
  await expect(guide).toBeVisible()
  const reopened = await call('open_attempt', a2)
  expect(reopened.isError).toBe(false)
  await expect(guide).toHaveCount(0)
  expect(get(reopened.json, 'screen', 'modal')).toBeNull()
  expect(get(reopened.json, 'stage', 'speed')).toBe(0.5)
  await expect(halfSpeed).toHaveAttribute('aria-pressed', 'true')
  await expect(typing).toHaveValue('맞는 순간 고리가 작음')

  // Guide open, a window capture of the same attempt: the guide closes first and is not in the picture.
  // (2026-11-17) The guide floats over part of the window without a backdrop, so less of the picture changes.
  // (2026-11-25, U3) Measured where the guide is: how much of the rest changes depends on the screen behind it.
  await openGuide()
  await expect(guide).toBeVisible()
  const guideBox = (await guide.boundingBox())!
  const cssWidth = await page.evaluate(() => innerWidth)
  // Measured 0.47 inside the guide (2026-11-25): a guide drawn only in half (about 0.24) stays under 0.35.
  expect(differIn(await windowNow(), referencePng, guideBox, cssWidth)).toBeGreaterThan(0.35)
  const shot = await call('capture_attempt', { ...a2, moment: 'contact', area: 'window' })
  expect(shot.isError).toBe(false)
  await expect(guide).toHaveCount(0)
  expect(differ(savePng('same-attempt-window-after-guide', shot.image ?? ''), referencePng)).toBeLessThan(0.02)
  await expect(typing).toHaveValue('맞는 순간 고리가 작음')

  // Only the "?" help open (no guide): showing the attempt and a window capture close it too (U0 review).
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  await helpButton.click()
  await expect(help).toBeVisible()
  expect((await call('open_attempt', a2)).isError).toBe(false)
  await expect(help).toHaveCount(0)
  await helpButton.click()
  await expect(help).toBeVisible()
  const helpShot = await call('capture_attempt', { ...a2, moment: 'contact', area: 'window' })
  expect(helpShot.isError).toBe(false)
  await expect(help).toHaveCount(0)
  expect(differ(savePng('same-attempt-window-after-help', helpShot.image ?? ''), referencePng)).toBeLessThan(0.02)
  await expect(typing).toHaveValue('맞는 순간 고리가 작음')
  await typing.fill('')

  // Settings open: it is not closed, nothing is shown or navigated under it; the stage already on screen can be captured.
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.locator('dialog.settings')
  await expect(settings).toBeVisible()
  const a1 = { ...base, attemptId: 'a1', show: 'result' }
  for (const [tool, args] of [['open_attempt', a2], ['open_attempt', a1], ['capture_attempt', { ...a2, moment: 'contact', area: 'window' }], ['capture_attempt', { ...a1, moment: 'contact' }]] as const) {
    const refused = await call(tool, args)
    expect(refused.isError).toBe(true)
    expect(refused.text).toContain('modal-open')
    expect(refused.text).toContain('게임 설정')
  }
  const stageOnly = await call('capture_attempt', { ...a2, moment: 'contact' })
  expect(stageOnly.isError).toBe(false)
  expect(stageOnly.image).not.toBeNull()
  expect(String(get((await call('workbench_status')).json, 'screen', 'modal'))).toContain('게임 설정')
  await expect(settings).toBeVisible()
  await expect(page.locator('.fx-miss-tag')).toHaveText('결과 2')
  await page.screenshot({ path: test.info().outputPath('1440-settings-open-refused.png') })
  await settings.getByRole('button', { name: '닫기', exact: true }).first().click()
  await expect(settings).toHaveCount(0)

  // Window captures sent together come back one by one, each the same picture as when captured alone.
  const targets = [{ ...base, attemptId: 'a1', show: 'input', moment: 'start' }, { ...a2, moment: 'contact' }, { ...a1, moment: 'end' }]
  const alone: PNG[] = []
  for (const [index, target] of targets.entries()) {
    const one = await call('capture_attempt', { ...target, area: 'window' })
    expect(one.isError).toBe(false)
    alone.push(savePng(`window-alone-${index + 1}`, one.image ?? ''))
  }
  const together = await Promise.all(targets.map((target) => call('capture_attempt', { ...target, area: 'window' })))
  for (const [index, one] of together.entries()) {
    expect(one.isError).toBe(false)
    expect(get(one.json, 'stage', 'target', 'attemptId')).toBe(targets[index].attemptId)
    const distances = alone.map((picture) => differ(savePng(`window-together-${index + 1}`, one.image ?? ''), picture))
    expect(distances[index]).toBeLessThan(0.01)
    for (const [other, distance] of distances.entries()) if (other !== index) expect(distance).toBeGreaterThan(distances[index])
  }

  // Two results for the same new attempt sent together: one is saved whole, the other is refused.
  const a3 = await call('request_attempt', { ...base, request: { want: '고리를 조금 더 크게', problem: '', keep: '정지 유지' }, fromAttempt: 'a2' })
  expect(get(a3.json, 'attemptId')).toBe('a3')
  const start = get((await call('get_attempt', { ...base, attemptId: 'a3' })).json, 'input', 'bundle') as { skill: Record<string, unknown> & { staging: Record<string, number> }; effects: unknown[] }
  const variant = (hitstop: number): Record<string, unknown> => ({ ...start, skill: { ...start.skill, staging: { ...start.skill.staging, hitstop } } })
  const saves = await Promise.all([90, 180].map((hitstop) => call('save_attempt_result', { ...base, attemptId: 'a3', summary: `정지 ${hitstop}`, bundle: variant(hitstop) })))
  expect(saves.filter((outcome) => !outcome.isError)).toHaveLength(1)
  expect(saves.find((outcome) => outcome.isError)?.text).toContain('already-saved')
  const folder = join(game, 'gym/experiments', experimentId, 'attempts/a3')
  const saved = JSON.parse(readFileSync(join(folder, 'result.json'), 'utf8')) as { summary: string; bundle: { skill: { staging: { hitstop: number } } } }
  expect(saved.summary).toBe(`정지 ${saved.bundle.skill.staging.hitstop}`)
  expect(readdirSync(join(folder, 'work')).filter((name) => name.startsWith('mcp-result-'))).toHaveLength(1)
  expect(get((await call('get_attempt', { ...base, attemptId: 'a3' })).json, 'attempt', 'state')).toBe('review')
  for (const [file, hash] of hashes) expect(sha(file)).toBe(hash)
})
