import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { registerMake, registrationPreview, restoreAssetRegistration } from '../../src/main/assets/transfer'
import { newSpec } from '../../src/shared/maker/spec'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import type { AppConfig } from '../../src/shared/types'
import type { StatusFile } from '../../src/shared/maker/files'
import { copyV1RegistrationGame, missingRegistrationGame } from '../fixtures/registration-game'
import { emptyAseprite } from '../fixtures/aseprite'
import { newManifest, newStatus } from '../unit/fixtures/maker/v3'

const APP_DIR = join(__dirname, '..', '..')
const CHAR = 'test_hero'
const missingInkArchive = missingRegistrationGame('ink-archive')
const missingEmberMiner = missingRegistrationGame('ember-miner')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

async function launchApp() {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: join(root, 'userData'), PATH: `${join(root, 'bin')}:${env.PATH ?? ''}`, WB_ASEPRITE_LOG: join(root, 'opened.txt') } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

async function openFixtureGame(path: string) {
  await app.close()
  writeFileSync(join(path, 'project.godot'), '[application]\nconfig/name="Registration Fixture"\n')
  mkdirSync(join(path, '.workbench'), { recursive: true })
  writeFileSync(join(path, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  const configFile = join(root, 'userData', 'config.json')
  const config: AppConfig = JSON.parse(readFileSync(configFile, 'utf8'))
  config.games = [{ id: 'registration', path, name: 'Registration Fixture', godotPath: null }]
  config.last = { gameId: 'registration', tab: 'assets', item: null }
  writeFileSync(configFile, JSON.stringify(config))
  await launchApp()
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-registration-'))
  game = join(root, 'game')
  const maker = join(game, 'art/make', CHAR)
  mkdirSync(join(maker, 'requests'), { recursive: true })
  mkdirSync(join(maker, '06-parts/layers'), { recursive: true })
  mkdirSync(join(maker, '06-parts/parts'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Asset Registration"\n')
  const result = newSpec(CHAR, { kind: 'template', template: 'human' }, new Date().toISOString(), [])
  if (!result.ok) throw new Error('Invalid registration fixture')
  const spec = JSON.stringify(result.value)
  writeFileSync(join(maker, 'spec.json'), spec)
  const manifest = JSON.stringify({ ...newManifest(), char: CHAR, specSha256: createHash('sha256').update(spec).digest('hex') })
  writeFileSync(join(maker, 'requests/manifest.json'), manifest)
  const status = newStatus()
  status.char = CHAR
  status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
  for (const step of Object.values(status.steps)) step.state = 'done'
  status.steps['06-parts'].outputs = [
    { file: '06-parts/recompose.png', label: '다시 합친 그림' },
    { file: `06-parts/${CHAR}.aseprite`, label: '작업 파일' }
  ]
  writeFileSync(join(maker, 'status.json'), JSON.stringify(status))
  writeFileSync(join(maker, 'decisions.json'), JSON.stringify({ version: 1, char: CHAR, decisions: [] }))
  writeFileSync(join(maker, '_display.json'), JSON.stringify({ name: '숲의 기사' }))
  const png = new PNG({ width: 80, height: 96 })
  for (let y = 8; y < 88; y++) for (let x = 24; x < 56; x++) png.data.set([82, 150, 77, 255], (y * 80 + x) * 4)
  writeFileSync(join(maker, '06-parts/recompose.png'), PNG.sync.write(png))
  writeFileSync(join(maker, '06-parts/layers/body.png'), PNG.sync.write(png))
  writeFileSync(join(maker, '06-parts/rig.json'), JSON.stringify({ canvas: [80, 96],
    bones: [{ name: 'body', parent: null, pivot: [40, 48] }], slots: [{ name: 'body', bone: 'body', part: 'body' }],
    symbols: { b: '#52964d' } }))
  writeFileSync(join(maker, '06-parts/parts/body.json'), JSON.stringify({ at: [40, 48], rows: ['b'] }))
  writeFileSync(join(maker, `06-parts/${CHAR}.aseprite`), emptyAseprite())

  if (!missingInkArchive) {
    copyV1RegistrationGame('ink-archive', game, 'archive_floor', ['art/make/archive_floor', 'assets/characters/archive_floor', 'palettes'])
  }

  // Use a disposable launcher to exercise the real IPC without opening the user's editor.
  mkdirSync(join(root, 'bin'))
  writeFileSync(join(root, 'bin/aseprite'), '#!/bin/sh\nprintf \'%s\\n\' "$1" >> "$WB_ASEPRITE_LOG"\n', { mode: 0o755 })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'registration', path: game, name: 'Asset Registration', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'registration', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  await launchApp()
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('opens both sources in Aseprite and registers the completed result without deleting production', async ({}, testInfo) => {
  const list = page.getByRole('main', { name: '에셋 목록' })
  const destination = join(game, 'assets/characters', CHAR)
  const maker = join(game, 'art/make', CHAR)
  const opened = (): string[] => existsSync(join(root, 'opened.txt')) ? readFileSync(join(root, 'opened.txt'), 'utf8').trim().split('\n') : []
  await list.locator(`[data-card="make:${CHAR}"]`).click()
  const sheet = page.getByRole('region', { name: '에셋 한 장' })
  await expect(sheet.getByRole('heading', { name: '숲의 기사', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Aseprite로 열기', exact: true }).click()
  await expect.poll(opened).toEqual([join(maker, `06-parts/${CHAR}.aseprite`)])
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setBounds({ width, height: 960 }), width)
    const header = sheet.locator('.screen-head')
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(page.getByRole('button', { name: '게임에 넣기', exact: true })).toBeInViewport()
    await page.screenshot({ path: testInfo.outputPath(`maker-register-${width}.png`) })
  }
  await sheet.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  const role = page.getByRole('dialog', { name: '에셋 역할 고르기' })
  await role.getByRole('combobox').selectOption('enemy')
  await role.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect(page.getByRole('region', { name: '에셋 한 장' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '숲의 기사', exact: true })).toBeVisible()
  await expect(page.getByText('80×96', { exact: false }).first()).toBeVisible()
  expect(existsSync(join(maker, 'status.json'))).toBe(true)
  expect(existsSync(join(destination, '06-parts/layers/body.png'))).toBe(true)
  const layout: unknown = JSON.parse(readFileSync(join(destination, 'asset.json'), 'utf8'))
  expect(layout).toMatchObject({ displayName: '숲의 기사', motions: { 기준그림: { frameWidth: 80, frameHeight: 96, frameCount: 1 } } })
  await page.getByRole('button', { name: 'Aseprite로 열기', exact: true }).click()
  await expect.poll(opened).toEqual([join(maker, `06-parts/${CHAR}.aseprite`), join(destination, `06-parts/${CHAR}.aseprite`)])
  await page.screenshot({ path: testInfo.outputPath('registered-asset.png') })

  // Returning to the list offers the registered copy (one card; the made asset is in the game) instead of overwriting it.
  writeFileSync(join(destination, `06-parts/${CHAR}.aseprite`), 'edited after registration')
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await expect(list.locator(`[data-card="registered:${CHAR}"]`)).toHaveCount(1)
  await expect(list.locator(`[data-card="make:${CHAR}"]`)).toHaveCount(0)
  await list.locator(`[data-card="registered:${CHAR}"]`).click()
  await expect(page.getByRole('heading', { name: '숲의 기사', exact: true })).toBeVisible()
  expect(readFileSync(join(destination, `06-parts/${CHAR}.aseprite`), 'utf8')).toBe('edited after registration')
})

test('shows migration evidence, rolls back on restart, and lets the user resolve a conflicting save', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const registeredView = page.getByRole('region', { name: '게임에 넣은 에셋' })
  if (await registeredView.isVisible()) await registeredView.getByRole('button', { name: '에셋', exact: true }).click()
  const list = page.getByRole('main', { name: '에셋 목록' })
  await list.locator('[data-card="make:archive_floor"]').click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  const target = join(game, 'assets/characters/archive_floor/tiles.png')
  const png = readFileSync(target)
  await expect(preview.getByText('assets/characters/archive_floor', { exact: true })).toBeVisible()
  await expect(preview.getByText('게임 파일이 제작 결과와 같음', { exact: false })).toHaveCount(2)
  await expect(page.getByText('등록 기록을 새 형식으로 옮깁니다. 게임에서 쓰는 파일은 그대로 둡니다.', { exact: true })).toBeVisible()
  expect(existsSync(join(game, 'art/make/archive_floor/registered-v2.json'))).toBe(false)
  await page.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
  await expect(registeredView).toBeVisible()
  await expect(registeredView.getByRole('status').filter({ hasText: '등록 기록을 옮겼습니다' })).toContainText('이 화면에서 게임에 들어간 파일을 확인하세요')
  expect(existsSync(join(game, 'assets/characters/archive_floor/.workbench-registration'))).toBe(true)
  expect(existsSync(join(game, 'art/make/archive_floor/registered-v2.json'))).toBe(true)
  expect(readFileSync(target)).toEqual(png)

  const interrupt = (stop: 'after-publish' | 'after-commit') => {
    const result = registerMake(game, 'archive_floor', { checkpoint: point => {
      if (point === stop) throw new Error(stop)
    } })
    expect(result).toEqual({ ok: false, message: stop })
  }
  const readPreview = () => page.evaluate(async () => (await window.wb.makerGet('registration', 'archive_floor'))?.registration)
  await app.close()
  const output = PNG.sync.read(png)
  output.data[0] ^= 1
  writeFileSync(join(game, 'art/make/archive_floor/tiles.png'), PNG.sync.write(output))
  interrupt('after-publish')
  expect(readFileSync(target)).not.toEqual(png)
  await launchApp()
  expect(readFileSync(target)).toEqual(png)
  expect(await readPreview()).toMatchObject({ state: 'update' })

  await app.close()
  interrupt('after-commit')
  output.data[1] ^= 1
  const external = PNG.sync.write(output)
  writeFileSync(target, external)
  await launchApp()
  const recovery = await readPreview()
  expect(recovery).toMatchObject({ state: 'recovery-needed', conflict: { current: 'assets/characters/archive_floor/tiles.png' } })
  if (!recovery?.conflict?.original) throw new Error('Missing material recovery paths')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const recoveredPreview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(recoveredPreview.getByText(recovery.conflict.current, { exact: true })).toBeVisible()
  await expect(recoveredPreview.getByText(recovery.conflict.original, { exact: true })).toBeVisible()
  await expect(recoveredPreview.getByRole('button', { name: '현재 파일 유지' })).toBeVisible()
  await recoveredPreview.getByRole('button', { name: '보관한 원본 복원' }).click()
  await expect(recoveredPreview.getByRole('button', { name: '보관한 원본 복원' })).toHaveCount(0)
  expect(await readPreview()).toMatchObject({ state: 'update' })
  expect(readFileSync(target)).toEqual(png)
  expect(readFileSync(join(game, recovery.conflict.original))).toEqual(png)
  const archive = await page.getByRole('status').filter({ hasText: '외부 저장본의 보관 위치' }).innerText()
  expect(readFileSync(join(game, archive.split(': ').at(-1)!))).toEqual(external)
})

test('retries a settings edit rejected during an interrupted registration', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const asset = 'archive_floor'
  const preview = registrationPreview(game, asset)!
  if (preview.state === 'migrate') expect(registerMake(game, asset, { approval: preview.approval })).toEqual({ ok: true })
  const source = join(game, 'art/make', asset, 'tiles.png')
  const image = PNG.sync.read(readFileSync(source))
  image.data[2] ^= 4
  writeFileSync(source, PNG.sync.write(image))
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-publish') throw new Error(point)
  } })).toEqual({ ok: false, message: 'after-publish' })

  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
  const folder = dialog.getByLabel('에셋 폴더', { exact: false })
  const view = dialog.getByLabel('전투 시점', { exact: true })
  const originalView = await view.inputValue()
  const newView = originalView === 'top' ? 'side' : 'top'
  const error = '중단된 에셋 등록을 복원한 뒤 등록 폴더를 바꿀 수 있습니다.'
  let logs = ''
  const stderr = app.process().stderr
  const collect = (chunk: Buffer) => { logs += chunk.toString() }
  stderr?.on('data', collect)
  try {
    await folder.fill('assets/alternate-characters')
    await expect.poll(() => logs).toContain(error)
    const saveError = dialog.getByRole('alert').filter({ hasText: error })
    await expect(saveError).toBeVisible()
    const retryError = logs.length
    await view.selectOption(newView)
    await expect.poll(() => logs.slice(retryError)).toContain(error)
    await expect(saveError).toBeVisible()
    const settings = () => page.evaluate(async () => (await window.wb.getSettings('registration')).settings)
    expect(await settings()).toMatchObject({ characterDir: 'assets/characters', view: originalView })
    expect(restoreAssetRegistration(game, asset)).toEqual({ ok: true })
    await view.selectOption(originalView)
    await expect.poll(settings).toMatchObject({ characterDir: 'assets/alternate-characters', view: originalView })
    await expect(saveError).toHaveCount(0)
  } finally {
    stderr?.off('data', collect)
  }
})

test('keeps an edited file when the first registration has no original to restore', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const asset = 'archive_floor'
  const maker = join(game, 'art/make', asset)
  const settings = () => page.evaluate(async () => (await window.wb.getSettings('registration')).settings)
  const dir = (await settings()).characterDir ?? 'assets/characters'
  const target = join(game, dir, asset, 'tiles.png')
  await app.close()
  rmSync(join(game, dir, asset), { recursive: true, force: true })
  rmSync(join(maker, 'registered.json'), { force: true })
  rmSync(join(maker, 'registered-v2.json'), { force: true })
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-commit') throw new Error(point)
  } })).toEqual({ ok: false, message: 'after-commit' })
  const edited = PNG.sync.read(readFileSync(target))
  edited.data[0] ^= 2
  const bytes = PNG.sync.write(edited)
  writeFileSync(target, bytes)

  await launchApp()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview.getByText(join(dir, asset, 'tiles.png'), { exact: true })).toBeVisible()
  await expect(preview.getByRole('button', { name: '보관한 원본 복원' })).toHaveCount(0)
  await preview.getByRole('button', { name: '현재 파일 유지' }).click()
  await expect(page.getByRole('status').filter({ hasText: '게임에서 변경한 파일을 유지했습니다.' })).toBeVisible()
  await expect(preview.getByRole('button', { name: '현재 파일 유지' })).toHaveCount(0)
  expect(readFileSync(target)).toEqual(bytes)
  expect(await page.evaluate(async () => (await window.wb.makerGet('registration', 'archive_floor'))?.registration))
    .toMatchObject({ state: 'update' })
})

test('archives an edited publication and lets the user retry the first registration', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const asset = 'archive_floor'
  const maker = join(game, 'art/make', asset)
  const settings = await page.evaluate(async () => (await window.wb.getSettings('registration')).settings)
  const dir = settings.characterDir ?? 'assets/characters'
  const destination = join(game, dir, asset)
  const target = join(destination, 'tiles.png')
  const record = join(maker, 'registered-v2.json')
  await app.close()
  rmSync(destination, { recursive: true, force: true })
  rmSync(join(maker, 'registered.json'), { force: true })
  rmSync(record, { force: true })
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-publish') throw new Error(point)
  } })).toEqual({ ok: false, message: 'after-publish' })
  const edited = PNG.sync.read(readFileSync(target))
  edited.data[0] ^= 2
  const bytes = PNG.sync.write(edited)
  writeFileSync(target, bytes)

  await launchApp()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  const archive = preview.getByRole('button', { name: '편집본 보관하고 등록 취소' })
  await expect(archive).toBeVisible()
  await expect(preview.getByRole('button', { name: '현재 파일 유지' })).toHaveCount(0)
  await archive.click()
  const status = await page.getByRole('status').filter({ hasText: '외부 저장본의 보관 위치' }).innerText()
  expect(readFileSync(join(game, status.split(': ').at(-1)!))).toEqual(bytes)
  expect(existsSync(destination)).toBe(false)
  expect(existsSync(record)).toBe(false)
  expect(await page.evaluate(async () => (await window.wb.makerGet('registration', 'archive_floor'))?.registration))
    .toMatchObject({ state: 'new' })

  await page.getByRole('button', { name: '등록하기', exact: true }).click()
  await expect(page.getByRole('region', { name: '게임에 넣은 에셋' })).toBeVisible()
  expect(existsSync(record)).toBe(true)
  expect(readFileSync(target)).toEqual(readFileSync(join(maker, 'tiles.png')))
  expect(readFileSync(join(game, status.split(': ').at(-1)!))).toEqual(bytes)
})

test('explains that the game path is empty before restoring a late edit', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const asset = 'archive_floor'
  const maker = join(game, 'art/make', asset)
  await app.close()
  const before = registrationPreview(game, asset)!
  if (before.state === 'migrate') expect(registerMake(game, asset, { approval: before.approval })).toEqual({ ok: true })
  const current = registrationPreview(game, asset)!
  const gamePath = join(current.dir, 'tiles.png')
  const target = join(game, gamePath)
  const edited = PNG.sync.read(readFileSync(target))
  edited.data[2] ^= 1
  writeFileSync(join(maker, 'tiles.png'), PNG.sync.write(edited))
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-publish') throw new Error(point)
  } })).toEqual({ ok: false, message: 'after-publish' })
  const journal = registrationPreview(game, asset)!.journal!
  const saved = journal.replace(/\/journal$/, '/originals/rollback-0')
  // Reproduce the on-disk state after rollback moved the published PNG and an open editor saved to it.
  renameSync(target, join(game, saved))
  edited.data[1] ^= 2
  const bytes = PNG.sync.write(edited)
  writeFileSync(join(game, saved), bytes)

  await launchApp()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview.getByText(saved, { exact: true })).toBeVisible()
  await expect(preview.getByText('게임 경로가 비어 있습니다.', { exact: false })).toBeVisible()
  await expect(preview.getByText(gamePath, { exact: true })).toBeVisible()
  await expect(preview.getByRole('button', { name: '현재 파일 유지' })).toHaveCount(0)
  expect(existsSync(target)).toBe(false)
  await preview.getByRole('button', { name: '편집본을 게임에 놓기' }).click()
  await expect(preview.getByRole('button', { name: '편집본을 게임에 놓기' })).toHaveCount(0)
  expect(readFileSync(target)).toEqual(bytes)
  expect(readFileSync(join(game, saved))).toEqual(bytes)
})

for (const fromTodo of [true, false]) {
  test(fromTodo ? 'compares an ambiguous v1 item and keeps the game picture from Todo'
    : 'confirms a revision, migrates its v1 record and replaces the game picture without leaving the maker page', async () => {
    test.skip(Boolean(missingInkArchive), missingInkArchive)
    const asset = 'stamp_icon'
    const step = '05-item'
    const itemGame = join(root, fromTodo ? 'item-game-todo' : 'item-game-maker')
    const maker = join(itemGame, 'art/make', asset)
    const target = join(itemGame, 'assets/characters', asset)
    copyV1RegistrationGame('ink-archive', itemGame, asset, [`art/make/${asset}`, `assets/characters/${asset}`, 'palettes'])
    writeFileSync(join(itemGame, 'project.godot'), '[application]\nconfig/name="Item Registration"\n')
    const statusFile = join(maker, 'status.json')
    const status: StatusFile = JSON.parse(readFileSync(statusFile, 'utf8'))
    const final = status.steps[step]
    const picture = asset + '.png'
    const edit = (path: string, pixel: number) => {
      const png = PNG.sync.read(readFileSync(path))
      png.data.set(pixel === 0 ? [255, 0, 255, 255] : [0, 255, 255, 255], pixel * 4)
      writeFileSync(path, PNG.sync.write(png))
    }
    for (let revision = 0; revision < 2; revision++) {
      const archive = join(maker, step, '_attempt-' + final.attempt++)
      mkdirSync(archive, { recursive: true })
      cpSync(join(target, step, 'checks.json'), join(archive, 'checks.json'))
      for (const path of [picture, asset + '.aseprite', 'item.json']) cpSync(join(maker, path), join(archive, path))
      edit(join(maker, picture), revision)
      if (revision === 0) cpSync(join(maker, picture), join(target, picture))
    }
    final.startedAt = final.endedAt = '2099-01-01T01:00:00.000Z'
    if (!fromTodo) final.state = 'needs_review'
    writeFileSync(statusFile, JSON.stringify(status))
    const gamePng = readFileSync(join(target, picture))
    const makerPng = readFileSync(join(maker, picture))

    await app.close()
    const configFile = join(root, 'userData', 'config.json')
    const config: AppConfig = JSON.parse(readFileSync(configFile, 'utf8'))
    const games = [{ id: 'registration', path: itemGame, name: 'Item Registration', godotPath: null }]
    const last = { gameId: 'registration', tab: 'assets', item: null }
    writeFileSync(configFile, JSON.stringify({ ...config, games, last }))
    await launchApp()
    const row = page.getByRole('complementary', { name: '할 일 목록' })
      .getByRole('region', { name: '내가 확인할 것', exact: true }).getByRole('button', { name: /도장 보상/ })
    const sheet = page.getByRole('region', { name: '에셋 한 장' })
    const migration = page.getByRole('button', { name: '등록 기록 이전', exact: true })
    if (fromTodo) {
      await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '할 일', exact: true }).click()
      await row.click()
    } else {
      await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${asset}"]`).click()
      await sheet.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
      const role = page.getByRole('dialog', { name: '에셋 역할 고르기' })
      await role.getByRole('combobox').selectOption('item')
      await role.getByRole('button', { name: '게임에 넣기', exact: true }).click()
      await expect(sheet.getByText('확정했습니다. 등록 미리보기에서 경로를 확인한 뒤 ‘등록 기록 이전’을 눌러 승인하세요.', { exact: true })).toBeVisible()
      await expect(migration).toBeVisible()
      expect(existsSync(join(maker, 'registered-v2.json'))).toBe(false)
    }
    const preview = page.getByRole('region', { name: '등록 미리보기' })
    await expect(preview).toContainText('같은 검사 기록이 여럿이라 등록 시도 확인 불가')
    await migration.click()
    if (fromTodo) {
      await expect(row).toContainText('게임 파일 처리를 고르세요')
    } else {
      await expect(sheet.getByRole('status').filter({ hasText: '등록 기록을 옮겼습니다' }))
        .toContainText('새 그림은 아직 들어가지 않았습니다. 게임 파일 처리를 고르세요')
      await expect(sheet.getByRole('group', { name: '게임 파일 처리 선택' })).toBeVisible()
      expect(readFileSync(join(target, picture))).toEqual(gamePng)
    }
    const gameImage = preview.getByRole('img', { name: '현재 게임 그림' })
    const makerImage = preview.getByRole('img', { name: '새 제작 그림' })
    await expect(gameImage).toHaveAttribute('src', 'data:image/png;base64,' + gamePng.toString('base64'))
    await expect(makerImage).toHaveAttribute('src', 'data:image/png;base64,' + makerPng.toString('base64'))
    await expect(gameImage).toHaveJSProperty('naturalWidth', 32)
    await expect(makerImage).toHaveJSProperty('naturalWidth', 32)
    await expect(preview.getByText('바뀐 픽셀 1개', { exact: true })).toBeVisible()
    const keep = preview.getByRole('button', { name: '게임 그림 그대로 두기(새 그림은 넣지 않음)', exact: true })
    const replace = preview.getByRole('button', { name: '옛 그림 보관하고 새 그림으로 바꾸기', exact: true })
    await expect(keep).toBeVisible()
    await expect(replace).toBeVisible()
    if (fromTodo) {
      await keep.click()
      await expect(row).toHaveCount(0)
      expect(readFileSync(join(target, picture))).toEqual(gamePng)
      return
    }

    await replace.click()
    const receipt = preview.getByRole('region', { name: '게임 원본 보관본' })
    await expect(receipt.getByRole('listitem')).toHaveCount(1)
    const pictureBackup = receipt.getByRole('listitem').filter({ has: page.getByRole('button', { name: picture + ' 보관본 열기', exact: true }) })
    await expect(pictureBackup).toContainText(picture + ' · 교체 · 옛 파일은 보관본으로')
    const archived = await pictureBackup.locator('code').filter({ hasText: /^\.workbench\// }).innerText()
    expect(readFileSync(join(itemGame, archived))).toEqual(gamePng)
    expect(readFileSync(join(target, picture))).toEqual(makerPng)
  })
}

for (const [asset, step, metadata, exports] of [
  ['book_pile', '05-prop', 'prop.json', ['book_pile.png', 'book_pile.aseprite']],
  ['archive_tiles', '05-tileset', 'tileset.json', ['tiles.png', 'lower.png', 'tiles.aseprite']]
] as const) {
  test(`keeps the confirmed ${asset} revision ready to publish after proven v1 migration`, async () => {
    test.skip(Boolean(missingInkArchive), missingInkArchive)
    const fixture = join(root, `migration-${asset}`)
    const maker = join(fixture, 'art/make', asset)
    const target = join(fixture, 'assets/characters', asset)
    copyV1RegistrationGame('ink-archive', fixture, asset, [`art/make/${asset}`, `assets/characters/${asset}`, 'palettes'])
    const statusPath = join(maker, 'status.json')
    const status: StatusFile = JSON.parse(readFileSync(statusPath, 'utf8'))
    const final = status.steps[step]
    const archived = join(maker, step, '_attempt-' + final.attempt++)
    mkdirSync(archived, { recursive: true })
    if (step === '05-tileset') mkdirSync(join(archived, 'outputs'))
    cpSync(join(target, step, 'checks.json'), join(archived, 'checks.json'))
    for (const file of [metadata, ...exports]) {
      cpSync(join(target, file), join(archived, step === '05-tileset' && file.endsWith('.png') ? 'outputs/' + file : file))
    }
    final.startedAt = final.endedAt = '2099-01-01T01:00:00.000Z'
    final.state = 'needs_review'
    // A tileset record from the current tools carries the hashes of the work PNGs its checks saw.
    if (step === '05-tileset') {
      final.workPngSha256 = Object.fromEntries(['tiles.png', 'lower.png'].map((file) =>
        [file, createHash('sha256').update(readFileSync(join(maker, step, file))).digest('hex')]))
    }
    const original = readFileSync(join(target, metadata))
    const changed = JSON.parse(original.toString('utf8'))
    if (step === '05-prop') {
      changed.light = { color: '#ffc773', radius: 96, at: [20, 30] }
      const specPath = join(maker, 'spec.json')
      const spec = JSON.parse(readFileSync(specPath, 'utf8'))
      spec.prop.light = { color: 'warm', range: 'medium' }
      const specBytes = JSON.stringify(spec)
      writeFileSync(specPath, specBytes)
      const manifestPath = join(maker, 'requests/manifest.json')
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      manifest.specSha256 = createHash('sha256').update(specBytes).digest('hex')
      const manifestBytes = JSON.stringify(manifest)
      writeFileSync(manifestPath, manifestBytes)
      status.manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex')
    } else {
      changed.variants = { file: 'variants.png', upper: 1, lower: 0, weights: { upper: [6, 1], lower: [6] } }
      cpSync(join(maker, 'lower.png'), join(maker, 'variants.png'))
      final.outputs.push({ file: 'variants.png', label: '바닥 변형' })
    }
    writeFileSync(statusPath, JSON.stringify(status))
    writeFileSync(join(maker, metadata), JSON.stringify(changed))

    await openFixtureGame(fixture)
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${asset}"]`).click()
    const sheet = page.getByRole('region', { name: '에셋 한 장' })
    await sheet.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
    if (step === '05-prop') {
      const role = page.getByRole('dialog', { name: '에셋 역할 고르기' })
      await role.getByRole('combobox').selectOption('prop')
      await role.getByRole('button', { name: '게임에 넣기', exact: true }).click()
    }
    const preview = sheet.getByRole('region', { name: '등록 미리보기' })
    await expect(preview).toContainText('지난 시도 보관본과 일치')
    await sheet.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
    await expect.poll(() => existsSync(join(maker, 'registered-v2.json'))).toBe(true)
    expect(readFileSync(join(target, metadata))).toEqual(original)
    if (step === '05-tileset') expect(existsSync(join(target, 'variants.png'))).toBe(false)
    await expect(sheet.getByRole('status').filter({ hasText: '등록 기록을 옮겼습니다' }))
      .toContainText('확정한 결과는 아직 게임에 없습니다')
    if (step === '05-prop') {
      rmSync(join(target, metadata))
      const repair = sheet.getByRole('button', { name: '누락 파일 복구', exact: true })
      await expect(repair).toBeVisible()
      await repair.click()
      await expect.poll(() => existsSync(join(target, metadata)) ? readFileSync(join(target, metadata)) : null).toEqual(original)
    }
    await sheet.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
    await expect.poll(() => JSON.parse(readFileSync(join(target, metadata), 'utf8'))).toEqual(changed)
    if (step === '05-tileset') expect(readFileSync(join(target, 'variants.png'))).toEqual(readFileSync(join(maker, 'variants.png')))
  })
}

test('counts door props, updates the open view from game files and marks rooms that need migration', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const fixture = join(root, 'prop-rooms')
  copyV1RegistrationGame('ink-archive', fixture, 'book_pile',
    ['art/make/book_pile', 'assets/characters/book_pile', 'assets/characters/archive_room', 'palettes'])
  const rooms = join(fixture, 'assets/characters')
  const doorRoom = join(rooms, 'door_room')
  mkdirSync(doorRoom)
  const legacyRoom: MapOutput = JSON.parse(readFileSync(join(rooms, 'archive_room/map.json'), 'utf8'))
  const info = JSON.parse(readFileSync(join(rooms, 'archive_room/asset.json'), 'utf8'))
  writeFileSync(join(doorRoom, 'asset.json'), JSON.stringify({ ...info, kind: 'map', displayName: '문이 있는 방' }))
  const door = { id: 'door', cell: [0, 0] as [number, number], frame: 'book_pile', openFrame: 'book_pile' }
  const room = { ...writeMapOutput(legacyRoom, {}), props: [], exits: [door] }
  const roomPath = join(doorRoom, 'map.json')
  writeFileSync(roomPath, JSON.stringify(writeMapOutput(room, {})))
  await openFixtureGame(fixture)
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:book_pile"]').click()
  const glow = page.getByRole('checkbox', { name: '빛을 냄', exact: true })
  await expect(glow).not.toBeChecked()
  await glow.check()
  await expect(page.getByText(/서고 첫 방 6개.*게임에서 빛을 보려면 방도 새 형식으로 넣어야 합니다/)).toBeVisible()
  await expect(page.getByText(/문이 있는 방 1개/)).toBeVisible()
  const exit = { id: 'other-door', cell: [1, 0] as [number, number], openFrame: 'book_pile' }
  writeFileSync(roomPath, JSON.stringify(writeMapOutput({ ...room, exits: [door, exit] }, {})))
  await expect(page.getByText(/문이 있는 방 2개/)).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('바꾼 빛 설정을 아직 보내지 않았습니다.')
})

test('explains both editor choices and shows the archived game editor after reopening', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const asset = 'stamp_icon'
  const itemGame = join(root, 'editor-choice-game')
  const maker = join(itemGame, 'art/make', asset)
  const target = join(itemGame, 'assets/characters', asset)
  copyV1RegistrationGame('ink-archive', itemGame, asset,
    [`art/make/${asset}`, `assets/characters/${asset}`, 'palettes'])
  writeFileSync(join(itemGame, 'project.godot'), '[application]\nconfig/name="Editor Choice"\n')
  const migration = registrationPreview(itemGame, asset)
  expect(registerMake(itemGame, asset, { approval: migration?.approval })).toEqual({ ok: true })
  const editor = asset + '.aseprite'
  const gameEditor = join(target, editor)
  const makerEditor = join(maker, editor)
  const oldEditor = readFileSync(gameEditor)
  const newEditor = readFileSync(makerEditor)
  oldEditor.writeUInt32LE(oldEditor.readUInt32LE(14) + 1, 14)
  newEditor.writeUInt32LE(newEditor.readUInt32LE(14) + 2, 14)
  writeFileSync(gameEditor, oldEditor)
  writeFileSync(makerEditor, newEditor)
  const picture = join(maker, asset + '.png')
  const png = PNG.sync.read(readFileSync(picture))
  png.data[0] ^= 2
  writeFileSync(picture, PNG.sync.write(png))

  await app.close()
  const configFile = join(root, 'userData', 'config.json')
  const config: AppConfig = JSON.parse(readFileSync(configFile, 'utf8'))
  const games = [{ id: 'registration', path: itemGame, name: 'Editor Choice', godotPath: null }]
  const last = { gameId: 'registration', tab: 'assets', item: null }
  writeFileSync(configFile, JSON.stringify({ ...config, games, last }))
  await launchApp()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '할 일', exact: true }).click()
  const row = page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /도장 보상/ })
  await row.click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  const keep = preview.getByRole('button', { name: '게임 편집본 그대로 두기', exact: true })
  const replace = preview.getByRole('button', { name: '옛 편집본 보관하고 새 편집본으로 바꾸기', exact: true })
  await expect(row).toContainText('게임 편집본 처리를 고르세요')
  await expect(keep).toBeVisible()
  await expect(replace).toBeVisible()
  await expect(preview).toContainText('새 PNG를 덮어쓸 수 있습니다')
  const log = join(root, 'opened.txt')
  await preview.getByRole('button', { name: '게임 편집본을 Aseprite로 열기' }).click()
  await expect.poll(() => existsSync(log) ? readFileSync(log, 'utf8') : '').toContain(gameEditor)
  await preview.getByRole('button', { name: '더 보기', exact: true }).click()
  await preview.getByRole('menuitem', { name: '제작 편집본을 Aseprite로 열기' }).click()
  await expect.poll(() => existsSync(log) ? readFileSync(log, 'utf8') : '').toContain(makerEditor)
  await replace.click()

  const receipt = page.getByRole('region', { name: '게임 원본 보관본' })
  await expect(receipt.getByRole('listitem')).toContainText(editor + ' · 교체 · 옛 파일은 보관본으로')
  const location = receipt.getByText(/\.workbench\/registration\/.+\/originals\//)
  await expect(location).toBeVisible()
  const saved = (await location.innerText()).trim()
  await expect(receipt.getByRole('button', { name: editor + ' 보관본 열기' })).toBeVisible()
  expect(readFileSync(join(itemGame, saved))).toEqual(oldEditor)
  expect(readFileSync(gameEditor)).toEqual(newEditor)
  await page.getByRole('button', { name: '제작 화면 열기', exact: true }).click()
  const reopened = page.getByRole('region', { name: '등록 미리보기' }).getByRole('region', { name: '게임 원본 보관본' })
  await expect(reopened.getByText(saved, { exact: true })).toBeVisible()
})

test('restores or copies a changed character basis from the registration screen', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const heroGame = join(root, 'hero-game')
  const asset = 'archive_hero'
  const copy = 'archive_hero_variant'
  const maker = join(heroGame, 'art/make', asset)
  const target = join(heroGame, 'assets/characters', asset)
  const basis = join(maker, '04-touch/base.png')
  const record = join(maker, 'registered-v2.json')
  const digest = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')
  const files = (path: string) => Object.fromEntries(
    readdirSync(path, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
      .map(file => [join(file.parentPath, file.name).slice(path.length + 1), digest(readFileSync(join(file.parentPath, file.name)))])
  )
  copyV1RegistrationGame('ink-archive', heroGame, asset,
    [`art/make/${asset}`, `assets/characters/${asset}`, 'palettes', 'project.godot'])
  writeFileSync(join(maker, '_display.json'), JSON.stringify({ name: '검증용 탐험가' }))

  await app.close()
  const configFile = join(root, 'userData', 'config.json')
  const config: AppConfig = JSON.parse(readFileSync(configFile, 'utf8'))
  const games = [{ id: 'registration', path: heroGame, name: 'Hero Registration', godotPath: null }]
  const last = { gameId: 'registration', tab: 'assets', item: null }
  writeFileSync(configFile, JSON.stringify({ ...config, games, last }))
  await launchApp()
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  const openOriginal = async () => {
    await menu.getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${asset}"]`).click()
  }
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  const reason = '기준 그림이 바뀌어 다시 넣을 수 없습니다. 영향받는 동작은 attack, idle, walk입니다.'
  const next = '제작의 기준 그림을 등록할 때로 되돌리거나, 바뀐 그림은 새 이름으로 만드세요'
  await openOriginal()
  await expect(preview).toContainText('게임에 있는 동작 attack, idle, walk와 효과는 그대로 둡니다.')
  await page.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
  await page.getByRole('button', { name: '고쳐서 다시 만들기', exact: true }).click()
  const installed = readFileSync(join(target, '기준그림.png'))
  const originalFiles = files(target)
  const originalRecord = readFileSync(record)
  const original = readFileSync(basis)
  expect(original).toEqual(installed)
  const statusPath = join(maker, 'status.json')
  const status: StatusFile = JSON.parse(readFileSync(statusPath, 'utf8'))
  const touch = status.steps['04-touch']
  const archive = join(maker, '04-touch', `_attempt-${touch.attempt}`)
  const entries = readdirSync(join(maker, '04-touch')).filter(name => !name.startsWith('_attempt-'))
  mkdirSync(archive)
  for (const name of entries) cpSync(join(maker, '04-touch', name), join(archive, name), { recursive: true })
  writeFileSync(join(archive, '_attempt-character-inputs.json'), JSON.stringify({ version: 1, inputs: touch.inputs }))
  const png = PNG.sync.read(original)
  png.data[0] ^= 16
  const changed = PNG.sync.write(png)
  writeFileSync(basis, changed)
  touch.state = 'needs_review'
  touch.attempt++
  writeFileSync(statusPath, JSON.stringify(status))

  const restoreName = '등록할 때 그림으로 되돌리기'
  const copyName = '새 이름으로 복사'
  const pending = page.getByRole('button', { name: '확정(게임에는 넣지 못함)', exact: true })
  await expect(page.getByText(reason, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: restoreName, exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: copyName, exact: true })).toBeEnabled()
  await pending.click()
  // Nothing goes in the game, so the registered asset keeps its role and none is asked (lantern-yard 2차).
  const role = page.getByRole('dialog', { name: '에셋 역할 고르기' })
  await expect(page.getByText('확정했지만 게임에 넣지 못했습니다', { exact: true })).toBeVisible()
  await expect(role).toBeHidden()
  expect(files(target)).toEqual(originalFiles)
  expect(readFileSync(record)).toEqual(originalRecord)
  await menu.getByRole('button', { name: '할 일', exact: true }).click()
  const task = page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /검증용 탐험가/ })
  await expect(task).toContainText(reason)
  await expect(task).toHaveAttribute('title', `검증용 탐험가 · ${reason.slice(0, -1)} · ${next}`)
  await expect(page.getByRole('main', { name: '결정' })).toHaveText('확인할 것 없음')
  await task.click()
  await expect(preview.getByText(next, { exact: false })).toBeVisible()

  await preview.getByRole('button', { name: copyName, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: copyName })
  const name = dialog.getByRole('textbox', { name: '새 영문 이름' })
  const submit = dialog.getByRole('button', { name: '복사하고 제작 화면 열기' })
  await name.fill(asset)
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('이미 쓰는 이름')
  await expect(dialog).toContainText('보이는 이름 「검증용 탐험가」도 함께 복사합니다.')
  await name.fill(copy)
  await submit.click()
  await expect(page.getByRole('heading', { name: '검증용 탐험가', exact: true })).toBeVisible()
  const copiedMaker = join(heroGame, 'art/make', copy)
  expect(JSON.parse(readFileSync(join(copiedMaker, '_display.json'), 'utf8'))).toEqual({ name: '검증용 탐험가' })
  const copiedTarget = join(heroGame, 'assets/characters', copy)
  const copiedRecord = join(copiedMaker, 'registered-v2.json')
  expect(readFileSync(join(copiedMaker, '04-touch/base.png'))).toEqual(changed)
  const request = readFileSync(join(copiedMaker, 'requests/04-touch.md'), 'utf8')
  expect(request.startsWith(`# 04 손질 · ${copy}\n`)).toBe(true)
  expect(request).toContain(`\`art/make/${copy}/\``)
  expect(existsSync(copiedRecord)).toBe(false)
  expect(existsSync(copiedTarget)).toBe(false)
  await page.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await role.getByRole('combobox').selectOption('enemy')
  await role.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect.poll(() => existsSync(copiedRecord)).toBe(true)
  expect(readFileSync(join(copiedTarget, '기준그림.png'))).toEqual(changed)
  const saved = JSON.parse(readFileSync(copiedRecord, 'utf8'))
  expect(saved.files['기준그림.png'].sha256).toBe(digest(changed))
  expect(saved.registrationId).not.toBe(JSON.parse(originalRecord.toString()).registrationId)
  expect(readFileSync(basis)).toEqual(changed)
  expect(files(target)).toEqual(originalFiles)
  expect(readFileSync(record)).toEqual(originalRecord)

  // The copy took the new picture: the original waits for nothing and opens from its asset in the game.
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  const list = page.getByRole('main', { name: '에셋 목록' })
  await expect(list.locator(`[data-card="make:${asset}"]`)).toHaveCount(0)
  await list.locator(`[data-card="registered:${asset}"]`).click()
  await page.getByRole('button', { name: '고쳐서 다시 만들기', exact: true }).click()
  await expect(preview.getByText(`이 그림은 복사본 ${copy}에 있습니다.`, { exact: false })).toBeVisible()
  await preview.getByRole('button', { name: restoreName, exact: true }).click()
  await expect(page.getByText('게임에 들어감', { exact: true })).toBeVisible()
  expect(readFileSync(basis)).toEqual(installed)
  expect(readFileSync(join(maker, '04-touch', `_attempt-${touch.attempt}`, 'base.png'))).toEqual(changed)
  expect(readFileSync(join(archive, 'base.png'))).toEqual(original)
  expect(files(target)).toEqual(originalFiles)
  expect(readFileSync(record)).toEqual(originalRecord)

  // 이름 변경 on the registered asset reaches the list, asset.json and the make that put it there (glass-cellar 2차).
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await list.locator(`[data-card="registered:${asset}"]`).click()
  await page.locator('.review-screen .screen-head').getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '이름 변경', exact: true }).click()
  const rename = page.getByRole('dialog', { name: '에셋 이름 변경' })
  await expect(rename).toContainText('게임에 넣은 에셋 화면과 제작 화면의 이름이 함께 바뀝니다.')
  await rename.getByRole('textbox', { name: '보이는 이름' }).fill('탐험가 원본')
  await rename.getByRole('button', { name: '저장', exact: true }).click()
  await expect(rename).toBeHidden()
  await expect(page.getByRole('heading', { name: '탐험가 원본', exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(join(target, 'asset.json'), 'utf8')).displayName).toBe('탐험가 원본')
  expect(JSON.parse(readFileSync(join(maker, '_display.json'), 'utf8'))).toEqual({ name: '탐험가 원본' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await expect(list.locator(`[data-card="registered:${asset}"]`)).toContainText('탐험가 원본')
})

test('compares revised character parts and reports which motions keep their old art', async () => {
  test.skip(Boolean(missingEmberMiner), missingEmberMiner)
  const asset = 'wick_hero'
  const partsGame = join(root, 'parts-game')
  const maker = join(partsGame, 'art/make', asset)
  const target = join(partsGame, 'assets/characters', asset)
  const layer = '06-parts/layers/arm_far_lo.png'
  const basis = '기준그림.png'
  const preserved = [basis, 'attack.png', 'idle.png', 'run.png']
  copyV1RegistrationGame('ember-miner', partsGame, asset,
    [`art/make/${asset}`, `assets/characters/${asset}`, 'palettes', 'project.godot'])
  expect(registerMake(partsGame, asset, { approval: registrationPreview(partsGame, asset)?.approval }).ok).toBe(true)
  const before = preserved.map(file => readFileSync(join(target, file)))
  const png = PNG.sync.read(readFileSync(join(target, layer)))
  const pixel = png.data.findIndex((alpha, index) => index % 4 === 3 && alpha !== 0) - 3
  expect(pixel).toBeGreaterThanOrEqual(0)

  await app.close()
  const configFile = join(root, 'userData', 'config.json')
  const config: AppConfig = JSON.parse(readFileSync(configFile, 'utf8'))
  const games = [{ id: 'registration', path: partsGame, name: 'Parts Registration', godotPath: null }]
  const last = { gameId: 'registration', tab: 'assets', item: null }
  writeFileSync(configFile, JSON.stringify({ ...config, games, last }))
  await launchApp()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${asset}"]`).click()
  await page.getByRole('button', { name: '고쳐서 다시 만들기', exact: true }).click()
  const redo = page.getByRole('region', { name: '다시 요청' })
  await redo.getByRole('button', { name: '4 부위', exact: true }).click()
  await expect(redo).toContainText('다른 부위도 다시 자르므로 지난 손질이 새 결과에서 빠질 수 있습니다.')
  png.data[pixel] ^= 16
  const changed = PNG.sync.write(png)
  writeFileSync(join(maker, layer), changed)
  const statusPath = join(maker, 'status.json')
  const status: StatusFile = JSON.parse(readFileSync(statusPath, 'utf8'))
  status.steps['06-parts'].state = 'needs_review'
  status.steps['06-parts'].attempt++
  writeFileSync(statusPath, JSON.stringify(status))

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '할 일', exact: true }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /심지/ }).click()
  await expect(page.getByText('바뀜(1칸)', { exact: true })).toHaveCount(1)
  await expect(page.getByText('그대로', { exact: true })).toHaveCount(11)
  const confirm = page.getByRole('button', { name: / 확정하고 게임에 넣기$/ })
  const partsNotice = '기존 동작 attack, idle, run은 그대로 둡니다. 새 부위는 앞으로 만드는 동작에 쓰입니다.'
  await expect(confirm.locator('..').getByText(partsNotice, { exact: true })).toBeVisible()
  await expect(confirm).toHaveAccessibleDescription(partsNotice)
  await confirm.click()
  const role = page.getByRole('dialog', { name: '에셋 역할 고르기' })
  await role.getByRole('combobox').selectOption('player')
  await role.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '이미 만든 동작 attack, idle, run에는 바뀐 부위가 반영되지 않습니다.' })).toBeVisible()
  expect(readFileSync(join(target, layer))).toEqual(changed)
  expect(preserved.map(file => readFileSync(join(target, file)))).toEqual(before)
  const record = JSON.parse(readFileSync(join(maker, 'registered-v2.json'), 'utf8'))
  expect(record.files[layer].sha256).toBe(createHash('sha256').update(changed).digest('hex'))
})

test('finds a moved registration and links it only after explicit approval', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const fixture = join(root, 'relocated-registration')
  const asset = 'archive_floor'
  const maker = 'art/make/' + asset
  const original = 'assets/characters/' + asset
  const relocated = 'generated/assets/' + asset
  mkdirSync(fixture)
  copyV1RegistrationGame('ink-archive', fixture, asset, [maker, original, 'palettes'])
  const approval = registrationPreview(fixture, asset)?.approval
  expect(registerMake(fixture, asset, { approval }).ok).toBe(true)
  mkdirSync(join(fixture, 'generated/assets'), { recursive: true })
  renameSync(join(fixture, original), join(fixture, relocated))
  const record = join(fixture, maker, 'registered-v2.json')

  await openFixtureGame(fixture)
  writeFileSync(join(fixture, '.workbench/settings.json'), JSON.stringify({ characterDir: 'generated/assets' }))
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const search = page.getByRole('group', { name: '이동한 등록본 찾기' })
  await expect(search.getByRole('button', { name: '이 경로에 연결' })).toHaveCount(0)
  await search.getByRole('button', { name: '이동한 등록본 찾기' }).click()
  await expect(search.getByRole('button', { name: '이 경로에 연결' })).toBeVisible()
  expect(JSON.parse(readFileSync(record, 'utf8')).dir).toBe(original)
  await search.getByRole('button', { name: '이 경로에 연결' }).click()
  await expect.poll(() => JSON.parse(readFileSync(record, 'utf8')).dir).toBe(relocated)
  expect(existsSync(join(fixture, original))).toBe(false)
})

test('starts an unrecorded legacy collision under an unused name', async () => {
  test.skip(Boolean(missingInkArchive), missingInkArchive)
  const fixture = join(root, 'unrecorded-registration')
  const asset = 'archive_floor'
  const maker = 'art/make/' + asset
  const target = 'assets/characters/' + asset
  copyV1RegistrationGame('ink-archive', fixture, asset, [maker, target, 'palettes'])
  rmSync(join(fixture, maker, 'registered.json'))
  const occupied = 'reserved_floor'
  mkdirSync(join(fixture, 'assets/characters', occupied))
  const reference = 'room.tscn'
  writeFileSync(join(fixture, reference), '[ext_resource type="Texture2D" path="res://' + target + '/tiles.png" id="1"]\n')
  const files = [reference, ...[maker, target].flatMap(dir =>
    readdirSync(join(fixture, dir), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(fixture.length + 1)))]
  const snapshot = () => files.map(file => {
    const path = join(fixture, file)
    return { hash: createHash('sha256').update(readFileSync(path)).digest('hex'), modified: statSync(path).mtimeMs }
  })
  const original = snapshot()

  await openFixtureGame(fixture)
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:archive_floor"]').click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText('같은 ID의 에셋이 이미 있습니다.')
  await preview.getByRole('button', { name: '새 에셋', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await expect(form.getByRole('group', { name: '에셋 종류' }).getByRole('button')).toHaveAccessibleName('재질')
  const name = form.getByRole('textbox', { name: '파일 ID', exact: true })
  const start = form.getByRole('button', { name: '만들기 시작', exact: true })
  const displayName = '새 돌바닥'
  await name.fill(occupied)
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill(displayName)
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('A new stone floor')
  await expect(start).toBeDisabled()
  await expect(form).toContainText('이미 쓰는 파일 ID입니다.')
  expect(existsSync(join(fixture, 'art/make', occupied))).toBe(false)

  const next = 'archive_floor_new'
  await name.fill(next)
  await start.click()
  await expect(page.getByRole('region', { name: '에셋 한 장' }).getByRole('heading', { name: displayName, exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(join(fixture, 'art/make', next, 'spec.json'), 'utf8'))).toMatchObject({ kind: 'material', char: next })
  expect(existsSync(join(fixture, 'assets/characters', next))).toBe(false)
  expect(snapshot()).toEqual(original)
})
