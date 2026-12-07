import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { agentTargetKey, type AgentRunView } from '../../src/shared/agents'
import { ANIMATION_PRESETS } from '../../src/shared/animation'
import type { WorkbenchApi } from '../../src/shared/contracts/api'
import { EVENTS, IPC } from '../../src/shared/ipc'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'

const APP = join(__dirname, '../..')
const REPO = join(APP, '..')
let root = '', game = ''
let app: ElectronApplication
let page: Page

const python = process.env.WB_TEST_PYTHON ?? 'python3'
const clip = (args: string[]) => promisify(execFile)(python, [join(REPO, 'tools/animate/clip.py'), ...args], { cwd: REPO, timeout: 150_000 })
  .catch((e: { stdout?: string; stderr?: string }) => { throw new Error(`${e.stdout ?? ''}\n${e.stderr ?? ''}`) })

function writeHumanCheck(dir: string, frameSets: number[][]): void {
  writeFileSync(join(dir, 'human-check.json'), JSON.stringify({
    version: 1, stage: 'animation',
    subject: [{ path: 'sheet.png', sha256: createHash('sha256').update(readFileSync(join(dir, 'sheet.png'))).digest('hex') }],
    items: ['디딘 발', '어깨의 높이', '팔의 무게'].map((what, index) => ({
      id: `check-${index}`, what, why: '무게가 실린 자리를 확인', where: [{ frames: frameSets[index] }]
    }))
  }))
}

function manualSave(dir: string, lua: string) {
  const script = join(dir, 'manual.lua')
  writeFileSync(script, lua)
  return promisify(execFile)(python, ['-c', 'import aseprite_io, sys; aseprite_io.run(sys.argv[1:])',
    '-b', '--script-param', `file=${join(dir, 'draft.aseprite')}`, '--script', script], { cwd: join(REPO, 'tools/make') })
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-animation-ui-'))
  game = join(root, 'game')
  const asset = join(game, 'assets/characters/hero')
  mkdirSync(asset, { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Animation Test"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
  const png = new PNG({ width: 80, height: 96 })
  for (let y=16;y<88;y++) for (let x=28;x<52;x++) png.data.set([48,64,80,255], (y*80+x)*4)
  writeFileSync(join(asset, 'base.png'), PNG.sync.write(png))
  writeFileSync(join(asset, 'asset.json'), JSON.stringify({ version: 1, displayName: '테스트 기사', motions: { base: { frameWidth: 80, frameHeight: 96, frameCount: 1 } } }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'animation', path: game, name: 'Animation Test', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'animation', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key,value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP, env: { ...env, WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: join(root, 'agent-script.json') } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})
test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('request → real Aseprite import/export → playback review → additive registration', async ({}, info) => {
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]').click()
  await expect(page.getByText('base_n.png(노멀맵)를 넣으면 빛 계산이 켜집니다.', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '빛', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  // 2차 V1 (Asset-AnimNew): the request is a form in the side panel; the stage stays beside it and the 화면 머리 says
  // what is written, with 제작 요청 만들기 as its 주 버튼.
  const form = page.getByRole('region', { name: '새 동작 요청' })
  const head = page.locator('.review-screen .screen-head')
  const workspacePlayer = page.getByRole('main', { name: '그림 작업 공간' })
  await expect(form).toBeVisible()
  await expect(head.locator('.screen-head-status')).toContainText('새 동작 요청')
  await expect(head.locator('.screen-head-status')).toContainText('기준 그림에서 시작')
  await expect(workspacePlayer).toBeVisible()
  // The hero's base motion is one picture: the first frame is selected without a numeric frame picker.
  await expect(form.getByRole('spinbutton', { name: '기준 프레임', exact: true })).toHaveCount(0)
  await expect(form.getByText('기준 그림 · 1번 프레임', { exact: true })).toBeVisible()
  await expect(form.getByRole('button', { name: '핵심 자세 잡기' })).toHaveCount(0)
  const create = head.getByRole('button', { name: '제작 요청 만들기', exact: true })
  const purpose = form.getByRole('textbox', { name: '동작 목적' })
  const attack = form.getByRole('button', { name: '공격', exact: true })
  await attack.click()
  await expect(form.getByText('공격 · attack', { exact: true })).toBeVisible()
  const defaultPurpose = await purpose.inputValue()
  const requestHeight = () => form.evaluate((element) => element.getBoundingClientRect().height)
  const attackHeight = await requestHeight()
  await purpose.fill('고친 목적')
  await form.getByRole('button', { name: '직접 적기', exact: true }).click()
  // 3차 문제 5 (tide-cliffs 점프): 직접 적기 starts from the last chip's cuts, time and loop and lets them change.
  await expect(form.getByRole('spinbutton', { name: '프레임 수' })).toHaveValue('8')
  await expect(form.getByRole('spinbutton', { name: '한 프레임 기본 시간(ms)' })).toHaveValue('90')
  await expect(form.getByRole('checkbox', { name: '반복 재생' })).not.toBeChecked()
  expect(await requestHeight()).toBe(attackHeight)
  await expect(form.getByText('에이전트에게 맡기기', { exact: true })).toBeVisible()
  const name = form.getByRole('textbox', { name: '게임에서 쓰는 이름' })
  await expect(name).toHaveValue('')
  await expect(purpose).toHaveValue('')
  await name.fill('backflip')
  await expect(create).toBeDisabled()
  await purpose.fill('뒤로 돌아 착지하는 동작')
  await expect(create).toBeEnabled()
  await attack.click()
  await expect(purpose).toHaveValue(defaultPurpose)
  expect(await requestHeight()).toBe(attackHeight)
  await purpose.fill('검을 휘둘러 마지막 자세에서 멈춥니다.')
  await expect(create).toBeDisabled()
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`request-${width}.png`) })
  }
  await form.getByRole('radio', { name: '팔·무기 휘두르기', exact: true }).click()
  await form.getByText('경로 첨부 (선택)', { exact: true }).click()
  await expect(form.getByText('스킬·이펙트에서 그린 칼 궤적을 붙이면', { exact: false })).toBeVisible()
  await expect(form.getByText('무기 부위가 없어 궤적을 무기 끝과 맞춰 볼 수 없습니다')).toBeVisible()
  await form.getByRole('button', { name: '경로 그리기', exact: true }).click()
  const pathEditor = page.getByRole('dialog', { name: '경로 그리기' })
  await expect(pathEditor.getByLabel('기준 캐릭터')).toHaveValue('hero')
  await pathEditor.press('Escape')
  await expect(pathEditor).toBeHidden()
  await expect(purpose).toHaveValue('검을 휘둘러 마지막 자세에서 멈춥니다.')
  await form.getByRole('button', { name: '경로 그리기', exact: true }).click()
  const canvas = pathEditor.getByLabel('경로 캔버스')
  await expect(canvas).toHaveAttribute('aria-disabled', 'false')
  const bounds = (await canvas.boundingBox())!
  const startX = bounds.x + bounds.width / 2
  const startY = bounds.y + bounds.height * 0.6
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 32, startY - 12, { steps: 8 })
  await page.mouse.up()
  await pathEditor.getByLabel('경로 이름').fill('몸 경로 시험')
  await pathEditor.getByRole('button', { name: '몸이 움직이는 길', exact: true }).click()
  await pathEditor.getByLabel('전체 길이(ms)').fill('540')
  await pathEditor.getByRole('button', { name: '경로 판 저장', exact: true }).click()
  await expect(pathEditor.getByText('1판을 저장했습니다.', { exact: true })).toBeVisible()
  await pathEditor.press('Escape')
  await expect(pathEditor).toBeHidden()
  await expect(purpose).toHaveValue('검을 휘둘러 마지막 자세에서 멈춥니다.')
  await form.getByLabel('경로와 저장한 차례').selectOption({ label: '몸 경로 시험 · 저장한 차례 1' })
  await form.getByRole('spinbutton', { name: '시작 컷', exact: true }).fill('2')
  await expect(form.getByText('컷 사이 540ms · 원본 경로 540ms', { exact: false })).toBeVisible()
  await form.getByRole('button', { name: '경로 첨부', exact: true }).click()
  await head.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()
  // The new request opens as the asset's 새 동작 확인 screen (Asset-MotionReview): not run yet, 실행 is its 주 버튼.
  const list = page.getByRole('navigation', { name: '동작' })
  await expect(list.getByRole('button', { name: /^attack/ })).toHaveAttribute('aria-current', 'true')
  await expect(head.locator('h1')).toHaveText(/ · 공격 \(attack\)$/)
  await expect(head.locator('.screen-head-status')).toContainText('실행 기다림')
  await expect(page.getByText('요청을 저장했습니다. 실행을 누르면 에이전트가 시작합니다.', { exact: true })).toBeVisible()
  await expect(head.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  const runningTarget = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const [job] = await wb.animationList('animation', 'hero')
    return { kind: 'animation' as const, gameId: 'animation', asset: 'hero', id: job.spec.id }
  })
  const runningPreview: AgentRunView = {
    id: 'run-preview', key: agentTargetKey(runningTarget), target: runningTarget, agent: 'claude', state: 'running',
    stopping: false, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, activity: '', reason: null, denied: []
  }
  await app.evaluate(({ BrowserWindow }, value) => {
    BrowserWindow.getAllWindows()[0].webContents.send('wb:agent-run', value)
  }, runningPreview)
  await expect(page.getByRole('img', { name: '요청 당시 기준 그림', exact: true })).toBeVisible()
  await expect(page.getByText('에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.', { exact: true })).toBeVisible()
  await app.evaluate(({ BrowserWindow }, value) => {
    BrowserWindow.getAllWindows()[0].webContents.send('wb:agent-run', value)
  }, { ...runningPreview, state: 'succeeded', endedAt: new Date().toISOString(), exitCode: 0 })
  await expect(page.getByText('요청을 저장했습니다. 실행을 누르면 에이전트가 시작합니다.', { exact: true })).toBeVisible()
  const panel = page.getByRole('complementary', { name: '옆 패널' })
  await panel.getByText('직접 실행하기', { exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Codex 명령 복사' })).toBeHidden()
  await expect(panel.getByRole('button', { name: '작업 지시 복사', exact: true })).toBeVisible()
  await panel.locator('.handoff-manual').getByText('상세 보기', { exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Codex 명령 복사' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Claude 명령 복사' })).toBeVisible()
  const animationRoot = join(game, 'art/make/.animations')
  const assetRoot = join(animationRoot, readdirSync(animationRoot)[0])
  const dir = join(assetRoot, readdirSync(assetRoot)[0])
  const handoff = panel.getByRole('region', { name: '에이전트 실행' })
  await handoff.getByRole('button', { name: '작업 지시 복사', exact: true }).click()
  const requestText = readFileSync(join(dir, 'request.md'), 'utf8')
  expect(requestText).toContain('- 목적: 검을 휘둘러 마지막 자세에서 멈춥니다.')
  await expect.poll(() => app.evaluate(async ({ clipboard }, text) => (await clipboard.readText()) === text, requestText)).toBe(true)
  for (const agent of ['Codex', 'Claude']) {
    await handoff.getByRole('button', { name: `${agent} 명령 복사`, exact: true }).click()
    await expect.poll(() => app.evaluate(async ({ clipboard }, expected) => {
      const copied = await clipboard.readText()
      return copied.includes(expected.command) && copied.includes(expected.directory)
    }, { command: agent === 'Codex' ? 'codex exec' : 'claude', directory: dir })).toBe(true)
  }
  expect(existsSync(join(dir, 'draft.aseprite'))).toBe(false)
  const original = readFileSync(join(game, 'assets/characters/hero/base.png'))
  // Deliberately simple transport fixture: this checks real file/timing integrity, not AI art quality.
  const png = new PNG({ width: 80*8, height: 96 })
  for (let i=0;i<8;i++) for (let y=16;y<88;y++) for (let x=28+i;x<52+i;x++) png.data.set([48,64,80,255], (y*png.width+i*80+x)*4)
  writeFileSync(join(dir, 'raw.png'), PNG.sync.write(png))
  const cli = (args: string[]) => promisify(execFile)(process.env.WB_TEST_PYTHON ?? 'python3', [join(REPO, 'tools/animate/clip.py'), ...args], { cwd: REPO, timeout: 150_000 })
  // Start explicitly so the app's file watcher recognizes this externally run job.
  await cli(['start', dir])
  const live = page.locator('.animation-working-stage')
  const liveStrip = live.getByRole('group', { name: '작업 중 프레임' })
  await expect(live.getByText('아직 만든 프레임이 없습니다', { exact: true })).toBeVisible()
  await expect(liveStrip.locator('canvas')).toHaveCount(8)
  await expect(liveStrip.getByText('8 · 아직', { exact: true })).toBeVisible()
  const liveLayout = async (width: number) => {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
    await expect.poll(() => live.evaluate((stage) => {
      const bounds = stage.getBoundingClientRect()
      return [...stage.querySelectorAll('canvas')].every((canvas) => {
        const box = canvas.getBoundingClientRect()
        return box.width > 0 && box.x >= bounds.left && box.right <= bounds.right
          && box.y >= bounds.top && box.bottom <= bounds.bottom
      })
    })).toBe(true)
    return live.locator('canvas').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().toJSON()))
  }
  const narrow = await liveLayout(1100)
  const wide = await liveLayout(1440)
  await cli(['import', dir, join(dir, 'raw.png'), '--columns', '8'])
  expect(existsSync(join(dir, 'draft.aseprite'))).toBe(true)
  await expect(live.getByText('지금까지 만든 프레임 8컷', { exact: true })).toBeVisible()
  await expect(liveStrip.getByText('8', { exact: true })).toBeVisible()
  const lastFrameAlpha = () => liveStrip.locator('canvas').last().evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3])
  await expect.poll(lastFrameAlpha).toBe(255)
  // Hold the next bitmap decode across an actual edit. The previous image and status must stay visible.
  type DecodeGate = { pending?: boolean; release?: () => void }
  await page.evaluate(() => {
    const gate = window as unknown as DecodeGate
    const decode = window.createImageBitmap
    const waiting = new Promise<void>((resolve) => {
      gate.release = () => { window.createImageBitmap = decode; resolve() }
    })
    window.createImageBitmap = new Proxy(decode, {
      async apply(target, receiver, args: unknown[]) {
        gate.pending = true
        await waiting
        return Reflect.apply(target, receiver, args)
      }
    })
  })
  try {
    await manualSave(dir, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(8)
cel.position = Point(cel.position.x + 24, cel.position.y)
sprite:saveAs(app.params.file)
`)
    await expect.poll(() => page.evaluate(() => (window as unknown as DecodeGate).pending)).toBe(true)
    await expect(live.getByText('지금까지 만든 프레임 8컷', { exact: true })).toBeVisible({ timeout: 1000 })
    expect(await lastFrameAlpha()).toBe(255)
  } finally {
    await page.evaluate(() => (window as unknown as DecodeGate).release?.())
  }
  await expect.poll(lastFrameAlpha).toBe(0)
  expect(wide.every((cell) => cell.width === 160)).toBe(true)
  expect(new Set(wide.slice(1).map((cell) => cell.y)).size).toBe(3)
  await expect.poll(() => liveLayout(1440)).toEqual(wide)
  await expect.poll(() => liveLayout(1100)).toEqual(narrow)
  writeFileSync(join(dir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
  await cli(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
  rmSync(join(dir, '.sealed'), { recursive: true }) // Start with a pre-snapshot result; recheck seals the next one.
  await expect(list.getByRole('button', { name: /^attack/ })).toContainText('내 차례')
  await expect(page.getByLabel('만든 동작 미리보기')).toBeVisible()
  const publish = head.getByRole('button', { name: '이대로 쓰기', exact: true })
  await expect(publish).toBeDisabled()
  // A key used on a frame stays there: Space presses its frame button, not the player of the asset screen.
  const stagePart = page.getByRole('main', { name: '결정' })
  await stagePart.getByRole('button', { name: '제작 프레임 4', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(page.locator('.read-bar')).toContainText('4 / 8')
  await expect(page.locator('.read-bar')).toContainText('90ms')
  const pathToggle = page.getByLabel('경로와 칼끝 겹쳐 보기')
  await pathToggle.check()
  await expect(stagePart.locator('.animation-path-line')).toBeVisible()
  await expect(stagePart.locator('.animation-path-origin')).toHaveAttribute('cx', '41')
  await expect(page.getByText('180ms · 경로', { exact: false })).toBeVisible()
  await expect(page.getByText('이 동작에는 끝점을 계산할 부위 리그가 없습니다.')).toBeVisible()
  await pathToggle.uncheck()
  await expect(stagePart.locator('.animation-path-line')).toHaveCount(0)
  const cut = panel.getByRole('img', { name: '4번 생성 원본 컷', exact: true })
  await expect(cut).toBeVisible()
  await expect.poll(() => cut.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(80)
  await expect(panel.getByRole('img', { name: '등록 기준 그림', exact: true })).toHaveCount(0)
  await panel.getByText('참고 그림 · 4번', { exact: true }).click()
  await expect(cut).toBeHidden()
  await panel.getByText('참고 그림 · 4번', { exact: true }).click()
  await expect(cut).toBeVisible()
  await stagePart.getByLabel('이전 프레임 겹쳐 보기').check()
  // The review is 할 일's screen (Todo-Anim): the frame picked by hand stays outlined while the clip plays on.
  const frames = stagePart.getByRole('group', { name: '제작 프레임' })
  await expect(frames.getByRole('button', { name: '제작 프레임 4', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.read-bar').getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(() => page.locator('.read-bar b').first().textContent()).not.toBe('4 / 8')
  await expect(frames.getByRole('button', { name: '제작 프레임 4', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(frames.getByRole('button', { pressed: true })).toHaveCount(1)
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    // The side panel and the stage column never overflow sideways either (V1 review P3-1).
    for (const part of [page.getByRole('complementary', { name: '옆 패널' }), stagePart]) expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const stage = stagePart.locator('.animation-stage')
    expect(await stage.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true)
    const referenceBox = await stagePart.getByLabel('요청 당시 기준 그림').boundingBox()
    const outputBox = await stagePart.getByLabel('만든 동작 미리보기').boundingBox()
    expect(referenceBox).not.toBeNull()
    expect(outputBox).not.toBeNull()
    expect(Math.abs(referenceBox!.y - outputBox!.y)).toBeLessThan(1)
    expect(referenceBox!.height).toBe(outputBox!.height)
    await page.screenshot({ path: info.outputPath(`review-${width}.png`) })
  }
  const time = frames.getByRole('spinbutton', { name: '4번 프레임 미리 보기 시간(ms)', exact: true })
  const sheetPath = join(dir, 'sheet.png')
  const sealPath = join(dir, 'result.json')
  const previousSheet = readFileSync(sheetPath)
  const previousSeal = readFileSync(sealPath)
  const target = { kind: 'animation' as const, gameId: 'animation', asset: 'hero', id: basename(dir) }
  const run: AgentRunView = {
    id: 'run-attack', key: agentTargetKey(target), target, agent: 'claude', state: 'running',
    stopping: false, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, activity: '결과 정리 중', reason: null, denied: []
  }
  const sendRun = (next: AgentRunView) => app.evaluate(({ BrowserWindow }, value) => {
    BrowserWindow.getAllWindows()[0].webContents.send('wb:agent-run', value)
  }, next)
  await sendRun(run)
  await manualSave(dir, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(4)
cel.position = Point(cel.position.x, cel.position.y + 1)
sprite.frames[4].duration = 0.15
sprite:saveAs(app.params.file)
`)
  const recheck = head.getByRole('button', { name: '고친 그림 다시 검사', exact: true })
  const revert = head.getByRole('button', { name: '고치기 전으로', exact: true })
  await expect(head).toContainText('에이전트 마무리 중')
  await expect(publish).toHaveCount(0)
  await expect(recheck).toHaveCount(0)
  await sendRun({ ...run, state: 'succeeded', endedAt: new Date().toISOString(), exitCode: 0 })
  await expect(head).toContainText('손으로 고친 뒤 아직 검사하지 않음')
  await expect(revert).toHaveCount(0)
  await expect(list.getByRole('button', { name: /^attack/ })).toContainText('고친 뒤 검사 전')
  await expect(page.getByText(/^수정 대상 · /)).toHaveCount(0)
  await expect(stagePart.getByLabel('만든 동작 미리보기')).toBeVisible()
  await expect(time).toHaveValue('90')
  await expect(publish).toHaveCount(0)
  await expect(head.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
  await recheck.click()
  await expect(page.getByRole('status', { name: '고친 그림 검사' })).toContainText(
    '컷 시간이 지난 검사와 다릅니다. Aseprite에서 시간을 되돌리고 다시 검사하세요. 시간은 그다음 앱의 컷별 시간에서 바꾸세요.'
  )
  expect(readFileSync(sealPath)).toEqual(previousSeal)
  expect(readFileSync(sheetPath)).toEqual(previousSheet)
  await manualSave(dir, `
local sprite = app.open(app.params.file)
sprite.frames[4].duration = 0.09
sprite:saveAs(app.params.file)
`)
  const editedDraft = readFileSync(join(dir, 'draft.aseprite'))
  await recheck.click()
  await expect(publish).toBeDisabled()
  expect(readFileSync(join(dir, 'draft.aseprite'))).toEqual(editedDraft)
  expect(readFileSync(sheetPath)).not.toEqual(previousSheet)
  expect(JSON.parse(readFileSync(sealPath, 'utf8'))).toMatchObject({
    review: JSON.parse(previousSeal.toString('utf8')).review, verdict: 'draft', durations: Array(8).fill(90)
  })
  const confirmed = head.getByRole('checkbox', { name: '재생·정지하며 확인함' })
  await expect(confirmed).toBeEnabled()
  const recheckedSheet = readFileSync(sheetPath)
  const recheckedSeal = readFileSync(sealPath)
  await manualSave(dir, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(4)
cel.position = Point(cel.position.x, cel.position.y + 1)
sprite:saveAs(app.params.file)
`)
  const secondEdit = readFileSync(join(dir, 'draft.aseprite'))
  expect(secondEdit).not.toEqual(editedDraft)
  await expect(revert).toBeVisible()
  await revert.click()
  await expect(confirmed).toBeEnabled()
  await expect(revert).toHaveCount(0)
  await expect(page.getByRole('status', { name: '고친 그림 검사' })).toHaveText(
    '고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.'
  )
  const sealed = join(dir, '.sealed')
  const undone = readdirSync(sealed).filter(name => name.startsWith('undone-'))
  expect(undone).toHaveLength(1)
  expect(readFileSync(join(sealed, undone[0]))).toEqual(secondEdit)
  expect(readFileSync(join(dir, 'draft.aseprite'))).toEqual(editedDraft)
  expect(readFileSync(sheetPath)).toEqual(recheckedSheet)
  expect(readFileSync(sealPath)).toEqual(recheckedSeal)
  await confirmed.check()
  await expect(publish).toBeEnabled()
  await frames.getByRole('button', { name: '제작 프레임 4', exact: true }).click()
  await time.fill('175')
  await expect(page.locator('.read-bar')).toContainText('175ms')
  await expect(stagePart.getByText('미리 보기 시간(등록에 반영 안 됨)', { exact: true })).toBeVisible()
  await time.press('Enter')
  await time.press('r')
  await expect(time).toBeFocused()
  await expect(publish).toBeEnabled()
  await time.press('Escape')
  await expect(time).not.toBeFocused()
  expect(existsSync(join(game, 'assets/characters/hero/attack.png'))).toBe(false)
  await stagePart.getByRole('button', { name: '원래대로', exact: true }).click()
  await expect(time).toHaveValue('90')
  await expect(stagePart.getByText('미리 보기 시간(등록에 반영 안 됨)', { exact: true })).toBeHidden()
  await time.fill('175')
  await expect(publish).toHaveAttribute('title', '저장된 원래 시간으로 게임에 넣습니다.')
  await publish.click()
  // Registered: the asset screen shows the new motion, played once to its last frame (loop off).
  await expect(form).toHaveCount(0)
  await expect(list.getByRole('button', { name: /^attack/ })).toHaveAttribute('aria-current', 'true')
  expect(readFileSync(join(game, 'assets/characters/hero/base.png'))).toEqual(original)
  const layout: unknown = JSON.parse(readFileSync(join(game, 'assets/characters/hero/asset.json'), 'utf8'))
  expect(layout).toMatchObject({ motions: { base: { frameCount: 1 }, attack: { frameWidth: 80, frameHeight: 96, frameCount: 8, durations: Array(8).fill(90), loop: false } } })
  const read = workspacePlayer.locator('.read-bar')
  await expect(read).toContainText('90ms')
  await expect(read.getByText('8 / 8', { exact: true })).toBeVisible()
  const play = read.getByRole('button', { name: '재생', exact: true })
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  await play.click()
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  await expect(read.getByText('8 / 8', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('registered.png') })

  // A key in the form stays there (Space presses its button, not 재생); Esc closes the form.
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  await form.getByRole('button', { name: '대기', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(read.getByRole('button', { name: '재생', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(head.getByRole('button', { name: '애니메이션 만들기', exact: true })).toBeVisible()
})

test('자동 실행이 끝나면 동작 확인의 이어서 작업 안내가 사라진다', async () => {
  const motion = 'auto_review'
  const release = join(root, 'agent-finished')
  const fake = join(APP, 'tests/unit/fixtures/agents/fake-agent.mjs')
  writeFileSync(join(root, 'agent-script.json'), JSON.stringify([{ wait: release }]))
  await page.evaluate(async (settings) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings(settings)
  }, { ...MANUAL_AGENTS, claudePath: fake, autoContinue: true })
  try {
    const createMotion = page.getByRole('button', { name: '애니메이션 만들기', exact: true })
    if (!await createMotion.isVisible()) {
      await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]').click()
    }
    await createMotion.click()
    const form = page.getByRole('region', { name: '새 동작 요청' })
    await form.getByRole('button', { name: '직접 적기', exact: true }).click()
    await form.getByRole('textbox', { name: '게임에서 쓰는 이름' }).fill(motion)
    await form.getByRole('textbox', { name: '동작 목적' }).fill('제자리 동작')
    await page.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()

    const notice = page.getByRole('complementary', { name: '옆 패널' })
      .getByText('에이전트가 이어서 작업합니다. 끝나면 할 일에 올라옵니다.', { exact: true })
    await expect(notice).toBeVisible()

    const job = await page.evaluate(async (name) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      return (await wb.animationList('animation', 'hero')).find(job => job.spec.motion === name)
    }, motion)
    expect(job).toBeDefined()
    const animations = join(game, 'art/make/.animations')
    const { id, frameCount, frameWidth, frameHeight } = job!.spec
    const dir = join(animations, readdirSync(animations).find(hash => existsSync(join(animations, hash, id)))!, id)
    const frame = PNG.sync.read(readFileSync(join(game, 'assets/characters/hero/base.png')))
    const sheet = new PNG({ width: frameWidth * frameCount, height: frameHeight })
    for (let i = 0; i < frameCount; i++) PNG.bitblt(frame, sheet, 0, 0, frameWidth - i, frameHeight, i * frameWidth + i, 0)
    const raw = join(dir, 'raw.png')
    writeFileSync(raw, PNG.sync.write(sheet))
    await clip(['import', dir, raw, '--columns', String(frameCount)])
    writeFileSync(join(dir, 'review.md'), '자동 실행 확인용 합성 프레임입니다.')
    await clip(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '동작 완성도는 확인하지 않았습니다.'])

    const head = page.locator('.review-screen .screen-head')
    await expect(head.locator('.screen-head-status')).toContainText('에이전트 마무리 중')
    await expect(notice).toBeVisible()
    writeFileSync(release, '')
    await expect(head.locator('.screen-head-status')).toContainText('초안')
    await expect(notice).toHaveCount(0)
    const deleted = await page.evaluate(async (id) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      return wb.animationDelete('animation', 'hero', id)
    }, id)
    expect(deleted.ok).toBe(true)
  } finally {
    writeFileSync(release, '')
    await page.evaluate(async (settings) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      await wb.saveAgentSettings(settings)
    }, MANUAL_AGENTS)
  }
})

test('에셋 화면에서 다시 요청해도 자동 실행 실패 안내가 남는다', async () => {
  const motion = 'retry_notice'
  const createMotion = page.getByRole('button', { name: '애니메이션 만들기', exact: true })
  const heroCard = page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]')
  // The test before deletes its motion, and the hero's screen redraws; wait for one of the two ways in.
  await expect(createMotion.or(heroCard).first()).toBeVisible()
  if (!await createMotion.isVisible()) await heroCard.click()
  await createMotion.click()
  const form = page.getByRole('region', { name: '새 동작 요청' })
  await form.getByRole('button', { name: '직접 적기', exact: true }).click()
  await form.getByRole('textbox', { name: '게임에서 쓰는 이름' }).fill(motion)
  await form.getByRole('textbox', { name: '동작 목적' }).fill('제자리 동작')
  await page.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()
  const job = await page.evaluate(async (name) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return (await wb.animationList('animation', 'hero')).find(job => job.spec.motion === name)
  }, motion)
  expect(job).toBeDefined()
  const animations = join(game, 'art/make/.animations')
  const { id, frameCount, frameWidth, frameHeight } = job!.spec
  const dir = join(animations, readdirSync(animations).find(hash => existsSync(join(animations, hash, id)))!, id)
  const frame = PNG.sync.read(readFileSync(join(game, 'assets/characters/hero/base.png')))
  const sheet = new PNG({ width: frameWidth * frameCount, height: frameHeight })
  for (let i = 0; i < frameCount; i++) PNG.bitblt(frame, sheet, 0, 0, frameWidth - i, frameHeight, i * frameWidth + i, 0)
  const raw = join(dir, 'raw.png')
  writeFileSync(raw, PNG.sync.write(sheet))
  await clip(['import', dir, raw, '--columns', String(frameCount)])
  writeFileSync(join(dir, 'review.md'), '다시 요청 확인용 합성 프레임입니다.')
  await clip(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '동작 완성도는 확인하지 않았습니다.'])
  const head = page.locator('.review-screen .screen-head')
  await expect(head.locator('.screen-head-status')).toContainText('초안')

  // The agent cannot start (its path does not exist): the retry's notice says so on the new request's screen.
  await page.evaluate(async (settings) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.saveAgentSettings(settings)
  }, { ...MANUAL_AGENTS, autoContinue: true })
  try {
    const side = page.getByRole('complementary', { name: '옆 패널' })
    const redo = side.getByRole('region', { name: '다시 요청' })
    await redo.getByLabel('고칠 점', { exact: true }).fill('조금 더 크게')
    await side.locator('.side-panel-foot').getByRole('button', { name: '다시 요청' }).click()
    await expect(side.getByText(/^에이전트를 실행하지 못했습니다: /)).toBeVisible()
    await expect(page.locator('.review-screen')).toBeVisible()
  } finally {
    await page.evaluate(async (settings) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      await wb.saveAgentSettings(settings)
    }, MANUAL_AGENTS)
  }
})

test('할 일 › 애니메이션 확인: 이대로 쓰기 and Enter wait for 확인함, then each registers; R with a reason asks again', async ({}, info) => {
  const cli = clip
  const animations = join(game, 'art/make/.animations')
  const dirOf = (id: string): string => join(animations, readdirSync(animations).find((hash) => existsSync(join(animations, hash, id)))!, id)
  // Three requests made ready for review the way an agent does it (the same transport fixture as above).
  const ids = new Map<string, string>()
  for (const motion of ['jump', 'walk', 'hit']) {
    const frameCount = motion === 'hit' ? 16 : 4
    const made = await page.evaluate(async ({ motion, frameCount }) => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      return wb.animationCreate('animation', 'hero', { motion, sourceMotion: 'base', sourceFrame: 0, frameCount, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
    }, { motion, frameCount })
    if (!made.ok) throw new Error(made.message)
    ids.set(motion, made.id)
    const dir = dirOf(made.id)
    const png = new PNG({ width: 80 * frameCount, height: 96 })
    for (let i = 0; i < frameCount; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) png.data.set([48, 64, 80, 255], (y * png.width + i * 80 + x) * 4)
    writeFileSync(join(dir, 'raw.png'), PNG.sync.write(png))
    await cli(['import', dir, join(dir, 'raw.png'), '--columns', String(frameCount)])
    writeFileSync(join(dir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
    await cli(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
    if (motion === 'hit') {
      writeHumanCheck(dir, [[3, 4], [4, 5], [5, 6]])
      const result = join(dir, 'result.json')
      const existing = JSON.parse(readFileSync(result, 'utf8')) as Record<string, unknown>
      writeFileSync(result, JSON.stringify({ ...existing, open: ['3번: 외곽선 기준 위치 2곳 — 칸(x,y): (41,46), (52,55)'], warnings: [
        { frame: 3, text: '왼발이 뜹니다. — 칸(x,y): (36,37), (36,38)' }, { frame: 3, text: '손이 바뀝니다.' }, { frame: 6, text: '칼끝이 움직입니다.' },
        { frame: 16, text: '마지막 자세를 확인하세요.' }
      ] }))
    }
  }
  // The middle request finished last.
  const completed = new Date(Date.now() + 60_000)
  utimesSync(join(dirOf(ids.get('walk')!), 'result.json'), completed, completed)
  const motions = (): string[] => Object.keys((JSON.parse(readFileSync(join(game, 'assets/characters/hero/asset.json'), 'utf8')) as { motions: Record<string, unknown> }).motions)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  const list = page.getByRole('complementary', { name: '할 일 목록' })
  // The list names the asset as the user does (G-064): its 보이는 이름, not the folder.
  const folded = list.getByRole('button', { name: /테스트 기사 · 새 동작 3개/ })
  await expect(folded).toBeVisible()
  if (await folded.getAttribute('aria-expanded') === 'false') await folded.click()
  const head = page.locator('.review-screen .screen-head')
  await expect(head.locator('h1')).toHaveText('테스트 기사 · 걷기 (walk)')
  const publish = head.getByRole('button', { name: '이대로 쓰기', exact: true })
  const checked = head.getByRole('checkbox', { name: '재생·정지하며 확인함' })
  // Bundle children omit the asset name after the status chip. A lone request includes it.
  const row = (motion: string) => list.getByRole('button', { name: new RegExp(`^내 차례 (테스트 기사 · )?${motion === 'walk' ? '걷기 \\(walk\\)' : motion}`) })
  const open = async (motion: string): Promise<void> => {
    await row(motion).click()
    await expect(head.locator('h1')).toHaveText(`테스트 기사 · ${motion === 'walk' ? '걷기 (walk)' : motion}`)
    await expect(page.getByLabel('만든 동작 미리보기')).toBeVisible()
  }

  // jump: before 확인함 neither the button nor Enter registers it; after it, the button does.
  await open('jump')
  // The clip fills the stage (G-064): an 80×96 frame at more than the old fixed 2×.
  expect((await page.getByLabel('만든 동작 미리보기').boundingBox())!.width).toBeGreaterThanOrEqual(80 * 3)
  // The full guide opens at this screen's topic (동작 확인·추가), not the list's (U1 review).
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  await helpButton.click()
  await page.getByRole('region', { name: '이 화면 도움말' }).getByRole('button', { name: '전체 가이드 열기', exact: true }).click()
  const guide = page.getByRole('dialog', { name: '사용자 가이드' })
  await expect(guide.getByRole('navigation', { name: '가이드 목차' }).getByRole('button', { name: /동작 확인·추가/ })).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)
  await helpButton.click()
  await expect(publish).toBeDisabled()
  await row('jump').focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  expect(motions()).not.toContain('jump')
  await checked.check()
  await publish.click()
  await expect.poll(motions).toContain('jump')
  await expect(head.locator('.screen-head-status')).toHaveText('jump 동작을 게임에 넣었습니다')
  const receipt = page.locator('canvas[aria-label="등록한 동작 그림"]')
  await expect(receipt).toBeVisible()
  // The later middle frame spans x=30 through x=53.
  await expect.poll(() => receipt.evaluate((canvas: HTMLCanvasElement) => {
    const y = Math.floor(30.5 * canvas.height / 96)
    const ctx = canvas.getContext('2d')!
    return [30.5, 53.5].map(x => ctx.getImageData(Math.floor(x * canvas.width / 80), y, 1, 1).data[3])
  })).toEqual([255, 255])
  await expect(head.getByRole('button', { name: '에셋에서 보기' })).toBeVisible()
  await expect(head.getByRole('button', { name: '다음 내 차례' })).toBeVisible()

  // walk: after 확인함, Enter registers it.
  await open('walk')
  await row('walk').focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  expect(motions()).not.toContain('walk')
  await checked.check()
  await row('walk').focus()
  await page.keyboard.press('Enter')
  await expect.poll(motions).toContain('walk')
  await expect(head.locator('.screen-head-status')).toHaveText('걷기 동작을 게임에 넣었습니다')

  // hit: while the agent still finishes its run after the review is up (G-071), 게임에 넣기 waits and the 상태 한 줄
  // says why; when the run ends it turns on. The app's own record of hit's run is replaced here (no run is launched in
  // this test, so every other target has none, as the real handler says).
  const hitTarget = { kind: 'animation' as const, gameId: 'animation', asset: 'hero', id: ids.get('hit')! }
  const view = (state: AgentRunView['state']): AgentRunView => ({ id: 'run-hit', key: agentTargetKey(hitTarget), target: hitTarget, agent: 'claude', state,
    stopping: false, startedAt: new Date().toISOString(), endedAt: null, exitCode: null, activity: '결과 정리 중', reason: null, denied: [] })
  type Store = { t7Run?: AgentRunView | null; t7Hold?: Promise<void>; t7Release?: () => void; t7Fail?: boolean }
  await app.evaluate(({ ipcMain }, { channel, id }) => {
    const store = globalThis as unknown as Store
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_event, target: { id?: string }) => {
      await store.t7Hold
      if (store.t7Fail) throw new Error('읽기 실패')
      return target.id === id ? store.t7Run ?? null : null
    })
  }, { channel: IPC.agentRunGet, id: hitTarget.id })
  const recorded = (next: AgentRunView | null): Promise<void> => app.evaluate((_electron, value) => { (globalThis as unknown as Store).t7Run = value }, next)
  // hit's screen opens again (it was already open after walk went in), so its first read of the run comes now.
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  const reopen = async (): Promise<void> => {
    await menu.getByRole('button', { name: '에셋', exact: true }).click()
    await menu.getByRole('button', { name: /^할 일/ }).click()
    await open('hit')
  }
  // Until the first read of the run answers, 게임에 넣기 waits (T7 review P2-2).
  await app.evaluate(() => { const store = globalThis as unknown as Store; store.t7Hold = new Promise((resolve) => { store.t7Release = resolve }) })
  await reopen()
  await checked.check()
  await expect(publish).toBeDisabled()
  await app.evaluate(() => { (globalThis as unknown as Store).t7Release?.() })
  await expect(publish).toBeEnabled()
  await checked.uncheck()
  // A first read that fails leaves the run unknown and is tried again, so 게임에 넣기 waits (T7 re-review P3-2).
  await app.evaluate(() => { (globalThis as unknown as Store).t7Fail = true })
  await reopen()
  await checked.check()
  await page.waitForTimeout(500)
  await expect(publish).toBeDisabled()
  await app.evaluate(() => { (globalThis as unknown as Store).t7Fail = false })
  await expect(publish).toBeEnabled({ timeout: 10_000 })
  await checked.uncheck()
  // A run from before an app restart ends without an event: the screen reads it again while it says 마무리 중 (P2-3).
  await recorded(view('running'))
  await reopen()
  await checked.check()
  await expect(head.locator('.screen-head-status')).toContainText('에이전트 마무리 중')
  await expect(publish).toBeDisabled()
  await recorded({ ...view('succeeded'), endedAt: new Date().toISOString() })
  await expect(publish).toBeEnabled({ timeout: 10_000 })
  await checked.uncheck()
  await recorded(null)
  // The end of a run started in this session comes as an event.
  const run = (state: AgentRunView['state']): Promise<void> => app.evaluate(({ BrowserWindow }, next) => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('wb:agent-run', next)
  }, view(state))
  const side = page.getByRole('complementary', { name: '옆 패널' })
  const redo = side.getByRole('region', { name: '다시 요청' })
  const reason = redo.getByLabel('고칠 점', { exact: true })
  const redoToggle = redo.getByText('고칠 점 적기', { exact: true })
  const footer = side.locator('.side-panel-foot')
  const assetRoot = join(animations, readdirSync(animations)[0])
  const requestCount = () => readdirSync(assetRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
  const beforeRunning = requestCount()
  await reason.fill('마무리 중에는 보내지 않을 고칠 점')
  await run('running')
  await checked.check()
  await expect(head.locator('.screen-head-status')).toHaveText(/^에이전트 마무리 중 · 1분 미만 · 결과 정리 중 · 끝나면 게임에 넣을 수 있음$/)
  await expect(publish).toBeDisabled()
  await expect(redoToggle).toHaveCount(0)
  await expect(footer.getByRole('button', { name: '다시 요청' })).toHaveCount(0)
  await row('hit').focus()
  await page.keyboard.press('r')
  await run('succeeded')
  await expect(publish).toBeEnabled()
  await expect(reason).toHaveValue('마무리 중에는 보내지 않을 고칠 점')
  await reason.clear()
  await redoToggle.click()
  expect(requestCount()).toBe(beforeRunning)
  await checked.uncheck()

  const workspace = page.getByRole('main', { name: '결정' })
  const strip = workspace.getByRole('group', { name: '제작 프레임' })
  const remaining = side.getByRole('region', { name: '남은 문제' })
  await expect(remaining.getByText('3번: 외곽선 기준 위치 2곳', { exact: true })).toBeVisible()
  const coordinates = remaining.getByText('칸(x,y): (41,46), (52,55)', { exact: true })
  await expect(coordinates).toBeHidden()
  await remaining.getByText('좌표 보기', { exact: true }).click()
  await expect(coordinates).toBeVisible()
  await remaining.getByText('좌표 보기', { exact: true }).click()
  const third = strip.getByRole('button', { name: '제작 프레임 3', exact: true })
  const sixth = strip.getByRole('button', { name: '제작 프레임 6', exact: true })
  await expect(strip.locator('.animation-frame-revision')).toHaveCount(0)
  const editThird = strip.getByRole('checkbox', { name: '3번 프레임 수정', exact: true })
  const editSixth = strip.getByRole('checkbox', { name: '6번 프레임 수정', exact: true })
  const stage = workspace.getByLabel('만든 동작 미리보기')
  const body = side.locator('.side-panel-body:visible')
  const layout = async () => Promise.all([
    stage.boundingBox(),
    workspace.getByLabel('이전 프레임 겹쳐 보기').boundingBox(),
    body.boundingBox(),
    footer.boundingBox()
  ])
  await expect(reason).toBeHidden()
  await expect(checked).toBeVisible()
  await expect(footer.getByRole('button', { name: '전체 16개 다시 요청', exact: true })).toBeDisabled()
  await expect(footer.getByText('고칠 점을 적으면 누를 수 있습니다.')).toBeVisible()
  await expect(redo.getByText('수정 대상 · 전체 16개', { exact: true })).toBeVisible()
  await redoToggle.scrollIntoViewIfNeeded()
  const beforeFold = await layout()
  const aboveFold = await remaining.boundingBox()
  const toggleBox = await redoToggle.boundingBox()
  await redoToggle.click()
  await expect(reason).toBeVisible()
  expect(await layout()).toEqual(beforeFold)
  expect(await remaining.boundingBox()).toEqual(aboveFold)
  expect(await redoToggle.boundingBox()).toMatchObject({ y: toggleBox!.y })
  expect((await reason.boundingBox())!.y).toBeGreaterThan(toggleBox!.y)
  await third.click()
  await expect(third).toContainText('고름')
  await expect(third).toHaveAccessibleDescription('경고 2개')
  await expect(side.getByRole('img', { name: '3번 생성 원본 컷', exact: true })).toBeVisible()
  await side.getByRole('button', { name: '3번 생성 원본 컷 크게 보기' }).click()
  const large = page.getByRole('dialog', { name: '3번 생성 원본 컷' })
  await expect(large).toBeVisible()
  expect((await large.getByRole('img').boundingBox())!.width).toBeGreaterThan(80)
  await page.keyboard.press('Escape')
  await expect(large).toBeHidden()
  const differences = side.getByRole('region', { name: '기준 그림과 다른 점' })
  await expect(differences.getByText('왼발이 뜹니다.', { exact: true })).toBeVisible()
  await expect(differences.getByText('손이 바뀝니다.', { exact: true })).toBeVisible()
  const differenceCoordinates = differences.getByText('칸(x,y): (36,37), (36,38)', { exact: true })
  const showCoordinates = differences.getByText('좌표 보기', { exact: true })
  await expect(differenceCoordinates).toBeHidden()
  await showCoordinates.click()
  await expect(differenceCoordinates).toBeVisible()
  await showCoordinates.click()
  await expect(differenceCoordinates).toBeHidden()
  const beforePlay = await layout()
  await workspace.getByRole('button', { name: '재생', exact: true }).click()
  await expect(workspace.locator('.animation-read-frame')).not.toHaveText('3 / 16')
  expect(await layout()).toEqual(beforePlay)
  await third.click()
  expect(await layout()).toEqual(beforePlay)
  await expect(editThird).not.toBeChecked()
  const beforeCheck = await layout()
  await editSixth.check()
  expect(await layout()).toEqual(beforeCheck)
  await expect(third).toHaveAttribute('aria-pressed', 'true')
  await expect(side.getByRole('img', { name: '3번 생성 원본 컷', exact: true })).toBeVisible()
  await expect(side.getByText('수정 대상 · 1개 (6번)', { exact: true })).toBeVisible()
  await expect(footer.getByRole('button', { name: '6번만 다시 요청', exact: true })).toBeDisabled()
  await side.getByRole('button', { name: '선택 해제', exact: true }).click()
  await expect(editSixth).not.toBeChecked()
  await expect(side.getByText('수정 대상 · 전체 16개', { exact: true })).toBeVisible()
  await checked.check()
  await expect(publish).toBeEnabled()
  await editSixth.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('r')
  await expect(editSixth).toBeFocused()
  expect(motions()).not.toContain('hit')
  await checked.uncheck()
  await editThird.check()
  await editSixth.check()
  await sixth.click()
  await expect(side.getByRole('img', { name: '6번 생성 원본 컷', exact: true })).toBeVisible()
  await expect(side.getByRole('region', { name: '기준 그림과 다른 점' })).toContainText('칼끝이 움직입니다.')
  await expect(side.getByText('수정 대상 · 2개 (3, 6번)', { exact: true })).toBeVisible()

  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const part of [workspace, side]) expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    const last = strip.getByRole('button', { name: '제작 프레임 16', exact: true })
    await last.click()
    await expect(last).toHaveAttribute('aria-pressed', 'true')
    await expect(last).toHaveAccessibleDescription('경고 1개')
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, window.scrollX])).toEqual([width, 0])
    await expect(side.getByRole('img', { name: '16번 생성 원본 컷', exact: true })).toBeVisible()
    await sixth.click()
    await page.screenshot({ path: info.outputPath(`timeline-${width}.png`) })
  }

  // R with an empty reason focuses 고칠 점; after adding preview timing, it saves the selected cuts.
  await redoToggle.click()
  await expect(reason).toBeHidden()
  await expect(redo.getByText('수정 대상 · 2개 (3, 6번)', { exact: true })).toBeVisible()
  await expect(footer.getByRole('button', { name: '3, 6번만 다시 요청', exact: true })).toBeDisabled()
  await row('hit').focus()
  await page.keyboard.press('r')
  await expect(reason).toBeFocused()
  const humanCheck = side.getByRole('region', { name: '사람이 볼 것 (선택)', exact: true })
  const footCheck = humanCheck.getByRole('listitem').filter({ hasText: '디딘 발' })
  await expect(footCheck).toContainText('프레임 3–4')
  await workspace.getByRole('button', { name: '재생', exact: true }).click()
  const thirdCheckFrame = footCheck.getByRole('button', { name: '3번 프레임 보기', exact: true })
  await expect(thirdCheckFrame).toHaveText('3')
  await thirdCheckFrame.click()
  await expect(third).toHaveAttribute('aria-pressed', 'true')
  await expect(workspace.getByRole('button', { name: '재생', exact: true })).toBeVisible()
  await footCheck.getByRole('button', { name: '이상함', exact: true }).click()
  await expect(side).toContainText('이상함 1개가 다시 요청 이유에 함께 들어갑니다')
  await reason.fill('팔이 더 크게 움직이게')
  await editSixth.uncheck()
  const beforeTiming = await layout()
  await strip.getByRole('spinbutton', { name: '3번 프레임 미리 보기 시간(ms)', exact: true }).fill('150')
  await strip.getByRole('spinbutton', { name: '6번 프레임 미리 보기 시간(ms)', exact: true }).fill('120')
  expect(await layout()).toEqual(beforeTiming)
  await side.getByRole('button', { name: '바꾼 시간을 고칠 점에 넣기', exact: true }).click()
  const attached = side.getByRole('status', { name: '첨부한 프레임 시간' })
  await expect(attached).toHaveText('프레임 시간 조정: 3번 150ms')
  await editSixth.check()
  await expect(attached).toHaveText('프레임 시간 조정: 3번 150ms, 6번 120ms')
  await reason.press('End')
  await reason.press('Enter')
  await reason.pressSequentially('Keep the arm slow.')
  await editSixth.uncheck()
  await expect(reason).toHaveValue('팔이 더 크게 움직이게\nKeep the arm slow.')
  await expect(attached).toHaveText('프레임 시간 조정: 3번 150ms')
  await editSixth.check()
  const editSeventh = strip.getByRole('checkbox', { name: '7번 프레임 수정', exact: true })
  await editSeventh.check()
  await strip.getByRole('spinbutton', { name: '7번 프레임 미리 보기 시간(ms)', exact: true }).fill('190')
  await expect(attached).toHaveText('프레임 시간 조정: 3번 150ms, 6번 120ms, 7번 190ms')
  await editSeventh.uncheck()
  await expect(attached).toHaveText('프레임 시간 조정: 3번 150ms, 6번 120ms')
  await row('hit').focus()
  const before = requestCount()
  await page.keyboard.press('r')
  await expect.poll(requestCount).toBe(before + 1)
  // The new request carries the reason written (U1 review).
  const old = dirOf(ids.get('hit')!)
  await expect.poll(() => existsSync(join(old, 'superseded.json'))).toBe(true)
  const next = (JSON.parse(readFileSync(join(old, 'superseded.json'), 'utf8')) as { id: string }).id
  expect(JSON.parse(readFileSync(join(dirOf(next), 'request.json'), 'utf8'))).toMatchObject({
    targetFrames: [3, 6], brief: expect.stringContaining('팔이 더 크게 움직이게\nKeep the arm slow.\n프레임 시간 조정: 3번 150ms, 6번 120ms')
  })
  expect(readFileSync(join(dirOf(next), 'request.json'), 'utf8')).not.toContain('7번 190ms')
  expect(readFileSync(join(dirOf(next), 'request.json'), 'utf8')).toContain('사람이 볼 것 · 이상함: 디딘 발 (프레임 3–4)')
  expect(readFileSync(join(dirOf(next), 'draft.aseprite'))).toEqual(readFileSync(join(old, 'draft.aseprite')))
  expect(readFileSync(join(dirOf(next), '.baseline/draft.aseprite'))).toEqual(readFileSync(join(old, 'draft.aseprite')))
  const sibling = await page.evaluate(() => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationCreate('animation', 'hero', { motion: 'feint', sourceMotion: 'base', sourceFrame: 0,
      frameCount: 4, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
  })
  expect(sibling.ok).toBe(true)
  const waiting = list.getByRole('region', { name: '실행 기다림' })
  const bundle = waiting.getByRole('button', { name: /테스트 기사 · 새 동작 2개/ })
  await expect(bundle).toBeVisible()
  if (await bundle.getAttribute('aria-expanded') === 'false') await bundle.click()
  const scoped = waiting.getByRole('button', { name: /^실행 기다림 hit · 3, 6번만 고침/ })
  await expect(scoped).toBeVisible()
  await expect(waiting.getByRole('button', { name: /^실행 기다림 feint/ })).toBeVisible()
  await scoped.click()
  await expect(head.locator('h1')).toHaveText('테스트 기사 · hit · 3, 6번만 고침')
  await expect(head.locator('.screen-head-meta')).not.toContainText('3, 6번만 고침')
  expect(motions()).not.toContain('hit')

  // The selected cuts also go through the application's Aseprite bridge.
  const revision = dirOf(next)
  await cli(['start', revision])
  const live = workspace.locator('.animation-working-stage')
  const liveStrip = live.getByRole('group', { name: '작업 중 프레임' })
  await expect(live.getByText('이어받은 작업본 · 아직 바뀐 컷 없음', { exact: true })).toBeVisible()
  await expect(liveStrip.locator('canvas')).toHaveCount(16)
  await expect(liveStrip.getByText('3 · 수정 대상', { exact: true })).toBeVisible()
  await expect(liveStrip.getByText('6 · 수정 대상', { exact: true })).toBeVisible()
  const rowCounts = await liveStrip.locator('canvas').evaluateAll((cells) => {
    const rows = new Map<number, number>()
    for (const cell of cells) {
      const { y } = cell.getBoundingClientRect()
      rows.set(y, (rows.get(y) ?? 0) + 1)
    }
    return [...rows.values()]
  })
  expect(rowCounts.length).toBeLessThanOrEqual(3)
  const raw = PNG.sync.read(readFileSync(join(old, 'raw.png')))
  for (const frame of [3, 6]) for (let y = 0; y < raw.height; y++) {
    const offset = (y * raw.width + (frame - 1) * 80) * 4
    raw.data.copy(raw.data, offset, offset + 80 * 4, offset + 160 * 4)
  }
  writeFileSync(join(revision, 'revision.png'), PNG.sync.write(raw))
  await cli(['import', revision, 'revision.png', '--columns', '16', '--only', '3', '6', '--out', 'fix'])
  await expect(live.getByText('이어받은 작업본 · 아직 바뀐 컷 없음', { exact: true })).toBeVisible()
  await cli(['patch-frames', revision, 'fix'])
  await expect(live.getByText('3, 6번을 새로 그림 · 나머지 14컷은 그대로', { exact: true })).toBeVisible()
  await expect(liveStrip.getByText('3 · 바뀜', { exact: true })).toHaveAttribute('title', '3번 · 수정 대상 · 바뀜')
  await expect(liveStrip.getByText('6 · 바뀜', { exact: true })).toBeVisible()
  await expect(liveStrip.getByText('2', { exact: true })).toBeVisible()
  const bridge = join(game, 'art/make/.aseprite-bridge')
  const patched = readdirSync(bridge).find((entry) => {
    const request = join(bridge, entry, 'request.json')
    return existsSync(request) && JSON.parse(readFileSync(request, 'utf8')).operation === 'patch-frames'
  })
  expect(patched).toBeDefined()
  expect(JSON.parse(readFileSync(join(bridge, patched!, 'result.json'), 'utf8')).ok).toBe(true)
  const { frameSources } = JSON.parse(readFileSync(join(revision, 'import.json'), 'utf8'))
  expect(frameSources['3'].sha256).toBe(frameSources['6'].sha256)
  expect(frameSources['3'].sha256).not.toBe(frameSources['2'].sha256)
  writeFileSync(join(revision, 'review.md'), '3번과 6번의 그림을 바꾸고 보존 사본과 비교했습니다. 나머지 컷은 그대로입니다.')
  await cli(['review', revision, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임으로 검증했습니다.'])
  await expect(side.getByText('3, 6번을 새로 그림 · 나머지 14컷은 그대로', { exact: true })).toBeVisible()
  await expect(third.getByText('바뀜', { exact: true })).toBeVisible()
  await expect(third).toHaveAccessibleDescription(/바뀜/)
  await expect(sixth.getByText('바뀜', { exact: true })).toBeVisible()
  const unchanged = strip.getByRole('button', { name: '제작 프레임 2', exact: true }).locator('.animation-frame-revision')
  await expect(unchanged).toBeEmpty()
  expect((await unchanged.boundingBox())?.height).toBe((await third.getByText('바뀜', { exact: true }).boundingBox())?.height)

  // W24-2: a redrawn cut, paused, shows the preserved draft's same cut next to the checked sheet's, sheet pixels only.
  const cutHash = (canvas: ReturnType<Page['locator']>) => canvas.evaluate((element: HTMLCanvasElement) => {
    const cut = document.createElement('canvas')
    cut.width = 80; cut.height = 96
    const ctx = cut.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(element, 0, 0, 80, 96)
    return Array.from(ctx.getImageData(0, 0, 80, 96).data)
  }).then((data) => createHash('sha256').update(Buffer.from(data)).digest('hex'))
  const sheetCut = (file: string, frame: number) => {
    const sheet = PNG.sync.read(readFileSync(file))
    const cut = new PNG({ width: 80, height: 96 })
    PNG.bitblt(sheet, cut, (frame - 1) * 80, 0, 80, 96, 0, 0)
    return createHash('sha256').update(cut.data).digest('hex')
  }
  const reviewStage = workspace.locator('.animation-stage')
  const onionBox = page.getByRole('checkbox', { name: '이전 프레임 겹쳐 보기', exact: true })
  const box = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!
  // Narrow, the 수정 전 reading and refusal still read in one line and move nothing; the next comparison asks again.
  const size = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize())
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1000, 700))
  const refuseOnce = await app.evaluateHandle(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown
    const original = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)!
    const ready = new Promise<void>((resolve) => ipcMain.once('test:refuse-revision', () => resolve()))
    let held = true
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args) => {
      if (!held) return original(...args)
      held = false
      await ready
      throw new Error('refused for the test')
    })
    return () => ipcMain.emit('test:refuse-revision')
  }, 'wb:animation-revision-baseline')
  await strip.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
  const narrow = { left: await box(reviewStage.getByRole('img', { name: '요청 당시 기준 그림', exact: true })),
    right: await box(reviewStage.getByRole('img', { name: '만든 동작 미리보기', exact: true })), strip: await box(strip) }
  const status = reviewStage.getByRole('status')
  const unclipped = () => status.evaluate((line) => line.scrollWidth <= line.clientWidth)
  await third.click()
  await expect(status).toHaveText('수정 전 3번 그림을 읽는 중')
  expect(await unclipped()).toBe(true)
  expect(await box(reviewStage.getByRole('img', { name: '수정 전 3번', exact: true }))).toEqual(narrow.left)
  expect(await box(reviewStage.getByRole('img', { name: '수정 뒤 3번', exact: true }))).toEqual(narrow.right)
  await refuseOnce.evaluate((refuse) => refuse())
  await expect(status).toHaveText('수정 전 3번 그림을 읽지 못했습니다 · 재생과 검토는 그대로 됩니다')
  expect(await unclipped()).toBe(true)
  expect(await box(reviewStage.getByRole('img', { name: '수정 전 3번', exact: true }))).toEqual(narrow.left)
  expect(await box(reviewStage.getByRole('img', { name: '수정 뒤 3번', exact: true }))).toEqual(narrow.right)
  expect(await box(strip)).toEqual(narrow.strip)
  await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentSize(width, height), size)
  await strip.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
  await onionBox.check()
  await expect(reviewStage.getByText('기준 그림 · 같은 배율', { exact: true })).toBeVisible()
  const plain = { left: await box(reviewStage.getByRole('img', { name: '요청 당시 기준 그림', exact: true })),
    right: await box(reviewStage.getByRole('img', { name: '만든 동작 미리보기', exact: true })), strip: await box(strip) }
  await third.click()
  const beforeCut = reviewStage.getByRole('img', { name: '수정 전 3번', exact: true })
  const afterCut = reviewStage.getByRole('img', { name: '수정 뒤 3번', exact: true })
  await expect(reviewStage.getByText('수정 전 · 3번', { exact: true })).toBeVisible()
  await expect(reviewStage.getByText('수정 뒤 · 3번', { exact: true })).toBeVisible()
  await expect(reviewStage.getByText('기준 그림 · 같은 배율', { exact: true })).toHaveCount(0)
  await expect.poll(() => cutHash(beforeCut)).toBe(sheetCut(join(old, 'sheet.png'), 3))
  await expect(reviewStage.getByRole('status')).toHaveCount(0)
  expect(await cutHash(afterCut)).toBe(sheetCut(join(revision, 'sheet.png'), 3))
  expect(sheetCut(join(old, 'sheet.png'), 3)).not.toBe(sheetCut(join(revision, 'sheet.png'), 3))
  await expect(onionBox).toBeDisabled()
  await expect(onionBox).not.toBeChecked()
  await expect(onionBox).toHaveAttribute('title', '수정 전과 비교하는 동안은 쓰지 않습니다')
  await expect(reviewStage.locator('.animation-onion')).toHaveCount(0)
  expect(await box(beforeCut)).toEqual(plain.left)
  expect(await box(afterCut)).toEqual(plain.right)
  expect(await box(strip)).toEqual(plain.strip)
  await strip.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
  await expect(reviewStage.getByText('기준 그림 · 같은 배율', { exact: true })).toBeVisible()
  await expect(reviewStage.getByText('수정 전 · 3번', { exact: true })).toHaveCount(0)
  await expect(onionBox).toBeEnabled()
  await expect(onionBox).toBeChecked()
  await third.click()
  await expect(reviewStage.getByText('수정 전 · 3번', { exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '재생', exact: true }).click()
  await expect(reviewStage.getByText('만든 동작 · 같은 배율', { exact: true })).toBeVisible()
  await expect(reviewStage.getByText(/^수정 전 · /)).toHaveCount(0)
  await onionBox.uncheck()
  await strip.getByRole('button', { name: '제작 프레임 2', exact: true }).click()

  // W25-2: 3번 goes back to the preserved cut and is checked at once; 되돌리기 취소 puts every checked file back.
  // The one place in the 읽는 줄, the stage, the frames and the head buttons stay where they are throughout.
  const cutSlot = workspace.locator('.animation-cut-slot')
  const markButton = workspace.getByRole('button', { name: '고칠 곳 표시', exact: true })
  const publishButton = head.getByRole('button', { name: '이대로 쓰기', exact: true })
  const checkLine = side.getByRole('status', { name: '고친 그림 검사' })
  // A hidden place has no Playwright box; its layout box still shows whether anything moved.
  const rect = (locator: ReturnType<Page['locator']>) => locator.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  })
  await expect(cutSlot).toBeHidden()
  const fixed = { slot: await rect(cutSlot), mark: await box(markButton), publish: await box(publishButton), strip: await box(strip),
    left: await box(reviewStage.getByRole('img', { name: '요청 당시 기준 그림', exact: true })),
    right: await box(reviewStage.getByRole('img', { name: '만든 동작 미리보기', exact: true })) }
  const checkedFiles = ['result.json', 'sheet.png', 'draft.aseprite'].map((name) => readFileSync(join(revision, name)))
  // 고치기 전으로 first: the line then shows the last finished action, so the cut's own line comes after it.
  writeFileSync(join(revision, 'draft.aseprite'), Buffer.concat([checkedFiles[2], Buffer.from('saved')]))
  await head.getByRole('button', { name: '고치기 전으로', exact: true }).click()
  await expect(checkLine).toHaveText('고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.')
  expect(readFileSync(join(revision, 'draft.aseprite'))).toEqual(checkedFiles[2])
  // Every painted frame until the result has been read: 고칠 곳 표시 and the place never leave or move.
  const watchRead = () => page.evaluate(() => {
    const w = window as unknown as { readLog: string[]; readStop: boolean }
    w.readLog = []
    w.readStop = false
    const tick = (): void => {
      const mark = [...document.querySelectorAll('button')].find((button) => button.textContent === '고칠 곳 표시')
      const slot = document.querySelector('.animation-cut-slot')
      w.readLog.push(`${mark ? mark.getBoundingClientRect().x : 'none'} ${slot ? slot.getBoundingClientRect().x : 'none'}`)
      if (!w.readStop) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const readPositions = async () => {
    await page.waitForTimeout(600)
    return page.evaluate(() => {
      const w = window as unknown as { readLog: string[]; readStop: boolean }
      w.readStop = true
      return [...new Set(w.readLog)]
    })
  }
  await third.click()
  const restoreButton = cutSlot.getByRole('button', { name: '3번 수정 전으로', exact: true })
  await expect(restoreButton).toBeVisible()
  expect(await rect(cutSlot)).toEqual(fixed.slot)
  expect(await box(markButton)).toEqual(fixed.mark)
  // Held while it runs: 고칠 곳 표시 after the place stays where it is, off, and the button names what is running.
  const holdRestore = await app.evaluateHandle(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown
    const original = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)!
    const released = new Promise<void>((resolve) => ipcMain.once('test:release-restore', () => resolve()))
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args) => { await released; return original(...args) })
    return () => ipcMain.emit('test:release-restore')
  }, 'wb:animation-restore-cut')
  await restoreButton.click()
  await expect(checkLine).toHaveText('3번을 수정 전 그림으로 되돌리고 검사하고 있습니다…')
  await expect(restoreButton).toBeDisabled()
  await expect(restoreButton).toHaveAttribute('title', '3번을 수정 전 그림으로 되돌리고 검사하고 있습니다…')
  await expect(markButton).toBeDisabled()
  expect(await box(markButton)).toEqual(fixed.mark)
  expect(await rect(cutSlot)).toEqual(fixed.slot)
  await watchRead()
  await holdRestore.evaluate((release) => release())
  await expect(checkLine).toHaveText('3번을 수정 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.')
  expect(await readPositions()).toEqual([`${fixed.mark.x} ${fixed.slot.x}`])
  await expect(side.getByText('6번을 새로 그림 · 나머지 15컷은 그대로', { exact: true })).toBeVisible()
  await expect(third.locator('.animation-frame-revision')).toBeEmpty()
  await expect(sixth.getByText('바뀜', { exact: true })).toBeVisible()
  await expect(side.getByText('3번을 수정 전 그림으로 되돌렸습니다. 재생해서 확인하세요.', { exact: true })).toBeVisible()
  expect(sheetCut(join(revision, 'sheet.png'), 3)).toBe(sheetCut(join(old, 'sheet.png'), 3))
  const restoredJob = readdirSync(bridge).find((entry) => {
    const request = join(bridge, entry, 'request.json')
    return existsSync(request) && JSON.parse(readFileSync(request, 'utf8')).operation === 'restore-frames'
  })
  expect(JSON.parse(readFileSync(join(bridge, restoredJob!, 'result.json'), 'utf8')).ok).toBe(true)
  const undoButton = cutSlot.getByRole('button', { name: '되돌리기 취소', exact: true })
  await expect(undoButton).toBeVisible()
  await expect(reviewStage.getByText('수정 전 · 3번', { exact: true })).toHaveCount(0)
  expect(await box(reviewStage.getByRole('img', { name: '요청 당시 기준 그림', exact: true }))).toEqual(fixed.left)
  expect(await box(reviewStage.getByRole('img', { name: '만든 동작 미리보기', exact: true }))).toEqual(fixed.right)
  expect(await rect(cutSlot)).toEqual(fixed.slot)
  for (const [locator, at] of [[markButton, fixed.mark], [publishButton, fixed.publish], [strip, fixed.strip]] as const)
    expect(await box(locator)).toEqual(at)
  await watchRead()
  await undoButton.click()
  await expect(checkLine).toHaveText('3번 되돌리기를 취소했습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.')
  expect(await readPositions()).toEqual([`${fixed.mark.x} ${fixed.slot.x}`])
  await expect(side.getByText('3, 6번을 새로 그림 · 나머지 14컷은 그대로', { exact: true })).toBeVisible()
  await expect(third.getByText('바뀜', { exact: true })).toBeVisible()
  expect(['result.json', 'sheet.png', 'draft.aseprite'].map((name) => readFileSync(join(revision, name)))).toEqual(checkedFiles)
  await expect(restoreButton).toBeVisible()
  expect(await rect(cutSlot)).toEqual(fixed.slot)
  for (const [locator, at] of [[markButton, fixed.mark], [publishButton, fixed.publish], [strip, fixed.strip]] as const)
    expect(await box(locator)).toEqual(at)
  await strip.getByRole('button', { name: '제작 프레임 2', exact: true }).click()

  await expect(cli(['import', revision, 'revision.png', '--columns', '16', '--only', '4', '--out', 'outside'])).rejects.toThrow('범위를 넓혀')
  await expect(page.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
  await expect(page.getByText('4번 컷에도 변경이 생깁니다.', { exact: true })).toHaveCount(1)
  await expect(head.locator('.screen-head-status')).toHaveText('멈춤')
  const baseline = workspace.getByRole('img', { name: '수정 전 4번 컷', exact: true })
  await expect(baseline).toBeVisible()
  const beforeSheet = PNG.sync.read(readFileSync(join(old, 'sheet.png')))
  const originalCut = new PNG({ width: 80, height: 96 })
  PNG.bitblt(beforeSheet, originalCut, 3 * 80, 0, 80, 96, 0, 0)
  await expect.poll(async () => createHash('sha256').update(Buffer.from(await baseline.evaluate((canvas: HTMLCanvasElement) => {
    const cut = document.createElement('canvas')
    cut.width = 80; cut.height = 96
    const ctx = cut.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(canvas, 0, 0, 80, 96)
    return Array.from(ctx.getImageData(0, 0, 80, 96).data)
  }))).digest('hex')).toBe(createHash('sha256').update(originalCut.data).digest('hex'))

  await page.getByRole('button', { name: '3, 4, 6번으로 넓혀 다시 요청', exact: true }).click()
  const repeat = join(revision, 'superseded.json')
  await expect.poll(() => existsSync(repeat)).toBe(true)
  const expanded = dirOf((JSON.parse(readFileSync(repeat, 'utf8')) as { id: string }).id)
  expect(JSON.parse(readFileSync(join(expanded, 'request.json'), 'utf8')).targetFrames).toEqual([3, 4, 6])
  expect(readFileSync(join(expanded, 'draft.aseprite'))).toEqual(readFileSync(join(old, 'draft.aseprite')))
})

// V1 review P2-1, P2-2, P2-3, P2-5, P2-6, P2-7, P2-8 on the asset screen.
test('등록 에셋: the request form keeps its 기준, its words and the focus; keys and 삭제 stay with what was picked', async () => {
  const asset = 'request_form_hero'
  const assetDir = join(game, 'assets/characters', asset)
  mkdirSync(assetDir)
  cpSync(join(game, 'assets/characters/hero/base.png'), join(assetDir, 'base.png'))
  writeFileSync(join(assetDir, 'asset.json'), JSON.stringify({ version: 1, displayName: '요청 확인 기사', motions: { base: { frameWidth: 80, frameHeight: 96, frameCount: 1 } } }))
  const animations = join(game, 'art/make/.animations')
  const dirOf = (id: string): string => join(animations, readdirSync(animations).find((hash) => existsSync(join(animations, hash, id)))!, id)
  const png = new PNG({ width: 80 * 4, height: 96 })
  for (let i = 0; i < 4; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) png.data.set([48, 64, 80, 255], (y * png.width + i * 80 + x) * 4)
  const raw = PNG.sync.write(png)
  // The registered motions need request history. Leave dash in review as a selectable draft.
  for (const motion of ['jump', 'walk', 'attack', 'dash']) {
    const made = await page.evaluate(({ asset, motion }) => {
      const { wb } = window as unknown as { wb: WorkbenchApi }
      return wb.animationCreate('animation', asset, { motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 4, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
    }, { asset, motion })
    if (!made.ok) throw new Error(made.message)
    const dir = dirOf(made.id)
    writeFileSync(join(dir, 'raw.png'), raw)
    await clip(['import', dir, join(dir, 'raw.png'), '--columns', '4'])
    writeFileSync(join(dir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
    await clip(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
    if (motion === 'dash') continue
    const published = await page.evaluate(({ asset, id }) => {
      const { wb } = window as unknown as { wb: WorkbenchApi }
      return wb.animationPublish('animation', asset, id)
    }, { asset, id: made.id })
    if (!published.ok) throw new Error(published.message)
  }

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${asset}"]`).click()
  const list = page.getByRole('navigation', { name: '동작' })
  const head = page.locator('.review-screen .screen-head')
  const side = page.getByRole('complementary', { name: '옆 패널' })
  const requests = () => page.evaluate(async (asset) => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return (await wb.animationList('animation', asset)).map((job) => job.spec)
  }, asset)

  // P2-1: a 삭제 confirmation is for the request it was opened on; picking another motion drops it, nothing is deleted.
  await list.getByRole('button', { name: /^jump/ }).click()
  await side.locator('summary').filter({ hasText: '제작 요청 기록' }).click()
  await side.getByRole('button', { name: '요청 삭제', exact: true }).click()
  await expect(side.getByText('이 요청과 만든 그림을 휴지통으로 옮길까요?', { exact: false })).toBeVisible()
  const before = (await requests()).length
  await list.getByRole('button', { name: /^walk/ }).click()
  await expect(side.getByText('이 요청과 만든 그림을 휴지통으로 옮길까요?', { exact: false })).toHaveCount(0)
  await side.locator('summary').filter({ hasText: '제작 요청 기록' }).click()
  await expect(side.getByRole('button', { name: '요청 삭제', exact: true })).toBeVisible()
  expect((await requests()).length).toBe(before)

  const more = head.getByRole('button', { name: '더 보기', exact: true })
  const animationMenuItem = head.getByRole('menuitem', { name: '애니메이션 만들기', exact: true })
  const openRequest = async () => {
    await more.click()
    await animationMenuItem.click()
  }
  // P2-5: the help open, 애니메이션 만들기 shows the form in its place.
  await list.getByRole('button', { name: /^attack/ }).click()
  await page.getByRole('main', { name: '그림 작업 공간' }).getByRole('group', { name: '프레임' }).getByRole('button', { name: /^프레임 4,/ }).click()
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toBeVisible()
  await openRequest()
  const form = page.getByRole('region', { name: '새 동작 요청' })
  await expect(form).toBeVisible()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  // P2-6: opened, the focus is in the form; Esc closes it and gives the focus back to 더 보기.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.as-request') !== null)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(more).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(head.getByRole('menuitem', { name: '파일 위치 열기', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(animationMenuItem).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(form).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.as-request') !== null)).toBe(true)

  // P2-2: a draft picked in the form, then the stage again: the 기준 is what the stage shows (attack 4), not the draft's frame.
  await expect(form.getByText('attack · 4번 프레임', { exact: true })).toBeVisible()
  await form.getByLabel('아직 게임에 넣지 않은 동작에서 고르기').selectOption({ label: 'dash (초안)' })
  await form.getByRole('button', { name: 'dash 2번 프레임', exact: true }).click()
  await expect(form.getByText('아직 안 넣은 dash · 2번 프레임', { exact: true })).toBeVisible()
  await form.getByLabel('아직 게임에 넣지 않은 동작에서 고르기').selectOption('')
  await expect(form.getByText('attack · 4번 프레임', { exact: true })).toBeVisible()

  // P2-3 and re-review P2-1: what was written and a draft picked as the 기준 stay while other rows are looked at; only a
  // pick on the stage while the form is open takes the 기준 back.
  await form.getByLabel('아직 게임에 넣지 않은 동작에서 고르기').selectOption({ label: 'dash (초안)' })
  await form.getByRole('button', { name: 'dash 2번 프레임', exact: true }).click()
  await form.getByLabel('추가로 바라는 점 (선택)').fill('끝에 숨을 고르게')
  await form.getByRole('radio', { name: '에이전트에게 맡기기', exact: true }).click()
  // P2-7: a focused row takes Space (it opens), not the screen's play key.
  await list.getByRole('button', { name: /^dash/ }).focus()
  await page.keyboard.press('Space')
  await expect(head.locator('h1')).toHaveText(/ · 돌진 \(dash\)$/)
  await list.getByRole('button', { name: /^attack/ }).click()
  await openRequest()
  await expect(form.getByText('아직 안 넣은 dash · 2번 프레임', { exact: true })).toBeVisible()
  await expect(form.getByLabel('추가로 바라는 점 (선택)')).toHaveValue('끝에 숨을 고르게')
  await expect(form.getByRole('radio', { name: '에이전트에게 맡기기', exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('main', { name: '그림 작업 공간' }).getByRole('group', { name: '프레임' }).getByRole('button', { name: /^프레임 4,/ }).click()
  await expect(form.getByText('attack · 4번 프레임', { exact: true })).toBeVisible()

  // P2-8: Enter outside the form's fields is 제작 요청 만들기; the request's 기준 is attack 4.
  const count = (await requests()).length
  await page.getByRole('main', { name: '그림 작업 공간' }).locator('.as-stage').click()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await requests()).length).toBe(count + 1)
  const made2 = (await requests()).find((spec) => spec.motion === 'idle')
  expect(made2).toMatchObject({ sourceMotion: 'attack', sourceFrame: 3 })
  expect(made2?.sourceJob).toBeUndefined()
  await expect(head.locator('h1')).toHaveText(/ · 대기 \(idle\)$/)

  // Re-review P2-3: idle made and put in the game, the next form's own name is idle_2; a name the asset has keeps 만들기 off.
  const idleDir = dirOf(made2!.id)
  const frames = new PNG({ width: 80 * 6, height: 96 })
  for (let i = 0; i < 6; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) frames.data.set([48, 64, 80, 255], (y * frames.width + i * 80 + x) * 4)
  writeFileSync(join(idleDir, 'raw.png'), PNG.sync.write(frames))
  await clip(['import', idleDir, join(idleDir, 'raw.png'), '--columns', '6'])
  writeFileSync(join(idleDir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
  await clip(['review', idleDir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
  await head.getByRole('checkbox', { name: '재생·정지하며 확인함' }).check()
  await head.getByRole('button', { name: '이대로 쓰기', exact: true }).click()
  await expect(list.getByRole('button', { name: /^idle/ })).toHaveAttribute('aria-current', 'true')
  await openRequest()
  // Made, the form started again: empty words, and its own name follows the motions there are now.
  await expect(form.getByLabel('추가로 바라는 점 (선택)')).toHaveValue('')
  await expect(form.getByLabel('게임에서 쓰는 이름')).toHaveValue('idle_2')
  await form.getByRole('radio', { name: '에이전트에게 맡기기', exact: true }).click()
  await form.getByLabel('게임에서 쓰는 이름').fill('attack')
  await expect(head.getByRole('button', { name: '제작 요청 만들기', exact: true })).toBeDisabled()
  await expect(head.locator('.screen-head-status')).toContainText('attack는 이미 있음')
  await page.keyboard.press('Escape')
})

test('할 일 retries a partial Aseprite failure with the hand-edited pixels and timing and the original baseline', async () => {
  const made = await page.evaluate(() => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationCreate('animation', 'hero', { motion: 'toolcheck', sourceMotion: 'base', sourceFrame: 0,
      frameCount: 4, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
  })
  if (!made.ok) throw new Error(made.message)
  const animations = join(game, 'art/make/.animations')
  const assetRoot = join(animations, readdirSync(animations).find((hash) => existsSync(join(animations, hash, made.id)))!)
  const prior = join(assetRoot, made.id)
  const raw = new PNG({ width: 4 * 80, height: 96 })
  for (let i = 0; i < 4; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) {
    raw.data.set([48, 64, 80, 255], (y * raw.width + i * 80 + x) * 4)
  }
  writeFileSync(join(prior, 'raw.png'), PNG.sync.write(raw))
  await clip(['import', prior, 'raw.png', '--columns', '4'])
  const partial = await page.evaluate((id) => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationRetry('animation', 'hero', id, '3번 그림과 시간 조정', [3])
  }, made.id)
  if (!partial.ok) throw new Error(partial.message)
  const failed = join(assetRoot, partial.id)
  // Simulate a P2a request and a manual Aseprite save before the tool failure.
  rmSync(join(failed, '.baseline'), { recursive: true })
  await manualSave(failed, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(3)
cel.position = Point(cel.position.x + 1, cel.position.y)
sprite.frames[3].duration = 0.15
sprite:saveAs(app.params.file)
`)
  const priorDraft = readFileSync(join(prior, 'draft.aseprite'))
  const draft = readFileSync(join(failed, 'draft.aseprite'))
  expect(draft.equals(priorDraft)).toBe(false)
  writeFileSync(join(failed, 'status.json'), JSON.stringify({ state: 'failed', cause: 'tool', message: 'Aseprite exit=-15' }))

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  const stopped = page.getByRole('complementary', { name: '할 일 목록' }).getByRole('region', { name: '멈춘 것' })
  const bundle = stopped.getByRole('button', { name: /테스트 기사 · .*새 동작 \d+개/ })
  const row = stopped.getByRole('button', { name: /^(막힘|멈춤) (테스트 기사 · )?toolcheck/ })
  await expect(bundle.or(row).first()).toBeVisible()
  if (await bundle.isVisible() && await bundle.getAttribute('aria-expanded') === 'false') await bundle.click()
  await expect(row).toContainText('Aseprite 저장 또는 내보내기에 실패했습니다 · Aseprite를 확인한 뒤 다시 요청하세요')
  await row.click()
  const retry = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(retry.getByLabel('고칠 점 (선택)', { exact: true })).toHaveValue('')
  await page.locator('.side-panel-foot').getByRole('button', { name: '현재 작업으로 재시도', exact: true }).click()

  const superseded = join(failed, 'superseded.json')
  await expect.poll(() => existsSync(superseded)).toBe(true)
  const next = (JSON.parse(readFileSync(superseded, 'utf8')) as { id: string }).id
  const retried = join(assetRoot, next)
  expect(readFileSync(join(retried, 'draft.aseprite'))).toEqual(draft)
  expect(readFileSync(join(retried, '.baseline/draft.aseprite'))).toEqual(priorDraft)
  expect(readFileSync(join(retried, 'request.md'), 'utf8')).toContain('현재 작업 파일이 있으면 그대로 사용해 재시도하세요')
  writeFileSync(join(retried, 'review.md'), '실제 Aseprite에서 저장한 셀과 시간을 확인합니다.')
  await clip(['review', retried, '--notes', 'review.md', '--verdict', 'draft', '--open', '시험용 동작'])
  expect(JSON.parse(readFileSync(join(retried, 'result.json'), 'utf8'))).toMatchObject({
    durations: [100, 100, 150, 100], revision: { redrawn: [3], retimed: [3] }
  })
})

test('expands a recovered P2a rig request and builds with the preserved pixels and timing', async () => {
  const fixture = join(REPO, 'tools/animate/tests/fixtures/rock_golem')
  const registered = join(game, 'assets/characters/rock_golem')
  const maker = join(game, 'art/make/rock_golem')
  mkdirSync(maker, { recursive: true })
  cpSync(join(fixture, 'registered.json'), join(maker, 'registered.json'))
  cpSync(join(fixture, 'spec.json'), join(maker, 'spec.json'))
  cpSync(join(fixture, 'rig-a9'), join(registered, '06-parts'), { recursive: true })
  const original = PNG.sync.read(readFileSync(join(fixture, '기준그림.png')))
  cpSync(join(fixture, '기준그림.png'), join(registered, '기준그림.png'))
  const { width, height } = original
  const guide = new PNG({ width: 2 * width, height })
  PNG.bitblt(original, guide, 0, 0, width, height, 0, 0)
  const rig = JSON.parse(readFileSync(join(registered, '06-parts/rig.json'), 'utf8')) as { symbols: Record<string, string | null> }
  Object.values(rig.symbols).filter((color): color is string => color !== null).forEach((color, i) => {
    const x = width + i % width, y = Math.floor(i / width)
    guide.data.set([...Buffer.from(color.slice(1), 'hex'), 255], (y * guide.width + x) * 4)
  })
  writeFileSync(join(registered, 'guide.png'), PNG.sync.write(guide))
  writeFileSync(join(registered, 'asset.json'), JSON.stringify({ version: 1, motions: {
    guide: { frameWidth: width, frameHeight: height, frameCount: 2 }
  } }))

  const created = await page.evaluate(() => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationCreate('animation', 'rock_golem', { motion: 'attack', sourceMotion: 'guide', sourceFrame: 0,
      frameCount: 8, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '팔을 휘두름' })
  })
  if (!created.ok) throw new Error(created.message)
  const jobs = join(game, 'art/make/.animations')
  const assetRoot = join(jobs, readdirSync(jobs).find((name) => existsSync(join(jobs, name, created.id)))!)
  const prior = join(assetRoot, created.id)
  const plan = JSON.parse(readFileSync(join(fixture, 'plans/attack.json'), 'utf8')) as { poses: { ms?: number; order?: Record<string, unknown> }[] }
  for (const pose of plan.poses) if (pose.order) {
    delete pose.order.arm_near_up
    delete pose.order.arm_near_lo
  }
  writeFileSync(join(prior, 'poses.json'), JSON.stringify(plan))
  await clip(['rigbuild', prior, 'poses.json'])
  await manualSave(prior, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(6)
cel.position = Point(cel.position.x + 1, cel.position.y)
sprite.frames[6].duration = 0.14
sprite:saveAs(app.params.file)
`)
  writeFileSync(join(prior, 'review.md'), '6번의 손질한 위치와 시간을 보존합니다.')
  await clip(['review', prior, '--notes', 'review.md', '--verdict', 'draft', '--open', '시험용 동작'])
  const partial = await page.evaluate((id) => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationRetry('animation', 'rock_golem', id, '3, 6번만 검토', [3, 6])
  }, created.id)
  if (!partial.ok) throw new Error(partial.message)
  const legacy = join(assetRoot, partial.id)
  rmSync(join(legacy, '.baseline'), { recursive: true })
  rmSync(join(legacy, 'rig-plan.json'))
  await clip(['start', legacy])
  expect(JSON.parse(readFileSync(join(legacy, '.baseline/import.json'), 'utf8')).rig.plan).toBe('poses.json')

  plan.poses[1].ms = 135
  writeFileSync(join(legacy, 'poses.json'), JSON.stringify(plan))
  await expect(clip(['rigplan', legacy, 'poses.json'])).rejects.toThrow('범위를 넓혀')
  // Earlier versions could leave an otherwise restored baseline without its import record.
  rmSync(join(legacy, '.baseline/import.json'))
  const expanded = await page.evaluate((id) => {
    const { wb } = window as unknown as { wb: WorkbenchApi }
    return wb.animationRetry('animation', 'rock_golem', id, '', [2, 3, 6])
  }, partial.id)
  if (!expanded.ok) throw new Error(expanded.message)
  const revised = join(assetRoot, expanded.id)
  expect(JSON.parse(readFileSync(join(revised, 'request.json'), 'utf8')).targetFrames).toEqual([2, 3, 6])
  expect(JSON.parse(readFileSync(join(revised, 'import.json'), 'utf8')).frameSources['6'].path).toMatch(/^\.frame-sources\//)
  writeFileSync(join(revised, 'poses.json'), JSON.stringify(plan))
  await clip(['rigbuild', revised, 'poses.json'])
  writeFileSync(join(revised, 'review.md'), '2번의 시간만 바꾸고 6번의 손질한 그림과 시간을 다시 확인했습니다.')
  await clip(['review', revised, '--notes', 'review.md', '--verdict', 'draft', '--open', '시험용 동작'])
  expect(JSON.parse(readFileSync(join(revised, 'result.json'), 'utf8'))).toMatchObject({
    durations: [90, 135, 110, 60, 120, 140, 110, 110], revision: { redrawn: [], retimed: [2] }
  })
  const before = PNG.sync.read(readFileSync(join(prior, 'sheet.png')))
  const after = PNG.sync.read(readFileSync(join(revised, 'sheet.png')))
  expect(after.data.equals(before.data)).toBe(true)

  // The legacy maker fixture drives the CLI above. Remove it to open the registered asset in the UI.
  rmSync(maker, { recursive: true })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:rock_golem"]').click()
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack.*최신 요청/ }).click()
  const second = page.getByRole('button', { name: '제작 프레임 2', exact: true })
  await expect(second.getByText('시간 바뀜', { exact: true })).toBeVisible()
  await expect(second).toHaveAccessibleDescription(/시간 바뀜/)
  await second.click()
  const markToggle = page.getByRole('button', { name: '고칠 곳 표시', exact: true })
  await markToggle.click()
  const mark = page.getByRole('region', { name: '프레임 표시', exact: true })
  await expect(mark).toContainText('2번 프레임 표시')
  await page.getByRole('button', { name: '1칸 붓', exact: true }).click()
  await page.locator('svg[aria-label="고칠 곳을 그릴 그림"]').click()
  await mark.getByRole('textbox', { name: '표시 1' }).fill('가슴 핵을 밝게')
  await mark.getByRole('button', { name: '표시 저장' }).click()
  await expect(mark.getByText('표시를 저장했습니다.')).toBeVisible()
  await markToggle.click()
  await expect(page.getByRole('checkbox', { name: '2번 프레임 수정' })).toBeChecked()
  await page.getByRole('button', { name: '핵심 자세 편집', exact: true }).click()
  const pose = page.getByRole('dialog', { name: '핵심 자세 잡기' })
  await expect(pose.locator('svg[aria-label="2번 프레임 자세 미리보기"]')).toBeVisible()
  await pose.getByRole('button', { name: '이 자세 고정' }).click()
  await pose.getByRole('button', { name: '자세 편집 닫기' }).click()
  await expect(page.getByText('2번 컷에 표시와 고정 자세가 함께 있습니다. 표시 바깥은 고정 자세와 같아야 합니다.')).toBeVisible()
})

test('saves fixed cuts and the weapon tip, opens a conflicting cut, and closes the worker on reload', async () => {
  const installPoseRig = (name: string, source: string, base: string) => {
    const registered = join(game, 'assets/characters', name)
    const { width, height } = PNG.sync.read(readFileSync(base))
    mkdirSync(join(registered, '06-parts'), { recursive: true })
    cpSync(join(source, 'rig.json'), join(registered, '06-parts/rig.json'))
    cpSync(join(source, 'parts'), join(registered, '06-parts/parts'), { recursive: true })
    cpSync(base, join(registered, 'idle.png'))
    writeFileSync(join(registered, 'asset.json'), JSON.stringify({ version: 1, motions: {
      idle: { frameWidth: width, frameHeight: height, frameCount: 1 }
    } }))
    return registered
  }
  const golem = join(REPO, 'tools/animate/tests/fixtures/rock_golem')
  const golemAsset = installPoseRig('pose_golem', join(golem, 'rig-a9'), join(golem, '기준그림.png'))
  const sword = join(REPO, 'examples/part-lab/skel/sk_sword')
  const swordAsset = installPoseRig('pose_sword', sword, join(sword, 'base.png'))

  const form = page.getByRole('region', { name: '새 동작 요청' })
  const dialog = page.getByRole('dialog', { name: '핵심 자세 잡기' })
  const openEditor = async (asset: string) => {
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${asset}"]`).click()
    await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
    await expect(form.getByText('부위를 움직여 중요한 컷의 자세를 먼저 정합니다', { exact: true })).toBeVisible()
    await form.getByRole('button', { name: '핵심 자세 잡기' }).click()
    await expect(dialog).toBeVisible()
  }

  await openEditor('pose_golem')
  const first = dialog.locator('svg[aria-label="1번 프레임 자세 미리보기"]')
  const lock = dialog.getByRole('button', { name: '이 자세 고정' })
  const note = dialog.getByRole('textbox', { name: '자세 설명 (선택)' })
  const handles = dialog.getByLabel('움직일 부위')
  await expect(lock).toBeEnabled()
  const setup = await first.locator('image').getAttribute('href')
  await handles.selectOption({ label: '상체 회전' })
  const upper = first.locator('[data-pose-handle^="rot:"] .pose-hit')
  const upperBox = (await upper.boundingBox())!
  const originalPoint = await upper.getAttribute('cy')
  await page.mouse.move(upperBox.x + upperBox.width / 2, upperBox.y + upperBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(upperBox.x + upperBox.width / 2, upperBox.y + upperBox.height / 2 - 30)
  await expect(upper).not.toHaveAttribute('cy', originalPoint!)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(upper).toHaveAttribute('cy', originalPoint!)
  await expect(lock).toBeEnabled()

  const reset = dialog.getByRole('button', { name: '처음 자세로 되돌리기' })
  const torso = first.locator('[data-pose-handle^="move:"] .pose-hit')
  await handles.selectOption({ label: '몸통 이동' })
  const torsoBox = (await torso.boundingBox())!
  const torsoX = torsoBox.x + torsoBox.width / 2
  const torsoY = torsoBox.y + torsoBox.height / 2
  const feet = () => first.locator('[data-pose-handle^="ik:leg_"] .pose-hit')
    .evaluateAll((els) => els.map(el => [el.getAttribute('cx'), el.getAttribute('cy')].map(Number)))
  const setFeet = await feet()
  expect(setFeet).toHaveLength(2)
  await page.mouse.move(torsoX, torsoY)
  await page.mouse.down()
  await page.mouse.move(torsoX + 12, torsoY + 8)
  await page.mouse.up()
  expect(await feet()).toEqual(setFeet)
  await reset.click()
  await expect(first.locator('image')).toHaveAttribute('href', setup!)

  const air = dialog.getByRole('checkbox', { name: '공중 자세' })
  await air.check()
  await page.mouse.move(torsoX, torsoY)
  await page.mouse.down()
  await page.mouse.move(torsoX, torsoY - 28)
  await page.mouse.up()
  expect(await feet()).not.toEqual(setFeet)
  await air.uncheck()
  const groundWarning = dialog.getByText(/그림이 바닥 위에 떠 있습니다/)
  await expect(groundWarning).toBeVisible()
  await expect(lock).toBeDisabled()
  const y = (await first.boundingBox())!.y
  const raisedTorso = (await torso.boundingBox())!
  const raisedX = raisedTorso.x + raisedTorso.width / 2
  const raisedY = raisedTorso.y + raisedTorso.height / 2
  const raisedCy = Number(await torso.getAttribute('cy'))
  await page.mouse.move(raisedX, raisedY)
  await page.mouse.down()
  await expect(groundWarning).toBeHidden()
  expect((await first.boundingBox())!.y).toBeCloseTo(y, 0)
  await page.mouse.move(raisedX, raisedY + 7)
  await page.mouse.up()
  expect(Number(await torso.getAttribute('cy'))).toBeGreaterThan(raisedCy)
  await expect(groundWarning).toBeVisible()
  expect((await first.boundingBox())!.y).toBeCloseTo(y, 0)
  await dialog.getByRole('button', { name: '바닥에 붙이기' }).click()
  await expect(lock).toBeEnabled()
  await note.fill('되돌리기 시험')
  await reset.click()
  await expect(note).toHaveValue('')
  await expect(first.locator('image')).toHaveAttribute('href', setup!)

  await air.check()
  await page.mouse.move(torsoX, torsoY)
  await page.mouse.down()
  await page.mouse.move(torsoX, torsoY + 28)
  await page.mouse.up()
  await air.uncheck()
  await expect(dialog.getByText(/캔버스 밖에서 .* 잘렸습니다/)).toBeVisible()
  await dialog.getByRole('button', { name: '바닥에 붙이기' }).click()
  await expect(lock).toBeEnabled()
  await reset.click()
  await expect(first.locator('image')).toHaveAttribute('href', setup!)

  await handles.selectOption({ label: '가까운 손목' })
  const wrist = (await first.locator('[data-pose-handle="ik:arm_near"] .pose-hit').boundingBox())!
  const stage = (await first.boundingBox())!
  await page.mouse.move(wrist.x + wrist.width / 2, wrist.y + wrist.height / 2)
  await page.mouse.down()
  await page.mouse.move(stage.x + stage.width - 5, stage.y + 5, { steps: 5 })
  await expect(lock).toBeDisabled()
  await page.mouse.up()
  await expect(dialog.getByText(/가까운 손목 · 목표에 .* 못 미칩니다/)).toBeVisible()
  await expect(lock).toBeDisabled()
  // A queued first-cut render must not cover the second cut's setup pose.
  await dialog.getByRole('button', { name: '닿는 곳으로 옮기기' }).click()
  await dialog.getByRole('button', { name: '2번', exact: true }).click()
  const second = dialog.locator('svg[aria-label="2번 프레임 자세 미리보기"]')
  await expect(second.locator('image')).toHaveAttribute('href', setup!)
  await expect(dialog.getByText(/목표에 .* 못 미칩니다/)).toHaveCount(0)
  await note.fill('발을 떼기 직전')
  await lock.click()
  await expect(dialog.getByRole('button', { name: '2번 · 고정', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()
  await expect(form.getByText(/고정한 자세 1컷/)).toBeVisible()
  await form.getByRole('button', { name: '핵심 자세 잡기' }).click()
  await dialog.getByRole('button', { name: '2번 · 고정', exact: true }).click()
  await expect(note).toHaveValue('발을 떼기 직전')
  await dialog.getByRole('button', { name: '고정 풀기' }).click()
  await expect(lock).toBeEnabled()
  await lock.click()
  await expect(dialog.getByRole('button', { name: '2번 · 고정', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()
  const rigPath = join(golemAsset, '06-parts/rig.json')
  writeFileSync(rigPath, readFileSync(rigPath, 'utf8') + '\n')
  await form.getByRole('button', { name: '핵심 자세 잡기' }).click()
  await expect(dialog.getByText('등록된 부위가 바뀌었습니다. 새 부위 기준으로 자세를 다시 고정해 주세요.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '2번', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()

  await openEditor('pose_sword')
  await dialog.getByRole('button', { name: '무기 끝점 정하기' }).click()
  const picker = dialog.locator('svg[aria-label="무기 끝점을 찍을 그림"]')
  const png = PNG.sync.read(Buffer.from((await picker.locator('image').getAttribute('href'))!.split(',')[1], 'base64'))
  const idx = png.data.findIndex((alpha, i) => i % 4 === 3 && alpha !== 0)
  const pixel = Math.floor(idx / 4)
  const tip = [pixel % png.width, Math.floor(pixel / png.width)]
  const location = await picker.evaluate((el, [x, y]) => {
    const p = new DOMPoint(x + 0.5, y + 0.5).matrixTransform((el as SVGSVGElement).getScreenCTM()!)
    return { x: p.x, y: p.y }
  }, tip)
  await page.mouse.click(location.x, location.y)
  const tipButton = dialog.getByRole('button', { name: `무기 끝점 · ${tip.join(', ')}` })
  await expect(tipButton).toBeVisible()
  await expect(first.locator('.pose-tip')).toHaveCount(1)
  expect(JSON.parse(readFileSync(join(swordAsset, 'weapon-tips.json'), 'utf8'))).toMatchObject({ tips: { sword: tip } })
  await handles.selectOption({ label: '무기 회전 · sword' })
  await expect(first.locator('[data-pose-handle^="rot:"]')).toBeVisible()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()
  await form.getByRole('button', { name: '핵심 자세 잡기' }).click()
  await expect(tipButton).toBeVisible()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()

  await form.getByRole('button', { name: '공격', exact: true }).click()
  await form.getByRole('radio', { name: '팔·무기 휘두르기', exact: true }).click()
  const savedGuide = await page.evaluate(() => window.wb.savePath('animation', null, {
    kind: 'timed', name: '칼끝 경로 시험', view: 'side', meaning: '칼끝을 위로 올린다', preset: 'weaponTip', anchor: 'actorFeet',
    backdrop: { width: 64, height: 64, heightPx: 48 }, points: [{ x: 8, y: -12, tMs: 0 }, { x: 15, y: -25, tMs: 210 }]
  }))
  expect(savedGuide.ok).toBe(true)
  await form.getByLabel('바라보는 방향').fill('왼쪽')
  await form.getByText('경로 첨부 (선택)', { exact: true }).click()
  await form.getByLabel('경로와 저장한 차례').selectOption({ label: '칼끝 경로 시험 · 저장한 차례 1' })
  await expect(form.getByText('무기 부위가 없어 궤적을 무기 끝과 맞춰 볼 수 없습니다')).toHaveCount(0)
  const targetHeight = form.getByRole('spinbutton', { name: '대상 키 (px)' })
  await expect(targetHeight).toBeHidden()
  await form.getByText('자세히', { exact: true }).click()
  await expect(targetHeight).toHaveValue('')
  await expect(targetHeight).toHaveAccessibleDescription(/비워 두면 키에 따른 크기 조정 없이/)
  await targetHeight.fill('24')
  await form.getByRole('spinbutton', { name: '끝 컷', exact: true }).fill('4')
  await expect(form.getByRole('button', { name: '경로 첨부', exact: true })).toBeDisabled()
  await expect(form.getByText('시간이 다르면 위 항목을 켜야 첨부할 수 있습니다.')).toBeVisible()
  const pathHeight = () => form.locator('.animation-path-form').evaluate((element) => element.getBoundingClientRect().height)
  const uncheckedHeight = await pathHeight()
  await form.getByRole('checkbox', { name: /이 요청의 경로 시간만/ }).check()
  await expect(form.getByText('경로 시간을 컷 간격에 맞춰 첨부합니다.', { exact: true })).toBeVisible()
  expect(await pathHeight()).toBe(uncheckedHeight)
  await form.getByRole('button', { name: '경로 첨부', exact: true }).click()
  await form.getByRole('button', { name: '핵심 자세 잡기' }).click()
  const guideLine = dialog.locator('.animation-path-line')
  await expect(guideLine).toBeVisible()
  const points = await guideLine.getAttribute('points')
  await expect(lock).toBeEnabled()
  await lock.click()
  await dialog.getByRole('button', { name: '2번', exact: true }).click()
  const guidePoint = dialog.locator('.animation-path-point')
  await expect(guidePoint).toBeVisible()
  const sample = [await guidePoint.getAttribute('cx'), await guidePoint.getAttribute('cy')].map(Number)
  await note.fill('칼을 몸 앞에 든다')
  await expect(lock).toBeEnabled()
  await lock.click()
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()
  await page.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()
  await expect(page.getByRole('heading', { name: / · 공격 \(attack\)$/ })).toBeVisible()

  const jobs = join(game, 'art/make/.animations')
  const dir = readdirSync(jobs).flatMap((asset) => readdirSync(join(jobs, asset)).map((id) => join(jobs, asset, id)))
    .find((job) => existsSync(join(job, 'user-poses.json')))!
  expect(JSON.parse(readFileSync(join(dir, 'user-poses.json'), 'utf8'))).toMatchObject({
    poses: [{ frame: 1 }, { frame: 2, note: '칼을 몸 앞에 든다' }], weaponTips: { sword: tip }
  })
  const attached = JSON.parse(readFileSync(join(dir, 'path.json'), 'utf8'))
  expect(points).toBe(attached.points.map(({ x, y }: { x: number; y: number }) => `${x},${y}`).join(' '))
  expect(sample).toEqual([attached.samples[1].x, attached.samples[1].y])
  const reason = '두 컷 사이에서 발이 미끄러집니다.'
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, state: 'failed', cause: 'pose-conflict',
    message: reason, updatedAt: new Date().toISOString(), poseConflict: { frames: [1, 2], reason } }))
  await page.getByRole('button', { name: '2번 고정 자세 편집', exact: true }).click()
  await expect(dialog.locator('svg[aria-label="2번 프레임 자세 미리보기"]')).toBeVisible()
  await expect(guideLine).toHaveAttribute('points', points!)
  await expect(note).toHaveValue('칼을 몸 앞에 든다')
  await dialog.getByRole('button', { name: '자세 편집 닫기' }).click()

  const renderOld = () => page.evaluate(() => window.wb.animationPoseRender('reload-regression', { frame: 1, sequence: 1, pose: {} }))
  const { width, height } = PNG.sync.read(readFileSync(join(swordAsset, 'idle.png')))
  const session = await page.evaluate((canvas: [number, number]) =>
    window.wb.animationPoseOpen('reload-regression', 'animation', 'pose_sword', canvas), [width, height] as [number, number])
  expect(session).not.toBeNull()
  expect(await renderOld()).not.toBeNull()
  await page.evaluate(() => history.replaceState(null, '', '#same-document'))
  expect(await renderOld()).not.toBeNull()
  await page.reload({ waitUntil: 'domcontentloaded' })
  expect(await renderOld()).toBeNull()
})

test('결과 프레임 표시를 저장하고 표시한 프레임만 다시 요청한다', async () => {
  const motion = 'markup_swing'
  const original = await page.evaluate(async (motion) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const made = await wb.animationCreate('animation', 'hero', {
      motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 2, durationMs: 100,
      loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작',
    })
    if (!made.ok) throw new Error(made.message)
    return wb.animationGet('animation', 'hero', made.id)
  }, motion)
  const originalDir = join(game, original.dir)
  const raw = new PNG({ width: 160, height: 96 })
  for (let i = 0; i < 2; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) {
    raw.data.set([48, 64 + i, 80, 255], (y * raw.width + i * 80 + x) * 4)
  }
  const notes = (dir: string) => writeFileSync(join(dir, 'review.md'), '두 프레임을 합성했습니다. 표시 첨부 전달과 Aseprite 내보내기만 확인했습니다.')
  writeFileSync(join(originalDir, 'raw.png'), PNG.sync.write(raw))
  await clip(['import', originalDir, join(originalDir, 'raw.png'), '--columns', '2'])
  notes(originalDir)
  await clip(['review', originalDir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임입니다.'])
  writeHumanCheck(originalDir, [[2], [1], [1, 2]])

  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]').click()
  const row = page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^markup_swing/ })
  await row.click()
  await page.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
  const markToggle = page.getByRole('button', { name: '고칠 곳 표시', exact: true })
  await markToggle.click()
  const editor = page.getByRole('region', { name: '프레임 표시', exact: true })
  await expect(editor).toContainText('2번 프레임 표시')
  const stage = page.locator('.animation-stage')
  await stage.getByRole('button', { name: '1칸 붓', exact: true }).click()
  expect(await stage.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  const point = await stage.locator('svg[aria-label="고칠 곳을 그릴 그림"]').evaluate((element: SVGSVGElement) => {
    const screen = new DOMPoint(30.5, 20.5).matrixTransform(element.getScreenCTM()!)
    return { x: screen.x, y: screen.y }
  })
  await page.mouse.click(point.x, point.y)
  await editor.getByRole('textbox', { name: '표시 1' }).fill('손을 파란색으로 바꿔 주세요.')
  await editor.getByRole('button', { name: '표시 저장' }).click()
  await expect(editor.getByText('표시를 저장했습니다.')).toBeVisible()
  await markToggle.click()

  const send = page.getByRole('button', { name: /^표시대로 다시 요청 ·/ })
  await expect(page.getByText('저장한 표시 2번 · 표시대로 다시 요청할 범위 2번')).toBeVisible()
  await expect(page.getByRole('button', { name: '제작 프레임 2', exact: true })).toContainText('표시')
  const second = page.getByRole('checkbox', { name: '2번 프레임 수정', exact: true })
  await expect(second).toBeChecked()
  const first = page.getByRole('checkbox', { name: '1번 프레임 수정', exact: true })
  await first.check()
  await second.uncheck()
  await expect(send).toBeDisabled()
  await expect(send.locator('..').getByRole('status')).toHaveText('2번 표시도 수정 대상에 넣으세요.')
  await second.check()
  await first.uncheck()
  await page.getByRole('listitem').filter({ hasText: '디딘 발' }).getByRole('button', { name: '이상함', exact: true }).click()
  await expect(send).toHaveAccessibleName('표시대로 다시 요청 · 표시한 컷만')
  await send.click()

  const parent = join(originalDir, '..')
  let retry = ''
  await expect.poll(() => {
    retry = readdirSync(parent).filter(id => id !== original.spec.id).find(id => {
      const file = join(parent, id, 'request.json')
      return existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).parent === original.spec.id
    }) ?? ''
    return retry
  }).not.toBe('')
  const previous = row.filter({ hasText: '이전 요청' })
  const latest = row.filter({ hasText: '최신 요청' })
  await expect(previous).toBeVisible()
  await previous.click()
  await expect(page.getByText('이전 초안입니다. 같은 이름의 최신 요청을 열어 이어서 진행하세요.', { exact: true })).toBeVisible()
  await latest.click()
  const dir = join(parent, retry)
  const spec = JSON.parse(readFileSync(join(dir, 'request.json'), 'utf8')) as typeof original.spec
  expect(spec.targetFrames).toEqual([2])
  expect(spec.attachments?.markup).toMatchObject([{ frame: 2, revision: 1, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) }])
  const ref = spec.attachments!.markup![0]
  const source = PNG.sync.read(readFileSync(join(dir, '.markup', ref.id, 'rev-1', 'source.png')))
  const sheet = PNG.sync.read(readFileSync(join(originalDir, 'sheet.png')))
  const firstCut = new PNG({ width: 80, height: 96 })
  const secondCut = new PNG({ width: 80, height: 96 })
  PNG.bitblt(sheet, firstCut, 0, 0, 80, 96, 0, 0)
  PNG.bitblt(sheet, secondCut, 80, 0, 80, 96, 0, 0)
  expect(source.data.equals(secondCut.data)).toBe(true)
  expect(source.data.equals(firstCut.data)).toBe(false)
  const request = readFileSync(join(dir, 'request.md'), 'utf8')
  expect(request).toContain('손을 파란색으로 바꿔 주세요.')
  expect(request).toContain('사람이 볼 것 · 이상함: 디딘 발 (프레임 2)')

  await clip(['start', dir])
  notes(dir)
  await clip(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임입니다.'])
  await page.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
  await page.getByRole('button', { name: '결과 위에 표시', exact: true }).click()
  const compare = page.getByRole('dialog', { name: '2번 프레임 보낸 표시와 결과' })
  await expect(compare).toContainText('표시 밖에서 바뀐 칸 0개')
  await expect(compare).toContainText('손을 파란색으로 바꿔 주세요.')
  await compare.getByRole('checkbox', { name: '결과에 표시 겹쳐 보기' }).check()
  await compare.getByRole('button', { name: '닫기', exact: true }).click()

  const base = join(game, 'assets/characters/hero/base.png')
  const changedBase = PNG.sync.read(readFileSync(base))
  changedBase.data.set([60, 64, 80, 255], (16 * changedBase.width + 28) * 4)
  writeFileSync(base, PNG.sync.write(changedBase))
  await expect(latest).toContainText('옛 그림 기준')
  await expect(page.getByText('요청을 저장한 뒤 기준 그림, 프레임 정보 또는 팔레트가 바뀌었습니다. 새 기준으로 다시 요청하세요.', { exact: true })).toBeVisible()
})

test('다른 화면에서 기본 동작과 직접 적는 동작의 요청을 연다', async () => {
  const character = join(game, 'assets/characters/scout')
  const hero = join(game, 'assets/characters/hero')
  mkdirSync(character, { recursive: true })
  cpSync(join(hero, 'base.png'), join(character, 'walk.png'))
  writeFileSync(join(character, 'asset.json'), JSON.stringify({ version: 1, displayName: '테스트 정찰병',
    motions: { walk: { frameWidth: 80, frameHeight: 96, frameCount: 1 } } }))
  const reactor = join(game, 'assets/characters/reactor')
  mkdirSync(reactor, { recursive: true })
  for (const motion of ['hurt', 'die']) cpSync(join(hero, 'base.png'), join(reactor, `${motion}.png`))
  const frame = { frameWidth: 80, frameHeight: 96, frameCount: 1 }
  writeFileSync(join(reactor, 'asset.json'), JSON.stringify({ version: 1, motions: { hurt: frame, die: frame } }))
  const missingSkill = join(game, 'assets/skills/skill-missing')
  mkdirSync(missingSkill, { recursive: true })
  writeFileSync(join(missingSkill, 'skill.json'), JSON.stringify(skillDefinition(newSkill('skill-missing', '누락 동작 시험', 'scout', 'base', 1, 0, 'melee'))))
  const skill = join(game, 'assets/skills/skill-shortcut')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'skill.json'), JSON.stringify(skillDefinition(newSkill('skill-shortcut', '동작 연결 시험', 'hero', 'base', 1, 0, 'melee'))))

  const skills = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true })
  await skills.click()
  await page.getByRole('button', { name: /동작 연결 시험/ }).first().click()
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await sheet.getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await sheet.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await lab.getByLabel('판정 피격자').selectOption('scout')
  await expect(lab.getByRole('button', { name: '이 캐릭터에 쓰러짐 동작 요청', exact: true })).toBeVisible()
  const reactionRows = lab.locator('.combat-reaction-request')
  const reactionHeights = () => reactionRows.evaluateAll((rows) => rows.map((row) => row.parentElement!.getBoundingClientRect().height))
  const missingHeights = await reactionHeights()
  await lab.getByLabel('판정 피격자').selectOption('reactor')
  await expect(lab.getByLabel('피격 동작', { exact: true })).toHaveValue('hurt')
  await expect(lab.getByLabel('사망 동작', { exact: true })).toHaveValue('die')
  await expect(reactionRows.getByRole('button')).toHaveCount(0)
  expect(await reactionHeights()).toEqual(missingHeights)
  await lab.getByLabel('판정 피격자').selectOption('scout')
  await lab.getByRole('button', { name: '이 캐릭터에 피격 동작 요청', exact: true }).click()

  const request = page.getByRole('region', { name: '새 동작 요청' })
  const name = request.getByRole('textbox', { name: '게임에서 쓰는 이름' })
  const purpose = request.getByRole('textbox', { name: '동작 목적' })
  await expect(page.locator('.review-screen .screen-head h1')).toContainText('테스트 정찰병')
  await expect(request.getByRole('button', { name: '피격', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(name).toHaveValue('hurt')
  await expect(purpose).not.toHaveValue('')

  await skills.click()
  await page.getByRole('button', { name: '새 스킬', exact: true }).click()
  const form = page.getByRole('main', { name: '새 스킬' })
  await form.getByLabel('새 스킬 캐릭터').selectOption('hero')
  await form.getByLabel('새 스킬 동작').selectOption('base')
  await form.getByLabel('새 스킬 캐릭터').selectOption('scout')
  await expect(form.getByLabel('새 스킬 동작')).toHaveValue('walk')
  await expect(form.getByRole('button', { name: '이 캐릭터에 base 동작 요청', exact: true })).toHaveCount(0)

  await skills.click()
  await page.getByRole('button', { name: /누락 동작 시험/ }).first().click()
  await sheet.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }).click()
  await sheet.getByRole('button', { name: /^기본 / }).click()
  await sheet.getByRole('button', { name: '이 캐릭터에 base 동작 요청', exact: true }).click()
  await expect(page.locator('.review-screen .screen-head h1')).toContainText('테스트 정찰병')
  await expect(request.getByRole('button', { name: '직접 적기', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(name).toHaveValue('base')
  await expect(purpose).toHaveValue('')
  // 3차 문제 5: 점프 is a chip that plays once; 직접 적기 sends the cuts, time and loop the user picked.
  await request.getByRole('button', { name: '점프', exact: true }).click()
  await expect(request.getByText('점프 · jump', { exact: true })).toBeVisible()
  await expect(name).toHaveValue('jump')
  await expect(request.getByRole('spinbutton', { name: '프레임 수' })).toHaveValue('6')
  await expect(request.getByRole('checkbox', { name: '반복 재생' })).not.toBeChecked()
  await expect(request.getByRole('radio', { name: '두 발 점프', exact: true })).toBeVisible()
  await request.getByRole('button', { name: '직접 적기', exact: true }).click()
  await name.fill('base')
  await request.getByRole('spinbutton', { name: '프레임 수' }).fill('5')
  await request.getByRole('spinbutton', { name: '한 프레임 기본 시간(ms)' }).fill('120')
  await request.getByRole('checkbox', { name: '반복 재생' }).check()
  const create = page.getByRole('button', { name: '제작 요청 만들기', exact: true })
  await expect(create).toBeDisabled()
  await purpose.fill('한 발 내딛고 멈추는 동작')
  await create.click()
  await expect.poll(async () => (await page.evaluate(() => window.wb.animationList('animation', 'scout')))
    .filter((job) => job.spec.motion === 'base').map(({ spec }) => [spec.frameCount, spec.durationMs, spec.loop])).toEqual([[5, 120, true]])
})

test('경로 목록을 읽는 중과 실패했을 때 안내 높이가 같다', async () => {
  type PathRead = { releasePathRead?: () => void }
  await app.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    const store = globalThis as PathRead
    const reading = new Promise<void>((resolve) => { store.releasePathRead = resolve })
    ipcMain.handle(channel, async () => {
      await reading
      return { ok: false, message: '경로 목록 읽기 시험 실패' }
    })
  }, IPC.listPaths)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]').click()
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  const form = page.getByRole('region', { name: '새 동작 요청' })
  await form.getByText('경로 첨부 (선택)', { exact: true }).click()
  const list = form.locator('.animation-path-list')
  await expect(list.getByRole('status')).toHaveText('경로 목록을 읽는 중…')
  const height = await list.evaluate((element) => element.getBoundingClientRect().height)
  await app.evaluate(() => (globalThis as PathRead).releasePathRead?.())
  await expect(list.getByRole('alert')).toHaveText('경로 목록 읽기 시험 실패')
  await expect(list.getByText('저장한 경로가 없습니다.')).toHaveCount(0)
  expect(await list.evaluate((element) => element.getBoundingClientRect().height)).toBe(height)
})

test('등록 에셋: 방향이 없는 동작에서 기준 그림과 컷별 시간을 채운 요청을 연다', async () => {
  const dir = join(game, 'assets/characters/directional')
  mkdirSync(dir)
  const picture = new PNG({ width: 80, height: 96 })
  for (let y = 16; y < 88; y++) for (let x = 28; x < 52; x++) picture.data.set([48, 64, 80, 255], (80 * y + x) * 4)
  const png = PNG.sync.write(picture)
  for (const name of ['기준그림', '기준그림-s', '기준그림-n']) writeFileSync(join(dir, `${name}.png`), png)
  const sheet = new PNG({ width: 160, height: 96 })
  PNG.bitblt(picture, sheet, 0, 0, 80, 96, 0, 0)
  PNG.bitblt(picture, sheet, 0, 0, 78, 96, 82, 0)
  const clipPng = PNG.sync.write(sheet)
  for (const name of ['walk', 'walk-s']) writeFileSync(join(dir, `${name}.png`), clipPng)
  const one = { frameWidth: 80, frameHeight: 96, frameCount: 1 }
  const walk = { ...one, frameCount: 2, durations: [120, 210], loop: true }
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({
    version: 1, displayName: '방향 확인', directions: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
    motions: { 기준그림: one, '기준그림-s': { ...one, of: '기준그림', dir: 's' }, '기준그림-n': { ...one, of: '기준그림', dir: 'n' },
      walk, 'walk-s': { ...walk, of: 'walk', dir: 's' } }
  }))
  const dashStyle = ANIMATION_PRESETS.find(preset => preset.id === 'dash')!.styles[0]
  const draft = await page.evaluate(async (style) => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return wb.animationCreate('animation', 'directional', { motion: 'dash', sourceMotion: 'walk', sourceFrame: 0,
      frameCount: 2, durationMs: 100, loop: false, route: 'sheet', direction: 'e', brief: '앞으로 돌진',
      style: { title: style.title, flow: [...style.flow] } })
  }, dashStyle)
  if (!draft.ok) throw new Error(draft.message)
  const animations = join(game, 'art/make/.animations')
  const draftDir = join(animations, readdirSync(animations).find(hash => existsSync(join(animations, hash, draft.id)))!, draft.id)
  const raw = join(draftDir, 'raw.png')
  writeFileSync(raw, clipPng)
  await clip(['import', draftDir, raw, '--columns', '2'])
  writeFileSync(join(draftDir, 'review.md'), '동작 원본 선택을 검증하는 합성 프레임입니다.')
  await clip(['review', draftDir, '--notes', 'review.md', '--verdict', 'draft', '--open', '그림 완성도는 확인하지 않았습니다.'])
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:directional"]').click()
  const list = page.getByRole('navigation', { name: '동작' })
  await expect(page.locator('.screen-head-meta')).toContainText('동작 2개 · 방향 그림 2개')
  await expect(list.getByRole('heading', { name: '동작 2개 · 방향 그림 2개' })).toBeVisible()
  await list.getByRole('button', { name: /^기준 그림 1프레임/ }).click()
  await expect(page.locator('.as-stage-meta').first()).toHaveText(/^기준 그림 · \d+배$/)
  await expect(list.getByRole('button', { name: /^기준 그림 · 위 · 뒷모습/ })).toBeVisible()
  await expect(list.getByText('만든 방향 2/3: 오른쪽, 아래 · 위 없음', { exact: true })).toBeVisible()
  await list.getByRole('button', { name: '위 방향 요청', exact: true }).click()
  const form = page.getByRole('region', { name: '새 동작 요청' })
  await expect(form.getByRole('textbox', { name: '게임에서 쓰는 이름' })).toHaveValue('walk')
  await expect(form.getByRole('combobox', { name: '바라보는 방향' })).toHaveValue('n')
  await expect(form.getByText('이 요청은 위 방향만 만듭니다.', { exact: true })).toBeVisible()
  await expect(form.getByText('2컷 · 120, 210ms · 반복', { exact: true })).toBeVisible()
  await expect(form.getByRole('button', { name: '핵심 자세 잡기' })).toHaveCount(0)
  await expect(form.getByText('기준 그림 · 위 · 1번 프레임', { exact: true })).toBeVisible()
  await expect(form.getByText('설명에서 동작 방식을 고르지 못했습니다. 아래에서 고르세요', { exact: true })).toBeVisible()
  await expect(form.getByLabel('아직 게임에 넣지 않은 동작에서 고르기')).toHaveCount(0)
  const create = page.getByRole('button', { name: '제작 요청 만들기', exact: true })
  const agentStyle = form.getByRole('radio', { name: '에이전트에게 맡기기', exact: true })
  await expect(agentStyle).toHaveAttribute('aria-checked', 'false')
  await expect(create).toBeDisabled()
  await agentStyle.click()
  await create.click()
  await expect(page.locator('.screen-head-meta')).toHaveText('새 동작 · 위 · 2프레임 · 80×96 · 반복')
  const requests = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return wb.animationList('animation', 'directional')
  })
  expect(requests.find(job => job.spec.motion === 'walk-n')?.spec).toMatchObject({
    motion: 'walk-n', of: 'walk', direction: 'n', sourceMotion: '기준그림-n', durations: [120, 210]
  })

  const variant = requests.find(job => job.spec.motion === 'walk-n')!
  const variantDir = join(game, variant.dir)
  const directionRequest = list.getByRole('button', { name: '위 방향 요청', exact: true })
  const summary = list.getByText(/^만든 방향 2\/3: 오른쪽, 아래/)
  await expect(summary).toHaveText('만든 방향 2/3: 오른쪽, 아래 · 위 실행 기다림')
  await expect(directionRequest).toHaveCount(0)
  writeFileSync(join(variantDir, 'status.json'), JSON.stringify({ version: 1, state: 'working', updatedAt: new Date().toISOString() }))
  await expect(summary).toHaveText('만든 방향 2/3: 오른쪽, 아래 · 위 만드는 중')
  await expect(directionRequest).toHaveCount(0)
  const variantSource = join(variantDir, 'raw.png')
  writeFileSync(variantSource, clipPng)
  await clip(['import', variantDir, variantSource, '--columns', '2'])
  writeFileSync(join(variantDir, 'review.md'), '방향 요청 상태를 검증하는 합성 프레임입니다.')
  await clip(['review', variantDir, '--notes', 'review.md', '--verdict', 'draft', '--open', '그림 완성도는 확인하지 않았습니다.'])
  await expect(summary).toHaveText('만든 방향 2/3: 오른쪽, 아래 · 위 확인 대기')
  await expect(directionRequest).toHaveCount(0)
  expect((await page.evaluate(id => window.wb.animationDelete('animation', 'directional', id), variant.spec.id)).ok).toBe(true)
  await expect(summary).toHaveText('만든 방향 2/3: 오른쪽, 아래 · 위 없음')
  await expect(directionRequest).toBeVisible()

  await list.getByRole('button', { name: /^walk\s/ }).click()
  await expect(page.getByText('walk_n.png(노멀맵)를 넣으면 빛 계산이 켜집니다.', { exact: true })).toBeVisible()
  await page.getByRole('main', { name: '그림 작업 공간' }).getByRole('group', { name: '프레임' }).getByRole('button', { name: /^프레임 2,/ }).click()
  await page.locator('.review-screen .screen-head').getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '애니메이션 만들기', exact: true }).click()
  await expect(form.getByRole('combobox', { name: '바라보는 방향' })).toHaveValue('e')
  const otherDirections = form.getByRole('checkbox', { name: '그려 둔 방향마다 동작 만들기' })
  await expect(otherDirections).toBeChecked()
  await expect(form.getByText('기준 방향을 게임에 넣으면 나머지 방향의 제작 요청을 저장합니다.', { exact: true })).toBeVisible()
  await otherDirections.uncheck()
  await expect(form.getByText('이 요청은 오른쪽 방향만 만듭니다. 게임에 넣은 뒤 목록에서 아래, 위 방향을 요청하세요.', { exact: true })).toBeVisible()
  await expect(form.getByText('walk · 2번 프레임', { exact: true })).toBeVisible()
  await form.getByLabel('아직 게임에 넣지 않은 동작에서 고르기').selectOption({ label: 'dash (초안)' })
  await form.getByRole('button', { name: 'dash 2번 프레임', exact: true }).click()
  await expect(form.getByText('아직 안 넣은 dash · 2번 프레임', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '새 동작 요청 닫기', exact: true }).click()
  const published = await page.evaluate(id => window.wb.animationPublish('animation', 'directional', id), draft.id)
  expect(published.ok).toBe(true)
  await list.getByRole('button', { name: '아래 방향 요청', exact: true }).click()
  await expect(form.getByRole('radio', { name: dashStyle.title })).toHaveAttribute('aria-checked', 'true')
})

test('등록 에셋: 빠진 방향을 확인하고 한꺼번에 요청한다', async () => {
  const asset = 'batch-directional'
  const dir = join(game, 'assets/characters', asset)
  mkdirSync(dir)
  const picture = PNG.sync.read(readFileSync(join(game, 'assets/characters/hero/base.png')))
  const png = PNG.sync.write(picture)
  for (const name of ['기준그림', '기준그림-s', '기준그림-n']) writeFileSync(join(dir, `${name}.png`), png)
  const sheet = new PNG({ width: 160, height: 96 })
  PNG.bitblt(picture, sheet, 0, 0, 80, 96, 0, 0)
  PNG.bitblt(picture, sheet, 0, 0, 78, 96, 82, 0)
  const clipPng = PNG.sync.write(sheet)
  writeFileSync(join(dir, 'idle.png'), clipPng)
  const one = { frameWidth: 80, frameHeight: 96, frameCount: 1 }
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({
    version: 1, displayName: '방향 묶음 확인', swapWeapon: true, directions: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
    motions: { 기준그림: one, '기준그림-s': { ...one, of: '기준그림', dir: 's' }, '기준그림-n': { ...one, of: '기준그림', dir: 'n' },
      idle: { ...one, frameCount: 2 } }
  }))
  for (const motion of ['walk', 'run']) {
    const draft = await page.evaluate(({ asset, motion }) => window.wb.animationCreate('animation', asset, {
      motion, sourceMotion: '기준그림', sourceFrame: 0, frameCount: 2, durationMs: 100,
      loop: true, route: 'sheet', direction: 'e', brief: '제자리에서 발을 움직임', style: null, hand: false
    }), { asset, motion })
    if (!draft.ok) throw new Error(draft.message)
    const request = (await page.evaluate(asset => window.wb.animationList('animation', asset), asset)).find(job => job.spec.id === draft.id)!
    const requestDir = join(game, request.dir)
    const raw = join(requestDir, 'raw.png')
    writeFileSync(raw, clipPng)
    await clip(['import', requestDir, raw, '--columns', '2'])
    writeFileSync(join(requestDir, 'review.md'), '방향 묶음 요청을 검증하는 합성 프레임입니다.')
    await clip(['review', requestDir, '--notes', 'review.md', '--verdict', 'draft', '--open', '그림 완성도는 확인하지 않았습니다.'])
    expect((await page.evaluate(({ asset, id }) => window.wb.animationPublish('animation', asset, id), { asset, id: draft.id })).ok).toBe(true)
  }
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${asset}"]`).click()
  const list = page.getByRole('navigation', { name: '동작' })
  const walk = list.getByRole('button', { name: /^walk\s/ })
  await walk.click()
  await walk.locator('..').getByRole('button', { name: '위 방향 요청', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: '이 동작은 무기를 들지 않음' })).toBeChecked()
  await page.getByRole('button', { name: '새 동작 요청 닫기', exact: true }).click()
  const batch = list.getByRole('button', { name: '빠진 방향 모두 요청 (4건)', exact: true })
  const status = list.locator('.as-direction-batch')
  await expect(batch).toBeVisible()
  const height = await status.evaluate(element => element.getBoundingClientRect().height)
  await batch.click()
  const dialog = page.getByRole('dialog', { name: '빠진 방향 모두 요청' })
  await expect(dialog.getByText('걷기 (walk) · 아래, 위')).toBeVisible()
  await expect(dialog.getByText('달리기 (run) · 아래, 위')).toBeVisible()
  await expect(dialog.getByText('대기 (idle) · 게임에 넣은 요청이 없습니다. 목록에서 하나씩 요청하세요.')).toBeVisible()
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toHaveCount(0)
  const pending = () => page.evaluate(asset => window.wb.animationList('animation', asset)
    .then(jobs => jobs.filter(job => job.state !== 'published').map(job => job.spec.motion).sort()), asset)
  expect(await pending()).toEqual([])

  await batch.click()
  const duplicate = await page.evaluate(asset => window.wb.animationCreate('animation', asset, {
    motion: 'walk', sourceMotion: '기준그림-s', sourceFrame: 0, frameCount: 2, durationMs: 100,
    loop: true, route: 'sheet', direction: 's', brief: '묶음 창과 동시에 요청', style: null
  }), asset)
  expect(duplicate.ok).toBe(true)
  // Refresh the list while the confirmation is open, independent of the file watcher's timing.
  await app.evaluate(({ BrowserWindow }, channel) => {
    BrowserWindow.getAllWindows()[0].webContents.send(channel, { gameId: 'animation', scope: 'maker' })
  }, EVENTS.changed)
  await expect(page.locator('.as-direction-batch > div > button')).toHaveText('빠진 방향 모두 요청 (3건)')
  await dialog.getByRole('button', { name: '4건 요청', exact: true }).click()
  await expect(status.getByRole('status')).toHaveText('3건 요청함 · 아래 실패: 아래 걷기 요청이 이미 있습니다.')
  expect(await pending()).toEqual(['run-n', 'run-s', 'walk-n', 'walk-s'])
  const jobs = await page.evaluate(asset => window.wb.animationList('animation', asset), asset)
  for (const motion of ['run-n', 'run-s', 'walk-n']) expect(jobs.find(job => job.spec.motion === motion)?.spec.hand).toBe(false)
  await expect(list.getByRole('button', { name: /^빠진 방향 모두 요청/ })).toHaveCount(0)
  await expect(walk).toHaveAttribute('aria-current', 'true')
  expect(await status.evaluate(element => element.getBoundingClientRect().height)).toBe(height)
})

test('등록 에셋: 실행 기다림을 한꺼번에 올리고 요청마다 대기를 취소한다', async () => {
  const asset = 'batch-runner'
  const dir = join(game, 'assets/characters', asset)
  mkdirSync(dir)
  cpSync(join(game, 'assets/characters/hero/base.png'), join(dir, 'base.png'))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, displayName: '묶음 실행 확인',
    motions: { base: { frameWidth: 80, frameHeight: 96, frameCount: 1 } } }))
  const release = join(root, 'batch-runs-finished')
  writeFileSync(join(root, 'agent-script.json'), JSON.stringify([{ wait: release }]))
  const fake = join(APP, 'tests/unit/fixtures/agents/fake-agent.mjs')
  await page.evaluate(settings => window.wb.saveAgentSettings(settings), { ...MANUAL_AGENTS, claudePath: fake })
  try {
    const ids = new Map<string, string>()
    for (const motion of ['stepe', 'stepd', 'stepc', 'stepb', 'stepa']) {
      const made = await page.evaluate(({ asset, motion }) => window.wb.animationCreate('animation', asset, {
        motion, sourceMotion: 'base', sourceFrame: 0, frameCount: 4, durationMs: 100,
        loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작'
      }), { asset, motion })
      if (!made.ok) throw new Error(made.message)
      ids.set(motion, made.id)
    }
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${asset}"]`).click()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1100, height: 960 }))
    const list = page.getByRole('navigation', { name: '동작' })
    await expect(list).toHaveCSS('width', '200px')
    const rows = list.getByRole('button', { name: /^step[a-e]\s/ })
    const batch = list.getByRole('button', { name: '실행 기다림 5건 모두 실행', exact: true })
    await expect(rows).toHaveCount(5)
    await expect(rows.first()).toHaveAccessibleName(/^stepa /)
    await rows.first().click()
    const rowTop = () => rows.first().evaluate(element => element.getBoundingClientRect().top)
    const top = await rowTop()
    await expect(batch).toHaveAttribute('title', '에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.')
    await app.evaluate(({ ipcMain }, channel) => {
      const handler = (ipcMain as unknown as { _invokeHandlers: Map<string, Parameters<Electron.IpcMain['handle']>[1]> })._invokeHandlers.get(channel)
      if (!handler) throw new Error('Missing batch IPC handler')
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (event, gameId: string) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler)
        return handler(event, gameId, [])
      })
    }, IPC.agentRunEnqueue)
    await batch.click()
    await expect(list.locator('.run-batch-action').getByRole('status')).toHaveText('실행을 기다리는 새 요청이 없습니다.')
    await expect(batch).toBeEnabled()
    expect(await rowTop()).toBe(top)
    await batch.click()
    await expect(rows.first()).toHaveAttribute('aria-current', 'true')
    await expect(rows.nth(2)).toContainText('에이전트 작업 중')
    await expect(rows.nth(3)).toContainText('이 게임에서 1번째 · 전체 1번째')
    await expect(rows.nth(4)).toContainText('이 게임에서 2번째 · 전체 2번째')
    await expect(list.getByRole('button', { name: /모두 실행/ })).toHaveCount(0)
    expect(await rowTop()).toBe(top)

    await rows.nth(3).click()
    const handoff = page.getByRole('region', { name: '에이전트 실행' })
    await expect(handoff.getByText('이 게임에서 1번째 · 전체 1번째 · 앞 작업이 끝나면 시작합니다.')).toBeVisible()
    await expect(page.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
    await handoff.getByRole('button', { name: '대기 취소' }).click()
    await expect(rows.nth(3)).toContainText('실행 기다림')
    await expect(rows.nth(4)).toContainText('이 게임에서 1번째 · 전체 1번째')

    const target = (motion: string) => ({ kind: 'animation' as const, gameId: 'animation', asset, id: ids.get(motion)! })
    // The list also says 작업 중 before spawn. Wait for a saved run before testing stop.
    // Read the record here because the review test replaces agentRunGet in this Electron session.
    const waitForSpawn = (motion: string) => {
      const key = createHash('sha256').update(agentTargetKey(target(motion))).digest('hex').slice(0, 16)
      const folder = join(root, 'userData', 'agent-runs', key)
      return expect.poll(() => existsSync(folder) && readdirSync(folder).some(run => existsSync(join(folder, run, 'run.json')))).toBe(true)
    }
    const stop = (motion: string) => page.evaluate(value => window.wb.agentRunStop(value), target(motion))
    await waitForSpawn('stepa')
    expect(await stop('stepa')).toEqual({ ok: true })
    await expect(rows.nth(4)).toContainText('에이전트 작업 중')
    await expect(rows.first()).toContainText('멈춤')
    await rows.first().click()
    await expect(page.locator('.screen-head-status')).toContainText('멈췄습니다. 「실행」을 누르면 이어서 만듭니다.')
    for (const motion of ['stepb', 'stepc', 'stepe']) {
      await waitForSpawn(motion)
      expect(await stop(motion)).toEqual({ ok: true })
    }
  } finally {
    writeFileSync(release, '')
    await page.evaluate(settings => window.wb.saveAgentSettings(settings), MANUAL_AGENTS)
  }
})
