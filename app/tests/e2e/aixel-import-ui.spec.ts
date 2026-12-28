// aixel에서 가져오기 화면 (M3-import-ui, shots 4-*): empty, first install, same version, new version, and the merge
// choices. Until M3-merge is linked the choice plans are served by overriding the plan/apply IPC in the main process.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { aixelAssetName, aixelEffectName, aixelMaker } from '../../src/main/assets/aixelIdentity'
import type { AixelImportPlan, AixelImportResult } from '../../src/shared/aixelImport'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { publishEffect } from './fixtures/aixel-effect'
import { appEnv, launchApp } from '../fixtures/launch'
import { motionTilesetFiles, TILE_MATERIALS, tileImage, tilesetFiles } from '../fixtures/aixel-tiles'
import { captureDir } from '../fixtures/test-run'
import { toAssetPictures } from '../fixtures/asset-pictures'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const SHOTS = captureDir('AIXEL_SHOTS', 'aixel-import-shots', APP_DIR)
const ASSET_ID = '5f782fa9-b900-4934-af3c-01e3977223a6'
const LIBRARY_ID = 'library-fixture'
/** The registered folder the import makes (aixelImport.ts: UUID bits in base 32). */
const ASSET = `aixel_${BigInt(`0x${ASSET_ID.replaceAll('-', '')}`).toString(32).padStart(26, '0')}`

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let library = ''
let app: ElectronApplication
let page: Page

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const bundle = (): string => join(library, 'exports', ASSET_ID)
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }

async function holdImportRequest(channel: string) {
  const release = 'test:release-' + channel
  await app.evaluate(({ ipcMain }, { channel, release }) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const original = handlers.get(channel)!
    const ready = new Promise<void>((resolve) => ipcMain.once(release, () => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, original)
      resolve()
    }))
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args) => { await ready; return original(...args) })
  }, { channel, release })
  return () => app.evaluate(({ ipcMain }, release) => { ipcMain.emit(release) }, release)
}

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

function publish(version: number, picture: Buffer, shadow?: 'baked', directionGroundY?: number): void {
  mkdirSync(bundle(), { recursive: true })
  const asset = Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1, directionGroundY } } }, null, 2))
  writeFileSync(join(bundle(), 'asset.json'), asset)
  writeFileSync(join(bundle(), '기준그림.png'), picture)
  writeFileSync(join(bundle(), 'export.json'), JSON.stringify({
    version: 1, libraryId: LIBRARY_ID, assetId: ASSET_ID, exportVersion: version, kind: 'character', name: '용암 주술사', shadow,
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed' } },
    files: { 'asset.json': sha(asset), '기준그림.png': sha(picture) }, profile: null, rig: { body: 'biped', weaponPart: false, hasPartRig: true }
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
  writeFileSync(join(knight, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '기사', role: 'player', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }))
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
  app = await launchApp(userData)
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
  await expect(page.getByText('aixel 라이브러리 없음')).toBeVisible()
  await shot('4-3-empty')
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, library)
  await page.getByRole('button', { name: 'aixel 라이브러리 고르기' }).click()
  await expect(page.getByText('라이브러리 「내 픽셀 작업실」')).toBeVisible()
  const profile = JSON.parse(readFileSync(join(library, 'profiles', 'sprite-lab.json'), 'utf8')) as { version: number; characters: { file: string }[] }
  expect(profile.version).toBe(1)
  expect(profile.characters.map((c) => c.file)).toEqual(['sprite-lab/v1/characters/knight.png'])
  expect(existsSync(join(library, 'profiles', 'sprite-lab', 'v1', 'characters', 'knight.png'))).toBe(true)
  await page.evaluate(() => window.wb.renameGame('sprite-lab', '새 게임 이름'))
  await expect.poll(() => JSON.parse(readFileSync(join(library, 'profiles', 'sprite-lab.json'), 'utf8')).name).toBe('새 게임 이름')
})

test('W176: changing the cell size in the settings shows in the open import screen', async () => {
  const made = page.getByText(/^게임 프로필 · .*px$/)
  const before = await made.innerText()
  const setSize = async (size: string) => {
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    const settings = page.getByRole('dialog')
    const tile = settings.getByLabel('한 칸 크기 (px)')
    if (!await tile.isVisible()) await settings.locator('summary:visible').filter({ hasText: /^자세히$/ }).click()
    await tile.fill(size)
    await settings.getByRole('button', { name: '닫기', exact: true }).last().click()
  }
  await setSize('24')
  await expect(made).toHaveText(/24px$/)
  await setSize(before.match(/(\d+)px$/)![1])
  await expect(made).toHaveText(before)
})

test('B14 external open uses the connected library and shows the requested bundle state', async () => {
  const child = app.process()
  const handoff = (source: string, exportVersion: number, userData = join(root, 'userData')) =>
    promisify(execFile)(child.spawnfile, ['.'], {
      cwd: APP_DIR, timeout: 10000, env: appEnv(userData, {
        QUIET_WINDOW: '1', GW_OPEN_HANDOFF: '1',
        GW_OPEN: JSON.stringify({ screen: 'aixel-import', library: source, assetId: ASSET_ID, exportVersion,
          gameId: 'sprite-lab', folder: join(root, 'ignored-folder') })
      })
    })
  const picture = readFileSync(join(SOURCE, '기준그림.png'))
  await handoff(library, 3)
  await expect(page.getByText('3번째 묶음을 아직 찾지 못함 · 다시 읽기')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toHaveCount(0)
  publish(2, picture)
  await handoff(library, 1)
  await expect(page.getByText('요청한 1번째보다 새 묶음이 있음')).toBeVisible()
  await expect(page.locator('.ai-list').getByText('aixel 2번째 묶음 · 게임에 없음')).toBeVisible()
  await expect(page.locator('.ai-list').getByText(/이전 방식 묶음/)).toBeVisible()
  const dedicated = join(library, 'exports-by-game', 'sprite-lab', ASSET_ID)
  cpSync(bundle(), dedicated, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(bundle(), 'export.json'), 'utf8'))
  const profilePath = join(library, 'profiles', 'sprite-lab.json')
  const profile = JSON.parse(readFileSync(profilePath, 'utf8'))
  writeFileSync(join(dedicated, 'export.json'), JSON.stringify({ ...manifest, exportVersion: 3,
    creationHeight: 47, profile: { gameId: 'other', version: 1 }, targetProfile: { gameId: 'sprite-lab', version: profile.version } }))
  await handoff(library, 3)
  await expect(page.locator('.ai-list').getByText('aixel 3번째 묶음 · 게임에 없음')).toBeVisible()
  await expect(page.locator('.ai-list').getByText('aixel 2번째 묶음 · 게임에 없음')).toHaveCount(0)
  await expect(page.locator('.ai-list').getByText(/이전 방식 묶음/)).toHaveCount(0)
  await expect(page.getByText(/표시 배율이 정수배가 아니어서/)).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  rmSync(dedicated, { recursive: true })
  const disconnected = join(root, 'other-library')
  mkdirSync(disconnected)
  await handoff(disconnected, 1)
  await expect(page.getByText('이 라이브러리를 이은 게임이 없습니다 · 설정 › aixel')).toBeVisible()
  const separate = join(root, 'without-owner')
  mkdirSync(separate)
  await expect(handoff(library, 1, separate)).rejects.toMatchObject({ code: 3 })
  publish(1, picture)
  await handoff(library, 1)
  await expect(page.locator('.ai-list').getByText('aixel 1번째 묶음 · 게임에 없음')).toBeVisible()
  await expect(page.getByText('요청한 1번째보다 새 묶음이 있음')).toHaveCount(0)

  await app.close()
  app = await launchApp(join(root, 'userData'), { env: { GW_OPEN: JSON.stringify({ screen: 'aixel-import', library, assetId: ASSET_ID, exportVersion: 1 }) } })
  page = await app.firstWindow()
  await expect(page.locator('.ai-list').getByText('aixel 1번째 묶음 · 게임에 없음')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: '에셋으로 돌아가기' }).click()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
})

test('4-2 first install asks for the name; the import writes the game values with it', async () => {
  await expect(page.locator('.ai-list').getByText('aixel 1번째 묶음 · 게임에 없음')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  await expect(page.getByText('aixel 목표 모름')).toBeVisible()
  const enemy = page.getByRole('button', { name: '적', exact: true })
  await expect(enemy).toHaveAttribute('aria-pressed', 'true')
  await expect(enemy).toHaveAttribute('aria-description', '제안')
  await expect(page.getByText(/게임 연결 · 대기 기준그림/)).toBeVisible()
  await shot('4-2-first')
  const effectId = '30792c56-a85a-46f6-bd04-f5116caa1107'
  publishEffect(library, LIBRARY_ID, effectId, '가져오기 시험 이펙트', 1, 12, 2)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: '새로 1개 한꺼번에 가져오기' }).click()
  await expect(page.getByText(/1개 가져옴.*캐릭터 1개 · 역할·배율 확인/)).toBeVisible()
  expect(existsSync(join(game, 'assets/effects', aixelEffectName(effectId), 'effect.json'))).toBe(true)
  expect(existsSync(join(game, 'assets/characters', ASSET, 'asset.json'))).toBe(false)
  const name = page.getByRole('textbox')
  await name.fill('')
  await expect(page.getByText('이름 필요')).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeDisabled()
  await shot('4-2b-no-name')
  await name.fill('용암 주술사')
  await page.getByRole('button', { name: '보스' }).click()
  await expect(page.getByRole('button', { name: '보스' })).toHaveAttribute('aria-pressed', 'true')
  await expect(enemy).toHaveAttribute('aria-description', '제안')
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  await expect(page.getByText('aixel 목표 모름')).toHaveCount(0)
  // 1-5: the next step for a character is the room.
  await expect(page.getByRole('button', { name: '방에 놓기', exact: true })).toBeVisible()
  await shot('4-2c-imported')
  await page.getByRole('button', { name: /^모두 \d+$/ }).click()
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.locator('.ai-bar').getByText('같은 묶음', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /용암 주술사/ }).getByText('aixel 1번째 묶음 · 게임 1번째 묶음')).toBeVisible()
  await shot('4-1d-same')
})

test('W199: one press right after typing the name of an imported asset saves the name and does what was pressed', async () => {
  const saved = () => JSON.parse(readFileSync(join(game, 'assets/characters', ASSET, 'asset.json'), 'utf8')).displayName
  const name = page.getByRole('textbox')
  const read = page.locator('.ai-top').getByText(/에 읽음$/)
  for (const [typed, press] of [
    ['주술사 하나', () => page.getByRole('button', { name: /^새로 \d+$/ }).click()],
    ['용암 주술사', () => page.getByRole('button', { name: '적', exact: true }).click()],
  ] as const) {
    const release = await holdImportRequest(IPC.assetRename)
    await name.fill(typed)
    await press()
    await release()
    await expect.poll(saved).toBe(typed)
    if (typed === '주술사 하나') {
      await expect(page.getByRole('button', { name: /^새로 \d+$/ })).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: /^모두 \d+$/ }).click()
    } else await expect(page.getByRole('button', { name: '적', exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(name).toHaveValue('용암 주술사')
  await page.getByRole('button', { name: '보스' }).click()
  await expect(page.getByRole('button', { name: '보스' })).toHaveAttribute('aria-pressed', 'true')
  await expect(read).toBeVisible()
})

test('first install saves chosen values after switching characters and retrying a new picture edition', async () => {
  const draftId = randomUUID()
  const otherId = randomUUID()
  const latest = readFileSync(join(bundle(), '기준그림.png'))
  const manifest = JSON.parse(readFileSync(join(bundle(), 'export.json'), 'utf8'))
  const publishCharacter = (id: string, name: string, exportVersion: number, picture: Buffer, times?: number): void => {
    const folder = join(library, 'exports', id)
    mkdirSync(folder, { recursive: true })
    copyFileSync(join(bundle(), 'asset.json'), join(folder, 'asset.json'))
    writeFileSync(join(folder, '기준그림.png'), picture)
    writeFileSync(join(folder, 'export.json'), JSON.stringify({
      ...manifest, assetId: id, name, exportVersion, files: { ...manifest.files, '기준그림.png': sha(picture) },
      bodySize: times === undefined ? undefined : { measure: 'height', times }
    }))
  }
  const read = page.getByRole('button', { name: '다시 읽기', exact: true })
  const install = page.getByRole('button', { name: '가져오기', exact: true })
  const name = page.getByRole('textbox')
  const scale = page.locator('.ai-scale span')
  const reset = page.locator('.ai-stage').getByRole('button', { name: '원래 크기(1배)' })
  const role = page.locator('.ai-import-role')
  const grow = page.getByRole('button', { name: '배율 늘리기' })
  const other = page.getByRole('button', { name: /다른 캐릭터/ })
  const installed = join(game, 'assets/characters', aixelAssetName(draftId))
  try {
    publishCharacter(draftId, '토리 초안', 1, latest, 2)
    publishCharacter(otherId, '다른 캐릭터', 1, latest)
    await read.click()
    await page.getByRole('button', { name: /토리 초안/ }).click()
    await expect(role).toHaveText('토리 초안 · 적')
    const priorScale = (await scale.innerText()).split(' · ')[0]
    const hurt = page.getByRole('img', { name: '맞는 범위' })
    await expect(hurt).toBeVisible()
    // The suggestion follows the role until the scale is set by hand (below, 「원래 크기」 stays with 「주인공」).
    await page.getByRole('button', { name: '주인공' }).click()
    await expect(page.getByText(/이 게임 기준 키 \d+px에 가장 가까운 \d+배/)).toBeVisible()
    await expect(scale).toHaveText(/^\d+배 ·/)
    await page.getByRole('button', { name: '적', exact: true }).click()
    await expect(scale).toHaveText(new RegExp('^' + priorScale.replace('.', '\\.') + ' ·'))

    publishCharacter(draftId, '토리 다음 판', 2, edited(latest, 1, [200, 100, 50]), 3)
    await expect(install).toBeEnabled()
    await install.click()
    await expect(role).toHaveText('토리 다음 판 · 적')
    await expect(name).toHaveValue('토리 다음 판')
    await expect.poll(async () => (await scale.innerText()).split(' · ')[0]).not.toBe(priorScale)
    await expect(install).toBeEnabled()

    await name.fill('내 토리')
    await reset.click()
    await expect(scale).toHaveText(/^1배 ·/)
    await page.getByRole('button', { name: '주인공' }).click()
    await expect(role).toHaveText('내 토리 · 주인공')
    await expect(scale).toHaveText(/^1배 ·/)
    await grow.click()

    await other.click()
    await expect(role).toHaveText('다른 캐릭터 · 적')
    await expect(name).toHaveValue('다른 캐릭터')
    await page.getByRole('button', { name: '보스' }).click()
    await page.getByRole('button', { name: /토리 다음 판/ }).click()
    await expect(role).toHaveText('내 토리 · 주인공')
    await expect(scale).toHaveText(/^1\.25배 ·/)

    publishCharacter(draftId, '토리 마지막 판', 3, edited(latest, 2, [100, 200, 50]), 4)
    await install.click()
    await expect(page.locator('.ai-lead')).toContainText('aixel 3번째 묶음')
    await expect(name).toHaveValue('내 토리')
    await expect(page.getByRole('button', { name: '주인공' })).toHaveAttribute('aria-pressed', 'true')
    await expect(scale).toHaveText(/^1\.25배 ·/)
    await expect(install).toBeEnabled()
    expect(existsSync(installed)).toBe(false)

    // Hold the retry at the IPC boundary, then let the real handler perform the install.
    const release = await holdImportRequest(IPC.aixelApply)
    try {
      await install.click()
      await expect(page.getByRole('button', { name: '가져오는 중', exact: true })).toBeDisabled()
      await expect(name).toBeDisabled()
      await expect(page.getByRole('button', { name: '주인공' })).toBeDisabled()
      await expect(page.getByRole('button', { name: '배율 줄이기' })).toBeDisabled()
      await expect(grow).toBeDisabled()
      await expect(reset).toBeDisabled()
    } finally {
      await release()
    }
    await expect(other).toHaveAttribute('aria-current', 'true')
    await expect(role).toHaveText('다른 캐릭터 · 보스')
    const saved = JSON.parse(readFileSync(join(installed, 'asset.json'), 'utf8'))
    expect(saved).toMatchObject({ displayName: '내 토리', role: 'player', gameScale: 1.25 })
  } finally {
    await expect(read).toBeEnabled()
    for (const id of [draftId, otherId]) rmSync(join(library, 'exports', id), { recursive: true, force: true })
    rmSync(installed, { recursive: true, force: true })
    rmSync(join(game, aixelMaker(draftId)), { recursive: true, force: true })
    await read.click()
    await page.getByRole('button', { name: /용암 주술사/ }).click()
  }
})

test('batch install uses the newest listed effect after installing its set', async () => {
  const setId = randomUUID()
  const newer = randomUUID()
  const same = randomUUID()
  const folder = join(library, 'exports', setId)
  const files: Record<string, Buffer> = {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'effect-set' })),
    'set.json': Buffer.from(JSON.stringify({ version: 1, phases: { cast: same, travel: null, hit: newer, end: null } }))
  }
  for (const [id, name] of [[newer, '최신 판 이펙트'], [same, '같은 판 이펙트']]) {
    const child = publishEffect(library, LIBRARY_ID, id, name, 1, 12, 2)
    mkdirSync(join(folder, 'effects', id), { recursive: true })
    for (const file of ['asset.json', 'effect.json', 'sheet.png', 'export.json']) {
      files[`effects/${id}/${file}`] = readFileSync(join(child, file))
    }
  }
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(folder, file), bytes)
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: 2, libraryId: LIBRARY_ID, assetId: setId, exportVersion: 1, kind: 'effect-set', name: '판 비교 묶음',
    motions: {}, profile: null, rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, sha(bytes)]))
  }))
  publishEffect(library, LIBRARY_ID, newer, '최신 판 이펙트', 2, 8, 3)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: '새로 3개 한꺼번에 가져오기' }).click()
  const version = (id: string) => JSON.parse(readFileSync(join(game, '.workbench/aixel-imports', id, 'registered-v2.json'), 'utf8')).source.exportVersion
  await expect(page.getByRole('status').filter({ hasText: '3개 가져옴' })).toBeVisible()
  expect(version(newer)).toBe(2)
  expect(version(same)).toBe(1)
})

test('W138: an installed character goes back to its original size in one click', async () => {
  const manifest = join(game, 'assets/characters', ASSET, 'asset.json')
  const before = readFileSync(manifest, 'utf8')
  const saved = () => JSON.parse(readFileSync(manifest, 'utf8')).gameScale
  const read = page.getByRole('button', { name: '다시 읽기', exact: true })
  const scale = page.locator('.ai-scale')
  try {
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(before), gameScale: 0.32 }))
    await read.click()
    await expect(scale).toContainText('0.32배')
    await shot('w138-installed-032')
    await page.locator('.ai-stage').getByRole('button', { name: '원래 크기(1배)' }).click()
    await expect(scale.locator('span')).toHaveText(/^1배 ·/)
    await expect.poll(saved).toBe(1)
    await shot('w138-installed-1')
  } finally {
    writeFileSync(manifest, before)
    await read.click()
    await expect(scale.locator('span')).toHaveText(/^1배 ·/)
  }
})

test('cancel restores the pending scale without saving', async () => {
  const manifest = join(game, 'assets/characters', ASSET, 'asset.json')
  const before = readFileSync(manifest)
  await app.evaluate(({ ipcMain }, { placed, save, scale }) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const originals = [placed, save, scale].map((channel) => [channel, handlers.get(channel)!] as const)
    let writes = 0
    for (const [channel] of originals) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => {
        if (channel === placed) return [{ name: 'room', title: '시험 방', count: 2, revision: 'fixture', unchecked: false }]
        writes++
        return { ok: true }
      })
    }
    Object.assign(globalThis, { restoreScaleHandlers: () => {
      for (const [channel, handler] of originals) {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, handler)
      }
      return writes
    } })
  }, { placed: IPC.aixelPlacedActors, save: IPC.assetSetGameScale, scale: IPC.aixelScalePlacedActors })
  try {
    const grow = page.getByRole('button', { name: '배율 늘리기' })
    const scale = page.locator('.ai-scale')
    const prompt = page.getByRole('region', { name: '놓은 캐릭터 배율 변경' })
    await expect(scale).toContainText('1배')
    await grow.click()
    await expect(scale).toContainText('1.25배')
    await expect(prompt.getByRole('button', { name: '이미 놓은 2개도 바꾸기' })).toBeVisible()
    await prompt.getByRole('button', { name: '취소' }).click()
    await expect(prompt).toHaveCount(0)
    await expect(scale).toContainText('1배')
    await expect(grow).toBeEnabled()
    expect(readFileSync(manifest)).toEqual(before)
  } finally {
    expect(await app.evaluate(() => (globalThis as typeof globalThis & { restoreScaleHandlers: () => number }).restoreScaleHandlers())).toBe(0)
  }
})

test('an open asset gets the new version notice; the update names the values it keeps', async () => {
  await page.getByRole('button', { name: '에셋 목록으로 돌아가기' }).click()
  const card = page.getByRole('button', { name: /용암 주술사.*aixel에서 관리/ })
  await expect(card.getByText('부위 리그 · 두발')).toBeVisible()
  await card.click()
  await toAssetPictures(page)
  const detail = page.getByRole('region', { name: '게임에 넣은 에셋' })
  await expect(detail.getByText('부위 리그 · 두발', { exact: false })).toBeVisible()
  await expect(page.getByText('aixel에서 관리', { exact: true })).toBeVisible()
  await expect(page.getByText('제작 기록 없음', { exact: true })).toHaveCount(0)
  // W77 G11: the status is 「aixel에서 관리」 alone; making motions in aixel is the 「aixel에서 열기」 button.
  await expect(page.getByRole('button', { name: 'aixel에서 열기' })).toBeVisible()
  const request = page.getByRole('button', { name: '애니메이션 만들기' })
  await expect(request).toHaveCount(0)

  await shot('4-1-aixel-managed-motion')

  const notice = page.getByRole('button', { name: 'aixel 2번째 묶음 · 가져오기에서 보기' })
  await expect(notice).toHaveCount(0)
  publish(2, edited(readFileSync(join(SOURCE, '기준그림.png')), 40, [240, 200, 60]))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(notice).toBeVisible()

  const dir = join(game, 'assets/characters', ASSET)
  const asset = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  asset.motions.idle = { ...asset.motions.기준그림 }
  asset.motions.walk = { ...asset.motions.기준그림 }
  writeFileSync(join(game, 'workbench-character-motions.json'), JSON.stringify({ version: 1, names: { move: 'walk' } }))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(asset))
  copyFileSync(join(dir, '기준그림.png'), join(dir, 'idle.png'))
  copyFileSync(join(dir, '기준그림.png'), join(dir, 'walk.png'))
  await notice.click()
  await expect(page.getByText('aixel 2번째 묶음 · 게임 1번째 묶음')).toBeVisible()
  await expect(page.locator('.ai-lead')).toContainText(/aixel 2번째 묶음 \(\d+월 \d+일 보냄\)/)
  await expect(page.getByText(/게임에서 더한 동작 · .*대기/)).toBeVisible()
  await expect(page.getByText('배율 1배 유지')).toBeVisible()
  await expect(page.getByText(/게임 연결 · .*이동 없음/)).toBeVisible()
  await expect(page.locator('.ai-import-role')).toHaveText('용암 주술사 · 보스')
  await shot('4-1-newer-no-choices')
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  await expect(page.locator('.ai-lead')).toContainText(/ · 게임 2번째 묶음 /)
  await expect(page.getByText('고른 대로 일부는 새 묶음에서 받고 일부는 게임 것을 남겼습니다', { exact: false })).toHaveCount(0)
  await expect(page.getByText('게임에서 만든 동작')).toBeVisible()
  await expect(page.getByText(/대기 idle · 이동 walk/)).toBeVisible()
  await shot('4-4-fail-real-or-imported')
})

test('installs an effect, then asks before resizing a layer sharing its sheet', async () => {
  const id = '08a9595a-82d5-43ed-82bd-58b22429a443'
  publishEffect(library, LIBRARY_ID, id, '푸른 파편', 1, 12, 2)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  const row = page.getByRole('button', { name: /푸른 파편/ })
  await row.click()
  await expect(page.getByText('이펙트 12×12 · 2장 · 반복', { exact: false })).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await shot('m6a-effect-first')
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  // 1-5: an effect goes on a skill next.
  await expect(page.getByRole('button', { name: '스킬에 붙이기', exact: true })).toBeVisible()
  const path = join(game, 'assets/effects', aixelEffectName(id), 'effect.json')
  const effect = JSON.parse(readFileSync(path, 'utf8'))
  expect(effect.version).toBe(2)
  effect.layers.push({ ...effect.layers[0], id: 'trail', sheet: { ...effect.layers[0].sheet, durations: [50, 60] } })
  writeFileSync(path, JSON.stringify(effect))
  publishEffect(library, LIBRARY_ID, id, '푸른 파편', 2, 8, 3)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('레이어 2 · 게임 12×12 2컷 → aixel 묶음 8×12 3컷 · 컷 재생 시간 2개 바뀜')).toBeVisible()
  const apply = page.getByRole('button', { name: '가져오기', exact: true })
  await expect(apply).toBeDisabled()
  await shot('m6a-effect-shared-sheet')
  await page.getByRole('checkbox', { name: 'aixel 묶음 시트에 레이어 맞추기' }).check()
  await apply.click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(path, 'utf8')).layers[1].sheet).toMatchObject({ frameWidth: 8, frameHeight: 12, frameCount: 3, durations: [100, 120, 140] })
  await page.getByRole('button', { name: /용암 주술사/ }).click()
})

test('installs a layered waterfall and removes a dropped layer only after choosing the new bundle', async () => {
  const assetId = randomUUID()
  const name = aixelAssetName(assetId)
  const folder = join(library, 'exports', assetId)
  const installed = join(game, 'assets/characters', name)
  const picture = PNG.sync.write(new PNG({ width: 16, height: 32 }))
  const sheet = PNG.sync.write(new PNG({ width: 16, height: 16 }))
  function publishProp(exportVersion: number, ids: string[]) {
    const rows = ids.map((id, order) => ({ id, name: id, file: `layers/${id}.png`, x: 0, y: 0,
      cellWidth: 16, cellHeight: 16, columns: 1, frameCount: 1, durations: [100], blend: 'normal', order }))
    const files = {
      'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'prop' })), 'prop.png': picture,
      'prop.json': Buffer.from(JSON.stringify({ footprint: [1, 1], tileSize: 16, anchor: [8, 32],
        collision: { x: 0, y: 16, width: 16, height: 16 }, layers: 1 })),
      'layers/layers.json': Buffer.from(JSON.stringify({ version: 1, canvas: { width: 16, height: 32 }, layers: rows })),
      ...Object.fromEntries(rows.map(row => [row.file, sheet]))
    }
    mkdirSync(join(folder, 'layers'), { recursive: true })
    for (const [path, bytes] of Object.entries(files)) writeFileSync(join(folder, path), bytes)
    writeFileSync(join(folder, 'export.json'), JSON.stringify({ version: 2, kind: 'prop', name: '폭포',
      libraryId: LIBRARY_ID, assetId, exportVersion, motions: {}, profile: null,
      rig: { body: null, weaponPart: false, hasPartRig: false },
      files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])) }))
  }

  publishProp(1, ['flow', 'spray'])
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: /폭포/ }).click()
  await expect(page.getByText(/소품 바닥 1×1칸 · 그림 \d+×\d+px · 움직임 있음/)).toBeVisible()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  const firstCut = join(installed, `${name}.png`)
  const spray = join(installed, 'layers/spray.png')
  expect(readFileSync(spray)).toEqual(sheet)
  const changed = PNG.sync.read(picture)
  changed.data.set([64, 128, 255, 255])
  const editedCut = PNG.sync.write(changed)
  writeFileSync(firstCut, editedCut)

  publishProp(2, ['flow'])
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText(/소품 정보 바뀜 · 레이어 1개 지움/)).toBeVisible()
  await page.getByRole('button', { name: '게임 쪽 유지', exact: true }).click()
  await expect(page.locator('.ai-bar').getByRole('status')).toContainText('게임에서 고친 첫 컷이 있어 새 레이어를 받지 않았습니다')
  expect(readFileSync(firstCut)).toEqual(editedCut)
  expect(existsSync(spray)).toBe(true)

  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  expect(existsSync(spray)).toBe(false)
  expect(readFileSync(firstCut)).toEqual(picture)
  expect(readFileSync(join(installed, 'layers/flow.png'))).toEqual(sheet)
  await page.getByRole('button', { name: /용암 주술사/ }).click()
})

test('M41 keeps a hand-edited tileset whole against a moving version, then swaps the whole group by choice', async () => {
  const assetId = randomUUID()
  const installed = join(game, 'assets/characters', aixelAssetName(assetId))
  const folder = join(library, 'exports', assetId)
  function publishTiles(exportVersion: number, outputs: Record<string, Buffer>) {
    rmSync(folder, { recursive: true, force: true })
    const files = { 'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'tileset' })), ...outputs }
    for (const [path, bytes] of Object.entries(files)) {
      mkdirSync(join(folder, path, '..'), { recursive: true })
      writeFileSync(join(folder, path), bytes)
    }
    writeFileSync(join(folder, 'export.json'), JSON.stringify({ version: 2, kind: 'tileset', name: '물결 호수',
      libraryId: LIBRARY_ID, assetId, exportVersion, motions: {}, profile: null, materials: TILE_MATERIALS,
      rig: { body: null, weaponPart: false, hasPartRig: false },
      files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])) }))
  }

  publishTiles(1, tilesetFiles())
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await page.getByRole('button', { name: /물결 호수/ }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  const editedTiles = tileImage(128, 96, 77)
  writeFileSync(join(installed, 'tiles.png'), editedTiles)

  const moving = motionTilesetFiles()
  publishTiles(2, moving)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('게임에서 타일 그림 수정')).toBeVisible()
  await page.getByText('함께 비교한 파일').click()
  const files = page.getByRole('region', { name: '타일 그림과 물결' }).getByRole('listitem')
  await expect(files).toHaveText(['tiles.png', 'lower.png', 'motion/lower.png', 'motion/tiles.png', 'tileset.json'])
  await shot('m41-tile-motion-choice')
  await page.getByRole('button', { name: '게임 쪽 유지', exact: true }).click()
  await expect(page.locator('.ai-bar').getByRole('status')).toContainText('게임에서 고친 타일 그림이 있어 움직임을 받지 않았습니다')
  expect(readFileSync(join(installed, 'tiles.png'))).toEqual(editedTiles)
  expect(existsSync(join(installed, 'motion'))).toBe(false)

  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  for (const [path, bytes] of Object.entries(moving)) expect(readFileSync(join(installed, path))).toEqual(bytes)
  await page.getByRole('button', { name: /용암 주술사/ }).click()
})

test('B13 names the game motions left out of a shadow switch and blocks import', async () => {
  const dir = join(game, 'assets/characters', ASSET)
  const layout = join(dir, 'asset.json')
  const before = [layout, join(dir, 'idle.png'), join(dir, 'walk.png')].map(path => ({ path, bytes: readFileSync(path) }))
  publish(3, readFileSync(join(dir, '기준그림.png')), 'baked', 55)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  const status = page.locator('.ai-bar').getByRole('status')
  await expect(status).toContainText('가져오기 불가')
  await expect(status).toContainText('idle.png')
  await expect(status).toContainText('walk.png')
  await expect(page.locator('.ai-detail')).toContainText('게임 2번째 묶음')
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeDisabled()
  for (const { path, bytes } of before) expect(readFileSync(path)).toEqual(bytes)

  // Remove the two game-only fixtures from the earlier game connection test for the complete replacement case.
  const asset = JSON.parse(readFileSync(layout, 'utf8'))
  for (const name of ['idle', 'walk']) {
    delete asset.motions[name]
    rmSync(join(dir, name + '.png'))
  }
  writeFileSync(layout, JSON.stringify(asset))
})

test('B13 locks the game picture when the incoming bundle changes the baked shadow', async () => {
  const dir = join(game, 'assets/characters', ASSET)
  const file = join(dir, '기준그림.png')
  const old = readFileSync(file)
  const local = edited(old, 26, [60, 200, 240])
  const baked = edited(old, 94, [90, 160, 60])
  writeFileSync(file, local)
  publish(3, baked, 'baked', 55)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  const keep = page.getByRole('button', { name: /^게임 쪽 선택/ })
  await expect(keep).toBeDisabled()
  await expect(keep).toContainText('발밑 그림자가 있는 그림과 없는 그림을 섞을 수 없습니다.')
  await expect(page.getByText('이번 묶음에만 발밑 그림자가 있습니다.', { exact: false })).toBeVisible()
  await expect(page.locator('.ai-detail')).not.toContainText('그림자 구움')
  expect(readFileSync(file)).toEqual(local)
  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  expect(readFileSync(file)).toEqual(baked)
  const layout = join(dir, 'asset.json')
  expect(JSON.parse(readFileSync(layout, 'utf8'))).toMatchObject({ bakedShadow: true, motions: { 기준그림: { directionGroundY: 55 } } })

  const handEdit = edited(baked, 10, [240, 90, 30])
  writeFileSync(file, handEdit)
  const before = [file, layout, join(dir, '.workbench-registration')].map(path => ({ path, bytes: readFileSync(path) }))
  publish(4, old, undefined, 50)
  await page.getByRole('button', { name: '다시 읽기' }).click()
  const notice = page.getByText('게임 쪽에만 발밑 그림자가 있습니다. 가져오면 그림자가 없는 그림으로 교체하고 발 줄도 함께 바꿉니다.')
  const take = page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ })
  const submit = page.getByRole('button', { name: '가져오기', exact: true })
  await expect(notice).toBeVisible()
  await expect(keep).toBeDisabled()
  await expect(submit).toBeDisabled()
  await take.click()
  await expect(submit).toBeEnabled()
  const release = await holdImportRequest(IPC.aixelLibrary)
  try {
    await page.getByRole('button', { name: '다시 읽기' }).click()
    await page.getByRole('button', { name: '취소', exact: true }).click()
    await expect(page.locator('.ai-detail')).toContainText('에셋 선택 필요')
  } finally {
    await release()
  }
  // Let the earlier IPC response and its render finish before checking that the pick stays cleared.
  await page.evaluate(async () => {
    await window.wb.aixelLibrary('sprite-lab', true)
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
  await expect(page.locator('.ai-detail')).toContainText('에셋 선택 필요')
  for (const { path, bytes } of before) expect(readFileSync(path)).toEqual(bytes)

  await page.getByRole('button', { name: /용암 주술사/ }).click()
  await expect(notice).toBeVisible()
  await expect(submit).toBeDisabled()
  await take.click()
  await submit.click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  expect(readFileSync(file)).toEqual(old)
  const installed = JSON.parse(readFileSync(layout, 'utf8'))
  expect(installed).not.toHaveProperty('bakedShadow')
  expect(installed.motions.기준그림.directionGroundY).toBe(50)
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
      { kind: 'removed-motion', id: 'removed:roar', motionId: 'm-roar', gameName: '포효 동작',
        directions: [{ motionId: 'm-roar', dir: 'n' }, { motionId: 'm-roar-w', dir: 'w' }],
        uses: [{ file: 'skills/roar.json', label: '스킬 · 불꽃 포효' }, { file: 'rooms/arena.json', label: '용암 결투장에서 보스가 나타날 때' }] },
      { kind: 'hand', id: 'hand:attack', motionId: 'm-attack', gameName: '공격', gameChange: '오른손을 2px 내렸고', keepGameDisabledReason: '게임의 손 위치는 8컷 것이라 6컷인 aixel 묶음에 맞지 않습니다' }
    ],
    gameKeeps: { displayName: '용암 주술사', role: 'boss', gameScale: 1, rooms: { rooms: 1, placements: 1 } },
    suggested: null
  }
  plan.motions[0].motionId = 'm-attack'
  await app.evaluate(({ ipcMain }, fixture) => {
    ipcMain.removeHandler('wb:aixel-plan')
    let unread = true
    ipcMain.handle('wb:aixel-plan', () => {
      if (!unread) return fixture
      unread = false
      throw new Error('묶음 시험 읽기 실패')
    })
  }, plan)
  publish(3, readFileSync(join(bundle(), '기준그림.png')))
  writeFileSync(newSheet, frames(sheet, 72, [0, 1, 2, 3, 4, 5]))
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('묶음 읽기 실패', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(page.getByText('선택 3개 남음')).toBeVisible()
  await shot('4-1-import-conflict')

  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸고 범위 옮기기/ }).click()
  await expect(page.getByText('옮길 컷 2개 미선택')).toBeVisible()
  const nextCut = page.getByRole('button', { name: '「공격이 닿는 범위」 → aixel 묶음 6번 컷' })
  const nextCutBox = await nextCut.boundingBox()
  await page.getByRole('button', { name: '「공격이 닿는 범위」 → aixel 묶음 5번 컷' }).click()
  expect(await nextCut.boundingBox()).toEqual(nextCutBox)
  await expect(page.getByText('옮길 컷 1개 미선택')).toBeVisible()
  await shot('4-1a-move-pick-cut')
  // Each value moves to its own cut of the new sheet.
  await page.getByRole('button', { name: '「휘두르는 소리」 → aixel 묶음 6번 컷' }).click()
  await expect(page.getByText('「공격이 닿는 범위」 → aixel 묶음 5번, 「휘두르는 소리」 → aixel 묶음 6번', { exact: false })).toBeVisible()
  const removed = page.locator('.ai-ask').filter({ hasText: '포효 동작' })
  await expect(removed).toContainText('위·왼쪽')
  await expect(removed).toContainText('스킬 · 불꽃 포효')
  const keep = removed.getByRole('button', { name: '게임에 남기기' })
  await expect(keep).toHaveAttribute('aria-pressed', 'true')
  await removed.getByRole('button', { name: '지우기' }).click()
  await expect(keep).toHaveAttribute('aria-pressed', 'false')
  await keep.click()
  await shot('removed-directions')
  await expect(page.getByRole('region', { name: '빠진 동작과 손 위치' }).getByRole('button', { name: '게임 쪽 유지', exact: true })).toBeDisabled()
  await expect(page.getByText('게임 쪽 유지 불가 · 게임의 손 위치는 8컷 것이라 6컷인 aixel 묶음에 맞지 않습니다')).toBeVisible()
  await page.getByRole('button', { name: 'aixel 묶음 값으로 바꾸기' }).click()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()
  await shot('4-1b-ready')

  // The game saves the base picture again after the pick: the install is stale, and the picture answer is asked again
  // while the other answers (their files did not change) carry over.
  const resaved: AixelImportPlan = { ...plan, planHash: 'fixture-2', files: plan.files.map((file) => file.path === '기준그림.png' ? { ...file, game: 'b2' } : file) }
  await app.evaluate(({ ipcMain }, fixture) => {
    ipcMain.removeHandler('wb:aixel-plan')
    ipcMain.handle('wb:aixel-plan', () => fixture)
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', () => ({ status: 'stale', gameChanged: true, why: '기준그림.png 변경. 계획을 다시 읽으세요.' }))
  }, resaved)
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('묶음 선택 필요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeDisabled()
  await expect(page.getByText('게임 파일이 바뀜 · 다시 비교함')).toBeVisible()
  await expect(page.getByText('기준그림.png 변경. 계획을 다시 읽으세요.')).toBeVisible()
  await shot('4-1-stale-asks-again')
  await page.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
  await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeEnabled()

  const failed: AixelImportResult = { status: 'failed', why: '게임 폴더의 공격 동작 그림을 다른 프로그램이 쓰고 있었습니다', unchanged: true }
  await app.evaluate(({ ipcMain }, result) => {
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', (_event, _gameId, request: { answers: Record<string, unknown> }) => ({ ...result, why: `${result.why} (답 ${Object.keys(request.answers).length}개)` }))
  }, failed)
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.locator('.ai-bar').getByRole('status')).toContainText('가져오기 실패')
  await expect(page.locator('.ai-bar').getByText('게임 2번째 묶음 유지')).toBeVisible()
  await page.locator('.ai-bar').getByText('오류 자세히').click()
  await expect(page.getByText(/답 4개/)).toBeVisible()
  await shot('4-4-fail')

  const done: AixelImportResult = { status: 'updated', asset: plan.installed?.asset ?? '', dir: plan.installed?.dir ?? '', from: 2, to: 3,
    received: ['기준 그림 · 새 묶음 그림', '공격 6컷 · 닿는 범위는 새 5번, 소리는 새 6번 컷으로 옮김'], kept: ['이름 「용암 주술사」, 역할 보스, 게임 배율 1배', '포효 동작 · 3번째 묶음에는 없음', '손 위치 · 새 묶음 값'] }
  await app.evaluate(({ ipcMain }, result) => {
    ipcMain.removeHandler('wb:aixel-apply')
    ipcMain.handle('wb:aixel-apply', () => result)
  }, done)
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByText('게임에 남긴 것')).toBeVisible()
  await shot('4-1c-imported')
})
