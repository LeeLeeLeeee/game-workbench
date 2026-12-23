import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { openAssetPictures } from '../fixtures/asset-pictures'
import { MANUAL_AGENTS } from './agents-off'

// W196: a read or save that fails is said on its screen, and what was read before stays.

const APP_DIR = join(__dirname, '..', '..')
const WHY = '시험용 실패'
let root = '', game = ''
let app: ElectronApplication, page: Page

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-read-failures-'))
  game = join(root, 'game')
  const example = join(APP_DIR, '../examples/pixel-knights')
  cpSync(example, game, { recursive: true, filter: (path) => !['.godot', '.workbench'].some((dir) => path.startsWith(join(example, dir))) })
  cpSync(join(APP_DIR, '../godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
  const dir = join(game, 'assets/characters/hunter'), png = new PNG({ width: 84 * 4, height: 84 })
  mkdirSync(dir, { recursive: true })
  for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255
  writeFileSync(join(dir, '공격.png'), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '사냥꾼', role: 'player', motions: { 공격: { frameWidth: 84, frameHeight: 84, frameCount: 4 } } }))
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition(newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'))))
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'fixture', tab: 'assets', item: null } }))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: join(root, 'user') } })
  page = await app.firstWindow()
  await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible()
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

const menu = (name: string) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true }).click()
const fail = (channel: string) => app.evaluate(({ ipcMain }, [name, why]) => {
  ipcMain.removeHandler(name)
  ipcMain.handle(name, () => { throw new Error(why) })
}, [channel, WHY])
const touchSkill = (name: string): void => {
  const file = join(game, 'assets/skills/slash/skill.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')) as object, name }))
}

test('a failed skill list keeps the open skill and the list read before, and says why', async () => {
  await menu('스킬·이펙트')
  await page.getByRole('button', { name: /베기/ }).first().click()
  await expect(page.locator('.ss-root')).toBeVisible()
  await fail(IPC.listPlayAssets)
  touchSkill('다른 이름')
  await page.waitForTimeout(1500)
  await expect(page.locator('.ss-root')).toBeVisible()
  await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  await expect(page.getByRole('button', { name: /베기/ }).first()).toBeVisible()
  await expect(page.getByText(WHY).first()).toBeVisible()
})

test('a character stage says why its skills could not be read', async () => {
  await fail(IPC.listPlayAssets)
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:hunter"]').click()
  await expect(page.getByRole('alert').filter({ hasText: WHY })).toBeVisible()
})

test('a check scene that could not be read says why instead of loading for ever', async () => {
  await menu('검사')
  const screen = page.getByRole('region', { name: '검사', exact: true })
  const scenes = page.getByRole('region', { name: '검사 장면 목록' })
  await expect(scenes).toBeVisible()
  await fail(IPC.getGymItem)
  await scenes.locator('.logic-row').last().click()
  await expect(page.getByRole('alert').filter({ hasText: WHY })).toBeVisible()
  await expect(screen.getByText('불러오는 중')).toHaveCount(0)
})

test('a playback speed that did not save goes back to the saved one and says why', async () => {
  await openAssetPictures(page, 'hunter')
  const fps = page.getByLabel('FPS')
  await expect(fps).toHaveValue('12')
  await fail(IPC.setFps)
  await fps.fill('20')
  await expect(page.getByRole('alert').filter({ hasText: WHY })).toBeVisible()
  await expect(fps).toHaveValue('12')
})
