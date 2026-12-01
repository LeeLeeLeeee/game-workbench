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
  await expect(card).toContainText('몸 높이로 그린 상자입니다(상자 1)')
  await expect(card).toContainText('동굴 박쥐의 맞는 범위가 몸 높이로 그려져 있습니다')
  await card.getByRole('button', { name: '발밑으로 옮기기' }).first().click()
  await expect(card).toContainText('x 8 y -14 폭 24 높이 28')
  await expect(card).not.toContainText('몸 높이로 그린 상자입니다')
  // The skill saves by itself, with the box at the feet.
  await expect.poll(() => skillFile().hitboxes?.[0].box).toEqual({ x: 8, y: -14, width: 24, height: 28 })
  await expect(line).toContainText('처음 닿는 그림')

  // The hurt box waits for 저장 (it is the character's file, used by every skill that hits the bat).
  await card.getByRole('button', { name: '발밑으로 옮기기' }).click()
  await expect(card).not.toContainText('맞는 범위가 몸 높이로')
  await expect(card).toContainText('16×16 · 저장 전')
  await card.getByRole('button', { name: '저장', exact: true }).click()
  await expect(card).toContainText('맞는 범위 저장함')
  const saved = batMotions()
  const changed = Object.values(saved).filter((motion) => motion.hurtboxes?.[0].box.width === 16)
  expect(changed).toHaveLength(1)
  expect(changed[0].hurtboxes?.[0].box).toEqual({ x: -8, y: -8, width: 16, height: 16 })
  await expect(line).toContainText('처음 닿는 그림')
  await capture('w8-H1-range-after.png')
})
