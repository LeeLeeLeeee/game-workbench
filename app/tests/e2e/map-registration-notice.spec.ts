import { expect, test, type ElectronApplication, type Locator } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { sha256File } from '../../src/main/infra/jsonStore'
import type { AppConfig } from '../../src/shared/types'
import type { StatusFile } from '../../src/shared/maker/files'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { launchApp } from '../fixtures/launch'
import { copyFinishedRoomTiles, copyLegacyRoomMake, copyRoomExample, legacyRoom, placementPath, prepareRevisedRoom, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

requirePrereqs('python')

const appDir = join(__dirname, '../..')
/** Since W43 the room's missing game support shows as the code handoff, not as a warning sentence. */
const compatibility = /코드 AI에게 보내세요\.$/
const notice = '제작본이 게임보다 새로움 · 게임에 다시 넣으세요'

/** W60d: the fixture game holds the app's add-on, so only a marker without map versions asks for the code AI. */
const readsNoAppRooms = (game: string) => writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [] }))

const roomTest = test.extend<{ room: { game: string; start: (onStart?: (app: ElectronApplication) => Promise<void>) => ReturnType<ElectronApplication['firstWindow']> } }>({
  room: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-map-notice-e2e-'))
    let app: ElectronApplication | undefined
    try {
      const game = join(root, 'game')
      const userData = join(root, 'userData')
      copyRoomExample(appDir, game)
      copyLegacyRoomMake(appDir, game)
      mkdirSync(userData)
      const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room', godotPath: null }], godotPath: null,
        agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'todo', item: null } }
      writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
      await use({ game, start: async (onStart) => {
        app = await launchApp(userData)
        await onStart?.(app)
        return app.firstWindow()
      } })
    } finally {
      await app?.close()
      rmSync(root, { recursive: true, force: true })
    }
  }
})

/** The notice is one the button names in aria-describedby, wherever the screen puts it. */
async function expectPublishNotice(button: Locator, pattern: string | RegExp) {
  await expect(async () => {
    const ids = (await button.getAttribute('aria-describedby'))?.split(' ').filter(Boolean) ?? []
    expect(ids).not.toHaveLength(0)
    const described = button.page().locator(ids.map((id) => `[id="${id}"]`).join(', '))
    await expect(described.getByText(pattern, { exact: true }).first()).toBeVisible({ timeout: 1000 })
  }).toPass()
}

function prepareReviewedRevision(game: string) {
  prepareRevisedRoom(game)
  const map = JSON.parse(readFileSync(join(game, 'art/make', legacyRoom, 'map.json'), 'utf8'))
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify({ ...map, terrainEdits: [] }))
}

function copyRoomMaterials(game: string) {
  for (const dependency of [roomTiles, 'draft_cave_rock']) {
    cpSync(join(appDir, '../examples/sprite-lab/art/make', dependency), join(game, 'art/make', dependency), { recursive: true })
  }
}

roomTest('explains legacy registration migration and points to room editing', async ({ room: { game, start } }) => {
  copyRoomMaterials(game)
  readsNoAppRooms(game)
  const installed = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(installed)
  const page = await start()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${legacyRoom}"]`).click()
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  await expect(editor.getByRole('button', { name: '등록 기록 이전만', exact: true })).toBeEnabled()
  await expect(editor.getByRole('listitem').filter({ hasText: 'map.json' })).toContainText('게임 파일이 제작 결과와 같음')
  await editor.getByRole('button', { name: '등록 기록 옮기고 편집하기' }).click()

  await expect(editor.getByText('등록 기록을 옮겼습니다. 방을 고쳐 다시 넣을 수 있습니다.')).toBeVisible()
  const gameStatus = editor.locator('.screen-head-status').filter({ hasText: '게임에 넣은 것과 다름' })
  await expect(gameStatus).toContainText('옛 방에 없던 통행 정보가 작업 파일에 추가됐습니다.')
  expect(readFileSync(installed)).toEqual(before)
  await expect(editor.getByRole('group', { name: '방 편집 도구' })).toBeVisible()
  // The room editor's 넣기 button names the saved version it puts in.
  await expectPublishNotice(editor.getByRole('region', { name: 'Godot에서 해 보기' })
    .getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ }), compatibility)
})

roomTest('approves an archived v1 generation and publishes the confirmed revision from Todo', async ({ room: { game, start } }) => {
  const maker = join(game, 'art/make', legacyRoom)
  const statusFile = join(maker, 'status.json')
  const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  const final = status.steps['05-map']
  const archiveName = '_attempt-' + final.attempt
  const archive = join(maker, '05-map', archiveName)
  mkdirSync(join(archive, '_attempt-outputs'), { recursive: true })
  const outputs = ['map.json', 'map-preview.png'].map(source => {
    const path = '_attempt-outputs/' + source
    cpSync(join(maker, source), join(archive, path))
    return { source, archive: path, sha256: sha256File(join(archive, path)) }
  })
  writeFileSync(join(archive, '_attempt-map-archive.json'), JSON.stringify({
    version: 1, attempt: final.attempt, startedAt: final.startedAt, endedAt: final.endedAt,
    placementSha256: sha256File(join(registeredRoomPath(game, legacyRoom), '05-map/placement.json')), outputs
  }))
  final.attempt += 1
  final.startedAt = '2099-01-01T01:00:00.000Z'
  final.endedAt = '2099-01-01T01:01:00.000Z'
  writeFileSync(statusFile, JSON.stringify(status))
  prepareReviewedRevision(game)
  const registeredMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registeredMap)
  const page = await start()

  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  const review = todo.getByRole('region', { name: '내가 확인할 것', exact: true })
  const reviewRow = review.getByRole('button', { name: /draft_cave_arena/ })
  await expect(reviewRow).toContainText('등록 경로와 근거를 확인하고 이전하세요')
  await reviewRow.click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText(`지난 시도 보관본과 일치 · 05-map/${archiveName}/_attempt-outputs/map.json`)
  await expect(page.getByText('등록 기록을 새 형식으로 옮깁니다. 게임에서 쓰는 파일은 그대로 둡니다.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
  const header = page.locator('.screen-head')
  await expect(header.getByRole('status')).toHaveText('등록 기록을 옮겼습니다 · 확정한 결과는 아직 게임에 없습니다')
  await expect(reviewRow).toContainText(notice)
  await expect(reviewRow).toHaveAttribute('aria-current', 'true')
  expect(readFileSync(registeredMap)).toEqual(before)
  await header.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()

  await expect(todo).toBeVisible()
  await expect(reviewRow).toHaveCount(0)
  const after = readFileSync(registeredMap)
  expect(after).not.toEqual(before)
  expect(after).toEqual(readFileSync(join(game, 'art/make', legacyRoom, 'map.json')))
  expect(existsSync(join(registeredRoomPath(game, legacyRoom), 'map-ground.png'))).toBe(true)
})

roomTest('migrates a legacy map after its tiles PNG disappears without changing the game files', async ({ room: { game, start } }) => {
  const destination = registeredRoomPath(game, legacyRoom)
  const outputs = ['map.json', 'map-preview.png']
  const original = outputs.map((file) => readFileSync(join(destination, file)))
  const record = join(game, 'art/make', legacyRoom, 'registered-v2.json')
  // The editor has already recovered this room's terrain edits from the old paint files.
  const work = placementPath(game, legacyRoom)
  const placement = JSON.parse(readFileSync(work, 'utf8'))
  writeFileSync(work, JSON.stringify({ ...placement, terrainEdits: [] }))
  const page = await start()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  const library = page.getByRole('main', { name: '에셋 목록' })
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  await library.locator(`[data-card="make:${legacyRoom}"]`).click()
  await expect(editor.getByRole('button', { name: '등록 기록 옮기고 편집하기' })).toBeVisible()
  expect(existsSync(record)).toBe(false)
  expect(existsSync(join(game, 'art/make', roomTiles))).toBe(false)
  rmSync(join(registeredRoomPath(game, roomTiles), 'tiles.png'))
  await editor.getByRole('button', { name: '등록 기록 옮기고 편집하기' }).click()
  await expect(editor.getByLabel('방 칸 편집')).toBeVisible()
  expect(existsSync(record)).toBe(true)
  expect(outputs.map((file) => readFileSync(join(destination, file)))).toEqual(original)
})

roomTest('shows the unconfirmed material beside map confirmation and opens the material review', async ({ room: { game, start } }, testInfo) => {
  copyFinishedRoomTiles(appDir, game)
  const tileStatus = join(game, 'art/make', roomTiles, 'status.json')
  const status = JSON.parse(readFileSync(tileStatus, 'utf8')) as StatusFile
  status.steps['05-tileset'].state = 'needs_review'
  writeFileSync(tileStatus, JSON.stringify(status))
  prepareRevisedRoom(game, 'needs_review')
  const page = await start()

  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  await todo.getByRole('button', { name: /draft_cave_arena/ }).click()
  const open = page.getByRole('button', { name: `${roomTiles} 확정 화면 열기`, exact: true })
  await expect(open).toBeVisible()
  await expect(open.locator('..')).toContainText(`타일셋 ${roomTiles}이 아직 확정 전입니다`)
  await expect(page.getByRole('button', { name: / 확정하고 게임에 넣기$/ })).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('pending-material-review.png') })
  await open.click()
  await expect(page.getByRole('heading', { name: roomTiles, exact: true })).toBeVisible()
})

roomTest('blocks maker finish with the old room add-on and publishes after updating', async ({ room: { game, start } }) => {
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  copyFinishedRoomTiles(appDir, game)
  prepareRevisedRoom(game, 'needs_review')
  const maker = join(game, 'art/make', legacyRoom)
  const revised = readFileSync(join(maker, 'map.json'))
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify({ ...JSON.parse(revised.toString()), terrainEdits: [] }))
  const installed = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(installed)
  expect(before).not.toEqual(revised)
  const loader = join(game, 'addons/workbench_play/map.gd')
  const current = readFileSync(loader, 'utf8')
  writeFileSync(loader, current.replace(/^const SHADOW_FREE_ROOM_API := 1$/m, ''))

  const page = await start()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /draft_cave_arena/ }).click()
  await page.getByRole('button', { name: / 확정하고 게임에 넣기$/ }).click()
  await expect(page.getByText('그림자 없는 방을 그리려면 새 실행 애드온이 필요합니다.', { exact: true })).toBeVisible()
  expect(readFileSync(installed)).toEqual(before)

  await page.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
  await expect.poll(() => readFileSync(loader, 'utf8')).toBe(current)
  await expect.poll(() => readFileSync(installed)).toEqual(revised)
})

roomTest('refreshes the map format notice in an open Todo decision when the window regains focus', async ({ room: { game, start } }) => {
  copyFinishedRoomTiles(appDir, game)
  readsNoAppRooms(game)
  prepareRevisedRoom(game, 'needs_review')
  const page = await start()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /draft_cave_arena/ }).click()
  const publish = page.getByRole('button', { name: / 확정하고 게임에 넣기$/ })
  await expect(publish).toBeEnabled()
  const notice = page.getByText(compatibility)
  await expectPublishNotice(publish, compatibility)
  const marker = join(game, 'workbench-map.json')
  writeFileSync(marker, JSON.stringify({ version: 1, maps: [2, 3] }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(notice).toHaveCount(0)
  writeFileSync(marker, '{')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectPublishNotice(publish, /workbench-map.json을 JSON으로 읽을 수 없습니다/)
  await expect(publish).toBeEnabled()
})

function prepareFinishedRaisedRoom(game: string) {
  copyFinishedRoomTiles(appDir, game)
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  prepareReviewedRevision(game)
  const placement = readPlacement(game, legacyRoom)
  const heights = placement.terrain.map((row, y) => row.map((_, x) => x === 6 && y === 6 ? '1' : '0').join(''))
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify({ ...placement, version: 3,
    heightStep: placement.tileSize / 2, heightFaces: 'gray_wall', heights, stairs: [] }))
}

roomTest('explains missing map version 3 support on the production screen opened from a problem card', async ({ room: { game, start } }) => {
  prepareFinishedRaisedRoom(game)
  const page = await start()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('region', { name: '문제 있음', exact: true }).locator(`[data-card="make:${legacyRoom}"]`).click()
  const publish = page.getByRole('region', { name: '에셋 한 장', exact: true }).getByRole('button', { name: '게임에 넣기', exact: true })
  await expect(publish).toBeDisabled()
  await expectPublishNotice(publish, /^벽·빛·통행이 나오지 않습니다\. 게임 폴더에 workbench-map\.json이 없습니다\./)
  expect(existsSync(join(game, 'workbench-map.json'))).toBe(false)
  await expect(publish).toBeDisabled()
})

roomTest('shows the malformed map marker beside disabled registration for a finished raised room', async ({ room: { game, start } }) => {
  prepareFinishedRaisedRoom(game)
  writeFileSync(join(game, 'workbench-map.json'), '{')
  const page = await start()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /draft_cave_arena/ }).click()
  const publish = page.getByRole('button', { name: '게임에 넣기', exact: true })
  await expect(publish).toBeDisabled()
  await expectPublishNotice(publish, /높이가 있는 방/)
  await expectPublishNotice(publish, /workbench-map.json을 JSON으로 읽을 수 없습니다/)

  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2] }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectPublishNotice(publish, /높이가 있는 방/)
  await expect(page.getByText(/workbench-map.json을 JSON으로 읽을 수 없습니다/)).toHaveCount(0)
})

roomTest('refuses republishing from an open Todo decision when a material returns to review', async ({ room: { game, start } }) => {
  copyFinishedRoomTiles(appDir, game)
  readsNoAppRooms(game)
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  prepareReviewedRevision(game)
  const registered = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registered)
  const page = await start()
  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  await todo.getByRole('region', { name: '내가 확인할 것' })
    .getByRole('button', { name: /draft_cave_arena/ }).click()
  const republish = page.getByRole('button', { name: '게임에 다시 넣기', exact: true })
  await expect(republish).toBeEnabled()
  await expectPublishNotice(republish, compatibility)

  const tileStatus = join(game, 'art/make', roomTiles, 'status.json')
  const status = JSON.parse(readFileSync(tileStatus, 'utf8')) as StatusFile
  status.steps['05-tileset'].state = 'needs_review'
  writeFileSync(tileStatus, JSON.stringify(status))
  await republish.click()
  const open = page.getByRole('button', { name: `${roomTiles} 확정 화면 열기`, exact: true })
  await expect(open).toBeVisible()
  await expect(republish).toBeDisabled()
  expect(readFileSync(registered)).toEqual(before)
  await open.click()
  await expect(page.getByRole('heading', { name: roomTiles, exact: true })).toBeVisible()
})

roomTest('opens placement recovery from Todo when the working map is damaged', async ({ room: { game, start } }) => {
  copyFinishedRoomTiles(appDir, game)
  const migration = registrationPreview(game, legacyRoom)
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  prepareReviewedRevision(game)
  const placement = placementPath(game, legacyRoom)
  const registered = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registered)
  const original = readFileSync(placement)
  const broken = '{'
  writeFileSync(placement, broken)

  let running: ElectronApplication | undefined
  const page = await start(async (app) => {
    running = app
    await app.evaluate(({ shell }) => {
      shell.openPath = async (path) => {
        Reflect.set(globalThis, 'openedPlacement', path)
        return ''
      }
    })
  })
  const stopped = page.getByRole('region', { name: '멈춘 것', exact: true })
  const room = stopped.getByRole('button', { name: /draft_cave_arena/ })
  await expect(room).toContainText('작업 배치 파일(placement.json)을 읽을 수 없습니다')
  await room.click()
  await expect(page.getByRole('button', { name: '방 편집에서 통행 확인' })).toHaveCount(0)
  await page.getByRole('button', { name: '제작 화면에서 배치 복구' }).click()
  const recovery = page.getByRole('region', { name: '배치 파일 복구' })
  await recovery.getByRole('button', { name: '배치 파일 복구 시작' }).click()
  expect(readFileSync(placement, 'utf8')).toBe(broken)
  const maker = join(game, 'art/make', legacyRoom)
  execFileSync('python3', [join(appDir, '../tools/map/status.py'), 'prepare', maker], { timeout: 60_000, killSignal: 'SIGKILL' })
  await expect(recovery.getByRole('button', { name: '배치를 버리고 다시 만들기' })).toBeVisible()
  const backup = await recovery.locator('code').textContent()
  expect(readFileSync(join(maker, backup!), 'utf8')).toBe(broken)
  await recovery.getByRole('button', { name: '배치 파일 열기' }).click()
  await expect.poll(() => running!.evaluate(() => Reflect.get(globalThis, 'openedPlacement'))).toBe(realpathSync(placement))
  writeFileSync(placement, original)
  await recovery.getByRole('button', { name: '배치 다시 요청' }).click()
  await expect.poll(() => {
    const saved = JSON.parse(readFileSync(join(maker, 'decisions.json'), 'utf8')).decisions.at(-1)
    return saved?.reason
  }).toBe('배치 파일 복구')
  execFileSync('python3', [join(appDir, '../tools/map/status.py'), 'prepare', maker], { timeout: 60_000, killSignal: 'SIGKILL' })
  expect(JSON.parse(readFileSync(join(maker, 'status.json'), 'utf8')).steps['05-map'].placementRecovery).toBeUndefined()
  expect(JSON.parse(readFileSync(placement, 'utf8'))).toEqual(JSON.parse(original.toString('utf8')))
  expect(readFileSync(registered)).toEqual(before)
})

roomTest('opens the passage review from Todo before publishing', async ({ room: { game, start } }) => {
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  copyRoomMaterials(game)
  prepareRevisedRoom(game)
  const mapFile = join(game, 'art/make', legacyRoom, 'map.json')
  const map: RoomPlacement = JSON.parse(readFileSync(mapFile, 'utf8'))
  const placement = placementPath(game, legacyRoom)
  writeFileSync(placement, JSON.stringify({ ...map, terrainEdits: [], passCheck: 'needed' }))
  const registeredMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registeredMap)
  const scene = join(game, 'generated/rooms', legacyRoom, 'published.tscn')
  mkdirSync(join(game, 'generated/rooms', legacyRoom), { recursive: true })
  const marker = '[node name="Custom" type="Marker2D" parent="."]\nposition = Vector2(11, 20)\n'
  writeFileSync(scene, `[gd_scene format=3]

[ext_resource type="Script" path="res://generated/workbench_room_runtime/room_preview.gd" id="1"]

[node name="Room" type="Node2D"]
script = ExtResource("1")
map_folder = "res://old"
map_json = "{}"

${marker}`)
  const page = await start()
  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  const stopped = todo.getByRole('region', { name: '멈춘 것', exact: true })
  const room = stopped.getByRole('button', { name: /draft_cave_arena/ })
  await expect(room).toContainText('통행 확인')
  await room.click()
  await page.getByRole('button', { name: '방 편집에서 통행 확인', exact: true }).click()
  await page.getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => JSON.parse(readFileSync(placement, 'utf8')).passCheck).toBeUndefined()
  expect(readFileSync(registeredMap)).toEqual(before)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await todo.getByRole('region', { name: '내가 확인할 것' }).getByRole('button', { name: /draft_cave_arena/ }).click()
  await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
  await expect.poll(() => readFileSync(registeredMap, 'utf8')).toBe(readFileSync(mapFile, 'utf8'))
  await expect.poll(() => JSON.parse(JSON.parse(readFileSync(scene, 'utf8').match(/^map_json = (.+)$/m)![1])))
    .toMatchObject({ roomId: legacyRoom, terrain: map.terrain, actors: map.actors })
  expect(readFileSync(scene, 'utf8')).toContain(marker)
})

roomTest('finishes migration and publication from a v1 registration of a v2 room with older archives', async ({ room: { game, start } }) => {
  const maker = join(game, 'art/make', legacyRoom)
  const dest = registeredRoomPath(game, legacyRoom)
  const placement = placementPath(game, legacyRoom)
  const statusFile = join(maker, 'status.json')
  const v1File = join(maker, 'registered.json')
  prepareRevisedRoom(game)
  const map = JSON.parse(readFileSync(join(maker, 'map.json'), 'utf8')) as RoomPlacement
  const working = JSON.stringify({ ...map, terrainEdits: [] })
  writeFileSync(placement, working)
  writeFileSync(join(dest, '05-map/placement.json'), working)
  const v1 = JSON.parse(readFileSync(v1File, 'utf8'))
  v1.files['placement.json'] = sha256File(join(dest, '05-map/placement.json'))
  writeFileSync(v1File, JSON.stringify(v1))
  const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  const final = status.steps['05-map']
  const archive = join(maker, '05-map', '_attempt-' + final.attempt)
  mkdirSync(archive, { recursive: true })
  for (const file of ['map.json', 'map-preview.png', 'map-ground.png']) {
    cpSync(join(maker, file), join(dest, file))
    cpSync(join(maker, file), join(archive, file))
  }
  final.attempt += 1
  final.startedAt = '2099-01-01T01:00:00.000Z'
  final.endedAt = '2099-01-01T01:01:00.000Z'
  writeFileSync(statusFile, JSON.stringify(status))
  const gameGround = join(dest, 'map-ground.png')
  const ground = PNG.sync.read(readFileSync(gameGround))
  ground.data[0] ^= 255
  const edited = PNG.sync.write(ground)
  writeFileSync(gameGround, edited)
  const gameMap = join(dest, 'map.json')
  const before = readFileSync(gameMap)
  const exported = join(maker, 'map.json')
  writeFileSync(exported, JSON.stringify({ ...map, seed: map.seed + 1 }))
  const page = await start()
  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  const review = todo.getByRole('region', { name: '내가 확인할 것', exact: true })
  const room = review.getByRole('button', { name: /draft_cave_arena/ })
  await room.click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText(/map-ground\.png · .*보존/)
  await page.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
  await expect.poll(() => existsSync(join(maker, 'registered-v2.json'))).toBe(true)
  expect(readFileSync(gameMap)).toEqual(before)
  expect(readFileSync(gameGround)).toEqual(edited)
  await expect(room).toContainText(notice)
  await room.click()
  await expect(preview).toContainText('map-ground.png · 게임 파일 보관 후 교체')
  await page.getByRole('button', { name: '게임 파일 보관하고 새 파일로 바꾸기', exact: true }).click()
  await expect(room).toHaveCount(0)
  expect(readFileSync(gameMap)).toEqual(readFileSync(exported))
  const record = JSON.parse(readFileSync(join(maker, 'registered-v2.json'), 'utf8'))
  const backups = join(game, '.workbench/registration', record.registrationId, record.transactionId, 'originals')
  const archivedGround = Array.from({ length: 3 }, (_, i) => join(backups, String(i)))
    .find(path => existsSync(path) && readFileSync(path).equals(edited))
  expect(archivedGround).toBeDefined()
  const saved = page.getByRole('region', { name: '게임 원본 보관본' })
  for (const file of ['map.json', 'map-ground.png', 'map-preview.png']) {
    const row = saved.getByRole('listitem').filter({ has: page.getByRole('button', { name: file + ' 보관본 열기', exact: true }) })
    await expect(row).toContainText(file + ' · 교체 · 옛 파일은 보관본으로')
  }
  await expect(saved.getByText(archivedGround!.slice(game.length + 1), { exact: true })).toBeVisible()
  await expect(saved.getByRole('button', { name: 'map-ground.png 보관본 열기', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '제작 열기', exact: true }).click()
  const reopened = preview.getByRole('region', { name: '게임 원본 보관본' })
  await expect(reopened.getByText(archivedGround!.slice(game.length + 1), { exact: true })).toBeVisible()
  await expect(reopened.getByRole('button', { name: 'map-ground.png 보관본 열기', exact: true })).toBeVisible()
})

roomTest('publishes only JSON from Todo when the game has a compatible ground edit', async ({ room: { game, start } }) => {
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  prepareReviewedRevision(game)
  expect(registerMake(game, legacyRoom)).toEqual({ ok: true })
  const dest = registeredRoomPath(game, legacyRoom)
  const groundFile = join(dest, 'map-ground.png')
  const png = PNG.sync.read(readFileSync(groundFile))
  png.data[0] ^= 255
  const edited = PNG.sync.write(png)
  writeFileSync(groundFile, edited)
  const oldPreview = readFileSync(join(dest, 'map-preview.png'))
  const maker = join(game, 'art/make', legacyRoom)
  const mapFile = join(maker, 'map.json')
  const map = JSON.parse(readFileSync(mapFile, 'utf8')) as RoomPlacement
  writeFileSync(mapFile, JSON.stringify({ ...map, seed: map.seed + 1 }))
  const page = await start()
  const row = page.getByRole('complementary', { name: '할 일 목록' })
    .getByRole('region', { name: '내가 확인할 것' }).getByRole('button', { name: /draft_cave_arena/ })
  await expect(row).toContainText(notice)
  await row.click()
  await expect(page.getByRole('region', { name: '등록 미리보기' })).toContainText('map-ground.png · 게임에서 수정한 바닥 PNG 보존')
  await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(readFileSync(groundFile)).toEqual(edited)
  expect(readFileSync(join(dest, 'map-preview.png'))).toEqual(oldPreview)
  expect(readFileSync(join(dest, 'map.json'))).toEqual(readFileSync(mapFile))
})
