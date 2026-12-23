import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'

// 스킬 무대(W158): values are pulled on the picture and the timeline; a skill that is only opened keeps its file.

const APP_DIR = join(__dirname, '..', '..')
let root = '', game = ''
let app: ElectronApplication, page: Page

function character(name: string, displayName: string, role: string, tall: number, motions: Record<string, number>): void {
  const dir = join(game, 'assets/characters', name), wide = Math.round(tall / 2)
  mkdirSync(dir, { recursive: true })
  const made = Object.entries(motions).map(([motion, frames]) => {
    const png = new PNG({ width: wide * 2 * frames, height: tall })
    for (let frame = 0; frame < frames; frame++) for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
      png.data.set([200, 90, 60, 255], (y * png.width + frame * wide * 2 + Math.round(wide / 2) + x) * 4)
    }
    writeFileSync(join(dir, `${motion}.png`), PNG.sync.write(png))
    return [motion, { frameWidth: wide * 2, frameHeight: tall, frameCount: frames, durations: Array<number>(frames).fill(100), loop: motion === '대기' }]
  })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName, role, motions: Object.fromEntries(made) }))
}
const path = (id: string): string => join(game, 'assets/skills', id, 'skill.json')
function skill(made: SkillFile): void {
  mkdirSync(join(game, 'assets/skills', made.id), { recursive: true })
  writeFileSync(path(made.id), JSON.stringify(skillDefinition(made)))
}
const read = (id: string): SkillFile => JSON.parse(readFileSync(path(id), 'utf8')) as SkillFile

const stage = (): Locator => page.locator('.ss-root')
const knob = (id: string): Locator => stage().locator(`[data-knob="${id}"]`)
const grip = (id: string): Locator => stage().locator(`[data-grip="${id}"]`)
const middle = async (locator: Locator): Promise<[number, number]> => {
  const box = (await locator.boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}
async function pull(locator: Locator, dx: number, dy: number): Promise<void> {
  const [x, y] = await middle(locator)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2)
  await page.mouse.move(x + dx, y + dy)
  await page.mouse.up()
}
/** Drops a piece of 「끌어 놓기」 on the timeline, over the middle of a cut. */
async function drop(piece: string, cut: number): Promise<void> {
  const [x, y] = await middle(stage().locator(`[data-chip="${piece}"]`)), [u, v] = await middle(stage().locator('.st-cut').nth(cut))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 5, y + 9)
  await page.mouse.move(u, v)
  await page.mouse.up()
}
async function open(name: string): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: new RegExp(name) }).first().click()
  await expect(stage().locator('.ss-stage')).toBeVisible()
  await expect(stage().locator('.ss-said')).not.toBeEmpty()
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-skill-stage-'))
  game = join(root, 'game')
  character('hunter', '사냥꾼', 'player', 84, { 기준그림: 1, 대기: 2, 공격: 4, 쏘기: 4 })
  character('spear', '창병', 'enemy', 84, { 기준그림: 1, 공격: 4 })
  character('giant', '바위 거인', 'boss', 264, { 기준그림: 1, 공격: 4 })
  const slash = newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee')
  skill({ ...slash, activeEnd: 2, hitboxes: [{ id: 'near', from: 1, to: 1, group: 1, box: { x: 4, y: -60, width: 50, height: 40 } }, { id: 'far', from: 2, to: 2, group: 2, box: { x: 30, y: -50, width: 60, height: 30 } }] })
  skill(newSkill('arrow', '화살', 'hunter', '쏘기', 4, 1, 'projectile'))
  skill(newSkill('thrust', '찌르기', 'spear', '공격', 4, 1, 'melee'))
  const effect = join(game, 'assets/effects/sparks')
  mkdirSync(effect, { recursive: true })
  writeFileSync(join(effect, 'effect.json'), JSON.stringify({ version: 1, id: 'sparks', name: '불티', description: '', style: 'sparks',
    params: { colorSource: 'fixed', colors: ['#e8742c'], lifeMs: 240, count: 6, speed: 90, gravity: 300, spreadDeg: 160, size: 1, shape: 'star' } }))
  skill(newSkill('slam', '내려치기', 'giant', '공격', 4, 1, 'projectile'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: join(root, 'user') } })
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('열어 보기만 한 스킬은 파일이 그대로고, 상자 하나를 고쳐도 다른 상자는 남는다', async () => {
  const before = readFileSync(path('slash'), 'utf8')
  await open('베기')
  await stage().getByRole('button', { name: '프레임 미터' }).click()
  await stage().getByRole('button', { name: '막힘', exact: true }).click()
  await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  await open('화살')
  expect(readFileSync(path('slash'), 'utf8')).toBe(before)

  await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  await open('베기')
  const [near, far] = read('slash').hitboxes!
  await stage().locator('[data-box=near]').click()
  await page.keyboard.press('Escape')
  await pull(knob('corner-10'), 40, -30)
  await expect.poll(() => read('slash').hitboxes?.[0].box.width).toBeGreaterThan(near.box.width)
  expect(read('slash').hitboxes?.[0].box.height).toBeGreaterThan(near.box.height)
  expect(read('slash').hitboxes?.[1]).toEqual(far)
  await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(() => read('slash').hitboxes).toEqual([near, far])
})

test('W176: 공격 방식을 바꾼 것도 저장된 뒤에 되돌린다', async () => {
  await open('베기')
  const before = read('slash')
  await stage().getByRole('button', { name: '쏘기', exact: true }).click()
  await expect.poll(() => read('slash').combat?.delivery?.kind).toBe('projectile')
  await page.waitForTimeout(500) // the saved file has been read back by now
  await stage().getByRole('button', { name: '되돌리기' }).click({ timeout: 3000 })
  await expect.poll(() => read('slash').combat?.delivery?.kind).toBe('melee')
  expect(read('slash').hitboxes).toEqual(before.hitboxes)
})

test('W182: 맞는 쪽은 공격하는 쪽의 상대 역할에서 고른다', async () => {
  character('apple', '사과', 'npc', 20, { 기준그림: 1 })
  character('bear', '곰', 'boss', 90, { 기준그림: 1 })
  await open('베기')
  await expect(stage().getByRole('button', { name: '맞는 쪽 창병' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('target.png'), animations: 'disabled', scale: 'css' })
  await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  await open('찌르기')
  await expect(stage().getByRole('button', { name: '맞는 쪽 사냥꾼' })).toBeVisible()
})

/** Marks on every cut of a character's motions. */
function mark(name: string, motions: string[], value: (frames: number) => object): void {
  const file = join(game, 'assets/characters', name, 'asset.json'), sheet = JSON.parse(readFileSync(file, 'utf8'))
  for (const motion of motions) Object.assign(sheet.motions[motion], value(sheet.motions[motion].frameCount))
  writeFileSync(file, JSON.stringify(sheet))
}

test('W182: 쏘기로 바꾼 탄은 손에서, 손 자리가 없으면 두 몸 가운데의 낮은 쪽에서 나온다', async () => {
  mark('hunter', ['기준그림', '대기'], (frames) => ({ hurtboxes: [{ id: 'body', from: 0, to: frames - 1, box: { x: -12, y: -66, width: 24, height: 66 } }] }))
  mark('spear', ['기준그림'], () => ({ hurtboxes: [{ id: 'body', from: 0, to: 0, box: { x: -20, y: -100, width: 40, height: 100 } }] }))
  mark('spear', ['공격'], (frames) => ({ hand: { version: 1, source: 'marked', frames: Array(frames).fill({ at: [70, 5], pose: 'held', layer: 'front' }) } }))
  skill(newSkill('stomp', '밟기', 'giant', '공격', 4, 1, 'melee'))
  const arrow = readFileSync(path('arrow'), 'utf8')
  const lower = stage().getByRole('button', { name: '상대 높이로 내리기' })
  const shoot = async (name: string, id: string, at: { x: number; y: number }): Promise<void> => {
    await open(name)
    await stage().getByRole('button', { name: '쏘기', exact: true }).click()
    await expect.poll(() => read(id).anchors?.muzzle?.[0]).toMatchObject(at)
    expect(read(id).combat?.delivery).toMatchObject({ kind: 'projectile', origin: 'muzzle' })
  }
  const back = () => page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  // The hunter's own middle is under the spear's, and the hunter's middle is under the giant's.
  for (const [name, id, y] of [['베기', 'slash', -42], ['밟기', 'stomp', -33]] as const) {
    await shoot(name, id, { x: 0, y })
    await expect(stage().locator('.ss-said')).toContainText('번 컷에')
    await expect(lower).toHaveCount(0)
    await page.screenshot({ path: test.info().outputPath(`${id}.png`), animations: 'disabled', scale: 'css' })
    await back()
  }
  // A hand over the target's head stays where it is until the button is pressed.
  await shoot('찌르기', 'thrust', { x: 29, y: -78 })
  await expect(stage().locator('.ss-said')).toContainText('안 닿음')
  await page.screenshot({ path: test.info().outputPath('hand-over.png'), animations: 'disabled', scale: 'css' })
  await lower.click()
  await expect.poll(() => read('thrust').anchors?.muzzle?.[0]).toMatchObject({ x: 29, y: -33 })
  await expect(stage().locator('.ss-said')).toContainText('번 컷에')
  await expect(lower).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('hand-lowered.png'), animations: 'disabled', scale: 'css' })
  await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(() => read('thrust').anchors?.muzzle?.[0]).toMatchObject({ x: 29, y: -78 })
  await back()
  // One that was already set to shoot stays as it was.
  await open('화살')
  await page.waitForTimeout(300)
  expect(readFileSync(path('arrow'), 'utf8')).toBe(arrow)
})

test('안 맞음을 시간줄에 놓고 끝을 끌면, 시험 탄이 그 안에서만 지나간다', async () => {
  await open('베기')
  await drop('safe', 1)
  await expect.poll(() => read('slash').combat?.safe).toBeDefined()
  const { fromMs, toMs } = read('slash').combat!.safe!
  const shot = stage().locator('.st-test')
  await expect(shot).toContainText('지나감')
  await pull(grip('safe-stop'), 40, 0)
  await expect.poll(() => read('slash').combat?.safe?.toMs).toBeGreaterThan(toMs)
  expect(read('slash').combat?.safe?.fromMs).toBe(fromMs)
  // Out of the band the same shot hurts.
  const [stop] = await middle(grip('safe-stop')), [at] = await middle(shot)
  await pull(shot, stop + 40 - at, 0)
  await expect(shot).not.toContainText('지나감')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => read('slash').combat?.safe).toBeUndefined()
})

test('막음은 적의 스킬에만 있다', async () => {
  await open('찌르기')
  await drop('guard', 2)
  await expect.poll(() => read('thrust').combat?.guard).toBeDefined()
  await page.getByRole('button', { name: '스킬·이펙트', exact: true }).last().click()
  await open('베기')
  await expect(stage().locator('[data-chip="guard"]')).toHaveCount(0)
})

test('화살은 발 수와 벌어짐과 간격을 그림에서 정하고, 마우스 왼쪽 단추에 바로 놓는다', async () => {
  await open('화살')
  await stage().locator('.ss-plus').click()
  await stage().locator('.ss-plus').click()
  await expect.poll(() => read('arrow').combat?.shots?.count).toBe(3)
  await pull(knob('fan'), -10, -50)
  await expect.poll(() => read('arrow').combat?.shots?.spreadDeg).toBeGreaterThan(5)
  await pull(stage().locator('[data-shot="1"]'), 40, 0)
  await expect.poll(() => read('arrow').combat?.shots?.gapMs).toBeGreaterThan(0)
  const muzzle = read('arrow').anchors?.muzzle?.[0]
  await pull(knob('muzzle'), 12, -18)
  await expect.poll(() => read('arrow').anchors?.muzzle?.[0]).not.toEqual(muzzle)

  await knob('muzzle').click()
  await page.getByRole('dialog').getByRole('button', { name: /마우스/ }).click()
  await expect.poll(() => read('arrow').combat?.aim).toBe('mouse')
  await page.keyboard.press('Escape')
  await stage().getByRole('button', { name: '마우스 왼쪽 단추로 쏘기' }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'workbench-characters.json'), 'utf8')) as { characters: Record<string, { keys: object }> }).characters.hunter.keys).toMatchObject({ MouseLeft: 'arrow' })
})

test('큰 보스의 새 때리기는 몸에 맞는 상자로 시작하고, 상자를 256보다 크게 끌 수 있다', async () => {
  await open('내려치기')
  await stage().getByRole('group', { name: '공격 방식' }).getByRole('button', { name: '때리기' }).click()
  await expect.poll(() => read('slam').hitboxes?.length).toBe(1)
  expect(read('slam').hitboxes![0].box.height).toBeGreaterThan(80)
  for (let step = 0; step < 3; step++) await pull(knob('corner-10'), 200, 0)
  await expect.poll(() => read('slam').hitboxes?.[0].box.width).toBeGreaterThan(256)
})

test('이펙트를 처음 붙이면 닿은 곳에 나오고, 닿기 전으로 옮기면 저장 전에 보일 곳을 묻는다', async () => {
  await open('찌르기')
  await drop('effect', 1)
  await page.getByRole('group', { name: '붙일 이펙트' }).getByRole('button', { name: '불티' }).click()
  await expect.poll(() => read('thrust').effects).toMatchObject([{ effect: 'sparks', at: 'hit', when: 'hit', attach: 'contact' }])
  const mark = stage().locator('.st-cue')
  const [from] = await middle(mark), [to] = await middle(stage().locator('.st-cut').nth(0))
  await pull(mark, to - from - 60, 0)
  // Asked before it is saved.
  const ask = page.getByRole('dialog', { name: '이펙트가 보일 곳' })
  await expect(ask).toBeVisible()
  expect(read('thrust').effects?.[0].at).toBe('hit')
  await ask.getByRole('button', { name: '몸에 붙이기' }).click()
  await expect.poll(() => read('thrust').effects?.[0]).toMatchObject({ at: 'start', attach: 'attacker' })
})
