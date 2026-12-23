import { _electron as electron, expect, test } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { openAssetPictures } from '../fixtures/asset-pictures'

// F1 re-review 2 P2-2: quitting the app while an effect save waits still saves it (temp copy of sprite-lab's bat_cave).

const APP_DIR = join(__dirname, '../..')

test('quitting right after an edit waits for the effect save', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-asset-fx-quit-'))
  try {
    const game = join(root, 'game')
    const chars = join(game, 'assets/characters')
    mkdirSync(chars, { recursive: true })
    cpSync(join(APP_DIR, '../examples/sprite-lab/assets/characters/bat_cave'), join(chars, 'bat_cave'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Quit"\n')
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config: AppConfig = { games: [{ id: 'quit', path: game, name: 'Quit', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'quit', tab: 'assets', item: null } }
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
    const app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    await openAssetPictures(page, 'bat_cave')
    const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
    await screen.getByRole('tab', { name: '효과' }).click()
    await screen.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
    const side = screen.getByRole('complementary', { name: '옆 패널' })
    await side.getByRole('button', { name: '떨기', exact: true }).click()
    await expect(side.getByRole('status')).toHaveText('저장됨')
    // The second effect is still in its 250ms wait when the app quits: added in the page, the file read at once, then quit.
    const file = join(chars, 'bat_cave/asset-effects.json')
    const kinds = (): string[] => (JSON.parse(readFileSync(file, 'utf8')) as { targets: Record<string, { kind: string }[]> }).targets.walk.map((e) => e.kind)
    await side.getByRole('button', { name: '빛 번짐', exact: true }).evaluate((button: HTMLElement) => button.click())
    expect(kinds()).toEqual(['shake'])
    await app.close()
    const saved = JSON.parse(readFileSync(join(chars, 'bat_cave/asset-effects.json'), 'utf8')) as { targets: Record<string, { kind: string }[]> }
    expect(saved.targets.walk.map((e) => e.kind)).toEqual(['shake', 'glow'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
