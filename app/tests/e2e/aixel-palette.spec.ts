// 게임 설정 › 게임 팔레트 › aixel 팔레트 (aixel docs/contracts/palettes.md 6절): pick a library palette, see a newer
// version announced in the settings and on the asset list, and update the game copy by hand.
import { _electron as electron, expect, test } from '@playwright/test'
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

test('aixel 팔레트를 고르고 새 판을 알림에서 갱신한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-palette-'))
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
  // A registered asset painted with a colour that the palette's next version drops.
  const keeper = join(game, 'assets/characters/keeper')
  const picture = new PNG({ width: 4, height: 4 })
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set([0xec, 0xe8, 0xd0, 255], i)
  mkdirSync(keeper, { recursive: true })
  writeFileSync(join(keeper, 'idle.png'), PNG.sync.write(picture))
  json(join(keeper, 'asset.json'), { version: 1, motions: { idle: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } })
  json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '작업실', createdAt: '2026-12-01T00:00:00.000Z' })
  const palette = (version: number, colors: string[]): void => {
    const value = { schemaVersion: 1, paletteId: 'pixel-knights', name: 'Pixel Knights 기본', version, colors, updatedAt: '2026-12-10T09:00:00Z' }
    json(join(library, 'palettes/pixel-knights', `v${version}.json`), value)
    json(join(library, 'palettes/pixel-knights.json'), value)
  }
  palette(3, ['#101018', '#ece8d0', '#c03030', '#3050c0'])
  const settings = (): Record<string, unknown> => JSON.parse(readFileSync(join(game, '.workbench/settings.json'), 'utf8'))
  const profile = (): Record<string, unknown> => {
    const file = join(library, 'profiles/fresh.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  }

  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  }
  const app = await electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '게임 팔레트', exact: true }).click()
    await expect(dialog.getByRole('radio', { name: 'aixel 팔레트' })).toBeChecked()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [folder] })) as typeof dialog.showOpenDialog
    }, library)
    const profiles = join(library, 'profiles')
    writeFileSync(profiles, 'blocks the profile directory')
    await dialog.getByRole('button', { name: 'aixel 라이브러리 연결', exact: true }).click()
    await expect(dialog.getByRole('alert').filter({ hasText: /게임 프로필 저장 실패 · .+/ })).toBeVisible()
    await expect(dialog.getByLabel('aixel 팔레트 고르기')).toBeVisible()
    rmSync(profiles)
    const colors = dialog.getByRole('list', { name: '게임 팔레트 색상' }).getByRole('listitem')

    // Picking writes the .gpl copy, links the version in the settings and, through the profile, for aixel.
    await expect(dialog.getByText(/게임 설정.*\.gpl.*덮어씁니다/)).toBeVisible()
    await dialog.getByLabel('aixel 팔레트 고르기').selectOption({ label: 'Pixel Knights 기본 3판 · 4색' })
    await expect(colors).toHaveCount(4)
    await expect(dialog.getByText('게임 팔레트 3판 · aixel과 같은 판')).toBeVisible()
    expect(settings()).toMatchObject({ palette: 'palettes/aixel/pixel-knights.gpl', aixelPalette: { paletteId: 'pixel-knights', version: 3 } })
    await expect.poll(profile, { timeout: 10_000 }).toMatchObject({ folderName: 'game', paletteRef: { paletteId: 'pixel-knights', version: 3 } })
    await expect(dialog.getByRole('alert').filter({ hasText: '게임 프로필 저장 실패' })).toHaveCount(0)

    // aixel raises the version: the settings say so and update only on the button.
    palette(4, ['#101018', '#f0f0e0', '#c03030', '#3050c0'])
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(dialog.getByText(/aixel 팔레트 4판 · 바뀐 색 1개/)).toBeVisible()
    expect(settings()).toMatchObject({ aixelPalette: { version: 3 } })
    await dialog.getByRole('button', { name: '게임 팔레트 갱신', exact: true }).click()
    await expect(dialog.getByText('게임 팔레트 4판 · 갱신됨 · 팔레트 밖 색이 있는 에셋 1개: keeper')).toBeVisible()
    expect(settings()).toMatchObject({ aixelPalette: { paletteId: 'pixel-knights', version: 4 } })
    await expect.poll(profile, { timeout: 10_000 }).toMatchObject({ paletteRef: { version: 4 }, palette: ['#101018', '#f0f0e0', '#c03030', '#3050c0'] })
    await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()

    // The asset list announces the next version too.
    palette(5, ['#101018', '#f0f0e0', '#c03030', '#3050c0', '#ece8d0'])
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const notice = page.getByText('aixel 팔레트 「Pixel Knights 기본」 새 판 있음 · 게임은 v4, aixel은 v5 (바뀐 색 1개)')
    await expect(notice).toBeVisible()
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '게임 팔레트 갱신', exact: true }).click()
    await expect(page.getByText('게임 팔레트 5판 · 갱신됨 · 팔레트 밖 색이 있는 에셋 없음')).toBeVisible()
    await expect(notice).toHaveCount(0)
    expect(settings()).toMatchObject({ aixelPalette: { version: 5 } })
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
