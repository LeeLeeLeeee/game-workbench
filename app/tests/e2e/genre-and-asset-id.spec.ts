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

test('게임 설정 applies genre presets and 새 에셋 creates a same-kind remake from its display name', async () => {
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
    const combat = settings.getByLabel('전투 시점')

    await openSettings.click()
    await expect(genre).toHaveValue('')
    await details.click()
    const presets = [
      { label: '쿼터뷰 방 액션', id: 'quarter-action', camera: 'quarter', combat: 'top', tile: '32', height: '1.5', screen: '480 × 270px · 2배' },
      { label: '위에서 보는 방 슈터', id: 'top-shooter', camera: 'top-down', combat: 'top', tile: '16', height: '2', screen: '480 × 270px · 2배' },
      { label: '옆모습 액션', id: 'side-action', camera: 'side', combat: 'side', tile: '16', height: '3', screen: '384 × 216px · 3배' }
    ]
    for (const preset of presets) {
      await genre.selectOption({ label: preset.label })
      await expect(genre).toHaveValue(preset.id)
      await expect(camera).toHaveValue(preset.camera)
      await expect(combat).toHaveValue(preset.combat)
      await expect(tile).toHaveValue(preset.tile)
      await expect(height).toHaveValue(preset.height)
      await expect(settings.getByText(`게임 화면 ${preset.screen}`, { exact: true })).toBeVisible()
    }
    await closeSettings.click()
    await openSettings.click()
    await expect(genre).toHaveValue('side-action')
    await closeSettings.click()

    const list = page.getByRole('main', { name: '에셋 목록' })
    await list.getByRole('button', { name: '새 에셋', exact: true }).first().click()
    const form = page.getByRole('main', { name: '새 에셋' })
    const kind = form.getByRole('group', { name: '에셋 종류' })
    const name = form.getByRole('textbox', { name: '보이는 이름', exact: true })
    const fileId = form.getByRole('textbox', { name: '파일 ID', exact: true })
    const start = form.getByRole('button', { name: '만들기 시작', exact: true })

    await kind.getByRole('button', { name: '프롭', exact: true }).click()
    await fileId.fill('root-cellar')
    await expect(fileId).toHaveValue('root_cellar')
    await fileId.clear()
    await name.fill(ASSET_NAME)
    await expect(fileId).toHaveValue(ASSET_ID)
    await form.getByRole('textbox', { name: '설명', exact: true }).fill('다락방에 놓인 작은 나무 상자')
    await expect(fileId).toHaveAccessibleDescription(/이미 쓰는 파일 ID입니다/)
    await expect(start).toBeDisabled()

    await kind.getByRole('button', { name: '아이템', exact: true }).click()
    await expect(fileId).toHaveValue(ASSET_ID)
    await expect(fileId).toHaveAttribute('aria-invalid', 'false')
    await start.click()
    await expect(page.getByRole('region', { name: '에셋 한 장' }).getByRole('heading', { name: ASSET_NAME, exact: true })).toBeVisible()
    const draft = join(game, 'art', 'make', ASSET_ID, 'spec.json')
    expect(JSON.parse(readFileSync(draft, 'utf8'))).toMatchObject({ char: ASSET_ID, kind: 'item' })
    expect(readFileSync(originalPath)).toEqual(original)
  } finally {
    if (app) await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
