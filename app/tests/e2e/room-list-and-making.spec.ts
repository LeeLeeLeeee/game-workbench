import { expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from '../fixtures/launch'
import { copyLegacyRoomMake, copyRoomExample, legacyRoom, registeredRoomPath } from '../fixtures/rooms'
import type { StatusFile } from '../../src/shared/maker/files'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'
import { mapRoom, newMapRoom, openMapRoom } from '../fixtures/game-map'

const APP_DIR = join(__dirname, '..', '..')
const EXAMPLE = join(APP_DIR, '../examples/sprite-lab')
const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value))

test('lists rooms, reviews their three making steps and accepts prop-only edits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-list-'))
  let app: ElectronApplication | undefined
  try {
    const game = join(root, 'game')
    copyRoomExample(APP_DIR, game)
    copyLegacyRoomMake(APP_DIR, game)
    cpSync(join(EXAMPLE, 'palettes'), join(game, 'palettes'), { recursive: true })
    const make = join(game, 'art/make')
    for (const name of ['draft_cave_rock', 'draft_cave_tiles']) {
      cpSync(join(EXAMPLE, 'art/make', name), join(make, name), { recursive: true })
    }
    const tilesManifest = join(registeredRoomPath(game, 'draft_cave_tiles'), 'asset.json')
    writeJson(tilesManifest, { ...JSON.parse(readFileSync(tilesManifest, 'utf8')), displayName: '동굴 타일' })
    writeJson(join(make, 'draft_cave_rock/_display.json'), { name: '동굴 바위' })
    writeJson(join(make, '_game.json'), { version: 1, view: 'quarter', tileSize: 16 })
    const room = join(make, legacyRoom)
    const saved = join(game, 'assets/characters/saved_cellar')
    cpSync(registeredRoomPath(game, legacyRoom), saved, { recursive: true })
    const savedFile = join(saved, 'asset.json')
    writeJson(savedFile, { ...JSON.parse(readFileSync(savedFile, 'utf8')), displayName: '돌계단 지하실' })
    mkdirSync(join(make, 'saved_cellar'))
    writeJson(join(make, 'saved_cellar/room-checks.json'), { schemaVersion: 1, checks: [
      { version: 1, sceneOpenedAt: '2026-12-07T00:00:00Z' },
      { version: 2, tried: { result: 'problem', note: '출구가 막혀요', at: '2026-12-07T01:00:00Z' } },
    ] })
    rmSync(registeredRoomPath(game, legacyRoom), { recursive: true })
    rmSync(join(room, 'registered.json'))
    const statusFile = join(room, 'status.json')
    const initial = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
    const decisionsFile = join(room, 'decisions.json')
    const originalDecisions = JSON.parse(readFileSync(decisionsFile, 'utf8'))
    writeJson(decisionsFile, { ...originalDecisions, decisions: originalDecisions.decisions.filter((d: { id: string }) => d.id !== 'd3') })
    const progress = structuredClone(initial)
    progress.steps['05-map'].state = 'needs_review'
    progress.steps['05-map'].handled = []
    writeJson(statusFile, progress)
    const { terrains, terrain } = JSON.parse(readFileSync(join(room, 'map.json'), 'utf8'))
    writeJson(join(room, '02-pixel/terrain.json'), { version: 1, terrains, terrain })

    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config: AppConfig = {
      games: [{ id: 'example', path: game, name: 'Sprite Lab', godotPath: null }],
      godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'example', tab: 'assets', item: null }
    }
    writeJson(join(userData, 'config.json'), config)
    const testApp = join(root, 'app')
    cpSync(join(APP_DIR, 'out'), join(testApp, 'out'), { recursive: true })
    // The app reads resources/icon.png at start (7089da3f); without it the window never opens.
    cpSync(join(APP_DIR, 'resources'), join(testApp, 'resources'), { recursive: true })
    cpSync(join(APP_DIR, 'package.json'), join(testApp, 'package.json'))
    symlinkSync(join(APP_DIR, 'node_modules'), join(testApp, 'node_modules'), 'dir')
    symlinkSync(join(APP_DIR, '..', 'tools'), join(root, 'tools'), 'dir')
    app = await launchApp(userData, { cwd: testApp })
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 960))
    const capture = async (name: string): Promise<void> => {
      const dir = process.env.WB_W2_SHOTS
      if (dir) await page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' })
    }

    const roomTab = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true })
    await roomTab.click()
    const list = page.getByRole('region', { name: '이 게임의 방' })
    const issue = mapRoom(page, '돌계단 지하실')
    await expect(issue).toContainText('문제')
    await issue.locator('.gm-card').click()
    await expect(list.locator('.gm-menu')).toContainText('2판 · 문제 있음 · 출구가 막혀요')
    await page.keyboard.press('Escape')
    const filters = page.getByRole('group', { name: '상태로 걸러 보기' })
    await filters.getByRole('button', { name: '문제 1', exact: true }).click()
    await expect(list.locator('.gm-room:not([data-dim])')).toHaveCount(1)
    await expect(page.getByRole('textbox', { name: '방 이름' })).toHaveCount(0)
    await newMapRoom(page)
    await expect(list).toHaveCount(0)
    await page.getByRole('button', { name: '게임 지도', exact: true }).click()
    await expect(filters.getByRole('button', { name: '문제 1' })).toHaveAttribute('aria-pressed', 'true')
    await filters.getByRole('button', { name: '전체 2', exact: true }).click()
    await newMapRoom(page)
    const start = page.getByRole('button', { name: '방 콘셉트 요청하기' })
    const material = page.getByRole('button', { name: '소품 · 동굴 바위 · 안 씀', exact: true })
    // W60d (f5c4b7bb): a game with one fitting tileset starts the new room with it in use.
    const tiles = page.getByRole('button', { name: '타일셋 · 동굴 타일 · 씀', exact: true })
    await expect(start).toBeDisabled()
    const name = page.getByRole('textbox', { name: '방 이름', exact: true })
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveAccessibleDescription('이름 필요')
    await name.fill('작성 중인 방')
    await roomTab.click()
    await newMapRoom(page)
    await expect(name).toHaveValue('작성 중인 방')
    const todoTab = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ })
    const description = page.getByRole('textbox', { name: '어떤 방인가요?', exact: true })
    await description.fill('이어 쓸 설명')
    await todoTab.click()
    await roomTab.click()
    await newMapRoom(page)
    await expect(name).toHaveValue('작성 중인 방')
    await expect(description).toHaveValue('이어 쓸 설명')
    const materials = page.locator('.room-list-panel details', { hasText: '쓸 재료' })
    await expect(materials).toHaveJSProperty('open', false)
    await materials.locator('summary').click()
    await expect(material).toHaveAttribute('aria-pressed', 'false')
    await expect(tiles).toHaveAttribute('aria-pressed', 'true')
    await capture('1-list')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 760))
    await expect(start).toBeInViewport()
    await capture('g2-room-materials')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 960))

    await page.getByRole('button', { name: '게임 지도', exact: true }).click()
    const draft = list.locator('.gm-room', { hasNotText: '돌계단 지하실' })
    await openMapRoom(draft)
    const stages = page.getByRole('list', { name: '제작 단계' })
    await stages.getByRole('button', { name: /^방 콘셉트/ }).click()
    const openTerrain = page.getByRole('button', { name: '칸 색상표 보기', exact: true })
    await expect(openTerrain).toBeVisible()
    await capture('2-1-concept-confirmed')
    await openTerrain.click()
    const terrainReview = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
    await expect(terrainReview.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
    const terrainNext = page.getByRole('button', { name: '배치 초안 보기', exact: true })
    const terrainConfirm = page.getByRole('button', { name: /^칸 색상표 확정/ })
    await expect(terrainNext).toHaveClass(/btn-primary/)
    await expect(terrainConfirm).toHaveCount(0)
    const checkRow = page.getByRole('region', { name: '자동 검사' }).getByRole('listitem').first()
    const checkBadge = checkRow.getByText('통과', { exact: true })
    await expect(checkBadge).toBeVisible()
    const badge = await checkBadge.boundingBox()
    const label = await checkRow.locator('.check-label').boundingBox()
    expect(badge?.width).toBeLessThan(70)
    expect(badge && label ? label.x - badge.x - badge.width : null).toBeLessThan(20)
    await capture('2-2c-confirmed')

    await terrainNext.click()
    const placement = page.getByRole('region', { name: '방 배치 초안', exact: true })
    await expect(placement.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
    await expect(placement.getByRole('img', { name: /^옮긴 소품 / })).toHaveCount(0)
    const mapViews = placement.getByRole('group', { name: '방 보기' })
    const conceptView = mapViews.getByRole('button', { name: '방 콘셉트' })
    const placementChecks = page.getByRole('region', { name: '자동 검사' })
    const sidebarX = (await placementChecks.boundingBox())?.x
    expect(sidebarX).toBeDefined()
    for (const group of [mapViews, page.getByRole('group', { name: '방 배율' })]) {
      const box = await group.boundingBox()
      expect(box && box.x + box.width).toBeLessThanOrEqual(sidebarX!)
    }
    const viewPosition = await conceptView.boundingBox()
    expect(viewPosition?.height).toBeGreaterThanOrEqual(36)
    await capture('2-3-draft')
    await placement.getByRole('button', { name: '칸과 소품 편집', exact: true }).click()
    await expect(conceptView).toBeDisabled()
    expect(await conceptView.boundingBox()).toEqual(viewPosition)
    const checksTop = (await placementChecks.boundingBox())?.y
    expect(checksTop).toBeDefined()
    const firstProp = placement.getByRole('button', { name: /^소품 1 / })
    await firstProp.press('ArrowRight')
    await expect(page.getByText('반영 안 한 수정 1개', { exact: true })).toBeVisible()
    expect((await placementChecks.boundingBox())?.y).toBe(checksTop)
    await expect(page.getByRole('region', { name: '다시 요청' }).getByRole('button', { name: '다시 요청', exact: true })).toBeEnabled()
    await expect(page.getByLabel('소품 1개 함께 보내기')).toBeChecked()
    const placementConfirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
    const editReason = '미반영 수정 · 다시 요청 또는 되돌리기'
    await expect(placementConfirm).toBeDisabled()
    await expect(placementConfirm).toHaveAccessibleDescription(editReason)
    await expect(page.locator('.screen-head').getByText(editReason, { exact: true })).toBeVisible()
    await capture('2-3a-fix')
    await placement.getByRole('button', { name: '견주기', exact: true }).click()
    await expect(firstProp).toHaveCount(0)
    await expect(placement.getByRole('img', { name: /^옮긴 소품 / })).toHaveCount(1)
    await capture('2-3a-fix-compare')

    await todoTab.click()
    await expect(placement).toBeVisible()
    const fit = page.getByRole('group', { name: '방 배율' }).getByRole('button', { name: '맞춤', exact: true })
    const editing = placement.getByRole('button', { name: '칸과 소품 편집', exact: true })
    await editing.click()
    await expect(editing).toHaveAttribute('aria-pressed', 'true')
    await fit.click()
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '방 전체 보기', exact: true }).click()
    await expect(editing).toHaveAttribute('aria-pressed', 'true')
    await expect(firstProp).toBeVisible()
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('반영 안 한 수정 1개', { exact: true })).toBeVisible()
    await capture('g2-full-room')
    await page.getByRole('button', { name: '할 일로 돌아가기', exact: true }).click()
    await expect(editing).toHaveAttribute('aria-pressed', 'true')
    await expect(firstProp).toBeVisible()
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '방 전체 보기', exact: true })).toBeVisible()

    await roomTab.click()
    const unconfirmed = structuredClone(progress)
    unconfirmed.steps['02-pixel'].state = 'needs_review'
    unconfirmed.steps['05-map'].state = 'pending'
    writeJson(statusFile, unconfirmed)
    await expect(draft).toContainText('칸 색상표')
    await openMapRoom(draft)
    await expect(terrainReview.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
    await expect(terrainConfirm).toBeEnabled()
    await expect(terrainNext).toHaveCount(0)
    await capture('2-2-colour')

    await todoTab.click()
    await terrainReview.getByRole('button', { name: '칸 편집', exact: true }).click()
    const terrainColor = terrainReview.getByRole('group', { name: '칠할 지형', exact: true })
    await terrainColor.getByRole('button').nth(1).click()
    const selectedColor = await terrainColor.getAttribute('data-value') ?? ''
    expect(selectedColor).not.toBe('')
    await fit.click()
    await capture('g2-todo-terrain')
    await page.getByRole('button', { name: '방 전체 보기', exact: true }).click()
    await expect(terrainColor).toBeVisible()
    await expect(terrainColor).toHaveAttribute('data-value', selectedColor)
    await expect(fit).toHaveAttribute('aria-pressed', 'true')
    await capture('g2-full-terrain')
    await page.getByRole('button', { name: '할 일로 돌아가기', exact: true }).click()
    await expect(terrainColor).toHaveAttribute('data-value', selectedColor)

    await roomTab.click()
    const failed = structuredClone(progress)
    const cause = '방 윤곽이 격자 위에서 잘렸습니다.'
    failed.steps['02-pixel'] = { ...failed.steps['02-pixel'], state: 'failed', message: cause,
      checks: [{ id: 'fits', ok: false, detail: cause }], outputs: [] }
    failed.steps['05-map'].state = 'pending'
    writeJson(statusFile, failed)
    await expect(draft).toContainText('문제')
    await openMapRoom(draft)
    const retry = page.getByRole('button', { name: '방 콘셉트 다시 요청', exact: true })
    await expect(retry).toHaveCount(1)
    await expect(retry).toBeVisible()
    await expect(terrainConfirm).toBeDisabled()
    await expect(terrainConfirm).toHaveAccessibleDescription(/방 콘셉트 다시 요청 필요/)
    const failedPicture = page.getByRole('img', { name: '칸 색상표의 원본 방 콘셉트', exact: true })
    await expect(failedPicture).toBeVisible()
    await expect.poll(async () => (await failedPicture.boundingBox())?.height ?? 0).toBeGreaterThan(200)
    await capture('2-2b-fail')

    await roomTab.click()
    const candidate = structuredClone(failed)
    candidate.steps['01-design'] = { ...candidate.steps['01-design'], state: 'needs_review', handled: [],
      candidates: ['01-design/design-v1.png', '01-design/design-v3.png'],
      outputs: [{ file: '01-design/design-v1.png', label: '후보 1' }, { file: '01-design/design-v3.png', label: '후보 2' }] }
    candidate.steps['02-pixel'].state = 'pending'
    writeJson(decisionsFile, { ...originalDecisions, decisions: originalDecisions.decisions.filter((d: { id: string }) => d.id === 'd1') })
    writeJson(statusFile, candidate)
    await expect(draft).toContainText('방 콘셉트')
    await openMapRoom(draft)
    await expect(page.getByRole('img', { name: /^후보 [12]$/ })).toHaveCount(2)
    await expect(page.getByRole('img', { name: '후보 1', exact: true })).toBeVisible()
    await capture('2-1-concept')

    await roomTab.click()
    await newMapRoom(page)
    await name.fill('개울 방')
    await description.fill('개울 주변이 트인 방')
    await expect(start).toBeEnabled()
    await page.locator('.room-list-panel details summary', { hasText: '쓸 재료' }).click()
    await material.click()
    await expect(material).toHaveCount(0)
    await expect(page.getByRole('button', { name: '소품 · 동굴 바위 · 씀', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(tiles).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'aixel에서 가져오기', exact: true }).click()
    const extra = registeredRoomPath(game, 'second_tiles')
    cpSync(registeredRoomPath(game, 'draft_cave_tiles'), extra, { recursive: true })
    writeJson(join(extra, 'asset.json'), { ...JSON.parse(readFileSync(tilesManifest, 'utf8')), displayName: '새 타일' })
    writeJson(join(extra, '.workbench-registration'), {
      version: 1, kind: 'tileset', source: { type: 'asset-tool', libraryId: 'tiles' },
      materials: { upper: { source: 'words', description: '돌' }, lower: { source: 'words', description: '흙' } }
    })
    await page.getByRole('button', { name: '새 방으로 돌아가기', exact: true }).click()
    await expect(name).toHaveValue('개울 방')
    await expect(description).toHaveValue('개울 주변이 트인 방')
    await materials.locator('summary').click()
    await expect(page.getByRole('button', { name: '소품 · 동굴 바위 · 씀', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(tiles).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '타일셋 · 새 타일 · 안 씀', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await start.click()
    await expect(page.getByText('개울 방', { exact: true }).first()).toBeVisible()
    await expect.poll(() => readFileSync(join(make, 'gaeul_bang/spec.json'), 'utf8')).toContain('draft_cave_rock')
    expect(readFileSync(join(make, 'gaeul_bang/spec.json'), 'utf8')).toContain('draft_cave_tiles')
    const header = page.locator('.screen-head')
    await expect(header.getByText('요청 저장됨', { exact: true })).toBeVisible()
    await expect(header.getByRole('button', { name: '실행', exact: true })).toBeEnabled()
    const copy = page.getByRole('button', { name: '작업 지시 복사', exact: true })
    await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true, value: async () => { throw new Error('clipboard unavailable') }
    }))
    await copy.click()
    await expect(copy.locator('..').getByRole('status')).toHaveText('복사 실패 · 직접 실행하기에서 복사')
    await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true, value: async (text: string) => { if (!text.trim()) throw new Error('empty prompt') }
    }))
    await copy.click()
    await expect(copy.locator('..').getByRole('status')).toHaveText('복사됨')

    writeJson(join(make, '_game.json'), { version: 1, view: 'quarter', tileSize: 32 })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 760))
    await roomTab.click()
    await newMapRoom(page)
    const fallback = page.getByText('쿼터뷰 32px 0개 · 없으면 색 블록 바닥', { exact: true })
    await expect(fallback).toBeVisible()
    await expect(start).toBeInViewport()
    await name.fill('이어 만들 방')
    await capture('g2-room-without-tiles')
    await page.locator('.room-list-panel').getByRole('button', { name: 'aixel에서 가져오기', exact: true }).click()
    await page.getByRole('button', { name: '새 방으로 돌아가기', exact: true }).click()
    await expect(name).toHaveValue('이어 만들 방')
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
