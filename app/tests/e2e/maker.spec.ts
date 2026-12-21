import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { PNG } from 'pngjs'
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyLegacyRoomMake, copyRoomExample, legacyRoom, registeredRoomPath, setGamePalette } from '../fixtures/rooms'
import { mapCanvas, mapCellPosition, mapTileHeight, type MapOutput } from '../../src/shared/maker/map'
import type { DecisionsFile, MapSpecFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import type { AppConfig } from '../../src/shared/types'
import type { AssetOverview } from '../../src/shared/overview'
import { IPC } from '../../src/shared/ipc'
import type { MigrationBatchCommand, MigrationEntry, MigrationScreenData, MigrationStatus } from '../../src/shared/migration'
import { MANUAL_AGENTS } from './agents-off'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

requirePrereqs('python')

const APP_DIR = join(__dirname, '..', '..')
const EXAMPLE = join(APP_DIR, '../examples/sprite-lab')
const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value))

test('an old making link explains how to migrate an item to aixel', async ({}, testInfo) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-m7b-legacy-'))
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    const game = join(root, 'game')
    copyRoomExample(APP_DIR, game)
    const char = 'iron_sword'
    cpSync(join(APP_DIR, 'tests/unit/fixtures/maker', char), join(game, 'art/make', char), { recursive: true })
    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config: AppConfig = {
      games: [{ id: 'example', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null,
      agents: MANUAL_AGENTS, last: { gameId: 'example', tab: 'assets', item: null }
    }
    writeJson(join(userData, 'config.json'), config)
    const { ELECTRON_RENDERER_URL: _devUrl, ...env } = process.env
    app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    const overview = await page.evaluate(() => window.wb.assetOverview('example'))
    expect(overview.makes.some((row) => row.char === char)).toBe(false)
    const migration = page.getByRole('menuitem', { name: 'aixel 일괄 이전', exact: true })
    const more = page.getByRole('button', { name: '더 보기', exact: true })
    const showOverview = async (next: AssetOverview) => {
      await app!.evaluate(({ BrowserWindow, ipcMain }, { channel, next }) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, () => next)
        BrowserWindow.getAllWindows()[0].setContentSize(1280, 800)
      }, { channel: IPC.assetOverview, next })
      await page.reload()
      await expect(page.getByRole('main', { name: '에셋 목록' })).toBeVisible()
    }
    await showOverview({ ...overview, makes: [], registered: [] })
    await expect(migration).toHaveCount(0)
    await expect(more).toHaveCount(0)
    // Open a legacy route via a stale list row. The detail screen still reads the real item through makerGet.
    const stale: AssetOverview = { ...overview, makes: [...overview.makes, {
      char, title: char, kind: 'item', state: 'draft', stage: null, task: '요청을 아직 저장하지 않았습니다',
      updatedAt: '2026-11-05T12:00:00.000Z', inGame: false, queued: null
    }] }
    await showOverview(stale)
    await more.click()
    await expect(migration).toBeVisible()
    await migration.press('Escape')
    await page.locator('[data-card="make:iron_sword"]').click()
    const detail = page.getByRole('region', { name: '에셋 한 장' })
    await detail.getByRole('button', { name: 'aixel로 옮기기' }).click()
    const migrationScreen = page.getByRole('main', { name: 'aixel 일괄 이전' })
    await expect(migrationScreen).toBeVisible()
    const source = { mode: 'game' as const, root: game, gameId: 'example' }
    const library = { root: join(root, 'library'), libraryId: 'test-library' }
    const first = 'art/make/iron_sword/first.aseprite'
    const last = 'art/make/iron_sword/last.aseprite'
    const deferred: Extract<MigrationStatus, { state: 'deferred' }> = {
      state: 'deferred', step: 'prepare', reason: 'ambiguous-source', message: '손질본이 둘입니다.', fix: '하나를 고르세요.',
      candidates: [first, last]
    }
    const entry = (entryId: string, name: string, status: MigrationStatus): MigrationEntry => ({
      entryId, status, assetId: null, prepared: null, comparison: null, registration: null, ownership: null, published: null,
      source: { name, kind: 'item', originalPath: `art/make/${entryId}`, files: {}, absentPaths: [], references: [],
        destination: { mode: 'draft', makerDir: `art/make/${entryId}` }, basis: { checks: [], inputs: [], evidence: [] } }
    })
    const data: MigrationScreenData = { copies: [{ source, library }], plans: [{
      plan: { version: 1, planId: 'plan', createdAt: '2026-11-05T12:00:00.000Z', source, library, retained: [], entries: [
        entry('waiting', '기다리는 아이템', { state: 'pending' }), entry(char, '손질본 고를 아이템', deferred)
      ] }, counts: { total: 2, complete: 0, deferred: 1, failed: 0, managed: 0 }, busy: false
    }] }
    await app.evaluate(({ ipcMain }, { list, batch, fixture, last }) => {
      const { data, deferred } = JSON.parse(fixture) as { data: MigrationScreenData; deferred: Extract<MigrationStatus, { state: 'deferred' }> }
      ipcMain.removeHandler(list)
      ipcMain.handle(list, () => data)
      ipcMain.removeHandler(batch)
      ipcMain.handle(batch, (_event, _gameId, command: MigrationBatchCommand) => {
        const { plan, counts } = data.plans[0]
        if (command.action === 'recheck') {
          const pick = command.entries[0]
          const entry = plan.entries.find(item => item.entryId === pick.entryId)!
          entry.status = { state: 'pending' }
          entry.queuedFrom = deferred
          entry.recheck = pick
          counts.deferred = 0
        }
        if (command.action === 'execute') {
          if (!plan.entries.some(entry => entry.recheck?.lastEdit === last)) throw new Error('Expected the revised pick')
          for (const entry of plan.entries) {
            entry.status = { state: 'complete', completedAt: new Date().toISOString() }
            delete entry.queuedFrom
          }
          counts.complete = plan.entries.length
        }
        return [{ root: plan.source.root, why: null }]
      })
    }, { list: IPC.migrationList, batch: IPC.migrationBatch, fixture: JSON.stringify({ data, deferred }), last })
    const plan = migrationScreen.getByRole('article', { name: 'game 계획' })
    const waiting = plan.getByText('기다리는 아이템', { exact: true })
    const waitingToggle = plan.getByText('대기 1개', { exact: true })
    const recheck = plan.getByRole('button', { name: '다시 조사', exact: true })
    const abandon = plan.getByRole('button', { name: '이 항목 그만두기' })
    const pick = plan.getByRole('combobox', { name: '손질본' })
    const shot = (name: string) => page.screenshot({ scale: 'css', path: testInfo.outputPath(`${name}.png`) })
    await expect(abandon).toBeEnabled()
    await shot('migration-priority')
    await expect.soft(waiting).toBeHidden({ timeout: 2000 })
    await expect.soft(waitingToggle).toBeVisible({ timeout: 2000 })
    expect(testInfo.errors).toHaveLength(0)
    await waitingToggle.click()
    await expect(waiting).toBeVisible()
    expect((await recheck.boundingBox())!.y).toBeLessThan((await waiting.boundingBox())!.y)
    await shot('migration-waiting')
    await waitingToggle.click()
    await expect(waiting).toBeHidden()

    await migrationScreen.getByRole('checkbox', { name: /game · 게임 사본/ }).check()
    await pick.selectOption(first)
    await recheck.click()
    await expect(plan.getByText('다시 조사함 · 「옮기기」에서 옮김', { exact: true })).toBeVisible()
    await expect(pick).toHaveValue(first)
    await expect(abandon).toBeVisible()
    await expect(waiting).toBeHidden()
    await pick.selectOption(last)
    await recheck.click()
    await expect(pick).toHaveValue(last)
    await expect(plan.getByRole('status')).toContainText('완료 0')
    await shot('migration-rechecked')
    await migrationScreen.getByRole('button', { name: '옮기기', exact: true }).click()
    await expect(plan.getByRole('status')).toContainText('완료 2')
    await migrationScreen.getByRole('button', { name: '에셋', exact: true }).click()
    await expect(detail.getByRole('button', { name: 'aixel로 옮기기' })).toBeVisible()
    await expect(detail.getByText('art/make/iron_sword', { exact: true })).toBeVisible()
    await expect(detail.getByText('spec.json을 읽을 수 없습니다', { exact: false })).toHaveCount(0)
    await page.screenshot({ scale: 'css', path: testInfo.outputPath('legacy-maker-aixel.png') })
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('replays real Sprite Lab 01, 02 and 05 through room registration', async ({}, testInfo) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-m7b-replay-'))
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    const game = join(root, 'game')
    copyRoomExample(APP_DIR, game)
    copyLegacyRoomMake(APP_DIR, game)
    cpSync(join(EXAMPLE, 'palettes'), join(game, 'palettes'), { recursive: true })
    const make = join(game, 'art/make')
    for (const name of ['draft_cave_rock', 'draft_cave_tiles', 'draft_cave_stone']) {
      cpSync(join(EXAMPLE, 'art/make', name), join(make, name), { recursive: true })
    }
    writeJson(join(make, '_game.json'), { version: 1, view: 'quarter', tileSize: 16 })
    const room = join(make, legacyRoom)
    const installed = registeredRoomPath(game, legacyRoom)
    rmSync(installed, { recursive: true })
    rmSync(join(room, 'registered.json'))
    const statusFile = join(room, 'status.json')
    const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', handled: ['d1'],
      candidates: ['01-design/design-v3.png'], outputs: [{ file: '01-design/design-v3.png', label: '후보 1' }] }
    for (const step of ['02-pixel', '05-map']) {
      status.steps[step] = { state: 'pending', attempt: 1, startedAt: null, endedAt: null,
        handled: [], outputs: [], candidates: [], checks: [], message: null }
    }
    writeJson(statusFile, status)
    const decisionsFile = join(room, 'decisions.json')
    const original = JSON.parse(readFileSync(decisionsFile, 'utf8'))
    writeJson(decisionsFile, { ...original, decisions: original.decisions.slice(0, 1) })
    const run = (tool: string, ...argv: string[]) =>
      execFileSync('python3', [join(APP_DIR, '../tools/map', tool), ...argv], { encoding: 'utf8' })
    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config: AppConfig = {
      games: [{ id: 'example', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null,
      agents: MANUAL_AGENTS, last: { gameId: 'example', tab: 'assets', item: null }
    }
    writeJson(join(userData, 'config.json'), config)
    const { ELECTRON_RENDERER_URL: _devUrl, ...env } = process.env
    app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    const shot = (name: string) => page.screenshot({ scale: 'css', path: testInfo.outputPath(name + '.png') })
    const roomTab = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true })
    const draft = page.getByRole('region', { name: '이 게임의 방' }).locator('.room-list-row', { hasText: legacyRoom })
    await roomTab.click()
    await page.getByRole('button', { name: '새 방 만들기', exact: true }).click()
    await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    const form = page.getByRole('main', { name: '새 방 만들기' })
    await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('m7b_doodle')
    await form.getByRole('textbox', { name: '설명', exact: true }).fill('바위 옆에 출입구가 있는 작은 방')
    await form.getByRole('button', { name: '세부 설정', exact: true }).click()
    await form.getByLabel('가로 칸', { exact: true }).fill('16')
    await form.getByLabel('세로 칸', { exact: true }).fill('12')
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const drawing = form.getByLabel('방 배치 낙서 캔버스', { exact: true })
    await form.getByRole('button', { name: '벽', exact: true }).click()
    const bounds = (await drawing.boundingBox())!
    await drawing.click({ position: { x: bounds.width * 0.5, y: bounds.height * 0.5 } })
    await form.getByRole('button', { name: '낙서 저장', exact: true }).click()
    await shot('sprite-lab-doodle')
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(make, 'm7b_doodle/requests/manifest.json'))).toBe(true)
    await roomTab.click()
    await draft.click()
    await expect(page.getByRole('img', { name: '후보 1', exact: true })).toBeVisible()
    await shot('sprite-lab-01')
    await page.getByRole('button', { name: '후보 1 받기 (1)', exact: true }).click()
    await expect.poll(() => readFileSync(decisionsFile, 'utf8')).toContain('design-v3.png')
    run('status.py', 'prepare', room)
    run('pixel.py', room, '--box', '169', '212', '1198', '599')

    await roomTab.click()
    await draft.click()
    const terrain = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
    await expect(terrain).toBeVisible()
    await shot('sprite-lab-02')
    const confirmTerrain = page.getByRole('button', { name: /^칸 색상표 확정/ })
    await expect(async () => {
      if (JSON.parse(readFileSync(statusFile, 'utf8')).steps['02-pixel'].state === 'done') return
      await confirmTerrain.click({ timeout: 2500 })
      await expect.poll(() => JSON.parse(readFileSync(statusFile, 'utf8')).steps['02-pixel'].state, { timeout: 2000 }).toBe('done')
    }).toPass({ timeout: 15000 })
    run('status.py', 'prepare', room)
    run('map.py', room)

    await roomTab.click()
    await draft.click()
    const placement = page.getByRole('region', { name: '방 배치 초안', exact: true })
    await expect(placement).toBeVisible()
    await shot('sprite-lab-05')
    const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
    await expect(confirm).toBeEnabled()
    await expect(async () => {
      if (JSON.parse(readFileSync(statusFile, 'utf8')).steps['05-map'].state === 'done') return
      await confirm.click({ timeout: 2500 })
      await expect.poll(() => JSON.parse(readFileSync(statusFile, 'utf8')).steps['05-map'].state, { timeout: 2000 }).toBe('done')
    }).toPass({ timeout: 15000 })
    const editor = page.getByRole('button', { name: '방 편집기에서 열기', exact: true })
    if (!existsSync(join(installed, 'asset.json'))) {
      const roomTool = page.getByRole('region', { name: '방 편집', exact: true })
      await expect(editor.or(roomTool)).toBeVisible()
      if (await editor.isVisible()) await editor.click()
      await expect(roomTool.getByLabel('방 칸 편집')).toBeVisible()
      const board = await roomTool.locator('.room-board').boundingBox()
      if (!board) throw new Error('The room board is missing')
      const settings = { size: [16, 12] as [number, number], view: 'quarter' as const, tileSize: 16 }
      const [fromX, fromY] = mapCellPosition(settings, 1, 1)
      const [toX, toY] = mapCellPosition(settings, 2, 2)
      const rock = roomTool.getByRole('button', { name: 'draft_cave_rock · 칸 (1, 1)', exact: true })
      await rock.click()
      const yOffset = mapTileHeight(settings) / 2 - 4
      await page.mouse.move(board.x + fromX + 8, board.y + fromY + yOffset)
      await page.mouse.down()
      await page.mouse.move(board.x + toX + 8, board.y + toY + yOffset, { steps: 6 })
      await page.mouse.up()
      await expect(roomTool.getByRole('button', { name: 'draft_cave_rock · 칸 (2, 2)', exact: true })).toBeVisible()
      await roomTool.getByRole('button', { name: '통행 확인', exact: true }).click()
      await shot('sprite-lab-placement')
      const publish = roomTool.getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ })
      await publish.click({ timeout: 5500 })
      await page.getByRole('button', { name: '확인하고 넣기' }).click()
    }
    await expect.poll(() => existsSync(join(installed, 'asset.json')), { timeout: 8000 }).toBe(true)
    expect(JSON.parse(readFileSync(join(installed, 'asset.json'), 'utf8'))).toMatchObject({ kind: 'map' })
    const map = JSON.parse(readFileSync(join(installed, 'map.json'), 'utf8'))
    expect(map.props).toHaveLength(4)
    expect(map.props).toEqual(expect.arrayContaining([expect.objectContaining({ x: 2, y: 2 })]))
    await roomTab.click()
    await expect(draft).toBeVisible()
    await shot('sprite-lab-installed')
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})

async function openForm(game: string, page: Page, name: string) {
  const roomTab = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true })
  await roomTab.click()
  await page.getByRole('button', { name: '새 방 만들기', exact: true }).click()
  await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 방 만들기' })
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill(name)
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('작은 마을과 흙길')
  const dir = join(game, 'art/make', name)
  return { dir, form, roomTab }
}

test.describe('방 구성과 배치', () => {
  let root: string
  let game: string
  let app: Awaited<ReturnType<typeof electron.launch>>
  let page: Page

  test.beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'wb-map-form-'))
    game = join(root, 'game')
    copyRoomExample(APP_DIR, game)
    const make = join(game, 'art/make')
    mkdirSync(make, { recursive: true })
    writeJson(join(make, '_game.json'), { version: 1, view: 'side', tileSize: 32 })
    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config: AppConfig = {
      games: [{ id: 'example', path: game, name: 'Sprite Lab', godotPath: null }],
      godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'example', tab: 'assets', item: null }
    }
    writeJson(join(userData, 'config.json'), config)
    const { ELECTRON_RENDERER_URL: _devUrl, ...env } = process.env
    app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
    page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
  })

  test.afterEach(async () => {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  })

  async function expectNoPageScroll(): Promise<void> {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
  }

  test('게임 설정에서 고른 팔레트로 저장한 방 초안을 시작한다', async () => {
    const name = 'palette_room'
    const { dir, form, roomTab } = await openForm(game, page, name)
    const start = form.getByRole('button', { name: '만들기 시작', exact: true })
    await expect(start).toBeDisabled()
    await form.getByRole('button', { name: '요청문 보기 · 작성 중으로 저장', exact: true }).click()
    await page.getByRole('button', { name: '요청문 닫기', exact: true }).click()
    await roomTab.click()
    await page.getByRole('region', { name: '이 게임의 방' }).locator('.room-list-row', { hasText: name }).click()
    await expect(start).toBeDisabled()

    const file = 'palettes/room.gpl'
    mkdirSync(join(game, 'palettes'), { recursive: true })
    writeFileSync(join(game, file), 'GIMP Palette\nName: room\n#\n32 80 32\n128 80 48\n')
    await form.getByRole('group', { name: '제작 설정 요약' }).getByRole('button', { name: /팔레트 고르기$/ }).click()
    const settings = page.getByRole('dialog', { name: 'Sprite Lab', exact: true })
    await settings.getByRole('radio', { name: '파일', exact: true }).check()
    await settings.getByLabel('게임 팔레트 파일', { exact: true }).fill(file)
    await settings.getByRole('button', { name: '닫기', exact: true }).last().click()
    await expect(start).toBeEnabled()
    await expect.poll(() => JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')).criteria.palette)
      .toEqual({ file, colors: ['#205020', '#805030'] })
    await start.click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  })

  test('완료된 낙서 방에서 다시 시작할 단계를 골라도 다시 요청 단추가 움직이지 않는다', async () => {
    setGamePalette(game)
    const name = 'completed_doodle_room'
    const { dir, form, roomTab } = await openForm(game, page, name)
    await form.getByRole('button', { name: '세부 설정', exact: true }).click()
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    await form.getByRole('button', { name: '벽', exact: true }).click()
    await form.getByLabel('방 배치 낙서 캔버스', { exact: true }).click()
    await form.getByRole('button', { name: '낙서 저장', exact: true }).click()
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    const manifest = join(dir, 'requests/manifest.json')
    await expect.poll(() => existsSync(manifest)).toBe(true)
    expect(JSON.parse(readFileSync(manifest, 'utf8')).roomDoodle).toBeDefined()
    const now = new Date().toISOString()
    const done: StepRecord = { state: 'done', attempt: 1, startedAt: now, endedAt: now,
      handled: [], outputs: [], candidates: [], checks: [], message: null }
    const status: StatusFile = { version: 1, char: name, updatedAt: now,
      manifestSha256: createHash('sha256').update(readFileSync(manifest)).digest('hex'),
      steps: { '01-design': done, '02-pixel': done, '05-map': done } }
    writeJson(join(dir, 'status.json'), status)

    await roomTab.click()
    await page.getByRole('region', { name: '이 게임의 방' }).locator('.room-list-row', { hasText: name }).click()
    await page.locator('.mk-room-redo > summary').click()
    const redo = page.getByRole('region', { name: '다시 요청', exact: true })
    const request = redo.getByRole('button', { name: /^다시 요청/ })
    const note = redo.getByText('디자인 후보가 확정된 뒤에는 다시 요청에도 보낸 낙서 판을 씁니다.', { exact: true })
    await redo.getByRole('textbox', { name: '고칠 점', exact: true }).fill('통로를 한 칸 넓게')
    await expect(request).toBeEnabled()
    await expect(note).toHaveCSS('visibility', 'hidden')
    const reserved = await note.boundingBox()
    const initial = await request.boundingBox()
    await redo.getByRole('button', { name: /방 콘셉트/ }).click()
    await expect(note).toBeVisible()
    expect(await note.boundingBox()).toEqual(reserved)
    expect(await request.boundingBox()).toEqual(initial)
    await redo.getByRole('button', { name: /칸 색상표/ }).click()
    await expect(note).toBeHidden()
    expect(await request.boundingBox()).toEqual(initial)
  })

  test('상세 설정에서 저장한 방은 다음 빠른 요청으로 덮어쓰지 않는다', async () => {
    setGamePalette(game)
    await app.evaluate(({ ipcMain }, channel) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown
      const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
      const send = handlers.get(channel)
      if (!send) throw new Error('makerSend handler missing')
      let fail = true
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (event, ...args: unknown[]) => {
        if (!fail) return send(event, ...args)
        fail = false
        return { ok: false, problems: [{ field: 'request', message: '시험 요청 저장 실패' }] }
      })
    }, IPC.makerSend)
    const roomTab = page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true })
    const fill = async (name: string, description: string) => {
      await page.getByRole('button', { name: '새 방 만들기', exact: true }).click()
      await page.getByLabel('방 이름', { exact: true }).fill(name)
      await page.getByRole('textbox', { name: '어떤 방인가요?', exact: true }).fill(description)
      await page.getByRole('button', { name: '방 콘셉트 요청하기', exact: true }).click()
    }
    await roomTab.click()
    await fill('first_room', '첫 번째 방 기록')
    await expect(page.getByRole('alert').filter({ hasText: '시험 요청 저장 실패' })).toBeVisible()
    await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    await page.getByRole('button', { name: '만들기 시작', exact: true }).click()
    const first = join(game, 'art/make/first_room')
    const files = ['spec.json', 'requests/manifest.json']
    await expect.poll(() => existsSync(join(first, files[1]))).toBe(true)
    expect(existsSync(join(first, 'status.json'))).toBe(false)
    const before = files.map(file => readFileSync(join(first, file), 'utf8'))
    await roomTab.click()
    await fill('second_room', '두 번째 방 기록')
    const second = join(game, 'art/make/second_room')
    await expect.poll(() => existsSync(join(second, files[1]))).toBe(true)
    expect(files.map(file => readFileSync(join(first, file), 'utf8'))).toEqual(before)
    expect(readFileSync(join(second, files[0]), 'utf8')).toContain('두 번째 방 기록')
  })

  test('쿼터뷰 방은 홀수 타일을 거부하고 재료 없이 마름모 격자를 쓴다', async () => {
    setGamePalette(game)
    const { dir, form } = await openForm(game, page, 'quarter_map')
    await form.getByRole('button', { name: '세부 설정', exact: true }).click()
    await form.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    const tile = page.getByLabel('한 칸 크기 (px)', { exact: true })
    await tile.fill('15')
    await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
    await expect(page.getByText('쿼터뷰의 한 칸 크기는 짝수로 정하세요.')).toBeVisible()
    const start = form.getByRole('button', { name: '만들기 시작', exact: true })
    await expect(start).toBeDisabled()
    await expect(page.getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true })).toBeDisabled()
    expect(existsSync(dir)).toBe(false)
    await tile.fill('16')
    await tile.blur()
    await expect.poll(() => JSON.parse(readFileSync(join(game, 'art/make/_game.json'), 'utf8'))).toMatchObject({ tileSize: 16, view: 'quarter' })
    await form.getByRole('button', { name: '자세히 정하기 접기', exact: true }).click()
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    await form.getByLabel('가로 칸', { exact: true }).fill('7')
    await expect(form.getByText('방 크기 확인 필요', { exact: true })).toBeVisible()
    await form.getByLabel('가로 칸', { exact: true }).fill('8')
    await form.getByLabel('세로 칸', { exact: true }).fill('10')
    const guide = form.getByRole('img', { name: '방 칸 구성', exact: true })
    await expect(guide.locator('path')).toHaveCount(80)
    await expect(guide).toHaveAttribute('viewBox', '0 0 144 72')
    await expect(guide.locator('path').first()).toHaveAttribute('d', /l8 4l-8 4l-8 -4z/)
    await expectNoPageScroll()
    await start.click()
    await expect.poll(() => existsSync(join(dir, 'spec.json'))).toBe(true)
    const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MapSpecFile
    expect(spec.map).toMatchObject({ size: [8, 10], tileSize: 16, view: 'quarter', tilesets: [], props: [] })
  })

  test('128×96 배치의 마지막 칸을 4배로 확대해 칠한다', async () => {
    setGamePalette(game)
    const { dir, form, roomTab } = await openForm(game, page, 'large_colour_map')
    await form.getByRole('button', { name: '세부 설정', exact: true }).click()
    await form.getByLabel('가로 칸', { exact: true }).fill('128')
    await form.getByLabel('세로 칸', { exact: true }).fill('96')
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
    const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MapSpecFile
    const now = new Date().toISOString()
    const output: MapOutput = { version: 1, size: [128, 96], tileSize: 32, view: 'side',
      terrains: [{ id: 'color:#205020', name: '#205020', color: '#205020' }, { id: 'color:#805030', name: '#805030', color: '#805030' }],
      terrain: Array.from({ length: 96 }, () => Array.from({ length: 128 }, () => 'color:#205020')), props: [],
      missingTilesets: [{ a: 'color:#205020', b: 'color:#805030' }], junctions: 0, preview: { size: mapCanvas(spec.map), origin: [0, 0] } }
    writeFileSync(join(dir, 'map.json'), JSON.stringify(output))
    const preview = new PNG({ width: 128, height: 96 })
    preview.data.fill(255)
    writeFileSync(join(dir, 'map-preview.png'), PNG.sync.write(preview))
    const status: StatusFile = { version: 1, char: spec.char, updatedAt: now,
      manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
      steps: Object.fromEntries(['01-design', '02-pixel', '05-map'].map((id): [string, StepRecord] => [id, {
        state: id === '05-map' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [],
        outputs: id === '05-map' ? [{ file: 'map-preview.png', label: '배치 미리보기' }, { file: 'map.json', label: 'Godot용 배치 초안' }] : [],
        checks: id === '05-map' ? [{ id: 'terrain', ok: true, detail: '모든 칸을 채웠습니다.' }] : [], message: null
      }])) }
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
    await roomTab.click()
    await page.getByRole('region', { name: '이 게임의 방' }).locator('.room-list-row', { hasText: 'large_colour_map' }).click()
    await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^배치 초안/ }).click()
    const result = page.getByRole('region', { name: '방 배치 초안', exact: true })
    await expect(result.getByText('바닥 전체 · 색 블록', { exact: true })).toBeVisible()
    await expect(result.getByText(/이어 줄 타일셋 없음/)).toHaveCount(0)
    await result.getByRole('button', { name: '칸과 소품 편집', exact: true }).click()
    const terrain = result.getByLabel('칠할 지형', { exact: true })
    await expect(terrain.locator('option')).toHaveText(['색 1', '색 2'])
    await terrain.selectOption('color:#805030')
    await expect(result.locator('.mk-map-swatch')).toHaveCSS('background-color', 'rgb(128, 80, 48)')
    await page.locator('.view-bar').getByRole('group', { name: '방 배율', exact: true }).getByRole('button', { name: '4배', exact: true }).click()
    const mapStage = result.locator('.mk-map-stage')
    const overflow = await mapStage.evaluate((el) => {
      const box = el as unknown as { scrollLeft: number; scrollTop: number; scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number }
      box.scrollLeft = box.scrollWidth
      box.scrollTop = box.scrollHeight
      return [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight]
    })
    expect(overflow[0]).toBeGreaterThan(0)
    expect(overflow[1]).toBeGreaterThan(0)
    const svg = result.getByLabel('방 편집 그림', { exact: true })
    const lastCell = await svg.evaluate((el) => {
      const drawing = el as SVGSVGElement
      const point = drawing.createSVGPoint()
      point.x = 127.5 * 32
      point.y = 95.5 * 32
      const screen = point.matrixTransform(drawing.getScreenCTM()!)
      return { x: screen.x, y: screen.y }
    })
    await page.mouse.click(lastCell.x, lastCell.y)
    await expect(result.getByRole('button', { name: '지형 칸', exact: true })).toHaveAttribute('aria-description', /현재 127, 95/)
    await expectNoPageScroll()
    await page.locator('.view-bar').getByRole('group', { name: '방 배율', exact: true }).getByRole('button', { name: '맞춤', exact: true }).click()
    await expect(svg).toBeInViewport({ ratio: 1 })
    await expectNoPageScroll()
    await page.getByRole('region', { name: '다시 요청' }).getByRole('button', { name: '다시 요청', exact: true }).click()
    const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
    expect(fix).toMatchObject({ kind: 'fix', edits: { terrain: [{ x: 127, y: 95, terrain: 'color:#805030' }], props: [] } })
    await page.screenshot({ path: test.info().outputPath('map-compact.png') })
  })
})
