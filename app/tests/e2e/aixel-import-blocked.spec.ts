import { _electron as electron, expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import type { AppConfig } from '../../src/shared/types'
import { TILE_LIBRARY, tileImage, tileJson, wallFiles } from '../fixtures/aixel-tiles'
import { TOP_WALL_SET, topWallSetFiles } from '../fixtures/top-wall'

const appDir = join(__dirname, '..', '..')
const nextStep = 'aixel에서 고쳐 다시 보내기'

function publish(library: string, kind: 'wall' | 'prop', name: string, reason: string, outputs: Record<string, Buffer>) {
  const assetId = randomUUID()
  const folder = join(library, 'exports', assetId)
  mkdirSync(folder, { recursive: true })
  const files = { 'asset.json': tileJson({ version: 1, kind }), ...outputs }
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(folder, path), bytes)
  writeFileSync(join(folder, 'export.json'), tileJson({
    version: 2, libraryId: TILE_LIBRARY, assetId, exportVersion: 1, kind, name, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, createHash('sha256').update(bytes).digest('hex')]))
  }))
  return { assetId, folder, name, reason }
}

function publishBlockedBundles(library: string) {
  const quarter = wallFiles()
  const quarterMetadata = JSON.parse(quarter['wall.json'].toString())
  const top = topWallSetFiles()
  const topMetadata = JSON.parse(top[`assets/${TOP_WALL_SET}/wall.json`].toString())
  return [
    publish(library, 'wall', '회색 벽 세트', 'wall.json의 조각 구성과 벽 높이를 확인하세요.', {
      'wall.json': tileJson({ ...quarterMetadata, tileSize: 32, tileWidth: 32, tileHeight: 16,
        high: { file: 'walls.png', height: 65 }, low: { file: 'walls-low.png', height: 16 } }),
      'walls.png': tileImage(192, 81),
      'walls-low.png': tileImage(192, 32)
    }),
    publish(library, 'prop', '회색 문틀', 'prop.json의 칸 크기, 기준점, 충돌 영역과 빛을 확인하세요.', {
      'prop.json': tileJson({ footprint: [1, 1], tileSize: 32, anchor: [16, 81],
        collision: { x: 0, y: 64, width: 32, height: 32 }, exitFrame: true }),
      'prop.png': tileImage(32, 81)
    }),
    publish(library, 'wall', '조각 빠진 벽 세트', 'wall.json의 위에서 본 조각 구성과 앞면 높이를 확인하세요.', {
      'wall.json': tileJson({ ...topMetadata, pieces: topMetadata.pieces.slice(0, -1) }),
      'walls.png': top[`assets/${TOP_WALL_SET}/walls.png`]
    })
  ]
}

for (const mode of ['single', 'batch'] as const) {
  test(`shows why invalid bundles are blocked in ${mode} import`, async ({}, testInfo) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-aixel-blocked-'))
    const game = join(root, 'game')
    const library = join(root, 'library')
    const userData = join(root, 'user-data')
    mkdirSync(join(game, '.workbench'), { recursive: true })
    mkdirSync(join(game, 'art/make'), { recursive: true })
    mkdirSync(library)
    mkdirSync(userData)
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="가져오기 시험"\n')
    writeFileSync(join(game, '.workbench/settings.json'), tileJson({ characterDir: 'assets/characters' }))
    writeFileSync(join(game, 'art/make/_game.json'), tileJson({ version: 1, tileSize: 32, view: 'quarter' }))
    writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '가져오기 시험' }))
    const bundles = publishBlockedBundles(library)
    const config: AppConfig = {
      games: [{ id: 'map', path: game, name: '가져오기 시험', godotPath: null, aixelLibrary: library }],
      godotPath: null, last: { gameId: 'map', tab: 'assets', item: null }
    }
    writeFileSync(join(userData, 'config.json'), tileJson(config))
    const env = Object.fromEntries(Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
    const app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
    try {
      const page = await app.firstWindow()
      await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
      for (const { folder, reason } of bundles) {
        expect(await page.evaluate((path) => window.wb.aixelPlan('map', path), folder)).toMatchObject({ status: 'blocked', why: reason })
      }

      if (mode === 'single') {
        for (const [index, { name, reason }] of bundles.entries()) {
          await page.locator('.ai-list').getByRole('button', { name: new RegExp(name) }).click()
          const status = page.locator('.ai-bar').getByRole('status')
          await expect(status).toContainText(reason, { timeout: 3000 })
          await expect(status).toContainText(nextStep)
          await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeDisabled()
          await expect(page.getByText('묶음 읽는 중')).toHaveCount(0)
          await page.screenshot({ path: testInfo.outputPath(`single-${index}.png`) })
        }
      } else {
        await page.getByRole('button', { name: '새로 3개 한꺼번에 가져오기' }).click()
        const list = page.locator('.ai-list')
        for (const { name, reason } of bundles) {
          await expect(list.getByText(`${name} · 가져오기 불가 · ${reason} · ${nextStep}`)).toBeVisible({ timeout: 3000 })
        }
        await expect(list.getByText('판 선택 필요', { exact: false })).toHaveCount(0)
        await page.screenshot({ path: testInfo.outputPath('batch.png') })
      }
      for (const { assetId } of bundles) expect(existsSync(join(game, 'assets/characters', aixelAssetName(assetId)))).toBe(false)
    } finally {
      await app.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
}
