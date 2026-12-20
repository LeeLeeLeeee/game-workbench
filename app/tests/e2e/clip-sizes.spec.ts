// W96 clip: buttons and words that were cut, pushed out of the window or wrapped letter by letter, measured on the
// representative screens at the five window sizes, from the smallest (1100×720) up. Each check names what it reads.
import { _electron as electron, expect, test, type CDPSession, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { skillDefinition, withDelivery, type SkillFile } from '../../src/shared/playAssets'
import { IPC } from '../../src/shared/ipc'
import type { TodoView } from '../../src/shared/todo'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab')
const LONG_NAME = '도토리 왕국의 오랜 비밀을 간직한 깊은 숲속의 작은 광산 탐험 이야기 2편'
const SHORT_NAME = '가 abcdefgh'
const SIZES = [[1100, 720], [1280, 800], [1440, 900], [1728, 1117], [2048, 1200]] as const
const LIBRARY_ID = 'library-clip'
let root = ''
let app: ElectronApplication
let page: Page
let cdp: CDPSession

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
  // A long effect name: its lane label on the skill sheet keeps the kind word after it.
  const effect = join(game, 'assets/effects/lava-impact/effect.json')
  writeFileSync(effect, JSON.stringify({ ...read<object>(effect), name: '용암 접촉 파편이 아주 길게 이어지는 이름' }))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="clip"\n')
  // A second game with a short name whose last word is most of it: the picker shows it whole.
  const short = join(root, 'short')
  mkdirSync(join(short, '.workbench'), { recursive: true })
  writeFileSync(join(short, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(short, 'project.godot'), '[application]\nconfig/name="short"\n')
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
  const config: AppConfig = { games: [{ id: 'clip', path: game, name: LONG_NAME, godotPath: null, aixelLibrary: library },
    { id: 'short', path: short, name: SHORT_NAME, godotPath: null }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'clip', tab: 'skills', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  cdp = await page.context().newCDPSession(page)
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

/** The page is laid out as a window of this size (the same override the clip measurements used). */
async function size(width: number, height: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
  await page.waitForTimeout(150)
}

/** Elements that hide part of their text sideways or below (overflow hidden; a line clamp cuts on purpose), with how much. */
function cut(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility())
    .flatMap((el) => {
      const s = getComputedStyle(el)
      const input = el instanceof HTMLInputElement
      const text = (el.innerText || (el as HTMLInputElement).value || '').trim().slice(0, 40)
      const side = el.scrollWidth - el.clientWidth
      const below = el.scrollHeight - el.clientHeight
      return [
        ...(side > 1 && (input || s.overflowX !== 'visible') ? [`${text} +${side}px`] : []),
        ...(below > 1 && !input && s.overflowY !== 'visible' && s.webkitLineClamp === 'none' && s.overflowY !== 'auto' && s.overflowY !== 'scroll' ? [`${text} 아래 +${below}px`] : [])
      ]
    }), selector)
}

/** Text whose last letter does not show inside its box (a box that gives way at its start keeps its end). */
function endHidden(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility()).flatMap((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let last: Text | null = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent?.trim()) last = node as Text
    if (!last) return []
    const range = document.createRange()
    range.setStart(last, last.length - 1)
    range.setEnd(last, last.length)
    const letter = range.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return letter.left < box.left - 1 || letter.right > box.right + 1 ? [`${el.innerText.trim()}: 끝 글자 안 보임`] : []
  }), selector)
}

/**
 * Buttons whose box ends outside the window, or that do not show whole inside the nearest box that clips them. Below
 * the window counts only when no box on the way scrolls (a list may run on below).
 */
function outside(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility()).flatMap((el) => {
    const r = el.getBoundingClientRect()
    const name = el.innerText.trim()
    if (r.right > innerWidth + 1 || r.left < -1) return [`${name} 창 밖 ${Math.round(r.right - innerWidth)}px`]
    let scrolls = false
    let clipped = false
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflowY === 'auto' || s.overflowY === 'scroll') scrolls = true
      if (clipped || (s.overflowX === 'visible' && s.overflowY === 'visible')) continue
      clipped = true
      const q = p.getBoundingClientRect()
      if (r.right > q.right + 1 || r.left < q.left - 1) return [`${name} 잘림 ${Math.round(r.right - q.right)}px`]
      if ((s.overflowY === 'hidden' || s.overflowY === 'clip') && (r.bottom > q.bottom + 1 || r.top < q.top - 1)) return [`${name} 아래 잘림 ${Math.round(r.bottom - q.bottom)}px`]
    }
    return !scrolls && r.bottom > innerHeight + 1 ? [`${name} 창 아래 ${Math.round(r.bottom - innerHeight)}px`] : []
  }), selector)
}

/** Groups whose buttons do not sit on one line, and buttons whose own words take more than one line. */
function wrapped(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const lines = (el: Element): number => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top).sort((x, y) => x - y)
      return tops.filter((top, i) => i === 0 || top - tops[i - 1] > 4).length
    }
    return [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility()).flatMap((group) => {
      const buttons = [...group.querySelectorAll<HTMLElement>('button')].filter((b) => b.checkVisibility())
      const tops = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top)))
      const tall = buttons.filter((b) => lines(b) > 1)
      return [...(tops.size > 1 ? [`${group.getAttribute('aria-label') ?? group.className}: ${tops.size}줄`] : []), ...tall.map((b) => `${b.innerText}: 글자 꺾임`)]
    })
  }, selector)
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
  const kind = sheet.locator('.fx-lane-kind').first()
  await expect(kind).toHaveText(' · 이펙트')
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await wrapped(page, '.sk-compare, .sk-under-bar [role=group]'), `${w}`).toEqual([])
    // A long effect name gives way in its lane label; the kind word after it shows whole.
    expect(await kind.evaluate((el) => {
      const label = el.parentElement!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.right <= label.right + 1 - parseFloat(getComputedStyle(el.parentElement!).paddingRight)
    }), `${w} 이펙트 종류`).toBe(true)
  }
  // 할 일 shows the same sheet beside its own list: at 1100 its stage is as wide as this sheet's at about 885.
  await size(885, 720)
  expect(await wrapped(page, '.sk-compare, .sk-under-bar [role=group]'), '885').toEqual([])
  expect(await outside(page, '.view-bar button, .sk-under-bar button'), '885').toEqual([])
})

test('game picker: a long game name keeps its last word; a short one shows whole', async () => {
  const picker = page.locator('.wb-dropdown-game')
  for (const [w, h] of SIZES) {
    await size(w, h)
    await expect(picker.locator('.wb-dropdown-tail')).toHaveText(' 2편')
    expect(await cut(page, '.wb-dropdown-game .wb-dropdown-tail'), `${w}`).toEqual([])
    expect(await endHidden(page, '.wb-dropdown-game .wb-dropdown-tail'), `${w}`).toEqual([])
  }
  await page.getByRole('combobox', { name: '게임' }).click()
  await page.getByRole('option', { name: SHORT_NAME }).click()
  await expect(picker.locator('.wb-dropdown-tail')).toHaveText(' abcdefgh')
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await cut(page, '.wb-dropdown-game .wb-dropdown-head, .wb-dropdown-game .wb-dropdown-tail'), `${w} ${SHORT_NAME}`).toEqual([])
  }
  await page.getByRole('combobox', { name: '게임' }).click()
  await page.getByRole('option', { name: LONG_NAME }).click()
  await expect(picker.locator('.wb-dropdown-tail')).toHaveText(' 2편')
})

test('할 일: a row keeps its result number and the last word of a long title', async () => {
  const item = (char: string, title: string, short: string) => ({ key: `make:clip:${char}`, target: { kind: 'make' as const, gameId: 'clip', char },
    group: 'review' as const, title, task: '결과를 고르세요', short, run: null, updatedAt: new Date().toISOString() })
  const todo: TodoView = { gameId: 'clip', items: [
    item('a', '늑대인간 기사의 아주 오래된 돌진 실험 이전 시도 마지막상태대기', '결과 4'),
    item('b', '도토리왕국의오랜비밀을간직한깊은숲속의작은광산탐험이야기2편', '결과 12'),
    item('c', '실험 긴이름 마지막상태대기', '결과 4')
  ] }
  await app.evaluate(({ ipcMain }, { channel, todo }) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => todo)
  }, { channel: IPC.todoList, todo })
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await menu('할 일').click()
  const list = page.getByRole('complementary', { name: '할 일 목록' })
  await expect(list.locator('.todo-row-tail')).toHaveText([' 마지막상태대기', '2편', ' 마지막상태대기'])
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await cut(page, '.todo-row-task'), `${w}`).toEqual([])
    expect(await endHidden(page, '.todo-row-tail'), `${w}`).toEqual([])
  }
})

test('aixel import: the screen fits the window; the role words stay on one line', async () => {
  await menu('에셋').click()
  await expect(page.getByRole('main', { name: '에셋 목록' })).toBeVisible()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.locator('.ai-list').getByText('aixel 1번째 묶음 · 게임에 없음')).toBeVisible()
  for (const [w, h] of SIZES) {
    await size(w, h)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${w} 창 가로 넘침`).toBeLessThanOrEqual(0)
    expect(await outside(page, '.ai-screen button'), `${w}`).toEqual([])
    expect(await wrapped(page, '.ai-roles'), `${w}`).toEqual([])
  }
})
