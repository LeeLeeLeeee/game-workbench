import { typeNumber } from './type-number'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import type { SoundFile } from '../../src/shared/sounds'
import { MANUAL_AGENTS } from './agents-off'
import { launchApp } from '../fixtures/launch'

declare global {
  interface Window { made: { copied: string[]; starts: { loop: boolean }[]; stops: number } }
}

let root = ''
let game = ''
let app: ElectronApplication
let page: Page
const sounds = (): string => join(game, 'assets/sounds')
const stored = (id: string): SoundFile => JSON.parse(readFileSync(join(sounds(), id, 'sound.json'), 'utf8')) as SoundFile
const home = (): Locator => page.getByRole('main', { name: '에셋 목록' })
const panel = (): Locator => page.getByRole('dialog', { name: '소리 만들기' })
const take = (name: string): Locator => panel().getByRole('group', { name, exact: true })
const opener = (): Locator => home().getByRole('button', { name: /^소리 만들기/ })
const detail = (): Locator => page.getByRole('region', { name: '소리 상세' })

const menu = (name: string): Promise<void> => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true }).click()

function wave(seconds: number): Buffer {
  const rate = 8000, frames = Math.round(rate * seconds), bytes = Buffer.alloc(44 + frames * 2)
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * 440 / rate) * 6000), 44 + i * 2)
  return bytes
}
const file = (name: string, seconds = 0.4): string => { const path = join(root, name); writeFileSync(path, wave(seconds)); return path }

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-sound-maker-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(join(game, 'assets/characters'), { recursive: true })
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Sound maker test"\n')
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'maker', path: game, name: '소리 만들기 검사', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'maker', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  // What is copied and played is watched here: the person's clipboard is left alone, and nothing is said about hearing it.
  await page.addInitScript(() => {
    window.made = { copied: [], starts: [], stops: 0 }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => { window.made.copied.push(text); return Promise.resolve() } } })
    const create = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this), start = source.start.bind(source), stop = source.stop.bind(source)
      source.start = (...args: Parameters<AudioBufferSourceNode['start']>): void => { window.made.starts.push({ loop: source.loop }); start(...args) }
      source.stop = (...args: Parameters<AudioBufferSourceNode['stop']>): void => { window.made.stops++; stop(...args) }
      return source
    }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('소리 만들기: copy the request → hear the files → register the chosen ones', async ({}, info) => {
  await opener().click()
  const copy = panel().getByRole('button', { name: '요청 복사', exact: true })
  await expect(copy).toBeDisabled()
  await panel().getByLabel('어떤 소리인가요?').fill('톱니를 줍는 딸깍 소리')
  await copy.click()
  await expect(panel().getByText('복사했습니다.', { exact: false })).toBeVisible()
  const [copied] = await page.evaluate(() => window.made.copied)
  expect(copied).toContain('게임 효과음을')
  expect(copied).toContain('소리: 톱니를 줍는 딸깍 소리')

  // The request is still there after another screen; nothing was put in the game by asking.
  await panel().getByRole('button', { name: '소리 만들기 닫기' }).click()
  await menu('스킬·이펙트')
  await menu('에셋')
  await opener().click()
  await expect(panel().getByLabel('어떤 소리인가요?')).toHaveValue('톱니를 줍는 딸깍 소리')
  expect(existsSync(sounds())).toBe(false)

  const bad = join(root, 'broken.wav'); writeFileSync(bad, 'bad')
  await panel().getByLabel('받은 소리 파일').setInputFiles([file('effect-1.wav'), file('effect-2.wav'), file('effect-3.wav'), bad])
  await expect(take('effect-1.wav')).toContainText('0.40초')
  await expect(take('broken.wav')).toContainText('재생 실패')
  await expect(take('broken.wav').getByRole('checkbox')).toBeDisabled()
  await take('effect-2.wav').getByRole('button', { name: '듣기' }).click()
  await expect.poll(() => page.evaluate(() => window.made.starts)).toEqual([{ loop: false }])
  // It ends by itself.
  await expect(take('effect-2.wav').getByRole('button', { name: '듣기' })).toBeVisible()
  expect(existsSync(sounds())).toBe(false)
  await take('effect-1.wav').getByRole('checkbox').check()
  await take('effect-3.wav').getByRole('checkbox').check()
  await page.screenshot({ path: info.outputPath('effect.png') })
  await panel().getByRole('button', { name: '2개를 소리 하나로 등록' }).click()
  await expect(detail().locator('h1')).toHaveText('톱니를 줍는 딸깍 소리')
  expect(stored('sound-1')).toMatchObject({ name: '톱니를 줍는 딸깍 소리', file: 'source.wav', more: ['source-2.wav'], loop: false })
  expect(readFileSync(join(sounds(), 'sound-1/source-2.wav'))).toEqual(readFileSync(join(root, 'effect-3.wav')))
  await expect(detail().getByText('Godot 소리 가져오기 필요')).toBeVisible()
  await detail().getByRole('button', { name: '에셋', exact: true }).click()

  // Ambience: one is chosen, heard over and over, and registered as repeating.
  await opener().click()
  await panel().getByRole('button', { name: '환경음', exact: true }).click()
  await expect(panel().getByRole('button', { name: '길이 30초' })).toBeVisible()
  await panel().getByLabel('어떤 소리인가요?').fill('')
  await panel().getByLabel('받은 소리 파일').setInputFiles([file('ambience-1.wav', 1), file('ambience-2.wav', 1)])
  await take('ambience-1.wav').getByRole('radio').check()
  await take('ambience-2.wav').getByRole('radio').check()
  await expect(take('ambience-1.wav').getByRole('radio')).not.toBeChecked()
  await take('ambience-2.wav').getByRole('button', { name: '듣기' }).click()
  await expect.poll(() => page.evaluate(() => window.made.starts.at(-1))).toEqual({ loop: true })
  const stops = await page.evaluate(() => window.made.stops)
  await take('ambience-2.wav').getByRole('button', { name: '멈추기' }).click()
  await expect.poll(() => page.evaluate(() => window.made.stops)).toBe(stops + 1)
  await panel().getByLabel('이름', { exact: true }).fill('째깍거리는 방')
  await page.screenshot({ path: info.outputPath('ambience.png') })
  await panel().getByRole('button', { name: '게임에 등록', exact: true }).click()
  await expect(detail().locator('h1')).toHaveText('째깍거리는 방')
  expect(stored('sound-2')).toMatchObject({ name: '째깍거리는 방', loop: true })
  expect(readdirSync(sounds()).sort()).toEqual(['sound-1', 'sound-2'])
})

/** Stands in for the main process's Codex: it answers when the test says so. Nothing is sent anywhere. */
async function standInForCodex(): Promise<{ calls: () => Promise<unknown[]>; answer: (value: { ok: false; message: string } | { ok: true; names: string[] }) => Promise<void> }> {
  await app.evaluate(({ ipcMain }, channel) => {
    const held = globalThis as unknown as { soundCalls: unknown[]; soundAnswer: (value: unknown) => void }
    held.soundCalls = []
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_event, ...args: unknown[]) => { held.soundCalls.push(args); return new Promise((resolve) => { held.soundAnswer = resolve }) })
  }, IPC.generateSound)
  return {
    calls: () => app.evaluate(() => (globalThis as unknown as { soundCalls: unknown[] }).soundCalls),
    answer: (value) => app.evaluate((_electron, given) => {
      const { soundAnswer } = globalThis as unknown as { soundAnswer: (answer: unknown) => void }
      soundAnswer(given.ok ? { ok: true, files: given.files.map(({ name, data }) => ({ name, bytes: new Uint8Array(Buffer.from(data, 'base64')) })) } : given)
    }, value.ok ? { ok: true as const, files: value.names.map((name) => ({ name, data: wave(0.4).toString('base64') })) } : value)
  }
}

test('Codex로 생성: one request at a time, and its files wait while the person is elsewhere', async ({}, info) => {
  const codex = await standInForCodex()
  await menu('스킬·이펙트')
  await menu('에셋')
  await opener().click()
  const generate = panel().getByRole('button', { name: 'Codex로 생성', exact: true })
  await expect(generate).toBeDisabled()
  await panel().getByRole('button', { name: '배경음악', exact: true }).click()
  await panel().getByLabel('어떤 소리인가요?').fill('느린 왈츠')
  const count = panel().getByRole('group', { name: '개수' }).getByRole('button')
  await expect(count).toHaveCount(3)
  await expect(count.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(panel().getByText('Codex 사용량이 듭니다', { exact: false })).toBeVisible()
  await count.nth(1).click()
  // The bar's end sets the length, and the number can be typed.
  const length = panel().getByRole('button', { name: /^길이 \d+(\.\d)?초$/ })
  const [end, bar] = await Promise.all([length.boundingBox(), panel().locator('.snd-length-bar').boundingBox()])
  await page.mouse.move(end!.x + end!.width / 2, end!.y + end!.height / 2)
  await page.mouse.down()
  await page.mouse.move(bar!.x + bar!.width / 2, end!.y + end!.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(length).toHaveAccessibleName(/^길이 4(\.\d)?초$/)
  await length.press('ArrowRight')
  await expect(length).toHaveAccessibleName(/^길이 4\.\d초$/)
  await typeNumber(panel(), '길이 초', 60)
  await generate.click()
  await expect(panel().getByRole('button', { name: '만드는 중' })).toBeDisabled()
  await expect(panel().getByRole('status').filter({ hasText: '배경음악 2개를 만드는 중' })).toBeVisible()
  await expect(panel().getByLabel('어떤 소리인가요?')).toBeDisabled()
  await expect(panel().getByRole('button', { name: '요청 복사', exact: true })).toBeEnabled()
  await expect.poll(codex.calls).toEqual([['maker', { kind: 'music', description: '느린 왈츠', seconds: '60', takes: 2 }]])
  await page.screenshot({ path: info.outputPath('making.png') })

  // A failure that comes while the window is closed is there when it opens again, with the request as it was.
  await panel().getByRole('button', { name: '소리 만들기 닫기' }).click()
  await expect(opener()).toHaveText('소리 만들기 · 만드는 중')
  await codex.answer({ ok: false, message: 'Sound 플러그인을 찾지 못했습니다' })
  await expect(opener()).toHaveText('소리 만들기 · 실패')
  await opener().click()
  await expect(panel().getByRole('alert')).toContainText('Sound 플러그인을 찾지 못했습니다')
  await expect(panel().getByLabel('어떤 소리인가요?')).toHaveValue('느린 왈츠')

  // The files come while the person is on another screen.
  await generate.click()
  await expect(panel().getByRole('alert')).toHaveCount(0)
  await expect.poll(async () => (await codex.calls()).length).toBe(2)
  await menu('스킬·이펙트')
  await codex.answer({ ok: true, names: ['music-1.wav', 'music-2.wav'] })
  await menu('에셋')
  await expect(opener()).toHaveText(/받은 소리 \d+개/)
  await opener().click()
  await take('music-2.wav').getByRole('button', { name: '듣기' }).click()
  await expect.poll(() => page.evaluate(() => window.made.starts.at(-1))).toEqual({ loop: true })
  await take('music-2.wav').getByRole('radio').check()
  await page.screenshot({ path: info.outputPath('made.png') })
  const before = readdirSync(sounds()).length
  await panel().getByRole('button', { name: '게임에 등록', exact: true }).click()
  await expect(detail().locator('h1')).toHaveText('느린 왈츠')
  expect(readdirSync(sounds())).toHaveLength(before + 1)
  // What was registered is no longer among the files to choose from; the other one still is.
  await detail().getByRole('button', { name: '에셋', exact: true }).click()
  await opener().click()
  await expect(take('music-1.wav')).toBeVisible()
  await expect(take('music-2.wav')).toHaveCount(0)
})
