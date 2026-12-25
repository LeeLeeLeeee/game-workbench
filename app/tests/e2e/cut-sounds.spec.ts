import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { createBlankRoom } from '../../src/main/maker/roomEditor'
import type { MotionSound } from '../../src/shared/motionSounds'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import type { SoundFile } from '../../src/shared/sounds'
import { launchApp } from '../fixtures/launch'
import { readPlacement } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

// W202: sounds are put on the cuts of a motion and on a room by hand, several files at a time.
test.describe.configure({ mode: 'parallel' })

let root = '', game = ''
let app: ElectronApplication | null = null
let page: Page

function wave(ms: number, hz: number): Buffer {
  const rate = 8000, frames = Math.round(rate * ms / 1000), bytes = Buffer.alloc(44 + frames * 2)
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * hz / rate) * 6000), 44 + i * 2)
  return bytes
}
const STEPS: [string, Buffer][] = [['발소리-2.wav', wave(60, 300)], ['발소리-1.wav', wave(60, 240)], ['발소리-3.wav', wave(60, 360)]]

/** A body on one foot; `feet` is where that foot stands in each cut. */
function motion(dir: string, name: string, feet: number[], more: object = {}): Record<string, object> {
  const cell = 40, png = new PNG({ width: cell * feet.length, height: cell })
  feet.forEach((foot, cut) => {
    for (let y = 8; y < cell; y++) for (let x = y < 32 ? 7 : foot; x < (y < 32 ? 33 : foot + 4); x++) png.data.set([200, 90, 60, 255], (y * png.width + cut * cell + x) * 4)
  })
  writeFileSync(join(dir, `${name}.png`), PNG.sync.write(png))
  return { [name]: { frameWidth: cell, frameHeight: cell, frameCount: feet.length, durations: feet.map(() => 80), loop: true, ...more } }
}
function sound(id: string, name: string, bytes: Buffer): void {
  const dir = join(game, 'assets/sounds', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'source.wav'), bytes)
  writeFileSync(join(dir, 'sound.json'), JSON.stringify({ version: 1, id, name, file: 'source.wav', loop: false }))
}
const read = <T>(...path: string[]): T => JSON.parse(readFileSync(join(game, ...path), 'utf8')) as T
const placed = (name: string): MotionSound[] | undefined =>
  read<{ motions: Record<string, { sounds?: MotionSound[] }> }>('assets/characters/hunter/asset.json').motions[name].sounds
const cutsOf = (name: string): number[] => (placed(name) ?? []).map(({ cut }) => cut)
const button = (name: string | RegExp): Locator => page.getByRole('button', { name, ...typeof name === 'string' && { exact: true } })
const starts = (): Promise<number> => page.evaluate(() => (window as unknown as { heard: number }).heard)

async function launch(): Promise<void> {
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  // Counts what Web Audio was asked to start; whether it was audible is not claimed.
  await page.addInitScript(() => {
    const counted = window as unknown as { heard: number }
    counted.heard = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { counted.heard++; start.apply(this, args) }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
}
async function drop(at: Locator, files: [string, Buffer][]): Promise<void> {
  const dataTransfer = await page.evaluateHandle((all) => {
    const data = new DataTransfer()
    for (const { name, bytes } of all) data.items.add(new File([Uint8Array.from(bytes)], name))
    return data
  }, files.map(([name, bytes]) => ({ name, bytes: [...bytes] })))
  for (const type of ['dragover', 'drop']) await at.dispatchEvent(type, { dataTransfer })
}
async function choose(files: [string, Buffer][]): Promise<void> {
  const paths = files.map(([name, bytes]) => { const path = join(root, name); writeFileSync(path, bytes); return path })
  await app!.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths })) as typeof dialog.showOpenDialog }, paths)
}
async function openCuts(card: RegExp): Promise<void> {
  await page.getByText('사냥꾼', { exact: true }).first().click()
  await button(card).click()
  await button('소리 놓기').click()
  await expect(page.locator('.cs-cuts')).toBeVisible()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-cut-sounds-'))
  game = join(root, 'game')
  const dir = join(game, 'assets/characters/hunter')
  mkdirSync(dir, { recursive: true })
  const motions = { ...motion(dir, '기준그림', [18]), ...motion(dir, '대기', [18, 18]), ...motion(dir, '걷기', [24, 20, 16, 24, 20, 16], { strides: [4, 4, 4, 4, 4, 4] }),
    ...motion(dir, '공격', [18, 18, 18, 18], { loop: false }) }
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '사냥꾼', role: 'player', motions }))
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition(newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'))))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'fixture', tab: 'assets', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  app = null
  rmSync(root, { recursive: true, force: true })
})

test('여러 파일을 끌어 넣어 소리 하나로 만들고, 발 딛는 컷에 놓고, 들으며 고치고 되돌린다', async () => {
  await launch()
  await openCuts(/^걷기 ·/)
  await drop(page.locator('.cs-cuts-tray'), STEPS)
  const files = page.getByRole('group', { name: '발소리-1 파일' })
  await expect(files.getByRole('button', { name: /^파일 \d 듣기$/ })).toHaveCount(3)
  expect(read<SoundFile>('assets/sounds/sound-1/sound.json')).toMatchObject({ name: '발소리-1', more: [expect.any(String), expect.any(String)], pitch: 8 })

  await button('발 딛는 컷 1, 4에 놓기').click()
  await expect.poll(() => placed('걷기')).toEqual([{ cut: 0, sound: 'sound-1', volume: 60 }, { cut: 3, sound: 'sound-1', volume: 60 }])

  // Heard as it runs, and not once it is turned off.
  await button(/^소리 (꺼짐|켜짐)$/).waitFor()
  if (await button('소리 꺼짐').count()) await button('소리 꺼짐').click()
  const before = await starts()
  await expect.poll(starts).toBeGreaterThan(before + 2)
  await button('소리 켜짐').click()
  const silent = await starts()
  await page.waitForTimeout(700)
  expect(await starts()).toBe(silent)

  // From one cut to another, and off the row.
  const from = (await button('컷 4, 발소리-1').boundingBox())!, to = (await button('컷 5, 비어 있음').boundingBox())!
  await page.mouse.move(from.x + 20, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 14)
  await page.mouse.move(to.x + 20, to.y + 10, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => cutsOf('걷기')).toEqual([0, 4])
  await page.getByLabel('컷 1 음량').press('ArrowRight')
  await expect.poll(() => placed('걷기')?.[0].volume).toBe(65)
  await button('컷 5 소리 빼기').click()
  await expect.poll(() => cutsOf('걷기')).toEqual([0])
  await button('되돌리기').click()
  await expect.poll(() => cutsOf('걷기')).toEqual([0, 4])
  await button('되돌리기').click()
  await expect.poll(() => placed('걷기')?.[0].volume).toBe(60)

  // A sound in use is not taken out of the game: it says where it is used.
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('발소리-1', { exact: true }).first().click()
  await button('더 보기').click()
  await page.getByRole('menuitem', { name: '게임에서 빼기' }).click()
  await expect(page.getByRole('dialog')).toContainText('「걷기」의 컷 소리')
})

test('파일 고르기 창과 키보드만으로 놓고 뺀다. 스킬이 쓰는 동작은 스킬로 안내한다', async () => {
  await launch()
  await openCuts(/^걷기 ·/)
  await choose(STEPS.slice(0, 2))
  await button('소리 파일을 끌어 넣거나 눌러서 고르세요').press('Enter')
  await expect(page.getByRole('group', { name: / 파일$/ }).getByRole('button', { name: /^파일 \d 듣기$/ })).toHaveCount(2)
  await button('컷 2, 비어 있음').press('Enter')
  await expect.poll(() => cutsOf('걷기')).toEqual([1])
  await page.locator('[data-cut="1"] .cs-slot').press('Delete')
  await expect.poll(() => placed('걷기')).toBeUndefined()
  await page.keyboard.press('Escape')
  await expect(page.locator('.cs-cuts')).toHaveCount(0)

  await button(/^Z 키, 베기/).click()
  await button('스킬에서 소리 놓기').click()
  await expect(page.getByRole('region', { name: '캐릭터', exact: true })).toHaveCount(0)
})

test('뛰어 보기 중에도 컷 소리가 나고, 소리 놓기와 번갈아 열린다', async () => {
  sound('sound-1', '발소리', wave(60, 240))
  const file = join(game, 'assets/characters/hunter/asset.json')
  const asset = read<{ motions: Record<string, object> }>('assets/characters/hunter/asset.json')
  Object.assign(asset.motions.걷기, { sounds: [0, 3].map((cut) => ({ cut, sound: 'sound-1', volume: 60 })) })
  writeFileSync(file, JSON.stringify(asset))
  await launch()
  await page.getByText('사냥꾼', { exact: true }).first().click()
  await button('소리 꺼짐').click()
  await button('달려 보기').click()
  await expect.poll(starts).toBeGreaterThan(20)
  // The clock there starts from 0 again: what was heard here, seconds later on this one, does not hold its steps back.
  await button('뛰어 보기').click()
  const before = await starts()
  await expect.poll(starts, { intervals: [50], timeout: 1500 }).toBeGreaterThan(before + 2)

  await button(/^걷기 ·/).click()
  await button('소리 놓기').click()
  await expect(button('뛰어 보기')).toHaveAttribute('aria-pressed', 'false')
  await button('뛰어 보기').click()
  await expect(page.locator('.cs-cuts')).toHaveCount(0)
})

test('소리 화면에서 파일을 더하고 빼며 높낮이 폭을 바꾸고 되돌린다', async () => {
  sound('sound-1', '발소리', wave(60, 240))
  await launch()
  const now = (): SoundFile => read<SoundFile>('assets/sounds/sound-1/sound.json')
  await page.getByText('발소리', { exact: true }).first().click()
  const files = page.getByRole('group', { name: '발소리 파일' }), hear = files.getByRole('button', { name: /^파일 \d 듣기$/ })
  await expect(hear).toHaveCount(1)
  await drop(files, STEPS.slice(0, 2))
  await expect(hear).toHaveCount(3)
  const before = await starts()
  await button('이어서 10번 듣기').click()
  await expect.poll(starts).toBe(before + 10)

  const pitch = page.getByRole('slider', { name: '높낮이 폭' }), box = (await pitch.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 4, { steps: 3 })
  await page.mouse.up()
  await expect.poll(() => now().pitch).toBeGreaterThan(8)
  const pulled = now().pitch!
  await expect(pitch).toHaveAttribute('aria-valuenow', String(pulled))
  await pitch.press('ArrowLeft')
  await expect.poll(() => now().pitch).toBe(pulled - 1)
  await button('파일 2 빼기').click()
  await expect(hear).toHaveCount(2)
  await button('되돌리기').click()
  await expect(hear).toHaveCount(3)
  await button('다시 하기').click()
  await expect(hear).toHaveCount(2)
})

test('방 위에 음악을 끌어 놓고 듣고, 키보드로도 놓고, 음량과 빼기를 되돌린다', async () => {
  sound('sound-1', '노을 산책', wave(3000, 220))
  sound('sound-2', '폐허의 밤', wave(4000, 180))
  const made = createBlankRoom(game, { view: 'side', tileSize: 32, size: [30, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const music = () => readPlacement(game, made.room).music
  await launch()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${made.room}"]`).click()
  await button('소리 2').click()
  await button('노을 산책 미리 듣기').dragTo(page.locator('.room-stage'))
  await expect.poll(music).toEqual({ sound: 'sound-1', volume: 40 })
  const bar = page.getByRole('group', { name: '이 방의 음악' })
  await bar.getByRole('button', { name: '듣기' }).click()
  await expect(bar.getByRole('button', { name: '멈추기' })).toBeVisible()
  await expect(button('노을 산책 멈추기')).toBeVisible()
  // Another tool has no 멈추기, so the music does not go on under it.
  const tools = page.getByRole('group', { name: '방 편집 도구' })
  await tools.getByRole('button', { name: '지형', exact: true }).click()
  await tools.getByRole('button', { name: '놓기', exact: true }).click()
  await button('소리 2').click()
  await expect(bar.getByRole('button', { name: '듣기' })).toBeVisible()
  await bar.getByRole('button', { name: '듣기' }).click()
  await bar.getByRole('button', { name: '멈추기' }).click()
  await bar.getByLabel('음악 음량').press('ArrowRight')
  await expect.poll(() => music()?.volume).toBe(45)
  await button('되돌리기').click()
  await expect.poll(() => music()?.volume).toBe(40)
  await button('음악으로 놓기').press('Enter')
  await expect.poll(() => music()?.sound).toBe('sound-2')
  await bar.getByRole('button', { name: '빼기' }).click()
  await expect.poll(music).toBeUndefined()
  await button('되돌리기').click()
  await expect.poll(() => music()?.sound).toBe('sound-2')
})
