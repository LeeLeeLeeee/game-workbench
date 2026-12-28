import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { createBlankRoom } from '../../src/main/maker/roomEditor'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import { launchApp } from '../fixtures/launch'
import { wav } from '../fixtures/wav'

// 캐릭터 무대: what the game does with a character is set by dragging on its picture; the pictures themselves are in 「그림 살피기」.

let root = '', game = ''
let app: ElectronApplication, page: Page

/** Frames of a body `tall` px high standing on the bottom of its cell. */
function sheet(file: string, tall: number, frames: number, color: [number, number, number]): { frameWidth: number; frameHeight: number; frameCount: number } {
  const wide = Math.max(8, Math.round(tall * 0.5)), cell = { w: wide * 2, h: tall + 4 }
  const png = new PNG({ width: cell.w * frames, height: cell.h })
  for (let frame = 0; frame < frames; frame++) for (let y = 4; y < cell.h; y++) for (let x = 0; x < wide; x++) {
    const at = (y * png.width + frame * cell.w + Math.round(wide / 2) + x) * 4
    png.data.set([...color, 255], at)
  }
  writeFileSync(file, PNG.sync.write(png))
  return { frameWidth: cell.w, frameHeight: cell.h, frameCount: frames }
}
function character(name: string, displayName: string, role: string, tall: number, motions: Record<string, number>, color: [number, number, number]): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const made = Object.fromEntries(Object.entries(motions).map(([motion, frames]) =>
    [motion, { ...sheet(join(dir, `${motion}.png`), tall, frames, color), durations: Array(frames).fill(100), loop: motion === '대기' }]))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName, role, motions: made }))
}
function skill(id: string, name: string, owner: string): void {
  const dir = join(game, 'assets/skills', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'skill.json'), JSON.stringify(skillDefinition(newSkill(id, name, owner, '공격', 4, 1, 'melee'))))
}

const file = (): string => join(game, 'workbench-characters.json')
const saved = (name: string): CharacterSettings | undefined => existsSync(file())
  ? (JSON.parse(readFileSync(file(), 'utf8')) as { characters: Record<string, CharacterSettings> }).characters[name] : undefined
const skillFiles = (): SkillFile[] => readdirSync(join(game, 'assets/skills'))
  .map((id) => JSON.parse(readFileSync(join(game, 'assets/skills', id, 'skill.json'), 'utf8')) as SkillFile)
const stage = (): Locator => page.getByRole('region', { name: '캐릭터', exact: true })
const button = (name: string | RegExp): Locator => stage().getByRole('button', { name })

async function launch(size: [number, number] = [1440, 900]): Promise<void> {
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), size)
}
async function open(title: string): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(stage().getByRole('heading', { name: title })).toBeVisible()
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()
}
async function drag(from: Locator, to: Locator | { dx: number; dy: number }): Promise<void> {
  const a = (await from.boundingBox())!
  const x = a.x + a.width / 2, y = a.y + a.height / 2
  const b = 'dx' in to ? null : (await to.boundingBox())!
  const [u, v] = b ? [b.x + b.width / 2, b.y + b.height / 2] : 'dx' in to ? [x + to.dx, y + to.dy] : [x, y]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y + 6)
  await page.mouse.move((x + u) / 2, (y + v) / 2)
  await page.mouse.move(u, v)
  await page.mouse.up()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-character-screen-'))
  game = join(root, 'game')
  character('hunter', '사냥꾼', 'player', 28, { 기준그림: 1, 대기: 2, 공격: 4, 구르기: 4 }, [200, 90, 60])
  character('giant', '바위 거인', 'boss', 264, { 기준그림: 1, 공격: 4, 내려치기: 4 }, [90, 110, 90])
  skill('slash', '베기', 'hunter')
  skill('punch', '주먹', 'giant')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'assets', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('지나온 길은 걸어서 확인하고, 잠깐만 남길 때는 선 막기를 켤 수 없다', async () => {
  await launch([1180, 740])
  await open('사냥꾼')
  await button('지나온 길').click()
  await button('꺼짐').click()
  const panel = stage().getByRole('group', { name: '지나온 길 설정' })
  const time = panel.getByLabel('남는 시간')
  const blocks = panel.getByLabel('지나온 선은 다시 못 지나감')
  await time.selectOption('short')
  await expect(blocks).toBeDisabled()
  await time.selectOption('room')
  await blocks.check()
  await expect(time.locator('option[value=short]')).toHaveJSProperty('disabled', true)
  await panel.getByLabel('주운 곳에 매듭').check()
  await expect.poll(() => saved('hunter')?.footpath).toMatchObject({ enabled: true, width: 3, color: '#ffe184', blocks: true, knots: true })
  await page.keyboard.down('ArrowRight')
  await expect.poll(() => stage().locator('.cs-canvas').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 255 && pixels[i + 1] === 225 && pixels[i + 2] === 132) return true
    }
    return false
  })).toBe(true)
  await page.keyboard.up('ArrowRight')
  // One drag in the color window is one step back.
  await panel.getByLabel('색').evaluate((node: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    for (const color of ['#102030', '#203040', '#304050']) { set?.call(node, color); node.dispatchEvent(new Event('input', { bubbles: true })) }
    node.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect.poll(() => saved('hunter')?.footpath?.color).toBe('#304050')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => saved('hunter')?.footpath?.color).toBe('#ffe184')
  const stitch = panel.getByLabel('다닐 칸 점선')
  await expect(stitch).not.toBeChecked()
  await stitch.check()
  await expect.poll(() => saved('hunter')?.footpath?.stitch).toEqual({ enabled: true, width: 2, color: '#8192b7' })
  await panel.getByLabel('점선 굵기').selectOption('4')
  await panel.getByRole('button', { name: '켜짐' }).click()
  await expect.poll(() => saved('hunter')?.footpath).toMatchObject({ enabled: false, width: 3, stitch: { enabled: true, width: 4 } })
})

test('아슬아슬하게 피하기는 처음에 꺼져 있고, 선을 끌거나 숫자를 바꿔도 실제 간격은 그대로다', async () => {
  await launch([990, 650])
  await open('사냥꾼')
  await button('아슬아슬하게 피하기').click()
  const line = stage().getByRole('slider', { name: '정한 거리' })
  await expect(line).toHaveAttribute('aria-valuenow', '0.5')
  await button('꺼짐').click()
  await drag(line, { dx: 0, dy: -20 })
  await expect.poll(() => saved('hunter')?.nearMiss?.cells).toBeGreaterThan(0.5)
  const input = stage().getByRole('spinbutton', { name: /몸에서 거리/ })
  await input.fill('0.37')
  await input.press('Enter')
  await expect.poll(() => saved('hunter')?.nearMiss).toEqual({ enabled: true, cells: 0.37 })
  await expect(stage().getByText('실제 간격 0.44칸')).toBeVisible()
  await expect(stage().getByText(/실제 간격이 더 넓어/)).toBeVisible()
  await button('아슬아슬하게 피하기').click()
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()
})

test('동작을 키에 놓으면 스킬이 생기고, 지금 쓰던 공격도 그대로 남는다', async () => {
  await launch()
  await open('사냥꾼')
  await expect(button(/^Z 키/)).toContainText('Z')
  expect(existsSync(file())).toBe(false)

  await drag(button('안 쓰는 동작 구르기'), button(/^Shift 키/))
  await expect.poll(() => Object.keys(saved('hunter')?.keys ?? {}).sort()).toEqual(['Shift', 'Z'])
  const roll = skillFiles().find(({ motion }) => motion === '구르기')
  expect(roll?.combat).toMatchObject({ delivery: { kind: 'dash' }, safe: { fromMs: 0 } })
  expect(roll?.hitboxes).toEqual([])
  expect(saved('hunter')?.keys).toEqual({ Z: 'slash', Shift: roll?.id })

  // Undone and done again; the skill itself stays, ready to be put on a key.
  await button('되돌리기').click()
  await expect.poll(() => saved('hunter')).toBeUndefined()
  await button('다시 하기').click()
  await expect.poll(() => saved('hunter')?.keys?.Shift).toBe(roll?.id)

  // The skill opens and closes back onto this stage.
  await button(/^Shift 키/).click()
  await page.getByRole('button', { name: '스킬 열기' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '구르기' })).toBeVisible()
  await page.getByRole('button', { name: '캐릭터 무대' }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
})

test('W182: 만든 스킬을 바로 되돌리고 다시 하며, 고친 스킬은 지우지 않는다', async () => {
  await launch()
  await open('사냥꾼')
  await expect(button('되돌리기')).toBeDisabled()
  await button(/새 스킬/).click()
  await page.getByRole('button', { name: '구르기', exact: true }).last().click()
  const made = () => skillFiles().find(({ motion }) => motion === '구르기')
  await expect.poll(made).toBeTruthy()
  const first = made()!
  await expect(button('되돌리기')).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath('made.png'), animations: 'disabled', scale: 'css' })
  await button('되돌리기').click()
  await expect.poll(made).toBeUndefined()
  expect(skillFiles().map(({ id }) => id).sort()).toEqual(['punch', 'slash'])
  await page.screenshot({ path: test.info().outputPath('undone.png'), animations: 'disabled', scale: 'css' })
  await button('다시 하기').click()
  await expect.poll(made).toEqual(first)

  writeFileSync(join(game, 'assets/skills', first.id, 'skill.json'), JSON.stringify({ ...first, damage: 7 }))
  await button('되돌리기').click()
  await expect(stage()).toContainText('만든 뒤에 고쳐서 지우지 않았습니다')
  expect(made()?.damage).toBe(7)
})

test('W182: 큰 보스가 쏘기로 만든 스킬의 탄은 주인공이 맞는 높이로 나간다', async () => {
  character('giant', '바위 거인', 'boss', 264, { 기준그림: 1, 쏘기: 4 }, [90, 110, 90])
  await launch()
  await open('바위 거인')
  await expect(button('상대 사냥꾼, 끌어서 옮기기')).toBeVisible()
  await button(/새 스킬/).click()
  await page.getByRole('button', { name: '쏘기', exact: true }).last().click()
  // The hunter has no saved hurt box, so the game hits it in the usual one, 30 px high.
  await expect.poll(() => skillFiles().find(({ motion }) => motion === '쏘기')?.anchors?.muzzle?.[0]).toMatchObject({ x: 0, y: -15 })
})

test('W176: 주인공의 상대는 보스보다 적이 먼저다', async () => {
  character('spear', '창병', 'enemy', 42, { 기준그림: 1, 공격: 4 }, [80, 90, 160])
  await launch()
  await open('사냥꾼')
  await expect(button('상대 창병, 끌어서 옮기기')).toBeVisible()
})

test('W202: 무대 위 단추는 처음 그려질 때부터 제자리에 있다', async () => {
  await launch()
  // Told right after the screen puts the handles in, before anything is painted.
  await page.evaluate(() => {
    const seen: number[] = []
    Object.assign(window, { firstPlaces: seen })
    let last: Element | null = null
    new MutationObserver(() => {
      const body = document.querySelector('.cs-body')
      if (body && body !== last) seen.push(body.getBoundingClientRect().left - body.closest('.cs-stage')!.getBoundingClientRect().left)
      last = body
    }).observe(document.body, { childList: true, subtree: true })
  })
  await open('사냥꾼')
  await stage().getByRole('navigation', { name: '캐릭터 바꾸기' }).getByRole('button', { name: /바위 거인/ }).click()
  await expect(stage().getByRole('heading', { name: '바위 거인' })).toBeVisible()
  const places = (): Promise<number[]> => page.evaluate(() => (window as unknown as { firstPlaces: number[] }).firstPlaces)
  await expect.poll(async () => (await places()).length).toBe(2)
  for (const left of await places()) expect(left).toBeGreaterThan(50)
})

test('키보드만으로 동작을 키에 놓고 체력을 바꾼다', async () => {
  await launch()
  await open('사냥꾼')
  await button('안 쓰는 동작 구르기').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: '구르기' }).getByRole('button', { name: '스킬로' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => skillFiles().some(({ motion }) => motion === '구르기')).toBe(true)
  await expect(stage().getByRole('status').filter({ hasText: '구르기' })).toBeVisible()
  await page.keyboard.press('e')
  await expect.poll(() => Object.keys(saved('hunter')?.keys ?? {}).sort()).toEqual(['E', 'Z'])

  const health = button(/^체력 \d+, 끌어서 바꾸기$/)
  await health.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => saved('hunter')?.hp).toBe(6)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => saved('hunter')?.hp).toBeUndefined()
  await page.keyboard.press('Escape')
  await expect(health).not.toBeFocused()

  await button(/^체력 5, 눌러서 숫자 치기$/).click()
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved('hunter')?.hp).toBe(12)
})

test('보스의 거리와 단계를 끌어 정하고, 거인도 창에 다 들어온다', async () => {
  await launch([1180, 760])
  await open('바위 거인')
  const body = (await stage().locator('.cs-body').boundingBox())!
  const area = (await stage().locator('.cs-stage').boundingBox())!
  expect(body.y).toBeGreaterThan(area.y)
  expect(body.y + body.height).toBeLessThan(area.y + area.height)
  expect(existsSync(file())).toBe(false)

  await drag(button(/^주먹 거리 [\d.]+칸$/), { dx: 96, dy: 0 })
  await expect.poll(() => saved('giant')?.attacks?.length).toBe(1)
  const to = saved('giant')!.attacks![0].to

  const bar = (await stage().locator('.cs-bar').boundingBox())!, cut = (await button('단계 나누기').boundingBox())!
  await drag(button('단계 나누기'), { dx: bar.x + bar.width / 2 - (cut.x + cut.width / 2), dy: 0 })
  await expect.poll(() => saved('giant')?.phases).toEqual([{ belowPercent: 50, attacks: [{ skill: 'punch', to }] }])
  await drag(button('안 쓰는 동작 내려치기'), stage().locator('.cs-band').first())
  await expect.poll(() => saved('giant')?.phases?.[0].attacks[0].skill).not.toBe('punch')
  const slam = skillFiles().find(({ motion }) => motion === '내려치기')
  // The new attack reaches as far as the giant's body, not a small default box.
  expect(slam?.hitboxes?.[0].box.height).toBeGreaterThan(200)
  expect(saved('giant')).toMatchObject({ attacks: [{ skill: 'punch', to }], phases: [{ belowPercent: 50, attacks: [{ skill: slam?.id, to }] }] })
})

test('「새 스킬」은 주인공의 무대를 열고, 그림 살피기에서 돌아온다', async () => {
  await launch()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('main', { name: '스킬·이펙트 목록' }).getByRole('button', { name: '새 스킬', exact: true }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
  const motions = page.getByRole('dialog', { name: '새 스킬로 쓸 동작' })
  await motions.getByRole('button', { name: '구르기' }).click()
  await expect.poll(() => skillFiles().some(({ motion }) => motion === '구르기')).toBe(true)

  await stage().getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '그림 살피기' }).click()
  const inspect = page.getByRole('region', { name: '게임에 넣은 에셋' })
  await expect(inspect).toBeVisible()
  await inspect.getByRole('button', { name: '캐릭터 무대', exact: true }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
  // The menu opens for the press that asked for it, not each time the stage is shown again.
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()
  await expect(motions).toHaveCount(0)
})

test('코드가 정하는 게임이면 정한 값이 나오지 않을 수 있다고 알리고, 앱이 만든 방으로 시작하면 알리지 않는다', async () => {
  writeFileSync(join(game, 'main.tscn'), '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n')
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://main.tscn"\n')
  await launch()
  await open('사냥꾼')
  await expect(stage().getByText('이 게임은 코드가 정합니다.')).toBeVisible()
  await app.close()
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://generated/rooms/cave/published.tscn"\n')
  await launch()
  await open('사냥꾼')
  await expect(stage().getByText('이 게임은 코드가 정합니다.')).toHaveCount(0)
  expect(existsSync(file())).toBe(false)
})

/** A weapon 32 px wide whose grip is at [8, 24] in every pose. */
function weapon(name: string, displayName: string, color: [number, number, number]): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const png = new PNG({ width: 128, height: 32 })
  for (let cell = 0; cell < 4; cell++) for (let step = 0; step < 20; step++) for (const wide of [0, 1, 2]) {
    png.data.set([...color, 255], ((24 - step) * 128 + cell * 32 + 8 + (cell % 2 ? 0 : step) + wide) * 4)
  }
  writeFileSync(join(dir, `${name}.poses.png`), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName }))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 32, poseSet: { version: 1, sheet: `${name}.poses.png`, madeFor: 'hunter',
    poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [pose, { cell, grip: [8, 24], tip: [28, 4], angle: WEAPON_POSE_ANGLES[pose] }])) } }))
}
type Hand = { source: string; frames: ({ at: [number, number]; pose: string; layer: string } | null)[] }
const hand = (motion: string): Hand | undefined => (JSON.parse(readFileSync(join(game, 'assets/characters/hunter/asset.json'), 'utf8')) as { motions: Record<string, { hand?: Hand }> }).motions[motion].hand

test('W176: 서 있는 그림에 손 자리가 없으면 든 무기가 안 보이는 까닭을 알린다', async () => {
  weapon('pick', '광부 곡괭이', [240, 210, 90])
  const asset = join(game, 'assets/characters/hunter/asset.json')
  const made = JSON.parse(readFileSync(asset, 'utf8')) as { motions: Record<string, { hand?: Hand }> }
  made.motions['공격'].hand = { version: 1, source: 'marked', frames: Array(4).fill({ at: [10, 16], pose: 'held', layer: 'front' }) } as Hand
  writeFileSync(asset, JSON.stringify(made))
  await launch()
  await open('사냥꾼')
  await drag(button('무기 광부 곡괭이'), stage().locator('.cs-body'))
  await expect.poll(() => saved('hunter')).toEqual({ weapon: 'pick' })
  await expect(stage().getByRole('status').filter({ hasText: '이 그림에는 손 자리가 없어' })).toBeVisible()
})

test('a weapon goes into the hand by dragging, and the hand is put in place cut by cut', async () => {
  weapon('pick', '광부 곡괭이', [240, 210, 90])
  weapon('axe', '도끼', [120, 200, 240])
  writeFileSync(join(game, '.workbench/equipment.json'), JSON.stringify({ version: 1, held: { hunter: 'axe' } }))
  await launch()
  await open('사냥꾼')
  // An older choice for previews only: the game has an empty hand, and nothing is moved over by itself.
  await expect(button('게임에서는 아직 빈손')).toBeVisible()
  expect(saved('hunter')).toBeUndefined()
  const grip = button(/쥐는 자리$/)
  await expect(grip).toBeHidden()

  await drag(button('무기 광부 곡괭이'), stage().locator('.cs-body'))
  await expect.poll(() => saved('hunter')).toEqual({ weapon: 'pick' })
  await expect(button('게임에서는 아직 빈손')).toHaveCount(0)
  const panel = stage().getByRole('group', { name: '손 자리 맞추기' })
  await expect(panel).toBeVisible()
  await expect.poll(() => hand('대기')?.frames.length).toBe(2)
  const first = hand('대기')!.frames
  expect(first[0]).toMatchObject({ pose: 'held', layer: 'front' })
  expect(first[1]).toEqual(first[0])

  // The second cut alone moves, by whole pixels of the picture.
  await panel.getByRole('button', { name: '컷 2' }).click()
  const before = (await grip.boundingBox())!
  await drag(grip, { dx: 30, dy: -20 })
  await expect.poll(() => hand('대기')!.frames[1]?.at).not.toEqual(first[1]!.at)
  expect(hand('대기')!.frames[0]).toEqual(first[0])
  const after = (await grip.boundingBox())!
  expect(Math.abs(after.x - before.x - 30)).toBeLessThan(5)
  expect(Math.abs(after.y - before.y + 20)).toBeLessThan(5)
  const [x, y] = hand('대기')!.frames[1]!.at
  await grip.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => hand('대기')!.frames[1]?.at).toEqual([x + 1, y])
  // Changes made faster than the asset is read again are all kept.
  for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(40) }
  await expect.poll(() => hand('대기')!.frames[1]?.at).toEqual([x + 1, y])
  await panel.getByRole('button', { name: '치켜들기' }).click()
  await panel.getByRole('button', { name: '몸 뒤로' }).click()
  await expect.poll(() => hand('대기')!.frames[1]).toEqual({ at: [x + 1, y], pose: 'raised', layer: 'back' })
  await page.keyboard.press('Meta+z')
  await expect.poll(() => hand('대기')!.frames[1]?.layer).toBe('front')

  // A motion without hands shows none until it is marked, on the body itself.
  await panel.getByRole('button', { name: '동작 공격, 손 0/4컷' }).click()
  await expect(grip).toBeHidden()
  const body = (await stage().locator('.cs-body').boundingBox())!
  await page.mouse.click(body.x + body.width / 2, body.y + body.height / 2)
  await expect(panel.getByRole('button', { name: '동작 공격, 손 4/4컷' })).toBeVisible()
  await expect(grip).toBeVisible()
  // The pixel right beside the mark can be pressed too.
  const mark = (await grip.boundingBox())!, [markX, markY] = hand('공격')!.frames[0]!.at
  await page.mouse.click(mark.x + mark.width / 2 + 9, mark.y + mark.height / 2)
  await expect.poll(() => hand('공격')!.frames[0]?.at[0]).toBeGreaterThan(markX)
  expect(hand('공격')!.frames[0]?.at[1]).toBe(markY)
  // Pressed as soon as a cut is picked, the hand goes on that cut and not on the one still drawn.
  const marked = hand('공격')!.frames
  const second = (await panel.getByRole('button', { name: '컷 3' }).boundingBox())!
  await app.evaluate(({ BrowserWindow }, [cut, to]) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]
    for (const [x, y] of [cut, to]) for (const type of ['mouseDown', 'mouseUp'] as const) webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
  }, [[second.x + 20, second.y + 20], [body.x + body.width / 2 + 20, body.y + body.height / 2]].map((point) => point.map(Math.round)))
  await expect.poll(() => hand('공격')!.frames[2]?.at[0]).toBeGreaterThan(marked[2]!.at[0])
  expect(hand('공격')!.frames.map((frame, cut) => cut === 2 || JSON.stringify(frame) === JSON.stringify(marked[cut]))).toEqual([true, true, true, true])
  await panel.getByRole('button', { name: '컷 1' }).click()
  await panel.getByRole('button', { name: '이 컷은 빈손' }).click()
  await expect.poll(() => hand('공격')!.frames.map(Boolean)).toEqual([false, true, true, true])
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()

  await button('무기 광부 곡괭이').click()
  await page.getByRole('button', { name: '손에서 놓기' }).click()
  await expect.poll(() => saved('hunter')?.weapon).toBeUndefined()
  await expect(grip).toBeHidden()
  await expect(button('게임에서는 아직 빈손')).toHaveCount(0)

  // One that is gone: the game has an empty hand, and the screen says which.
  writeFileSync(file(), JSON.stringify({ version: 1, characters: { hunter: { weapon: '낡은 총' } } }))
  await expect(page.getByRole('alert')).toContainText('「낡은 총」 무기가 이 게임에 없습니다')
  await page.getByRole('button', { name: '빈손으로 두기' }).click()
  await expect.poll(() => saved('hunter')?.weapon).toBeUndefined()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

function item(name: string, displayName: string, color: [number, number, number]): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const png = new PNG({ width: 16, height: 16 })
  for (let y = 4; y < 16; y++) for (let x = 2; x < 14; x++) if (Math.hypot(x - 7.5, y - 9.5) < 6) png.data.set([...color, 255], (y * 16 + x) * 4)
  writeFileSync(join(dir, `${name}.png`), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName }))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 16, grip: null }))
}

test('적의 발밑에 아이템을 놓으면 쓰러질 때 떨어뜨리고, 확률은 그림 밑에서 끈다', async () => {
  weapon('pick', '광부 곡괭이', [240, 210, 90])
  item('coin', '동전', [250, 200, 60])
  item('gold_key', '금 열쇠', [230, 170, 40])
  const room = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, 'left')
  const placement = join(game, 'art/make', room.ok ? room.room : '', '05-map/placement.json')
  writeFileSync(placement, JSON.stringify({ ...JSON.parse(readFileSync(placement, 'utf8')), items: [{ asset: 'gold_key', at: [60, 40], order: 0, role: 'key' }] }))
  await launch()
  await open('바위 거인')
  const feet = stage().locator('.cs-feet'), drops = stage().getByRole('group', { name: '쓰러지면 떨어뜨리는 것' })
  await expect(drops).toContainText('아이템을 발밑에 놓으면')
  const onto = async (from: Locator): Promise<void> => {
    const a = (await from.boundingBox())!, body = (await stage().locator('.cs-body').boundingBox())!
    await drag(from, { dx: body.x + body.width / 2 - (a.x + a.width / 2), dy: body.y + body.height + 30 - (a.y + a.height / 2) })
    await expect(feet).toHaveCount(0)
  }
  await onto(button('아이템 동전'))
  await expect.poll(() => saved('giant')).toEqual({ drops: [{ item: 'coin' }] })
  // A weapon goes to the feet as well as into the hand, whichever it is let go on.
  await onto(button('무기 광부 곡괭이'))
  await expect.poll(() => saved('giant')).toEqual({ drops: [{ item: 'coin' }, { item: 'pick' }] })

  await drag(button(/^동전 나올 확률 100%, 끌어서/), { dx: -80, dy: 0 })
  await expect.poll(() => saved('giant')?.drops?.[0]).toEqual({ item: 'coin', chance: 60 })
  await button(/^광부 곡괭이 나올 확률 100%, 눌러서/).click()
  await page.keyboard.type('7')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved('giant')?.drops?.[1]).toEqual({ item: 'pick', chance: 7 })

  await button('동전, 떨어뜨리는 것 1').click()
  await page.getByRole('button', { name: '하나 더', exact: true }).click()
  await expect.poll(() => saved('giant')?.drops?.length).toBe(3)
  await button('동전, 떨어뜨리는 것 3').click()
  await page.getByRole('button', { name: '빼기', exact: true }).click()
  await expect.poll(() => saved('giant')?.drops).toEqual([{ item: 'coin', chance: 60 }, { item: 'pick', chance: 7 }])

  // A key is shown, and why it cannot be left.
  await expect(stage().getByRole('img', { name: '아이템 금 열쇠' })).toBeVisible()
  await expect(stage().getByText('열쇠라서 떨어뜨릴 수 없음')).toBeVisible()
  await onto(stage().getByRole('img', { name: '아이템 금 열쇠' }))
  expect(saved('giant')?.drops).toHaveLength(2)

  // An item gone from the game says so; the hero leaves nothing.
  rmSync(join(game, 'assets/characters/coin'), { recursive: true })
  await app.close()
  await launch()
  await open('바위 거인')
  await expect(stage().getByRole('alert')).toContainText('「coin」 아이템이 이 게임에 없습니다')
  await stage().getByRole('alert').getByRole('button', { name: '빼기' }).click()
  await expect.poll(() => saved('giant')?.drops).toEqual([{ item: 'pick', chance: 7 }])
  await stage().getByRole('button', { name: '주인공', exact: true }).click()
  await expect(stage().getByRole('group', { name: '쓰러지면 떨어뜨리는 것' })).toHaveCount(0)
})

test('a skill goes onto a weapon by dragging, and its shots are pulled on the picture', async () => {
  weapon('pick', '광부 곡괭이', [240, 210, 90])
  writeFileSync(file(), JSON.stringify({ version: 1, characters: { hunter: { weapon: 'pick' } } }))
  const made = (): unknown => existsSync(join(game, 'workbench-weapons.json')) ? (JSON.parse(readFileSync(join(game, 'workbench-weapons.json'), 'utf8')) as { weapons: unknown }).weapons : null
  await launch()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('광부 곡괭이', { exact: true }).first().click()
  const board = page.getByRole('group', { name: '무기 정하기' })
  await expect(board.getByRole('button', { name: '스킬 베기' })).toBeVisible()
  // Only the hero's skills: an enemy's hands follow its own attacks.
  await expect(board.getByRole('button', { name: '스킬 주먹' })).toHaveCount(0)
  expect(made()).toBeNull()
  await drag(board.getByRole('button', { name: '스킬 베기' }), board.getByRole('region', { name: '아이템 미리보기' }))
  await expect.poll(made).toEqual({ pick: { skill: 'slash' } })

  await drag(board.getByRole('button', { name: '탄약 없음, 끌어서 탄창 만들기' }), { dx: 72, dy: 0 })
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 6 } })
  await board.getByRole('button', { name: '탄창 6발, 끌어서 바꾸기' }).press('ArrowLeft')
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 5 } })
  await board.getByRole('button', { name: /^예비탄 예비탄 끝없음, 눌러서/ }).click()
  await page.keyboard.type('20')
  await page.keyboard.press('Enter')
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 5, reserve: 20 } })
  await board.getByRole('button', { name: '장전 1초, 끌어서 바꾸기' }).press('Shift+ArrowRight')
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 5, reserve: 20, reloadMs: 1500 } })
  await page.keyboard.press('Meta+z')
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 5, reserve: 20 } })
  await board.getByRole('button', { name: '예비탄 20발, 끌어서 바꾸기' }).click()
  await page.getByRole('button', { name: '끝없이' }).click()
  await expect.poll(made).toEqual({ pick: { skill: 'slash', magazine: 5 } })

  // What the weapon makes of the skill's hit is pulled on its bar, and the result is in sight.
  const damage = board.getByRole('group', { name: '피해' })
  const hit = (JSON.parse(readFileSync(join(game, 'assets/skills/slash/skill.json'), 'utf8')) as SkillFile).damage
  const combat = (): unknown => (JSON.parse(readFileSync(join(game, 'assets/characters/pick/item.json'), 'utf8')) as { combat?: unknown }).combat
  await expect(damage).toContainText(`베기 ${hit}`)
  await expect(damage.getByLabel(`맞으면 ${hit}`)).toBeVisible()
  expect(combat()).toBeUndefined()
  await drag(damage.getByRole('button', { name: '더하는 피해 0, 끌어서 바꾸기' }), { dx: 36, dy: 0 })
  await expect.poll(combat).toMatchObject({ damage: { add: expect.any(Number), multiply: 1 }, skills: [] })
  const { add } = (combat() as { damage: { add: number } }).damage
  expect(add).toBeGreaterThan(0)
  await expect(damage.getByLabel(`맞으면 ${hit + add}`)).toBeVisible()
  await damage.getByRole('button', { name: '피해 1배, 끌어서 바꾸기' }).press('Shift+ArrowRight')
  await expect.poll(combat).toEqual({ damage: { add, multiply: 1.5 }, skills: [] })
  await expect(damage.getByLabel(`맞으면 ${Math.round(hit * 1.5 + add)}`)).toBeVisible()
  await page.keyboard.press('Meta+z')
  await expect.poll(combat).toEqual({ damage: { add, multiply: 1 }, skills: [] })
  expect(made()).toEqual({ pick: { skill: 'slash', magazine: 5 } })

  // The hero who holds it shows the weapon's skill on Z, and its own Z is kept.
  await open('사냥꾼')
  await expect(button('Z 키, 베기, 광부 곡괭이의 스킬')).toBeVisible()
  expect(saved('hunter')).toEqual({ weapon: 'pick' })

  // A skill that is gone is told, and can be taken off.
  rmSync(join(game, 'assets/skills/slash'), { recursive: true })
  await expect(button('Z 키, 비어 있음')).toBeVisible()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('광부 곡괭이', { exact: true }).first().click()
  await expect(board.getByRole('alert')).toContainText('이 무기의 스킬이 없습니다')
  await board.getByRole('button', { name: '빼기' }).click()
  await expect(board.getByRole('alert')).toHaveCount(0)
  await expect.poll(made).toEqual({})
})

test('손을 목록에서 끌어 보스의 몸에 붙이고, 옮기고, 뒤집고, 뗀다', async () => {
  character('fist', '거인 손', 'enemy', 60, { 기준그림: 1 }, [200, 150, 90])
  const face = (name: string): Locator => stage().locator('.cs-faces').getByRole('button', { name })
  await launch()
  await open('사냥꾼')
  // A hero has no hands of its own to put on.
  await drag(face('거인 손'), { dx: -500, dy: 100 })
  await expect(button(/^붙은 손/)).toHaveCount(0)
  expect(saved('hunter')).toBeUndefined()

  await face('바위 거인').click()
  await expect(stage().getByRole('heading', { name: '바위 거인' })).toBeVisible()
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()
  const body = (await stage().locator('.cs-body').boundingBox())!
  const from = (await face('거인 손').boundingBox())!
  const point = [body.x + body.width + 40, body.y + body.height * 0.6]
  await drag(face('거인 손'), { dx: point[0] - from.x - from.width / 2, dy: point[1] - from.y - from.height / 2 })
  await expect.poll(() => saved('giant')?.parts?.length).toBe(1)
  const hand = button('붙은 손 거인 손, 끌어서 옮기기')
  await expect(hand).toBeVisible()
  // The game has no fight add-on yet, so the hand would not come out there. That notice comes in over the stage and
  // pushes it down, and what stands on it is back in place only once the stage has taken its new size.
  await expect(stage().getByText('손이 붙은 보스를 게임에서 쓰려면', { exact: false }).first()).toBeVisible()
  await expect.poll(async () => { const placed = (await hand.boundingBox())!; return Math.abs(placed.y + placed.height / 2 - point[1]) }).toBeLessThan(12)
  await page.screenshot({ path: process.env.W170_SHOT ?? test.info().outputPath('hand.png') })

  const [x, y] = saved('giant')!.parts![0].at
  await drag(hand, { dx: 0, dy: -60 })
  await expect.poll(() => saved('giant')!.parts![0].at[1]).toBeLessThan(y)
  expect(Math.abs(saved('giant')!.parts![0].at[0] - x)).toBeLessThan(3)
  const [, up] = saved('giant')!.parts![0].at
  await hand.focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => saved('giant')!.parts![0].at[1]).toBe(up + 1)

  await hand.click()
  await button('뒤집기').click()
  await expect.poll(() => saved('giant')!.parts![0].facing).toBe('left')
  await hand.click()
  await button('떼기').click()
  await expect.poll(() => saved('giant')?.parts).toBeUndefined()
  await page.keyboard.press('Meta+z')
  await expect.poll(() => saved('giant')?.parts?.[0].facing).toBe('left')

  // Its character is taken out of the game: the screen says so and takes it off.
  rmSync(join(game, 'assets/characters/fist'), { recursive: true })
  await app.close()
  await launch()
  await open('바위 거인')
  await expect(stage().getByRole('alert').filter({ hasText: '「fist」' })).toBeVisible()
  await button('없는 손 떼기').click()
  await expect.poll(() => saved('giant')?.parts).toBeUndefined()
})

test('the speed stays in sight over a long list of skills', async () => {
  for (let i = 0; i < 6; i++) skill(`more-${i}`, `기술 ${i}`, 'hunter')
  writeFileSync(file(), JSON.stringify({ version: 1, characters: { hunter: { keys: {} } } }))
  for (const size of [[1440, 900], [1100, 900]] as [number, number][]) {
    await launch(size)
    await open('사냥꾼')
    const speed = (await button(/^빠르기 1초에 .*눌러서/).boundingBox())!, keys = (await stage().locator('.cs-keys').boundingBox())!
    expect(speed.y + speed.height).toBeLessThanOrEqual(keys.y)
    await app.close()
  }
})

test('W202: 폭이 좁은 주인공도 달려 보기에서 양쪽 끝을 돌아서 오간다', async () => {
  character('runner', '달리는 이', 'player', 28, { 기준그림: 1, 대기: 2, 뛰기: 4 }, [90, 160, 200])
  writeFileSync(file(), JSON.stringify({ version: 1, characters: { runner: { speed: 400 } } }))
  await launch([1280, 800])
  await open('달리는 이')
  const goes = (): Promise<string> => stage().locator('.cs-stage').evaluate((node) => node.style.getPropertyValue('--goes'))
  await button('달려 보기').click()
  const first = await goes()
  await expect.poll(goes, { timeout: 8000 }).not.toBe(first)
  await expect.poll(goes, { timeout: 8000 }).toBe(first)
})

test('W201: 달려 보면서 속도 화살표를 끌고, 걸음에 맞는 속도를 적용하고 다리 빠르기를 본다', async () => {
  character('runner', '달리는 이', 'player', 60, { 기준그림: 1, 대기: 2, 뛰기: 4 }, [90, 160, 200])
  const asset = join(game, 'assets/characters/runner/asset.json'), entry = JSON.parse(readFileSync(asset, 'utf8'))
  // 60px in 0.4s: the picture fits 150px a second.
  Object.assign(entry.motions.뛰기, { strides: [15, 15, 15, 15], loop: true })
  writeFileSync(asset, JSON.stringify(entry))
  await launch([1280, 800])
  await open('달리는 이')
  const fit = button(/걸음에 맞는 속도 150px\/초/)
  await expect(fit).toBeEnabled()
  expect(saved('runner')).toBeUndefined()
  await fit.click()
  await expect.poll(() => saved('runner')?.speed).toBe(150)
  await expect(fit).toBeDisabled()
  await expect(stage().getByText('다리 1.00배')).toBeVisible()
  await button('되돌리기').click()
  await expect.poll(() => saved('runner')).toBeUndefined()
  await expect(stage().getByText('다리 0.53배')).toBeVisible()
  const at = (): Promise<number> => stage().locator('.cs-stage').evaluate((node) => parseFloat(node.style.getPropertyValue('--x')))
  const before = await at()
  await button('달려 보기').click()
  await expect.poll(async () => Math.abs(await at() - before)).toBeGreaterThan(40)

  // The end of the arrow is taken while it runs, and it goes on running.
  const box = (await button('빠르기, 1초에 80px').boundingBox())!
  const turned = await stage().locator('.cs-stage').evaluate((node) => node.style.getPropertyValue('--goes'))
  await page.mouse.move(box.x + (turned === '1' ? box.width - 14 : 14), box.y + 12)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + (turned === '1' ? box.width - 14 + i * 20 : 14 - i * 20), box.y + 12)
  const during = await at()
  await expect.poll(async () => Math.abs(await at() - during)).toBeGreaterThan(5)
  await page.mouse.up()
  await expect.poll(() => saved('runner')?.speed ?? 0).toBeGreaterThan(85)
  await button('되돌리기').click()
  await expect.poll(() => saved('runner')).toBeUndefined()

  // An arrow key takes over.
  await expect(button('멈추기')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowLeft')
  await expect(button('달려 보기')).toBeVisible()

  // A picture that does not say how far it goes shows no place for it.
  await button('사냥꾼').click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
  await expect(button(/걸음에 맞는 속도/)).toHaveCount(0)
})

test('걸음에 맞는 속도는 게임 배율과 각 컷 시간을 반영하고 누르기 전까지 저장값을 지킨다', async () => {
  character('runner', '작은 이', 'player', 16, { 기준그림: 1, 걷기: 4 }, [90, 160, 200])
  const asset = join(game, 'assets/characters/runner/asset.json'), entry = JSON.parse(readFileSync(asset, 'utf8'))
  entry.gameScale = 2
  Object.assign(entry.motions.걷기, { strides: [5, 7, 5, 7], durations: [100, 200, 100, 200], loop: true })
  writeFileSync(asset, JSON.stringify(entry))
  writeFileSync(file(), JSON.stringify({ version: 1, characters: { runner: { speed: 93 } } }))
  await launch()
  await open('작은 이')
  const fit = button(/걸음에 맞는 속도 80px\/초/)
  await expect(fit).toBeEnabled()
  expect(saved('runner')?.speed).toBe(93)
  await fit.click()
  await expect(button('빠르기, 1초에 80px')).toBeVisible()
  await expect.poll(() => saved('runner')?.speed).toBeUndefined()
  await button('되돌리기').click()
  await expect.poll(() => saved('runner')?.speed).toBe(93)
})

test('걸음에 맞는 속도가 저장 범위를 벗어나면 다른 값으로 대신 적용하지 않는다', async () => {
  character('runner', '빠른 이', 'enemy', 64, { 기준그림: 1, 걷기: 2 }, [90, 160, 200])
  const asset = join(game, 'assets/characters/runner/asset.json'), entry = JSON.parse(readFileSync(asset, 'utf8'))
  Object.assign(entry.motions.걷기, { strides: [70, 70], loop: true })
  writeFileSync(asset, JSON.stringify(entry))
  await launch()
  await open('빠른 이')
  await expect(button(/걸음에 맞는 속도 700px\/초/)).toBeDisabled()
  expect(saved('runner')).toBeUndefined()
})

test('W216: 적의 몸을 눌러 닿으면 다치게 하고, 옛 애드온이면 알린다', async () => {
  character('dust', '먼지', 'enemy', 28, { 기준그림: 1 }, [70, 60, 90])
  await launch()
  await open('먼지')
  const body = stage().locator('.cs-body')
  await body.click()
  const touch = page.getByRole('button', { name: '닿으면 다치게 하기', exact: true })
  await expect(touch).toHaveAttribute('aria-pressed', 'false')
  await touch.click()
  await expect.poll(() => saved('dust')).toEqual({ touch: true })
  await expect(body).toHaveAccessibleName(/닿으면 다침/)
  await expect(stage().getByText(/닿으면 다치는 적을 게임에서 쓰려면 .*실행 애드온 필요/)).toBeVisible()
  await button('되돌리기').click()
  await expect.poll(() => saved('dust')).toBeUndefined()
  await expect(stage().getByText(/닿으면 다치는 적을/)).toHaveCount(0)

  // The hero has nothing of the kind.
  await button('뒤로').or(stage().getByRole('button', { name: /에셋/ })).first().click()
  await page.getByText('사냥꾼', { exact: true }).first().click()
  await stage().locator('.cs-body').click()
  await expect(page.getByRole('button', { name: '발밑 그림자', exact: true })).toBeVisible()
  await expect(touch).toHaveCount(0)
})

test('지나온 길에 막힘과 되감기 소리를 붙이고 그 자리에서 듣는다', async () => {
  const dir = join(game, 'assets/sounds/tick')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'source.wav'), wav(0.1))
  writeFileSync(join(dir, 'sound.json'), JSON.stringify({ version: 1, id: 'tick', name: '딸깍', file: 'source.wav', loop: false }))
  await launch([1180, 740])
  await open('사냥꾼')
  await button('지나온 길').click()
  await button('꺼짐').click()
  const panel = stage().getByRole('group', { name: '지나온 길 설정' })
  await panel.getByLabel('지나온 선은 다시 못 지나감').check()
  for (const name of ['막힐 때', '되감는 동안']) await panel.getByRole('combobox', { name }).selectOption('tick')
  await expect.poll(() => saved('hunter')?.footpath).toMatchObject({ blockSound: 'tick', rewindSound: 'tick' })
  await panel.getByRole('button', { name: '막힐 때 듣기' }).click()
  await panel.getByRole('button', { name: '되감는 동안 듣기' }).click()
  await panel.getByRole('button', { name: '되감는 동안 멈추기' }).click()
  await expect(panel.getByRole('button', { name: '되감는 동안 듣기' })).toBeEnabled()
  await panel.getByRole('combobox', { name: '막힐 때' }).selectOption('')
  await expect.poll(() => saved('hunter')?.footpath?.blockSound).toBeUndefined()
  expect(saved('hunter')?.footpath?.rewindSound).toBe('tick')
})
