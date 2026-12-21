import { _electron as electron, expect, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

test('게임 설정 saves production settings and supplies the palette to the room form', async () => {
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
    const open = page.getByRole('button', { name: '게임 설정', exact: true })
    await open.click()
    const dialog = page.getByRole('dialog')
    const align = dialog.getByRole('button', { name: '화면 배율 맞추기' })
    const project = join(game, 'project.godot')
    const originalProject = readFileSync(project, 'utf8')
    const runtime = join(game, 'generated/rooms/_runtime')
    const preview = join(runtime, 'room_preview.gd')
    const customized = 'extends Node2D\n# 사용자 실행 코드\n'
    mkdirSync(runtime, { recursive: true })
    writeFileSync(preview, customized)
    await align.click()
    await expect(dialog.getByRole('alert')).toContainText('직접 고친 실행 코드가 있어 자동 적용 불가')
    await expect(dialog.getByRole('alert')).toContainText(preview)
    expect(readFileSync(preview, 'utf8')).toBe(customized)
    expect(readFileSync(project, 'utf8')).toBe(originalProject)
    rmSync(runtime, { recursive: true })
    await app.evaluate(({ dialog: nativeDialog }) => {
      nativeDialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    })
    await align.click()
    await expect(align).toBeEnabled()
    expect(readFileSync(project, 'utf8')).toBe(originalProject)
    await app.evaluate(({ dialog: nativeDialog }) => {
      nativeDialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    await align.click()
    await expect(dialog.getByText('기준 화면 480 × 270px · 창에 맞춰 정수 배율로 표시')).toBeVisible()
    expect(readFileSync(project, 'utf8')).toContain('[workbench_pixel_screen]\nenabled=true')
    await dialog.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    await expect(dialog.getByRole('region', { name: '게임 내보내기' })).toHaveCount(0)
    await app.evaluate(({ ipcMain }, channel) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown
      const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
      const write = handlers.get(channel)
      if (!write) throw new Error('setGodotPath handler missing')
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (event, ...args: unknown[]) => {
        await new Promise<void>((resolve) => ipcMain.once('test-resume-path', () => resolve()))
        return write(event, ...args)
      })
    }, IPC.setGodotPath)
    const godot = join(root, 'Godot')
    await dialog.getByLabel('Godot 실행 파일').fill(godot)
    const exportTab = dialog.getByRole('button', { name: '내보내기', exact: true })
    await exportTab.click()
    await expect(exportTab).toBeDisabled()
    await expect(dialog.getByRole('region', { name: '게임 내보내기' })).toHaveCount(0)
    await expect.poll(() => app.evaluate(({ ipcMain }) => ipcMain.listenerCount('test-resume-path'))).toBe(1)
    await app.evaluate(({ ipcMain }) => ipcMain.emit('test-resume-path'))

    await expect(dialog.getByRole('region', { name: '게임 내보내기' })).toBeVisible()
    expect(JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')).godotPath).toBe(godot)
    await dialog.getByRole('button', { name: '게임', exact: true }).click()
    const motionNames = dialog.getByRole('form', { name: '캐릭터 동작 이름' })
    const values = [
      ['걷기 동작', '걷기', '달리기'],
      ['쏘기 동작', '쏘기', '발사'],
      ['맞음 동작', '맞음', '비틀림'],
      ['쓰러짐 동작', '쓰러짐', '눕기']
    ]
    for (const [label, fallback, custom] of values) {
      await expect(motionNames.getByLabel(label)).toHaveValue(fallback)
      await motionNames.getByLabel(label).fill(custom)
    }
    await motionNames.getByRole('button', { name: '동작 이름 저장' }).click()
    await expect(motionNames.getByRole('status')).toHaveText('동작 이름을 저장했습니다.')
    const motionFile = join(game, 'workbench-character-motions.json')
    expect(JSON.parse(readFileSync(motionFile, 'utf8'))).toEqual({
      version: 1, names: { move: '달리기', attack: '발사', hit: '비틀림', defeat: '눕기' }
    })
    await dialog.getByTitle('닫기 (Esc)').click()
    await open.click()
    await dialog.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    for (const [label, , custom] of values) await expect(motionNames.getByLabel(label)).toHaveValue(custom)
    await motionNames.getByLabel('걷기 동작').fill('')
    await motionNames.getByRole('button', { name: '동작 이름 저장' }).click()
    await expect(motionNames.getByLabel('걷기 동작')).toHaveValue('걷기')
    expect(JSON.parse(readFileSync(motionFile, 'utf8')).names).toEqual({ attack: '발사', hit: '비틀림', defeat: '눕기' })

    const camera = dialog.getByLabel('제작 시점')
    const tile = dialog.getByLabel('한 칸 크기 (px)')
    const height = dialog.getByLabel('캐릭터 기준 키')
    const gameMake = (): Record<string, unknown> => {
      const file = join(game, 'art/make/_game.json')
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    }
    const thickness = dialog.getByLabel('바닥 두께 (px)')
    await expect(camera).toHaveValue('side')
    await expect(thickness).toHaveCount(0)
    await expect(camera).toHaveAccessibleDescription('탑다운에서 캐릭터 제작 방향을 따로 정할 수 있습니다.')
    await expect(tile).toHaveValue('16')
    await camera.selectOption('quarter')
    await expect.poll(gameMake).toMatchObject({ view: 'quarter', tileSize: 16 })
    await expect(thickness).toHaveValue('0')
    await thickness.fill('65')
    await expect(thickness).toHaveAttribute('aria-invalid', 'true')
    await thickness.fill('6')
    await expect.poll(gameMake).toMatchObject({ floorThickness: 6 })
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
    // Without an aixel library the aixel choice says where to link one; the file choice stays while games move over.
    await expect(dialog.getByRole('button', { name: 'aixel 라이브러리 연결' })).toBeVisible()
    await dialog.getByRole('radio', { name: '파일' }).check()
    await dialog.getByRole('button', { name: '팔레트 파일 고르기' }).click()
    await expect(colors).toHaveCount(2)
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
    await expect(dialog).toHaveCount(0)
    await open.click()
    await dialog.locator('details').filter({ hasText: '목록에 표시할 이름' }).getByText('자세히', { exact: true }).click()
    await expect(camera).toHaveValue('quarter')
    await expect(tile).toHaveValue('32')
    await expect(height).toHaveValue('1.5')
    await expect(thickness).toHaveValue('6')
    await thickness.fill('0')
    await expect.poll(gameMake).not.toHaveProperty('floorThickness')
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()

    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true }).click()
    await page.getByRole('button', { name: '새 방 만들기', exact: true }).click()
    await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    const form = page.getByRole('main', { name: '새 방 만들기' })
    await expect(form.getByRole('button', { name: /게임 팔레트 2색 · 바꾸기$/ })).toBeVisible()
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
    await page.getByRole('button', { name: '다시 시도', exact: true }).click()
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
    await expect(settings.getByRole('button', { name: '이름 바꾸기' })).toBeEnabled()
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
    await expect(settings.getByRole('button', { name: '게임 목록에서 빼기' })).toHaveCount(0)
    await settings.getByTitle('닫기 (Esc)').click()
    const manage = async () => {
      await switcher.click()
      await page.getByRole('option', { name: '게임 관리…', exact: true }).click()
    }
    await manage()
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

    await manage()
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
