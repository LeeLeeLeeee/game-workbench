// 게임에서 빼기 (W184): a used asset shows where, an unused one goes at once, and both ways back put it as it was.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { importAixelBundle } from '../../src/main/assets/aixelImport'
import { aixelEffectName } from '../../src/main/assets/aixelIdentity'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { AppConfig } from '../../src/shared/types'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { fixturePng } from '../fixtures/png'
import { copyRoomExample, legacyRoom, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const CAPTURES = process.env.WB_REMOVAL_CAPTURES
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const shot = async (name: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: join(CAPTURES, `${name}.png`) })
}
const card = (name: string) => page.locator(`[data-card="registered:${name}"]`)
const menu = (name: string) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
const dialog = () => page.getByRole('dialog', { name: /게임에서 빼기/ })
const files = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).map((file) => [file, readFileSync(file).toString('base64')]))

/** An effect set from aixel with one effect in it. */
function installEffectSet(): { set: string; effect: string } {
  const [libraryId, assetId, effect] = [randomUUID(), randomUUID(), randomUUID()]
  const data = (value: unknown): Buffer => Buffer.from(JSON.stringify(value))
  const files: Record<string, Buffer> = { 'asset.json': data({ version: 1, kind: 'effect' }),
    'effect.json': data({ sheet: { file: 'sheet.png', frameWidth: 12, frameHeight: 12, frameCount: 1, durations: [100], loop: true, anchor: { x: 6, y: 6 } } }),
    'sheet.png': fixturePng(12, 12, (pixels) => { pixels.fill(255) }) }
  const manifest = data({ version: 2, libraryId, assetId: effect, exportVersion: 1, kind: 'effect', name: '불꽃', profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false }, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])) })
  const library = join(root, 'library')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), data({ schemaVersion: 1, libraryId, name: '시험 라이브러리' }))
  const bundle = join(library, 'exports', assetId)
  publishAixelBundle(bundle, libraryId, { assetId, kind: 'effect-set', name: '불꽃 세트' }, { 'asset.json': data({ version: 1, kind: 'effect-set' }),
    'set.json': data({ version: 1, phases: { cast: effect, travel: null, hit: null, end: null } }),
    ...Object.fromEntries(Object.entries({ ...files, 'export.json': manifest }).map(([name, bytes]) => [`effects/${effect}/${name}`, bytes])) })
  return { set: join(game, importAixelBundle(bundle, game).dir), effect: join(game, 'assets/effects', aixelEffectName(effect)) }
}
let effects: ReturnType<typeof installEffectSet>
/** A sword the knight starts with, with its own weapon settings. */
function installSword(): string {
  const libraryId = randomUUID(), assetId = randomUUID()
  const library = join(root, 'weapons')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId, name: '무기 라이브러리' }))
  const bundle = join(library, 'exports', assetId)
  publishAixelBundle(bundle, libraryId, { assetId, kind: 'item', name: '은빛 검' }, {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'item', palette: { file: null, colors: ['#ffffff', '#000000'] } })),
    'item.json': Buffer.from(JSON.stringify({ size: 16, grip: [2, 4] })), 'item.png': fixturePng(16, 16, (pixels) => { pixels.fill(255) }) })
  return basename(importAixelBundle(bundle, game).dir)
}
let sword = ''

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-asset-removal-'))
  game = join(root, 'game')
  mkdirSync(game)
  copyRoomExample(APP_DIR, game)
  writeFileSync(join(registeredRoomPath(game, 'extra_rock'), 'memo.txt'), '손으로 적은 것')
  for (const name of ['extra_rock', 'draft_cave_rock']) writeFileSync(join(registeredRoomPath(game, name), 'asset.json'), JSON.stringify({ version: 1, kind: 'prop' }))
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify({ id: 'slash', name: '베기', character: 'knight' }))
  effects = installEffectSet()
  sword = installSword()
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'removal', path: game, name: 'Removal', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'removal', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})
test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('shows the room that uses a prop, and opens it', async () => {
  await card('draft_cave_rock').click()
  await page.getByRole('button', { name: '더 보기' }).click()
  await page.getByRole('menuitem', { name: '게임에서 빼기' }).click()
  const uses = dialog().getByRole('region', { name: '먼저 치울 곳' })
  await expect(uses.getByRole('button')).toHaveCount(1)
  await expect(uses.getByRole('button')).toContainText('소품')
  await expect(dialog().getByRole('button', { name: '게임에서 빼기' })).toHaveCount(0)
  await shot('1-쓰는-곳')
  await uses.getByRole('button').click()
  await expect(dialog()).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(legacyRoom)
  await expect(page.getByText('방을 불러오는 중')).toHaveCount(0)
  await shot('2-쓰는-방으로')
  expect(existsSync(registeredRoomPath(game, 'draft_cave_rock'))).toBe(true)
})

test('takes an unused prop out with Delete, puts it back, and restores it later from 정리', async () => {
  const folder = registeredRoomPath(game, 'extra_rock')
  const before = files(folder)
  await menu('에셋').click()
  await card('extra_rock').focus()
  await page.keyboard.press('Delete')
  const undo = page.locator('.removal-undo')
  await expect(undo).toContainText('게임에서 뺌')
  await expect(card('extra_rock')).toHaveCount(0)
  expect(existsSync(folder)).toBe(false)
  await shot('3-바로-빼기')
  await undo.getByRole('button', { name: '되돌리기' }).click()
  await expect(card('extra_rock')).toBeVisible()
  expect(files(folder)).toEqual(before)

  await card('extra_rock').focus()
  await page.keyboard.press('Delete')
  await expect(undo.getByRole('button', { name: '되돌리기' })).toBeVisible()
  await menu('정리').click()
  await page.getByRole('navigation', { name: '종류' }).getByRole('button', { name: /게임에서 뺀 것/ }).click()
  const kept = page.getByRole('article', { name: 'extra_rock' })
  await expect(kept).toContainText('소품')
  await shot('4-정리에서-되살리기')
  await kept.getByRole('button', { name: '되살리기' }).click()
  await expect(page.getByText('게임에서 뺀 것 없음')).toBeVisible()
  await expect(undo).toHaveCount(0)
  expect(files(folder)).toEqual(before)
})

test('leads from an effect to the set it is in, and takes the set out with it', async () => {
  const before = [files(effects.set), files(effects.effect)]
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /불꽃/ }).first().click()
  const sheet = page.getByRole('region', { name: '이펙트 화면' })
  await sheet.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '게임에서 빼기' }).click()
  const use = dialog().getByRole('region', { name: '먼저 치울 곳' }).getByRole('button')
  await expect(use).toContainText('불꽃 세트')
  await shot('7-이펙트-세트')
  await use.click()
  const undo = page.locator('.removal-undo')
  await expect(undo).toContainText('「불꽃 세트」 게임에서 뺌')
  await expect(sheet).toHaveCount(0)
  expect([existsSync(effects.set), existsSync(effects.effect)]).toEqual([false, false])
  await undo.getByRole('button', { name: '되돌리기' }).click()
  await expect(undo).toContainText('게임에 되돌림')
  expect([files(effects.set), files(effects.effect)]).toEqual(before)
})

test('takes a weapon out once nobody starts with it, and restores it with its settings', async () => {
  const [characters, weapons] = ['workbench-characters.json', 'workbench-weapons.json'].map((name) => join(game, name))
  writeFileSync(characters, JSON.stringify({ version: 1, characters: { knight: { weapon: sword } } }))
  writeFileSync(weapons, JSON.stringify({ version: 1, weapons: { [sword]: { attack: 3 } } }))
  await menu('에셋').click()
  await card(sword).focus()
  await page.keyboard.press('Delete')
  await expect(dialog().getByRole('region', { name: '먼저 치울 곳' }).getByRole('button')).toContainText('시작 무기')
  await shot('8-무기-쓰는-곳')
  await dialog().getByRole('button', { name: '닫기' }).click()
  writeFileSync(characters, JSON.stringify({ version: 1, characters: { knight: {} } }))
  const folder = registeredRoomPath(game, sword)
  const before = [files(folder), readFileSync(weapons, 'utf8')]
  await card(sword).focus()
  await page.keyboard.press('Delete')
  await expect(page.locator('.removal-undo')).toContainText('「은빛 검」 게임에서 뺌')
  expect(existsSync(folder)).toBe(false)
  expect(JSON.parse(readFileSync(weapons, 'utf8')).weapons).toEqual({})
  await menu('정리').click()
  await page.getByRole('navigation', { name: '종류' }).getByRole('button', { name: /게임에서 뺀 것/ }).click()
  await page.getByRole('article', { name: '은빛 검' }).getByRole('button', { name: '되살리기' }).click()
  await expect(page.getByText('게임에서 뺀 것 없음')).toBeVisible()
  expect([files(folder), readFileSync(weapons, 'utf8')]).toEqual(before)
})

test('asks about a character\'s skills, and stops at a file it cannot read', async () => {
  await menu('에셋').click()
  await card('knight').focus()
  await page.keyboard.press('Delete')
  const go = dialog().getByRole('button', { name: '게임에서 빼기', exact: true })
  await expect(go).toBeDisabled()
  await dialog().getByRole('button', { name: /스킬 1개도 함께 빼기/ }).click()
  await expect(go).toBeEnabled()
  await shot('5-스킬도-함께')
  writeFileSync(join(registeredRoomPath(game, legacyRoom), 'map.json'), '{ broken')
  // Before the closed window's `close` event, which comes a task later: it must not take the next one with it.
  await dialog().getByRole('button', { name: '취소' }).evaluate((cancel: HTMLElement) => {
    cancel.click()
    const next = document.querySelector<HTMLElement>('[data-card="registered:extra_rock"]')!
    next.focus()
    next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
  })
  await expect(dialog().getByRole('region', { name: '읽지 못한 것' })).toContainText(legacyRoom)
  await expect(go).toHaveCount(0)
  await shot('6-읽지-못함')
  expect(existsSync(registeredRoomPath(game, 'extra_rock'))).toBe(true)
})
