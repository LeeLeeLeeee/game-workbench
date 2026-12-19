// W96 clip: buttons and words that were cut, pushed out of the window or wrapped letter by letter, measured on the
// representative screens at the smallest window (1100×720) and at 1280×800. Each check names what it reads.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { skillDefinition, withDelivery, type SkillFile } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab')
const LONG_NAME = '도토리 왕국의 오랜 비밀을 간직한 깊은 숲속의 작은 광산 탐험 이야기 2편'
const SIZES = [[1100, 720], [1280, 800]] as const
const LIBRARY_ID = 'library-clip'
let root = ''
let app: ElectronApplication
let page: Page

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-clip-'))
  const game = join(root, 'game')
  for (const name of ['lava_shaman', 'bat_cave']) cpSync(join(SOURCE, 'assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
  const skill = skillDefinition(withDelivery(read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), 'area'))
  for (const [id, name] of [['lava-burst', '용암 폭발'], ['range-check', '반경 확인']]) {
    mkdirSync(join(game, 'assets/skills', id), { recursive: true })
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify({ ...skill, id, name }))
  }
  // An old (v1) skill with no way of attacking: its name and 「· 옛 형식」 share the name cell.
  const noWay = { ...read<SkillFile & { combat?: { delivery?: unknown } }>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id: 'no-way', name: '방식 없음' }
  if (noWay.combat) delete noWay.combat.delivery
  mkdirSync(join(game, 'assets/skills/no-way'))
  writeFileSync(join(game, 'assets/skills/no-way/skill.json'), JSON.stringify(noWay))
  cpSync(join(SOURCE, 'assets/effects/lava-impact'), join(game, 'assets/effects/lava-impact'), { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="clip"\n')
  // An aixel library with one character bundle, so 가져오기 opens its first install with the game values.
  const library = join(root, 'library')
  const assetId = '5f782fa9-b900-4934-af3c-01e3977223a6'
  const bundle = join(library, 'exports', assetId)
  mkdirSync(bundle, { recursive: true })
  mkdirSync(join(library, 'profiles'))
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '큰 묶음 작업실', createdAt: new Date().toISOString() }))
  const picture = readFileSync(join(SOURCE, 'assets/characters/lava_shaman/기준그림.png'))
  const asset = Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1 } } }))
  writeFileSync(join(bundle, 'asset.json'), asset)
  writeFileSync(join(bundle, '기준그림.png'), picture)
  const sha = async (bytes: Buffer): Promise<string> => (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({
    version: 1, libraryId: LIBRARY_ID, assetId, exportVersion: 1, kind: 'character', name: '용암 주술사',
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed' } },
    files: { 'asset.json': await sha(asset), '기준그림.png': await sha(picture) }, profile: null, rig: { body: 'biped', weaponPart: false, hasPartRig: true }
  }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'clip', path: game, name: LONG_NAME, godotPath: null, aixelLibrary: library }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'clip', tab: 'skills', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

async function size(width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  await page.waitForTimeout(150)
}

/** Elements under `scope` that hide part of their text (scrollWidth over clientWidth with overflow hidden), with how much. */
function cut(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility())
    .flatMap((el) => {
      const over = el.scrollWidth - el.clientWidth
      const input = el instanceof HTMLInputElement
      return over > 1 && (input || getComputedStyle(el).overflowX !== 'visible') ? [`${(el.innerText || (el as HTMLInputElement).value || '').trim().slice(0, 40)} +${over}px`] : []
    }), selector)
}

/** Buttons whose box ends outside the window, or that do not show whole inside the nearest box that clips them. */
function outside(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility()).flatMap((el) => {
    const r = el.getBoundingClientRect()
    if (r.right > innerWidth + 1 || r.left < -1) return [`${el.innerText.trim()} 창 밖 ${Math.round(r.right - innerWidth)}px`]
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflowX === 'visible') continue
      const q = p.getBoundingClientRect()
      if (r.right > q.right + 1 || r.left < q.left - 1) return [`${el.innerText.trim()} 잘림 ${Math.round(r.right - q.right)}px`]
      break
    }
    return []
  }), selector)
}

/** Groups whose buttons do not sit on one line, and buttons whose own words wrap onto a second line. */
function wrapped(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility()).flatMap((group) => {
    const buttons = [...group.querySelectorAll<HTMLElement>('button')].filter((b) => b.checkVisibility())
    const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)))
    const tall = buttons.filter((b) => b.getClientRects().length && b.innerText.trim() && b.getBoundingClientRect().height > parseFloat(getComputedStyle(b).lineHeight || '18') * 1.6 + 16
      && [...b.innerText.trim()].length < 12 && b.innerText.trim().split('\n').length > 1)
    return [...(tops.size > 1 ? [`${group.getAttribute('aria-label') ?? group.className}: ${tops.size}줄`] : []), ...tall.map((b) => `${b.innerText.replace(/\n/g, '/')}: 글자 꺾임`)]
  }), selector)
}

const menu = (name: string) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: new RegExp(`^${name}(?: |$)`) })

test('skill table: inputs, headers and the 이름 정하기 button fit; only the table scrolls sideways', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('group', { name: '에셋 표시 방식' }).getByRole('button', { name: '목록' }).click()
  const table = page.getByRole('region', { name: '스킬 표' })
  await expect(table.getByRole('button', { name: '용암 폭발', exact: true })).toBeVisible()
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await cut(page, '.st-table th, .st-table .fx-num, .st-table input, .st-name-text'), `${w}`).toEqual([])
    expect(await outside(page, '.st-name-act'), `${w}`).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} 창 가로 스크롤 없음`).toBe(true)
  }
})

test('skill sheet: the compare and outcome groups stay on one line, also as narrow as 할 일 makes the stage', async () => {
  await page.getByRole('region', { name: '스킬 표' }).getByRole('button', { name: '용암 폭발', exact: true }).click()
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  await expect(sheet).toBeVisible()
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await wrapped(page, '.sk-compare, .sk-under-bar [role=group]'), `${w}`).toEqual([])
  }
  // 할 일 shows the same sheet beside its own list: at 1100 its stage is as wide as this sheet's at about 885.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 885, height: 720, deviceScaleFactor: 1, mobile: false })
  try {
    await page.waitForTimeout(150)
    expect(await wrapped(page, '.sk-compare, .sk-under-bar [role=group]'), '885').toEqual([])
    expect(await outside(page, '.view-bar button, .sk-under-bar button'), '885').toEqual([])
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
  }
})

test('game picker: a long game name keeps its last word', async () => {
  for (const [w, h] of SIZES) {
    await size(w, h)
    const tail = page.locator('.wb-dropdown-game .wb-dropdown-tail')
    await expect(tail).toHaveText(' 2편')
    expect(await cut(page, '.wb-dropdown-game .wb-dropdown-tail'), `${w}`).toEqual([])
  }
})

test('aixel import: the screen fits the window; the role words stay on one line', async () => {
  await menu('에셋').click()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.locator('.ai-list').getByText('aixel 판 1 · 게임에 없음')).toBeVisible()
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${w} 창 가로 넘침`).toBeLessThanOrEqual(0)
    expect(await outside(page, '.ai-screen button'), `${w}`).toEqual([])
    expect(await wrapped(page, '.ai-roles'), `${w}`).toEqual([])
  }
})
