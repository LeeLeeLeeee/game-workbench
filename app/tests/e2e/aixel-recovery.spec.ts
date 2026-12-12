// 설치가 끊긴 뒤 다시 열면 복구 (M3-import-ui review 4): two aixel imports are cut off on disk before the app starts.
// The app recovers both at startup (recoverAixelImports, M3-merge) and the import screen says which finished and which
// rolled back, even though another asset is the one picked. Needs the merge core; skipped on the stand-in.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as core from '../../src/main/assets/aixelImport'
import { aixelEffectName } from '../../src/main/assets/aixelIdentity'
import type { AppConfig } from '../../src/shared/types'
import { publishEffect } from './fixtures/aixel-effect'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples', 'sprite-lab', 'assets', 'characters', 'lava_shaman')
const SHOTS = process.env.AIXEL_SHOTS ?? join(APP_DIR, 'test-results', 'aixel-import-shots')
const LIBRARY_ID = 'library-fixture'
const FINISHED = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ROLLED = '7b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
const linked = 'recoverAixelImports' in core

test.skip(!existsSync(SOURCE), `needs ${SOURCE}`)
test.skip(!linked, 'needs the M3-merge core (recoverAixelImports)')

let root = ''
let app: ElectronApplication
let page: Page
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

function publish(library: string, assetId: string, name: string): string {
  const folder = join(library, 'exports', assetId)
  mkdirSync(folder, { recursive: true })
  const picture = readFileSync(join(SOURCE, '기준그림.png'))
  const asset = Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }, null, 2))
  writeFileSync(join(folder, 'asset.json'), asset)
  writeFileSync(join(folder, '기준그림.png'), picture)
  writeFileSync(join(folder, 'export.json'), JSON.stringify({
    version: 1, libraryId: LIBRARY_ID, assetId, exportVersion: 1, kind: 'character', name,
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed' } },
    files: { 'asset.json': sha(asset), '기준그림.png': sha(picture) }, profile: null, rig: { body: null, weaponPart: false, hasPartRig: false }
  }, null, 2))
  return folder
}

/** Runs an import and stops it at `phase`, as if the app closed there. */
function cutOff(folder: string, game: string, phase: string): void {
  try {
    core.importAixelBundle(folder, game, (point) => { if (point === phase) throw new Error('끊김') })
  } catch (error) {
    if (!(error instanceof Error) || error.message !== '끊김') throw error
    return
  }
  throw new Error(`${phase}에서 끊지 못했습니다`)
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-recover-'))
  const game = join(root, 'game')
  const library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="sprite-lab"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  const knight = join(game, 'assets/characters/knight')
  mkdirSync(knight, { recursive: true })
  copyFileSync(join(SOURCE, '기준그림.png'), join(knight, '기준그림.png'))
  writeFileSync(join(knight, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '기사', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }))
  mkdirSync(library, { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '내 픽셀 작업실', createdAt: new Date().toISOString() }))
  cutOff(publishEffect(library, LIBRARY_ID, FINISHED, '불꽃 정령', 1, 12, 2), game, 'after-commit')
  cutOff(publish(library, ROLLED, '돌 거인'), game, 'after-publish')
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'sprite-lab', godotPath: null, aixelLibrary: library }],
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

test.afterEach(async () => {
  if (app) await app.close()
  if (root && !process.env.AIXEL_KEEP) rmSync(root, { recursive: true, force: true })
})

test('imports cut off before the app started are recovered and named on the asset list and import screen', async () => {
  const list = page.getByRole('main', { name: '에셋 목록' })
  await expect(list.getByText('설치 중 끊긴 「불꽃 정령」 aixel 1번째 보냄 묶음을 마저 가져왔습니다')).toBeVisible()
  await expect(list.getByText('설치 중 끊긴 「돌 거인」 가져오기를 되돌렸습니다')).toBeVisible()
  await page.getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.getByText('설치 중 끊긴 「불꽃 정령」 aixel 1번째 보냄 묶음을 마저 가져왔습니다')).toBeVisible()
  await expect(page.getByText('설치 중 끊긴 「돌 거인」 가져오기를 되돌렸습니다')).toBeVisible()
  await expect(page.getByText('게임에는 들어가지 않았습니다')).toBeVisible()
  // The finished one is in the game now; the rolled-back one can be imported again.
  await expect(page.getByText('aixel 1번째 보냄 · 게임에 1번째 보냄')).toBeVisible()
  await expect(page.getByText('aixel 1번째 보냄 · 게임에 없음')).toBeVisible()
  expect(existsSync(join(root, 'game', 'assets/effects', aixelEffectName(FINISHED), 'effect.json'))).toBe(true)
  await page.screenshot({ path: join(SHOTS, 'recovered-on-open.png') })
  // Reading again keeps the notice on screen; nothing is left to recover.
  await page.getByRole('button', { name: '다시 읽기' }).click()
  await expect(page.getByText('설치 중 끊긴 「불꽃 정령」 aixel 1번째 보냄 묶음을 마저 가져왔습니다')).toBeVisible()
})

test('dismisses startup recovery notices from the asset list', async () => {
  const list = page.getByRole('main', { name: '에셋 목록' })
  const notice = page.getByText('설치 중 끊긴 「불꽃 정령」 aixel 1번째 보냄 묶음을 마저 가져왔습니다')
  const open = page.getByRole('button', { name: 'aixel에서 가져오기 · 새로 1' })
  await expect(open).toBeVisible()
  await expect(list.getByText('설치 중 끊긴 「돌 거인」 가져오기를 되돌렸습니다')).toBeVisible()
  await list.getByRole('button', { name: '복구 소식 닫기' }).click()
  await expect(notice).toHaveCount(0)
  await open.click()
  await expect(page.getByText('aixel 1번째 보냄 · 게임에 없음')).toBeVisible()
  await expect(notice).toHaveCount(0)
})
