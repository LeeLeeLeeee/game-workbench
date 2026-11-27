import { _electron as electron, expect, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

test('게임 설정 saves production settings and supplies a palette for the first asset', async () => {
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
    await tile.fill('24')
    await expect(tile).toHaveAttribute('aria-invalid', 'false')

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
    await expect(tile).toHaveValue('24')
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
