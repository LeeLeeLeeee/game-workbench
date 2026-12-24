import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { launchApp } from '../fixtures/launch'

// 켜 둔 게임(W203): the skill and the character screen say which values the open game window plays with. A stand-in Godot
// keeps the window open; the test writes live.json as live_game.gd does.

const SKILL = 'assets/skills/slash/skill.json', PEOPLE = 'workbench-characters.json'
let root = '', game = '', pid = 0
let app: ElectronApplication, page: Page

const line = (): Locator => page.locator('.live-game-line')
const damage = (): number => (JSON.parse(readFileSync(join(game, SKILL), 'utf8')) as { damage: number }).damage

/** 「이 방 처음부터」 in the game: it has read the files as they are now. */
function gameReads(failed: { path: string; why: string }[] = [], keep?: Record<string, unknown>): Record<string, unknown> {
  const files = keep ?? Object.fromEntries([SKILL, PEOPLE].filter((path) => existsSync(join(game, path))).map((path) => {
    const bytes = readFileSync(join(game, path))
    return [path, { sha256: createHash('sha256').update(bytes).digest('hex'), data: JSON.parse(bytes.toString()) as unknown }]
  }))
  const at = new Date().toISOString(), file = join(game, '.workbench/live.json')
  writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, pid, at, files, reopen: [], failed: failed.length ? { at, files: failed } : null }))
  renameSync(`${file}.tmp`, file)
  return files
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-live-game-'))
  game = join(root, 'game')
  const person = (name: string, displayName: string, role: string): void => {
    const dir = join(game, 'assets/characters', name)
    mkdirSync(dir, { recursive: true })
    const motions = Object.entries({ 기준그림: 1, 대기: 2, 공격: 4 }).map(([motion, frames]) => {
      const png = new PNG({ width: 48 * frames, height: 48 })
      for (let y = 0; y < 48; y++) for (let x = 0; x < png.width; x++) if (x % 48 >= 12 && x % 48 < 36) png.data.set([200, 90, 60, 255], (y * png.width + x) * 4)
      writeFileSync(join(dir, `${motion}.png`), PNG.sync.write(png))
      return [motion, { frameWidth: 48, frameHeight: 48, frameCount: frames, durations: Array<number>(frames).fill(100), loop: motion === '대기' }]
    })
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName, role, motions: Object.fromEntries(motions) }))
  }
  person('hunter', '사냥꾼', 'player')
  person('spear', '창병', 'enemy')
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, SKILL), JSON.stringify(skillDefinition(newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'))))
  mkdirSync(join(game, '.workbench'))
  mkdirSync(join(game, '.godot'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  const godot = join(root, 'godot')
  writeFileSync(godot, `#!/bin/sh\necho $$ > "${root}/pid"\nexec sleep 90\n`, { mode: 0o755 })
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: godot }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  await expect(page.locator('.ss-said')).not.toBeEmpty()
})
test.afterEach(async () => {
  await app?.close()
  if (pid) try { process.kill(pid) } catch { /* closed by the test */ }
  pid = 0
  rmSync(root, { recursive: true, force: true })
})

test('켜 둔 게임이 앞의 값을 쓰는지, 새 값을 읽었는지, 읽지 못했는지 보이고, 게임을 닫으면 사라진다', async () => {
  await expect(line()).toHaveCount(0)
  expect(await page.evaluate(() => window.wb.playGodotScene('fixture', 'res://room.tscn'))).toEqual({ ok: true })
  await expect.poll(() => existsSync(join(root, 'pid')) && readFileSync(join(root, 'pid'), 'utf8').trim()).toBeTruthy()
  pid = Number(readFileSync(join(root, 'pid'), 'utf8'))
  gameReads()
  await expect(line()).toContainText('켜 둔 게임도 같은 값입니다.')

  const before = damage()
  await page.locator('.ss-damage').press('ArrowRight')
  await expect(line()).toContainText(`켜 둔 게임은 아직 피해 ${before}입니다.`)
  await expect(line()).toContainText(`새 값(피해 ${damage()})을 읽습니다.`)
  expect(damage()).not.toBe(before)
  await page.screenshot({ path: test.info().outputPath('old.png'), animations: 'disabled', scale: 'css' })
  const read = gameReads()
  await expect(line()).toContainText('켜 둔 게임도 같은 값입니다.')
  gameReads([{ path: SKILL, why: '파일이 중간에서 끊겼습니다.' }], read)
  await expect(line()).toContainText(`켜 둔 게임이 새 값을 읽지 못했습니다. 「베기」 · 파일이 중간에서 끊겼습니다. 앞의 값(피해 ${damage()})으로 계속하고 있습니다.`)
  gameReads()
  await expect(line()).toHaveAttribute('data-state', 'same')

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('button', { name: /사냥꾼/ }).first().click()
  await expect(page.locator('.cs-stage')).toBeVisible()
  await expect(line()).toContainText('켜 둔 게임도 같은 값입니다.')
  await page.evaluate(() => window.wb.saveCharacterSettings('fixture', 'hunter', { hp: 9 }))
  await expect(line()).toContainText('켜 둔 게임은 아직 앞의 값입니다.')
  process.kill(pid)
  await expect(line()).toHaveCount(0)
})
