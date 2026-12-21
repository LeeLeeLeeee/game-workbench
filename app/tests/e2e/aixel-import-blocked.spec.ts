import { _electron as electron, expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import type { AppConfig } from '../../src/shared/types'
import { TILE_LIBRARY, tileImage, tileJson, wallFiles } from '../fixtures/aixel-tiles'
import { TOP_WALL_SET, topWallSetFiles } from '../fixtures/top-wall'

const appDir = join(__dirname, '..', '..')
const nextStep = 'aixel에서 고쳐 다시 보내기'

function publish(library: string, kind: 'wall' | 'prop', name: string, reason: string, outputs: Record<string, Buffer>,
  { assetId = randomUUID(), exportVersion = 1, exportedAt = '2026-12-02T00:00:00.000Z' } = {}) {
  const folder = join(library, 'exports', assetId)
  mkdirSync(folder, { recursive: true })
  const files = { 'asset.json': tileJson({ version: 1, kind }), ...outputs }
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(folder, path), bytes)
  writeFileSync(join(folder, 'export.json'), tileJson({
    version: 2, libraryId: TILE_LIBRARY, assetId, exportVersion, exportedAt, kind, name, profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, createHash('sha256').update(bytes).digest('hex')]))
  }))
  return { assetId, folder, name, reason }
}

function propFiles(collisionY = 16) {
  return {
    'prop.json': tileJson({ footprint: [1, 1], tileSize: 32, anchor: [16, 81],
      collision: { x: 0, y: collisionY, width: 32, height: 32 }, exitFrame: true }),
    'prop.png': tileImage(32, 81)
  }
}

function quarterWallFiles(height = 64) {
  const metadata = JSON.parse(wallFiles()['wall.json'].toString())
  return {
    'wall.json': tileJson({ ...metadata, tileSize: 32, tileWidth: 32, tileHeight: 16,
      high: { file: 'walls.png', height }, low: { file: 'walls-low.png', height: 16 } }),
    'walls.png': tileImage(192, height + 16),
    'walls-low.png': tileImage(192, 32)
  }
}

function publishBlockedBundles(library: string) {
  const top = topWallSetFiles()
  const topMetadata = JSON.parse(top[`assets/${TOP_WALL_SET}/wall.json`].toString())
  return [
    publish(library, 'wall', '회색 벽 세트', 'wall.json의 조각 구성과 벽 높이를 확인하세요.', quarterWallFiles(65)),
    publish(library, 'prop', '회색 문틀', 'prop.json의 칸 크기, 기준점, 충돌 영역과 빛을 확인하세요.', propFiles(64)),
    publish(library, 'wall', '조각 빠진 벽 세트', 'wall.json의 위에서 본 조각 구성과 앞면 높이를 확인하세요.', {
      'wall.json': tileJson({ ...topMetadata, pieces: topMetadata.pieces.slice(0, -1) }),
      'walls.png': top[`assets/${TOP_WALL_SET}/walls.png`]
    })
  ]
}

for (const mode of ['single', 'batch', 'named update', 'new edition after listing', 'damaged name after listing'] as const) {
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
    const afterListing = mode === 'new edition after listing' || mode === 'damaged name after listing'
    const bundles = mode === 'named update' || afterListing ? [] : publishBlockedBundles(library)
    const valid = mode === 'batch' ? publish(library, 'prop', '정상 소품', '', propFiles(), { exportedAt: '2026-12-01T00:00:00.000Z' }) : null
    const named = mode === 'named update' ? publish(library, 'wall', '돌담', '', quarterWallFiles()) : null
    const newer = afterListing ? publish(library, 'wall', '처음 돌담', '', quarterWallFiles()) : null
    if (newer) publish(library, 'prop', '먼저 고른 소품', '', propFiles(), { exportedAt: '2026-12-03T00:00:00.000Z' })
    const registered = (assetId: string) => existsSync(join(game, 'assets/characters', aixelAssetName(assetId)))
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
      const list = page.locator('.ai-list')
      const reread = page.getByRole('button', { name: '다시 읽기', exact: true })
      const install = page.getByRole('button', { name: '가져오기', exact: true })
      const issue = (name: string, reason: string) => list.getByText(`${name} · 가져오기 불가 · ${reason} · ${nextStep}`)
      for (const { folder, reason } of bundles) {
        expect(await page.evaluate((path) => window.wb.aixelPlan('map', path), folder)).toMatchObject({ status: 'blocked', why: reason })
      }

      if (newer && mode === 'damaged name after listing') {
        await list.getByRole('button', { name: /먼저 고른 소품/ }).click()
        const oldRow = list.getByRole('button', { name: /처음 돌담/ })
        await expect(oldRow).toBeVisible()
        const path = join(newer.folder, 'export.json')
        writeFileSync(path, tileJson({ ...JSON.parse(readFileSync(path, 'utf8')), name: '' }))
        await oldRow.click()
        await expect(page.locator('.ai-bar').getByRole('status'))
          .toContainText('export.json에서 지원하는 묶음의 종류, 출처와 이름을 확인하세요.', { timeout: 3000 })
        await expect(oldRow).toBeVisible()
        await expect(install).toBeDisabled()
        expect(registered(newer.assetId)).toBe(false)
      } else if (newer) {
        const oldRow = list.getByRole('button', { name: /처음 돌담/ })
        const status = page.locator('.ai-bar').getByRole('status')
        await list.getByRole('button', { name: /먼저 고른 소품/ }).click()
        await expect(oldRow).toBeVisible()
        await page.evaluate(() => {
          const mismatches: string[] = []
          document.body.dataset.editionMismatches = JSON.stringify(mismatches)
          new MutationObserver(() => {
            const list = document.querySelector('.ai-list')
            const bar = document.querySelector('.ai-bar')
            if (list?.textContent?.includes('처음 돌담') && bar?.textContent?.includes('wall.json의 조각 구성과 벽 높이')) {
              mismatches.push('새 묶음의 오류가 옛 행에 표시됨')
              document.body.dataset.editionMismatches = JSON.stringify(mismatches)
            }
          }).observe(document.body, { childList: true, subtree: true, characterData: true })
        })
        publish(library, 'wall', '다시 보낸 돌담', '', quarterWallFiles(65), { assetId: newer.assetId, exportVersion: 2 })
        await oldRow.click()
        await expect(status).toContainText('wall.json의 조각 구성과 벽 높이를 확인하세요.')
        await expect(list.getByRole('button', { name: /다시 보낸 돌담/ })).toBeVisible({ timeout: 3000 })
        await expect(page.locator('body')).toHaveAttribute('data-edition-mismatches', '[]')
        await expect(install).toBeDisabled()
        expect(registered(newer.assetId)).toBe(false)
      } else if (mode === 'single') {
        for (const [index, { name, reason }] of bundles.entries()) {
          await page.locator('.ai-list').getByRole('button', { name: new RegExp(name) }).click()
          const status = page.locator('.ai-bar').getByRole('status')
          await expect(status).toContainText(reason, { timeout: 3000 })
          await expect(status).toContainText(nextStep)
          await expect(install).toBeDisabled()
          await expect(page.getByText('묶음 읽는 중')).toHaveCount(0)
          await page.screenshot({ path: testInfo.outputPath(`single-${index}.png`) })
        }
      } else if (valid) {
        await page.getByRole('button', { name: '새로 4개 한꺼번에 가져오기' }).click()
        for (const { name, reason } of bundles) {
          await expect(issue(name, reason)).toBeVisible({ timeout: 3000 })
        }
        await expect(list.getByText('1개 가져옴', { exact: true })).toBeVisible()
        await expect(list.getByText(/정상 소품 · 가져오기 불가/)).toHaveCount(0)
        expect(registered(valid.assetId)).toBe(true)
        for (const { assetId } of bundles) expect(registered(assetId)).toBe(false)
        await expect(list.getByText('묶음 선택 필요', { exact: false })).toHaveCount(0)
        await page.screenshot({ path: testInfo.outputPath('batch.png') })

        const [wall, prop, top] = bundles
        await list.getByRole('button', { name: new RegExp(top.name) }).click()
        await test.step('rereading clears only the corrected wall warning', async () => {
          publish(library, 'wall', wall.name, '', quarterWallFiles(), { assetId: wall.assetId, exportVersion: 2 })
          await reread.click()
          await expect(issue(wall.name, wall.reason)).toHaveCount(0)
          await expect(issue(prop.name, prop.reason)).toBeVisible()
          await expect(issue(top.name, top.reason)).toBeVisible()
          expect(registered(wall.assetId)).toBe(false)
          await page.screenshot({ path: testInfo.outputPath('reread.png') })
        })
        await test.step('individual install clears only the installed prop warning', async () => {
          publish(library, 'prop', prop.name, '', propFiles(), { assetId: prop.assetId })
          await list.getByRole('button', { name: new RegExp(prop.name) }).click()
          await expect(issue(prop.name, prop.reason)).toBeVisible()
          await install.click()
          await expect(issue(prop.name, prop.reason)).toHaveCount(0)
          await expect(issue(top.name, top.reason)).toBeVisible()
          expect(registered(prop.assetId)).toBe(true)
          await page.screenshot({ path: testInfo.outputPath('installed.png') })
        })
      } else if (named) {
        await install.click()
        await expect(list.getByRole('button', { name: /돌담.*게임 1번째 묶음/ })).toBeVisible()
        publish(library, 'wall', '회색 벽', '', quarterWallFiles(65), { assetId: named.assetId, exportVersion: 2 })
        await reread.click()
        await expect(list.getByRole('button', { name: /돌담.*새 묶음/ })).toBeVisible()
        await list.getByRole('button', { name: '방 재료 새 묶음 1개 한꺼번에 가져오기' }).click()
        await expect(issue('돌담', 'wall.json의 조각 구성과 벽 높이를 확인하세요.')).toBeVisible()
        await expect(list.getByText(/회색 벽 · 가져오기 불가/)).toHaveCount(0)
        await page.screenshot({ path: testInfo.outputPath('named-update.png') })
      }
      if (mode === 'single') {
        for (const { assetId } of bundles) {
          expect(registered(assetId)).toBe(false)
        }
      }
    } finally {
      await app.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
}
