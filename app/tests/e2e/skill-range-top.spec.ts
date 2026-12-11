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
  // Two boxes, A over frames 4-6 and B on frame 4 only, for a round trip that narrows the active frames (close check 2).
  const pairBase = newSkill('pair', '두 상자 휘두르기', 'lava_shaman', 'attack', 8, 4, 'melee', 'top')
  const pair = { ...pairBase, activeStart: 3, activeEnd: 5, hitFrame: 4, hitbox: { x: 0, y: -14, width: 40, height: 28 },
    hitboxes: [{ id: 'a', from: 3, to: 5, group: 1, box: { x: 0, y: -14, width: 40, height: 28 } }, { id: 'b', from: 3, to: 3, group: 1, box: { x: 8, y: -8, width: 16, height: 16 } }] }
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
/** WB_CAPS=<folder> keeps pictures of the stage for the step's note. */
const capture = async (name: string): Promise<void> => {
  if (process.env.WB_CAPS) await sheet().locator('.sk-view.sk-range').screenshot({ path: join(process.env.WB_CAPS, name) })
}

test('a quarter-view projectile shows its judged radius on the floor in both views', async () => {
  // Record the Canvas2D call's world radius. The editor scales its coordinates, while the stage scales its context.
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype
    const original = proto.arc
    proto.arc = function (x, y, radius, start, end, counterclockwise) {
      const label = this.canvas.getAttribute('aria-label') ?? ''
      if (label.includes('연출 미리보기') || label.includes('공격 범위 편집 무대')) {
        const bar = this.canvas.closest('.fx-stage-card')?.querySelector('.fx-stage-bar')
        const scale = label.includes('공격 범위 편집 무대') ? Number(bar?.textContent?.match(/([\d.]+)배/)?.[1]) : 1
        this.canvas.dataset.drawnRadius = (radius / scale).toFixed(2)
      }
      original.call(this, x, y, radius, start, end, counterclockwise)
    }
    window.addEventListener('wb-test-restore-arc', () => { proto.arc = original }, { once: true })
  })
  try {
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
    await page.getByRole('button', { name: /용암 탄/ }).first().click()
    const stage = sheet().getByRole('img', { name: /연출 미리보기/ })
    await expect(sheet().locator('.fx-miss-tag')).toHaveText('반경 6px 안의 피격자가 맞음')
    await expect(stage).toHaveAttribute('data-drawn-radius', '6.00')
    const background = (element: Element): number[] => Array.from((element as HTMLCanvasElement).getContext('2d')!.getImageData(2, 2, 1, 1).data)
    await expect.poll(() => stage.evaluate(background)).toEqual([26, 32, 42, 255])

    await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
    const range = sheet().getByRole('img', { name: /공격 범위 편집 무대/ })
    await expect(sheet().locator('.sk-range-line')).toHaveText('반경 6px 안의 피격자가 맞음 · 피격자 거리 16px')
    await expect(range).toHaveAttribute('data-drawn-radius', '6.00')
    await expect.poll(() => range.evaluate(background)).toEqual([26, 32, 42, 255])
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('wb-test-restore-arc')))
  }
})

test('a projectile’s card still offers to move and save the target’s hurt box (W8-H1 review P2-4)', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암 탄/ }).first().click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  const card = sheet().getByRole('region', { name: '공격 물체' })
  await expect(card).toContainText('공격 물체의 원으로 맞힙니다')
  await expect(card).toContainText('동굴 박쥐의 맞는 범위가 무대에서 통째로 발밑 줄 아래쪽에 그려집니다')
  await card.getByRole('button', { name: '발밑으로 옮기기' }).click()
  await expect(card).toContainText('16×16 · 저장 전')
  await card.getByRole('button', { name: '되돌리기' }).click()
  await expect(card).toContainText('맞는 범위가 무대에서 통째로 발밑 줄 아래쪽에')
})

test('a box drawn by hand comes back after the skill was saved as a projectile and made a melee again (close check P1-2)', async () => {
  const file = (): SkillFile => read<SkillFile>(join(game, 'assets/skills/swing/skill.json'))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /지팡이 휘두르기/ }).first().click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 공격 방식').selectOption('projectile')
  await expect(sheet()).toContainText('공격 상자 1개는')
  await expect.poll(() => file().hitboxes).toEqual([])
  await values.getByLabel('스킬 공격 방식').selectOption('melee')
  await expect.poll(() => file().hitboxes?.[0]?.box).toEqual({ x: 40, y: -36, width: 60, height: 12 })
  // The notice says what happened now, not that the box will go (close check 2 P2-2).
  await expect(sheet()).toContainText('공격 상자 1개를 되살렸습니다')
  await expect(sheet()).not.toContainText('파일에서 빠집니다')
})

test('a kept box the narrowed active frames no longer hold is named, and why (close check 2)', async () => {
  const file = (): SkillFile => read<SkillFile>(join(game, 'assets/skills/pair/skill.json'))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /두 상자 휘두르기/ }).first().click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 공격 방식').selectOption('projectile')
  await expect.poll(() => file().hitboxes).toEqual([])
  await values.getByRole('button', { name: /^발동/ }).click()
  await values.getByLabel('발동 끝').selectOption('4')
  await expect.poll(() => file().activeEnd).toBe(4)
  await values.getByLabel('스킬 공격 방식').selectOption('melee')
  await expect(sheet()).toContainText('공격 상자 1개를 되살렸습니다 · 상자 1(4~6번)은 지금 판정 구간(4~5번)을 벗어나 되살리지 못했습니다')
  await expect.poll(() => file().hitboxes?.map((b) => b.id)).toEqual(['b'])
})

test('a quarter-view skill screen puts body-height boxes on the floor at the feet', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /발 구르기/ }).first().click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(sheet().getByRole('img', { name: /공격 범위 편집 무대/ })).toBeVisible()
  await expect(sheet().getByText('위보기 · 발밑 바닥 자리, 화면 아래가 겨눈 쪽 오른편')).toBeVisible()
  // The game judges on the floor: the body-height box never meets the bat's body-height box turned round.
  const line = sheet().locator('.sk-range-line')
  await expect(line).toContainText('닿지 않습니다')
  await capture('w8-H1-range-before.png')

  const card = sheet().getByRole('region', { name: '공격 범위' })
  await expect(card).toContainText('상자 1이 통째로 발밑 줄 위쪽에 있습니다')
  await expect(card).toContainText('동굴 박쥐의 맞는 범위가 무대에서 통째로 발밑 줄 아래쪽에 그려집니다')
  await card.getByRole('button', { name: '발밑으로 옮기기' }).first().click()
  await expect(card).toContainText('x 8 y -14 폭 24 높이 28')
  await expect(card).not.toContainText('상자 1이 통째로')
  // The skill saves by itself, with the box at the feet.
  await expect.poll(() => skillFile().hitboxes?.[0].box).toEqual({ x: 8, y: -14, width: 24, height: 28 })
  await expect(line).toContainText('처음 닿는 그림')

  // The hurt box waits for 저장 (it is the character's file, used by every skill that hits the bat).
  await card.getByRole('button', { name: '발밑으로 옮기기' }).click()
  await expect(card).not.toContainText('맞는 범위가 무대에서 통째로')
  await expect(card).toContainText('16×16 · 저장 전')
  // Drag the bat's box 4px down the screen. The bat faces back, so from above its box is turned round: down on screen is
  // a smaller y in its own terms (W8-H1 review P3-1). Its feet are at stage (74, 78): the attacker's feet at 12 + 72 ÷ 2,
  // 26px apart; the bat's 72px picture over the feet line.
  await sheet().getByRole('group', { name: '도구' }).getByRole('button', { name: '맞는 범위', exact: true }).click()
  const stage = sheet().getByRole('img', { name: /공격 범위 편집 무대/ })
  const scale = Number((await sheet().locator('.fx-stage-bar').textContent())?.match(/([\d.]+)배/)?.[1])
  const at = await stage.boundingBox()
  if (!at || !scale) throw new Error('stage not laid out')
  await page.mouse.move(at.x + 74 * scale, at.y + 78 * scale)
  await page.mouse.down()
  await page.mouse.move(at.x + 74 * scale, at.y + 82 * scale, { steps: 4 })
  await page.mouse.up()
  await card.getByRole('button', { name: '저장', exact: true }).click()
  await expect(card).toContainText('맞는 범위 저장함')
  const saved = batMotions()
  const changed = Object.values(saved).filter((motion) => motion.hurtboxes?.[0].box.width === 16)
  expect(changed).toHaveLength(1)
  expect(changed[0].hurtboxes?.[0].box).toEqual({ x: -8, y: -12, width: 16, height: 16 })
  await expect(line).toContainText('처음 닿는 그림')
  await capture('w8-H1-range-after.png')
  await expect(line).toContainText('동굴 박쥐(26px)에 처음 닿는 그림')

  const views = sheet().getByRole('group', { name: '보기' })
  await views.getByRole('button', { name: '앱에서 미리 보기' }).click()
  await sheet().getByRole('group', { name: '무대 아래 탭' }).getByRole('button', { name: '조건 바꿔 돌리기' }).click()
  const sweep = sheet().getByRole('region', { name: '조건 바꿔 돌리기' })
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await sweep.getByRole('button', { name: /^거리 96px · HP 30 · 빗나감/ }).click()
  await views.getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(line).toContainText('동굴 박쥐(96px)에 닿지 않습니다')
})
