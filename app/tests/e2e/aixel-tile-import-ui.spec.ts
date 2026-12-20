import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import type { AppConfig } from '../../src/shared/types'
import { materialFiles, publishTileBundle, TILE_ASSETS, TILE_LIBRARY, tileImage, tileJson, tilesetFiles, tilesetRoom, wallFiles } from '../fixtures/aixel-tiles'

test('warns about tile formats and asks before replacing a room tileset through Electron', async ({}, testInfo) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-tiles-ui-'))
  const game = join(root, 'game')
  const library = join(root, 'library')
  const userData = join(root, 'userData')
  const appDir = join(__dirname, '..', '..')
  const shot = process.env.AIXEL_TILE_SHOT ?? testInfo.outputPath('tileset-import.png')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(join(game, 'art', 'make'), { recursive: true })
  writeFileSync(join(game, 'art', 'make', '_game.json'), tileJson({ version: 1, tileSize: 32, view: 'top-down' }))
  mkdirSync(library)
  mkdirSync(userData)
  mkdirSync(dirname(shot), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="지도 게임"\n')
  writeFileSync(join(game, '.workbench/settings.json'), tileJson({ characterDir: 'assets/characters' }))
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '지도 그림' }))
  publishTileBundle(library, 'material', 1, materialFiles())
  publishTileBundle(library, 'tileset', 1, tilesetFiles())
  publishTileBundle(library, 'wall', 1, wallFiles())
  const config: AppConfig = {
    games: [{ id: 'map', path: game, name: '지도 게임', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'map', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), tileJson(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  const app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
    const detail = page.locator('.ai-detail')
    const preview = detail.locator('.ai-frame > span')
    // W99 g3 B14: before installing, the list says whether a wall set can draw the height sides, and one level's height.
    await expect(page.getByRole('button', { name: /^돌담 세트/ }).getByText(/^높이 옆면 가능 · 한 단 \d+px$/)).toBeVisible()
    await page.getByRole('button', { name: /^돌담 세트/ }).click()
    await expect(detail.getByText('벽 세트 쿼터뷰 · 높이 2칸 · 조각 6')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('w99-g3-height-faces.png') })
    await page.getByRole('button', { name: /^돌바닥/ }).click()
    await expect(detail.getByText('재질 16px · 모두 반복 · 변형 3')).toBeVisible()
    const tileset = page.getByRole('button', { name: /^강가 타일셋/ })
    await expect(tileset.getByText(/묶음 16px, 게임 32px/)).toBeVisible()
    await tileset.click()
    await expect(detail.getByText('타일셋 47장 · 16px · 탑다운 · 위 돌바닥, 아래 물')).toBeVisible()
    await expect(preview).toBeVisible()
    await page.screenshot({ path: shot })
    const footer = page.locator('.ai-bar')
    await footer.getByRole('button', { name: '가져오기', exact: true }).click()
    await expect(footer.getByText('가져옴', { exact: true })).toBeVisible()
    await expect(preview).toBeVisible()
    await footer.getByRole('button', { name: '에셋 목록으로 돌아가기' }).click()
    const assets = page.getByRole('main', { name: '에셋 목록' })
    await expect(assets.getByText('aixel에서 관리', { exact: true })).toBeVisible()
    await assets.getByText('강가 타일셋', { exact: true }).click()
    const installed = page.getByRole('region', { name: '게임에 넣은 에셋' })
    await expect(installed.getByRole('heading', { name: '강가 타일셋', exact: true })).toBeVisible()
    await expect(installed.getByRole('button', { name: 'Aseprite로 열기' })).toHaveCount(0)

    const registeredDir = join(game, 'assets', 'characters')
    const tilesetAsset = aixelAssetName(TILE_ASSETS.tileset.id)
    const room = join(registeredDir, 'riverside')
    mkdirSync(room, { recursive: true })
    writeFileSync(join(room, 'asset.json'), tileJson({ version: 1, kind: 'map', displayName: '강가 방', motions: {} }))
    writeFileSync(join(room, 'map.json'), tileJson(tilesetRoom(tilesetAsset)))
    const quarterTileset = tilesetFiles({ view: 'quarter' })
    publishTileBundle(library, 'tileset', 2, quarterTileset)
    await installed.getByRole('button', { name: '에셋', exact: true }).click()
    await assets.getByRole('button', { name: /^aixel에서 가져오기/ }).click()
    await page.getByRole('button', { name: '새로 2개 · 방 재료 새 묶음 1개 한꺼번에 가져오기' }).click()
    const list = page.locator('.ai-list')
    await expect(list.getByText('2개 가져옴')).toBeVisible()
    // W99 g1 b2: the tileset waiting for its room check was not brought in, so its line stays open; the format warnings
    // of what was brought in fold under their count until opened.
    await expect(list.getByText(/강가 타일셋.*강가 방.*묶음 쿼터뷰, 방 탑다운/)).toBeVisible()
    const folded = list.locator('details.ai-others').filter({ has: page.locator('summary', { hasText: /^경고 \d+개$/ }) })
    await expect(folded).not.toHaveAttribute('open', '')
    await expect(folded.locator('li').filter({ hasText: /강가 방/ })).toHaveCount(0)
    const formatWarning = list.getByText(/^「돌바닥」.*묶음 16px, 게임 32px/)
    await expect(formatWarning).toBeHidden()
    await folded.locator('summary').click()
    await expect(formatWarning).toBeVisible()
    await tileset.click()
    const apply = footer.getByRole('button', { name: '가져오기', exact: true })
    await apply.click()
    const approval = detail.getByRole('status', { name: '이 에셋을 쓰는 방 확인' })
    await expect(approval.getByText('「강가 방」 시점(묶음 쿼터뷰, 방 탑다운)')).toBeVisible()
    await footer.getByRole('button', { name: '취소' }).click()
    await expect(approval).toHaveCount(0)
    await apply.click()
    await footer.getByRole('button', { name: '확인하고 가져오기' }).click()
    await expect(footer.getByText('가져옴', { exact: true })).toBeVisible()

    const newPicture = tileImage(128, 48, 8)
    publishTileBundle(library, 'tileset', 3, { ...quarterTileset, 'tiles.png': newPicture })
    await page.getByRole('button', { name: '다시 읽기', exact: true }).click()
    await page.getByRole('button', { name: '방 재료 새 묶음 1개 한꺼번에 가져오기' }).click()
    await expect(list.getByText('1개 가져옴')).toBeVisible()
    expect(readFileSync(join(registeredDir, tilesetAsset, 'tiles.png'))).toEqual(newPicture)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
