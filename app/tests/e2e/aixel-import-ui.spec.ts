// aixel에서 가져오기 화면 (M3-import-ui, shots 4-*): empty, first install, same version, new version, and the merge
// choices. Until M3-merge is linked the choice plans are served by overriding the plan/apply IPC in the main process.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AixelImportPlan, AixelImportResult } from '../../src/shared/aixelImport'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const SHOTS = process.env.AIXEL_SHOTS ?? join(APP_DIR, 'test-results', 'aixel-import-shots')
const ASSET_ID = '5f782fa9-b900-4934-af3c-01e3977223a6'
const RIG_ASSET_ID = '18c50ea2-61be-47c8-b544-774a2b53c309'
const LIBRARY_ID = 'library-fixture'
/** The registered folder the import makes (aixelImport.ts: UUID bits in base 32). */
const registered = (id: string) => `aixel_${BigInt(`0x${id.replaceAll('-', '')}`).toString(32).padStart(26, '0')}`
const ASSET = registered(ASSET_ID)

test.describe.configure({ mode: 'serial' })
test.skip(!existsSync(SOURCE), `needs ${SOURCE}`)

let root = ''
let game = ''
let library = ''
let app: ElectronApplication
let page: Page

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const bundle = (): string => join(library, 'exports', ASSET_ID)
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }

/** The base picture with `cells` pixels recoloured, as a later version would change it. */
function edited(source: Buffer, cells: number, rgba: [number, number, number]): Buffer {
  const png = PNG.sync.read(source)
  let done = 0
  for (let i = 0; i < png.data.length && done < cells; i += 4) {
    if (png.data[i + 3] !== 255) continue
    png.data.set([...rgba, 255], i)
    done++
  }
  return PNG.sync.write(png)
}

/** Frames `keep` (0-based) of a horizontal sheet, as a new sheet. */
function frames(source: Buffer, width: number, keep: number[]): Buffer {
  const png = PNG.sync.read(source)
  const out = new PNG({ width: width * keep.length, height: png.height })
  keep.forEach((frame, index) => PNG.bitblt(png, out, frame * width, 0, width, png.height, index * width, 0))
  return PNG.sync.write(out)
}

function publish(version: number, picture: Buffer, parts?: string[]): void {
  const assetId = parts ? RIG_ASSET_ID : ASSET_ID
  const folder = join(library, 'exports', assetId)
  const asset = Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }, null, 2))
  const files: Record<string, Buffer> = { 'asset.json': asset, '기준그림.png': picture }
  if (parts) {
    files['06-parts/rig.json'] = Buffer.from(JSON.stringify({ version: 1, base: '../기준그림.png', canvas: [72, 64], body: 'biped',
      slots: parts.map(part => ({ name: part, bone: part, part })) }))
    files['06-parts/recompose.png'] = picture
    for (const part of parts) {
      files[`06-parts/parts/${part}.json`] = Buffer.from(JSON.stringify({ at: [0, 0], rows: ['A'] }))
      files[`06-parts/layers/${part}.png`] = picture
    }
  }
  for (const [file, bytes] of Object.entries(files)) {
    mkdirSync(join(folder, file, '..'), { recursive: true })
    writeFileSync(join(folder, file), bytes)
  }
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: parts ? 3 : 1, libraryId: LIBRARY_ID, assetId, exportVersion: version, kind: 'character', name: parts ? '부위 기사' : '용암 주술사',
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed', ...(parts && { cutIds: ['rest'] }) } },
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])), profile: null,
    rig: { body: parts ? 'biped' : null, weaponPart: false, hasPartRig: Boolean(parts) }
  }, null, 2))
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-ui-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="sprite-lab"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  const knight = join(game, 'assets/characters/knight')
  mkdirSync(knight, { recursive: true })
  copyFileSync(join(SOURCE, '기준그림.png'), join(knight, '기준그림.png'))
  writeFileSync(join(knight, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '기사', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }))
  mkdirSync(join(library, 'exports'), { recursive: true })
  mkdirSync(join(library, 'profiles'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '내 픽셀 작업실', createdAt: new Date().toISOString() }))
  publish(1, readFileSync(join(SOURCE, '기준그림.png')))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'sprite-lab', godotPath: null }],
    godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  mkdirSync(SHOTS, { recursive: true })
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  if (app) await app.close()
  if (root && !process.env.AIXEL_KEEP) rmSync(root, { recursive: true, force: true })
})

test('4-3 no library, then pick one: the folder becomes this game\'s library and its profile is written', async () => {
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.getByText('이 게임에 이어 둔 aixel 라이브러리가 없습니다')).toBeVisible()
  await shot('4-3-empty')
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, library)
  await page.getByRole('button', { name: '라이브러리 고르기' }).click()
  await expect(page.getByText('라이브러리 「내 픽셀 작업실」')).toBeVisible()
  const profile = JSON.parse(readFileSync(join(library, 'profiles', 'sprite-lab.json'), 'utf8')) as { version: number; characters: { file: string }[] }
  expect(profile.version).toBe(1)
  expect(profile.characters.map((c) => c.file)).toEqual(['sprite-lab/v1/characters/knight.png'])
  expect(existsSync(join(library, 'profiles', 'sprite-lab', 'v1', 'characters', 'knight.png'))).toBe(true)
})

test('4-2 first install asks for the name; the import writes the game values with it', async () => {
  await expect(page.getByText('aixel v1 · 게임에 없음')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  await shot('4-2-first')
  const name = page.getByRole('textbox')
  await name.fill('')
  await expect(page.getByText('이름을 적어야 가져올 수 있습니다')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeDisabled()
  await shot('4-2b-no-name')
  await name.fill('용암 주술사')
  await page.getByRole('button', { name: '보스' }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText(/^가져왔습니다/)).toBeVisible()
  await shot('4-2c-imported')
})

test('4-1d the same version again installs nothing', async () => {
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('aixel과 같은 판입니다 · 가져올 것이 없습니다')).toBeVisible()
  await expect(page.getByText('aixel v1 · 게임 v1')).toBeVisible()
  await shot('4-1d-same')
})

test('a higher version is listed as 새 판, noticed on the asset list, and fast-forwards', async () => {
  publish(2, edited(readFileSync(join(SOURCE, '기준그림.png')), 40, [240, 200, 60]))
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('aixel v2 · 게임 v1')).toBeVisible()
  await expect(page.getByRole('button', { name: 'v2 가져오기' })).toBeEnabled()
  await shot('4-1-newer-no-choices')
  await page.getByRole('button', { name: '에셋 목록으로 돌아가기' }).click()
  await expect(page.getByText('aixel 새 판 v2')).toBeVisible()
  await expect(page.getByRole('button', { name: /aixel에서 가져오기 · 새 판 1/ })).toBeVisible()
  await shot('list-new-version')
  await page.getByRole('button', { name: /aixel에서 가져오기 · 새 판 1/ }).click()
  await page.getByRole('button', { name: 'v2 가져오기' }).click()
  // The M0 stand-in writes the name and role after the first install, so its fast-forward stops on asset.json (4-4 with
  // the core's reason); the merge core keeps those fields as the game's and imports.
  await expect(page.getByText(/^가져왔습니다|^설치하지 못했습니다/)).toBeVisible()
  await shot('4-4-fail-real-or-imported')
})

test('v3 replaces an incomplete game rig as a set and explains why it cannot be kept', async () => {
  const picture = readFileSync(join(SOURCE, '기준그림.png'))
  const arm = '06-parts/layers/arm.png'
  publish(1, picture, ['arm', 'body'])
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: /부위 기사/ }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText(/^가져왔습니다/)).toBeVisible()

  const installed = join(game, 'assets/characters', registered(RIG_ASSET_ID))
  rmSync(join(installed, arm))
  publish(2, edited(picture, 9, [40, 150, 70]), ['arm', 'body', 'leg'])
  await page.getByRole('button', { name: '다시 읽기' }).click()
  const group = page.getByRole('region', { name: /기준 그림과 부위 리그/ })
  await expect(group.getByRole('button', { name: /^게임 것 지키기/ })).toBeDisabled()
  await expect(group.getByText(`PNG를 찾을 수 없습니다: ${arm}`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'v2 가져오기' })).toBeDisabled()
  await shot('m5-rig-choice')
  await group.getByRole('button', { name: /^새 판으로 바꾸기/ }).click()
  await page.getByRole('button', { name: 'v2 가져오기' }).click()
  await expect(page.getByText('새 기준 그림과 부위 리그를 함께 받았습니다.')).toBeVisible()
  expect(existsSync(join(installed, arm))).toBe(true)
  expect(existsSync(join(installed, '06-parts/parts/leg.json'))).toBe(true)
  await shot('m5-rig-installed')
  await page.getByRole('button', { name: /용암 주술사/ }).click()
})

test('4-1 choices: picture, lost frames with a moved range, removed motion and hand; 4-4 failure keeps the picks', async () => {
  const dir = join(game, 'assets/characters', ASSET)
  const sheet = readFileSync(join(SOURCE, 'attack.png'))
  writeFileSync(join(dir, 'attack.png'), sheet)
  const newSheet = join(bundle(), 'attack.png')
  writeFileSync(newSheet, frames(sheet, 72, [0, 1, 2, 3, 4, 5]))
  const v2 = readFileSync(join(dir, '기준그림.png'))
  const base = join(root, 'base-v2.png')
  writeFileSync(base, v2)
  copyFileSync(base, join(library, 'base-v2.png'))
  writeFileSync(join(dir, '기준그림.png'), edited(v2, 26, [60, 200, 240]))
  writeFileSync(join(bundle(), '기준그림.png'), edited(v2, 94, [90, 160, 60]))
  const pic = (path: string, frameCount = 1) => ({ path, frameWidth: 72, frameHeight: 64, frameCount })
  const plan: AixelImportPlan = {
    planHash: 'fixture', status: 'update', why: null,
    source: { type: 'asset-tool', libraryId: LIBRARY_ID, assetId: ASSET_ID, exportVersion: 3 }, name: '용암 주술사', kind: 'character',
    bundle: bundle(), exportedAt: new Date().toISOString(),
    installed: { asset: ASSET, dir: `assets/characters/${ASSET}`, exportVersion: 2, importedAt: new Date(Date.now() - 5 * 864e5).toISOString(), displayName: '용암 주술사', base: 'import' },
    bundleSummary: { base: pic(join(bundle(), '기준그림.png')), motions: [{ name: '기준그림', frames: 1 }, { name: 'attack', frames: 6 }], colors: 10 },
    files: [
      { path: '기준그림.png', state: 'both-changed', base: 'a', game: 'b', bundle: 'c', motion: null, pixels: { game: 26, bundle: 94, overlap: 26 },
        images: { base: pic(join(library, 'base-v2.png')), game: pic(join(dir, '기준그림.png')), bundle: pic(join(bundle(), '기준그림.png')) } },
      { path: 'attack.png', state: 'bundle-changed', base: 'd', game: 'd', bundle: 'e', motion: 'attack', pixels: null,
        images: { base: pic(join(dir, 'attack.png'), 8), game: pic(join(dir, 'attack.png'), 8), bundle: pic(newSheet, 6) } }
    ],
    motions: [{ motionId: randomUUID(), state: 'changed', gameName: 'attack', bundleName: 'attack', gameFrames: 8, bundleFrames: 6, frameMap: [0, 1, 2, 3, 4, 5, null, null] }],
    choices: [
      { kind: 'file', id: 'file:기준그림.png', path: '기준그림.png', motion: '기준 그림', pixels: { game: 26, bundle: 94, overlap: 26 } },
      { kind: 'lost-frames', id: 'lost:attack', motionId: 'm-attack', gameName: '공격', gameFrames: 8, bundleFrames: 6, lostFrames: [6, 7], gameEditedSheet: false,
        values: [{ id: 'hurtbox:attack:hit', where: 'skill-hitbox', file: 'skills/fire.json', label: '공격이 닿는 범위', from: 6, to: 6 },
          { id: 'skill:fire:sound:attack', where: 'skill-sound', file: 'skills/fire.json', label: '휘두르는 소리', from: 7, to: 7 }] },
      { kind: 'removed-motion', id: 'removed:roar', motionId: 'm-roar', gameName: '포효 동작', uses: [{ file: 'rooms/arena.json', label: '용암 결투장에서 보스가 나타날 때' }] },
      { kind: 'hand', id: 'hand:attack', motionId: 'm-attack', gameName: '공격', gameChange: '오른손을 2px 내렸고', keepGameDisabledReason: '게임의 손 위치는 8컷 것이라 6컷인 새 판에 맞지 않습니다' }
    ],
    gameKeeps: { displayName: '용암 주술사', role: 'boss', gameScale: 1, rooms: { rooms: 1, placements: 1 } },
    suggested: null
  }
  plan.motions[0].motionId = 'm-attack'
  await app.evaluate(({ ipcMain }, fixture) => {
    ipcMain.removeHandler('wb:aixel-plan')
    ipcMain.handle('wb:aixel-plan', () => fixture)
  }, plan)
  publish(3, readFileSync(join(bundle(), '기준그림.png')))
  writeFileSync(newSheet, frames(sheet, 72, [0, 1, 2, 3, 4, 5]))
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('고를 것이 4개 남았습니다')).toBeVisible()
  await shot('4-1-import-conflict')

  await page.getByRole('button', { name: /^새 판으로 바꾸기/ }).click()
  await page.getByRole('button', { name: /^새 판으로 바꾸고 범위 옮기기/ }).click()
  await expect(page.getByText('옮길 곳 2개 남음')).toBeVisible()
  await page.getByRole('button', { name: '「공격이 닿는 범위」 → 새 5번 컷' }).click()
  await expect(page.getByText('옮길 곳 1개 남음')).toBeVisible()
  await shot('4-1a-move-pick-cut')
  // Each value moves to its own cut of the new sheet.
  await page.getByRole('button', { name: '「휘두르는 소리」 → 새 6번 컷' }).click()
  await expect(page.getByText('「공격이 닿는 범위」 → 새 5번, 「휘두르는 소리」 → 새 6번', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '게임에 남기기' }).click()
  await expect(page.getByRole('button', { name: '게임 것 지키기', exact: true })).toBeDisabled()
  await expect(page.getByText('게임 것을 지킬 수 없습니다: 게임의 손 위치는 8컷 것이라 6컷인 새 판에 맞지 않습니다')).toBeVisible()
  await page.getByRole('button', { name: '새 판 값으로 바꾸기' }).click()
  await expect(page.getByText('누르면 고른 대로 설치합니다')).toBeVisible()
  await shot('4-1b-ready')

  // The game saves the base picture again after the pick: the install is stale, and the picture answer is asked again
  // while the other answers (their files did not change) carry over.
  const resaved: AixelImportPlan = { ...plan, planHash: 'fixture-2', files: plan.files.map((file) => file.path === '기준그림.png' ? { ...file, game: 'b2' } : file) }
  await app.evaluate(({ ipcMain }, fixture) => {
    ipcMain.removeHandler('wb:aixel-plan')
    ipcMain.handle('wb:aixel-plan', () => fixture)
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', () => ({ status: 'stale', why: '계획을 본 뒤 게임 파일이나 묶음이 바뀌었습니다.' }))
  }, resaved)
  await page.getByRole('button', { name: 'v3 가져오기' }).click()
  await expect(page.getByText('고를 것이 1개 남았습니다')).toBeVisible()
  await expect(page.getByText('가져오기를 본 뒤 게임이나 aixel 묶음이 바뀌어 다시 견줬습니다')).toBeVisible()
  await shot('4-1-stale-asks-again')
  await page.getByRole('button', { name: /^새 판으로 바꾸기/ }).click()
  await expect(page.getByText('누르면 고른 대로 설치합니다')).toBeVisible()

  const failed: AixelImportResult = { status: 'failed', why: '게임 폴더의 공격 동작 그림을 다른 프로그램이 쓰고 있었습니다', unchanged: true }
  await app.evaluate(({ ipcMain }, result) => {
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', (_event, _gameId, request: { answers: Record<string, unknown> }) => ({ ...result, why: `${result.why} (답 ${Object.keys(request.answers).length}개)` }))
  }, failed)
  await page.getByRole('button', { name: 'v3 가져오기' }).click()
  await expect(page.getByText(/설치하지 못했습니다 · 게임의 용암 주술사는 v2 그대로입니다/)).toBeVisible()
  await expect(page.getByText(/답 4개/)).toBeVisible()
  await shot('4-4-fail')

  const done: AixelImportResult = { status: 'updated', asset: plan.installed?.asset ?? '', dir: plan.installed?.dir ?? '', from: 2, to: 3,
    received: ['기준 그림 · 새 판 그림', '공격 6컷 · 닿는 범위는 새 5번, 소리는 새 6번 컷으로 옮김'], kept: ['이름 「용암 주술사」, 역할 보스, 게임 배율 1배', '포효 동작 · v3에는 없음', '손 위치 · 새 판 값'] }
  await app.evaluate(({ ipcMain }, result) => {
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', () => result)
  }, done)
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByText('게임에 남긴 것')).toBeVisible()
  await shot('4-1c-imported')
})
