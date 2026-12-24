import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { MANUAL_AGENTS } from './agents-off'

// 게임 화면의 UI 그림과 도트 글꼴 (W209).
const appDir = join(__dirname, '..', '..')
let root: string, game: string, app: ElectronApplication | undefined, page: Page

async function launch(screen: [number, number], layout?: object): Promise<void> {
  root = mkdtempSync(join(tmpdir(), 'wb-game-look-e2e-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), `config_version=5\n\n[application]\nconfig/name="Look"\n\n[display]\nwindow/size/viewport_width=${screen[0]}\nwindow/size/viewport_height=${screen[1]}\n\n[workbench_pixel_screen]\nenabled=true\n${screen[0] > 480 ? 'own_size=true\n' : ''}`)
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, pixelScreen: 'enabled' }))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
  cpSync(join(appDir, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  if (layout) writeFileSync(join(game, 'workbench-screen.json'), JSON.stringify(layout))
  const userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
  const config: AppConfig = { games: [{ id: 'look', path: game, name: 'Look', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'look', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.getByRole('navigation').getByRole('button', { name: '방', exact: true }).click()
  await page.getByRole('button', { name: '게임 화면', exact: true }).click()
  await expect(editor().getByRole('button', { name: '막대 그림 놓기' })).toBeVisible()
}
test.afterEach(async () => {
  await app?.close()
  app = undefined
  rmSync(root, { recursive: true, force: true })
})

const editor = () => page.getByRole('region', { name: '게임 화면', exact: true })
const file = () => join(game, 'workbench-screen.json')
const saved = () => existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {}
const button = (name: string) => editor().getByRole('button', { name, exact: true })
const take = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled', scale: 'css' })
async function drag(card: string, to: () => Promise<[number, number]>, shot?: string): Promise<void> {
  await expect(button(card)).toBeEnabled()
  const box = (await button(card).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 40, { steps: 3 })
  await expect(editor().locator('.gs-zone').first()).toBeVisible()
  if (shot) await take(shot)
  await page.mouse.move(...await to(), { steps: 5 })
  await expect(editor().locator('.gs-zone.over')).toHaveCount(1)
  await page.mouse.up()
}
const zone = (index: number) => async (): Promise<[number, number]> => {
  const box = (await editor().locator('.gs-zone').nth(index).boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}

test('one press turns the game screen to dots, one undo takes it back, and nothing changes before that', async () => {
  await launch([960, 540])
  expect(existsSync(file())).toBe(false)
  await expect(editor()).toContainText('960×540')
  expect(existsSync(join(game, 'assets/ui'))).toBe(false)
  await take('before')
  await button('도트로 바꾸기').click()
  await expect.poll(() => saved().font).toEqual({ id: 'neodgm' })
  expect(saved().ui).toEqual({ health: { set: 'basic', part: 'bar' }, boss: { set: 'basic', part: 'bar' }, minimap: { set: 'basic', part: 'window' },
    talk: { set: 'basic', part: 'dialog' }, end: { set: 'basic', part: 'window' }, again: { set: 'basic', part: 'button' } })
  expect(saved().health).toEqual({ at: { left: 8, top: 8 }, style: 'bar', width: 80 })
  for (const name of ['assets/ui/basic/asset.json', 'assets/ui/basic/window.png', 'assets/fonts/neodgm/neodgm.ttf', 'assets/fonts/neodgm/OFL.txt', 'assets/fonts/neodgm/font.json']) {
    expect(existsSync(join(game, name)), name).toBe(true)
  }
  await expect(editor().locator('.gs-hp-bar .gs-ui')).toBeVisible()
  await expect(button('도트로 바꾸기')).toHaveCount(0)
  for (const [piece, key] of [['보스 막대', 'boss'], ['미니맵', 'minimap'], ['돈', 'coin'], ['피해 숫자', 'damageNumbers']]) {
    await expect(button(`${piece} 놓기`)).toBeEnabled()
    await button(`${piece} 놓기`).press('Enter')
    await expect.poll(() => saved()[key]).toBeTruthy()
  }
  await take('dots-play')

  // A text is as large as a whole number of times its dots.
  await button('피해 숫자').click()
  await button('32px').click()
  await expect.poll(() => saved().font).toEqual({ id: 'neodgm', sizes: { damage: 2 } })
  await take('dots-damage')
  await editor().locator('.gs-card.talk').click()
  await button('대사 글자').click()
  await expect(button('16px')).toHaveAttribute('aria-pressed', 'true')
  await take('dots-talk')
  await editor().locator('.gs-card.end').click()
  await expect(editor().locator('.gs-end-box')).toHaveCount(2)
  await take('dots-end')
  await editor().getByRole('button', { name: /^글꼴/ }).click()
  await expect(editor().getByText('닌텐도 DS').first()).toBeVisible()
  await take('fonts')
  await editor().getByRole('button', { name: '갈무리11' }).click()
  await expect.poll(() => saved().font).toEqual({ id: 'galmuri11' })

  const undo = button('되돌리기')
  while (await undo.isEnabled()) {
    const steps = JSON.stringify(saved())
    await undo.click()
    await expect.poll(() => JSON.stringify(saved())).not.toBe(steps)
    await expect(button('막대 그림 놓기')).toBeEnabled()
  }
  expect(saved()).toEqual({ version: 1 })
  await expect(button('도트로 바꾸기')).toBeVisible()
})

test('parts are dropped where they go, and a bar is pulled to its size', async () => {
  await launch([480, 270], { version: 1, health: { at: { left: 8, top: 8 }, style: 'hearts' } })
  await drag('막대 그림 놓기', zone(0), 'zones')
  await expect.poll(() => saved().ui).toEqual({ health: { set: 'basic', part: 'bar' } })
  expect(saved().health).toEqual({ at: { left: 8, top: 8 }, style: 'bar', width: 80 })
  expect(saved().font).toBeUndefined()
  await button('체력').click()
  for (const [name, dx, dy, field, least] of [['체력 길이', 60, 0, 'width', 81], ['체력 높이', 0, 24, 'height', 15]] as const) {
    const box = (await button(name).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 4 })
    await page.mouse.up()
    await expect.poll(() => saved().health[field]).toBeGreaterThanOrEqual(least)
    await expect(button(name)).toBeEnabled()
  }
  await take('pulled')
  // A button only goes on the end screen, so that comes up by itself.
  await drag('단추 그림 놓기', zone(0))
  await expect.poll(() => saved().ui.again).toEqual({ set: 'basic', part: 'button' })
  await drag('대화 상자 그림 놓기', zone(0))
  await expect.poll(() => saved().ui.end).toEqual({ set: 'basic', part: 'dialog' })
  await take('end-dialog')
  await button('창 빼기').click()
  await expect.poll(() => saved().ui.end).toBeUndefined()
})

test('a small screen where the letters do not fit says so, and keeps the font', async () => {
  await launch([480, 270], { version: 1, health: { at: { left: 8, top: 8 }, style: 'number' }, coin: { at: { left: 8, top: 23 } } })
  await expect(editor().getByRole('note')).toHaveCount(0)
  await button('도트로 바꾸기').click()
  await expect.poll(() => saved().font).toEqual({ id: 'neodgm' })
  await expect(editor().getByRole('note')).toContainText('갈무리11')
  await take('too-big')
  expect(saved().font).toEqual({ id: 'neodgm' })
  await editor().getByRole('button', { name: /^글꼴/ }).click()
  await editor().getByRole('button', { name: '갈무리11' }).click()
  await expect.poll(() => saved().font).toEqual({ id: 'galmuri11' })
  await expect(editor().getByRole('note')).toHaveCount(0)
})
