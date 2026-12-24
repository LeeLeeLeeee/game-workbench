import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { FightRecord } from '../../src/shared/fightRecord'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'
import { launchApp } from '../fixtures/launch'
import { captureDir } from '../fixtures/test-run'

// 싸움 기록과 전후 비교(W203): recorded in 맵에서 싸워 보기 and played again against the values now.

const SHOTS = join(captureDir('WB_SHOTS', 'captures', join(__dirname, '../..')), 'fight-records')
let root = '', game = ''
let app: ElectronApplication, page: Page
const skillFile = (): SkillFile => JSON.parse(readFileSync(join(game, 'assets/skills/slash/skill.json'), 'utf8')) as SkillFile
const manifest = (): { motions: Record<string, { hand?: MotionHand }>; note: string } => JSON.parse(readFileSync(join(game, 'assets/characters/hunter/asset.json'), 'utf8'))
const handAt = (cut: number): number[] | undefined => manifest().motions.공격.hand?.frames[cut]?.at
const map = (): Locator => page.locator('.sk-map-view')
const button = (name: string | RegExp): Locator => map().getByRole('button', { name })
const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(SHOTS, `${name}.png`), scale: 'css' })
const size = (width: number, height: number): Promise<void> => app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s.width, s.height), { width, height })

async function pull(from: Locator, dx: number, dy: number): Promise<void> {
  const box = (await from.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2)
  await page.mouse.move(x + dx, y + dy)
  await page.mouse.up()
}
async function launch(): Promise<void> {
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await size(1280, 860)
}
async function openMap(): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  await page.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await expect(button('직접 조작해 기록하기')).toBeVisible()
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-fight-records-'))
  game = join(root, 'game')
  mkdirSync(SHOTS, { recursive: true })
  const frames = Array.from({ length: 4 }, () => ({ at: [60, 40] as [number, number], pose: 'held' as const, layer: 'front' as const }))
  for (const [name, title, role] of [['hunter', '사냥꾼', 'player'], ['spear', '창병', 'enemy']]) {
    const dir = join(game, 'assets/characters', name)
    mkdirSync(dir, { recursive: true })
    const motions = Object.fromEntries(['대기', '공격'].map((motion) => {
      const png = new PNG({ width: 84 * 4, height: 84 })
      for (let frame = 0; frame < 4; frame++) for (let y = 0; y < 84; y++) for (let x = 28; x < 56; x++) png.data.set([200, 90 + frame * 20, 60, 255], (y * png.width + frame * 84 + x) * 4)
      writeFileSync(join(dir, `${motion}.png`), PNG.sync.write(png))
      return [motion, { frameWidth: 84, frameHeight: 84, frameCount: 4, durations: [100, 100, 100, 100], loop: motion === '대기', ...(name === 'hunter' && { hand: { version: 1, source: 'marked', frames } }) }]
    }))
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: title, role, ...(name === 'hunter' && { gameScale: 0.5 }), swapWeapon: name === 'hunter', note: '남아야 하는 값', motions }))
  }
  const dir = join(game, 'assets/characters/pick'), png = new PNG({ width: 64, height: 16 })
  mkdirSync(dir)
  const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) => {
    for (let y = 2; y < 6; y++) for (let x = 2; x < 14; x++) png.data.set([90, 220, 230, 255], (y * png.width + cell * 16 + x) * 4)
    return [pose, { cell, grip: [3, 4], tip: [13, 4], angle: WEAPON_POSE_ANGLES[pose] }]
  }))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '곡괭이' }))
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 16, poseSet: { version: 1, sheet: 'pick.poses.png', poses, madeFor: 'pick' } }))
  writeFileSync(join(dir, 'pick.poses.png'), PNG.sync.write(png))
  for (const [id, name] of [['slash', '베기'], ['chop', '찍기']]) {
    mkdirSync(join(game, 'assets/skills', id), { recursive: true })
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify(skillDefinition(newSkill(id, name, 'hunter', '공격', 4, 1, 'melee'))))
  }
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
  await launch()
  expect(await page.evaluate(() => window.wb.saveEquipment('fixture', 'hunter', 'pick'))).toEqual({ ok: true })
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('싸움을 기록해 저장하고, 다시 켠 뒤 무기 자리와 닿는 거리와 피해를 고쳐 전과 견준다', async () => {
  await openMap()
  // Without a recorded fight the tab is as it was, with the button to record.
  await expect(map().locator('.fight-bar, .fight-under')).toHaveCount(0)
  await button('직접 조작해 기록하기').click()
  await page.keyboard.down('d')
  await page.waitForTimeout(250)
  await page.keyboard.up('d')
  await page.keyboard.down(' ')
  await page.waitForTimeout(1400)
  await page.keyboard.up(' ')
  await button('조작 끝내기').click()
  await expect(map().getByText('저장하지 않으면 이 화면을 떠날 때 사라집니다')).toBeVisible()
  expect(existsSync(join(game, 'gym/fights'))).toBe(false)
  await map().getByLabel('싸움 이름').fill('창병과 한 판')
  await button('저장').click()
  await expect(button(/^창병과 한 판 · /)).toHaveAttribute('aria-pressed', 'true')
  const record = JSON.parse(readFileSync(join(game, 'gym/fights/창병과 한 판.json'), 'utf8')) as FightRecord
  expect(record.scene.arena.inputs.some(({ dx }) => dx > 0)).toBe(true)
  expect(record.hits.length).toBeGreaterThan(0)
  expect(record.values.attacker.motions.공격.hand?.frames[1]?.at).toEqual([60, 40])
  expect(Object.keys(record.pictures)).toContain('assets/characters/pick/pick.poses.png')

  await app.close()
  await launch()
  await openMap()
  await button(/^창병과 한 판 · /).click()
  await expect(button('달라진 곳이 없습니다')).toBeDisabled()
  await expect(map().getByLabel('공격·피격 범위 보기')).not.toBeChecked()

  // The weapon alone: no number changes, so the pictures say where.
  const cast = map().locator('.fight-lane[data-side=now] .fight-cast').first()
  const box = (await cast.boundingBox())!
  await page.mouse.click(box.x + 4, box.y + box.height / 2)
  await expect(button(/^무기 자리 · 1번 컷/)).toBeVisible()
  await expect(map().getByText(/‘공격’ 동작 1번 컷에 저장됩니다 · 같은 동작을 쓰는 스킬도 함께 바뀝니다: 찍기/)).toBeVisible()
  // One pixel of the weapon is enough, at the size the game draws the attacker: half here.
  await button(/^무기 자리/).press('ArrowUp')
  await expect.poll(() => handAt(0)).toEqual([60, 39])
  await expect(map().getByText('그림만 달라졌습니다')).toBeVisible()
  await page.keyboard.press('Meta+z')
  await expect.poll(() => handAt(0)).toEqual([60, 40])
  await expect(button('달라진 곳이 없습니다')).toBeVisible()
  // Dragged, the weapon follows the pointer: by its own pixels, at the size it is drawn.
  const grip = map().locator('.fight-lead'), was = (await grip.boundingBox())!.y
  await pull(button(/^무기 자리/), 0, -24)
  await expect.poll(async () => Math.abs((await grip.boundingBox())!.y - was + 24)).toBeLessThan(4)
  await expect(map().getByText('그림만 달라졌습니다')).toBeVisible()
  await expect.poll(() => handAt(0)?.[1]).toBeLessThan(40)
  expect(handAt(1)).toEqual([60, 40])
  expect(manifest().note).toBe('남아야 하는 값')
  await map().getByLabel('맵 전투 시점').fill('0')
  await button('처음 달라진 컷으로').click()
  await expect(button(/^무기 자리 · 1번 컷/)).toBeVisible()
  await shot('hand-over')
  await button('나란히').click()
  await expect(map().getByText(/^전 · .*기록할 때$/)).toBeVisible()
  await shot('hand-side')
  await page.keyboard.press('Meta+z')
  await expect.poll(() => handAt(0)).toEqual([60, 40])
  await expect(button('달라진 곳이 없습니다')).toBeVisible()
  await button('다시 하기').click()
  await expect.poll(() => handAt(0)?.[1]).toBeLessThan(40)
  await button('되돌리기').click()
  await expect.poll(() => handAt(0)).toEqual([60, 40])

  await button('겹쳐 보기').click()
  const before = skillFile(), reach = (skill: SkillFile): number => { const { x, width } = skill.hitboxes![0].box; return x + width }
  await pull(button(/^닿는 거리/), 40, 0)
  await expect.poll(() => reach(skillFile())).toBeGreaterThan(reach(before))
  await expect(map().getByText(new RegExp(`닿는 거리 ${reach(before)} → ${reach(skillFile())}px`))).toBeVisible()
  await button('피해 늘리기').click()
  await expect.poll(() => skillFile().damage).toBe(before.damage + 1)
  await expect(map().locator('.fight-sum')).toContainText('(+')
  await shot('values-1280')
  await size(900, 700)
  await shot('values-900')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await button('되돌리기').click()
  await button('되돌리기').click()
  await expect.poll(() => skillFile()).toEqual(before)
  await expect(button('달라진 곳이 없습니다')).toBeVisible()
  // Another character plays the skill now: the past side keeps the one it was recorded with.
  const blue = (): Promise<number> => map().getByLabel('기록할 때의 화면').evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] === 90 && data[i + 1] === 220 && data[i + 2] === 230) count++
    return count
  })
  await button('나란히').click()
  await expect.poll(blue).toBeGreaterThan(0)
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify({ ...skillFile(), character: 'spear' }))
  await expect(button('달라진 곳이 없습니다')).toHaveCount(0)
  await expect(map().getByText('들고 있는 무기')).toHaveCount(0)
  // Another character starts the inside of the skill screen over, so 겹쳐 보기 is back.
  await button('나란히').click()
  // The stage may be taller now and so closer: the same weapon, by its own pixels (12 × 4).
  await expect.poll(async () => Math.sqrt(await blue() / 48) % 0.5).toBe(0)
  expect(await blue()).toBeGreaterThan(0)
  await button('기본 장면').click()
  await expect(map().locator('.fight-under')).toHaveCount(0)
  await expect(button(/ 지우기$/)).toHaveCount(0)

  // Deleting moves the file to the Mac trash (kept in the fixture here); put back, the fight is there again.
  const file = join(game, 'gym/fights/창병과 한 판.json'), trashed = join(root, 'trashed.json')
  await app.evaluate(({ shell }, to) => { shell.trashItem = async (path: string) => process.getBuiltinModule('fs').renameSync(path, to) }, trashed)
  await button(/^창병과 한 판 · /).click()
  await button('창병과 한 판 지우기').click()
  await expect(map().locator('.fight-bar, .fight-under')).toHaveCount(0)
  expect(existsSync(file)).toBe(false)
  renameSync(trashed, file)
  await expect(button(/^창병과 한 판 · /)).toBeVisible()
})
