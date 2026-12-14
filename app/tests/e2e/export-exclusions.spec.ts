import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

test('게임 설정 diagnoses export presets and copies an exact filter without changing the game', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'wb-export-diagnosis-'))
  const game = join(scratch, 'game')
  const userData = join(scratch, 'user-data')
  const path = 'assets/characters/hero/04-touch/checks.json'
  const original = '{}'
  const preset = '[preset.0]\nname="Desktop"\nplatform="macOS"\nexclude_filter="art/*"\n'
  const config: AppConfig = {
    games: [{ id: 'game', name: 'Game', path: game, godotPath: null }],
    agents: MANUAL_AGENTS, godotPath: null, last: { gameId: 'game', tab: 'assets', item: null }
  }
  mkdirSync(dirname(join(game, path)), { recursive: true })
  mkdirSync(join(game, 'art/make/hero'), { recursive: true })
  mkdirSync(userData)
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Game"\n')
  writeFileSync(join(game, 'export_presets.cfg'), preset)
  writeFileSync(join(game, path), original)
  writeFileSync(join(game, 'art/make/hero/registered.json'), JSON.stringify({
    version: 1, asset: 'hero', dir: 'assets/characters/hero',
    files: { 'checks.json': createHash('sha256').update(original).digest('hex') }
  }))
  const env = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined
  ))
  const app = await electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
    await expect(dialog.getByText('대상 · macOS 실행 파일')).toBeVisible()
    await dialog.getByRole('button', { name: '제외할 파일 확인' }).click()
    await expect(dialog.getByText('제외 후보 1개')).toBeVisible()
    await expect(dialog.getByText('Desktop · macOS')).toBeVisible()
    await expect(dialog.getByText(path, { exact: true })).toBeVisible()
    await expect(dialog.getByText(/1판 등록 기록/)).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Desktop 제외 필터' })).toHaveValue('art/*,' + path)
    await dialog.getByRole('button', { name: 'Desktop 제외 필터 복사' }).click()
    await expect(dialog.getByText('Desktop · 제외 필터 복사됨')).toBeVisible()
    await expect(dialog.getByText('Godot 내보내기 프리셋의 제외 필터에 붙여 넣으세요.')).toBeVisible()
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('art/*,' + path)
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async () => { throw new Error('clipboard unavailable') }
      })
    })
    await dialog.getByRole('button', { name: 'Desktop 제외 필터 복사' }).click()
    await expect(dialog.getByText(/입력란의 필터를 직접 선택해 복사하세요/)).toBeVisible()
    writeFileSync(join(game, 'runtime.res'), 'binary resource')
    await dialog.getByRole('button', { name: '제외할 파일 확인' }).click()
    await expect(dialog.getByRole('alert').filter({ hasText: '제외 검사 미완료' })).toBeVisible()
    await expect(dialog.getByText('제외할 파일 없음')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Desktop 제외 필터 복사' })).toHaveCount(0)
    expect(readFileSync(join(game, 'export_presets.cfg'), 'utf8')).toBe(preset)
    expect(readFileSync(join(game, path), 'utf8')).toBe(original)
  } finally {
    await app.close()
    rmSync(scratch, { recursive: true, force: true })
  }
})
