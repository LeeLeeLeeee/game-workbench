import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { skillDefinition, withDelivery, type SkillFile } from '../../src/shared/playAssets'
import type { SoundFile } from '../../src/shared/sounds'
import { MANUAL_AGENTS } from './agents-off'
import { launchApp } from '../fixtures/launch'

declare global {
  interface Window { soundPlayback: { starts: number[]; stops: number } }
}

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab')
let root = ''
let game = ''
let wav = ''
let ogg = ''
let app: ElectronApplication
let page: Page
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const skillPath = (): string => join(game, 'assets/skills/lava-burst/skill.json')
const skill = (): SkillFile => read<SkillFile>(skillPath())
const menu = (name: string): Locator => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
// 2차 V1 (Sound-Sheet): the sound is a screen with a 화면 머리 (저장), the file's numbers in the side panel.
const detail = (): Locator => page.getByRole('region', { name: '소리 상세' })
const starts = (): Promise<number> => page.evaluate(() => window.soundPlayback.starts.length)
const stops = (): Promise<number> => page.evaluate(() => window.soundPlayback.stops)

/** PCM fixture, long enough to inspect cleanup without relying on audible output. */
function wave(): Buffer {
  const rate = 8000, frames = rate * 2, bytes = Buffer.alloc(44 + frames * 2)
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * 440 / rate) * 6000), 44 + i * 2)
  return bytes
}

async function pick(file: string): Promise<void> {
  await app.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [selected] })) as typeof dialog.showOpenDialog
  }, file)
  await page.getByRole('button', { name: '소리 가져오기', exact: true }).click()
  await expect(detail().getByRole('img', { name: '소리 파형' })).toBeVisible()
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-sounds-'))
  game = join(root, 'game')
  for (const name of ['lava_shaman', 'bat_cave']) cpSync(join(SOURCE, 'assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
  for (const dir of ['skills/lava-burst', 'effects/lava-impact']) cpSync(join(SOURCE, 'assets', dir), join(game, 'assets', dir), { recursive: true })
  writeFileSync(skillPath(), JSON.stringify(skillDefinition(withDelivery(skill(), 'area'))))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Sound test"\n')
  wav = join(root, '칼 타격.wav'); writeFileSync(wav, wave())
  ogg = join(root, '짧은 소리.ogg'); cpSync(join(APP_DIR, 'tests/unit/fixtures/sounds/tone.ogg'), ogg)
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sounds', path: game, name: '소리 검사', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'sounds', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  // Observe Web Audio calls, never claim that the OS played an audible sound.
  await page.addInitScript(() => {
    window.soundPlayback = { starts: [], stops: 0 }
    const create = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this)
      const start = source.start.bind(source), stop = source.stop.bind(source)
      source.start = (...args: Parameters<AudioBufferSourceNode['start']>): void => { window.soundPlayback.starts.push(performance.now()); start(...args) }
      source.stop = (...args: Parameters<AudioBufferSourceNode['stop']>): void => { window.soundPlayback.stops++; stop(...args) }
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

test('sound: import WAV/OGG → list/detail → skill frame → reopen → play and clean up', async () => {
  await pick(wav)
  await expect(detail().getByRole('status').filter({ hasText: 'Godot 소리 가져오기 필요' })).toBeVisible()
  await expect(detail().getByRole('button', { name: 'Godot 편집기 열기' })).toBeEnabled()
  await expect(detail().getByRole('region', { name: '소리 파일' })).toContainText('WAV')
  await expect(detail()).toContainText('2.00초')
  await expect(detail()).toContainText('WAV · 8,000 Hz · 1채널')
  await expect(detail().getByRole('checkbox', { name: '반복 재생' })).not.toBeChecked()
  await detail().getByLabel('소리 이름').fill('칼 맞는 소리')
  await detail().getByRole('checkbox', { name: '반복 재생' }).check()
  await detail().getByRole('button', { name: '저장', exact: true }).click()
  await expect.poll(() => read<SoundFile>(join(game, 'assets/sounds/sound-1/sound.json'))).toMatchObject({ name: '칼 맞는 소리', loop: true })
  expect(readFileSync(join(game, 'assets/sounds/sound-1/source.wav'))).toEqual(readFileSync(wav))
  // Enter is 저장 (V1 review P2-8): not while typing in the name, then from the stage; with nothing changed it does nothing.
  await detail().getByLabel('소리 이름').fill('칼 맞는 소리 B')
  await page.keyboard.press('Enter')
  // The Enter handler sends any save IPC immediately. Read through the same bridge before checking disk.
  await page.evaluate(() => window.wb.getSound('sounds', 'sound-1'))
  expect(read<SoundFile>(join(game, 'assets/sounds/sound-1/sound.json')).name).toBe('칼 맞는 소리')
  await detail().locator('.sound-stage').click()
  await page.keyboard.press('Enter')
  await expect.poll(() => read<SoundFile>(join(game, 'assets/sounds/sound-1/sound.json')).name).toBe('칼 맞는 소리 B')
  // The screen reads the saved file again first (its title is the saved name), so the next edit is not taken over by
  // that reload (V1 re-review P3-1).
  await expect(detail().locator('h1')).toHaveText('칼 맞는 소리 B')
  await detail().getByLabel('소리 이름').fill('칼 맞는 소리')
  await detail().locator('.sound-stage').click()
  await page.keyboard.press('Enter')
  await expect.poll(() => read<SoundFile>(join(game, 'assets/sounds/sound-1/sound.json')).name).toBe('칼 맞는 소리')
  await expect(detail().locator('h1')).toHaveText('칼 맞는 소리')
  await expect(detail().getByRole('button', { name: '저장', exact: true })).toBeDisabled()
  // With nothing changed 저장 is off, and Enter from the stage does not save: the file is not written again (re-review P3-2).
  const written = statSync(join(game, 'assets/sounds/sound-1/sound.json')).mtimeMs
  await detail().locator('.sound-stage').click()
  await page.keyboard.press('Enter')
  await page.evaluate(() => window.wb.getSound('sounds', 'sound-1'))
  expect(statSync(join(game, 'assets/sounds/sound-1/sound.json')).mtimeMs).toBe(written)
  await detail().getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(starts).toBe(1)
  await detail().getByRole('button', { name: '멈추기', exact: true }).click()
  await expect.poll(stops).toBe(1)
  await detail().getByRole('button', { name: '에셋', exact: true }).click()
  await pick(ogg)
  await expect(detail().getByRole('region', { name: '소리 파일' })).toContainText('OGG')
  await expect(detail()).toContainText('OGG · 8,000 Hz · 1채널')
  expect(readFileSync(join(game, 'assets/sounds/sound-2/source.ogg'))).toEqual(readFileSync(ogg))
  await detail().getByRole('button', { name: '에셋', exact: true }).click()
  const home = page.getByRole('main', { name: '에셋 목록' })
  await home.getByRole('group', { name: '종류' }).getByRole('button', { name: '소리 2', exact: true }).click()
  await home.getByLabel('이름 검색').fill('칼 맞는')
  const card = home.locator('[data-card="sound:sound-1"]')
  await expect(home.getByRole('region', { name: '게임에 들어간 것' }).locator('[data-card]')).toHaveCount(1)
  await card.click()
  await expect(detail().getByLabel('소리 이름')).toHaveValue('칼 맞는 소리')
  await expect(detail().getByRole('checkbox', { name: '반복 재생' })).toBeChecked()
  await detail().getByRole('button', { name: '에셋', exact: true }).click()
  await expect(home.getByLabel('이름 검색')).toHaveValue('칼 맞는')
  await expect(card).toBeFocused()

  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  // 2026-11-25 (ux-redesign U3): 스킬 한 장 is a review screen (region 스킬 화면); 에이전트와 다듬기 is in the side panel's 에이전트 tab.
  const sheet = page.getByRole('region', { name: '스킬 화면' })
  const timeline = sheet.getByRole('region', { name: '시간줄' })
  const pop = (name: string): Locator => sheet.getByRole('dialog', { name })
  await timeline.locator('[data-chip=sound]').press('Enter')
  const choose = pop('소리 붙이기')
  const heard = await starts()
  await choose.getByRole('button', { name: '들어 보기' }).first().click()
  await expect.poll(starts).toBe(heard + 1)
  await choose.getByRole('button', { name: '칼 맞는 소리', exact: true }).click()
  await expect.poll(() => skill().sounds).toEqual([{ sound: 'sound-1', at: 'hit', frame: skill().hitFrame, when: 'hit', volume: 100 }])
  // Dragged to a cut other than the one that hits, it plays at that cut.
  const other = skill().hitFrame === 1 ? 2 : 1
  const mark = timeline.locator('.st-cue').filter({ hasText: '칼 맞는 소리' })
  const [from, to] = [(await mark.boundingBox())!, (await timeline.locator('.st-cut').nth(other).boundingBox())!]
  await page.mouse.move(from.x + 4, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 5, from.y + from.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => skill().sounds?.[0]).toMatchObject({ at: 'frame', frame: other })
  await expect(sheet.locator('.screen-head-status')).toHaveText(/^저장됨/)
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  // 2026-11-17: 소리 보기 opens the attached sound's detail over the skill (waveform, 재생) without the page's 에셋 목록.
  await mark.press('Enter')
  await sheet.locator('.cs-pop').getByRole('button', { name: '소리 보기', exact: true }).click()
  const detailPanel = sheet.getByRole('dialog', { name: '소리 상세 · 칼 맞는 소리' })
  await expect(detailPanel.getByRole('img', { name: '소리 파형' })).toBeVisible()
  await expect(detailPanel.getByText('반복 재생은 미리 보기에만 적용됩니다.')).toBeVisible()
  await expect(detailPanel.getByRole('button', { name: '에셋', exact: true })).toHaveCount(0)
  const played = await starts()
  await detailPanel.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(starts).toBe(played + 1)
  await detailPanel.getByRole('button', { name: '소리 상세 · 칼 맞는 소리 닫기' }).click()
  await expect(detailPanel).toHaveCount(0)

  // Attached sounds are off until asked for; paused, a cut is only looked at, and a pause stops what is playing.
  const play = sheet.locator('.ss-play')
  if (await play.getAttribute('aria-label') === '멈추기') await play.click()
  await page.keyboard.press('Home')
  const before = await starts()
  await timeline.getByRole('button', { name: '소리', exact: true }).and(sheet.locator('.st-bar button')).click()
  await expect(pop('소리').getByRole('checkbox', { name: '합성 타격음', exact: true })).not.toBeChecked()
  const listen = pop('소리').getByRole('checkbox', { name: '붙인 소리', exact: true })
  await expect(listen).not.toBeChecked()
  await listen.check()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(200)
  expect(await starts()).toBe(before)
  await page.keyboard.press('Home')
  await play.click()
  await expect.poll(starts).toBe(before + 1)
  const stopped = await stops()
  await play.click()
  await expect.poll(stops).toBe(stopped + 1)
  await page.keyboard.press('Home')
  await play.click()
  await expect.poll(starts).toBe(before + 2)
  await menu('에셋').click()
  await expect.poll(stops).toBe(stopped + 2)
})

test('앞 무음만 잘라 새 WAV로 쓰고 한 번에 되돌린다', async () => {
  const late = join(root, '집게.wav'), original = wave()
  const start = 44 + 1760 * 2 // 220 ms at 8 kHz
  original.fill(0, 44, start)
  original.writeInt16LE(-26000, start)
  original.writeInt16LE(26000, start + 2)
  writeFileSync(late, original)
  await pick(late)
  const parent = join(game, 'assets/sounds')
  const dir = join(parent, readdirSync(parent).find((id) => read<SoundFile>(join(parent, id, 'sound.json')).name === '집게')!)
  const sound = () => read<SoundFile>(join(dir, 'sound.json'))
  const trim = detail().getByRole('button', { name: '앞 무음 자르기' })
  await expect(detail()).toContainText('220 ms')
  const before = sound()
  expect(before.file).toBe('source.wav')
  await trim.click()
  await expect(detail()).toContainText('1.78초')
  await expect(detail()).toContainText('WAV · 8,000 Hz · 1채널')
  await expect(trim).toHaveCount(0)
  expect(sound()).toEqual({ ...before, version: 2, file: 'source-2.wav' })
  expect(readFileSync(join(dir, 'source.wav')).equals(original)).toBe(true)
  expect(readFileSync(join(dir, 'source-2.wav')).subarray(44).equals(original.subarray(start))).toBe(true)
  await detail().getByRole('button', { name: '되돌리기' }).click()
  await expect(detail()).toContainText('220 ms')
  expect(sound()).toEqual(before)
  await detail().getByRole('button', { name: '다시 하기' }).click()
  await expect(detail()).toContainText('1.78초')
  expect(sound().file).toBe('source-2.wav')
  await detail().getByRole('button', { name: '에셋', exact: true }).click()
  const silent = join(root, '무음.wav')
  writeFileSync(silent, wave().fill(0, 44))
  await pick(silent)
  await expect(detail()).toContainText('2000 ms')
  await expect(trim).toHaveCount(0)
})
