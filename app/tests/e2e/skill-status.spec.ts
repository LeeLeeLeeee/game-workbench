import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer, newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import type { SkillStatus } from '../../src/shared/status/status'
import { launchApp } from '../fixtures/launch'
import { oneHitStage } from '../fixtures/one-hit-stage'

// 맞으면 걸리는 상태(W192): put on the one who is hit, and changed on the timeline.

let root = '', game = ''
let app: ElectronApplication, page: Page
const path = (id: string): string => join(game, 'assets/skills', id, 'skill.json'), shared = (): string => join(game, 'workbench-statuses.json')
const status = (id: string): string | SkillStatus | undefined => (JSON.parse(readFileSync(path(id), 'utf8')) as SkillFile).combat?.status
const own = (id: string): SkillStatus => status(id) as SkillStatus
const stage = (): Locator => page.locator('.ss-root')
const tray = (id: string): Locator => stage().locator(`[data-status="${id}"]`)
const band = (): Locator => stage().locator('[data-band=status]')

async function pull(from: Locator, to: (at: { x: number; y: number }) => Promise<{ x: number; y: number }> | { x: number; y: number }): Promise<void> {
  const box = (await from.boundingBox())!, at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, end = await to(at)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move((at.x + end.x) / 2, (at.y + end.y) / 2)
  await page.mouse.move(end.x, end.y)
  await page.mouse.up()
}
const onTarget = async (): Promise<{ x: number; y: number }> => { const box = (await stage().locator('.ss-target').boundingBox())!; return { x: box.x + box.width * 0.7, y: box.y + box.height * 0.4 } }
async function open(name: string): Promise<void> {
  if (await stage().count()) await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  else await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: new RegExp(name) }).first().click()
  await expect(stage().locator('.ss-said')).not.toBeEmpty()
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-skill-status-'))
  game = join(root, 'game')
  for (const [name, title, role] of [['hunter', '사냥꾼', 'player'], ['spear', '창병', 'enemy']]) {
    const dir = join(game, 'assets/characters', name), png = new PNG({ width: 84 * 4, height: 84 })
    mkdirSync(dir, { recursive: true })
    for (let frame = 0; frame < 4; frame++) for (let y = 0; y < 84; y++) for (let x = 21; x < 63; x++) png.data.set([200, 90, 60, 255], (y * png.width + frame * 84 + x) * 4)
    writeFileSync(join(dir, '공격.png'), PNG.sync.write(png))
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: title, role, motions: { 공격: { frameWidth: 84, frameHeight: 84, frameCount: 4, durations: [100, 100, 100, 100], loop: false } } }))
  }
  for (const [id, name] of [['slash', '베기'], ['chop', '찍기']]) {
    mkdirSync(join(game, 'assets/skills', id), { recursive: true })
    writeFileSync(path(id), JSON.stringify(skillDefinition(newSkill(id, name, 'hunter', '공격', 4, 1, 'melee'))))
  }
  const thrown = newSkill('throw', '던지기', 'hunter', '공격', 4, 1, 'projectile')
  mkdirSync(join(game, 'assets/skills/throw'))
  writeFileSync(path('throw'), JSON.stringify(skillDefinition({ ...thrown, staging: { ...thrown.staging, shake: 2, shakeMs: 160 }, combat: { ...thrown.combat!, delivery: { ...thrown.combat!.delivery!, speed: 90, lifetimeMs: 3000 } as NonNullable<SkillFile['combat']>['delivery'] } })))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1180, 800))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('상태를 맞는 쪽에 끌어 놓고, 시간줄에서 시간과 규칙을 바꾸고, 되돌린다', async () => {
  const before = readFileSync(path('slash'), 'utf8')
  await open('베기')
  await pull(tray('ice'), ({ x, y }) => ({ x: x + 140, y }))
  await expect(band()).toHaveCount(0)
  expect(readFileSync(path('slash'), 'utf8')).toBe(before)

  await stage().getByRole('button', { name: '빗나감', exact: true }).click()
  await pull(tray('fire'), onTarget)
  await expect(band()).toBeVisible()
  await expect(stage().getByRole('button', { name: '맞음', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => status('slash')).toMatchObject({ kind: 'fire', ms: 3000, move: 'keep', damagePerSecond: 2 })

  // The end stays under the pointer past the fold.
  const grip = stage().locator('[data-grip=status-stop]'), was = (await grip.boundingBox())!
  await pull(grip, ({ x, y }) => ({ x: x + 30, y }))
  await expect.poll(() => own('slash').ms).toBeGreaterThan(3500)
  expect(Math.abs((await grip.boundingBox())!.x - was.x - 30)).toBeLessThan(3)

  const rules = stage().locator('.st-rules')
  await rules.getByRole('button', { name: '움직임 그대로' }).click()
  await rules.getByRole('button', { name: /초당 피해/ }).click()
  await page.keyboard.type('7')
  await page.keyboard.press('Enter')
  await expect.poll(() => status('slash')).toMatchObject({ move: 'stop', damagePerSecond: 7 })
  const right = (await rules.boundingBox())!
  expect(right.x + right.width).toBeLessThanOrEqual(1180)

  await tray('poison').click()
  await expect.poll(() => own('slash').kind).toBe('poison')
  for (let step = 0; step < 5; step++) await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect(band()).toHaveCount(0)
  await expect.poll(() => status('slash')).toBeUndefined()
  await stage().getByRole('button', { name: '막힘', exact: true }).click()
  await tray('shock').press('Enter')
  await stage().getByRole('button', { name: '막힘', exact: true }).click()
  await expect(band()).toHaveAttribute('data-off')
})

test('덮는 높이를 몸 옆에서 끌고, 겹을 펼쳐 끄고 세게 한다', async () => {
  await open('베기')
  await tray('ice').click()
  const cover = stage().locator('[data-knob=cover]')
  await pull(cover, ({ x, y }) => ({ x, y: y + 60 }))
  await expect.poll(() => own('slash')?.cover).toBeLessThan(90)
  const kept = own('slash').cover
  await cover.press('ArrowUp')
  await expect.poll(() => own('slash')?.cover).toBe(kept + 1)

  // Frozen, the part it covers is blue and what is over it keeps its own colour.
  await stage().getByRole('button', { name: '멈추기' }).click()
  await stage().locator('.st-cuts').click({ position: { x: 700, y: 5 } })
  const colour = (part: number): Promise<number[]> => page.evaluate((at) => {
    const body = document.querySelector('.ss-target')!.getBoundingClientRect(), canvas = document.querySelector<HTMLCanvasElement>('.cs-canvas')!, area = canvas.getBoundingClientRect(), ratio = canvas.width / area.width
    return [...canvas.getContext('2d')!.getImageData((body.left + body.width / 2 - area.left) * ratio, (body.bottom - body.height * at - area.top) * ratio, 1, 1).data]
  }, part)
  await expect.poll(async () => { const [r, , b] = await colour(0.55); return b > r }).toBe(true)
  const [r, , b] = await colour(0.95)
  expect(r).toBeGreaterThan(b)

  await stage().getByRole('button', { name: '겹 펼치기' }).click()
  const layer = (name: string): Locator => stage().locator(`[data-layer=${name}]`)
  await layer('scatter').click()
  await expect(layer('scatter')).toContainText('꺼짐')
  await pull(layer('attach'), ({ x, y }) => ({ x, y: y - 72 }))
  await expect.poll(() => own('slash').layers).toMatchObject({ scatter: { on: false, strength: 100 }, attach: { on: true, strength: 140 } })
  await page.keyboard.press('Escape')
  await expect(layer('attach')).toHaveCount(0)
  await expect(cover).toBeVisible()

  // Undone all the way while spread, the stage comes back.
  await stage().getByRole('button', { name: '겹 펼치기' }).click()
  for (let step = 0; step < 5; step++) await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect(stage().locator('.ss-target')).toBeVisible()
  await expect.poll(() => status('slash')).toBeUndefined()
})

test('늦게 닿는 탄에서도 띠와 끝 손잡이가 맞고, 글자가 화면 안에 든다', async () => {
  await open('던지기')
  await tray('shock').click()
  await expect(band()).toBeVisible()
  for (const key of ['touch', 'status', 'shake']) {
    const strip = (await stage().locator(`[data-band=${key}]`).boundingBox())!, grip = (await stage().locator(`[data-grip=${key}-stop]`).boundingBox())!
    expect(Math.abs(strip.x + strip.width - grip.x - grip.width / 2), key).toBeLessThan(2)
  }
  const rules = (await stage().locator('.st-rules').boundingBox())!
  expect(rules.x + rules.width).toBeLessThanOrEqual(1180)
})

test('이름 붙인 상태는 두 스킬이 함께 쓰고, 한 스킬만 떼어 낼 수 있다', async () => {
  await open('베기')
  await tray('fire').click()
  await band().click()
  await page.getByRole('button', { name: '이름 붙여 다른 스킬에도 쓰기' }).click()
  await page.keyboard.type('센 불')
  await page.keyboard.press('Enter')
  await expect.poll(() => status('slash')).toBe('status-1')

  await open('찍기')
  await tray('status-1').click()
  await expect.poll(() => status('chop')).toBe('status-1')
  await stage().locator('.st-rules').getByRole('button', { name: '움직임 그대로' }).click()
  const move = (): string => (JSON.parse(readFileSync(shared(), 'utf8')) as { statuses: Record<string, SkillStatus> }).statuses['status-1'].move
  await expect.poll(move).toBe('stop')
  await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(move).toBe('keep')

  await band().click()
  await expect(page.locator('.cs-pop')).toContainText('스킬 2개가 함께 씀')
  await page.getByRole('button', { name: '이 스킬만 따로' }).click()
  await expect.poll(() => own('chop').kind).toBe('fire')
  expect(status('slash')).toBe('status-1')

  // A file that cannot be read is said so, and stays as it is.
  writeFileSync(shared(), '{ broken')
  await open('베기')
  await expect(stage().locator('.ss-pill')).toBeVisible()
  await expect(band()).toHaveCount(0)
  expect(readFileSync(shared(), 'utf8')).toBe('{ broken')
})

const icy = (canvas: Locator): Promise<number> => canvas.evaluate((node: HTMLCanvasElement) => {
  // The body is painted (200, 90, 60); ice makes it blue.
  const { data } = node.getContext('2d')!.getImageData(0, 0, node.width, node.height)
  let blue = 0
  for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 150 && data[i + 2] > data[i] + 40) blue++
  return blue
})

test('맵에서 싸워 보기는 이름 붙인 상태를 고친 대로 바로 재생하고, 파일이 바뀌어도 따라간다', async () => {
  await open('베기')
  await tray('fire').click()
  await band().click()
  await page.getByRole('button', { name: '이름 붙여 다른 스킬에도 쓰기' }).click()
  await page.keyboard.type('센 불')
  await page.keyboard.press('Enter')
  await expect.poll(() => status('slash')).toBe('status-1')
  await stage().locator('.st-rules').getByRole('button', { name: /피해/ }).click()
  await page.keyboard.type('7')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  const map = page.locator('.sk-map-view')
  const hurts = (damage: number): Promise<void> => expect(async () => {
    await map.getByRole('button', { name: /상태 피해/ }).first().click()
    await expect(map.getByLabel('고른 사건')).toContainText(`(피해 ${damage})`, { timeout: 500 })
  }).toPass({ timeout: 8000 })
  await hurts(7)

  const file = JSON.parse(readFileSync(shared(), 'utf8')) as { statuses: Record<string, SkillStatus> }
  await expect.poll(() => (JSON.parse(readFileSync(shared(), 'utf8')) as typeof file).statuses['status-1'].damagePerSecond).toBe(7)
  const now = JSON.parse(readFileSync(shared(), 'utf8')) as typeof file
  now.statuses['status-1'].damagePerSecond = 4
  writeFileSync(shared(), JSON.stringify(now))
  await hurts(4)
})

test('스킬·피격 실험의 한 줄 장면에도 상태의 색이 보인다', async () => {
  await open('베기')
  await tray('ice').press('Enter')
  await expect.poll(() => own('slash')?.kind).toBe('ice')
  await page.getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await page.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true }), canvas = lab.getByRole('img', { name: /미리 보기$/ }), stage = oneHitStage(lab)
  const attacker = Number(/(\d+)px/.exec(await stage.thing('attackerX').getAttribute('aria-label') ?? '')?.[1])
  await stage.placeTarget(attacker + 20)
  // Two cuts after it takes hold, as the ice takes a moment to grow.
  await stage.events()
  await lab.locator('.combat-events').getByRole('button', { name: /상태 걸림/ }).first().click()
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight')
  await expect.poll(() => icy(canvas), { timeout: 8000 }).toBeGreaterThan(200)
  await lab.getByRole('checkbox', { name: '효과' }).uncheck()
  await expect.poll(() => icy(canvas)).toBeLessThan(50)
})

test('맵에서 싸워 보기와 조건 바꿔 돌리기에도 상태가 걸리고, 옛 애드온은 상태를 얹은 스킬에서만 알린다', async () => {
  const addon = join(game, 'addons/workbench_play'), main = join(addon, 'workbench_play.gd'), notice = page.locator('.sk-head-addon').getByTitle(/맞으면 걸리는 상태를 게임에서 쓰려면/)
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), addon, { recursive: true })
  await open('베기')
  await tray('ice').press('Enter')
  await expect.poll(() => own('slash')?.kind).toBe('ice')
  await expect(page.locator('.sk-head-addon')).toBeEmpty()
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const STATUS_API := .*\n/m, ''))
  await open('찍기')
  await expect(notice).toHaveCount(0)
  await open('베기')
  await expect(notice).toBeVisible()

  await stage().getByRole('button', { name: '조건 바꿔 돌리기' }).click()
  const sweep = page.getByRole('region', { name: '조건 바꿔 돌리기' }), cell = sweep.getByRole('button', { name: /^거리 16px · HP 30 · / })
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await expect(cell).toHaveAccessibleName(/맞음/)
  await stage().getByRole('button', { name: '시간줄' }).click()
  const rules = stage().locator('.st-rules')
  await rules.getByRole('button', { name: /피해/ }).click()
  await page.keyboard.type('30')
  await page.keyboard.press('Enter')
  await expect.poll(() => own('slash').damagePerSecond).toBe(30)
  await stage().getByRole('button', { name: '조건 바꿔 돌리기' }).click()
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await expect(cell).toHaveAccessibleName(/죽음/)

  await page.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  const map = page.locator('.sk-map-view')
  await expect(map).toContainText('상태 걸림')
  // A second later, as the ice takes a moment to grow.
  await map.getByRole('button', { name: /상태 피해/ }).first().click()
  await expect.poll(() => icy(map.locator('canvas').first())).toBeGreaterThan(200)
  if (process.env.W192_SHOT) await page.screenshot({ path: process.env.W192_SHOT })
})

test('잇달아 때리는 스킬은 건너뛴 번쩍임을 시간줄에 적고, 옛 애드온이면 흔들림을 알린다', async () => {
  const slash = JSON.parse(readFileSync(path('slash'), 'utf8')) as SkillFile, box = { x: 0, y: -60, width: 200, height: 60 }
  writeFileSync(path('slash'), JSON.stringify({ ...slash, staging: { ...slash.staging, knockback: 0 }, activeStart: 1, activeEnd: 3, hitboxes: [1, 2, 3].map((cut) => ({ id: `box${cut}`, from: cut, to: cut, group: cut, box })) }))
  const addon = join(game, 'addons/workbench_play'), main = join(addon, 'workbench_play.gd')
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), addon, { recursive: true })
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const SCREEN_FEEL_API := .*\n/m, ''))
  await open('베기')
  await expect(stage().locator('.st-row', { has: page.locator('.st-skip') })).toContainText('번쩍임1번 건너뜀 · 1초에 세 번까지')
  await expect(page.locator('.sk-head-addon').getByTitle(/흔들림과 번쩍임을 게임에서 쓰려면/)).toBeVisible()
  await open('찍기')
  await expect(stage().locator('.st-skip')).toHaveCount(0)
})

test('이펙트로 새 상태를 만들어 뒤 층은 몸 뒤, 앞 층은 몸 앞에 돌고, 몸 색과 자리를 바꾼다', async () => {
  // Two squares: a blue one behind the body and a small green one before it.
  const dir = join(game, 'assets/effects/aura')
  mkdirSync(join(dir, 'layers'), { recursive: true })
  const layers = ([['front', 12, 1, [0, 255, 0]], ['back', 110, -1, [0, 0, 255]]] as const).map(([id, size, order, colour]) => {
    const png = new PNG({ width: size, height: size })
    for (let i = 0; i < size * size; i++) png.data.set([...colour, 255], i * 4)
    writeFileSync(join(dir, `layers/${id}.png`), PNG.sync.write(png))
    return { ...newEffectLayer(id, { style: 'sheet', sheet: { file: `layers/${id}.png`, frameWidth: size, frameHeight: size, frameCount: 1, durations: [100], loop: false, anchor: { x: size / 2, y: size / 2 } } }), order }
  })
  writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'aura', name: '푸른 기운', layers }))
  expect(bakeEffect(game, { effectId: 'aura', seed: 1, sampleMs: 20 })).toMatchObject({ ok: true })
  const addon = join(game, 'addons/workbench_play'), main = join(addon, 'workbench_play.gd'), notice = page.locator('.sk-head-addon').getByTitle(/이펙트로 만든 상태를 게임에서 쓰려면/)
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), addon, { recursive: true })
  writeFileSync(main, readFileSync(main, 'utf8').replace(/^const STATUS_API := \d+/m, 'const STATUS_API := 1'))

  await open('베기')
  await expect(tray('effect')).toBeEnabled()
  await tray('effect').click()
  await expect.poll(() => own('slash')).toMatchObject({ kind: 'poison', effect: { id: 'aura', at: 'middle' }, layers: { body: { on: true }, attach: { on: false } } })
  await expect(notice).toBeVisible()
  await stage().getByRole('button', { name: '멈추기' }).click()
  await stage().locator('.st-cuts').click({ position: { x: 700, y: 5 } })
  const count = (canvas: Locator): Promise<{ front: number; back: number; body: number }> => canvas.evaluate((node: HTMLCanvasElement) => {
    const { data } = node.getContext('2d')!.getImageData(0, 0, node.width, node.height), found = { front: 0, back: 0, body: 0 }
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3)
      if (r === 0 && g === 255 && b === 0) found.front++
      if (r === 0 && g === 0 && b === 255) found.back++
      if (r === 255 && g === 128 && b === 0) found.body++
    }
    return found
  })
  await band().click()
  await page.getByLabel('몸 색', { exact: true }).last().fill('#ff8000')
  await expect.poll(() => own('slash').effect?.colour).toBe('#ff8000')
  const canvas = stage().locator('.cs-canvas').first()
  await expect.poll(async () => Object.values(await count(canvas)).every((cells) => cells > 100)).toBe(true)
  if (process.env.W231_SHOT) await page.screenshot({ path: process.env.W231_SHOT })
  await page.getByRole('button', { name: '발밑', exact: true }).click()
  await expect.poll(() => own('slash').effect?.at).toBe('feet')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  const map = page.locator('.sk-map-view')
  await map.getByRole('button', { name: /상태 피해/ }).first().click()
  await expect.poll(async () => { const { front, back } = await count(map.locator('canvas').first()); return front > 0 && back > 0 }).toBe(true)
})
