import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'

// W8-H1: in a top (quarter) view game the skill screen draws attack and hurt boxes as floor footprints at the feet,
// says when a box was drawn at body height (G-012, G-014) and moves it to the feet with one button; the skill saves by
// itself and the hurt box after 저장. Example characters are copied, never written.
const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const BODY_HURT = { x: -12, y: -31, width: 24, height: 30 }
let root = ''
let game = ''
let app: ElectronApplication
let page: Page
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const skillFile = (): SkillFile => read<SkillFile>(join(game, 'assets/skills/stomp/skill.json'))
type Motions = Record<string, { frameCount: number; hurtboxes?: { id: string; from: number; to: number; box: typeof BODY_HURT }[] }>
const batMotions = (): Motions => read<{ motions: Motions }>(join(game, 'assets/characters/bat_cave/asset.json')).motions

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-range-top-'))
  game = join(root, 'game')
  for (const name of ['lava_shaman', 'bat_cave']) cpSync(join(SOURCE, 'assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
  // The bat's every motion has the hurt box the side picture saved before (body height).
  const bat = join(game, 'assets/characters/bat_cave/asset.json')
  const asset = read<{ motions: Motions }>(bat)
  for (const motion of Object.values(asset.motions)) motion.hurtboxes = [{ id: 'body', from: 0, to: motion.frameCount - 1, box: BODY_HURT }]
  writeFileSync(bat, JSON.stringify(asset))
  // A melee skill made before W8: its box at body height, the side default.
  const stomp = { ...newSkill('stomp', '발 구르기', 'lava_shaman', 'attack', 8, 4, 'melee'), id: 'stomp' }
  expect(stomp.hitboxes?.[0].box).toEqual({ x: 8, y: -40, width: 24, height: 28 })
  mkdirSync(join(game, 'assets/skills/stomp'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/stomp/skill.json'), JSON.stringify(skillDefinition(stomp)))
  // A melee with a box drawn by hand, for the projectile round trip (W8-H1 close check P1-2).
  const swingBase = newSkill('swing', '지팡이 휘두르기', 'lava_shaman', 'attack', 8, 4, 'melee', 'top')
  const drawn = { x: 40, y: -36, width: 60, height: 12 }
  const swing = { ...swingBase, hitbox: drawn, hitboxes: swingBase.hitboxes?.map((b) => ({ ...b, box: drawn })) }
  mkdirSync(join(game, 'assets/skills/swing'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/swing/skill.json'), JSON.stringify(skillDefinition(swing)))
  // Two boxes, A over frames 4-6 and B on frame 6 only, for a round trip that moves the shot (close check 2).
  const pairBase = newSkill('pair', '두 상자 휘두르기', 'lava_shaman', 'attack', 8, 4, 'melee', 'top')
  const pair = { ...pairBase, activeStart: 3, activeEnd: 5, hitFrame: 4, hitbox: { x: 0, y: -14, width: 40, height: 28 },
    hitboxes: [{ id: 'a', from: 3, to: 5, group: 1, box: { x: 0, y: -14, width: 40, height: 28 } }, { id: 'b', from: 5, to: 5, group: 1, box: { x: 8, y: -8, width: 16, height: 16 } }] }
  mkdirSync(join(game, 'assets/skills/pair'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/pair/skill.json'), JSON.stringify(skillDefinition(pair)))
  // A projectile at the same bat: no attack boxes, but the bat's hurt box is edited and saved from its card too.
  const bolt = newSkill('bolt', '용암 탄', 'lava_shaman', 'attack', 8, 4, 'projectile', 'top')
  mkdirSync(join(game, 'assets/skills/bolt'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/bolt/skill.json'), JSON.stringify(skillDefinition(bolt)))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view: 'top', defaultFps: 10 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'quarter', path: game, name: 'Quarter', godotPath: null }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, autoContinue: false, notify: false }, last: { gameId: 'quarter', tab: 'skills', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

const sheet = (): Locator => page.getByRole('region', { name: '스킬 화면' })
const timeline = (): Locator => sheet().getByRole('region', { name: '시간줄' })
const open = async (name: RegExp): Promise<void> => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name }).first().click()
  await expect(sheet().locator('.ss-stage')).toBeVisible()
}
const pickWay = (name: string): Promise<void> => sheet().getByRole('group', { name: '공격 방식' }).getByRole('button', { name }).click()
/** The target's hurt boxes are changed from the target itself. */
const openHurt = async (): Promise<Locator> => {
  await sheet().getByRole('button', { name: /^맞는 쪽 / }).press('Enter')
  await sheet().getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: '맞는 범위' }).click()
  return sheet().getByRole('group', { name: '맞는 범위 저장' })
}
/** The stage's zoom: a ground circle 6px round is 12 game pixels wide on it. */
const px = (locator: Locator): Promise<{ left: number; top: number; width: number; height: number }> => locator.evaluate((node: HTMLElement) => ({ left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight }))
/** WB_CAPS=<folder> keeps pictures of the stage for the step's note. */
const capture = async (name: string): Promise<void> => {
  if (process.env.WB_CAPS) await sheet().locator('.ss-stage').screenshot({ path: join(process.env.WB_CAPS, name) })
}

test('a quarter-view projectile is as large on the stage as the game judges it, and hits there', async () => {
  await open(/용암 탄/)
  await expect(sheet().locator('.ss-said')).toHaveText(/ · \d+번 컷에 맞음$/)
  const ball = sheet().getByRole('button', { name: '탄 크기와 그림' })
  const before = await px(ball)
  // One more pixel of radius is two more across, at the stage's whole zoom.
  await ball.press('ArrowRight')
  await expect.poll(() => read<SkillFile>(join(game, 'assets/skills/bolt/skill.json')).combat?.delivery).toMatchObject({ radius: 7 })
  const zoom = ((await px(ball)).width - before.width) / 2
  expect(zoom).toBeGreaterThanOrEqual(1)
  expect(before.width).toBe(12 * zoom)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => read<SkillFile>(join(game, 'assets/skills/bolt/skill.json')).combat?.delivery).toMatchObject({ radius: 6 })
})

test('a projectile still offers to move and save the target’s hurt box (W8-H1 review P2-4)', async () => {
  await open(/용암 탄/)
  const ask = await openHurt()
  await expect(ask).toContainText('동굴 박쥐의 맞는 범위를 끌어서 고칩니다')
  const before = await px(sheet().getByRole('button', { name: '맞는 범위', exact: true }))
  await ask.getByRole('button', { name: '발밑으로 옮기기' }).click()
  await expect(ask).toContainText('등록 캐릭터 파일을 고침')
  await expect(ask).toContainText('동굴 박쥐을 맞히는 모든 스킬에 쓰임')
  expect((await px(sheet().getByRole('button', { name: '맞는 범위', exact: true }))).width).toBeCloseTo(before.width * 16 / 24, 0)
  await ask.getByRole('button', { name: '되돌리기' }).click()
  await expect(ask).toHaveCount(0)
  expect(Object.values(batMotions()).every((motion) => motion.hurtboxes?.[0].box.width === 24)).toBe(true)
})

test('a box drawn by hand comes back after the skill was saved as a projectile and made a melee again (close check P1-2)', async () => {
  const file = (): SkillFile => read<SkillFile>(join(game, 'assets/skills/swing/skill.json'))
  await open(/지팡이 휘두르기/)
  await pickWay('쏘기')
  await expect(sheet()).toContainText('공격 범위 1개는')
  await expect.poll(() => file().hitboxes).toEqual([])
  await pickWay('때리기')
  await expect.poll(() => file().hitboxes?.[0]?.box).toEqual({ x: 40, y: -36, width: 60, height: 12 })
  // The notice says what happened now, not that the box will go (close check 2 P2-2).
  await expect(sheet()).toContainText('공격 범위 1개 되살림')
  await expect(sheet()).not.toContainText('저장하면 빠짐')
})

test('a kept box that begins before the shot was moved to is named, and why (close check 2)', async () => {
  const file = (): SkillFile => read<SkillFile>(join(game, 'assets/skills/pair/skill.json'))
  await open(/두 상자 휘두르기/)
  await pickWay('쏘기')
  await expect.poll(() => file().hitboxes).toEqual([])
  await timeline().locator('[data-shot="0"]').press('ArrowRight')
  await expect.poll(() => file().activeStart).toBe(4)
  await pickWay('때리기')
  await expect(sheet()).toContainText('공격 범위 1개 되살림 · 상자 1(4~6번)은 판정 구간(5~6번) 밖이라 못 되살림')
  await expect.poll(() => file().hitboxes?.map((b) => b.id)).toEqual(['b'])
})

test('a quarter-view skill screen puts body-height boxes on the floor at the feet', async () => {
  await open(/발 구르기/)
  // The game judges on the floor: the body-height box never meets the bat's body-height box turned round.
  const said = sheet().locator('.ss-said')
  await expect(said).toContainText('안 닿음')
  await capture('w8-H1-range-before.png')
  await expect(sheet().getByText('때리는 상자가 몸 높이에 있음 · 이 게임은 발밑으로 판정')).toBeVisible()
  await sheet().getByRole('button', { name: '발밑으로 옮기기' }).click()
  // The skill saves by itself, with the box at the feet.
  await expect.poll(() => skillFile().hitboxes?.[0].box).toEqual({ x: 8, y: -14, width: 24, height: 28 })
  await expect(sheet().getByText('때리는 상자가 몸 높이에 있음')).toHaveCount(0)

  // The hurt box waits for 저장 (it is the character's file, used by every skill that hits the bat).
  const ask = await openHurt()
  await ask.getByRole('button', { name: '발밑으로 옮기기' }).click()
  await expect(ask.getByRole('button', { name: '발밑으로 옮기기' })).toHaveCount(0)
  const hurt = sheet().getByRole('button', { name: '맞는 범위', exact: true })
  const zoom = (await px(hurt)).width / 16
  // Drag the bat's box 4px down the screen. The bat faces back, so from above its box is turned round: down on screen is
  // a smaller y in its own terms (W8-H1 review P3-1).
  const at = (await hurt.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 + 4 * zoom, { steps: 4 })
  await page.mouse.up()
  expect(Object.values(batMotions()).every((motion) => motion.hurtboxes?.[0].box.width === 24)).toBe(true)
  await ask.getByRole('button', { name: '저장', exact: true }).click()
  await expect(ask).toHaveCount(0)
  const changed = Object.values(batMotions()).filter((motion) => motion.hurtboxes?.[0].box.width === 16)
  expect(changed).toHaveLength(1)
  expect(changed[0].hurtboxes?.[0].box).toEqual({ x: -8, y: -12, width: 16, height: 16 })
  await expect(said).toHaveText(/ · \d+번 컷에 맞음$/)
  await capture('w8-H1-range-after.png')

  await timeline().getByRole('group', { name: '아래 보기' }).getByRole('button', { name: '조건 바꿔 돌리기' }).click()
  const sweep = sheet().getByRole('region', { name: '조건 바꿔 돌리기' })
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await sweep.getByRole('button', { name: /^거리 96px · HP 30 · 빗나감/ }).click()
  await expect(said).toHaveText('6칸 거리 · 안 닿음')
})
