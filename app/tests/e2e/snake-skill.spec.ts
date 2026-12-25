import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { launchApp } from '../fixtures/launch'

// An enemy that moves as a snake is hit only on its head (top_fight.gd). The skill screen judges with that head and leaves the motions' own boxes alone.

let root = '', game = ''
let app: ElectronApplication, page: Page
const sheet = (): Locator => page.getByRole('region', { name: '스킬 화면' })
const assetFile = (): string => join(game, 'assets/characters/snake/asset.json')
const trail = { kind: 'snake', count: 9, head: { width: 32, height: 32, back: [2, 16] }, body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }
const hurtboxes = [{ id: 'mine', from: 0, to: 0, box: { x: -40, y: -40, width: 80, height: 80 } }]

function picture(width: number, height: number, color: [number, number, number]): Buffer {
  const png = new PNG({ width, height })
  for (let at = 0; at < width * height; at++) png.data.set([...color, 255], at * 4)
  return PNG.sync.write(png)
}
const motion = { frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: true }

const write = (path: string, data: string | Buffer): void => { mkdirSync(join(game, path, '..'), { recursive: true }); writeFileSync(join(game, path), data) }

async function start(view: 'top-down' | 'quarter' | 'side', settings: CharacterSettings): Promise<void> {
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { snake: settings } }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 32 }))
  const camera = view === 'side' ? 'side' : 'top'
  write('assets/skills/slash/skill.json', JSON.stringify(skillDefinition({ ...newSkill('slash', '베기', 'hero', '공격', 4, 1, 'melee', camera),
    hitboxes: [{ id: 'near', from: 1, to: 1, group: 1, box: { x: 4, y: view === 'side' ? -24 : -12, width: 40, height: 24 } }] })))
  write('.workbench/settings.json', JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10, view: camera }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setContentSize(1280, 800) })
}
async function openSkill(): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  await expect(sheet().locator('.ss-said')).toContainText('컷에 맞음')
}
async function openHurt(): Promise<void> {
  await sheet().getByRole('button', { name: /^맞는 쪽 / }).press('Enter')
  await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: '맞는 범위' }).click()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-snake-skill-'))
  game = join(root, 'game')
  for (const [name, displayName, role, extra, motions] of [
    ['hero', '사냥꾼', 'player', {}, { 대기: motion, 공격: { ...motion, frameCount: 4, durations: [100, 100, 100, 100], loop: false } }],
    ['fist', '주먹', 'enemy', {}, { 대기: motion }],
    ['snake', '초록뱀', 'enemy', { trail }, { 대기: { ...motion, hurtboxes } }]] as const) {
    write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', displayName, role, motions, ...extra }))
    for (const [file, { frameCount }] of Object.entries(motions)) write(`assets/characters/${name}/${file}.png`, picture(32 * frameCount, 32, [40, 150, 120]))
  }
  write('assets/characters/snake/trail-head.png', picture(32, 32, [110, 225, 180]))
  write('assets/characters/snake/trail-body.png', picture(20, 16, [60, 190, 150]))
  write('assets/characters/snake/trail-tail.png', picture(20, 16, [40, 150, 120]))
  write('art/make/_game.json', '{}')
  write('project.godot', 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

for (const view of ['top-down', 'quarter', 'side'] as const) test(view + ' 뱀을 맞히는 스킬은 머리로 판정하고, 맞는 범위는 이동 미리보기로 보낸다', async () => {
  await start(view, { trail: { enabled: true, box: [-6, -5, 14, 7] } })
  const before = readFileSync(assetFile(), 'utf8')
  await openSkill()
  const pick = sheet().getByRole('button', { name: /^맞는 쪽 / })
  if (!(await pick.getAttribute('aria-label'))?.includes('초록뱀')) {
    await pick.press('Enter')
    await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: /초록뱀/ }).click()
  }
  await expect(sheet().getByText('게임에서는 초록뱀의 머리(점선)만 맞습니다')).toBeVisible()
  // The head reaches 6 px towards the attacker, the motion's own box 40: it stands nearer to be touched.
  await expect(sheet().locator('.ss-said')).toContainText(view === 'side' ? '2번 컷에 맞음' : '1.5칸 거리 · 2번 컷에 맞음')
  await page.screenshot({ path: test.info().outputPath('skill.png'), scale: 'css' })
  await openHurt()
  const ask = sheet().getByRole('group', { name: '맞는 범위', exact: true })
  await expect(ask).toContainText('초록뱀의 머리만 맞습니다')
  await expect(sheet().locator('.ss-hurt')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('locked.png'), scale: 'css' })
  await ask.getByRole('button', { name: '이동 미리보기에서 고치기' }).click()

  // Its own screen says that its stage is not what the game shows.
  const notice = page.getByRole('status').filter({ hasText: '이 무대는 기본 동작을 보여 줍니다' })
  await expect(notice).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('character.png'), scale: 'css' })
  await notice.getByRole('button', { name: '이동 미리보기 열기' }).click()
  await expect(page.locator('.cs-stage').getByRole('button', { name: /^맞는 범위 왼쪽 위 모서리/ })).toBeVisible()
  await expect(notice).toHaveCount(0)
  expect(readFileSync(assetFile(), 'utf8')).toBe(before)
})

for (const view of ['top-down', 'quarter', 'side'] as const) test(`${view}에서 뱀을 끄면 동작마다 정한 맞는 범위를 그대로 고친다`, async () => {
  await start(view, { trail: { enabled: false, box: [-6, -5, 14, 7] } })
  await openSkill()
  const pick = sheet().getByRole('button', { name: /^맞는 쪽 / })
  if (!(await pick.getAttribute('aria-label'))?.includes('초록뱀')) {
    await pick.press('Enter')
    await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: /초록뱀/ }).click()
  }
  await openHurt()
  await expect(sheet().getByText(/머리\(점선\)만/)).toHaveCount(0)
  await sheet().getByRole('button', { name: '맞는 범위', exact: true }).press('ArrowRight')
  await sheet().getByRole('group', { name: '맞는 범위 저장' }).getByRole('button', { name: '저장', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(assetFile(), 'utf8')) as { motions: Record<string, { hurtboxes: typeof hurtboxes }> }).motions.대기.hurtboxes[0].box.x).toBe(-41)
})

test('손을 붙인 뱀은 켜기 전과 켠 뒤에 손이 머리를 따라 돈다고 알린다', async () => {
  const parts = [{ character: 'fist', at: [20, -10] as [number, number] }]
  await start('top-down', { parts })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('초록뱀', { exact: true }).first().click()
  const stage = page.locator('.cs-stage')
  await stage.getByRole('button', { name: '이동 미리보기' }).click()
  await stage.getByRole('button', { name: '지나온 길 따라가기' }).click()
  await expect(page.locator('.cs-pop')).toContainText('머리 가운데에 맞춰 붙고, 머리를 따라 돕니다. 뱀이 왼쪽을 보면 위에 붙인 손이 아래로 갑니다')
  await page.locator('.cs-pop').getByRole('button', { name: '이대로 켜기' }).click()
  await expect(page.getByRole('status').filter({ hasText: '머리 가운데에 맞춰 붙고, 머리를 따라 돕니다' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('hands.png'), scale: 'css' })
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'workbench-characters.json'), 'utf8')) as { characters: { snake: CharacterSettings } }).characters.snake).toEqual({ parts, trail: { enabled: true } })
})

/** The same character on its feet instead: its pictures are now an upper leg, a body and a lower leg. */
function onFeet(): void {
  const asset = JSON.parse(readFileSync(assetFile(), 'utf8')) as object
  writeFileSync(assetFile(), JSON.stringify({ ...asset, trail: { kind: 'walk', count: 2, stride: 12, body: { width: 20, height: 16 }, head: { width: 32, height: 32, front: [10, 16], back: [22, 16] }, tail: { width: 20, height: 16, front: [2, 8], back: [14, 8] },
    legs: [{ hip: [10, 3], foot: [10, -12], bend: 1 }, { hip: [10, 12], foot: [10, 27], bend: -1 }] } }))
}

for (const view of ['top-down', 'quarter', 'side'] as const) test(view + ' 다리로 걷는 적을 맞히는 스킬은 몸통으로 판정하고, 머리라고 말하지 않는다', async () => {
  onFeet()
  await start(view, { trail: { enabled: true, box: [-1, -1, 1, 1], walkBox: [-6, -5, 14, 7] } })
  await openSkill()
  const pick = sheet().getByRole('button', { name: /^맞는 쪽 / })
  if (!(await pick.getAttribute('aria-label'))?.includes('초록뱀')) {
    await pick.press('Enter')
    await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: /초록뱀/ }).click()
  }
  await expect(sheet().getByText('게임에서는 초록뱀의 몸통(점선)만 맞습니다')).toBeVisible()
  await expect(sheet().locator('.ss-said')).toContainText(view === 'side' ? '2번 컷에 맞음' : '1.5칸 거리 · 2번 컷에 맞음')
  await openHurt()
  const ask = sheet().getByRole('group', { name: '맞는 범위', exact: true })
  await expect(ask).toContainText('초록뱀의 몸통만 맞습니다')
  await expect(ask).toContainText('「다리로 걷기」를 끄면')
  await expect(ask).not.toContainText('머리')
  await ask.getByRole('button', { name: '이동 미리보기에서 고치기' }).click()
  await page.getByRole('button', { name: '이동 미리보기 열기' }).click()
  await expect(page.locator('.cs-stage').getByRole('button', { name: /^다음에 디딜 자리, 보폭 12px/ })).toBeVisible()
})

test('손과 무기를 붙인 적이 다리로 걸으면 몸통을 따라 돈다고 알린다', async () => {
  onFeet()
  await start('top-down', { parts: [{ character: 'fist', at: [20, -10] }], weapon: 'sword' })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('초록뱀', { exact: true }).first().click()
  const stage = page.locator('.cs-stage'), ask = page.locator('.cs-pop')
  await stage.getByRole('button', { name: '이동 미리보기' }).click()
  await stage.getByRole('button', { name: '다리로 걷기' }).click()
  await expect(ask).toContainText('몸통 가운데에 맞춰 붙고, 몸통을 따라 돕니다. 공격하러')
  await expect(ask).toContainText('무기는 앞쪽에 물고 몸통을 따라 돕니다')
  await expect(ask).not.toContainText('머리')
  await ask.getByRole('button', { name: '이대로 켜기' }).click()
  await expect(page.getByRole('status').filter({ hasText: '몸통 가운데에 맞춰 붙고, 몸통을 따라 돕니다' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('walk-hands.png'), scale: 'css' })
})

test('무대, Godot 검사, 실험 장면이 뱀을 같은 머리로 판정하고, 머리를 고치면 다시 검사하게 한다', async () => {
  const godotPath = requirePrereqs('godot').godot ?? ''
  const config = join(root, 'user/config.json')
  writeFileSync(config, readFileSync(config, 'utf8').replace('/usr/bin/true', godotPath))
  const settings = join(game, 'workbench-characters.json'), before = readFileSync(assetFile(), 'utf8')
  await start('top-down', { trail: { enabled: true, box: [-6, -5, 14, 7] } })
  await openSkill()
  const pick = sheet().getByRole('button', { name: /^맞는 쪽 / })
  if (!(await pick.getAttribute('aria-label'))?.includes('초록뱀')) {
    await pick.press('Enter')
    await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: /초록뱀/ }).click()
  }
  await sheet().getByRole('button', { name: 'Godot 검사', exact: true }).click()
  const venue = sheet().getByLabel('실행할 곳', { exact: true })
  const sceneNote = sheet().getByText(/연결한 장면에서 정한 피격 범위/)
  await venue.selectOption('game')
  await expect(sceneNote).toBeVisible()
  await venue.selectOption('workbench')
  await expect(sceneNote).toHaveCount(0)
  await sheet().getByRole('button', { name: 'Godot로 검사', exact: true }).first().click()
  const runs = join(game, '.workbench/combat-runs')
  const report = (): { passed: boolean; checks: { parity?: boolean; scope: string }[] } | null => {
    try { return JSON.parse(readFileSync(join(runs, readdirSync(runs)[0], 'report.json'), 'utf8')) as ReturnType<typeof report> } catch { return null }
  }
  await expect.poll(() => report()?.passed, { timeout: 30_000 }).toBe(true)
  expect(report()?.checks.filter((check) => check.scope === 'skill' && check.parity).length).toBeGreaterThan(1)
  const input = JSON.parse(readFileSync(join(runs, readdirSync(runs)[0], 'skill/input.json'), 'utf8')) as { cases: { rules: { idle: { hurtboxes: object[] } } }[] }
  expect(input.cases[0].rules.idle.hurtboxes).toEqual([{ id: 'head', from: 0, to: 0, box: { x: -6, y: -5, width: 20, height: 12, turn: false } }])
  await page.screenshot({ path: test.info().outputPath('godot.png'), scale: 'css' })

  // A head changed since leaves that result behind.
  const old = sheet().getByText('다시 검사', { exact: false }).filter({ hasText: '결과가 아님' })
  await expect(old).toHaveCount(0)
  writeFileSync(settings, readFileSync(settings, 'utf8').replace('-6', '-16'))
  await expect(old.first()).toBeVisible()
  writeFileSync(settings, readFileSync(settings, 'utf8').replace('-16', '-6'))
  await expect(old).toHaveCount(0)

  // The attack reaches 44 px and the head 6 px towards it; its own box would be touched at both distances.
  await sheet().getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '장면', exact: true }).click()
  await lab.getByLabel('판정 피격자').selectOption('snake')
  const place = async (name: string, value: number): Promise<void> => { const field = lab.getByRole('spinbutton', { name, exact: true }); await field.fill(String(value)); await field.press('Enter') }
  await place('공격자 위치 (px)', 100)
  await place('피격자 위치 (px)', 149)
  await expect(lab.locator('.combat-readout')).toContainText(/접촉 \d+ms/)
  await place('피격자 위치 (px)', 151)
  await expect(lab.locator('.combat-readout')).not.toContainText(/접촉 \d+ms/)
  await page.screenshot({ path: test.info().outputPath('lab.png'), scale: 'css' })
  expect(readFileSync(assetFile(), 'utf8')).toBe(before)
})
