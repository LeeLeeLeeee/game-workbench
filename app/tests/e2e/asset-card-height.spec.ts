import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '../..')

/** A `width`×`height` body with 5 empty cells above and beside it. */
function standing(width: number, height: number): Buffer {
  const png = new PNG({ width: width + 10, height: height + 5 })
  for (let y = 5; y < png.height; y++) for (let x = 5; x < 5 + width; x++) png.data.set([200, 90, 60, 255], (y * png.width + x) * 4)
  return PNG.sync.write(png)
}

test('W154: 키 42와 264인 캐릭터 카드의 높이 선이 같은 축척이라 서로 견줄 수 있다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-card-height-'))
  const game = join(root, 'game')
  const put = (name: string, width: number, height: number) => {
    const dir = join(game, 'assets/characters', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '기준그림.png'), standing(width, height))
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: name,
      motions: { 기준그림: { frameWidth: width + 10, frameHeight: height + 5, frameCount: 1, durations: [100] } } }))
  }
  put('spearman', 24, 42)
  put('giant', 180, 264)
  put('titan', 180, 300)
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Heights"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'heights', path: game, name: 'Heights', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'heights', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  const app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    const card = (name: string) => page.locator(`[data-card="registered:${name}"]`)
    const line = (name: string) => card(name).locator('.ah-height i').evaluate((el) => el.getBoundingClientRect().height)
    await expect(card('giant').locator('.ah-height')).toHaveText('264px')
    await expect(card('spearman').locator('.ah-height')).toHaveText('42px')
    await expect(card('spearman')).toHaveAttribute('title', /그림 높이 42px/)
    expect([await line('giant'), await line('spearman')]).toEqual([88, 14])
    // Taller than the card shows: the same full line, marked as cut.
    await expect(card('titan').locator('.ah-height i')).toHaveAttribute('data-cut', 'true')
    expect(await line('titan')).toBe(88)
    await expect(card('giant').locator('.ah-height i')).not.toHaveAttribute('data-cut')
    if (process.env.W154_SHOTS) await page.screenshot({ path: join(process.env.W154_SHOTS, 'd3-card-height.png') })
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
