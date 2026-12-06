import { _electron as electron, expect, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

test('게임 설정 saves production settings and supplies a palette and a character height for a new draft', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-game-settings-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const config: AppConfig = {
    games: [{ id: 'fresh', path: game, name: 'Fresh', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'fresh', tab: 'assets', item: null }
  }
  mkdirSync(game)
  mkdirSync(userData)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Fresh"\n')
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  const registered = join(game, 'assets/characters/keeper')
  mkdirSync(registered, { recursive: true })
  const source = new PNG({ width: 40, height: 64 })
  // The first frame has a 55px figure with transparent margins; the second is a full-height figure.
  for (let y = 0; y < 64; y++) {
    for (let x = 20; x < 40; x++) source.data[(y * 40 + x) * 4 + 3] = 255
    if (y < 4 || y >= 59) continue
    for (let x = 4; x < 16; x++) source.data[(y * 40 + x) * 4 + 3] = 255
  }
  const original = PNG.sync.write(source)
  const originalPath = join(registered, 'idle.png')
  writeFileSync(originalPath, original)
  writeFileSync(join(registered, 'asset.json'), JSON.stringify({
    version: 1, motions: { idle: { frameWidth: 20, frameHeight: 64, frameCount: 2 } }
  }))
  const scout = join(game, 'assets/characters/scout')
  mkdirSync(scout, { recursive: true })
  const shorter = new PNG({ width: 12, height: 40 })
  for (let i = 3; i < shorter.data.length; i += 4) shorter.data[i] = 255
  writeFileSync(join(scout, 'idle.png'), PNG.sync.write(shorter))
  writeFileSync(join(scout, 'asset.json'), JSON.stringify({
    version: 1, motions: { idle: { frameWidth: 12, frameHeight: 40, frameCount: 1 } }
  }))
  const otherPalette = join(root, 'two-colors.gpl')
  writeFileSync(otherPalette, 'GIMP Palette\n0 0 0\n255 255 255\n')
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  }
  const app = await electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    const capture = async (name: string) => {
      if (process.env.WB_FLOW2_CAPS) await page.screenshot({ path: join(process.env.WB_FLOW2_CAPS, name + '.png') })
    }
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first().click()
    const form = page.getByRole('main', { name: '새 에셋' })
    await expect(form.getByRole('button', { name: /팔레트 없음 · 바꾸기$/ })).toBeVisible()
    const details = form.getByRole('button', { name: '세부 설정', exact: true })
    const description = form.getByRole('textbox', { name: '설명' })
    const comparison = form.getByRole('figure', { name: '캐릭터 키 비교' })
    const palette = form.getByRole('group', { name: '팔레트', exact: true })
    await expect(details).toHaveAttribute('aria-expanded', 'false')
    await expect(comparison).toBeHidden()
    await description.fill('검을 든 기사')
    await expect(form.getByRole('button', { name: /무기 그림에 붙은 무기 · 설명에서 고름$/ })).toBeVisible()
    const descriptionTop = (await description.boundingBox())?.y
    await form.getByRole('button', { name: /팔레트 없음 · 바꾸기$/ }).click()
    await expect(palette).toBeVisible()
    await expect(details).toHaveAttribute('aria-expanded', 'true')
    await details.click()
    await expect(comparison).toBeHidden()
    expect((await description.boundingBox())?.y).toBe(descriptionTop)
    await description.clear()
    const open = page.getByRole('button', { name: '게임 설정', exact: true })
    await open.click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    const camera = dialog.getByLabel('제작 시점')
    const tile = dialog.getByLabel('한 칸 크기 (px)')
    const height = dialog.getByLabel('캐릭터 기준 키')
    const gameMake = (): Record<string, unknown> => {
      const file = join(game, 'art/make/_game.json')
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    }
    await expect(camera).toHaveValue('side')
    await expect(camera).toHaveAccessibleDescription('탑다운에서 캐릭터 제작 방향을 따로 정할 수 있습니다.')
    await expect(tile).toHaveValue('16')
    await camera.selectOption('quarter')
    await expect.poll(gameMake).toMatchObject({ view: 'quarter', tileSize: 16 })
    await tile.fill('15')
    await expect(tile).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByText(/짝수/)).toBeVisible()
    expect(gameMake()).toMatchObject({ view: 'quarter', tileSize: 16 })
    await tile.fill('16')
    await expect(height).toHaveValue('')
    await expect(height).toHaveAccessibleDescription(/기본 사람 64px은 한 칸 너비의 4배/)
    await expect(dialog.getByText('등록 캐릭터 평균 47.5px · 사람 기준 키 64px (평균보다 16.5px 큼)')).toBeVisible()
    await height.selectOption('4')
    await expect.poll(gameMake).toMatchObject({ tileSize: 16, characterHeightRatio: 4 })
    await tile.fill('32')
    await expect(tile).toHaveAttribute('aria-invalid', 'true')
    await expect(tile).toHaveAccessibleDescription(/128px.*0.5~3.5배/)
    expect(gameMake()).toMatchObject({ tileSize: 16, characterHeightRatio: 4 })
    await capture('b02-height-invalid')
    await height.selectOption({ label: '1.5배 · 사람 48px' })
    await expect(tile).toHaveAttribute('aria-invalid', 'false')
    await expect.poll(gameMake).toMatchObject({ tileSize: 32, characterHeightRatio: 1.5 })
    await expect(dialog.getByText('등록 캐릭터 평균 47.5px · 사람 기준 키 48px (평균보다 0.5px 큼)')).toBeVisible()
    await dialog.getByText('등록 캐릭터의 키 보기 (2)').click()
    await expect(dialog.getByText(/keeper · 55px · 1.72배 · 기준보다 7px 큼/)).toBeVisible()
    await expect(dialog.getByText(/scout · 40px · 1.25배 · 기준보다 8px 작음/)).toBeVisible()
    await expect(dialog.getByText(/관절 이음이 벌어질 수 있습니다/)).toBeVisible()
    await capture('b01-settings')

    await dialog.getByRole('button', { name: '게임 팔레트', exact: true }).click()
    await expect(dialog.getByText('게임 팔레트를 정하지 않았습니다.')).toBeVisible()
    await app.evaluate(({ dialog: nativeDialog }, picked) => {
      nativeDialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [picked] })) as typeof nativeDialog.showOpenDialog
    }, otherPalette)
    const colors = dialog.getByRole('list', { name: '게임 팔레트 색상' }).getByRole('listitem')
    await dialog.getByRole('button', { name: '팔레트 파일 고르기' }).click()
    await expect(colors).toHaveCount(2)
    await dialog.getByRole('button', { name: '기본 팔레트 만들기 (24색)' }).click()
    await expect(colors).toHaveCount(24)
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
    await expect(dialog).toHaveCount(0)
    const gamePalette = form.getByRole('group', { name: '제작 설정 요약' }).getByRole('button', { name: /게임 팔레트 24색 · 바꾸기$/ })
    await expect(gamePalette).toBeVisible()
    await expect(gamePalette).toHaveAttribute('title', 'palettes/workbench-24.gpl')

    await open.click()
    await dialog.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    await expect(camera).toHaveValue('quarter')
    await expect(tile).toHaveValue('32')
    await expect(height).toHaveValue('1.5')
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()

    await details.click()
    await expect(form.getByText(/뼈대 키 48px/)).toBeVisible()
    await expect(comparison.getByText('한 칸 너비 32px')).toBeVisible()
    await expect(comparison.getByRole('img', { name: 'keeper' })).toBeVisible()
    const compareWith = comparison.getByRole('combobox', { name: '비교할 등록 캐릭터' })
    await compareWith.selectOption('scout')
    await expect(comparison.getByRole('img', { name: 'scout' })).toBeVisible()
    await capture('b04-new-character')
    await form.getByRole('button', { name: '거인', exact: true }).click()
    await expect(form.getByText(/뼈대 키 72px/)).toBeVisible()
    await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('small_scribe')
    await expect(form.getByRole('textbox', { name: '파일 ID', exact: true })).toHaveValue('small_scribe')
    await form.getByRole('textbox', { name: '설명', exact: true }).fill('작은 기록원. 옷자락에 잉크가 묻었습니다.')
    await form.getByRole('button', { name: '소인', exact: true }).click()
    await expect(form.getByText(/뼈대 키 36px/)).toBeVisible()
    await expect(form.getByText(/편집을 열면 초안을 만들고 몸 종류가 ‘소인’으로 정해집니다/)).toBeVisible()
    await expect(form.getByText(/관절 이음이 벌어질 수 있습니다/)).toBeVisible()
    const draft = join(game, 'art/make/small_scribe/spec.json')
    expect(existsSync(draft)).toBe(false)
    await capture('b05-small')
    await form.getByRole('button', { name: '뼈대 편집', exact: true }).click()
    await expect.poll(() => existsSync(draft)).toBe(true)
    await expect(page.getByText(/관절을 끌어.*쿼터뷰 참조/)).toBeVisible()
    // The editor measures the geometry to a half-pixel; the side preview is 36 pixels tall.
    await expect(page.getByLabel('키 px', { exact: true })).toHaveValue('35.5')
    await expect(page.locator('.mk-advanced-tools')).not.toHaveAttribute('open', '')
    await expect(page.getByRole('button', { name: '자세 잡기' })).toHaveCount(0)
    await capture('b06-skeleton-editor')
    await page.getByRole('button', { name: '키 확인 · 36px', exact: true }).click()
    await expect(page.getByRole('slider', { name: '키', exact: true })).toBeFocused()
    await capture('b07-skeleton-height')
    expect(JSON.parse(readFileSync(draft, 'utf8')).skeleton.from).toMatchObject({ template: 'small', humanHeight: 48 })
    expect(readFileSync(originalPath)).toEqual(original)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('starts a game in an empty folder, renames it in Workbench and removes it from the list', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-game-list-'))
  const empty = join(root, 'New Game')
  const existing = join(root, 'existing')
  const occupied = join(root, 'occupied')
  const userData = join(root, 'userData')
  for (const folder of [empty, existing, occupied, userData]) mkdirSync(folder)
  const configFile = join(userData, 'config.json')
  const config: AppConfig = {
    games: [], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: null, tab: 'todo', item: null }
  }
  writeFileSync(configFile, JSON.stringify(config))
  const metadata = ['.DS_Store', '._project.godot']
  for (const file of metadata) writeFileSync(join(empty, file), file)
  const existingProject = '[application]\nconfig/name="Existing game"\n'
  const sentinel = join(occupied, 'notes.txt')
  writeFileSync(join(existing, 'project.godot'), existingProject)
  writeFileSync(sentinel, 'keep')
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  const launch = () => electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  let app = await launch()
  try {
    const pick = (folder: string) => app.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [picked] })) as typeof dialog.showOpenDialog
    }, folder)
    let page = await app.firstWindow()
    await pick(occupied)
    await page.getByRole('button', { name: '게임 폴더 추가', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('빈 폴더')
    expect(existsSync(join(occupied, 'project.godot'))).toBe(false)
    expect(readFileSync(sentinel, 'utf8')).toBe('keep')

    await pick(empty)
    await page.getByRole('button', { name: '게임 폴더 추가', exact: true }).click()
    let settings = page.getByRole('dialog')
    await expect(settings.getByRole('heading', { name: 'New Game' })).toBeVisible()
    const project = join(empty, 'project.godot')
    const created = readFileSync(project, 'utf8')
    expect(created).toContain('config_version=5')
    expect(created).toContain('config/name="New Game"')
    for (const file of metadata) expect(readFileSync(join(empty, file), 'utf8')).toBe(file)
    await settings.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    const name = settings.getByLabel('목록에 표시할 이름')
    await name.fill('  새 게임 사본  ')
    await settings.getByRole('button', { name: '이름 바꾸기', exact: true }).click()
    await expect(settings.getByRole('heading', { name: '새 게임 사본' })).toBeVisible()
    await name.fill('아직 저장하지 않은 이름')
    await expect(settings.getByText('목록 이름은 “이름 바꾸기”를 눌러 저장합니다.')).toBeVisible()
    await settings.getByRole('button', { name: '닫기', exact: true }).last().click()

    await app.close()
    app = await launch()
    page = await app.firstWindow()
    settings = page.getByRole('dialog')
    const switcher = page.getByRole('combobox', { name: '게임', exact: true })
    await expect(switcher).toHaveValue('새 게임 사본')
    expect(readFileSync(project, 'utf8')).toBe(created)
    await pick(existing)
    await switcher.click()
    await page.getByRole('option', { name: '게임 추가…', exact: true }).click()
    await expect(settings.getByRole('heading', { name: 'Existing game' })).toBeVisible()
    // Connecting an existing game installs the Workbench add-on. Removing it from the list must leave those files alone.
    const attached = readFileSync(join(existing, 'project.godot'), 'utf8')
    expect(attached).toContain(existingProject)

    await settings.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    const remove = settings.getByRole('button', { name: '게임 목록에서 빼기', exact: true })
    await remove.click()
    await expect(settings.getByText('이 게임을 Workbench 목록에서 뺄까요? 게임 폴더와 파일은 그대로 남습니다.', { exact: true })).toBeVisible()
    await settings.getByRole('button', { name: '취소', exact: true }).click()
    await expect(settings.getByRole('heading', { name: 'Existing game' })).toBeVisible()
    await remove.click()
    await settings.getByRole('button', { name: '목록에서 빼기', exact: true }).click()
    await expect(settings).toHaveCount(0)
    await expect(switcher).toHaveValue('새 게임 사본')
    expect(readFileSync(join(existing, 'project.godot'), 'utf8')).toBe(attached)

    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    await settings.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    await remove.click()
    await settings.getByRole('button', { name: '목록에서 빼기', exact: true }).click()
    await expect(page.getByRole('button', { name: '게임 폴더 추가', exact: true })).toBeVisible()
    expect(JSON.parse(readFileSync(configFile, 'utf8'))).toMatchObject({ games: [], last: { gameId: null } })
    expect(readFileSync(project, 'utf8')).toBe(created)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
