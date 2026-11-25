import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'

const APP = join(__dirname, '../..')
const REPO = join(APP, '..')
let root = '', game = ''
let app: ElectronApplication
let page: Page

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
  app = await electron.launch({ args: ['.'], cwd: APP, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})
test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('request → real Aseprite import/export → playback review → additive registration', async ({}, info) => {
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hero"]').click()
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  const panel = page.getByRole('region', { name: '애니메이션 제작' })
  const workspacePlayer = page.getByRole('region', { name: '재생', exact: true })
  // The request floats over the screen: the toggle stays pressed and the frames stay visible beside it.
  await expect(page.getByRole('button', { name: '애니메이션 만들기', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog', { name: '애니메이션 만들기' }).getByRole('region', { name: '애니메이션 제작' })).toBeVisible()
  await expect(workspacePlayer).toBeVisible()
  // The hero's base motion is one picture: the first frame is selected without a numeric frame picker.
  await expect(panel.getByRole('spinbutton', { name: '기준 프레임', exact: true })).toHaveCount(0)
  await expect(panel.getByText('기준 그림: base의 1번 프레임 · 원래 그림은 바뀌지 않습니다', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '공격', exact: true }).click()
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`request-${width}.png`) })
  }
  await panel.getByRole('radio', { name: '팔·무기 휘두르기', exact: true }).click()
  await panel.getByRole('button', { name: '제작 요청 만들기', exact: true }).click()
  await expect(panel.getByText('요청 저장됨 · 아직 실행 안 함', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await panel.getByText('직접 실행하기', { exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Codex 명령 복사' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Claude 명령 복사' })).toBeVisible()
  const animationRoot = join(game, 'art/make/.animations')
  const assetRoot = join(animationRoot, readdirSync(animationRoot)[0])
  const dir = join(assetRoot, readdirSync(assetRoot)[0])
  const handoff = panel.getByRole('region', { name: '에이전트 실행' })
  await expect(handoff).toContainText('아래 실행 방법 중 하나를 선택하세요.')
  await handoff.getByRole('button', { name: '작업 지시 복사', exact: true }).click()
  const requestText = readFileSync(join(dir, 'request.md'), 'utf8')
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
  await cli(['import', dir, join(dir, 'raw.png'), '--columns', '8'])
  expect(existsSync(join(dir, 'draft.aseprite'))).toBe(true)
  writeFileSync(join(dir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
  await cli(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
  await expect(panel.getByRole('button', { name: /attack 내 차례/ })).toBeVisible()
  await expect(panel.getByLabel('만든 동작 미리보기')).toBeVisible()
  await expect(panel.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeDisabled()
  // A key used in the panel stays there: Space presses its frame button, not the player behind it.
  await panel.getByRole('button', { name: '제작 프레임 4', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(panel.getByText('4 / 8 · 90ms', { exact: true })).toBeVisible()
  await panel.getByLabel('이전 프레임 겹쳐 보기').check()
  // On the asset screen the frame playing is the outlined one (U1 review): played, the outline moves on from 4.
  const frames = panel.getByRole('group', { name: '제작 프레임' })
  await expect(frames.getByRole('button', { name: '제작 프레임 4', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: '재생', exact: true }).click()
  await expect(frames.getByRole('button', { name: '제작 프레임 4', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(frames.getByRole('button', { pressed: true })).toHaveCount(1)
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const stage = panel.locator('.animation-stage')
    expect(await stage.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true)
    const referenceBox = await panel.getByLabel('요청 당시 기준 그림').boundingBox()
    const outputBox = await panel.getByLabel('만든 동작 미리보기').boundingBox()
    expect(referenceBox).not.toBeNull()
    expect(outputBox).not.toBeNull()
    expect(Math.abs(referenceBox!.y - outputBox!.y)).toBeLessThan(1)
    expect(referenceBox!.height).toBe(outputBox!.height)
    await page.screenshot({ path: info.outputPath(`review-${width}.png`) })
  }
  await panel.getByRole('checkbox', { name: /얼굴·장비/ }).check()
  await panel.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
  await expect(page.getByRole('button', { name: '애니메이션 만들기', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('dialog', { name: '애니메이션 만들기' })).toHaveCount(0)
  expect(readFileSync(join(game, 'assets/characters/hero/base.png'))).toEqual(original)
  const layout: unknown = JSON.parse(readFileSync(join(game, 'assets/characters/hero/asset.json'), 'utf8'))
  expect(layout).toMatchObject({ motions: { base: { frameCount: 1 }, attack: { frameWidth: 80, frameHeight: 96, frameCount: 8, durations: Array(8).fill(90), loop: false } } })
  await expect(workspacePlayer.locator('.controls')).toContainText('90ms')
  const player = page.getByRole('region', { name: '재생', exact: true })
  await expect(player.getByText('프레임 8 / 8', { exact: true })).toBeVisible()
  await expect(player.getByRole('button', { name: '재생', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await player.getByRole('button', { name: '재생', exact: true }).click()
  await expect(player.getByRole('button', { name: '재생', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(player.getByRole('button', { name: '재생', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(player.getByText('프레임 8 / 8', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('registered.png') })

  // Esc inside the panel closes it like the toggle.
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  await panel.getByRole('button', { name: '새로고침', exact: true }).focus()
  await page.keyboard.press('Space')
  await expect(workspacePlayer.getByRole('button', { name: '재생', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '애니메이션 만들기' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '애니메이션 만들기', exact: true })).toHaveAttribute('aria-pressed', 'false')
})

test('할 일 › 애니메이션 확인: 게임에 넣기 and Enter wait for 확인함, then each registers; R with a reason asks again', async () => {
  const cli = (args: string[]) => promisify(execFile)(process.env.WB_TEST_PYTHON ?? 'python3', [join(REPO, 'tools/animate/clip.py'), ...args], { cwd: REPO, timeout: 150_000 })
    .catch((e: { stdout?: string; stderr?: string }) => { throw new Error(`${e.stdout ?? ''}\n${e.stderr ?? ''}`) })
  const animations = join(game, 'art/make/.animations')
  const dirOf = (id: string): string => join(animations, readdirSync(animations).find((hash) => existsSync(join(animations, hash, id)))!, id)
  // Three requests made ready for review the way an agent does it (the same transport fixture as above).
  const ids = new Map<string, string>()
  for (const motion of ['jump', 'walk', 'hit']) {
    const made = await page.evaluate(async (name) => {
      const { wb } = globalThis as unknown as { wb: { animationCreate: (...args: unknown[]) => Promise<{ ok: boolean; id?: string }> } }
      return wb.animationCreate('animation', 'hero', { motion: name, sourceMotion: 'base', sourceFrame: 0, frameCount: 4, durationMs: 100, loop: true, route: 'sheet', direction: '기준 방향', brief: '제자리 동작' })
    }, motion)
    expect(made.ok).toBe(true)
    ids.set(motion, made.id!)
    const dir = dirOf(made.id!)
    const png = new PNG({ width: 80 * 4, height: 96 })
    for (let i = 0; i < 4; i++) for (let y = 16; y < 88; y++) for (let x = 28 + i; x < 52 + i; x++) png.data.set([48, 64, 80, 255], (y * png.width + i * 80 + x) * 4)
    writeFileSync(join(dir, 'raw.png'), PNG.sync.write(png))
    await cli(['import', dir, join(dir, 'raw.png'), '--columns', '4'])
    writeFileSync(join(dir, 'review.md'), '전송 검사용 합성 프레임입니다. 실제 Aseprite 저장·내보내기와 시간만 확인하며 그림 완성도 검증은 아닙니다.')
    await cli(['review', dir, '--notes', 'review.md', '--verdict', 'draft', '--open', '합성 프레임의 동작 완성도는 확인하지 않았습니다.'])
  }
  const motions = (): string[] => Object.keys((JSON.parse(readFileSync(join(game, 'assets/characters/hero/asset.json'), 'utf8')) as { motions: Record<string, unknown> }).motions)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  const list = page.getByRole('complementary', { name: '할 일 목록' })
  const folded = list.getByRole('button', { name: /hero · 새 동작 3개/ })
  await expect(folded).toBeVisible()
  if (await folded.getAttribute('aria-expanded') === 'false') await folded.click()
  const head = page.locator('.review-screen .screen-head')
  const publish = head.getByRole('button', { name: '게임에 넣기', exact: true })
  const checked = head.getByRole('checkbox', { name: '재생·정지하며 확인함' })
  // A folded row says only the motion ("jump …"); the last one left is a row of its own ("hero · hit …").
  const row = (motion: string) => list.getByRole('button', { name: new RegExp(`^(hero · )?${motion}`) })
  const open = async (motion: string): Promise<void> => {
    await row(motion).click()
    await expect(head.locator('h1')).toHaveText(`hero · ${motion}`)
    await expect(page.getByLabel('만든 동작 미리보기')).toBeVisible()
  }

  // jump: before 확인함 neither the button nor Enter registers it; after it, the button does.
  await open('jump')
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

  // hit: R with an empty reason puts the cursor in 고칠 점; with a reason written (cursor elsewhere) R asks again.
  await open('hit')
  const reason = page.getByLabel('고칠 점', { exact: true })
  await row('hit').focus()
  await page.keyboard.press('r')
  await expect(reason).toBeFocused()
  await reason.fill('팔이 더 크게 움직이게')
  await row('hit').focus()
  const before = readdirSync(join(animations, readdirSync(animations)[0])).length
  await page.keyboard.press('r')
  await expect.poll(() => readdirSync(join(animations, readdirSync(animations)[0])).length).toBe(before + 1)
  // The new request carries the reason written (U1 review).
  const old = dirOf(ids.get('hit')!)
  await expect.poll(() => existsSync(join(old, 'superseded.json'))).toBe(true)
  const next = (JSON.parse(readFileSync(join(old, 'superseded.json'), 'utf8')) as { id: string }).id
  expect(readFileSync(join(dirOf(next), 'request.md'), 'utf8')).toContain('팔이 더 크게 움직이게')
  expect(motions()).not.toContain('hit')
})
