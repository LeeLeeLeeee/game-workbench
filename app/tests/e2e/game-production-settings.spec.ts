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
  const otherPalette = join(root, 'two-colors.gpl')
  writeFileSync(otherPalette, 'GIMP Palette\n0 0 0\n255 255 255\n')
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  }
  const app = await electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first().click()
    const form = page.getByRole('main', { name: '새 에셋' })
    await expect(form.getByRole('button', { name: '팔레트 없음 · 바꾸기' })).toBeVisible()
    const open = page.getByRole('button', { name: '게임 설정', exact: true })
    await open.click()
    const dialog = page.getByRole('dialog')
    const camera = dialog.getByLabel('제작 시점')
    const tile = dialog.getByLabel('한 칸 크기 (px)')
    const height = dialog.getByLabel('캐릭터 기준 키')
    const gameMake = (): Record<string, unknown> => {
      const file = join(game, 'art/make/_game.json')
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    }
    await expect(camera).toHaveValue('side')
    await expect(camera).toHaveAccessibleDescription('탑다운을 선택하면 캐릭터 제작에는 옆모습을 씁니다.')
    await expect(tile).toHaveValue('16')
    await camera.selectOption('quarter')
    await expect.poll(gameMake).toMatchObject({ view: 'quarter', tileSize: 16 })
    await tile.fill('15')
    await expect(tile).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByText(/짝수/)).toBeVisible()
    expect(gameMake()).toMatchObject({ view: 'quarter', tileSize: 16 })
    await tile.fill('32')
    await expect(tile).toHaveAttribute('aria-invalid', 'false')
    await expect(height).toHaveValue('')
    await height.fill('1.5')
    await expect(height).toHaveAccessibleDescription(/새 사람 뼈대 48px/)
    await expect.poll(gameMake).toMatchObject({ tileSize: 32, characterHeightRatio: 1.5 })
    await height.fill('0.3')
    await expect(height).toHaveAttribute('aria-invalid', 'true')
    expect(gameMake()).toMatchObject({ characterHeightRatio: 1.5 })
    await height.fill('1.5')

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
    await expect(form.getByRole('button', { name: /24색 · 바꾸기/ })).toBeVisible()

    await open.click()
    await expect(camera).toHaveValue('quarter')
    await expect(tile).toHaveValue('32')
    await expect(height).toHaveValue('1.5')
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()

    const comparison = form.getByRole('figure', { name: '캐릭터 키 비교' })
    await expect(comparison.getByText('기준선 48px')).toBeVisible()
    await expect(comparison.getByText('뼈대 48px · keeper 55px')).toBeVisible()
    await expect(comparison.getByRole('img', { name: 'keeper' })).toBeVisible()
    await form.getByRole('button', { name: '소인', exact: true }).click()
    await expect(comparison.getByText('뼈대 36px · keeper 55px')).toBeVisible()
    await form.getByRole('button', { name: '거인', exact: true }).click()
    await expect(comparison.getByText('뼈대 72px · keeper 55px')).toBeVisible()
    await form.getByRole('textbox', { name: '이름', exact: true }).fill('small_scribe')
    await form.getByRole('textbox', { name: '설명', exact: true }).fill('A small scribe with an ink-stained coat.')
    await form.getByRole('button', { name: '소인', exact: true }).click()
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    const skeleton = join(game, 'art/make/small_scribe/skeleton.json')
    await expect.poll(() => existsSync(skeleton)).toBe(true)
    expect(JSON.parse(readFileSync(skeleton, 'utf8')).height).toBe(36)
    expect(readFileSync(originalPath)).toEqual(original)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
