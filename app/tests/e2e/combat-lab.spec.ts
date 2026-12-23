import { aixelEffectName } from '../../src/main/assets/aixelBundle'
import { publishLayeredEffect } from './fixtures/aixel-effect'
import { skillDefinition, withDelivery } from '../../src/shared/playAssets'
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { MANUAL_AGENTS } from './agents-off'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import type { PlayBundle } from '../../src/shared/playAssets'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import { PREREQS } from '../fixtures/test-prereqs'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { captureDir } from '../fixtures/test-run'

requirePrereqs('python')

const APP = join(__dirname, '../..')
const REPO = join(APP, '..')
const SHOTS = join(captureDir('WB_SHOTS', 'captures', join(__dirname, '../..')), 'combat-lab')
let root = '', game = '', userData = ''
let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && e[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ cwd: APP, args: ['.'], env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await resize(1440, 960)
}
async function resize(width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s.width, s.height), { width, height })
}
async function number(scope: Locator, name: string, value: number): Promise<void> {
  const input = scope.getByRole('spinbutton', { name, exact: true })
  await input.fill(String(value)); await input.press('Enter')
}
async function seek(scope: Locator, time: number): Promise<void> {
  await scope.getByRole('slider', { name: '스킬 시점' }).evaluate((el: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, time)
}
async function openReplay(experimentId: string): Promise<void> {
  const client = new Client({ name: 'combat-lab-e2e', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(APP, 'out/main/mcp.js'), '--user-data', userData], cwd: tmpdir(), stderr: 'pipe' }))
    const result = await client.callTool({ name: 'open_attempt', arguments: { gameId: 'sprite-lab', experimentId, attemptId: 'a1', show: 'result' } })
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
  } finally { await client.close() }
}
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(SHOTS, `${name}.png`), scale: 'css' })
const painted = async (scope: Locator): Promise<void> => {
  await expect.poll(() => scope.locator('canvas').evaluate((el: HTMLCanvasElement) => {
    const pixels = el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data
    const colors = new Set<number>()
    if (!pixels) return 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3]) colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2])
    return colors.size
  })).toBeGreaterThan(12)
}
/**
 * W96 clip: the result replay's parts (compare bar, replay, what changed, feedback) stack without overlapping, the replay
 * keeps its height and its picture stays inside it.
 */
async function replayStacked(view: Locator, label: string): Promise<void> {
  const layout = await view.evaluate((el) => {
    const parts = [...el.children].filter((child) => (child as HTMLElement).checkVisibility()).map((child) => {
      const r = child.getBoundingClientRect()
      return { name: child.className, top: r.top, bottom: r.bottom }
    })
    const replay = el.querySelector('.combat-replay')?.getBoundingClientRect()
    const canvas = el.querySelector('.combat-replay canvas')?.getBoundingClientRect()
    return { parts, replay: replay && { top: replay.top, bottom: replay.bottom }, canvas: canvas && { top: canvas.top, bottom: canvas.bottom } }
  })
  const overlaps = layout.parts.slice(1).flatMap((part, i) => part.top < layout.parts[i].bottom - 1 ? [`${layout.parts[i].name} / ${part.name}`] : [])
  expect(overlaps, `${label} 겹침`).toEqual([])
  expect(layout.parts.filter((part) => part.bottom - part.top < 1).map((part) => part.name), `${label} 높이 0`).toEqual([])
  if (!layout.replay || !layout.canvas) throw new Error(`${label}: the replay or its picture is missing`)
  expect(layout.replay.bottom - layout.replay.top, `${label} 재생 칸 높이`).toBeGreaterThan(150)
  expect(layout.canvas.top >= layout.replay.top - 1 && layout.canvas.bottom <= layout.replay.bottom + 1, `${label} 그림이 재생 칸 안`).toBe(true)
}
const noOverflow = async (): Promise<void> => { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true) }

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-combat-'))
  game = join(root, 'game'); userData = join(root, 'userData')
  const source = join(REPO, 'examples/sprite-lab/assets')
  for (const name of ['knight', 'slime_lava', 'draft_cave_arena', 'draft_cave_rock']) cpSync(join(source, 'characters', name), join(game, 'assets/characters', name), { recursive: true })
  for (const kind of ['effects', 'skills']) cpSync(join(source, kind), join(game, 'assets', kind), { recursive: true })
  const target = join(game, 'assets/characters/slime_lava/asset.json')
  const targetManifest = JSON.parse(readFileSync(target, 'utf8'))
  writeFileSync(target, JSON.stringify({ ...targetManifest, reactions: { light: 'walk', death: 'attack' } }))
  const file = join(game, 'assets/skills/skill-1/skill.json')
  const skill = JSON.parse(readFileSync(file, 'utf8')) as PlayBundle['skill']
  writeFileSync(file, JSON.stringify(skillDefinition(withDelivery({ ...skill, name: '기사 돌진', activeStart: 1, activeEnd: 3, hitFrame: 2, hitbox: { x: 4, y: -30, width: 28, height: 28 } }, 'dash'))))
  const knight = join(game, 'assets/characters/knight/asset.json')
  const character = JSON.parse(readFileSync(knight, 'utf8'))
  character.swapWeapon = true
  character.motions.attack.hand = { version: 1, source: 'marked', frames: Array.from({ length: 6 }, () => ({ at: [24, 20], pose: 'held', layer: 'front' })) }
  writeFileSync(knight, JSON.stringify(character))
  const pick = join(game, 'assets/characters/pick')
  mkdirSync(pick)
  const png = new PNG({ width: 64, height: 16 })
  const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) => {
    png.data.set([252, 0, 213, 255], (4 * png.width + cell * 16 + 3) * 4)
    png.data.set([0, 252, 213, 255], (4 * png.width + cell * 16 + 8) * 4)
    return [pose, { cell, grip: [3, 4], tip: [8, 4], angle: WEAPON_POSE_ANGLES[pose] }]
  }))
  writeFileSync(join(pick, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '광부 곡괭이' }))
  writeFileSync(join(pick, 'item.json'), JSON.stringify({ size: 16, poseSet: { version: 1, sheet: 'pick.poses.png', poses, madeFor: 'pick' } }))
  writeFileSync(join(pick, 'pick.poses.png'), PNG.sync.write(png))
  const other = join(game, 'assets/skills/skill-other')
  mkdirSync(other)
  writeFileSync(join(other, 'skill.json'), JSON.stringify({ ...skill, id: 'skill-other', name: '채굴' }))
  writeFileSync(join(game, 'workbench-skills.json'), JSON.stringify({ version: 1, skills: {
    mine: { skill: 'skill-other', path: 'res://assets/skills/skill-other/skill.json' },
  } }))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(userData)
  const godot = PREREQS.godot.value(process.env)
  const config: AppConfig = { games: [{ id: 'sprite-lab', name: 'Sprite Lab', path: game, godotPath: godot }], godotPath: godot, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  mkdirSync(SHOTS, { recursive: true })
  await launch()
})
test.afterEach(async () => { await app?.close(); if (root) rmSync(root, { recursive: true, force: true }) })

test('real contact, miss, collision, death and an immutable replay survive request/result/restart', async () => {
  const original = readFileSync(join(game, 'assets/skills/skill-1/skill.json'), 'utf8')
  // 2026-11-15: 스킬·피격 실험 opens from a skill's sheet (Godot에서 맞는지 검사 → 장면 자세히 고치기).
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /기사 돌진/ }).first().click()
  // 2026-11-25 (ux-redesign U3): 스킬 한 장 is a review screen (region 스킬 화면); 에이전트와 다듬기 is in the side panel's 에이전트 tab.
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await sheet.getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await sheet.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  // 2차 V4 (FX-Lab's frame): the replay is the stage, its play line the 읽는 줄 and what happened the 무대 아래 칸; the
  // settings are the side panel's tabs 장면 · 이동과 피격 · 판정 · 피해·연출.
  const tab = (name: string): Promise<void> => lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  await expect(lab.getByLabel('판정 스킬')).toHaveValue('skill-1')
  await tab('장면')
  await expect(lab.getByLabel('피격 동작', { exact: true })).toHaveValue('walk')
  await expect(lab.getByLabel('사망 동작', { exact: true })).toHaveValue('attack')
  await expect(lab.getByRole('button', { name: '이 캐릭터 기본으로 저장' })).toBeDisabled()
  await expect(lab.getByText('저장한 값과 같음', { exact: true })).toBeVisible()
  const replay = lab.getByRole('region', { name: '스킬 판정 재생' })
  const readout = lab.locator('.combat-readout')
  await expect(readout).toContainText(/접촉 \d+ms/)
  await painted(replay)
  await seek(lab, 1200)
  await expect(readout).toContainText('HP 20/30')
  await number(lab, '피격자 위치 (px)', 240)
  await seek(lab, 1200)
  await expect(readout).toContainText('빗나감 · 피해와 밀림 없음')
  await expect(readout).toContainText('HP 30/30')
  await number(lab, '피격자 위치 (px)', 140)
  await tab('이동과 피격')
  await number(lab, '돌진 거리 (px)', 60)
  await tab('피해·연출')
  await number(lab, '밀림 거리 (px)', 40)
  await tab('장면')
  await lab.getByLabel('등록 맵', { exact: true }).selectOption('draft_cave_arena')
  await lab.getByLabel('충돌 소품', { exact: true }).selectOption('draft_cave_rock')
  await number(lab, '소품 위치 (px)', 175)
  await seek(lab, 650)
  await expect(readout).toContainText('벽·소품 정지')
  await painted(replay)
  await shot('1440-contact-prop')
  const points = []
  for (const [locator, label] of [
    [lab.getByLabel('등록 맵', { exact: true }), '등록 맵과 충돌 소품 선택'],
    [lab.locator('.combat-intent'), '지금 단계와 다음 변화'],
    [lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '이동과 피격', exact: true }), '경직·회복·밀림 따로 조정'],
    [lab.getByRole('button', { name: '실험으로 남기기' }), '같은 장면으로 요청·비교 시작']
  ] as const) {
    const box = await locator.boundingBox()
    if (!box) throw new Error(`missing guide control: ${label}`)
    points.push({ ...box, label })
  }
  writeFileSync(join(SHOTS, 'combat-screen.json'), JSON.stringify({ width: 1440, height: 960, points }, null, 2))
  await resize(1100, 800); await noOverflow()
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await shot('1100-contact-prop')
  await resize(1440, 960)
  // A placement problem: the 상태 줄 says it, the stage says why, and 실험으로 남기기 is off.
  await number(lab, '피격자 위치 (px)', 175)
  await expect(lab.getByRole('alert').filter({ hasText: '시작 위치가 충돌 소품 안' })).toBeVisible()
  await expect(lab.locator('.screen-head-status')).toContainText('배치 문제')
  await expect(lab.getByRole('button', { name: '실험으로 남기기' })).toBeDisabled()
  await number(lab, '피격자 위치 (px)', 140)
  await number(lab, '피격자 HP', 5)
  await seek(lab, 1200)
  await expect(readout).toContainText('사망 · 행동 불가')
  await expect(readout).not.toContainText('피격 동작 미연결')
  const deathMotion = lab.getByLabel('사망 동작', { exact: true })
  await deathMotion.selectOption('')
  await seek(lab, 1200)
  await expect(readout).toContainText('피격 동작 미연결')
  await deathMotion.selectOption('attack')
  await number(lab, '피격자 HP', 30)
  // The Godot check is the 화면 머리's; its result is the 상태 줄's and the 무대 아래 칸's Godot 검사 tab. Switching to
  // 맵 전투 and back while it runs keeps it (V4a review P2).
  const head = lab.locator('.screen-head')
  const bareNotice = head.getByText('무기 피해 보정 없이 검사', { exact: true })
  await expect(bareNotice).toBeVisible()
  await head.getByRole('button', { name: 'Godot에서 판정 검사' }).click()
  const modes = lab.getByRole('group', { name: '장면 종류' })
  await modes.getByRole('button', { name: '맵 전투', exact: true }).click()
  await expect(head.getByRole('button', { name: 'Godot에서 기록 검사' })).toBeVisible()
  await expect(bareNotice).toBeVisible()
  await modes.getByRole('button', { name: '한 번 맞히기', exact: true }).click()
  await expect(lab.locator('.screen-head-status')).toContainText(/Godot 실행 중|Godot 검사 통과/)
  await expect(lab.locator('.screen-head-status')).toContainText('Godot 검사 통과')
  const under = lab.getByRole('region', { name: '무대 아래' })
  await expect(under.locator('.combat-run')).toContainText('Godot 검사 통과')
  await expect(under.locator('.combat-under').first()).toBeHidden()
  await expect(under.getByRole('button', { name: '검사 파일 보기' })).toBeInViewport()
  await under.getByRole('button', { name: '사건', exact: true }).click()
  await expect(readout).toBeVisible()
  // Space plays and pauses with the focus on no control (V4a review P3).
  const read = lab.locator('.read-bar')
  await lab.locator('.screen-head h1').click()
  await page.keyboard.press('Space')
  await expect(read.getByRole('button', { name: '일시정지', exact: true })).toBeVisible()
  await page.keyboard.press('Space')
  await expect(read.getByRole('button', { name: '재생', exact: true })).toBeVisible()
  // Toggling looping during playback must keep it running.
  await read.getByRole('button', { name: '재생', exact: true }).click()
  await read.getByRole('button', { name: '반복', exact: true }).click()
  await expect(read.getByRole('button', { name: '일시정지', exact: true })).toBeVisible()
  await read.getByRole('button', { name: '처음', exact: true }).click()
  // 실험으로 남기기 makes the experiment with this scene and opens it on the skill's sheet, where the request is written.
  await lab.getByRole('button', { name: '실험으로 남기기' }).click()
  const work = page.getByRole('region', { name: '스킬 화면' })
  const agent = work.locator('.view-bar').getByRole('button', { name: '에이전트', exact: true })
  if (await agent.getAttribute('aria-pressed') !== 'true') await agent.click()
  const refine = work.getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByLabel('에이전트에게 맡길 것').fill('경직을 500ms로 늘려 비교')
  await refine.getByRole('button', { name: '요청', exact: true }).click()
  await expect(refine).toContainText('내 요청 1')
  const id = readdirSync(join(game, 'gym/experiments')).find((n) => !n.startsWith('.'))
  if (!id) throw new Error('experiment not created')
  const dir = join(game, 'gym/experiments', id, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8')) as { staging: { bundle: PlayBundle; conditions: { combat: { prop: string } } } }
  expect(input.staging.conditions.combat.prop).toBe('draft_cave_rock')
  const bundle = input.staging.bundle
  if (!bundle.skill.combat) throw new Error('combat settings lost')
  bundle.skill.combat.stunMs = 500
  mkdirSync(join(dir, 'work'), { recursive: true })
  writeFileSync(join(dir, 'work/bundle.json'), JSON.stringify(bundle))
  for (const args of [['start', dir], ['result', dir, '--bundle', join(dir, 'work/bundle.json'), '--summary', '경직 500ms', '--change', '3:경직만 연장']]) execFileSync('python3', [join(REPO, 'tools/gym/gym.py'), ...args], { timeout: 60_000, killSignal: 'SIGKILL' })
  await expect(work.getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await expect(work.getByRole('region', { name: '바뀐 곳' })).toContainText('320→500')
  // Godot checks use their own case placements. Open the attempt to replay its captured scene.
  await openReplay(id)
  const resultView = work.getByRole('region', { name: '결과 재생' })
  const review = resultView.getByRole('region', { name: '스킬 판정 재생' })
  await seek(review, 650)
  await expect(review.locator('.combat-readout')).toContainText('경직 · 행동 불가')
  await resultView.getByRole('button', { name: '비교할 것', exact: true }).click()
  await expect(resultView.getByRole('combobox', { name: '비교할 것' })).toHaveValue('input')
  await seek(review, 650)
  await expect(review.locator('.combat-readout')).toContainText('대상 행동 가능')
  await resultView.getByRole('button', { name: '결과 1', exact: true }).click()
  await seek(review, 650); await painted(review); await shot('1440-experiment-compare')
  // W96 clip: at the smallest window the replay was squeezed to no height and its picture covered 재생; check it paused,
  // playing and at its end.
  await resize(1100, 720)
  await replayStacked(resultView, '멈춤')
  const play = resultView.getByRole('button', { name: '재생', exact: true })
  await play.click()
  await replayStacked(resultView, '재생 중')
  await resultView.getByRole('button', { name: '일시정지', exact: true }).click()
  await review.getByRole('slider', { name: '스킬 시점' }).evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, el.max)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await replayStacked(resultView, '끝')
  await resize(1440, 960)
  expect(readFileSync(join(game, 'assets/skills/skill-1/skill.json'), 'utf8')).toBe(original)
  // After a restart the proposal is decided from 할 일, on the same sheet.
  await app.close(); await launch()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /기사 돌진 · 피격/ }).click()
  // 2차 V3 (Todo-Experiment.dc.html): 바뀐 곳 is in the experiment screen's side panel.
  const decision = page.getByRole('region', { name: '스킬 화면' })
  await expect(decision.getByRole('complementary', { name: '옆 패널' }).getByRole('region', { name: '바뀐 곳' })).toContainText('320→500')
  await openReplay(id)
  const reopened = page.getByRole('region', { name: '결과 재생' }).getByRole('region', { name: '스킬 판정 재생' })
  await seek(reopened, 650)
  await expect(reopened.locator('.combat-readout')).toContainText('경직 · 행동 불가')
  await noOverflow()
})

test('registered weapon damage, mirrored grip and saved free-lab equipment', async () => {
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:pick"]').click()
  const card = page.getByRole('region', { name: '전투', exact: true })
  const add = card.getByRole('spinbutton', { name: '피해 더하기' })
  const multiply = card.getByRole('spinbutton', { name: '피해 곱하기' })
  const save = card.getByRole('button', { name: '전투 값 저장' })
  await expect(card.getByRole('checkbox')).toHaveCount(1)
  const savePosition = () => save.evaluate((button) => button.getBoundingClientRect().top - button.closest('section')!.getBoundingClientRect().top)
  const initialPosition = await savePosition()
  await add.fill('')
  await expect(add).toHaveAttribute('aria-invalid', 'true')
  await expect(save).toBeDisabled()
  expect(await savePosition()).toBe(initialPosition)
  await add.fill('2')
  for (const value of ['-1', '1e400']) {
    await multiply.fill(value)
    await expect(multiply).toHaveAttribute('aria-invalid', 'true')
    await expect(save).toBeDisabled()
    expect(await savePosition()).toBe(initialPosition)
  }
  await multiply.fill('1.5')
  await expect(multiply).toHaveAttribute('aria-invalid', 'false')
  await expect(save).toBeEnabled()
  expect(await savePosition()).toBe(initialPosition)
  await card.getByRole('checkbox', { name: 'mine' }).check()
  await save.click()
  await expect(card.getByRole('status')).toBeVisible()
  await expect(save).toBeDisabled()
  const item = JSON.parse(readFileSync(join(game, 'assets/characters/pick/item.json'), 'utf8'))
  expect(item.combat).toEqual({ damage: { add: 2, multiply: 1.5 }, skills: ['mine'] })
  expect(await page.evaluate(() => window.wb.saveEquipment('sprite-lab', 'knight', 'pick'))).toEqual({ ok: true })

  const skills = () => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await skills()
  await page.getByRole('button', { name: /기사 돌진/ }).first().click()
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await expect(sheet.getByText('이 무기의 스킬 목록에 없음')).toBeVisible()
  // The number on the stage is the skill's own; what the held weapon makes of it stands beside it.
  await expect(sheet.getByRole('button', { name: /^피해 피해 10,/ })).toBeVisible()
  await expect(sheet.getByText('광부 곡괭이로 17', { exact: true })).toHaveAttribute('title', '10 × 1.5 + 2')
  const range = sheet.getByRole('img', { name: '기사 돌진 미리 보기' })
  await expect.poll(() => range.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 0 && pixels[i + 1] === 252 && pixels[i + 2] === 213 && pixels[i + 3] === 255) return true
    }
    return false
  })).toBe(true)
  await sheet.getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await expect(sheet.getByText('무기 피해 보정 없이 검사')).toBeVisible()
  await sheet.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const combat = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await expect(combat.getByText(/들고 있는 무기: 광부 곡괭이/)).toBeVisible()
  await seek(combat, 1200)
  await expect(combat.locator('.combat-readout')).toContainText('HP 13/30')

  const free = async () => {
    await skills()
    const button = page.getByRole('button', { name: '자유 실험', exact: true })
    const back = page.getByRole('main').getByRole('button', { name: '스킬·이펙트', exact: true })
    const lab = page.getByRole('region', { name: '연출 실험', exact: true })
    await expect(button.or(back).or(lab).first()).toBeVisible()
    if (await back.isVisible()) await back.click()
    if (!(await lab.isVisible())) await button.click()
    return page.getByRole('region', { name: '연출 실험', exact: true })
  }
  let lab = await free()
  const tab = (name: string) => lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  await tab('장면')
  await lab.getByLabel('공격자 에셋', { exact: true }).selectOption('knight')
  await lab.getByLabel('공격자 동작', { exact: true }).selectOption('attack')
  const weaponPixels = () => lab.getByRole('img', { name: /연출 미리보기/ }).evaluate((el: HTMLCanvasElement) => {
    if (!el.width || !el.height) return 0
    const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data
    let grip = -1, tip = -1
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] !== 213 || data[i + 3] !== 255) continue
      if (data[i] === 252 && data[i + 1] === 0) grip = (i / 4) % el.width
      if (data[i] === 0 && data[i + 1] === 252) tip = (i / 4) % el.width
    }
    return grip < 0 || tip < 0 ? 0 : tip - grip
  })
  await expect.poll(weaponPixels).toBeGreaterThan(0)
  await lab.getByRole('checkbox', { name: '원본 그림이 왼쪽을 봄' }).first().check()
  await expect.poll(weaponPixels).toBeLessThan(0)
  await tab('저장')
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('무기 든 공격')
  await lab.getByRole('button', { name: '값 저장', exact: true }).click()
  await expect(lab.getByRole('button', { name: '무기 든 공격 불러오기' })).toBeVisible()
  const dir = join(game, 'gym/lab')
  const saved = JSON.parse(readFileSync(join(dir, readdirSync(dir).find((file) => file.endsWith('.json'))!), 'utf8'))
  expect(saved.equip).toEqual({ attacker: 'pick' })
  expect(await page.evaluate(() => window.wb.saveEquipment('sprite-lab', 'knight', null))).toEqual({ ok: true })
  await app.close()
  await launch()
  lab = await free()
  await tab('저장')
  await lab.getByRole('button', { name: '무기 든 공격 불러오기' }).click()
  await expect(lab.getByText('들고 있는 무기: 광부 곡괭이')).toBeVisible()
  await expect.poll(weaponPixels).toBeLessThan(0)
})

test('an imported layered effect finishes its last cycle after the cast in the combat preview', async () => {
  const assetId = '08a9595a-82d5-43ed-82bd-58b22429a443'
  const libraryId = 'e7d65456-669b-40a2-82ea-fee7852eae21'
  const library = join(root, 'library')
  publishLayeredEffect(library, libraryId, assetId)
  mkdirSync(join(library, 'profiles'))
  writeFileSync(join(library, 'library.json'), JSON.stringify({
    schemaVersion: 1, libraryId, name: '이펙트 작업실', createdAt: new Date().toISOString()
  }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="sprite-lab"\n')
  const id = aixelEffectName(assetId)
  const skillPath = join(game, 'assets/skills/skill-1/skill.json')
  const skill = JSON.parse(readFileSync(skillPath, 'utf8')) as PlayBundle['skill']
  writeFileSync(skillPath, JSON.stringify({ ...skill, effects: [
    { effect: id, at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: -28, scale: 1, flip: false }
  ] }))
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, library)
  await page.getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await page.getByRole('button', { name: '라이브러리 고르기' }).click()
  await expect(page.getByRole('heading', { name: '불기둥' })).toBeVisible()
  await expect(page.getByText('레이어 이펙트 · 2층', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByRole('button', { name: '스킬에 붙이기' })).toBeEnabled()
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /^불기둥/ }).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByText(/캐릭터 뒤 · 3초 · 더하기/)).toBeVisible()
  await expect(effect.getByText('시트 없음')).toHaveCount(0)
  // M38 E6: a layer effect asks for the add-on that plays add blending and timed loops (this game has none yet).
  await expect(effect.getByText('레이어 이펙트를 게임에서 쓰려면 실행 애드온 필요')).toBeVisible()
  await expect(effect.getByText(/^수명 3360ms/)).toBeVisible()
  await effect.getByRole('button', { name: '굽기', exact: true }).click()
  const bake = effect.getByRole('region', { name: '굽기' })
  await expect(bake.getByRole('status')).toHaveText('현재 값과 같음')
  await expect(bake.getByRole('listitem')).toHaveCount(2)
  await menu.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /기사 돌진/ }).first().click()
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await sheet.getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await sheet.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  const clock = lab.getByRole('slider', { name: '스킬 시점' })
  await expect(clock).toHaveAttribute('max', '3360')
  const litPixels = () => lab.getByRole('img', { name: '스킬 판정 장면' }).evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] >= 240 && pixels[i + 1] < 180 && pixels[i + 2] >= 242) count++
    }
    return count
  })
  await seek(lab, 3359)
  await expect.poll(litPixels).toBeGreaterThan(0)
  await seek(lab, 3360)
  await expect.poll(litPixels).toBe(0)
})
