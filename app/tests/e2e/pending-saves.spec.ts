import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { launchApp } from '../fixtures/launch'
import { openAssetPictures } from '../fixtures/asset-pictures'
import { MANUAL_AGENTS } from './agents-off'

// W196: closing the app or a screen never drops an edit in silence.

let root = '', game = ''
let app: ElectronApplication, page: Page
const make = (): string => join(game, 'art/make')
const tileSize = (): number => (JSON.parse(readFileSync(join(make(), '_game.json'), 'utf8')) as { tileSize: number }).tileSize

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-pending-saves-'))
  game = join(root, 'game')
  const dir = join(game, 'assets/characters/hunter'), png = new PNG({ width: 84 * 4, height: 84 })
  mkdirSync(dir, { recursive: true })
  for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255
  writeFileSync(join(dir, '공격.png'), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '사냥꾼', role: 'player', motions: { 공격: { frameWidth: 84, frameHeight: 84, frameCount: 4 } } }))
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition(newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'))))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(make(), { recursive: true })
  writeFileSync(join(make(), '_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'fixture', tab: 'skills', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
})
test.afterEach(async () => {
  chmodSync(make(), 0o755)
  await app?.close().catch(() => undefined)
  rmSync(root, { recursive: true, force: true })
})

const openSettings = async () => {
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.getByRole('dialog')
  const tile = settings.getByLabel('한 칸 크기 (px)')
  if (!await tile.isVisible()) await settings.locator('details').filter({ hasText: '한 칸 크기' }).locator('summary').first().click()
  await expect(tile).toHaveValue('32')
  return { settings, tile }
}

test('quitting right after a skill edit saves it', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  const ice = page.locator('.ss-root [data-status="ice"]')
  await expect(ice).toBeVisible()
  const file = join(game, 'assets/skills/slash/skill.json')
  const status = () => (JSON.parse(readFileSync(file, 'utf8')) as SkillFile).combat?.status
  await ice.focus()
  await ice.press('Enter')
  expect(status()).toBeUndefined()
  await app.close()
  expect(status()).toMatchObject({ kind: 'ice' })
})

test('quitting while a number is still being typed saves it', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await openAssetPictures(page, 'hunter')
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  await screen.getByRole('tab', { name: '효과' }).click()
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  const file = join(game, 'assets/characters/hunter/asset-effects.json')
  const saved = (): string => { try { return readFileSync(file, 'utf8') } catch { return '' } }
  await expect.poll(saved).toContain('shake')
  // Its number shows beside the knob the pointer is on; the way over to it is walked, as by hand.
  await screen.getByRole('button', { name: /^좌우 \dpx 떨기$/ }).hover()
  const said = (await screen.getByRole('button', { name: /^떨기 폭 px/ }).boundingBox())!
  await page.mouse.move(said.x + said.width / 2, said.y + said.height / 2, { steps: 30 })
  await page.mouse.down()
  await page.mouse.up()
  const number = screen.getByRole('textbox', { name: '떨기 폭 px' })
  const next = Number(await number.inputValue()) + 1
  const before = saved()
  await number.fill(String(next))
  expect(saved()).toBe(before)
  await app.close()
  const values = Object.values((JSON.parse(saved()) as { targets: Record<string, { values: Record<string, unknown> }[]> }).targets['공격'][0].values)
  expect(values).toContain(next)
})

test('quitting right after a settings edit saves it', async () => {
  const { tile } = await openSettings()
  await tile.fill('48')
  expect(tileSize()).toBe(32)
  await app.close()
  expect(tileSize()).toBe(48)
})

test('settings that did not save keep the window open with why; closing again leaves without saving', async () => {
  const { settings, tile } = await openSettings()
  chmodSync(make(), 0o555)
  await tile.fill('48')
  await settings.getByRole('button', { name: '닫기' }).first().click()
  await expect(settings.getByRole('alert').filter({ hasText: '다시 닫으면' })).toBeVisible()
  await settings.getByRole('button', { name: '닫기' }).first().click()
  await expect(settings).toHaveCount(0)
  chmodSync(make(), 0o755)
  expect(tileSize()).toBe(32)

  const again = await openSettings()
  chmodSync(make(), 0o555)
  await again.tile.fill('40')
  await again.settings.getByRole('button', { name: '닫기' }).first().click()
  await expect(again.settings.getByRole('alert').filter({ hasText: '다시 닫으면' })).toBeVisible()
  chmodSync(make(), 0o755)
  // Changed again: the next close tries to save before it leaves.
  await again.tile.fill('24')
  await again.settings.getByRole('button', { name: '닫기' }).first().click()
  await expect(again.settings).toHaveCount(0)
  expect(tileSize()).toBe(24)
})
