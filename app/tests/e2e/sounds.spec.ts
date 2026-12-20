import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { skillDefinition, withDelivery, type SkillFile } from '../../src/shared/playAssets'
import type { SoundFile } from '../../src/shared/sounds'
import { MANUAL_AGENTS } from './agents-off'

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
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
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
  const values = sheet.getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 소리/ }).click()
  const attached = values.getByRole('region', { name: '붙인 소리' })
  await attached.getByLabel('추가할 소리').selectOption('sound-1')
  await attached.getByRole('button', { name: '소리 붙이기' }).click()
  await expect.poll(() => skill().sounds).toEqual([{ sound: 'sound-1', at: 'hit', frame: skill().hitFrame, when: 'hit', volume: 100 }])
  await attached.getByLabel('소리 1 시점', { exact: true }).selectOption('frame')
  await attached.getByLabel('소리 1 프레임', { exact: true }).selectOption('2')
  await expect.poll(() => skill().sounds?.[0]).toMatchObject({ at: 'frame', frame: 2 })
  await expect(sheet.locator('.screen-head-status')).toHaveText(/^저장됨/)
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await values.getByRole('button', { name: /^붙인 소리/ }).click()
  await expect(attached.getByLabel('소리 1 프레임', { exact: true })).toHaveValue('2')
  // 2026-11-17: 소리 보기 opens the attached sound's detail over the skill (waveform, 재생) without the page's 에셋 목록.
  await attached.getByRole('button', { name: '소리 보기', exact: true }).click()
  const detailPanel = sheet.getByRole('dialog', { name: '소리 상세 · 칼 맞는 소리' })
  await expect(detailPanel.getByRole('img', { name: '소리 파형' })).toBeVisible()
  await expect(detailPanel.getByText('반복 재생은 미리 보기에만 적용됩니다.')).toBeVisible()
  await expect(detailPanel.getByRole('button', { name: '에셋', exact: true })).toHaveCount(0)
  const played = await starts()
  await detailPanel.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(starts).toBe(played + 1)
  await detailPanel.getByRole('button', { name: '소리 상세 · 칼 맞는 소리 닫기' }).click()
  await expect(detailPanel).toHaveCount(0)
  // 모든 값 opens in place (Skill-Values.dc.html): its group folds; the checkboxes are in 조건 바꿔 돌리기 under the stage.
  await values.getByRole('button', { name: /^붙인 소리/ }).click()
  await sheet.getByRole('group', { name: '무대 아래 탭' }).getByRole('button', { name: '조건 바꿔 돌리기', exact: true }).click()

  const listen = sheet.getByRole('checkbox', { name: '붙인 소리 듣기', exact: true })
  await expect(listen).not.toBeChecked()
  await expect(sheet.getByRole('checkbox', { name: '합성 타격음', exact: true })).not.toBeChecked()
  const stage = sheet.getByRole('main', { name: '스킬 무대' })
  await stage.getByRole('checkbox', { name: '반복', exact: true }).uncheck()
  await stage.getByRole('button', { name: '처음으로' }).click()
  const before = await starts()
  await listen.check()
  await expect(sheet.getByText('소리 읽는 중', { exact: true })).toHaveCount(0)
  await stage.getByRole('button', { name: '다음 프레임' }).click()
  expect(await starts()).toBe(before)
  await stage.getByRole('button', { name: '처음으로' }).click()
  await stage.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(starts).toBe(before + 1)
  const stopped = await stops()
  await stage.getByRole('button', { name: '일시정지', exact: true }).click()
  await expect.poll(stops).toBe(stopped + 1)
  await stage.getByRole('button', { name: '다음 프레임' }).click()
  expect(await starts()).toBe(before + 1)
  await stage.getByRole('button', { name: '처음으로' }).click()
  await stage.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(starts).toBe(before + 2)
  await menu('에셋').click()
  await expect.poll(stops).toBe(stopped + 2)
})
