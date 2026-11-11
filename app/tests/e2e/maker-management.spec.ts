import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSpec } from '../../src/shared/maker/spec'
import type { AppConfig } from '../../src/shared/types'
import { newManifest, newStatus } from '../unit/fixtures/maker/v3'

const APP_DIR = join(__dirname, '..', '..')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-management-'))
  game = join(root, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Asset Management"\n')
  const spec = newSpec('test_hero', { kind: 'template', template: 'human' }, new Date().toISOString(), [])
  if (!spec.ok) throw new Error('Invalid test fixture')
  const dir = join(game, 'art/make/test_hero')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec.value))
  for (let i = 1; i <= 22; i++) {
    const name = i <= 18 ? `hero_${String(i).padStart(2, '0')}` : `potion_${i - 18}`
    const fixture = newSpec(name, i <= 18 ? { kind: 'template', template: 'human' } : { kind: 'item', item: { size: 32, held: false } }, new Date().toISOString(), [])
    if (!fixture.ok) throw new Error('Invalid library fixture')
    const folder = join(game, 'art/make', name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'spec.json'), JSON.stringify(fixture.value))
  }
  for (const name of ['z_preview_1', 'z_preview_2']) {
    const fixture = newSpec(name, { kind: 'template', template: 'human' }, new Date().toISOString(), [])
    if (!fixture.ok) throw new Error('Invalid preview fixture')
    const folder = join(game, 'art/make', name)
    mkdirSync(join(folder, 'requests'), { recursive: true })
    mkdirSync(join(folder, '04-touch'))
    const specBytes = JSON.stringify(fixture.value)
    writeFileSync(join(folder, 'spec.json'), specBytes)
    const manifest = JSON.stringify({ ...newManifest(), char: name, specSha256: createHash('sha256').update(specBytes).digest('hex') })
    writeFileSync(join(folder, 'requests/manifest.json'), manifest)
    const status = newStatus('04-touch')
    status.char = name
    status.updatedAt = new Date().toISOString()
    status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
    status.steps['04-touch'].outputs = [{ file: '04-touch/base.png', label: '픽셀 그림' }]
    writeFileSync(join(folder, 'status.json'), JSON.stringify(status))
    writeFileSync(join(folder, 'decisions.json'), JSON.stringify({ version: 1, char: name, decisions: [] }))
    const png = new PNG({ width: 32, height: 32 })
    for (let y = 4; y < 28; y++) for (let x = 8; x < 24; x++) png.data.set([82, 150, 77, 255], (y * 32 + x) * 4)
    writeFileSync(join(folder, '04-touch/base.png'), PNG.sync.write(png))
  }
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'management', path: game, name: 'Asset Management', godotPath: null }], godotPath: null, last: { gameId: 'management', tab: 'assets', item: null } }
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

test('filters a large asset library after returning from the editor and switches between cards and rows', async ({}, testInfo) => {
  const list = page.getByRole('main', { name: '캐릭터 목록' })
  const query = list.getByRole('searchbox', { name: '에셋 검색' })
  const kind = list.getByRole('combobox', { name: '에셋 종류' })
  const state = list.getByRole('combobox', { name: '에셋 상태' })
  const items = list.locator('.al-card')
  await expect(items).toHaveCount(25)
  await query.fill('test_hero')
  await list.getByRole('button', { name: /test_hero/ }).click()
  const heading = page.getByRole('heading', { name: '새 캐릭터 · test_hero' })
  await expect(heading).toBeVisible()
  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  await query.fill('POTION')
  await expect(items).toHaveCount(4)
  await expect(heading).not.toBeVisible()
  await kind.selectOption('character')
  await expect(items).toHaveCount(0)
  await expect(list.getByText('조건에 맞는 에셋이 없습니다.')).toBeVisible()
  await list.getByRole('button', { name: '필터 초기화' }).click()
  await expect(items).toHaveCount(25)
  await kind.selectOption('item')
  await expect(items).toHaveCount(4)
  await state.selectOption('review')
  await expect(items).toHaveCount(0)
  await state.selectOption('draft')
  await expect(items).toHaveCount(4)
  await kind.selectOption('all')
  await state.selectOption('all')
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setBounds({ width, height: 900 }), width)
    for (const view of ['카드', '목록']) {
      await list.getByRole('button', { name: view, exact: true }).click()
      const overflow = await list.locator('.al-scroll').evaluate((el) => ({ horizontal: el.scrollWidth > el.clientWidth, vertical: el.scrollHeight > el.clientHeight }))
      expect(overflow).toEqual({ horizontal: false, vertical: true })
      await list.locator('.al-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight })
      await expect(query).toBeInViewport()
      await expect(items.last()).toBeInViewport()
      await list.locator('.al-scroll').evaluate((el) => { el.scrollTop = 0 })
      await page.screenshot({ path: testInfo.outputPath(`library-${view === '카드' ? 'cards' : 'list'}-${width}.png`) })
    }
  }
  await list.getByRole('button', { name: '카드', exact: true }).click()
  await query.fill('z_preview')
  await state.selectOption('review')
  await expect(items).toHaveCount(2)
  for (const canvas of await items.locator('canvas').all()) {
    await expect.poll(() => canvas.evaluate((el) => {
      if (!(el instanceof HTMLCanvasElement)) return false
      const image = el.getContext('2d')?.getImageData(0, 0, el.width, el.height)
      return image !== undefined && image.data.some((value, at) => at % 4 === 3 && value > 0)
    })).toBe(true)
  }
  await page.screenshot({ path: testInfo.outputPath('library-thumbnails.png') })
  await state.selectOption('all')
  await query.fill('test_hero')
})

test('centers bone tab text, persists a display name, cancels deletion and removes only the selected asset', async ({}, testInfo) => {
  const list = page.getByRole('main', { name: '캐릭터 목록' })
  await list.getByRole('button', { name: /test_hero/ }).click()
  const tabs = page.getByRole('group', { name: '오른쪽 칸' })
  const actions = page.getByRole('group', { name: '에셋 관리', exact: true })
  for (const width of [1100, 1440]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setBounds({ width, height: 960 }), width)
    for (const button of await tabs.getByRole('button').all()) {
      const offset = await button.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const label = range.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        return Math.abs(label.x + label.width / 2 - box.x - box.width / 2)
      })
      expect(offset).toBeLessThanOrEqual(1)
    }
  }
  await page.screenshot({ path: testInfo.outputPath('asset-editor.png') })
  const spec = readFileSync(join(game, 'art/make/test_hero/spec.json'), 'utf8')
  await actions.getByRole('button', { name: '이름 변경', exact: true }).click()
  const rename = page.getByRole('dialog', { name: '에셋 이름 변경' })
  await rename.getByLabel('표시 이름').fill('숲의 기사')
  await rename.getByRole('button', { name: '저장', exact: true }).click()
  await expect(rename).not.toBeVisible()
  // The original folder name remains searchable after changing the display name.
  await expect(page.getByRole('heading', { name: '새 캐릭터 · 숲의 기사' })).toBeVisible()
  expect(readFileSync(join(game, 'art/make/test_hero/spec.json'), 'utf8')).toBe(spec)
  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  await expect(list.getByRole('button', { name: /숲의 기사/ })).toBeVisible()
  await page.reload()
  await list.getByRole('button', { name: /숲의 기사/ }).click()
  await actions.getByRole('button', { name: '삭제', exact: true }).click()
  const deletion = page.getByRole('dialog', { name: '에셋 삭제', exact: true })
  await expect(deletion).toContainText('art/make/test_hero')
  await page.screenshot({ path: testInfo.outputPath('delete-dialog.png') })
  await deletion.getByRole('button', { name: '취소' }).click()
  expect(existsSync(join(game, 'art/make/test_hero'))).toBe(true)
  await expect(deletion).not.toBeVisible()

  await app.evaluate(({ shell }) => {
    shell.trashItem = async () => { throw new Error('휴지통 이동 실패') }
  })
  await actions.getByRole('button', { name: '삭제', exact: true }).click()
  await deletion.getByRole('button', { name: '휴지통으로 이동' }).click()
  await expect(deletion.getByRole('alert')).toHaveText('휴지통 이동 실패')
  expect(existsSync(join(game, 'art/make/test_hero'))).toBe(true)

  // Replace OS trash with a move inside the disposable fixture, preserving the user's Trash.
  await app.evaluate(({ shell }, destination) => {
    shell.trashItem = async (path: string) => {
      await process.getBuiltinModule('fs').promises.rename(path, destination)
    }
  }, join(root, 'trashed-hero'))
  await deletion.getByRole('button', { name: '휴지통으로 이동' }).click()
  await expect(list.getByRole('button', { name: /숲의 기사/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '새 에셋', exact: true })).toBeVisible()
  expect(existsSync(join(game, 'art/make/test_hero'))).toBe(false)
  expect(readFileSync(join(root, 'trashed-hero/spec.json'), 'utf8')).toBe(spec)
})
