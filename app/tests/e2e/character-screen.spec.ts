import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import type { CharacterSettings } from '../../src/shared/characterSettings'

// 캐릭터 무대: what the game does with a character is set by dragging on its picture; the pictures themselves are in 「그림 살피기」.

const APP_DIR = join(__dirname, '..', '..')
let root = '', game = ''
let app: ElectronApplication, page: Page

/** Frames of a body `tall` px high standing on the bottom of its cell. */
function sheet(file: string, tall: number, frames: number, color: [number, number, number]): { frameWidth: number; frameHeight: number; frameCount: number } {
  const wide = Math.max(8, Math.round(tall * 0.5)), cell = { w: wide * 2, h: tall + 4 }
  const png = new PNG({ width: cell.w * frames, height: cell.h })
  for (let frame = 0; frame < frames; frame++) for (let y = 4; y < cell.h; y++) for (let x = 0; x < wide; x++) {
    const at = (y * png.width + frame * cell.w + Math.round(wide / 2) + x) * 4
    png.data.set([...color, 255], at)
  }
  writeFileSync(file, PNG.sync.write(png))
  return { frameWidth: cell.w, frameHeight: cell.h, frameCount: frames }
}
function character(name: string, displayName: string, role: string, tall: number, motions: Record<string, number>, color: [number, number, number]): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const made = Object.fromEntries(Object.entries(motions).map(([motion, frames]) =>
    [motion, { ...sheet(join(dir, `${motion}.png`), tall, frames, color), durations: Array(frames).fill(100), loop: motion === '대기' }]))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName, role, motions: made }))
}
function skill(id: string, name: string, owner: string): void {
  const dir = join(game, 'assets/skills', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'skill.json'), JSON.stringify(skillDefinition(newSkill(id, name, owner, '공격', 4, 1, 'melee'))))
}

const file = (): string => join(game, 'workbench-characters.json')
const saved = (name: string): CharacterSettings | undefined => existsSync(file())
  ? (JSON.parse(readFileSync(file(), 'utf8')) as { characters: Record<string, CharacterSettings> }).characters[name] : undefined
const skillFiles = (): SkillFile[] => readdirSync(join(game, 'assets/skills'))
  .map((id) => JSON.parse(readFileSync(join(game, 'assets/skills', id, 'skill.json'), 'utf8')) as SkillFile)
const stage = (): Locator => page.getByRole('region', { name: '캐릭터', exact: true })
const button = (name: string | RegExp): Locator => stage().getByRole('button', { name })

async function launch(size: [number, number] = [1440, 900]): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: join(root, 'user') } })
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), size)
}
async function open(title: string): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText(title, { exact: true }).first().click()
  await expect(stage().getByRole('heading', { name: title })).toBeVisible()
  await expect(button(/^체력 \d+, 끌어서 바꾸기$/)).toBeVisible()
}
async function drag(from: Locator, to: Locator | { dx: number; dy: number }): Promise<void> {
  const a = (await from.boundingBox())!
  const x = a.x + a.width / 2, y = a.y + a.height / 2
  const b = 'dx' in to ? null : (await to.boundingBox())!
  const [u, v] = b ? [b.x + b.width / 2, b.y + b.height / 2] : 'dx' in to ? [x + to.dx, y + to.dy] : [x, y]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y + 6)
  await page.mouse.move((x + u) / 2, (y + v) / 2)
  await page.mouse.move(u, v)
  await page.mouse.up()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-character-screen-'))
  game = join(root, 'game')
  character('hunter', '사냥꾼', 'player', 28, { 기준그림: 1, 대기: 2, 공격: 4, 구르기: 4 }, [200, 90, 60])
  character('giant', '바위 거인', 'boss', 264, { 기준그림: 1, 공격: 4, 내려치기: 4 }, [90, 110, 90])
  skill('slash', '베기', 'hunter')
  skill('punch', '주먹', 'giant')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'assets', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('동작을 키에 놓으면 스킬이 생기고, 지금 쓰던 공격도 그대로 남는다', async () => {
  await launch()
  await open('사냥꾼')
  await expect(button(/^Z 키/)).toContainText('Z')
  expect(existsSync(file())).toBe(false)

  await drag(button('안 쓰는 동작 구르기'), button(/^Shift 키/))
  await expect.poll(() => Object.keys(saved('hunter')?.keys ?? {}).sort()).toEqual(['Shift', 'Z'])
  const roll = skillFiles().find(({ motion }) => motion === '구르기')
  expect(roll?.combat).toMatchObject({ delivery: { kind: 'dash' }, safe: { fromMs: 0 } })
  expect(roll?.hitboxes).toEqual([])
  expect(saved('hunter')?.keys).toEqual({ Z: 'slash', Shift: roll?.id })

  // Undone and done again; the skill itself stays, ready to be put on a key.
  await button('되돌리기').click()
  await expect.poll(() => saved('hunter')).toBeUndefined()
  await button('다시 하기').click()
  await expect.poll(() => saved('hunter')?.keys?.Shift).toBe(roll?.id)

  // The skill opens and closes back onto this stage.
  await button(/^Shift 키/).click()
  await page.getByRole('button', { name: '스킬 열기' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '구르기' })).toBeVisible()
  await page.getByRole('button', { name: '캐릭터 무대' }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
})

test('키보드만으로 동작을 키에 놓고 체력을 바꾼다', async () => {
  await launch()
  await open('사냥꾼')
  await button('안 쓰는 동작 구르기').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: '구르기' }).getByRole('button', { name: '스킬로' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => skillFiles().some(({ motion }) => motion === '구르기')).toBe(true)
  await expect(stage().getByRole('status').filter({ hasText: '구르기' })).toBeVisible()
  await page.keyboard.press('e')
  await expect.poll(() => Object.keys(saved('hunter')?.keys ?? {}).sort()).toEqual(['E', 'Z'])

  const health = button(/^체력 \d+, 끌어서 바꾸기$/)
  await health.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => saved('hunter')?.hp).toBe(6)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => saved('hunter')?.hp).toBeUndefined()
  await page.keyboard.press('Escape')
  await expect(health).not.toBeFocused()

  await button(/^체력 5, 눌러서 숫자 치기$/).click()
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved('hunter')?.hp).toBe(12)
})

test('보스의 거리와 단계를 끌어 정하고, 거인도 창에 다 들어온다', async () => {
  await launch([1180, 760])
  await open('바위 거인')
  const body = (await stage().locator('.cs-body').boundingBox())!
  const area = (await stage().locator('.cs-stage').boundingBox())!
  expect(body.y).toBeGreaterThan(area.y)
  expect(body.y + body.height).toBeLessThan(area.y + area.height)
  expect(existsSync(file())).toBe(false)

  await drag(button(/^주먹 거리 [\d.]+칸$/), { dx: 96, dy: 0 })
  await expect.poll(() => saved('giant')?.attacks?.length).toBe(1)
  const to = saved('giant')!.attacks![0].to

  const bar = (await stage().locator('.cs-bar').boundingBox())!, cut = (await button('단계 나누기').boundingBox())!
  await drag(button('단계 나누기'), { dx: bar.x + bar.width / 2 - (cut.x + cut.width / 2), dy: 0 })
  await expect.poll(() => saved('giant')?.phases).toEqual([{ belowPercent: 50, attacks: [{ skill: 'punch', to }] }])
  await drag(button('안 쓰는 동작 내려치기'), stage().locator('.cs-band').first())
  await expect.poll(() => saved('giant')?.phases?.[0].attacks[0].skill).not.toBe('punch')
  const slam = skillFiles().find(({ motion }) => motion === '내려치기')
  // The new attack reaches as far as the giant's body, not a small default box.
  expect(slam?.hitboxes?.[0].box.height).toBeGreaterThan(200)
  expect(saved('giant')).toMatchObject({ attacks: [{ skill: 'punch', to }], phases: [{ belowPercent: 50, attacks: [{ skill: slam?.id, to }] }] })
})

test('「새 스킬」은 주인공의 무대를 열고, 그림 살피기에서 돌아온다', async () => {
  await launch()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('main', { name: '스킬·이펙트 목록' }).getByRole('button', { name: '새 스킬', exact: true }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
  await stage().getByRole('button', { name: '새 스킬' }).click()
  await page.getByRole('dialog', { name: '새 스킬로 쓸 동작' }).getByRole('button', { name: '구르기' }).click()
  await expect.poll(() => skillFiles().some(({ motion }) => motion === '구르기')).toBe(true)

  await stage().getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '그림 살피기' }).click()
  const inspect = page.getByRole('region', { name: '게임에 넣은 에셋' })
  await expect(inspect).toBeVisible()
  await inspect.getByRole('button', { name: '캐릭터 무대', exact: true }).click()
  await expect(stage().getByRole('heading', { name: '사냥꾼' })).toBeVisible()
})

test('코드가 정하는 게임이면 정한 값이 나오지 않을 수 있다고 알리고, 앱이 만든 방으로 시작하면 알리지 않는다', async () => {
  writeFileSync(join(game, 'main.tscn'), '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n')
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://main.tscn"\n')
  await launch()
  await open('사냥꾼')
  await expect(stage().getByText('이 게임은 코드가 정합니다.')).toBeVisible()
  await app.close()
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://generated/rooms/cave/published.tscn"\n')
  await launch()
  await open('사냥꾼')
  await expect(stage().getByText('이 게임은 코드가 정합니다.')).toHaveCount(0)
  expect(existsSync(file())).toBe(false)
})
