// 게임 설정 › 게임 화풍 (W79 plan 1절, GwStyle·GwStyleOpen·GwStyleEmpty): link a library with no style, pick a saved
// version, update it when aixel saves a newer one, clear it, write the profile by hand when automatic writing is off,
// and keep the saved name and version when the library loses the style, across an app restart.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const json = (file: string, value: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

test('게임 화풍을 고르고 새 판으로 갱신하고 고르지 않음으로 되돌린다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-style-'))
  const game = join(root, 'game')
  const library = join(root, 'library')
  const userData = join(root, 'userData')
  const config: AppConfig = {
    games: [{ id: 'fresh', path: game, name: 'Fresh', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'fresh', tab: 'assets', item: null }
  }
  mkdirSync(userData)
  json(join(userData, 'config.json'), config)
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Fresh"\n')
  json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters' })
  json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '작업실', createdAt: '2026-12-01T00:00:00.000Z' })
  // aixel's style files (src/core/styles.ts): each picture is stored once under the SHA-256 of its PNG bytes.
  const pngs = new Map<string, Buffer>()
  const bytes = (id: string): Buffer => {
    const found = pngs.get(id)
    if (found) return found
    const picture = new PNG({ width: 8, height: 8 })
    const shade = 0x20 + pngs.size * 0x20
    for (let i = 0; i < picture.data.length; i += 4) picture.data.set([shade, 0x50, 0xc0, 255], i)
    const made = PNG.sync.write(picture)
    pngs.set(id, made)
    return made
  }
  const hash = (id: string): string => createHash('sha256').update(bytes(id)).digest('hex')
  const image = (id: string) => ({ hash: hash(id), ext: 'png', name: `${id}.png`, width: 8, height: 8 })
  const putPicture = (styleId: string, id: string): void => {
    mkdirSync(join(library, 'styles', styleId, 'images'), { recursive: true })
    writeFileSync(join(library, 'styles', styleId, 'images', `${hash(id)}.png`), bytes(id))
  }
  const style = (styleId: string, version: number, name: string, shades: number | null, images: string[]): void => {
    const doc = {
      schemaVersion: 1, styleId, version, name, description: '굵은 먹선', updatedAt: '2026-12-15T00:00:00Z',
      ...(shades === null ?
        { pixelization: { outline: { mode: 'one-color', color: '#101018' }, dithering: 'off', edgeMidtones: true } } :
        {
          drawing: { outline: { mode: 'one-color', color: '#101018' }, shadingSteps: shades, lightDirection: 'upper-left', proportions: 'mannequin', detail: 'normal' },
          pixelization: { dithering: 'off', edgeMidtones: false }
        }),
      representativeImages: images.map(image), paletteRef: null
    }
    for (const id of images) putPicture(styleId, id)
    json(join(library, 'styles', styleId, `v${version}.json`), doc)
    json(join(library, 'styles', `${styleId}.json`), doc)
  }
  const pending = join(library, 'styles', 'game-defaults', 'fresh.json')
  const settings = (): Record<string, unknown> => JSON.parse(readFileSync(join(game, '.workbench/settings.json'), 'utf8'))
  const profile = (): Record<string, unknown> => {
    const file = join(library, 'profiles/fresh.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  }

  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  }
  const launch = (): Promise<ElectronApplication> => electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  const openStyleTab = async (page: Page) => {
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('group', { name: '설정 탭' }).getByRole('button', { name: '게임 화풍', exact: true }).click()
    return dialog.getByRole('region', { name: '게임 화풍' })
  }
  const choose = async (page: Page, tab: Awaited<ReturnType<typeof openStyleTab>>, name: string): Promise<void> => {
    await tab.getByRole('combobox', { name: '게임 화풍 고르기' }).click()
    await page.getByRole('listbox', { name: '게임 화풍 고르기' }).getByRole('option', { name: new RegExp(`^${name}`) }).click()
  }
  const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

  let app = await launch()
  try {
    const page = await app.firstWindow()
    let tab = await openStyleTab(page)
    await expect(tab.getByText('aixel 라이브러리 미연결')).toBeVisible()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [folder] })) as typeof dialog.showOpenDialog
    }, library)
    await tab.getByRole('button', { name: 'aixel 라이브러리 연결', exact: true }).click()

    // GwStyleEmpty: no style in the library yet.
    await expect(tab.getByText('라이브러리 「library」 · 화풍 0개')).toBeVisible()
    await expect(tab.getByText('새 에셋부터 적용 · 만든 에셋 그대로')).toBeVisible()
    await expect(tab.getByRole('combobox', { name: '게임 화풍 고르기' })).toHaveValue('고르지 않음 · 새 에셋에 화풍 없음')
    await expect(tab.getByText('화풍 없음 · aixel 라이브러리에서 화풍을 만드세요.')).toBeVisible()

    // GwStyleOpen: versions and test drawings in the list, 「고르지 않음」 last.
    style('ink', 1, '먹선', 3, ['a'])
    style('ink', 2, '먹선', 3, ['a', 'b'])
    putPicture('ink', 'e')
    json(join(library, 'styles', 'ink', 'tests.json'), { schemaVersion: 1, nextNumber: 2, records: [{ version: 2, image: image('e'), createdAt: '2026-12-15T01:00:00Z' }] })
    style('flat', 1, '색면', 2, ['c'])
    await refocus(page)
    await expect(tab.getByText('라이브러리 「library」 · 화풍 2개')).toBeVisible()
    await tab.getByRole('combobox', { name: '게임 화풍 고르기' }).click()
    const options = page.getByRole('listbox', { name: '게임 화풍 고르기' }).getByRole('option')
    await expect(options).toHaveText(['먹선2판', '색면1판 · 시험 그림 없음', '고르지 않음새 에셋에 화풍 없음'])
    await options.first().click()

    // GwStyle: the saved version, its newest test drawing and pictures, written into the profile right away.
    await expect(tab.getByText('먹선 2판 · 저장됨')).toBeVisible()
    await expect(tab.getByText('저장된 판 2판 · 최신 판과 같음')).toBeVisible()
    await expect(tab.getByText('저장된 판(2판)의 최근 시험 그림과 대표 그림')).toBeVisible()
    await expect(tab.locator('.aixel-style-pictures img')).toHaveCount(3)
    expect(settings()).toMatchObject({ aixelStyle: { styleId: 'ink', version: 2, name: '먹선' } })
    expect(profile()).toMatchObject({ style: null, styleRef: { styleId: 'ink', version: 2 } })

    // aixel saves version 3: the game keeps 2 until 「3판으로 갱신」.
    style('ink', 3, '먹선', null, ['a', 'b'])
    await refocus(page)
    await expect(tab.getByText('저장된 판 2판 · 최신 판 3판 · 바뀐 값 1개')).toBeVisible()
    expect(profile()).toMatchObject({ styleRef: { version: 2 } })
    await tab.getByRole('button', { name: '3판으로 갱신', exact: true }).click()
    await expect(tab.getByText('먹선 3판 · 갱신됨')).toBeVisible()
    await expect(tab.getByText('저장된 판 3판 · 최신 판과 같음')).toBeVisible()
    await expect(tab.getByText('시험 그림 없음')).toBeVisible()
    expect(profile()).toMatchObject({ styleRef: { styleId: 'ink', version: 3 } })

    // Automatic writing off: the choice waits in the settings until the profile is written by hand.
    await page.evaluate(() => window.wb.aixelSetProfileAuto('fresh', false))
    await choose(page, tab, '고르지 않음')
    await expect(tab.getByText('고르지 않음 · 저장됨')).toBeVisible()
    expect(settings()).toMatchObject({ aixelStyle: null })
    await expect(tab.getByText('게임 프로필에 아직 안 씀 · aixel 새 에셋은 이전 값')).toBeVisible()
    expect(profile()).toMatchObject({ styleRef: { version: 3 } })
    expect(existsSync(pending)).toBe(false)
    await tab.getByRole('button', { name: '게임 프로필 지금 쓰기', exact: true }).click()
    await expect(tab.getByText(/Fresh 프로필 \d+판 · aixel에 저장됨/)).toBeVisible()
    await expect(tab.getByText('게임 프로필에 아직 안 씀 · aixel 새 에셋은 이전 값')).toHaveCount(0)
    expect(profile()).toMatchObject({ styleRef: null })
    // The record that stops aixel deleting the style cannot be written: the settings stay as they were.
    rmSync(join(library, 'styles', 'game-defaults'), { recursive: true, force: true })
    writeFileSync(join(library, 'styles', 'game-defaults'), 'blocks the folder')
    await choose(page, tab, '먹선')
    await expect(tab.getByText(/^화풍을 고르지 못함 · aixel 라이브러리에 쓰지 못했습니다/)).toBeVisible()
    expect(settings()).toMatchObject({ aixelStyle: null })
    rmSync(join(library, 'styles', 'game-defaults'))
    await choose(page, tab, '먹선')
    // Until the profile names it, aixel's delete check reads the pending record.
    await expect(tab.getByText('먹선 3판 · 저장됨')).toBeVisible()
    expect(JSON.parse(readFileSync(pending, 'utf8'))).toMatchObject({ gameId: 'fresh', styleRef: { styleId: 'ink', version: 3 } })
    await tab.getByRole('button', { name: '게임 프로필 지금 쓰기', exact: true }).click()
    await expect.poll(profile).toMatchObject({ styleRef: { styleId: 'ink', version: 3 } })
    await expect(tab.getByText('게임 프로필에 아직 안 씀 · aixel 새 에셋은 이전 값')).toHaveCount(0)
    expect(existsSync(pending)).toBe(false)
  } finally {
    await app.close()
  }

  // The library loses the style while the app is closed: the saved name and version stay, nothing newer is put in.
  rmSync(join(library, 'styles', 'ink'), { recursive: true })
  rmSync(join(library, 'styles', 'ink.json'))
  app = await launch()
  try {
    const page = await app.firstWindow()
    const tab = await openStyleTab(page)
    await expect(tab.getByRole('combobox', { name: '게임 화풍 고르기' })).toHaveValue('먹선 · 저장된 판 3판 · 찾을 수 없음')
    await expect(tab.getByText('저장된 판 3판 · 찾을 수 없음', { exact: true })).toBeVisible()
    expect(settings()).toMatchObject({ aixelStyle: { styleId: 'ink', version: 3, name: '먹선' } })
    style('ink', 3, '먹선', null, ['a', 'b'])
    await tab.getByRole('button', { name: '다시 찾기', exact: true }).click()
    await expect(tab.getByText('저장된 판 3판 · 최신 판과 같음')).toBeVisible()

    // Another library: the record waiting in the one left is removed, the new one gets it (automatic writing is off).
    await page.evaluate(() => window.wb.aixelWriteProfile('fresh'))
    json(pending, { schemaVersion: 1, gameId: 'fresh', styleRef: { styleId: 'ink', version: 3 } })
    const other = join(root, 'other')
    json(join(other, 'library.json'), { schemaVersion: 1, libraryId: 'lib-2', name: '둘째', createdAt: '2026-12-01T00:00:00.000Z' })
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [folder] })) as typeof dialog.showOpenDialog
    }, other)
    await page.evaluate(() => window.wb.aixelPickLibrary('fresh'))
    expect(existsSync(pending)).toBe(false)
    expect(JSON.parse(readFileSync(join(other, 'styles', 'game-defaults', 'fresh.json'), 'utf8'))).toMatchObject({ styleRef: { styleId: 'ink', version: 3 } })
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
