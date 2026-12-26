import { typeNumber } from './type-number'
import { expect, test, type ElectronApplication, type Locator } from '@playwright/test'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import { emptyDecisions, type StatusFile } from '../../src/shared/maker/files'
import { mapCanvas, type MapSettings, type MapOutput } from '../../src/shared/maker/map'
import { buildManifest, buildRequests } from '../../src/shared/maker/mapRequests'
import { roomDoodleAttachmentPaths, type RoomDoodleRevision } from '../../src/shared/maker/roomDoodle'
import { newSpec } from '../../src/shared/maker/spec'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'
import { launchApp } from '../fixtures/launch'
import { pickFrom } from './room-picks'

const APP_DIR = join(__dirname, '..', '..')
const CHAR = 'doodle_room'
const GRASS = 'color:#205020'
const DIRT = 'color:#805030'
const ABSENT = 'color:#c0a0a0'
const TERRAINS = [{ id: GRASS, name: '풀', color: '#205020' }, { id: DIRT, name: '흙', color: '#805030' }]
const STRETCHED_NOTE = '가로세로 비율 다름 · 낙서를 늘려 겹침'
const BOUNDARY_PROBLEM = '낙서를 맞출 경계 없음'
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

let root: string | undefined
let app: ElectronApplication | undefined

test.afterEach(async () => {
  await app?.close()
  app = undefined
  if (root) rmSync(root, { recursive: true, force: true })
  root = undefined
})

function write(file: string, content: string | Buffer) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function image(file: string, width: number, height: number, rgba = 0xffffffff) {
  const png = new PNG({ width, height })
  for (let offset = 0; offset < png.data.length; offset += 4) png.data.writeUInt32BE(rgba, offset)
  write(file, PNG.sync.write(png))
}

async function openReview(step: '01-design' | '02-pixel' | '05-map', tilesets: string[] = [],
  options: { failedPixel?: boolean; diagnosis?: string; finished?: boolean; terrainMatches?: boolean; registeredProp?: boolean; savedDoodleWider?: boolean; quarter?: boolean; adjustBoundary?: boolean; rejectedDesign?: boolean; delayCandidateHash?: boolean } = {}) {
  root = mkdtempSync(join(tmpdir(), 'wb-doodle-review-'))
  const game = join(root, 'game')
  const dir = join(game, 'art', 'make', CHAR)
  const terrainPath = join(dir, '02-pixel', 'terrain.json')
  const settings: MapSettings = {
    size: options.quarter ? [12, 8] : [8, 8], tileSize: options.quarter ? 18 : 16,
    view: options.quarter ? 'quarter' : 'side', tilesets,
    props: step === '05-map' && !options.registeredProp ? ['cart'] : [], description: '방 배치 낙서 시험'
  }
  const now = new Date().toISOString()
  const start = newSpec(CHAR, { kind: 'map', map: settings }, now)
  if (!start.ok) throw new Error(JSON.stringify(start.problems))
  const spec = { ...start.value, criteria: { ...start.value.criteria, palette: { file: null, colors: ['#205020', '#805030'] } } }
  const specText = JSON.stringify(spec)
  write(join(game, 'project.godot'), '[application]\nconfig/name="Doodle Test"\n')
  write(join(dir, 'spec.json'), specText)
  write(join(dir, 'decisions.json'), JSON.stringify(emptyDecisions(CHAR)))
  const requests = buildRequests(spec)
  for (const request of requests.steps) write(join(dir, request.file), request.markdown)
  const doodle: RoomDoodleRevision = {
    version: 1, revision: 1, size: options.savedDoodleWider ? [9, 8] : settings.size, view: settings.view, tileSize: settings.tileSize, tilesets,
    terrains: [...TERRAINS, { id: ABSENT, name: '사라진 재질', color: '#c0a0a0' }], meanings: {},
    cells: [{ x: 0, y: 0, key: DIRT }, { x: 1, y: 0, key: GRASS }, { x: 2, y: 0, key: ABSENT },
      { x: 2, y: 2, key: 'structure:wall' }, { x: 3, y: 2, key: 'structure:entrance' }]
  }
  if (options.savedDoodleWider) doodle.cells.push({ x: 8, y: 0, key: ABSENT })
  const doodleText = JSON.stringify(doodle)
  const ref = { revision: 1, sha256: sha256(doodleText) }
  const manifestData = buildManifest(requests, now, sha256(specText), settings.view, settings.tileSize)
  if (options.quarter) {
    const paths = roomDoodleAttachmentPaths(ref)
    write(join(dir, paths.path), doodleText)
    image(join(dir, paths.layoutPath), 160, 80)
    manifestData.roomDoodle = { ...ref, ...paths, layoutSha256: sha256(readFileSync(join(dir, paths.layoutPath))) }
  }
  const manifest = JSON.stringify(manifestData)
  write(join(dir, 'requests', 'manifest.json'), manifest)

  const status: StatusFile = { version: 1, char: CHAR, manifestSha256: sha256(manifest), updatedAt: now, steps: {} }
  for (const id of ['01-design', '02-pixel', '05-map'] as const) {
    status.steps[id] = {
      state: id === step ? options.failedPixel || options.rejectedDesign ? 'failed' : options.finished ? 'done' : 'needs_review' : id < step ? 'done' : 'pending',
      attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [], candidates: [], checks: [], message: null
    }
  }
  image(join(dir, '01-design/a.png'), 160, 80, 0x805030ff)
  image(join(dir, '01-design/b.png'), 128, 128)
  const boundaryFailure = '컨셉에 맵 영역이 없습니다. --box X Y W H'
  if (options.adjustBoundary || options.rejectedDesign) {
    const png = new PNG({ width: 160, height: 80 })
    for (let y = 6; y < 74; y++) for (let x = 12; x < 148; x++) {
      png.data.writeUInt32BE(x < 80 ? 0x805030ff : 0x307050ff, (y * png.width + x) * 4)
    }
    write(join(dir, '01-design/a.png'), PNG.sync.write(png))
  }
  status.steps['01-design'].candidates = ['01-design/a.png', '01-design/b.png']
  if (options.quarter && step === '01-design') {
    const preview = { version: 1, ok: true, fits: true, height: null, targetHeight: null, block: null, problems: [] }
    const boundary = (file: string, method: 'front' | 'manual', hash = sha256(readFileSync(join(dir, file)))) => ({
      box: [20, 10, 120, 60], method, size: settings.size, source: { file, sha256: hash }
    })
    write(join(dir, '01-design/a.preview.json'), JSON.stringify({
      ...preview, mapBoundary: boundary('01-design/a.png', 'front')
    }))
    if (options.adjustBoundary) {
      write(join(dir, '01-design/a.preview.json'), JSON.stringify({
        ...preview, ok: false, fits: false,
        problems: [boundaryFailure]
      }))
    }
    image(join(dir, '01-design/c.png'), 160, 80)
    write(join(dir, '01-design/c.preview.json'), JSON.stringify({
      ...preview, mapBoundary: boundary('01-design/c.png', 'manual')
    }))
    image(join(dir, '01-design/d.png'), 160, 80)
    write(join(dir, '01-design/d.preview.json'), JSON.stringify({
      ...preview, mapBoundary: boundary('01-design/d.png', 'front', 'b'.repeat(64))
    }))
    status.steps['01-design'].candidates.push('01-design/c.png', '01-design/d.png')
    if (options.rejectedDesign) {
      status.steps['01-design'].candidates = []
      write(join(dir, '01-design/a.preview.json'), JSON.stringify({
        ...preview, ok: false, fits: false,
        problems: ['컨셉에 맵 영역이 없습니다. 마름모를 채워 디자인을 다시 요청하거나 --box X Y W H로 원본의 마름모 영역을 지정하세요.']
      }))
    }
  }
  if (step !== '01-design') {
    status.steps['01-design'].outputs = [{ file: '01-design/a.png', label: '고른 디자인' }]
    status.steps['02-pixel'].outputs = [{ file: '02-pixel/pixel.png', label: '칸 색상표' }]
    image(join(dir, '02-pixel/pixel.png'), ...settings.size)
  }
  if (step === '02-pixel' && options.adjustBoundary) {
    status.steps['02-pixel'].message = boundaryFailure
    status.steps['02-pixel'].cause = 'design'
    status.steps['02-pixel'].outputs = []
  }
  if (options.diagnosis) {
    status.steps['02-pixel'].cause = 'size'
    status.steps['02-pixel'].diagnosis = '02-pixel/diagnosis.md'
    write(join(dir, '02-pixel/diagnosis.md'), options.diagnosis)
  }
  const terrain = Array.from({ length: settings.size[1] }, () => Array<string>(settings.size[0]).fill(GRASS))
  if (options.terrainMatches) terrain[0][0] = DIRT
  write(terrainPath, JSON.stringify({ version: 1, terrains: TERRAINS, terrain }))
  if (step === '05-map') {
    const [width, height] = mapCanvas(settings)
    const prop = { name: 'cart', x: options.quarter ? 1 : 2, y: 2 }
    const map: MapOutput = {
      version: 1, size: settings.size, tileSize: settings.tileSize, view: settings.view, terrains: TERRAINS, terrain,
      props: options.quarter ? [prop] : [prop, prop],
      missingTilesets: [], junctions: 0, preview: { origin: [4, 8], size: [width + 4, height + 8] }
    }
    write(join(dir, 'map.json'), JSON.stringify(options.registeredProp ? {
      ...map, version: 2, terrains: TERRAINS.map((entry) => ({ ...entry, pass: 'walk' })),
      tilesets: [], wallSets: [], walls: terrain.map((row) => row.map(() => null)),
      wallPieces: terrain.map((row) => row.map(() => -1)), exits: [], feet: {}, actors: [], passEdits: [],
      pass: terrain.map(() => '........'), seed: 0, ground: { file: 'map-ground.png', size: [128, 128] }
    } : map))
    image(join(dir, 'map-preview.png'), ...map.preview.size, 0x805030ff)
    write(join(game, 'art/make/cart/prop.json'), JSON.stringify({ footprint: options.registeredProp ? [1, 1] : [2, 1], anchor: [16, 16] }))
    if (options.registeredProp) {
      write(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/registered' }))
      write(join(game, 'assets/registered/cart/prop.json'), JSON.stringify({ footprint: [2, 1], anchor: [16, 16] }))
      image(join(game, 'assets/registered/cart/cart.png'), 32, 16)
    }
    status.steps['05-map'].checks = [{ id: 'terrain', ok: true, detail: '모든 칸을 채웠습니다.' }]
    status.steps['05-map'].outputs = [{ file: 'map-preview.png', label: '맵 그림' }, { file: 'map.json', label: '맵 배치' }]
  }
  write(join(dir, 'status.json'), JSON.stringify(status))

  const userData = join(root, 'userData')
  const config: AppConfig = {
    games: [{ id: 'doodle', path: game, name: 'Doodle Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'doodle', tab: 'assets', item: null }
  }
  write(join(userData, 'config.json'), JSON.stringify(config))

  const testApp = join(root, 'app')
  cpSync(join(APP_DIR, 'out'), join(testApp, 'out'), { recursive: true })
  // The app reads resources/icon.png at start (7089da3f); without it the window never opens.
  cpSync(join(APP_DIR, 'resources'), join(testApp, 'resources'), { recursive: true })
  cpSync(join(APP_DIR, 'package.json'), join(testApp, 'package.json'))
  symlinkSync(join(APP_DIR, 'node_modules'), join(testApp, 'node_modules'), 'dir')
  symlinkSync(join(APP_DIR, '..', 'tools'), join(root, 'tools'), 'dir')
  app = await launchApp(userData, { cwd: testApp })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  page.setDefaultTimeout(20_000)
  if (options.delayCandidateHash) await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    const released = new Promise<void>((resolve) => {
      document.addEventListener('release-candidate-hash', () => resolve(), { once: true })
    })
    crypto.subtle.digest = async (algorithm, data) => {
      await released
      return digest(algorithm, data)
    }
  })
  await app.evaluate(({ BrowserWindow, ipcMain }, { channel, char, snapshot, useRequestFiles }) => {
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 980 })
    if (useRequestFiles) return
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_event, gameId, asset, source) => ({
      ok: true, value: gameId === 'doodle' && asset === char && source === 'request' ? snapshot : null
    }))
  }, { channel: IPC.makerReadRoomDoodle, char: CHAR, snapshot: { ref, doodle, design: doodle }, useRequestFiles: options.quarter ?? false })
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${CHAR}"]`).click()
  return { page, terrainPath, dir, app, doodle, fixtureRoot: root }
}

test('01 starts with the original picture and outlines doodle cells without moving the image', async () => {
  const { page } = await openReview('01-design')
  const first = page.getByRole('img', { name: '후보 1', exact: true })
  const second = page.getByRole('img', { name: '후보 2', exact: true })
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()
  const toggle = page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: '원래 그림', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const before = await first.boundingBox()
  await toggle.click()
  await expect(page.getByRole('button', { name: '원래 그림', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(STRETCHED_NOTE, { exact: true })).toHaveCount(1)
  await expect(page.getByText(STRETCHED_NOTE, { exact: true })).toBeVisible()
  const overlays = page.locator('.mk-room-doodle-overlay')
  await expect(overlays).toHaveCount(2)
  await expect(overlays.first().locator('path[stroke][fill-opacity="0.25"][d]')).toHaveCount(2)
  const material = overlays.first().locator('path[fill="#805030"][d]')
  await expect(material).toHaveAttribute('d', 'M0 0h1v1h-1z')
  await expect(overlays.first().locator('path[fill="none"][vector-effect="non-scaling-stroke"][d*="M0 0h1v1h-1z"]')).toHaveCount(2)
  expect(await first.boundingBox()).toEqual(before)
  for (const [index, img] of [first, second].entries()) {
    const bounds = await img.boundingBox()
    const overlay = await overlays.nth(index).boundingBox()
    if (!bounds || !overlay) throw new Error('Candidate or overlay has no bounds.')
    for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(bounds[key] - overlay[key])).toBeLessThanOrEqual(1)
  }
  await expect(page.getByText(/비교한 재질 칸/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '후보 1 받기 (1)', exact: true })).toBeEnabled()
  await toggle.click()
  await expect(overlays).toHaveCount(0)
  expect(await first.boundingBox()).toEqual(before)
})

test('a truncated diagnosis expands in the review and keeps its file action', async () => {
  const tail = '진단 마지막 원인'
  const diagnosis = '# 원인\n' + '- 중간 줄\n'.repeat(850) + tail
  const { page } = await openReview('02-pixel', [], { failedPixel: true, diagnosis })
  const failure = page.getByRole('region', { name: '실패 원인', exact: true })
  await failure.getByText('에이전트 진단', { exact: true }).click()
  await expect(failure.getByRole('status')).toHaveText('진단 일부')
  await expect(failure.getByText(tail, { exact: true })).toHaveCount(0)
  await failure.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(failure.getByText(tail, { exact: true })).toBeVisible()
  await expect(failure.getByRole('button', { name: '진단 파일 위치 열기', exact: true })).toBeVisible()
  const otherFile = await page.evaluate((char) => window.wb.makerReadDiagnosis('doodle', char, '02-pixel', 'spec.json'), CHAR)
  expect(otherFile).toBeNull()
})

test('the selected restart stage and its warning leave the request button in place', async () => {
  const { page } = await openReview('05-map', [], { finished: true })
  await page.locator('.mk-room-redo summary').filter({ hasText: /^다시 요청$/ }).click()
  const panel = page.getByRole('region', { name: '다시 요청' })
  const stages = panel.getByRole('group', { name: '어디부터 다시' })
  const first = stages.getByRole('button', { name: '방 콘셉트', exact: true })
  const last = stages.getByRole('button', { name: '배치 초안', exact: true })
  const warning = panel.getByText('뒤 단계 확정이 풀립니다.', { exact: true })
  const request = panel.getByRole('button', { name: '다시 요청', exact: true })
  await last.click()
  await expect(last.getByText('· 고름', { exact: true })).toBeVisible()
  await expect(warning).toBeHidden()
  const positions = () => panel.evaluate(element => [...element.querySelectorAll('.mk-redo-from button, .review-redo-actions button')]
    .map(node => {
      const { x, y } = node.getBoundingClientRect()
      const frame = element.getBoundingClientRect()
      return [x - frame.x, y - frame.y]
    }))
  const before = await positions()
  await first.click()
  await expect(first.getByText('· 고름', { exact: true })).toBeVisible()
  await expect(last.getByText('· 고름', { exact: true })).toBeHidden()
  await expect(warning).toBeVisible()
  await expect(request).toBeVisible()
  expect(await positions()).toEqual(before)
})

test('02 failure offers the 01 candidate overlay when picking again', async () => {
  const { page } = await openReview('02-pixel', [], { failedPixel: true })
  const pixel = page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^칸 색상표/ })
  await pixel.click()
  await expect(page.getByRole('button', { name: '후보 1 받기 (1)', exact: true })).toBeHidden()
  await page.getByText('다른 콘셉트 후보 보기', { exact: true }).click()
  await expect(page.getByRole('button', { name: '후보 1 받기 (1)', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click({ timeout: 2_000 })
  await expect(page.locator('.mk-room-doodle-overlay')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '원래 그림', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('01 never overlays the prior request on new candidates while the next doodle loads', async () => {
  const { page, dir, app, doodle, fixtureRoot } = await openReview('01-design')
  const overlays = page.locator('.mk-room-doodle-overlay')
  await page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  await expect(overlays).toHaveCount(2)
  const release = join(fixtureRoot, 'release-doodle')
  const nextDoodle = { ...doodle, revision: 2, cells: [{ x: 4, y: 0, key: GRASS }] }
  await app.evaluate(({ ipcMain }, { channel, release, doodle }) => {
    const fs = process.getBuiltinModule('node:fs')
    if (!fs) throw new Error('Electron main cannot load node:fs.')
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async () => {
      while (!fs.existsSync(release)) await new Promise((resolve) => setTimeout(resolve, 25))
      return { ok: true, value: { ref: { revision: 2, sha256: 'a'.repeat(64) }, doodle, design: doodle } }
    })
  }, { channel: IPC.makerReadRoomDoodle, release, doodle: nextDoodle })
  const file = join(dir, 'status.json')
  const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
  image(join(dir, '01-design/c.png'), 128, 128)
  status.steps['01-design'].candidates = ['01-design/c.png']
  write(file, JSON.stringify({ ...status, updatedAt: new Date().toISOString() }))
  try {
    await expect(page.getByRole('img', { name: '후보 2', exact: true })).toHaveCount(0)
    await expect(page.getByRole('img', { name: '후보 1', exact: true })).toBeVisible()
    await expect(overlays).toHaveCount(0, { timeout: 2_000 })
  } finally {
    write(release, '')
  }
  await expect(overlays.locator('path[fill="#205020"][d="M4 0h1v1h-1z"]')).toHaveCount(1)
})

test('02 counts materials and adds bulk paint to the existing draft until confirmed', async () => {
  const { page, terrainPath, dir } = await openReview('02-pixel', [], { savedDoodleWider: true })
  const review = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
  const canvas = review.getByLabel('방 편집 그림', { exact: true })
  const counts = review.locator('.mk-room-doodle-counts')
  await expect(counts).toContainText('비교한 재질 칸 2개')
  await expect(counts).toContainText('다른 재질 칸 1개')
  await expect(counts).toContainText('현재 재질 목록에 없는 칸 1개')
  await expect(counts).not.toContainText('소품이 걸친 구조 칸')
  const before = await canvas.boundingBox()
  await review.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  await review.getByRole('button', { name: '차이 강조', exact: true }).click()
  await expect(canvas.locator('[data-room-doodle-layer="drawing"]')).toHaveCount(1)
  await expect(canvas.locator('[data-room-doodle-layer="drawing"] path[fill="#c0a0a0"]')).toHaveCount(0)
  await expect(canvas.locator('[data-room-doodle-layer="differences"]')).toHaveCount(0)
  expect(await canvas.boundingBox()).toEqual(before)
  await review.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  await review.getByRole('button', { name: '차이 강조', exact: true }).click()
  await expect(canvas.locator('[data-room-doodle-layer="differences"] path[d^="M0 0"]')).toHaveCount(1)
  await expect(canvas.locator('[data-room-doodle-layer="differences"] path[stroke-dasharray]')).toHaveAttribute('d', 'M2 0h1v1h-1z')

  await review.getByRole('button', { name: '칸 편집', exact: true }).click()
  await pickFrom(review.getByLabel('칠할 지형', { exact: true }), DIRT)
  const active = review.getByRole('button', { name: '지형 칸', exact: true })
  await active.press('ArrowDown')
  await active.press('Enter')
  await active.press('ArrowRight')
  await active.press('ArrowUp')
  await active.press('Enter')
  const painted = canvas.locator(':scope > path[fill="#805030"]')
  await expect(painted).toHaveCount(2)
  const apply = review.getByRole('button', { name: '낙서 재질로 다른 칸 칠하기', exact: true })
  const undo = review.getByRole('button', { name: '수정 되돌리기', exact: true })
  const beforeApply = await canvas.boundingBox()
  await apply.click()
  await expect(painted).toHaveCount(2)
  await expect(counts).toContainText('다른 재질 칸 0개')
  await expect(counts).toContainText('현재 재질 목록에 없는 칸 1개')
  await expect(apply).toBeDisabled()
  expect(await canvas.boundingBox()).toMatchObject({ width: beforeApply?.width, height: beforeApply?.height })
  expect(JSON.parse(readFileSync(terrainPath, 'utf8')).terrain[0][0]).toBe(GRASS)
  await undo.click()
  await expect(painted).toHaveCount(2)
  await expect(counts).toContainText('다른 재질 칸 2개')
  await apply.click()
  await page.getByRole('button', { name: /^칸 색상표 확정/ }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile).steps['02-pixel'].state).toBe('done')
  const saved = JSON.parse(readFileSync(terrainPath, 'utf8')).terrain
  expect(saved[0].slice(0, 3)).toEqual([DIRT, GRASS, GRASS])
  expect(saved[1][0]).toBe(DIRT)
})

test('02 undo keeps later hand paint and shows the active cell material after each undo', async () => {
  const { page, terrainPath } = await openReview('02-pixel', [], { terrainMatches: true })
  const original = readFileSync(terrainPath)
  const review = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
  const active = review.getByRole('button', { name: '지형 칸', exact: true })
  const counts = review.locator('.mk-room-doodle-counts')
  const cell = review.getByRole('status').filter({ hasText: /^지형 칸/ })
  const terrain = review.getByLabel('칠할 지형', { exact: true })
  const apply = review.getByRole('button', { name: '낙서 재질로 다른 칸 칠하기', exact: true })
  const undo = review.getByRole('button', { name: '수정 되돌리기', exact: true })
  const reset = review.getByRole('button', { name: '모두 되돌리기', exact: true })
  const resetNote = '모든 수정을 되돌려 처음 칸 색상표로 돌아갑니다.'
  await expect(counts).toContainText('다른 재질 칸 0개')
  await review.getByRole('button', { name: '칸 편집', exact: true }).click()
  await pickFrom(terrain, DIRT)
  await active.press('ArrowRight')
  await active.press('Enter')
  await expect(counts).toContainText('다른 재질 칸 1개')
  await expect(reset).toHaveAccessibleDescription(resetNote)
  await apply.click()
  await expect(counts).toContainText('다른 재질 칸 0개')
  await expect(apply).toBeDisabled()
  await expect(cell).toHaveText('지형 칸 1, 0 · 색 1')
  await undo.click({ timeout: 2_000 })
  await expect(counts).toContainText('다른 재질 칸 1개')
  await expect(cell).toHaveText('지형 칸 1, 0 · 하늘')
  expect(readFileSync(terrainPath)).toEqual(original)

  await apply.click()
  await expect(undo).toHaveAccessibleDescription('마지막 일괄 칠하기를 되돌립니다. 손으로 칠한 칸은 남습니다.')
  await pickFrom(terrain, GRASS)
  await active.press('Enter') // Manually keep the bulk material on this cell.
  await pickFrom(terrain, DIRT)
  await active.press('ArrowDown')
  await active.press('Enter') // Paint a cell that the bulk action did not touch.
  await undo.click()
  await expect(cell).toHaveText('지형 칸 1, 1 · 하늘')
  await active.press('ArrowUp')
  await expect(cell).toHaveText('지형 칸 1, 0 · 색 1')
  await expect(reset).toHaveAccessibleDescription(resetNote)
  await active.press('ArrowDown')
  await reset.click()
  await expect(cell).toHaveText('지형 칸 1, 1 · 색 1')
  await expect(reset).toBeDisabled()
  expect(readFileSync(terrainPath)).toEqual(original)
})

test('02 gives the design and terrain grid room to compare at 2x', async () => {
  const { page } = await openReview('02-pixel')
  const review = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
  await page.getByRole('button', { name: '2배', exact: true }).click()
  // The design and the terrain grid share one stage, compared with a dividing slider.
  const stage = review.locator('.mk-map-stage')
  await expect(stage).toHaveCount(1)
  await expect(review.getByRole('slider', { name: '비교 분할선', exact: true })).toBeVisible()
  expect(await stage.evaluate((panel) => panel.clientHeight)).toBeGreaterThanOrEqual(300)
  await expect(review.getByLabel('방 편집 그림', { exact: true })).toBeInViewport({ ratio: 1 })
})

for (const tilesets of [[], ['ground_a', 'ground_b']]) {
  test(`05 counts unique occupied structure cells with ${tilesets.length} tilesets and no prop PNG`, async () => {
    const { page } = await openReview('05-map', tilesets)
    const review = page.getByRole('region', { name: '방 배치 초안', exact: true })
    const canvas = review.getByLabel('방 편집 그림', { exact: true })
    const counts = review.locator('.mk-room-doodle-counts')
    await expect(counts).toContainText('소품이 걸친 구조 칸 2개')
    await expect(counts).toContainText('다른 재질 칸 1개')
    await expect(counts).not.toContainText('발판을 읽은 소품 기준')
    if (tilesets.length > 1) await expect(page.getByRole('button', { name: '아래 재질 빼기', exact: true })).toBeDisabled()
    await review.getByRole('button', { name: '칸과 소품 편집', exact: true }).click()
    const before = await canvas.boundingBox()
    const differences = canvas.locator('[data-room-doodle-layer="differences"]')
    await expect(differences.locator('path[stroke="#ff6985"]')).toHaveAttribute('d', 'M2 2h1v1h-1zM3 2h1v1h-1z')
    await expect(differences.locator('..')).toHaveAttribute('transform', 'translate(4 8) scale(16 16)')
    await review.getByRole('button', { name: '소품 1 cart', exact: true }).press('ArrowDown')
    await expect(counts).toContainText('소품이 걸친 구조 칸 2개')
    await review.getByRole('button', { name: '소품 2 cart', exact: true }).press('ArrowRight')
    await expect(counts).toContainText('소품이 걸친 구조 칸 1개')
    expect(await canvas.boundingBox()).toEqual(before)
  })
}

test('05 measures the registered footprint when a placed prop was not selected in the maker', async () => {
  const { page } = await openReview('05-map', [], { registeredProp: true })
  const review = page.getByRole('region', { name: '방 배치 초안', exact: true })
  const counts = review.locator('.mk-room-doodle-counts')
  await expect(counts).toContainText('소품이 걸친 구조 칸 2개', { timeout: 4_000 })
  await expect(counts).toContainText('현재 재질 목록에 없는 칸 1개')
  await expect(counts).not.toContainText('발판을 읽은 소품 기준')
  await review.getByRole('button', { name: '차이 강조', exact: true }).click()
  await review.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  const drawing = review.locator('[data-room-doodle-layer="drawing"]')
  await expect(drawing.locator('path[fill="none"][vector-effect="non-scaling-stroke"][d*="M0 0h1v1h-1z"]')).toHaveCount(2)
})

test('quarter 01 aligns to the checked box and leaves unchecked or replaced candidates in the original view', async () => {
  const { page, dir } = await openReview('01-design', [], { quarter: true })
  const candidate = (number: number) => page.locator('.mk-figure').filter({ has: page.getByRole('img', { name: `후보 ${number}`, exact: true }) })
  const overlay = (number: number) => candidate(number).locator('.mk-room-doodle-overlay')
  const frontNote = '앞쪽 경계에 맞춤'
  await expect(candidate(1).getByText(frontNote, { exact: true })).toBeVisible({ timeout: 3_000 })
  await expect(candidate(2).getByText(BOUNDARY_PROBLEM, { exact: true })).toBeVisible()
  await expect(candidate(4).getByText(BOUNDARY_PROBLEM, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '원래 그림', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  await expect(overlay(1)).toHaveAttribute('viewBox', '0 0 160 80')
  await expect(overlay(1).locator(':scope > g')).toHaveAttribute('transform', 'translate(20 10) scale(3 3)')
  await expect(overlay(1).locator('path[fill="#805030"]')).toHaveAttribute('d', 'M16 0l2 1l-2 1l-2 -1z')
  await expect(overlay(1).locator('path[fill="#c0a0a0"][d]')).toHaveCount(0)
  await expect(overlay(1).locator('path[stroke][fill-opacity="0.25"][d]')).toHaveCount(2)
  await expect(overlay(3)).toHaveCount(1)
  await expect(overlay(2)).toHaveCount(0)
  await expect(overlay(4)).toHaveCount(0)
  await expect(page.getByText(frontNote, { exact: true })).toHaveCount(1)
  await expect(page.getByText(STRETCHED_NOTE, { exact: true })).toHaveCount(0)
  const img = candidate(1).getByRole('img')
  const oldSrc = await img.getAttribute('src')
  if (!oldSrc) throw new Error('Candidate image did not load.')
  image(join(dir, '01-design/a.png'), 160, 80, 0x905030ff)
  const file = join(dir, 'status.json')
  const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
  write(file, JSON.stringify({ ...status, updatedAt: new Date().toISOString() }))
  await expect(img).not.toHaveAttribute('src', oldSrc)
  await expect(candidate(1).getByText(BOUNDARY_PROBLEM, { exact: true })).toBeVisible()
  await expect(overlay(1)).toHaveCount(0)
  await expect(page.getByText(frontNote, { exact: true })).toHaveCount(0)
})

test('quarter 01 switches from the doodle overlay to silhouettes', async () => {
  const { page } = await openReview('01-design', [], { quarter: true })
  const drawing = page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true })
  const silhouette = page.getByRole('button', { name: '실루엣', exact: true })
  const original = page.getByRole('button', { name: '원래 그림', exact: true })
  const overlays = page.locator('.mk-room-doodle-overlay')
  const checked = page.getByRole('img', { name: '후보 1', exact: true })
  const missing = page.getByRole('img', { name: '후보 2', exact: true })
  await drawing.click()
  await expect(overlays).toHaveCount(2)
  await silhouette.click()
  await expect(silhouette).toHaveAttribute('aria-pressed', 'true')
  await expect(drawing).toHaveAttribute('aria-pressed', 'false')
  await expect(overlays).toHaveCount(0)
  await expect(checked).toHaveCSS('filter', /brightness\(0\)/)
  await expect(missing).toHaveCSS('filter', /brightness\(0\)/)
  await drawing.click()
  await expect(original).toHaveAttribute('aria-pressed', 'true')
  await expect(overlays).toHaveCount(2)
})

test('quarter 01 keeps candidate bounds while checking the boundary hash', async () => {
  const { page } = await openReview('01-design', [], { quarter: true, delayCandidateHash: true })
  const img = page.getByRole('img', { name: '후보 1', exact: true })
  const candidate = page.locator('.mk-figure').filter({ has: img })
  const stage = candidate.locator('.mk-img-stage')
  const frontNote = candidate.getByText('앞쪽 경계에 맞춤', { exact: true })
  await expect(img).toBeVisible()
  await expect(frontNote).toHaveCount(0)
  const stageBefore = await stage.boundingBox()
  const imgBefore = await img.boundingBox()
  await page.evaluate(() => document.dispatchEvent(new Event('release-candidate-hash')))
  await expect(frontNote).toBeVisible()
  expect(await stage.boundingBox()).toEqual(stageBefore)
  expect(await img.boundingBox()).toEqual(imgBefore)
})

/** The numbers lie beside the handles and come up on them. */
async function setFloor(picture: Locator, name: '왼쪽' | '위' | '너비' | '높이', value: number): Promise<void> {
  const knob = picture.getByRole('button', { name: name === '너비' || name === '높이' ? '바닥 꼭짓점 1' : /^바닥 자리/ })
  await knob.focus()
  await typeNumber(knob.locator('..'), `바닥 ${name}`, value)
}

test('quarter 01 adjusts a failed boundary on the same picture and saves the preview', async () => {
  const { page, dir } = await openReview('01-design', [], { quarter: true, adjustBoundary: true })
  const picture = page.getByRole('img', { name: '후보 1', exact: true })
  const candidate = page.locator('.mk-candidate').filter({ has: picture })
  await expect(candidate.getByText('미리보기: 바닥 경계를 못 찾음', { exact: true })).toBeVisible()
  await expect(page.getByText('--box X Y W H', { exact: false })).toHaveCount(0)
  const before = await picture.boundingBox()
  await candidate.getByRole('button', { name: '바닥 경계 조절', exact: true }).click()
  const diamond = candidate.locator('.mk-room-boundary polygon')
  await expect(diamond).toBeVisible()
  expect(await picture.boundingBox()).toEqual(before)
  await setFloor(candidate, '왼쪽', 20)
  await setFloor(candidate, '위', 10)
  await setFloor(candidate, '너비', 120)
  await expect(diamond).toHaveAttribute('points', '68,10 140,48.4 92,74 20,35.6')
  await setFloor(candidate, '높이', 60)
  await expect(diamond).toHaveAttribute('points', '68,10 140,46 92,70 20,34')
  await setFloor(candidate, '높이', 64)
  // A corner is pulled: the first lies on the top side, so only the top moves; the middle moves it all.
  const corner = candidate.getByRole('button', { name: '바닥 꼭짓점 1' })
  await corner.press('ArrowDown')
  await expect(diamond).toHaveAttribute('points', /^68,11 /)
  await corner.press('ArrowUp')
  await candidate.getByRole('button', { name: '바닥 자리 20, 10' }).press('ArrowRight')
  await expect(candidate.getByRole('button', { name: '바닥 자리 21, 10' })).toBeVisible()
  await candidate.getByRole('button', { name: '바닥 자리 21, 10' }).press('ArrowLeft')
  const shots = process.env.WB_W2_SHOTS
  if (shots) await page.screenshot({ path: join(shots, 'g2-boundary-adjust.png'), animations: 'disabled' })
  await candidate.getByRole('button', { name: '경계 적용', exact: true }).click()
  await expect(candidate.getByText('미리보기: 바닥 경계를 못 찾음', { exact: true })).toHaveCount(0)
  const report = JSON.parse(readFileSync(join(dir, '01-design/a.preview.json'), 'utf8'))
  expect(report).toMatchObject({ ok: true, fits: true, mapBoundary: { method: 'manual', box: [20, 10, 120, 64] } })
  await page.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  await expect(candidate.locator('.mk-room-doodle-overlay')).toHaveCount(1)
})

test('quarter 01 restores the only excluded candidate by adjusting its boundary', async () => {
  const { page, dir } = await openReview('01-design', [], { quarter: true, rejectedDesign: true })
  const failed = page.locator('.mk-candidate').filter({ has: page.getByRole('img', { name: '제외된 후보 1', exact: true }) })
  await expect(failed.getByText('미리보기: 바닥 경계를 못 찾음', { exact: true })).toBeVisible()
  await expect(failed.getByRole('img')).toBeVisible()
  await expect(failed.locator('.mk-room-doodle-overlay')).toHaveCount(0)
  await expect(page.getByText('--box X Y W H', { exact: false })).toHaveCount(0)
  await failed.getByRole('button', { name: '바닥 경계 조절', exact: true }).click({ timeout: 5_000 })
  await setFloor(failed, '왼쪽', 20)
  await setFloor(failed, '위', 10)
  await setFloor(failed, '너비', 120)
  await failed.getByRole('button', { name: '경계 적용', exact: true }).click()
  await expect(failed).toHaveCount(0)
  await expect(page.getByRole('img', { name: '후보 1', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '후보 1 받기 (1)', exact: true })).toBeEnabled()
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  expect(status.steps['01-design']).toMatchObject({ state: 'needs_review', candidates: ['01-design/a.png'] })
})

test('quarter 02 retries conversion from the failed picture after adjusting its boundary', async () => {
  const { page, dir, terrainPath } = await openReview('02-pixel', [], { quarter: true, adjustBoundary: true, failedPixel: true })
  const failed = page.locator('.mk-figure', {
    has: page.getByRole('img', { name: '칸 색상표의 원본 방 콘셉트', exact: true })
  })
  await expect(page.getByText('바닥 경계를 못 찾음', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('--box X Y W H', { exact: false })).toHaveCount(0)
  await failed.getByRole('button', { name: '바닥 경계 조절', exact: true }).click()
  await setFloor(failed, '왼쪽', 20)
  await setFloor(failed, '위', 10)
  await setFloor(failed, '너비', 120)
  await setFloor(failed, '높이', 60)
  const shots = process.env.WB_W2_SHOTS
  if (shots) await page.screenshot({ path: join(shots, 'g2-boundary-retry.png'), animations: 'disabled' })
  await failed.getByRole('button', { name: '경계 적용', exact: true }).click()
  await expect(page.getByRole('button', { name: /^칸 색상표 확정/ })).toBeEnabled()
  expect(JSON.parse(readFileSync(terrainPath, 'utf8')).designBox).toEqual([20, 10, 120, 60, 160, 80])
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  expect(status.steps['02-pixel'].state).toBe('needs_review')
})

test('quarter 02 paints and undoes logical cells with highlights on the same rounded diamonds as the terrain', async () => {
  const { page } = await openReview('02-pixel', [], { quarter: true })
  const review = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
  const counts = review.locator('.mk-room-doodle-counts')
  const canvas = review.getByLabel('방 편집 그림', { exact: true })
  await expect(counts).toContainText('비교한 재질 칸 2개', { timeout: 3_000 })
  await expect(counts).toContainText('다른 재질 칸 1개')
  await expect(counts).toContainText('현재 재질 목록에 없는 칸 1개')
  await review.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  const grass = 'M81 5l9 4.5l-9 4.5l-9 -4.5z'
  await expect(canvas.locator(':scope > path[fill="#205020"]').nth(1)).toHaveAttribute('d', grass)
  await expect(canvas.locator('[data-room-doodle-layer="drawing"] path[fill="#205020"]')).toHaveAttribute('d', grass)
  const differences = canvas.locator('[data-room-doodle-layer="differences"]')
  await expect(differences.locator('path[stroke="#ffe676"]')).toHaveAttribute('d', 'M72 0l9 4.5l-9 4.5l-9 -4.5z')
  await expect(differences.locator('path[stroke-dasharray]')).toHaveAttribute('d', 'M90 9l9 4.5l-9 4.5l-9 -4.5z')
  await review.getByRole('button', { name: '칸 편집', exact: true }).click()
  const cell = review.getByRole('status').filter({ hasText: /^지형 칸/ })
  await expect(cell).toHaveText('지형 칸 0, 0 · 바닥')
  await review.getByRole('button', { name: '낙서 재질로 다른 칸 칠하기', exact: true }).click()
  await expect(counts).toContainText('다른 재질 칸 0개')
  await expect(cell).toHaveText('지형 칸 0, 0 · 색 2')
  await review.getByRole('button', { name: '수정 되돌리기', exact: true }).click()
  await expect(counts).toContainText('다른 재질 칸 1개')
  await expect(cell).toHaveText('지형 칸 0, 0 · 바닥')
})

test('quarter 05 aligns both displays to the preview origin and updates overlaps when the prop moves', async () => {
  const { page } = await openReview('05-map', [], { quarter: true })
  const review = page.getByRole('region', { name: '방 배치 초안', exact: true })
  const canvas = review.getByLabel('방 편집 그림', { exact: true })
  const counts = review.locator('.mk-room-doodle-counts')
  await expect(counts).toContainText('소품이 걸친 구조 칸 1개', { timeout: 3_000 })
  await expect(counts).toContainText('다른 재질 칸 1개')
  await review.getByRole('button', { name: '낙서 겹쳐 보기', exact: true }).click()
  const paths = canvas.locator('[data-room-doodle-layer="differences"] path[stroke="#ff6985"]')
  const wall = 'M76 26l9 4.5l-9 4.5l-9 -4.5z'
  const entrance = 'M85 31l9 4.5l-9 4.5l-9 -4.5z'
  await expect(canvas.locator(':scope > image')).toHaveAttribute('width', '184')
  await expect(canvas.locator('[data-room-doodle-layer="drawing"] path[stroke][fill-opacity="0.25"][d]').nth(1)).toHaveAttribute('d', entrance)
  await expect(paths).toHaveAttribute('d', wall)
  await page.getByRole('button', { name: '칸 색상표', exact: true }).click()
  await expect(canvas.locator(`:scope > path[fill="#205020"][d="${wall}"]`)).toHaveCount(1)
  await expect(paths).toHaveAttribute('d', wall)
  await review.getByRole('button', { name: '칸과 소품 편집', exact: true }).click()
  await review.getByRole('button', { name: '소품 1 cart', exact: true }).press('ArrowDown')
  await expect(counts).toContainText('소품이 걸친 구조 칸 0개')
  await expect(paths).toHaveAttribute('d', '')
})

for (const step of ['02-pixel', '05-map'] as const) {
  test(`quarter ${step} picks the rounded 18px diamond near its lower edge`, async () => {
    const { page } = await openReview(step, [], { quarter: true })
    const review = page.getByRole('region', { name: step === '02-pixel' ? '칸 색상표 확인' : '방 배치 초안', exact: true })
    const canvas = review.getByLabel('방 편집 그림', { exact: true })
    await page.getByRole('button', { name: '4배', exact: true }).click()
    await review.getByRole('button', { name: step === '02-pixel' ? '칸 편집' : '칸과 소품 편집', exact: true }).click()
    await pickFrom(review.getByLabel('칠할 지형', { exact: true }), DIRT)
    const [x, y] = step === '02-pixel' ? [5, 38.75] : [9, 46.75]
    await canvas.scrollIntoViewIfNeeded()
    const click = await canvas.evaluate((element, [x, y]) => {
      const svg = element as SVGSVGElement
      const matrix = svg.getScreenCTM()
      if (!matrix) throw new Error('Missing screen coordinates.')
      const at = new DOMPoint(x, y).matrixTransform(matrix)
      return { x: at.x, y: at.y }
    }, [x, y])
    await page.mouse.click(click.x, click.y)
    await expect(review.getByRole('button', { name: '지형 칸', exact: true })).toHaveAttribute('aria-description', /^현재 0, 7\./)
    const painted = step === '02-pixel' ? 'M9 32l9 4.5l-9 4.5l-9 -4.5z' : 'M13 40l9 4.5l-9 4.5l-9 -4.5z'
    await expect(canvas.locator(`:scope > path[fill="#805030"][d="${painted}"]`)).toHaveCount(1)
  })
}
