import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import type { PlayBundle } from '../../src/shared/playAssets'
import type { CombatScene } from '../../src/shared/combat'
import { IPC } from '../../src/shared/ipc'
import { PREREQS } from '../fixtures/test-prereqs'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { captureDir } from '../fixtures/test-run'

requirePrereqs('python')

const APP = join(__dirname, '../..'), REPO = join(APP, '..'), SHOTS = join(captureDir('WB_SHOTS', 'captures', join(__dirname, '../..')), 'arena')
let root = '', game = '', app: ElectronApplication, page: Page
async function seek(scope: Locator, time: number): Promise<void> {
  await scope.getByRole('slider', { name: '맵 전투 시점' }).evaluate((el: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, time)
}
async function number(scope: Locator, name: string, value: number): Promise<void> {
  const input = scope.getByRole('spinbutton', { name, exact: true }); await input.fill(String(value)); await input.press('Enter')
}
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(SHOTS, `${name}.png`), scale: 'css' })

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-arena-')); game = join(root, 'game')
  const source = join(REPO, 'examples/sprite-lab/assets'), userData = join(root, 'userData')
  for (const name of ['knight', 'slime_lava', 'lava_shaman', 'draft_cave_arena', 'draft_cave_rock']) cpSync(join(source, 'characters', name), join(game, 'assets/characters', name), { recursive: true })
  for (const kind of ['effects', 'skills']) cpSync(join(source, kind), join(game, 'assets', kind), { recursive: true })
  mkdirSync(join(game, '.workbench')); writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view: 'top', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Arena test"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  mkdirSync(userData); mkdirSync(SHOTS, { recursive: true })
  const godotPath = PREREQS.godot.value(process.env)
  const config: AppConfig = { games: [{ id: 'sprite-lab', name: 'Sprite Lab', path: game, godotPath }], godotPath, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && e[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ cwd: APP, args: ['.'], env: { ...env, WB_USER_DATA: userData } }); page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})
test.afterEach(async () => { await app?.close(); if (root) rmSync(root, { recursive: true, force: true }) })

test('ranged contact, terrain, defenses and recorded input survive the experiment workflow', async () => {
  const original = readFileSync(join(game, 'assets/skills/lava-bolt/skill.json'), 'utf8')
  // 2026-11-15: 스킬·피격 실험 opens from a skill's sheet (맵에서 싸워 보기 → 맵 장면 자세히 고치기).
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암탄/ }).first().click()
  // 2026-11-25 (ux-redesign U3): 스킬 한 장 is a review screen (region 스킬 화면); 에이전트와 다듬기 is in the side panel's 에이전트 tab.
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await sheet.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await sheet.getByRole('button', { name: /맵 장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await lab.getByRole('button', { name: '맵 전투', exact: true }).click()
  // 2차 V4 (FX-Lab's frame): the replay is the stage, its play line the 읽는 줄, the HP and contacts the 무대 아래 칸;
  // the settings are the side panel's tabs 장면 · 맵과 장애물 · 대상 · 시작과 재생.
  const tab = (name: string): Promise<void> => lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  await expect(lab.getByLabel('맵 전투 스킬')).toHaveValue('lava-bolt')
  const replay = lab.locator('.arena-replay'), readout = lab.locator('.combat-readout'), read = lab.locator('.read-bar')
  await tab('맵과 장애물')
  const map = lab.getByLabel('평면 전투 맵')
  const oldMap = await map.inputValue()
  await map.selectOption('draft_cave_arena')
  await tab('대상')
  const coordinate = async (name: string) => Number(await lab.getByRole('spinbutton', { name, exact: true }).inputValue())
  const [ax, ay, bx, by, cx, cy] = await Promise.all(['A X', 'A Y', 'B X', 'B Y', 'C X', 'C Y'].map(coordinate))
  await number(lab, 'B X', ax + 4)
  const labels = await page.evaluateHandle(() => {
    const original = CanvasRenderingContext2D.prototype.fillText
    const positions: Record<string, { x: number; y: number; right: number }> = {}
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      if (this.canvas.classList.contains('arena-stage-overlay') && /^[AB] · HP /.test(text)) {
        positions[text[0]] = { x, y, right: x + this.measureText(text).width }
      }
      if (maxWidth === undefined) original.call(this, text, x, y)
      else original.call(this, text, x, y, maxWidth)
    }
    return { positions, restore: () => { CanvasRenderingContext2D.prototype.fillText = original } }
  })
  await number(lab, 'B Y', ay)
  await expect.poll(() => labels.evaluate(({ positions }) => Math.abs(positions.A.y - positions.B.y))).toBeGreaterThanOrEqual(14)
  const cX = ax + 10, cY = ay + 26
  await number(lab, 'C X', cX)
  await number(lab, 'C Y', cY)
  const overlay = replay.locator('.arena-stage-overlay')
  const [sx, sy] = await overlay.evaluate(canvas => [canvas.clientWidth / 320, canvas.clientHeight / 208])
  // Slime Lava frames are 72 × 64, drawn at half size with their feet on the target point.
  await expect.poll(() => labels.evaluate(({ positions }, { cX, cY, sx, sy }) => {
    const a = positions.A
    return a.right <= (cX - 18) * sx || a.x >= (cX + 18) * sx ||
      a.y + 3 <= (cY - 32) * sy || a.y - 11 >= cY * sy
  }, { cX, cY, sx, sy })).toBe(true)
  await labels.evaluate(({ restore }) => restore())
  await labels.dispose()
  await number(lab, 'B X', bx)
  await number(lab, 'B Y', by)
  await number(lab, 'C X', cx)
  await number(lab, 'C Y', cy)
  await tab('맵과 장애물')
  await map.selectOption(oldMap)
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 48 · 1회 접촉')
  await expect(readout).toContainText('B · HP 60 · 0회 접촉')
  await shot('01-projectile-contact')
  // A placement problem keeps the frame (V4a review P2): the head, the side panel's inputs and the problem at its top;
  // fixing the place brings the stage back.
  await tab('맵과 장애물')
  await lab.getByLabel('맵 전투 소품').selectOption('draft_cave_rock')
  await tab('시작과 재생')
  const attackerX = await lab.getByRole('spinbutton', { name: '공격자 X', exact: true }).inputValue()
  const attackerY = await lab.getByRole('spinbutton', { name: '공격자 Y', exact: true }).inputValue()
  await number(lab, '공격자 X', 150)
  await number(lab, '공격자 Y', 150)
  await expect(lab.locator('.screen-head h1')).toHaveText('스킬·피격 실험')
  await expect(lab.locator('.side-panel-notice')).toContainText('배치 문제')
  await expect(lab.getByRole('button', { name: '배치 초기화 · 조작 기록도 지움' })).toBeVisible()
  await expect(replay).toHaveCount(0)
  await number(lab, '공격자 X', Number(attackerX))
  await number(lab, '공격자 Y', Number(attackerY))
  await expect(replay.getByLabel('맵 전투 화면')).toBeVisible()
  await expect(lab.locator('.side-panel-notice')).toHaveCount(0)
  await tab('맵과 장애물')
  await lab.getByLabel('맵 전투 소품').selectOption('')
  await tab('장면')
  // A real blocked cell stops the projectile before it reaches the targets.
  await tab('맵과 장애물')
  await lab.getByRole('checkbox', { name: '지형 칸 편집' }).check()
  const canvas = replay.getByLabel('맵 전투 화면'), box = await canvas.boundingBox()
  if (!box) throw new Error('arena canvas missing')
  await canvas.click({ position: { x: box.width * 125 / 320, y: box.height * 112 / 208 } })
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 60 · 0회 접촉')
  await expect(lab.locator('.arena-log')).toContainText('지형')
  await shot('02-terrain-stops-projectile')
  await lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }).click()
  await tab('대상')
  await number(lab, 'C 무적 시간 (ms)', 600)
  await seek(lab, 1100)
  await expect(readout).toContainText('A · HP 36 · 3회 접촉')
  await expect(readout).toContainText('B · HP 54 · 3회 접촉')
  await expect(readout).toContainText('C · HP 52 · 3회 접촉')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 1100))
  await shot('03-area-block-invulnerability')
  const points = []
  for (const [locator, label] of [
    [lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }), '범위 공격과 방어 조건 함께 시험'],
    [lab.getByLabel('B 방어 상태'), '대상마다 방어·무적 조정'],
    [read.getByRole('button', { name: '직접 조작해 기록하기' }), '직접 이동·발사하고 기록']
  ] as const) {
    const rect = await locator.boundingBox(); if (!rect) throw new Error(`missing ${label}`)
    points.push({ ...rect, label })
  }
  await tab('장면')
  const way = await lab.getByLabel('공격 전달 방식').boundingBox(); if (!way) throw new Error('missing 공격 방식 선택')
  points.push({ ...way, label: '공격 방식 선택' })
  writeFileSync(join(SHOTS, 'arena-screen.json'), JSON.stringify({ width: 1440, height: 1100, points }, null, 2))
  // The Godot check is the 화면 머리's; its result is the 상태 줄's and the 무대 아래 칸's Godot 검사 tab.
  await lab.locator('.screen-head').getByRole('button', { name: 'Godot에서 기록 검사', exact: true }).click()
  await expect(lab.locator('.screen-head-status')).toContainText('앱 ↔ Godot 재생 일치')
  // The result is the 무대 아래 칸's Godot 검사 tab, the 상태 tab hidden (V4a review P2).
  const under = lab.getByRole('region', { name: '무대 아래' })
  await expect(under.locator('.combat-run')).toContainText('앱 ↔ Godot 재생 일치')
  await expect(under.locator('.combat-under').first()).toBeHidden()
  await expect(under.getByRole('button', { name: '검사 파일 보기' })).toBeInViewport()
  await shot('04-godot-agreement')
  await under.getByRole('button', { name: '상태', exact: true }).click()
  await expect(readout).toBeVisible()
  await lab.getByRole('button', { name: '용암탄 테스트', exact: true }).click()
  await read.getByRole('button', { name: '직접 조작해 기록하기' }).click()
  await canvas.hover({ position: { x: box.width * 0.65, y: box.height * 0.55 } })
  await page.keyboard.down('s'); await page.waitForTimeout(250); await page.keyboard.up('s')
  await page.keyboard.down(' '); await page.waitForTimeout(1400); await page.keyboard.up(' ')
  await read.getByRole('button', { name: '조작 끝내기 (기록 저장)' }).click()
  await read.getByRole('button', { name: '기록 재생', exact: true }).click()
  await expect(read.getByRole('button', { name: '일시정지', exact: true })).toBeVisible()
  await read.getByRole('button', { name: '처음', exact: true }).click()
  await shot('05-recorded-input')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await shot('06-compact-layout')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  // 실험으로 남기기 makes the experiment with this scene and opens it on the skill's sheet, where the request is written.
  await lab.getByRole('button', { name: '실험으로 남기기' }).click()
  const work = page.getByRole('region', { name: '스킬 화면' })
  await expect.soft(work.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '에이전트', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 })
  await expect.soft(work.getByLabel('맵 전투 화면')).toBeVisible({ timeout: 1500 })
  await expect.soft(work.getByText('실험 저장됨', { exact: true })).toBeVisible({ timeout: 1500 })
  await page.screenshot({ path: test.info().outputPath('saved-experiment.png') })
  const refine = work.getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByLabel('에이전트에게 맡길 것').fill('같은 이동·조준 기록에서 피해 15로 비교')
  await refine.getByRole('button', { name: '요청', exact: true }).click()
  await expect(refine).toContainText('내 요청 1')
  const id = readdirSync(join(game, 'gym/experiments')).find((n) => !n.startsWith('.'))
  if (!id) throw new Error('experiment missing')
  const dir = join(game, 'gym/experiments', id, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8')) as { staging: { bundle: PlayBundle; conditions: { combat: CombatScene } } }
  expect(input.staging.conditions.combat.arena?.inputs.some((i) => i.dy === 1)).toBe(true)
  expect(input.staging.conditions.combat.arena?.inputs.some((i) => i.fire)).toBe(true)
  expect(input.staging.bundle.skill.combat?.delivery?.kind).toBe('projectile')
  input.staging.bundle.skill.damage = 15
  mkdirSync(join(dir, 'work'), { recursive: true }); writeFileSync(join(dir, 'work/bundle.json'), JSON.stringify(input.staging.bundle))
  for (const args of [['start', dir], ['result', dir, '--bundle', join(dir, 'work/bundle.json'), '--summary', '피해 15 비교', '--change', '3:피해만 변경']]) execFileSync('python3', [join(REPO, 'tools/gym/gym.py'), ...args], { timeout: 60_000, killSignal: 'SIGKILL' })
  await expect(work.getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await expect(work.getByRole('region', { name: '바뀐 곳' })).toContainText('12→15')
  await work.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  const review = work.getByRole('main', { name: '스킬 무대' })
  await expect(review.getByLabel('맵 전투 화면')).toBeVisible()
  await seek(review, 1300); await shot('07-immutable-experiment-replay')
  expect(readFileSync(join(game, 'assets/skills/lava-bolt/skill.json'), 'utf8')).toBe(original)
})

test('restores saved arena values, prop and recorded controls for replay and further editing', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암탄/ }).first().click()
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  const tab = (scope: Locator, name: string): Locator => scope.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true })
  const details = sheet.getByRole('button', { name: '맵 장면 자세히 고치기' })
  await sheet.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await details.click()
  const arenaMode = lab.getByRole('button', { name: '맵 전투', exact: true })
  await arenaMode.click()
  await lab.getByLabel('맵 전투 대상').selectOption('knight')
  await number(lab, '피해량', 27)
  await number(lab, '타격 정지 (ms)', 77)
  await number(lab, '밀림 거리 (px)', 11)
  await tab(lab, '대상').click()
  await number(lab, 'B X', 263)
  const aimX = Number(await lab.getByRole('spinbutton', { name: 'A X', exact: true }).inputValue())
  const aimY = Number(await lab.getByRole('spinbutton', { name: 'A Y', exact: true }).inputValue())
  await tab(lab, '맵과 장애물').click()
  await lab.getByLabel('맵 전투 소품').selectOption('draft_cave_rock')
  const canvas = lab.getByLabel('맵 전투 화면'), bounds = await canvas.boundingBox()
  if (!bounds) throw new Error('arena canvas missing')
  await lab.getByRole('button', { name: '직접 조작해 기록하기' }).click()
  await canvas.hover({ position: { x: bounds.width * aimX / 320, y: bounds.height * aimY / 208 } })
  await page.keyboard.down(' ')
  await page.waitForTimeout(400)
  await page.keyboard.up(' ')
  await page.waitForTimeout(1000)
  await lab.getByRole('button', { name: '조작 끝내기 (기록 저장)' }).click()
  await seek(lab, 1300)
  await expect(lab.locator('.combat-readout')).toContainText('A · HP 33 · 1회 접촉')

  const propDraw = await page.evaluateHandle(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    const state = { painted: false }
    CanvasRenderingContext2D.prototype.drawImage = function (image: CanvasImageSource, ...args: number[]) {
      if (this.canvas.closest('.sk-map-view') && image instanceof ImageBitmap && args.slice(4).join(',') === '134,129,36,33') state.painted = true
      Reflect.apply(draw, this, [image, ...args])
    }
    return { state, restore: () => { CanvasRenderingContext2D.prototype.drawImage = draw } }
  })
  const save = () => lab.getByRole('button', { name: '실험으로 남기기' }).click()
  await save()
  await expect(sheet.getByLabel('맵 전투 화면')).toBeVisible()
  const experiments = join(game, 'gym/experiments')
  const ids = () => readdirSync(experiments).filter((id) => !id.startsWith('.'))
  const staged = (id: string) => (JSON.parse(readFileSync(join(experiments, id, 'experiment.json'), 'utf8')) as {
    start: { staging: { bundle: PlayBundle; conditions: { combat: CombatScene; target: { name: string } } } }
  }).start.staging
  const first = ids()[0]
  const snapshot = staged(first)
  expect(snapshot.conditions.combat.arena?.inputs.some((input) => input.fire)).toBe(true)
  await seek(sheet, 1300)
  await expect.soft(sheet.locator('.combat-readout')).toContainText('A · HP 33 · 1회 접촉', { timeout: 1500 })
  await expect.soft(sheet.locator('.screen-head-status')).toContainText('피해 27', { timeout: 1500 })
  await expect.soft.poll(() => propDraw.evaluate(({ state }) => state.painted), { timeout: 1500 }).toBe(true)
  await propDraw.evaluate(({ restore }) => restore())
  await propDraw.dispose()
  await page.screenshot({ path: test.info().outputPath('restored-map-1440.png') })

  await app.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_, _gameId, input: unknown) => {
      Object.assign(ipcMain, { arenaPlayInput: input })
      return { ok: true }
    })
  }, IPC.gymArenaPlay)
  await sheet.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(() => sheet.getByText(/Godot에서 열림/).count()).toBe(1)
  expect.soft(await app.evaluate(({ ipcMain }) => Reflect.get(ipcMain, 'arenaPlayInput'))).toMatchObject({
    bundle: { skill: { damage: 27, staging: { hitstop: 77, knockback: 11 } } },
    scene: snapshot.conditions.combat, target: 'knight'
  })

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 760))
  await tab(sheet, '값').click()
  await sheet.getByRole('button', { name: /^기본 ·|^기본 / }).click()
  const name = sheet.getByRole('textbox', { name: '스킬 이름' })
  const savedName = await name.inputValue()
  await name.fill('')
  await tab(sheet, '에이전트').click()
  await expect.soft(sheet.locator('.screen-head-status')).toContainText('스킬 변경 저장 안 됨', { timeout: 1500 })
  await expect.soft(sheet.locator('.side-panel-notice')).toContainText('name', { timeout: 1500 })
  await page.screenshot({ path: test.info().outputPath('unsaved-skill-1280.png') })
  await tab(sheet, '값').click()
  await name.fill(savedName)
  await details.click()
  await expect.soft(arenaMode).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 })
  if (await arenaMode.getAttribute('aria-pressed') !== 'true') return
  await arenaMode.click()
  await expect(lab.getByLabel('맵 전투 대상')).toHaveValue('knight')
  for (const [label, value] of [['피해량', '27'], ['타격 정지 (ms)', '77'], ['밀림 거리 (px)', '11']]) {
    await expect(lab.getByRole('spinbutton', { name: label, exact: true })).toHaveValue(value)
  }
  await tab(lab, '대상').click()
  await expect(lab.getByRole('spinbutton', { name: 'B X', exact: true })).toHaveValue('263')
  await tab(lab, '맵과 장애물').click()
  await expect(lab.getByLabel('맵 전투 소품')).toHaveValue('draft_cave_rock')
  await page.screenshot({ path: test.info().outputPath('saved-scene-editor-1280.png') })
  await save()
  await expect(sheet.getByText('실험 저장됨', { exact: true })).toBeVisible()
  const second = ids().find((id) => id !== first)
  if (!second) throw new Error('edited arena experiment missing')
  expect(staged(second)).toEqual(snapshot)
})
