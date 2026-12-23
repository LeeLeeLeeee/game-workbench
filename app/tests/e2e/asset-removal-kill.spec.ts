// W184: the app really dies (SIGKILL) while folders move; the next start puts the game back to where it was.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { copyRoomExample } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
// Each is a folder to move: enough of them for the app to die between two.
const SKILLS = 600
let root = ''
let game = ''
let userData = ''
let app: ElectronApplication | null = null

async function start(): Promise<Page> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return page
}
const archives = (): string[] => {
  const folder = join(game, '.workbench/removed-assets')
  return existsSync(folder) ? readdirSync(folder) : []
}
const skillsLeft = (): number => readdirSync(join(game, 'assets/skills')).length
/** Every file of the game but the locks and the archive. */
const tree = (): Record<string, string> => Object.fromEntries(readdirSync(game, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).map((file) => [relative(game, file), file])
  .filter(([path]) => !path.startsWith('.workbench/registration-locks') && !path.startsWith('.workbench/removed-assets'))
  .map(([path, file]) => [path, createHash('sha256').update(readFileSync(file)).digest('hex')]))

/** Starts the move and kills the app once `moved` says some folders, not all, have gone over. */
async function killWhile(page: Page, begin: () => void, moved: () => boolean): Promise<void> {
  const running = app!
  const gone = new Promise<void>((done) => { running.process().once('exit', () => done()) })
  begin()
  const deadline = Date.now() + 20_000
  // No pause in between: the whole move takes only milliseconds.
  while (!moved()) {
    if (Date.now() > deadline) throw new Error('옮기기가 시작되지 않았습니다.')
    await new Promise((next) => setImmediate(next))
  }
  running.process().kill('SIGKILL')
  await gone
  app = null
}

test.beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-removal-kill-'))
  game = join(root, 'game')
  userData = join(root, 'userData')
  mkdirSync(game)
  mkdirSync(userData)
  copyRoomExample(APP_DIR, game)
  // The app writes this on its first save in a game.
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/.gitignore'), 'runs/\nattempts/\n')
  for (let i = 0; i < SKILLS; i++) {
    mkdirSync(join(game, `assets/skills/skill-${i}`), { recursive: true })
    writeFileSync(join(game, `assets/skills/skill-${i}/skill.json`), JSON.stringify({ id: `skill-${i}`, name: `스킬 ${i}`, character: 'knight' }))
  }
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { knight: { hp: 7 }, boss: { hp: 3 } } }))
  const config: AppConfig = { games: [{ id: 'kill', path: game, name: 'Kill', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'kill', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
})
test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('a removal and a restore cut short by the app dying go back to where they started', async () => {
  test.setTimeout(90_000)
  let page = await start()
  await expect(page.locator('[data-card="registered:knight"]')).toBeVisible()
  const whole = tree()
  const remove = (on: Page) => on.evaluate(() => window.wb.assetRemove('kill', { type: 'asset', id: 'knight' }, true))
  await killWhile(page, () => { void remove(page).catch(() => undefined) }, () => skillsLeft() < SKILLS - 20)
  const left = skillsLeft()
  expect(left).toBeGreaterThan(0)
  expect(tree()).not.toEqual(whole)

  page = await start()
  await expect(page.locator('[data-card="registered:knight"]')).toBeVisible()
  expect(tree()).toEqual(whole)
  expect(archives()).toEqual([])

  const result = await remove(page)
  if (!result.ok) throw new Error(result.message)
  const without = tree()
  await killWhile(page, () => { void page.evaluate((id) => window.wb.assetRestore('kill', id), result.id).catch(() => undefined) }, () => skillsLeft() > 20)
  const back = skillsLeft()
  expect(back).toBeLessThan(SKILLS)

  page = await start()
  await expect(page.locator('[data-card="registered:draft_cave_rock"]')).toBeVisible()
  expect(tree()).toEqual(without)
  expect(await page.evaluate((id) => window.wb.assetRestore('kill', id), result.id)).toEqual({ ok: true })
  expect(tree()).toEqual(whole)
  expect(archives()).toEqual([])
})
