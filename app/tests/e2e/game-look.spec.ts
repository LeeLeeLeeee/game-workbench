import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { MANUAL_AGENTS } from './agents-off'

// 게임 화면의 UI 그림과 도트 글꼴 (W209).
const appDir = join(__dirname, '..', '..')
let root: string, game: string, app: ElectronApplication | undefined, page: Page

async function launch(screen: [number, number], layout?: object, fromLibrary = false, oldAddon = false, smooth: boolean | 'stretch' = false): Promise<void> {
  root = mkdtempSync(join(tmpdir(), 'wb-game-look-e2e-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), `config_version=5\n\n[application]\nconfig/name="Look"\n\n[display]\nwindow/size/viewport_width=${screen[0]}\nwindow/size/viewport_height=${screen[1]}\n\n[workbench_pixel_screen]\nenabled=true\n${screen[0] > 480 ? 'own_size=true\n' : ''}`)
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, pixelScreen: 'enabled' }))
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
  cpSync(join(appDir, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  if (oldAddon) rmSync(join(game, 'addons/workbench_play/screen_menu.gd'))
  if (layout) writeFileSync(join(game, 'workbench-screen.json'), JSON.stringify(layout))
  if (smooth) {
    const dir = join(game, 'assets/ui/sea')
    cpSync(join(appDir, 'resources/ui/basic'), dir, { recursive: true })
    const raw = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
    if (smooth === 'stretch') raw.parts.window.stretch = true
    raw.parts.heart = { full: { file: 'full.png' }, empty: { file: 'empty.png' } }
    for (const file of ['full.png', 'empty.png']) writeFileSync(join(dir, file), PNG.sync.write(new PNG({ width: 56, height: 56, fill: true })))
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ ...raw, display: 'smooth' }))
  }
  const userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
  const aixelLibrary = fromLibrary ? join(root, 'lib') : undefined
  if (aixelLibrary) {
    mkdirSync(aixelLibrary)
    writeFileSync(join(aixelLibrary, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: '작업실', createdAt: '2026-12-23T00:00:00.000Z' }))
    const assetId = '20900000-0000-4000-8000-000000000001'
    const basic = join(appDir, 'resources/ui/basic')
    const files: Record<string, Buffer> = Object.fromEntries(readdirSync(basic).filter(file => file.endsWith('.png') || file === 'asset.json').map(file => [file, readFileSync(join(basic, file))]))
    const layout = JSON.parse(files['asset.json'].toString())
    layout.parts.bubble = { file: 'bubble.png', slice: [4, 4, 4, 4], tail: { file: 'bubble-tail.png' } }
    layout.parts.pointer = { file: 'pointer.png' }
    files['asset.json'] = Buffer.from(JSON.stringify(layout))
    files['bubble.png'] = files['dialog.png']
    files['bubble-tail.png'] = PNG.sync.write(new PNG({ width: 12, height: 10, fill: true }))
    files['pointer.png'] = PNG.sync.write(new PNG({ width: 8, height: 9, fill: true }))
    const light = PNG.sync.read(files['button-hover.png'])
    light.data.fill(255)
    files['button-hover.png'] = PNG.sync.write(light)
    publishAixelBundle(join(aixelLibrary, 'exports', assetId), 'lib', { assetId, kind: 'ui', name: '달빛' }, files)
  }
  const config: AppConfig = { games: [{ id: 'look', path: game, name: 'Look', aixelLibrary, godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'look', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, compact) => BrowserWindow.getAllWindows()[0].setContentSize(compact ? 1280 : 1440, compact ? 800 : 900), fromLibrary)
  if (fromLibrary) {
    await page.getByRole('button', { name: /aixel에서 가져오기/ }).first().click()
    return
  }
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
  await button('대사').click()
  await button('대사 글자').click()
  await expect(button('16px')).toHaveAttribute('aria-pressed', 'true')
  await take('dots-talk')
  await button('끝 화면').click()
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

test('aixel에서 한 벌을 열고 그림을 둘러본 뒤, 입히기와 되돌리기는 한 번씩', async () => {
  await launch([480, 270], undefined, true)
  await expect(page.getByText('UI 한 벌 〈달빛〉은 게임 화면에서 씁니다.')).toBeVisible()
  await expect(page.getByText(/가져올 에셋 없음|모두 0/)).toHaveCount(0)
  await page.getByRole('button', { name: '게임 화면에서 열기' }).click()
  const picker = editor().getByRole('button', { name: /UI 한 벌/ })
  await expect(picker).toContainText('달빛')
  await picker.click()
  const moon = editor().locator('.gs-set').filter({ hasText: '달빛' })
  await moon.hover()
  expect(existsSync(file())).toBe(false)
  await moon.click()
  await expect(button('되돌리기')).toBeEnabled()
  expect(saved().ui.again.set).toBe('ui-20900000-1')
  expect(saved().ui.bubble).toEqual({ set: 'ui-20900000-1', part: 'bubble' })
  expect(saved().ui.pointer).toEqual({ set: 'ui-20900000-1', part: 'pointer' })
  await button('일시정지 메뉴').click()
  await expect(editor().locator('.gs-frame .gs-menu-tip canvas')).toBeVisible()
  await button('표시 빼기').click()
  await expect(editor().locator('.gs-frame .gs-menu-tip canvas')).toHaveCount(0)
  await button('끝 화면').click()
  await drag('고른 단추 표시 그림 놓기', zone(0))
  await expect(button('일시정지 메뉴')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => saved().ui.pointer?.part).toBe('pointer')
  await button('되돌리기').click()
  await expect.poll(() => saved().ui.pointer).toBeUndefined()
  await button('시작 화면').click()
  await drag('고른 단추 표시 그림 놓기', zone(0))
  await expect.poll(() => saved().ui.pointer?.part).toBe('pointer')
  await expect(button('시작 화면')).toHaveAttribute('aria-pressed', 'true')
  await button('되돌리기').click()
  await expect.poll(() => saved().ui.pointer).toBeUndefined()
  await button('되돌리기').click()
  await expect(editor().locator('.gs-frame .gs-menu-tip canvas')).toBeVisible()
  await button('끝 화면').click()
  await expect(button('표시 빼기')).toHaveCount(0)
  const words = editor().locator('.gs-end-again')
  await expect(words).toHaveCSS('color', 'rgb(244, 234, 214)')
  await editor().locator('.gs-end-box.again').hover()
  await expect(words).toHaveCSS('color', 'rgb(36, 31, 43)')
  await page.mouse.down()
  await expect(words).toHaveCSS('color', 'rgb(244, 234, 214)')
  await page.mouse.up()
  await button('되돌리기').click()
  await expect.poll(saved).toEqual({ version: 1 })
  await button('다시 하기').click()
  await expect(button('되돌리기')).toBeEnabled()
  const all = saved()
  await picker.click()
  await editor().locator('.gs-set-row').filter({ hasText: '기본 UI' }).getByText('그림만 보기').click()
  expect(saved()).toEqual(all)
  await button('단추 그림 놓기').click()
  await expect.poll(() => saved().ui.again.set).toBe('basic')
  const mixed = saved()
  await picker.click()
  await expect(moon).toContainText('바뀔 그림 · 처음부터 다시 단추')
  await moon.click()
  await expect.poll(saved).toEqual(all)
  await button('되돌리기').click()
  await expect.poll(saved).toEqual(mixed)
})

test('대화 상자와 겹치는 기본 하트를 숨기고 되돌린다', async () => {
  await launch([480, 270], { version: 1 })
  await button('대사').click()
  const toggle = editor().getByRole('checkbox', { name: '대화 상자와 겹치는 하트·체력 막대 숨기기' })
  const hearts = editor().getByLabel('기본 하트')
  await expect(hearts).toBeVisible()
  await toggle.click()
  await expect.poll(saved).toEqual({ version: 1, hideHealthInTalk: true })
  await expect(hearts).toHaveCount(0)
  await button('되돌리기').click()
  await expect.poll(saved).toEqual({ version: 1 })
  await expect(hearts).toBeVisible()
})

test('기존 게임의 일시정지는 직접 켜고 한 번에 되돌린다. 설정 미리 보기는 저장하지 않는다', async () => {
  await launch([480, 270], { version: 1 }, false, true)
  await button('일시정지 메뉴').click()
  const toggle = editor().getByRole('checkbox', { name: 'Esc로 일시정지 메뉴 열기' })
  await expect(toggle).not.toBeChecked()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  const preview = editor().locator('.gs-frame .gs-menu')
  await expect(preview).toContainText('70%')
  await page.keyboard.press('ArrowLeft')
  await expect(preview).toContainText('60%')
  await page.keyboard.press('Escape')
  await expect(preview).toContainText('계속하기')
  expect(saved()).toEqual({ version: 1 })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect.poll(saved).toEqual({ version: 1, pause: true })
  await expect(button('앱 것으로 바꾸기')).toBeVisible()
  await button('되돌리기').click()
  await expect.poll(() => saved().pause).toBeUndefined()
  await expect(toggle).not.toBeChecked()
  await button('다시 하기').click()
  await button('앱 것으로 바꾸기').click()
  await expect.poll(() => existsSync(join(game, 'addons/workbench_play/screen_menu.gd'))).toBe(true)
  await expect(button('앱 것으로 바꾸기')).toHaveCount(0)
})

test('W284: 옛 애드온이 화면 배치를 통째로 버릴 때만 그렇다고 알린다', async () => {
  const lost = '화면 배치와 UI 그림이 모두 기본으로 나옵니다'
  await launch([480, 270], { version: 1, pause: true })
  const file = join(game, 'addons/workbench_play/screen_layout.gd')
  const script = readFileSync(file, 'utf8')
  const without = async (mark: string) => {
    writeFileSync(file, script.replace(`const ${mark} := 1\n`, ''))
    rmSync(join(game, 'addons/workbench_play/screen_menu.gd'), { force: true })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await without('UI_EXTRAS_API')
  await expect(editor().locator('.play-addon-update')).toContainText('일시정지 메뉴')
  await expect(editor().locator('.play-addon-update')).not.toContainText(lost)
  await without('PAUSE_API')
  await expect(editor().locator('.play-addon-update')).toContainText(lost)
})

test('W308: 늘인 창을 되풀이해 그리는 옛 애드온을 알린다', async () => {
  await launch([480, 270], { version: 1, ui: { end: { set: 'sea', part: 'window' } } }, false, false, 'stretch')
  const notice = editor().locator('.play-addon-update')
  await expect(notice).toHaveCount(0)
  const file = join(game, 'addons/workbench_play/screen_layout.gd')
  writeFileSync(file, readFileSync(file, 'utf8').replace('const UI_FIT_API := 1\n', ''))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(notice).toContainText('늘여 그린 UI와 테두리에 맞춘 말풍선 꼬리를 게임에서 쓰려면')
})

test('W284: 시작 화면과 일시정지를 모르는 옛 애드온은 한 안내로 묶는다', async () => {
  await launch([480, 270], { version: 1, start: { title: '달빛 숲' }, pause: true })
  const file = join(game, 'addons/workbench_play/screen_layout.gd')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^const (START|PAUSE)_API := 1\n/gm, ''))
  rmSync(join(game, 'addons/workbench_play/screen_menu.gd'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const notice = editor().locator('.play-addon-update')
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('시작 화면, 일시정지 메뉴를 게임에서 쓰려면')
  await expect(notice).toContainText('화면 배치와 UI 그림이 모두 기본으로 나옵니다')
})

test('시작 화면은 켜야 나오고 배경, 제목, 시작 단추를 기억한다', async () => {
  await launch([480, 270], { version: 1, pause: true }, true)
  await page.getByRole('button', { name: '게임 화면에서 열기' }).click()
  const assetId = '28400000-0000-4000-8000-000000000002'
  const png = new PNG({ width: 480, height: 270 })
  png.data.fill(98)
  const picture = PNG.sync.write(png)
  publishAixelBundle(join(root, 'lib', 'exports', assetId), 'lib', { assetId, kind: 'background', name: '등대', profile: { gameId: 'look', version: 1 } }, {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'background' })), 'background.png': picture })
  await button('시작 화면').click()
  const toggle = editor().getByRole('checkbox', { name: '시작 화면 켜기' })
  await expect(toggle).not.toBeChecked()
  expect(saved()).toEqual({ version: 1, pause: true })
  await toggle.check()
  await expect.poll(() => saved().start?.title).toBe('Look')
  await button('배경 그림').click()
  await button('등대').click()
  await expect(editor().locator('.gs-start-bg')).toBeVisible()
  expect(readFileSync(join(game, saved().start.background)).equals(picture)).toBe(true)
  await button('게임 제목 고치기').click()
  const title = editor().getByRole('textbox', { name: /게임 제목/ })
  await expect(title).toBeFocused()
  await title.fill('취소할 제목')
  await title.press('Escape')
  await button('게임 제목 고치기').click()
  await expect(title).toHaveValue('Look')
  await title.fill('밤'.repeat(21))
  await expect(editor().getByRole('alert')).toContainText('20자')
  const long = '등대가 기다리던 작은 별의 마지막 밤'
  await title.fill(long)
  await title.press('Enter')
  await expect.poll(() => saved().start.title).toBe(long)
  await button('시작').click()
  const play = editor().getByRole('textbox', { name: '시작 단추' })
  await play.fill('밤'.repeat(17))
  await expect(editor().getByRole('alert')).toContainText('16자')
  await play.fill('첫 번째 방에서 시작하기')
  await play.press('Enter')
  await expect.poll(() => saved().start.play).toBe('첫 번째 방에서 시작하기')
  await expect(editor().locator('.gs-start-title')).toContainText(long)
  await button('되돌리기').click()
  await expect.poll(() => saved().start.play).toBeUndefined()
  expect(saved().start.title).toBe(long)
  await button('다시 하기').click()
  await expect.poll(() => saved().start.play).toBe('첫 번째 방에서 시작하기')
  await take('start')
  await button('설정').click()
  await expect(editor().locator('.gs-menu')).toContainText('소리 크기')
  await button('돌아가기').click()
  await button('제목 그림').click()
  await button('등대').click()
  await expect(editor().locator('.gs-start-title img')).toBeVisible()
  await button('되돌리기').click()
  await expect.poll(() => saved().start.logo).toBeUndefined()
  await button('일시정지 메뉴').click()
  await expect(editor().locator('.gs-frame')).toContainText('시작 화면으로')
  await button('시작 화면').click()
  await toggle.uncheck()
  await expect.poll(() => saved().start.disabled).toBe(true)
  expect(saved().start.title).toBe(long)
  await button('일시정지 메뉴').click()
  await expect(editor().locator('.gs-frame')).not.toContainText('시작 화면으로')
})

test('시작 화면의 글을 고치는 칸을 연 채 되돌려도 되돌린 글이 남는다', async () => {
  await launch([480, 270], { version: 1, start: { title: '첫째' } })
  await button('시작 화면').click()
  await button('게임 제목 고치기').click()
  const title = editor().getByRole('textbox', { name: /게임 제목/ })
  await title.fill('둘째')
  await title.press('Enter')
  await expect.poll(() => saved().start.title).toBe('둘째')
  await button('게임 제목 고치기').click()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await expect(title).toHaveValue('첫째')
  await button('플레이').click()
  await expect(button('다시 하기')).toBeEnabled()
  expect(saved().start.title).toBe('첫째')
})

test('도트 한 벌의 적 막대는 직접 켜고 한 번에 되돌린다', async () => {
  await launch([960, 540])
  expect(existsSync(file())).toBe(false)
  await button('적의 막대에도 쓰기').click()
  await expect.poll(() => saved().ui?.enemy).toEqual({ set: 'basic', part: 'bar' })
  await button('되돌리기').click()
  await expect.poll(() => saved().ui).toBeUndefined()
})

test('큰 화면의 매끈한 한 벌은 직접 맞춤을 켤 때만 미리 보기가 커진다', async () => {
  const layout = { version: 1, ui: { heart: { set: 'sea', part: 'heart' } } }
  await launch([1920, 1080], layout, false, false, true)
  await expect(button('적의 막대에도 쓰기')).toHaveCount(0)
  const fit = button('화면 맞춤 켜기')
  await expect(fit).toBeVisible()
  const heart = editor().locator('.gs-hearts canvas').first()
  await expect(heart).toHaveAttribute('width', '56')
  const width = (await heart.boundingBox())!.width
  const project = () => readFileSync(join(game, 'project.godot'), 'utf8')
  const before = project()
  expect(before).not.toContain('smooth=true')
  await fit.click()
  await expect(fit).toHaveCount(0)
  await expect.poll(async () => (await heart.boundingBox())!.width).toBeGreaterThan(width * 3)
  expect(project()).toContain('smooth=true')
  expect(project().replace('smooth=true\n', '')).toBe(before)
  expect(readFileSync(file(), 'utf8')).toBe(JSON.stringify(layout))
})

test('매끈한 한 벌을 입히면 기본 하트가 바뀌고 한 번에 돌아온다', async () => {
  await launch([960, 540], undefined, false, false, true)
  await expect(button('화면 맞춤 켜기')).toHaveCount(0)
  await button('한 벌 입히기').click()
  await expect.poll(() => saved().ui?.heart).toEqual({ set: 'sea', part: 'heart' })
  expect(saved().ui.enemy).toBeUndefined()
  expect(saved().health).toBeUndefined()
  await expect(editor().locator('.gs-hearts canvas').first()).toBeVisible()
  await button('되돌리기').click()
  await expect.poll(() => saved().ui).toBeUndefined()
  await expect(editor().locator('.gs-hearts canvas')).toHaveCount(0)
})

test('한 벌을 바꾸면 하트와 적 막대도 바뀔 그림에 나오고, 한 번에 되돌린다', async () => {
  const layout = { version: 1, ui: { heart: { set: 'sea', part: 'heart' }, health: { set: 'basic', part: 'bar' }, enemy: { set: 'basic', part: 'bar' } } }
  await launch([960, 540], layout, false, false, true)
  const picker = editor().getByRole('button', { name: /UI 한 벌/ })
  const row = (name: string) => editor().locator('.gs-set').filter({ hasText: name })
  await picker.click()
  await expect(row('sea')).toContainText('적 막대')
  await expect(row('기본 UI')).toContainText('하트')
  await row('sea').click()
  await expect.poll(() => saved().ui.health.set).toBe('sea')
  expect(saved().ui.enemy).toBeUndefined()
  await button('되돌리기').click()
  await expect.poll(saved).toEqual(layout)
  await picker.click()
  await row('기본 UI').click()
  await expect.poll(() => saved().ui.heart).toBeUndefined()
  expect(saved().ui.enemy).toEqual({ set: 'basic', part: 'bar' })
})
