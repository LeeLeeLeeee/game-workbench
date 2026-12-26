import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import type { PlayBundle } from '../../src/shared/playAssets'
import type { CombatScene } from '../../src/shared/combat'
import { IPC } from '../../src/shared/ipc'
import { launchApp } from '../fixtures/launch'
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
/** 맵 전투 as a person uses it: what stands on the map is pressed, and a number typed where it is said. */
function onMap(lab: Locator) {
  const pop = lab.locator('.cs-pop'), thing = (key: string): Locator => lab.locator(`[data-arena="${key}"]`)
  const type = async (scope: Locator, label: string, value: number): Promise<void> => {
    await scope.getByRole('button', { name: new RegExp(`^${label.replace('%', '%')} .*눌러서 숫자 치기$`) }).click()
    const field = scope.getByRole('textbox', { name: label, exact: true })
    await field.fill(String(value)); await field.press('Enter')
  }
  const close = async (): Promise<void> => { await page.keyboard.press('Escape'); await expect(pop).toHaveCount(0) }
  const open = async (key: string): Promise<void> => { await thing(key).press('Enter'); await expect(pop).toBeVisible() }
  return {
    pop, thing, type, close, open,
    at: async (key: string): Promise<[number, number]> => { const said = /(-?\d+), (-?\d+)$/.exec(await thing(key).getAttribute('aria-label') ?? ''); return [Number(said?.[1]), Number(said?.[2])] },
    put: async (key: string, x: number, y: number): Promise<void> => { await open(key); await type(pop, '가로 자리', x); await type(pop, '세로 자리', y); await close() },
    set: async (key: string, label: string, value: number): Promise<void> => { await open(key); await type(pop, label, value); await close() },
    pick: async (what: '맵' | '소품', name: string): Promise<void> => { await lab.getByRole('button', { name: `${what} 고르기`, exact: true }).click(); await pop.getByRole('button', { name, exact: true }).click(); await expect(pop).toHaveCount(0) }
  }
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
  app = await launchApp(userData); page = await app.firstWindow()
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
  // W232: everything is changed on the map and the timeline under it.
  const map = onMap(lab), replay = lab.locator('.arena-replay'), readout = lab.locator('.combat-readout'), read = lab.locator('.read-bar')
  await expect(lab.getByRole('button', { name: '스킬 용암탄', exact: true })).toBeVisible()
  await map.pick('맵', 'draft_cave_arena')
  const [[ax, ay], [bx, by], [cx, cy]] = [await map.at('A'), await map.at('B'), await map.at('C')]
  await map.put('B', ax + 4, by)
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
  await map.put('B', ax + 4, ay)
  await expect.poll(() => labels.evaluate(({ positions }) => Math.abs(positions.A.y - positions.B.y))).toBeGreaterThanOrEqual(14)
  const cX = ax + 10, cY = ay + 26
  await map.put('C', cX, cY)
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
  await map.put('B', bx, by)
  await map.put('C', cx, cy)
  await map.pick('맵', '기본 격자')
  // Pulled there and back by one 되돌리기.
  const a = await map.thing('A').boundingBox(); if (!a) throw new Error('no target A')
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 6); await page.mouse.down(); await page.mouse.move(a.x - 60, a.y + 90, { steps: 6 }); await page.mouse.up()
  await expect.poll(async () => (await map.at('A'))[0]).toBeLessThan(ax - 10)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => map.at('A')).toEqual([ax, ay])
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 48 · 1회 접촉')
  await expect(readout).toContainText('B · HP 60 · 0회 접촉')
  await shot('01-projectile-contact')
  // A placement problem is said over the stage, and is put right on the same map.
  const [attackerX, attackerY] = await map.at('attacker')
  await map.pick('소품', 'draft_cave_rock')
  await map.put('attacker', 150, 150)
  await expect(lab.locator('.screen-head h1')).toHaveText('스킬·피격 실험')
  await expect(lab.getByRole('alert')).toContainText('배치 문제')
  await expect(lab.getByRole('button', { name: '배치 초기화 · 조작 기록도 지움' })).toBeVisible()
  await map.put('attacker', attackerX, attackerY)
  await expect(replay.getByLabel('맵 전투 화면')).toBeVisible()
  await expect(lab.getByRole('alert')).toHaveCount(0)
  await map.pick('소품', '없음')
  // A real blocked cell stops the projectile before it reaches the targets.
  const walls = lab.getByRole('button', { name: '벽 칠하기', exact: true })
  await walls.click()
  const canvas = replay.getByLabel('맵 전투 화면'), box = await canvas.boundingBox()
  if (!box) throw new Error('arena canvas missing')
  await page.mouse.click(box.x + box.width * 125 / 320, box.y + box.height * 118 / 208)
  await expect(lab.getByRole('button', { name: '8열 8줄 벽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // By key as well, and off again.
  await lab.getByRole('button', { name: '8열 8줄 벽', exact: true }).focus()
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter')
  await expect(lab.getByRole('button', { name: '8열 7줄 벽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(lab.getByRole('button', { name: '8열 7줄 벽', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await lab.getByRole('button', { name: '다 됐어요' }).click()
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 60 · 0회 접촉')
  await expect(lab.locator('.arena-log')).toContainText('지형')
  await shot('02-terrain-stops-projectile')
  await lab.getByRole('button', { name: '폭발과 방어', exact: true }).click()
  await map.set('C', '무적 시간 ms', 600)
  await seek(lab, 1100)
  await expect(readout).toContainText('A · HP 36 · 3회 접촉')
  await expect(readout).toContainText('B · HP 54 · 3회 접촉')
  await expect(readout).toContainText('C · HP 52 · 3회 접촉')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 1100))
  await shot('03-area-block-invulnerability')
  const points = []
  for (const [locator, label] of [
    [lab.getByRole('button', { name: '폭발과 방어', exact: true }), '범위 공격과 방어 조건 함께 시험'],
    [map.thing('B'), '대상마다 방어·무적 조정'],
    [read.getByRole('button', { name: '직접 조작해 기록하기' }), '직접 이동·발사하고 기록']
  ] as const) {
    const rect = await locator.boundingBox(); if (!rect) throw new Error(`missing ${label}`)
    points.push({ ...rect, label })
  }
  const way = await map.thing('attacker').boundingBox(); if (!way) throw new Error('missing 공격 방식 선택')
  points.push({ ...way, label: '공격 방식 선택' })
  writeFileSync(join(SHOTS, 'arena-screen.json'), JSON.stringify({ width: 1440, height: 1100, points }, null, 2))
  // The Godot check is the 화면 머리's; its result is the 상태 줄's and the 무대 아래 칸's Godot 검사 tab.
  await lab.locator('.screen-head').getByRole('button', { name: 'Godot에서 기록 검사', exact: true }).click()
  await expect(lab.locator('.screen-head-status')).toContainText('앱 ↔ Godot 재생 일치')
  // The result is the 무대 아래 칸's Godot 검사 tab, the 시간줄 tab hidden (V4a review P2).
  const under = lab.getByRole('region', { name: '무대 아래' })
  await expect(under.locator('.combat-run')).toContainText('앱 ↔ Godot 재생 일치')
  await expect(under.locator('.combat-under').first()).toBeHidden()
  await expect(under.getByRole('button', { name: '검사 파일 보기' })).toBeInViewport()
  await shot('04-godot-agreement')
  await under.getByRole('button', { name: '시간줄', exact: true }).click()
  await expect(readout).toBeVisible()
  await lab.getByRole('button', { name: '용암탄', exact: true }).click()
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
  await expect.soft(work.locator('.view-bar').getByRole('button', { name: '에이전트', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 })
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
  const details = sheet.getByRole('button', { name: '맵 장면 자세히 고치기' })
  await sheet.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await details.click()
  const arenaMode = lab.getByRole('button', { name: '맵 전투', exact: true })
  await arenaMode.click()
  const map = onMap(lab)
  await map.open('A')
  await map.pop.getByRole('group', { name: '대상 그림' }).getByRole('button', { name: /knight|기사/ }).first().click()
  await map.close()
  await map.open('attacker')
  await map.type(map.pop, '피해', 27)
  await map.type(map.pop, '밀리는 거리 px', 11)
  await map.close()
  await map.type(lab, '타격 정지 초', 0.077)
  await map.put('B', 263, (await map.at('B'))[1])
  const [aimX, aimY] = await map.at('A')
  await map.pick('소품', 'draft_cave_rock')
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
  await details.click()
  await expect.soft(arenaMode).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 })
  if (await arenaMode.getAttribute('aria-pressed') !== 'true') return
  await arenaMode.click()
  await map.open('A')
  await expect(map.pop.getByRole('group', { name: '대상 그림' }).getByRole('button', { name: /knight|기사/ }).first()).toHaveAttribute('aria-pressed', 'true')
  await map.close()
  await map.open('attacker')
  await expect(map.pop).toContainText('피해 27')
  await expect(map.pop).toContainText('11px 밀림')
  await map.close()
  await expect(lab.getByRole('button', { name: '타격 정지 끝 0.077초' })).toBeVisible()
  expect((await map.at('B'))[0]).toBe(263)
  await expect(map.thing('prop')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('saved-scene-editor-1280.png') })
  await save()
  await expect(sheet.getByText('실험 저장됨', { exact: true })).toBeVisible()
  const second = ids().find((id) => id !== first)
  if (!second) throw new Error('edited arena experiment missing')
  expect(staged(second)).toEqual(snapshot)
})

test('W232: 맵에서 공격과 시간을 끌어 고치고, 대상을 놓고 빼고, 키로도 옮긴다', async () => {
  const original = readFileSync(join(game, 'assets/skills/lava-bolt/skill.json'), 'utf8')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암탄/ }).first().click()
  const sheet = page.getByRole('region', { name: '스킬 화면' }), lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true }), map = onMap(lab)
  await sheet.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await sheet.getByRole('button', { name: /맵 장면 자세히 고치기/ }).click()
  await lab.getByRole('button', { name: '맵 전투', exact: true }).click()
  const undo = lab.getByRole('button', { name: '되돌리기', exact: true }), knob = (key: string): Locator => lab.locator(`[data-knob="${key}"]`)
  const pull = async (what: Locator, dx: number, dy: number): Promise<void> => {
    const box = await what.boundingBox(); if (!box) throw new Error('nothing to pull')
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 }); await page.mouse.up()
  }
  const said = async (what: Locator): Promise<number> => Number(/([\d.]+)(?:px|초)$/.exec(await what.getAttribute('aria-label') ?? '')?.[1])
  // The attack's own handles come when who attacks is pressed.
  await expect(knob('range')).toHaveCount(0)
  await map.open('attacker'); await map.close()
  const [radius, range, speed, knock] = [await said(knob('radius')), await said(knob('range')), await said(knob('speed')), await said(knob('knock'))]
  await pull(knob('radius'), 0, -20); await expect.poll(() => said(knob('radius'))).toBeGreaterThan(radius)
  await pull(knob('range'), -200, 0); await expect.poll(() => said(knob('range'))).toBeLessThan(range)
  await pull(knob('speed'), 40, 0); await expect.poll(() => said(knob('speed'))).toBeGreaterThan(speed)
  await knob('knock').press('ArrowRight'); await expect.poll(() => said(knob('knock'))).toBe(knock + 1)
  for (let i = 0; i < 4; i++) await undo.click()
  await expect(undo).toBeDisabled()
  expect([await said(knob('radius')), await said(knob('range')), await said(knob('speed')), await said(knob('knock'))]).toEqual([radius, range, speed, knock])
  // Time: the end of a bar, and the whole record's.
  const end = (name: string): Locator => lab.getByRole('button', { name: new RegExp(`^${name} 끝`) }), [cooldown, length] = [await said(end('재사용 시간')), await said(end('재생 길이'))]
  await pull(end('재사용 시간'), 60, 0); await expect.poll(() => said(end('재사용 시간'))).toBeGreaterThan(cooldown)
  await pull(end('재생 길이'), -200, 0); await expect.poll(() => said(end('재생 길이'))).toBeLessThan(length)
  // A fourth target is dropped on the map, moved by key and taken away again.
  const place = await lab.getByLabel('맵 전투 화면').boundingBox(), tool = await lab.getByRole('button', { name: '대상 더하기' }).boundingBox()
  if (!place || !tool) throw new Error('no map')
  await page.mouse.move(tool.x + 20, tool.y + 20); await page.mouse.down(); await page.mouse.move(place.x + place.width / 2, place.y + place.height / 4, { steps: 6 }); await page.mouse.up()
  await expect.poll(() => map.at('D')).toEqual([160, 52])
  await map.thing('D').press('ArrowRight'); await map.thing('D').press('Shift+ArrowDown')
  await expect.poll(() => map.at('D')).toEqual([161, 57])
  await map.thing('D').press('Delete')
  await expect(map.thing('D')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('map.png'), scale: 'css' })
  await page.waitForTimeout(1200)
  expect(readFileSync(join(game, 'assets/skills/lava-bolt/skill.json'), 'utf8')).toBe(original)
})
