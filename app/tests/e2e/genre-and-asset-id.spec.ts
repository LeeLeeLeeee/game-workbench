import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const ASSET_ID = 'darakbang_sangja'
const ASSET_NAME = '다락방 상자'

test('게임 설정 applies and persists genre presets while keeping registered art', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-genre-asset-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const registered = join(game, 'assets', 'characters', ASSET_ID)
  const config: AppConfig = {
    games: [{ id: 'fresh', path: game, name: 'Fresh', godotPath: null }],
    godotPath: null, last: { gameId: 'fresh', tab: 'assets', item: null }, agents: MANUAL_AGENTS
  }
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    mkdirSync(userData)
    mkdirSync(join(game, '.workbench'), { recursive: true })
    mkdirSync(join(game, 'palettes'))
    mkdirSync(registered, { recursive: true })
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Fresh"\n')
    writeFileSync(join(game, '.workbench', 'settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: 'palettes/game.gpl' }))
    writeFileSync(join(game, 'palettes', 'game.gpl'), 'GIMP Palette\n10 20 30\n240 250 255\n')
    const png = new PNG({ width: 4, height: 4 })
    png.data.fill(255)
    const original = PNG.sync.write(png)
    const originalPath = join(registered, 'base.png')
    writeFileSync(originalPath, original)
    writeFileSync(join(registered, 'asset.json'), JSON.stringify({
      version: 1, kind: 'item', displayName: ASSET_NAME,
      motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } }
    }))
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
    }
    app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    const openSettings = page.getByRole('button', { name: '게임 설정', exact: true })
    const settings = page.getByRole('dialog')
    const closeSettings = settings.getByRole('button', { name: '닫기', exact: true }).last()
    const genre = settings.getByLabel('장르', { exact: true })
    const details = settings.locator('summary:visible').filter({ hasText: /^자세히$/ })
    const tile = settings.getByLabel('한 칸 크기 (px)')
    const height = settings.getByLabel('캐릭터 기준 키')
    const camera = settings.getByLabel('제작 시점')
    // W63a: 전투 시점 has no field; it follows the production view in settings.json.
    const combat = () => (JSON.parse(readFileSync(join(game, '.workbench', 'settings.json'), 'utf8')) as { view?: string }).view

    await openSettings.click()
    await expect(genre).toHaveValue('')
    await details.click()
    await expect(settings.getByLabel('전투 시점')).toHaveCount(0)
    const presets = [
      { label: '쿼터뷰 방 액션', id: 'quarter-action', camera: 'quarter', combat: 'top', tile: '32', height: '1.5', screen: '480 × 270px · 2배' },
      { label: '위에서 보는 방 슈터', id: 'top-shooter', camera: 'top-down', combat: 'top', tile: '16', height: '2', screen: '480 × 270px · 2배' },
      { label: '옆모습 액션', id: 'side-action', camera: 'side', combat: 'side', tile: '16', height: '3', screen: '384 × 216px · 3배' }
    ]
    for (const preset of presets) {
      await genre.selectOption({ label: preset.label })
      await expect(genre).toHaveValue(preset.id)
      await expect(camera).toHaveValue(preset.camera)
      await expect.poll(combat).toBe(preset.combat)
      await expect(tile).toHaveValue(preset.tile)
      await expect(height).toHaveValue(preset.height)
      await expect(settings.getByText(`게임 화면 ${preset.screen}`, { exact: true })).toBeVisible()
    }
    await closeSettings.click()
    await openSettings.click()
    await expect(genre).toHaveValue('side-action')
    // Changing the production view by hand moves 전투 시점 with it.
    await details.click()
    await camera.selectOption('top-down')
    await expect.poll(combat).toBe('top')
    await camera.selectOption('side')
    await expect.poll(combat).toBe('side')
    await closeSettings.click()

    const list = page.getByRole('main', { name: '에셋 목록' })
    await expect(list.getByText(ASSET_NAME, { exact: true })).toBeVisible()
    expect(readFileSync(originalPath)).toEqual(original)
  } finally {
    if (app) await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
