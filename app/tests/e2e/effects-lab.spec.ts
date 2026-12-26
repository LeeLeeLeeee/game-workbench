import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_A, DEFAULT_B } from '../../src/renderer/gym/effects'
import type { LabDraft, LabEntry } from '../../src/shared/lab'
import type { AppConfig, AssetManifest } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'

const APP_DIR = join(__dirname, '..', '..')
const SOURCE = join(APP_DIR, '..', 'examples/sprite-lab/assets/characters')
// lava_shaman is left out: it ties slime_lava for the default 피격자 and, coming first, would replace it.
const ASSETS = ['bat_cave', 'slime_lava', 'knight']
const SLIME = (JSON.parse(readFileSync(join(SOURCE, 'slime_lava/asset.json'), 'utf8')) as AssetManifest).displayName ?? 'slime_lava'
const LEGACY = { hitstop: 110, flash: 130, knockback: 24, shake: 6, particles: 18 }
let root = ''
let app: ElectronApplication
let page: Page
const hashes = new Map<string, string>()
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-effects-lab-'))
  const game = join(root, 'game')
  for (const name of ASSETS) {
    const from = join(SOURCE, name)
    const to = join(game, 'assets/characters', name)
    mkdirSync(to, { recursive: true })
    const manifest = JSON.parse(readFileSync(join(from, 'asset.json'), 'utf8')) as AssetManifest
    for (const file of ['asset.json', ...Object.keys(manifest.motions).map((motion) => `${motion}.png`)]) {
      copyFileSync(join(from, file), join(to, file))
      hashes.set(join(to, file), sha(join(to, file)))
    }
  }
  cpSync(join(SOURCE, '..', 'effects'), join(game, 'assets/effects'), { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: 'bat_cave' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await resize(1440, 960)
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

async function resize(width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
  // The display can cap the height a few pixels short (e.g. 957 for 960).
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBeGreaterThan(height - 12)
}

/** Two animation frames: the stage has painted the latest state. */
const painted = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

type Snap = Window & { fxSnap?: Uint8ClampedArray }
async function snap(canvas: Locator): Promise<void> {
  await painted()
  await canvas.evaluate((el: HTMLCanvasElement) => {
    (window as Snap).fxSnap = el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data
  })
}
/** Changed pixels left of the contact point (attacker side) and right of it (target side), ignoring a band around it. */
async function changed(canvas: Locator, band = 6): Promise<{ left: number; right: number; all: number }> {
  await painted()
  return canvas.evaluate((el: HTMLCanvasElement, worldBand: number) => {
    const before = (window as Snap).fxSnap
    const now = el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data
    if (!before || !now) throw new Error('no pixels')
    const ratio = el.width / el.clientWidth
    const contact = Number(el.dataset.contactX) * ratio
    const pad = worldBand * ratio * (el.clientWidth / Number(el.dataset.worldWidth))
    const out = { left: 0, right: 0, all: 0 }
    for (let i = 0; i < now.length; i += 4) {
      if (now[i] === before[i] && now[i + 1] === before[i + 1] && now[i + 2] === before[i + 2]) continue
      const x = (i / 4) % el.width
      out.all++
      if (x < contact - pad) out.left++
      else if (x > contact + pad) out.right++
    }
    return out
  }, band)
}

/** 비교·저장 opens beside the stage. */
async function tab(lab: Locator, name: 'A/B' | '저장'): Promise<void> {
  const side = lab.getByRole('button', { name: '비교·저장', exact: true })
  if (await side.getAttribute('aria-pressed') !== 'true') await side.click()
  await lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
}

const said = (lab: Locator, label: string): Locator => lab.getByRole('button', { name: new RegExp(`^${label} .*눌러서 숫자 치기$`) })
/** A number on the picture or the timeline, typed where it stands. */
async function setNumber(lab: Locator, label: string, value: number): Promise<void> {
  await said(lab, label).focus()
  await page.keyboard.press('Enter')
  await lab.getByRole('textbox', { name: label, exact: true }).fill(String(value))
  await page.keyboard.press('Enter')
  await expect(said(lab, label)).toHaveAccessibleName(new RegExp(`^${label} [+]?${value}\\D`))
}

/** Who stands on the stage is pressed there; its window shows their pictures. */
async function openPop(lab: Locator, name: '공격자' | '피격자' | '이펙트' | '스킬'): Promise<Locator> {
  await lab.getByRole('group', { name: '장면 고르기' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
  return lab.getByRole('dialog')
}
async function pickIn(lab: Locator, role: '공격자' | '피격자', what: '캐릭터' | '동작', name: string): Promise<void> {
  const pop = await openPop(lab, role)
  await pop.getByRole('group', { name: `${role} ${what}` }).getByRole('button', { name, exact: true }).click()
  await expect(pop.getByRole('group', { name: `${role} ${what}` }).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await lab.locator('.fx-stage-bar').click()
  await expect(pop).toHaveCount(0)
}
async function pull(handle: Locator, dx: number, dy = 0): Promise<void> {
  const box = await handle.boundingBox()
  if (!box) throw new Error('no handle')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 })
  await page.mouse.move(x + dx, y + dy, { steps: 3 })
  await page.mouse.up()
}

test('attacker attacks and only the target is hit: before → hit-stop → knockback/trail/sparks → recovery, and a miss', async ({}, testInfo) => {
  await page.evaluate((legacy) => localStorage.setItem('wb-effects:sprite-lab', JSON.stringify(legacy)), LEGACY)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await expect(lab.locator('.fx-stage-bar .fx-cast')).toHaveText(/공격자 동굴 박쥐 attack.*피격자 .+ idle/)
  await expect(lab.getByRole('button', { name: '맞는 컷 5', exact: true })).toBeVisible()
  // The old 5-value profile continues as B.
  await expect(said(lab, '타격 정지 ms')).toContainText('110ms')
  await expect(said(lab, '밀림 px')).toContainText('24px')
  const canvas = lab.getByRole('img', { name: /연출 미리보기/ })
  await expect(canvas).toHaveAttribute('data-contact-x', /\d/)
  await painted()
  const floor = await canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext('2d')!
    const edge = ctx.getImageData(0, 0, 1, el.height).data
    let y = 0
    while (y < el.height && edge[y * 4] !== 43) y++
    while (y < el.height && edge[y * 4] === 43) y++
    if (y === el.height) return null
    const row = ctx.getImageData(0, y, el.width, 1).data
    return [...new Set(Array.from({ length: el.width }, (_, x) => row[x * 4]))]
  })
  expect(floor).toEqual([26])
  const intent = lab.getByRole('group', { name: '선택한 프레임' })
  const frames = lab.getByRole('region', { name: '타임라인' })

  // Before contact: the attacker moves in, nothing hits yet; the trail belongs to the attacker side only.
  await frames.getByRole('button', { name: /^프레임 4로 이동/ }).click()
  await expect(intent).toContainText('준비')
  await expect(intent).toContainText('급강하·입 벌림')
  await expect(intent).not.toContainText('타격 정지')
  await page.screenshot({ path: testInfo.outputPath('1440-1-before.png') })
  await snap(canvas)
  const trailOn = lab.getByRole('group', { name: '기본 이펙트' }).getByRole('button', { name: '이동 잔상', exact: true })
  await trailOn.click()
  await expect(trailOn).toHaveAttribute('aria-pressed', 'false')
  const trail = await changed(canvas)
  expect(trail.left).toBeGreaterThan(50)
  expect(trail.right).toBe(0)
  await trailOn.click()

  // Contact: time stops, the target (not the attacker) flashes.
  await frames.getByRole('button', { name: /^프레임 5로 이동/ }).click()
  await expect(intent).toContainText('타격 정지 중 · 가장 낮은 물기 타격')
  await expect(intent).toContainText('피격자 번쩍임')
  await expect(lab.locator('.fx-readout')).toContainText('정지 0/110ms')
  await page.screenshot({ path: testInfo.outputPath('1440-2-hitstop.png') })
  await snap(canvas)
  await setNumber(lab, '피격 번쩍임 ms', 0)
  const flash = await changed(canvas)
  expect(flash.right).toBeGreaterThan(200)
  expect(flash.left).toBe(0)
  await setNumber(lab, '피격 번쩍임 ms', 130)

  // After the stop: knockback moves the target, sparks fly from the contact.
  await lab.getByRole('button', { name: '다음 프레임', exact: true }).click()
  await expect(intent).toContainText('회복')
  await expect(intent).toContainText('날개 펴 제동')
  await expect(intent).toContainText('피격자 밀림')
  await expect(intent).toContainText('접촉 파편')
  await page.screenshot({ path: testInfo.outputPath('1440-3-after.png') })
  await snap(canvas)
  await setNumber(lab, '밀림 px', 0)
  const knock = await changed(canvas)
  expect(knock.right).toBeGreaterThan(200)
  await setNumber(lab, '밀림 px', 24)
  await snap(canvas)
  const sparksOn = lab.getByRole('group', { name: '기본 이펙트' }).getByRole('button', { name: '접촉 파편', exact: true })
  await sparksOn.click()
  expect((await changed(canvas, 0)).all).toBeGreaterThan(0)
  await sparksOn.click()
  await setNumber(lab, '접촉 파편 개', 18)

  // Recovery: the last frame holds, nothing new hits.
  await frames.getByRole('button', { name: /^프레임 8로 이동/ }).click()
  await expect(intent).toContainText('준비 유지')
  await expect(intent).not.toContainText('타격 정지')
  await page.screenshot({ path: testInfo.outputPath('1440-4-recovery.png') })

  // Paused stage keeps the same pixels.
  await page.clock.install()
  const still = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await page.clock.runFor(200)
  expect(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(still)

  // Play → pause holds the time → resume continues from there.
  await lab.getByRole('button', { name: '0.25×', exact: true }).click()
  await lab.getByRole('button', { name: '처음으로', exact: true }).click()
  const readout = lab.locator('.fx-readout span').last()
  const time = async (): Promise<number> => Number.parseInt((await readout.textContent()) ?? '', 10)
  await lab.getByRole('button', { name: '재생', exact: true }).click()
  await expect.poll(time).toBeGreaterThan(20)
  await lab.getByRole('button', { name: '일시정지', exact: true }).click()
  const paused = await time()
  expect(paused).toBeGreaterThan(20)
  await page.clock.runFor(250)
  expect(await time()).toBe(paused)
  await lab.getByRole('button', { name: '이어서 재생', exact: true }).click()
  await expect.poll(time).toBeGreaterThan(paused)
  await lab.getByRole('button', { name: '일시정지', exact: true }).click()
  expect(await time()).toBeGreaterThan(paused)
  await lab.getByRole('button', { name: '1×', exact: true }).click()

  // Miss: the attack plays, but no stop, flash, knockback or contact effects.
  await lab.getByRole('button', { name: '빗나감', exact: true }).click()
  await frames.getByRole('button', { name: /^프레임 5로 이동/ }).click()
  await expect(intent).toContainText('빗나감: 접촉 없음')
  await expect(intent).not.toContainText('타격 정지')
  await expect(intent).not.toContainText('번쩍임')
  await expect(frames.getByRole('button', { name: /^프레임 5로 이동/ })).toHaveCount(1)
  await expect(frames.locator('.fx-freeze')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('1440-5-miss.png') })
  await lab.getByRole('button', { name: '맞음', exact: true }).click()
})

test('A/B are both editable, keep the paused moment, and an experiment saves and loads from the game folder', async () => {
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  const frames = lab.getByRole('region', { name: '타임라인' })
  const ab = lab.getByRole('group', { name: '보고 고칠 쪽', exact: true })
  await frames.getByRole('button', { name: /^프레임 6로 이동/ }).click()
  await expect(lab.locator('.fx-readout b')).toHaveText('프레임 6')
  await ab.getByRole('button', { name: 'A', exact: true }).click()
  await expect(lab.locator('.fx-readout b')).toHaveText('프레임 6')
  await expect(said(lab, '타격 정지 ms')).toContainText('40ms')
  await setNumber(lab, '타격 정지 ms', 60)
  await tab(lab, 'A/B')
  await expect(lab.locator('.fx-diff')).toContainText('A 60ms')
  await expect(lab.locator('.fx-diff')).toContainText('B 110ms')
  await lab.locator('.fx-stage-bar').click()
  await page.keyboard.press('x')
  await expect(ab.getByRole('button', { name: 'B', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(said(lab, '타격 정지 ms')).toContainText('110ms')
  await expect(lab.locator('.fx-readout b')).toHaveText('프레임 6')

  // The name and memo are in the 저장 tab; 값 저장 is the 화면 머리's 주 버튼. Pressed with the help open, it closes
  // the help to show the 저장 tab, and its result is also at the side panel's top (V2 review P2-3).
  await tab(lab, '저장')
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('묵직한 물기')
  await lab.getByRole('textbox', { name: '실험 메모' }).fill('B는 정지가 길어 물기가 또렷하다')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await lab.getByRole('button', { name: '값 저장', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  await expect(lab.locator('.side-panel-notice')).toContainText('“묵직한 물기” 저장함 · gym/lab')
  const dir = join(root, 'game/gym/lab')
  const files = readdirSync(dir).filter((file) => file.endsWith('.json'))
  expect(files).toHaveLength(1)
  expect(existsSync(join(dir, '.gdignore'))).toBe(true)
  const file = join(dir, files[0])
  const stored: LabEntry = JSON.parse(readFileSync(file, 'utf8'))
  expect(stored).toMatchObject({ version: 1, id: files[0].slice(0, -5), name: '묵직한 물기', B: { hitstop: 110 } })
  // Enter is the 주 버튼 too (V2 review P2-4), not in a field: the empty name is said and the cursor goes to it.
  await lab.getByRole('textbox', { name: '실험 메모' }).press('Enter')
  await expect(lab.locator('.side-panel-notice')).not.toContainText('이름 적기 전')
  await lab.locator('.fx-stage-bar').click()
  await page.keyboard.press('Enter')
  await expect(lab.locator('.fx-problem').filter({ hasText: '이름 적기 전' })).toBeVisible()
  await expect(lab.locator('.side-panel-notice')).toContainText('이름 적기 전')
  await expect(lab.getByRole('textbox', { name: '실험 이름' })).toBeFocused()
  // Typing a name takes the old problem off the top too (V2 re-review P3-4).
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('가벼운 물기')
  await expect(lab.locator('.side-panel-notice')).toHaveCount(0)
  // A write the app cannot make is said alone: no success words, nothing added to the list (V2 re-review P2-1).
  renameSync(dir, dir + '.aside')
  writeFileSync(dir, 'blocks directory creation')
  try {
    await lab.getByRole('button', { name: '값 저장', exact: true }).click()
    await expect(lab.locator('.side-panel-notice')).toContainText(/EEXIST|ENOTDIR/)
    await expect(lab.getByRole('button', { name: '가벼운 물기 불러오기' })).toHaveCount(0)
    await expect(lab.getByRole('textbox', { name: '실험 이름' })).toHaveValue('가벼운 물기')
  } finally {
    rmSync(dir)
    renameSync(dir + '.aside', dir)
  }
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('')
  await setNumber(lab, '타격 정지 ms', 10)
  await lab.getByRole('button', { name: '빗나감', exact: true }).click()
  await tab(lab, '저장')
  await lab.getByRole('button', { name: '묵직한 물기 불러오기' }).click()
  await expect(said(lab, '타격 정지 ms')).toContainText('110ms')
  await expect(lab.getByRole('button', { name: '맞음', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await ab.getByRole('button', { name: 'A', exact: true }).click()
  await expect(said(lab, '타격 정지 ms')).toContainText('60ms')

  // Sound is off until the user turns it on; it is a synthesized placeholder, and failures never break the stage.
  const sound = lab.getByRole('checkbox', { name: '소리 내기' })
  await expect(sound).not.toBeChecked()
  await expect(frames).toContainText('소리 꺼짐')
  await sound.check()
  await expect(frames).toContainText('합성 임시음')
  // What the sound is, is said in "?" (FX-Lab.dc.html moves the sentence there).
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('소리 = 앱 임시 타격음')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await lab.getByRole('button', { name: '소리 듣기', exact: true }).click()
  await expect(lab.getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  await sound.uncheck()

  // Reopen the lab after another window writes an experiment that references a removed motion.
  // 2026-11-15: 자유 실험 opens from the 스킬·이펙트 list; leaving to the list and back keeps them.
  await lab.getByRole('button', { name: '스킬·이펙트', exact: true }).first().click()
  writeFileSync(file, JSON.stringify({ ...stored, attacker: { ...stored.attacker, motion: 'removed_motion' } }))
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  await tab(lab, '저장')
  await lab.getByRole('button', { name: '묵직한 물기 불러오기' }).click()
  const actor = await openPop(lab, '공격자')
  await expect(actor).toContainText('removed_motion 동작이 없어 attack로 재생합니다')
  await expect(actor.getByRole('button', { name: 'removed_motion 동작 만드는 곳 보기' })).toBeVisible()
  await lab.locator('.fx-stage-bar').click()
  for (const [file, hash] of hashes) expect(sha(file)).toBe(hash)
})

test('different-size actors fit without clipping at 1440×960 and 1100×800; reduced motion marks the shake instead of moving', async ({}, testInfo) => {
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  const canvas = lab.getByRole('img', { name: /연출 미리보기/ })
  const frames = lab.getByRole('region', { name: '타임라인' })
  const fits = async (): Promise<void> => {
    // Earlier clicks auto-scroll the app's scroll container (.fx-lab, not the document); judge each size from the top.
    await lab.evaluate((el) => { el.scrollTo(0, 0); document.scrollingElement?.scrollTo(0, 0) })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expect.poll(() => lab.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    // The ms ruler's last label stays inside the time line (no hidden horizontal overflow).
    await expect.poll(() => frames.locator('.fx-tl-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    const stage = await lab.locator('.fx-stage').boundingBox()
    const box = await canvas.boundingBox()
    if (!stage || !box) throw new Error('no stage')
    expect(box.x).toBeGreaterThanOrEqual(stage.x)
    expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width + 0.5)
    expect(box.height).toBeLessThanOrEqual(stage.height + 0.5)
    const scale = await canvas.evaluate((el: HTMLCanvasElement) => el.clientWidth / Number(el.dataset.worldWidth))
    expect(Number.isInteger(scale)).toBe(true)
    await expect(lab.getByRole('button', { name: /^(재생|이어서 재생|일시정지)$/ })).toBeInViewport()
  }
  await frames.getByRole('button', { name: /^프레임 5로 이동/ }).click()
  await fits()
  await resize(1100, 800)
  await fits()
  await page.screenshot({ path: testInfo.outputPath('1100-2-hitstop.png') })
  await lab.evaluate((el) => el.scrollTo(0, 0))
  await frames.getByRole('button', { name: /^프레임 6로 이동/ }).click()
  await page.screenshot({ path: testInfo.outputPath('1100-3-after.png') })

  await pickIn(lab, '공격자', '캐릭터', 'knight')
  await pickIn(lab, '피격자', '캐릭터', '동굴 박쥐')
  // bat_cave has an idle, which a 피격자 starts with (werewolf_sheet started on 기준그림).
  await expect(lab.locator('.fx-stage-bar .fx-cast')).toHaveText(/knight attack.*동굴 박쥐 idle/)
  // bat_cave faces right like the others, so the default mirror already turns it toward the attacker; the toggle flips it.
  await snap(canvas)
  const targetPop = await openPop(lab, '피격자'), facing = targetPop.getByRole('button', { name: '원본 그림이 왼쪽을 봄' })
  await expect(facing).toHaveAttribute('aria-pressed', 'false')
  await expect(targetPop).toContainText('92×72')
  await facing.click()
  expect((await changed(canvas, 0)).all).toBeGreaterThan(200)
  await facing.click()
  await lab.locator('.fx-stage-bar').click()
  // The stage's bar names who stands there and in which motion.
  await expect(lab.locator('.fx-stage-bar .fx-cast')).toContainText('knight')
  await expect(lab.locator('.fx-stage-bar .fx-cast')).toContainText('동굴 박쥐')
  await expect(await openPop(lab, '공격자')).toContainText('80×64')
  await lab.locator('.fx-stage-bar').click()
  // The stage names an asset by its displayName (동굴 박쥐 for bat_cave).
  await expect(canvas).toHaveAttribute('aria-label', /knight.*동굴 박쥐/)
  await fits()
  await page.screenshot({ path: testInfo.outputPath('1100-6-sizes.png') })
  await resize(1440, 960)
  await fits()
  await page.screenshot({ path: testInfo.outputPath('1440-6-sizes.png') })

  await pickIn(lab, '공격자', '캐릭터', '동굴 박쥐')
  await pickIn(lab, '피격자', '캐릭터', SLIME)
  await frames.getByRole('button', { name: /^프레임 5로 이동/ }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await painted()
  const corner = (): Promise<number[]> => canvas.evaluate((el: HTMLCanvasElement) => [...(el.getContext('2d')?.getImageData(0, 0, 1, 1).data ?? [])])
  await expect.poll(corner).toEqual([255, 255, 255, 255])
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(corner).not.toEqual([255, 255, 255, 255])
})

test('a scene an experiment cannot be made from says why over the stage (V2 review P2-2)', async () => {
  // A registered character with no motion yet, picked as the 피격자.
  const empty = join(root, 'game/assets/characters/empty_doll')
  mkdirSync(empty, { recursive: true })
  writeFileSync(join(empty, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '빈 인형', motions: {} }))
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await lab.getByRole('button', { name: '스킬·이펙트', exact: true }).first().click()
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  await pickIn(lab, '피격자', '캐릭터', '빈 인형')
  await lab.getByRole('button', { name: '이 장면으로 에이전트와 다듬기', exact: true }).click()
  await expect(lab.getByRole('alert')).toContainText('캐릭터 읽기 전 · 실험 만들기 안 됨')
  rmSync(empty, { recursive: true, force: true })
})

test('an experiment page before its first request: 요청 is the 주 버튼, off until something is written (V3 lead decision)', async () => {
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  await lab.getByRole('button', { name: '이 장면으로 에이전트와 다듬기', exact: true }).click()
  const sheet = page.getByRole('region', { name: '실험 화면' })
  const ask = sheet.locator('.screen-head').getByRole('button', { name: '요청', exact: true })
  await expect(ask).toBeDisabled()
  await expect(sheet.locator('.screen-head-status')).toContainText('요청 없음 · 다음: 맡길 것 적기')
  const foot = sheet.locator('.side-panel-foot')
  await expect(foot.getByRole('button', { name: '요청', exact: true })).toHaveCount(0)
  await foot.getByRole('textbox').fill('맞는 순간을 더 묵직하게')
  await expect(ask).toBeEnabled()
  await ask.click()
  await expect.poll(() => {
    const dir = join(root, 'game/gym/experiments')
    return existsSync(dir) && readdirSync(dir).some((id) => existsSync(join(dir, id, 'attempts/a1/input.json')))
  }).toBe(true)
  await expect(sheet.locator('.screen-head').getByRole('button', { name: '요청', exact: true })).toHaveCount(0)
})

test('migrates both browser keys, saves two effect placements and sets target defaults', async () => {
  const dir = join(root, 'game/gym/lab')
  const base: LabDraft = {
    name: '이전 실험', memo: '', pick: 'B', A: { ...DEFAULT_A, hitstop: 60 }, B: { ...DEFAULT_B, hitstop: 110 },
    scene: 'hit', attacker: { name: 'bat_cave', motion: 'attack', facesLeft: false }, target: { name: 'slime_lava', motion: 'idle', facesLeft: false },
    hitFrame: 4, seed: 1, savedAt: '2026-11-01T00:00:00.000Z'
  }
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.evaluate((entry) => {
    for (const [prefix, name] of [['wb-effects-lab', '현재 키 실험'], ['wb-effects', '옛 키 실험']]) {
      const key = prefix + ':sprite-lab'
      localStorage.setItem(key, JSON.stringify({ version: 1, A: entry.A, B: entry.B, saved: [{ ...entry, name }] }))
    }
  }, base)
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await expect(lab.getByRole('alert')).toContainText('값 2개를 게임 폴더(gym/lab)로 옮김')
  await tab(lab, '저장')
  await expect(lab.getByRole('button', { name: '현재 키 실험 불러오기' })).toBeVisible()
  await expect(lab.getByRole('button', { name: '옛 키 실험 불러오기' })).toBeVisible()
  await expect(lab.getByRole('listitem').filter({ hasText: '옛 키 실험' })).toContainText('bat_cave attack 맞는 컷 5')
  const browserValues = await page.evaluate(() => ['wb-effects-lab', 'wb-effects'].map((prefix) => JSON.parse(localStorage.getItem(prefix + ':sprite-lab')!)))
  for (const values of browserValues) {
    expect(values).toMatchObject({ A: base.A, B: base.B })
    expect(values).not.toHaveProperty('saved')
  }

  const names = ['sparks-1', 'trail-1'].map((id) => (JSON.parse(readFileSync(join(root, 'game/assets/effects', id, 'effect.json'), 'utf8')) as { name: string }).name)
  for (const name of names) await (await openPop(lab, '이펙트')).getByRole('button', { name, exact: true }).click()
  // The trail is hung on the second cut by key.
  const trail = lab.getByRole('button', { name: `이펙트 2 ${names[1]}`, exact: true })
  await trail.press('ArrowRight')
  await pickIn(lab, '피격자', '캐릭터', SLIME)
  const pop = await openPop(lab, '피격자')
  const saveDefaults = pop.getByRole('button', { name: '이 캐릭터 기본으로 저장' })
  const note = lab.locator('.fx-reaction-note')
  await expect(saveDefaults).toBeDisabled()
  await expect(pop.getByText('저장한 값과 같음', { exact: true })).toBeVisible()
  await expect(note).toHaveText('피격 동작 없음')
  const noteHeight = (await note.boundingBox())?.height
  await lab.locator('.fx-stage-bar').click()
  const death = lab.getByRole('checkbox', { name: '쓰러짐 보기' })
  const loop = lab.getByRole('checkbox', { name: '반복', exact: true })
  await death.check()
  await expect(note).toHaveText('쓰러짐 동작 없음')
  await expect(note).toBeInViewport({ ratio: 1 })
  expect(await note.evaluate((line) => {
    const { left, top, bottom } = line.getBoundingClientRect()
    const timeline = line.closest('.fx-lab-stage')?.querySelector('.sk-under')
    return timeline && bottom <= timeline.getBoundingClientRect().top &&
      [top + 1, bottom - 1].every((y) => document.elementFromPoint(left + 4, y) === line)
  })).toBe(true)
  expect((await note.boundingBox())?.height).toBe(noteHeight)
  await expect(loop).toBeDisabled()
  await expect(loop).not.toBeChecked()
  await expect(lab.getByText('쓰러짐 보기 중에는 반복하지 않음')).toBeVisible()
  await death.uncheck()
  await expect(loop).toBeEnabled()
  await openPop(lab, '피격자')
  await pop.getByRole('group', { name: /^맞을 때/ }).getByRole('button', { name: 'walk' }).click()
  await pop.getByRole('group', { name: '쓰러질 때' }).getByRole('button', { name: 'attack' }).click()
  await expect(note).toHaveText('')
  expect((await note.boundingBox())?.height).toBe(noteHeight)
  await expect(saveDefaults).toBeEnabled()
  await saveDefaults.click()
  await expect(saveDefaults).toBeDisabled()
  await expect(pop.getByText('저장한 값과 같음', { exact: true })).toBeVisible()
  const targetFile = join(root, 'game/assets/characters/slime_lava/asset.json')
  await expect.poll(() => JSON.parse(readFileSync(targetFile, 'utf8'))).toMatchObject({ reactions: { light: 'walk', death: 'attack' } })
  await lab.locator('.fx-stage-bar').click()
  await lab.getByRole('checkbox', { name: '쓰러짐 보기' }).check()
  await lab.getByRole('button', { name: '빗나감', exact: true }).click()
  await expect(lab.getByRole('checkbox', { name: '쓰러짐 보기' })).not.toBeChecked()
  const hitCut = Number((await lab.getByRole('button', { name: /^맞는 컷 \d+$/ }).getAttribute('aria-label'))?.replace(/\D/g, '')) - 1

  await tab(lab, '저장')
  const saveSummary = lab.getByText(/^저장되는 것:/)
  await expect(saveSummary).toContainText('이펙트 목록')
  await expect(saveSummary).toContainText(`맞는 컷 ${hitCut + 1}`)
  await lab.getByRole('textbox', { name: '실험 이름' }).fill('이펙트 두 개')
  await lab.getByRole('button', { name: '값 저장', exact: true }).click()
  await expect(lab.getByRole('button', { name: '이펙트 두 개 불러오기' })).toBeVisible()
  const entries = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as LabEntry)
  expect(entries.find((entry) => entry.name === '이펙트 두 개')?.hitFrame).toBe(hitCut)
  expect(entries.find((entry) => entry.name === '이펙트 두 개')?.effects).toMatchObject([
    { effect: 'sparks-1', at: 'hit' }, { effect: 'trail-1', at: 'frame', frame: 1 }
  ])
  await lab.getByRole('button', { name: '옛 키 실험 불러오기' }).click()
  await expect(lab.locator('.fx-cue, .fx-spot')).toHaveCount(0)
  await tab(lab, '저장')
  await lab.getByRole('button', { name: '이펙트 두 개 불러오기' }).click()
  await expect(lab.locator('.fx-cue')).toHaveCount(2)
})

test('W232: the ends, the ring, the knockback and the contact are pulled, one step back each, and Delete turns an effect off', async () => {
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: '자유 실험', exact: true }).click()
  const kept = (): Promise<Record<string, number | boolean>> => page.evaluate(() => JSON.parse(localStorage.getItem('wb-effects-lab:sprite-lab')!).B)
  await lab.getByRole('group', { name: 'B에 프리셋 적용' }).getByRole('button', { name: '기본', exact: true }).click()
  await expect.poll(kept).toMatchObject({ hitstop: 70, ringSize: 12, knockback: 8, shake: 2, shakeMs: 160, screenFlash: 0 })
  const back = lab.getByRole('button', { name: '되돌리기', exact: true })

  // Kept only when let go, and one step to undo.
  const stop = lab.getByRole('button', { name: /^타격 정지 \d+ms$/ })
  const box = (await stop.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 4 })
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 })
  await expect(stop).not.toHaveAccessibleName('타격 정지 70ms')
  expect((await kept()).hitstop).toBe(70)
  await page.mouse.up()
  await expect.poll(async () => (await kept()).hitstop).toBeGreaterThan(90)
  await back.click()
  await expect.poll(kept).toMatchObject({ hitstop: 70 })

  // Sideways the shake lasts longer, upward it is stronger.
  await pull(lab.getByRole('button', { name: /^흔들림 \d+px, \d+ms$/ }), 40, -24)
  await expect.poll(async () => { const { shake, shakeMs } = await kept(); return Number(shake) === 5 && Number(shakeMs) > 160 }).toBe(true)
  await lab.getByRole('button', { name: /^흔들림 \d+px, \d+ms$/ }).press('Delete')
  await expect.poll(kept).toMatchObject({ shake: 0 })
  await pull(lab.getByRole('button', { name: /^화면 번쩍임 \d+%$/ }), 0, -30)
  await expect.poll(kept).toMatchObject({ screenFlash: 30 })

  // On the picture.
  await pull(lab.locator('[data-knob=ring]'), 0, -30)
  await expect.poll(async () => Number((await kept()).ringSize)).toBeGreaterThan(18)
  await pull(lab.locator('[data-knob=knock]'), 30)
  await expect.poll(async () => Number((await kept()).knockback)).toBeGreaterThan(14)
  await lab.locator('[data-knob=ring]').press('Delete')
  await expect.poll(kept).toMatchObject({ ring: false })
  await expect(lab.locator('[data-knob=ring]')).toHaveCount(0)
  const counts = lab.getByRole('group', { name: '기본 이펙트' })
  await counts.getByRole('button', { name: '충격파 고리', exact: true }).click()
  await counts.getByRole('button', { name: '접촉 파편 늘리기' }).click()
  await expect.poll(kept).toMatchObject({ ring: true, particles: 11 })

  // The hit moves to another cut.
  const contact = lab.getByRole('button', { name: /^맞는 컷 \d+$/ })
  await contact.press('ArrowRight')
  await expect(contact).toHaveAccessibleName('맞는 컷 6')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(contact).toHaveAccessibleName('맞는 컷 5')
})
