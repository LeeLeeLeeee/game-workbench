// 새 에셋 → 자세히 정하기 → 에셋 한 장 (docs/character-maker-architecture.md §6-3) on a temp copy of sprite-lab. No agent runs: the test writes
// status.json as /make would. Joints move through the number fields and the arrow keys (the same domain edit as a 3D drag).
// The editor opens in 옆 view on the assembly pose; 서 있기 / 조립 자세 swap the saved pose.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { TeamRoster } from '../../src/shared/agents'
import { IPC } from '../../src/shared/ipc'
import type { ArtStyleOverrides } from '../../src/shared/maker/artStyles'
import type { CharacterSpecFile, DecisionsFile, ItemSpecFile, ManifestFile, MapSpecFile, MaterialSpecFile, PropSpecFile, SkeletonFile, StatusFile, StepRecord, TilesetSpecFile } from '../../src/shared/maker/files'
import { mapCanvas, type MapOutput } from '../../src/shared/maker/map'
import { materialEdges, type MaterialOutput } from '../../src/shared/maker/material'
import { projectSide } from '../../src/shared/maker/projection'
import { defaultPropPlacement, propCanvas } from '../../src/shared/maker/prop'
import { magnification } from '../../src/shared/maker/requests'
import { newSpec } from '../../src/shared/maker/spec'
import { islandSize, maskAt, tileDimensions, tileEntries, tilesetCanvas, tilesetMasks, tilesetReference, tilesetScale, type TilesetOutput } from '../../src/shared/maker/tileset'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'
import { WEAPON_POSE_ANGLES, WEAPON_POSES } from '../../src/shared/weapon'
import { emptyAseprite } from '../fixtures/aseprite'
import { newManifest, newStatus } from '../unit/fixtures/maker/v3'

const APP_DIR = join(__dirname, '..', '..')
const EXAMPLE = join(APP_DIR, '..', 'examples', 'sprite-lab')
const FIXTURE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'maker', 'goblin_sword')
const CHAR = 'goblin_sword'

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

// The real picture image_gen gets lives in the 확인 tab: read it while another tab is open too.
const sideCanvas = (): Locator => page.getByRole('img', { name: /^옆에서 본 뼈대 그림/, includeHidden: true })
const tab = (name: string): Locator => page.getByRole('group', { name: '오른쪽 칸' }).getByRole('button', { name })
const charDir = (): string => join(game, 'art', 'make', CHAR)
/** 에셋 한 장 (2026-11-25, ux-redesign U2): the review screen whose 화면 머리 says what to do now (상태 한 줄). */
const sheetPage = (): Locator => page.getByRole('region', { name: '에셋 한 장' })
const nextTask = (): Locator => sheetPage().locator('.screen-head-status')
/** 다시 요청 is always at the side panel's foot: "opening" it is putting the cursor in 고칠 점. */
async function openRedo(): Promise<void> {
  await page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox').focus()
}
/** A how-to sentence moved into "?" (U1/U2): open the help, read it, close it. */
async function expectHelp(text: string): Promise<void> {
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText(text)
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
}
/** 에셋 한 장's stage pills (`2 픽셀 그림 · 내 차례`); each opens that stage. */
const stageList = (): Locator => page.getByRole('list', { name: '제작 단계', exact: true })
/** A stage tab's button by its label (`2 픽셀 그림 · 내 차례`); 게임에 들어감 is the last tab, 완성 (2026-11-25). */
const stageButton = (label: string): Locator => label === '완성' || label === '게임에 들어감'
  ? page.getByRole('button', { name: '완성', exact: true })
  : page.getByRole('button', { name: new RegExp(`^\\d+ ${label}(?: ·|$)`) })
const stage = (label: string): Locator => stageList().locator(stageButton(label))
/** The pill's place (data-state): done, current, or later (waiting behind the current stage). */
const stageItem = (label: string): Locator => stageList().getByRole('listitem').filter({ has: stageButton(label) })
/** A design candidate's column (picture, dry run, pick) by its number. */
const candidate = (n: number): Locator => page.locator('.mk-candidate').filter({ has: page.getByRole('img', { name: `후보 ${n}`, exact: true }) })
/** 새 에셋 · 자세히 정하기: the kind's own editor, the whole 기준 form and the game's view and tile size. */
// 2026-11-25 (ux-redesign U2): its toggle stays in the form; the editors open in the side panel (`na-detail-panel`).
const detail = (): Locator => page.locator('section.na-detail, section.na-detail-panel')
/** A stage's 자세히: the steps' pictures, checks and files, folded in the side panel (`부위 자세히`, 2026-11-25). */
const stageDetails = (label: string): Locator => page.getByRole('region', { name: `${label} 자세히`, exact: true })

/** Opens the stage's 자세히 fold in the side panel. */
async function openStageDetails(label: string): Promise<Locator> {
  const fold = page.locator('details.review-fold').filter({ has: page.getByText(`${label} 자세히`, { exact: true }) })
  await fold.locator('summary').click()
  await expect(fold).toHaveAttribute('open', '')
  await expect(stageDetails(label)).toBeVisible()
  return stageDetails(label)
}

/** Folds the stage's 자세히 again. */
async function closeStageDetails(label: string): Promise<void> {
  await page.locator('details.review-fold').filter({ has: page.getByText(`${label} 자세히`, { exact: true }) }).locator('summary').click()
  await expect(stageDetails(label)).toHaveCount(0)
}

/** 에셋 목록, from anywhere in 에셋 (the top menu opens it at the list). */
async function library(): Promise<Locator> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  const list = page.getByRole('main', { name: '에셋 목록' })
  await expect(list).toBeVisible()
  return list
}

/** A made asset from its card: 에셋 한 장 once its request is saved, 새 에셋 (이어서 만들기) while it is a draft. */
async function openMade(char: string): Promise<void> {
  await (await library()).locator(`[data-card="make:${char}"]`).click()
}

/** The common action in the header opens the registered asset's maker page. */
async function openRegisteredForRemake(char: string, map = false): Promise<void> {
  await (await library()).locator(`[data-card="registered:${char}"]`).click()
  if (map) await page.getByRole('tab', { name: '그림', exact: true }).click()
  const sheet = page.getByRole('region', { name: '게임에 넣은 에셋', exact: true })
  const remake = sheet.locator('.screen-head').getByRole('button', { name: map ? '디자인부터 다시 만들기' : '고쳐서 다시 만들기', exact: true })
  if (map) {
    await expect(sheet.getByText('다시 요청하면 방 편집에서 저장한 배치를 이어 씁니다.', { exact: true })).toBeVisible()
    await sheet.getByRole('tab', { name: '효과', exact: true }).click()
    await expect(remake).toHaveCount(0)
    await sheet.getByRole('tab', { name: '그림', exact: true }).click()
  }
  await remake.click()
  await expect(sheetPage()).toBeVisible()
  if (map) await expect(stage('방 콘셉트')).toBeVisible()
}

/** 새 에셋 with 자세히 정하기 unfolded (the game's view and tile size are there), in its own panel over the screen. */
async function newAsset(kind?: string): Promise<Locator> {
  await (await library()).getByRole('button', { name: '새 에셋', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await expect(form.getByRole('heading', { name: '새 에셋', exact: true })).toBeVisible()
  if (kind) await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: kind, exact: true }).click()
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '자세히 정하기', exact: true })).toBeVisible()
  return form
}

/**
 * 자세히 정하기 opens in 새 에셋's side panel over 진행 순서 (2026-11-25): its 닫기 folds it, as the toggle does, before
 * 진행 순서 is read. Nothing to do when it is folded already.
 */
async function foldDetail(): Promise<void> {
  const close = detail().getByRole('button', { name: /^(자세히 정하기|뼈대 편집) 닫기$/ })
  if (await close.count() === 0) return
  await close.click()
  await expect(detail().getByRole('button', { name: '자세히 정하기', exact: true })).toHaveAttribute('aria-expanded', 'false')
}

/** 요청문's panel floats over the form and 자세히 정하기's toggle: 요청문 닫기 closes it, then 자세히 정하기 opens again. */
async function closeRequestPreview(): Promise<void> {
  await page.getByRole('button', { name: '요청문 닫기', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '에이전트에게 보낼 요청문', exact: true })).toHaveCount(0)
}

async function openPalette(): Promise<void> {
  await foldDetail()
  const toggle = page.getByRole('group', { name: '그림체와 색', exact: true }).getByRole('button', { name: /(?:팔레트 없음|\d+색) · 바꾸기$/ })
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
}

/** 새 에셋's own choices: kind, name and what it is. */
async function describeAsset(kind: string, name: string, description: string): Promise<Locator> {
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: kind, exact: true }).click()
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill(name)
  await form.getByRole('textbox', { name: '파일 ID', exact: true }).fill(name)
  await form.getByRole('textbox', { name: '설명', exact: true }).fill(description)
  return form
}

/** 초안으로 저장하고 자세히 정하기: the asset is made (작성 중) and its editors open under 자세히 정하기. */
async function saveDraft(name: string): Promise<void> {
  // 자세히 정하기 may be folded (to read 진행 순서 under it): opened again first.
  const toggle = page.locator('section.na-detail > .na-link')
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  await detail().getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true }).click()
  await expect(page.getByRole('heading', { name: `${name} · 이어서 만들기`, exact: true })).toBeVisible()
}

/** 에이전트에게 보낼 요청문 보기: the requests built from the saved 기준 (요청문 목록), in their own panel. */
async function showRequests(): Promise<void> {
  await foldDetail()
  await page.getByRole('button', { name: '요청문 보기', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '에이전트에게 보낼 요청문', exact: true }).getByRole('region', { name: '요청문 목록', exact: true })).toBeVisible()
}

/** 만들기 시작 saves the request (no agent runs here: agents are off) and opens the asset's page. */
async function startMaking(): Promise<void> {
  await foldDetail()
  await page.getByRole('main', { name: '새 에셋' }).getByRole('button', { name: '만들기 시작', exact: true }).click()
  await expect(sheetPage()).toBeVisible()
}

/**
 * 2026-11-14: the last confirm is 확정하고 게임에 넣기. status.py prepare records it (no agent session) and the asset is
 * registered. The test takes the registered copy out again and reopens the made asset, so later steps see the fixture.
 */
async function confirmIntoGame(char: string, confirmLabel = '확정하고 게임에 넣기', assetRole?: 'prop'): Promise<void> {
  await expectEnterKeepsReview(join(game, 'art', 'make', char), confirmLabel)
  await page.getByRole('button', { name: confirmLabel, exact: true }).click()
  if (assetRole) await chooseRegistrationRole(assetRole)
  await takeOutOfGame(char)
}

async function chooseRegistrationRole(role: 'enemy' | 'item' | 'prop'): Promise<void> {
  const dialog = page.getByRole('dialog', { name: '에셋 역할 고르기' })
  await dialog.getByRole('combobox').selectOption(role)
  await dialog.getByRole('button', { name: '게임에 넣기', exact: true }).click()
}

async function expectEnterKeepsReview(dir: string, confirmLabel = '확정하고 게임에 넣기'): Promise<void> {
  const decisions = join(dir, 'decisions.json')
  const before = readFileSync(decisions, 'utf8')
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: confirmLabel, exact: true })).toBeEnabled()
  expect(readFileSync(decisions, 'utf8')).toBe(before)
}

async function takeOutOfGame(char: string, map = false): Promise<void> {
  const registered = join(game, 'assets', 'characters', char)
  await expect.poll(() => existsSync(registered)).toBe(true)
  await openRegisteredForRemake(char, map)
  rmSync(registered, { recursive: true, force: true })
  const cards = (await library()).locator(`[data-card="make:${char}"]`)
  await expect(cards).toHaveCount(1)
  await cards.click()
}

/** The asset's page from its card, with what its kind fixed (아이템 · 24px). */
async function expectAssetPage(name: string, text: string): Promise<void> {
  await openMade(name)
  await expect(sheetPage().locator('.screen-head')).toContainText(text)
}

function writeProgress(status: StatusFile, count: number): void {
  writeManifest(JSON.parse(readFileSync(join(FIXTURE, 'requests', 'manifest.json'), 'utf8')) as ManifestFile)
  const decisions = JSON.parse(readFileSync(join(FIXTURE, 'decisions.json'), 'utf8')) as DecisionsFile
  writeFileSync(join(charDir(), 'decisions.json'), JSON.stringify({ ...decisions, decisions: decisions.decisions.slice(0, count) }, null, 2))
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(status, null, 2))
}

function writeManifest(manifest: ManifestFile): string {
  const specSha256 = createHash('sha256').update(readFileSync(join(charDir(), 'spec.json'))).digest('hex')
  const bytes = JSON.stringify({ ...manifest, specSha256 }, null, 2)
  writeFileSync(join(charDir(), 'requests', 'manifest.json'), bytes)
  return createHash('sha256').update(bytes).digest('hex')
}

function writeNewProgress(step: '05-joints' | '06-parts', severity: 'warning' | 'fail' = 'warning', options?: { weaponAdjacentSuspects?: boolean; jointReview?: string }): SkeletonFile {
  const skeleton = JSON.parse(readFileSync(join(charDir(), 'skeleton.json'), 'utf8')) as SkeletonFile
  const [width, height] = skeleton.canvas
  const png = new PNG({ width, height })
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = (y * width + x) * 4
      png.data.set([82, 150, 77, 255], at)
    }
  }
  const base = PNG.sync.write(png)
  for (const folder of ['04-touch', '05-joints/review', '06-parts/review', '06-parts/layers', '06-parts/parts']) mkdirSync(join(charDir(), folder), { recursive: true })
  writeFileSync(join(charDir(), '04-touch/base.png'), base)
  cpSync(join(EXAMPLE, 'art/make/mouse/04-touch/base.aseprite'), join(charDir(), '04-touch/base.aseprite'))
  // Reuse the layered export from a completed 06-parts step without launching Aseprite in the test.
  if (step === '06-parts') {
    const aseprite = join(charDir(), `06-parts/${CHAR}.aseprite`)
    cpSync(join(EXAMPLE, 'art/make/mouse/06-parts/mouse.aseprite'), aseprite)
    const sha256 = createHash('sha256').update(readFileSync(aseprite)).digest('hex')
    writeFileSync(join(charDir(), '06-parts/aseprite-sha256.json'), JSON.stringify({ sha256 }))
  }
  writeFileSync(join(charDir(), '05-joints/fit.json'), JSON.stringify({
    pivots: Object.fromEntries(skeleton.bones.map((b) => [b.name, b.pivot])),
    ends: Object.fromEntries(Object.entries(skeleton.ik).map(([name, ik]) => [name, ik.end])), tips: {}
  }))
  const names = skeleton.slots.flatMap((s) => s.part === null ? [] : [s.part])
  const bands = [...names]
  if (options?.weaponAdjacentSuspects) {
    const weapon = bands.indexOf('weapon')
    bands[weapon] = bands[1]
    bands[1] = 'weapon'
  }
  writeFileSync(join(charDir(), '06-parts/rig.json'), JSON.stringify({ canvas: skeleton.canvas, bones: skeleton.bones, slots: skeleton.slots, symbols: { '.': null, G: '#52964d' } }))
  // Overlapping bands include hidden fill, while their visible composite stays identical to the base picture.
  bands.forEach((name, i) => {
    const layer = new PNG({ width, height })
    const left = Math.max(1, Math.floor(i * (width - 2) / names.length))
    const right = Math.min(width - 1, Math.ceil((i + 1) * (width - 2) / names.length) + 1)
    for (let y = 1; y < height - 1; y++) for (let x = left; x < right; x++) layer.data.set([82, 150, 77, 255], (y * width + x) * 4)
    writeFileSync(join(charDir(), `06-parts/layers/${name}.png`), PNG.sync.write(layer))
    writeFileSync(join(charDir(), `06-parts/parts/${name}.json`), JSON.stringify({ at: [left, 1], rows: Array.from({ length: height - 2 }, () => 'G'.repeat(right - left)) }))
  })
  const adjacentX = Math.floor((width - 2) / names.length) - 1
  const suspectCells = options?.weaponAdjacentSuspects ? [[adjacentX, 4], [adjacentX, 5]] : [[3, 4], [4, 4]]
  const joint = skeleton.bones.find((b) => b.name === 'arm_near_lo')!
  const checks = [
    { id: 'crumbs', ok: true, detail: '무기를 숨겼을 때 팔에 부스러기가 없습니다.', clusters: [] },
    { id: 'joints', ok: severity !== 'fail', severity, angle: 15, detail: severity === 'fail' ? '연결 실패 1개' : '연결 주의 1개', joints: [{ joint: joint.name, part: 'arm_near_lo', parent: 'arm_near_up', pivot: joint.pivot, ok: severity !== 'fail', severity, gap: 2, detached: 0, poses: [{ angle: -15, gap: 2, detached: 0 }, { angle: 15, gap: 1, detached: 0 }] }] },
    { id: 'misassigned', ok: false, detail: '잘못 배정한 것 같은 칸이 있습니다.', parts: { [names[0]]: 2 }, suspects: [{ part: names[0], suggestedPart: 'weapon', material: 'steel', cells: suspectCells }] }
  ]
  writeFileSync(join(charDir(), '06-parts/checks.json'), JSON.stringify(checks))
  for (const file of ['06-parts/recompose.png', '06-parts/review/parts-sheet.png', '06-parts/review/order.png', '06-parts/review/motion-arm_near_lo.png']) writeFileSync(join(charDir(), file), base)
  const status = newStatus(step)
  status.updatedAt = new Date().toISOString()
  status.manifestSha256 = writeManifest(newManifest())
  status.steps['04-touch'].outputs = [{ file: '04-touch/base.png', label: '픽셀 그림' }]
  status.steps['05-joints'].outputs = [{ file: '05-joints/fit.json', label: '관절 위치' }]
  status.steps['05-joints'].checks = [
    { id: 'bounds', ok: true, detail: '모든 관절이 그림 안에 있습니다.' },
    { id: 'review', ok: true, detail: options?.jointReview ?? '머리와 손목, 발목이 그림에 맞고 무기 끝이 빠지지 않았습니다.' }
  ]
  if (step === '06-parts') status.steps[step].outputs = [
    { file: '06-parts/recompose.png', label: '합친 그림' },
    { file: '06-parts/review/parts-sheet.png', label: '부위 하나씩' },
    { file: '06-parts/review/order.png', label: '겹침 순서' },
    { file: `06-parts/${CHAR}.aseprite`, label: 'Aseprite 파일' },
    { file: '06-parts/rig.json', label: '부위 정보' }
  ]
  if (step === '06-parts') status.steps[step].checks = [
    { id: 'recompose', ok: true, detail: '합친 그림과 기준 그림이 같습니다.' },
    ...checks,
    { id: 'review', ok: true, detail: '가려진 곳을 채웠고 서 있는 자세에서도 부위가 잘 이어집니다.' }
  ]
  writeFileSync(join(charDir(), 'decisions.json'), JSON.stringify({ version: 1, char: CHAR, decisions: [] }))
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(status))
  return skeleton
}

async function expectNoPageScroll(): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
  await expect.poll(() => page.evaluate(() => {
    const g = globalThis as unknown as { document: { documentElement: { scrollHeight: number } }; innerHeight: number }
    return g.document.documentElement.scrollHeight - g.innerHeight
  })).toBeLessThanOrEqual(0)
}

async function expectPropHandlesFit(output: Locator, count = 5): Promise<void> {
  const stage = output.locator('.mk-img-stage')
  const handles = output.locator('svg').getByRole('button')
  await expect(handles).toHaveCount(count)
  // ResizeObserver changes fit and scroll anchoring together; compare one settled layout.
  await expect.poll(() => handles.evaluateAll((elements) => elements.flatMap((handle) => {
    const bounds = handle.closest('.mk-img-stage')!.getBoundingClientRect()
    const box = handle.getBoundingClientRect()
    const fits = box.x >= bounds.x && box.y >= bounds.y && box.right <= bounds.right && box.bottom <= bounds.bottom
    const sized = Math.abs(box.width - 12) <= 1.5 && Math.abs(box.height - 12) <= 1.5
    return fits && sized ? [] : [{ handle: handle.getAttribute('aria-label'), fits, sized }]
  }))).toEqual([])
  const overflow = await stage.evaluate((el) => {
    const box = el as unknown as { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number }
    return [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight]
  })
  expect(overflow[0]).toBeLessThanOrEqual(0)
  expect(overflow[1]).toBeLessThanOrEqual(0)
}

/**
 * The decision fits one window: 에셋 한 장 scrolls as one page, so with its title and stage pills scrolled away (지금 상태
 * at the top) the picture and the action are both fully in view, and the window itself never scrolls.
 */
async function expectCompactReview(picture: Locator, action: string, afterScroll?: () => Promise<void>): Promise<void> {
  await expectNoPageScroll()
  await nextTask().evaluate((el) => el.scrollIntoView({ block: 'start' }))
  if (afterScroll) await afterScroll()
  await expect(picture).toBeVisible()
  const viewport = await page.evaluate(() => {
    const g = globalThis as unknown as { document: { documentElement: { scrollHeight: number } }; innerHeight: number }
    return { height: g.innerHeight, scrollHeight: g.document.documentElement.scrollHeight }
  })
  const pictureBox = await picture.boundingBox()
  const button = page.getByRole('button', { name: action, exact: true })
  if (action === '확정하고 게임에 넣기') await expect(button).toHaveText('확정하고 게임에 넣기')
  const actionBox = await button.boundingBox()
  expect(pictureBox).not.toBeNull()
  expect(actionBox).not.toBeNull()
  expect(pictureBox!.y).toBeGreaterThanOrEqual(0)
  expect(actionBox!.y).toBeGreaterThanOrEqual(0)
  expect(pictureBox!.y + pictureBox!.height).toBeLessThanOrEqual(viewport.height)
  expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(viewport.height)
  expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.height)
  // The checks are read in the 읽는 줄 under the picture (2026-11-25), the notes in the side panel: both are there.
  const read = page.locator('.review-screen .read-bar')
  expect((await read.boundingBox())?.height ?? 0).toBeGreaterThan(0)
  // Really seen (U2 re-review P3): an ancestor's display: none or visibility: hidden fails it too, and notes with words
  // in them take room on the screen (a stage with none leaves the box empty).
  const notes = page.locator('.review-side .mk-review-notes')
  await expect(notes).toBeAttached()
  expect(await notes.evaluate((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))).toBe(true)
  if ((await notes.innerText()).trim() !== '') {
    await expect(notes).toBeVisible()
    expect((await notes.boundingBox())?.height ?? 0).toBeGreaterThan(0)
  }
  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  if (await views.count() === 0) return
  const widths = await views.evaluate((el) => {
    const box = el as unknown as { clientWidth: number; scrollWidth: number }
    return [box.clientWidth, box.scrollWidth]
  })
  expect(widths[1]).toBeLessThanOrEqual(widths[0])
  const switcherBox = (await views.boundingBox())!
  await expect(views.getByRole('combobox')).toHaveCount(0)
  for (const control of await views.getByRole('button').all()) {
    const box = (await control.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(switcherBox.x)
    expect(box.x + box.width).toBeLessThanOrEqual(switcherBox.x + switcherBox.width + 1)
  }
  await expectViewBarOnTop()
}

/**
 * The 보기 줄 is one line (U2 review): each of its buttons is what lies under its own middle, not the stage or the 화면 머리.
 * Polled: right after a resize the window has its new width a moment before the screen redraws for it (at 1100 the
 * 바탕 buttons move from the 보기 줄 to the 읽는 줄 on the next render), and only the drawn screen counts.
 */
async function expectViewBarOnTop(): Promise<void> {
  await expect.poll(() => page.locator('.view-bar').evaluate((bar) => [...bar.querySelectorAll('button')].filter((button) => {
    const box = button.getBoundingClientRect()
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return top === null || !button.contains(top)
  }).map((button) => button.textContent))).toEqual([])
}

async function expectDecisionLayout(afterScroll?: () => Promise<void>): Promise<void> {
  await expect(page.getByRole('region', { name: '에이전트 실행', exact: true })).toBeVisible()
  await expectCompactReview(page.locator('.mk-result .mk-picture'), '실행', afterScroll)
}

async function expectRequestDetailsLayout(): Promise<void> {
  const details = page.locator('.mk-request-preview > .panel:not(.mk-run) > details')
  await expect(details).toHaveCount(1)
  await details.locator('summary').click()
  await expect(details.locator('pre')).toBeVisible()
  await expectNoPageScroll()
  await details.evaluate((el) => {
    const box = el as unknown as { scrollTop: number; scrollHeight: number }
    box.scrollTop = box.scrollHeight
  })
  await expectNoPageScroll()
  await details.locator('summary').click()
}

const progressFixture = (name: string): StatusFile => ({
  ...JSON.parse(readFileSync(join(FIXTURE, `status.${name}.json`), 'utf8')) as StatusFile,
  updatedAt: new Date().toISOString()
})

async function sidePixels(): Promise<string> {
  // tests/ compile without the DOM lib: the element is a <canvas>, typed only by the one method used.
  return sideCanvas().evaluate((canvas) => (canvas as unknown as { toDataURL(): string }).toDataURL())
}

/** The canvas size [w, h] from the side picture's label ("… 캔버스 72×64, 바닥 …"). */
async function sideSize(): Promise<number[]> {
  const label = (await sideCanvas().getAttribute('aria-label')) ?? ''
  const m = /캔버스 (\d+)×(\d+)/.exec(label)
  return m ? [Number(m[1]), Number(m[2])] : []
}

interface SavedSpec {
  skeleton: { bones: { name: string; tail: number[] }[]; pose: Record<string, number[]> }
  criteria: { grid: { cols: number; rows: number }; palette: { file: string | null; colors: string[] }; light: string; description: string; artStyle?: string | null; artStyleOverrides?: ArtStyleOverrides; mustKeep: { text: string; color: string | null }[] }
}
const savedSpec = (char = CHAR): SavedSpec => JSON.parse(readFileSync(join(game, 'art', 'make', char, 'spec.json'), 'utf8')) as SavedSpec

/** arm_near_lo's tail x in the saved spec.json. */
const savedTailX = (): number | undefined => savedSpec().skeleton.bones.find((b) => b.name === 'arm_near_lo')?.tail[0]
const savedPose = (): Record<string, number[]> => savedSpec().skeleton.pose
const savedBones = (): string[] => savedSpec().skeleton.bones.map((b) => b.name)

async function launchMaker(): Promise<void> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: join(root, 'userData') } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-maker-'))
  game = join(root, 'sprite-lab')
  cpSync(EXAMPLE, game, { recursive: true, filter: (p) => !p.startsWith(join(EXAMPLE, '.godot')) })
  // The example game may carry the user's own view choice: start from a game that never set one (the side view).
  rmSync(join(game, 'art', 'make', '_game.json'), { force: true })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }],
    godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))

  await launchMaker()
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('뼈대: 소인 → moving a joint changes the side picture, 키 grows its canvas, the 3D screen and its 앞·옆·뒤 previews are there', async () => {
  const form = await newAsset('프롭')
  // 새 에셋 › 자세히 정하기: the game's view (one for all its assets) and its tile size.
  const cameras = page.getByRole('radiogroup', { name: '이 게임의 시점' })
  await expect(cameras.getByRole('radio', { name: /^옆모습/ })).toBeChecked()
  await cameras.getByRole('radio', { name: /^쿼터뷰/ }).check()
  await expect.poll(() => (existsSync(join(game, 'art', 'make', '_game.json')) ? JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8')).view : null)).toBe('quarter')
  await expect(cameras.getByRole('radio', { name: /^쿼터뷰/ })).toBeChecked()
  await cameras.getByRole('radio', { name: /^옆모습/ }).check()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8')).view).toBe('side')
  expect(JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8'))).not.toHaveProperty('tileSize')
  // A tile size outside 8–64 is explained and never saved: the tile kinds are never made with it.
  const tileSize = page.getByLabel('한 칸 크기 (px)', { exact: true })
  await tileSize.fill('0')
  await expect(page.getByText('한 칸 크기는 8–64px 정수로 정하세요. 타일을 쓰는 에셋은 이 값이 맞아야 만들 수 있습니다.', { exact: true })).toBeVisible()
  await tileSize.blur()
  await cameras.getByRole('radio', { name: /^옆모습/ }).focus()
  expect(JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8'))).not.toHaveProperty('tileSize')
  // …and a tiled asset cannot start, be saved as a draft or show its requests until it is fixed.
  await describeAsset('프롭', 'crate', 'A wooden crate')
  // 2026-11-25 (ux-redesign U2): what turns 만들기 시작 on is the 상태 한 줄 (다음 · …), not a line beside it.
  const tileHint = form.locator('.screen-head-status', { hasText: '한 칸 크기를 8–64px로 고치기' })
  await expect(tileHint).toBeVisible()
  await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeDisabled()
  await expect(form.getByRole('button', { name: '요청문 보기', exact: true })).toBeDisabled()
  await expect(detail().getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true })).toBeDisabled()
  await tileSize.fill('16')
  await expect(tileHint).toHaveCount(0)
  await expect(form.getByRole('button', { name: '요청문 보기', exact: true })).toBeEnabled()
  await describeAsset('캐릭터', CHAR, 'Goblin swordsman with a rusty sword')
  await form.getByRole('group', { name: '몸의 뼈대' }).getByRole('button', { name: /소인/ }).click()
  // A new character ends at its pixel picture (디자인, 픽셀 그림); 부위로 움직일 캐릭터 adds 관절 and 부위. This one moves by parts.
  const moving = form.getByRole('checkbox', { name: '팔다리를 따로 움직일 캐릭터 (관절·부위까지 만들기)', exact: true })
  // 자세히 정하기 opens over 진행 순서 in the side panel (2026-11-25): folded to read it.
  await foldDetail()
  const order = form.getByRole('complementary', { name: '진행 순서' })
  await expect(moving).not.toBeChecked()
  await expect(order.getByRole('listitem')).toHaveCount(2)
  await expect(order).toContainText('내가 할 일 2번')
  await moving.check()
  await expect(order.getByRole('listitem')).toHaveCount(4)
  await expect(order).toContainText('내가 할 일 4번')
  // 그림체 starts from the game's last asset: this one starts with none (기준 picks one later).
  const style = form.getByRole('group', { name: '그림체와 색' })
  await style.getByRole('button').first().click()
  await style.getByRole('radio', { name: '그림체 지정 안 함', exact: true }).check()
  await saveDraft(CHAR)

  // One 3D screen that edits (starts at 3/4), and 앞 / 옆 / 뒤 2D previews beside it, top to bottom; 옆 is image_gen's view.
  const stage3d = page.getByRole('region', { name: '3D 뼈대' })
  await expect(stage3d.locator('canvas')).toHaveCount(4)
  for (const canvas of await stage3d.locator('canvas').all()) await expect(canvas).toBeVisible()
  await expect(stage3d).not.toContainText('열 수 없습니다')
  // One WebGL renderer draws all four and each copies its picture (WP-3.1): bones show, not only the dark stage and grid.
  for (const canvas of await stage3d.locator('canvas').all()) {
    await expect.poll(() => canvas.evaluate((el) => {
      if (!(el instanceof HTMLCanvasElement)) return 0
      const image = el.getContext('2d')?.getImageData(0, 0, el.width, el.height)
      if (image === undefined) return 0
      let lit = 0
      for (let at = 0; at < image.data.length; at += 4) if (Math.max(image.data[at], image.data[at + 1], image.data[at + 2]) > 0x60) lit++
      return lit
    })).toBeGreaterThan(50)
  }
  const screen3d = page.getByRole('application')
  await expect(screen3d).toHaveCount(1)
  await expect(screen3d).toHaveAccessibleName(/^3D 뼈대, 비스듬히 보기/)
  const previews = page.getByRole('group', { name: '2D 미리보기' }).getByRole('img')
  await expect(previews).toHaveCount(3)
  for (const [i, name] of [/^앞에서 본 미리보기$/, /^옆에서 본 미리보기, /, /^뒤에서 본 미리보기$/].entries()) await expect(previews.nth(i)).toHaveAccessibleName(name)
  // Turning by hand lets go of 3/4, the 3/4 button brings it back.
  const views = page.getByRole('group', { name: '보는 방향' })
  await expect(views.getByRole('button', { name: '비스듬히' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: '화면 돌리기와 맞추기' }).getByRole('button', { name: '오른쪽으로 돌리기' }).click()
  await expect(views.getByRole('button', { name: '자유' })).toHaveAttribute('aria-pressed', 'true')
  await views.getByRole('button', { name: '비스듬히' }).click()
  await expect(views.getByRole('button', { name: '비스듬히' })).toHaveAttribute('aria-pressed', 'true')
  // Start at the height control; the bone list stays above the tabs.
  await expect(tab('체형')).toHaveAttribute('aria-pressed', 'true')
  const tree = page.getByRole('region', { name: '뼈 목록' })
  await expect(tree).toBeVisible()
  // At 1440×960 the window does not scroll (새 에셋 scrolls inside), also with a disabled button's reason above the panes.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
  const scrolls = (): Promise<boolean> =>
    page.evaluate(() => {
      // tests/ compile without the DOM lib: the page's two heights, typed only as far as used.
      const g = globalThis as unknown as { document: { documentElement: { scrollHeight: number } }; innerHeight: number }
      return g.document.documentElement.scrollHeight > g.innerHeight
    })
  await expect.poll(scrolls).toBe(false)
  // [3D] | [앞 / 옆 / 뒤 in a column], and the 3D screen's two button groups do not overlap.
  const box = async (l: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
    const b = await l.boundingBox()
    if (b === null) throw new Error('no box')
    return b
  }
  const main = await box(screen3d)
  const shown = [await box(previews.nth(0)), await box(previews.nth(1)), await box(previews.nth(2))]
  for (const b of shown) expect(b.x).toBeGreaterThanOrEqual(main.x + main.width)
  expect(shown[1].y).toBeGreaterThan(shown[0].y)
  expect(shown[2].y).toBeGreaterThan(shown[1].y)
  expect(new Set(shown.map((b) => Math.round(b.x))).size).toBe(1)
  const a = await box(views)
  const n = await box(page.getByRole('group', { name: '화면 돌리기와 맞추기' }))
  expect(a.x + a.width <= n.x || n.x + n.width <= a.x || a.y + a.height <= n.y || n.y + n.height <= a.y).toBe(true)
  // A preview only looks: dragging across it changes nothing.
  const before3d = JSON.stringify(savedSpec().skeleton)
  const name3d = await screen3d.getAttribute('aria-label')
  const side = shown[1]
  await page.mouse.move(side.x + side.width / 2, side.y + side.height / 2)
  await page.mouse.down()
  await page.mouse.move(side.x + side.width / 2 + 30, side.y + side.height / 2 + 20, { steps: 5 })
  await page.mouse.up()
  expect(JSON.stringify(savedSpec().skeleton)).toBe(before3d)
  await expect(screen3d).toHaveAttribute('aria-label', name3d ?? '')
  // …but pressing it turns the 3D screen to its side (비스듬히 brings 3/4 back for the steps below).
  await previews.nth(1).click()
  await expect(screen3d).toHaveAccessibleName(/^3D 뼈대, 옆 보기/)
  await expect(views.getByRole('button', { name: '옆' })).toHaveAttribute('aria-pressed', 'true')
  await views.getByRole('button', { name: '비스듬히' }).click()
  await expect(screen3d).toHaveAttribute('aria-label', name3d ?? '')
  // A long message in the note row does not make the page scroll either (the row is measured).
  // 이름 is folded under 더 보기 with the other fields changed now and then (2026-11-22).
  await tab('선택한 뼈').click()
  await page.locator('.mk-tab-panel:not([hidden]) .mk-more > summary').click()
  const name = page.locator('.mk-num').getByLabel('이름 (영문 · 파일에 쓰는 이름)', { exact: true })
  await name.fill('bad name '.repeat(40))
  await name.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'bad name bad name' })).toBeVisible()
  await expect.poll(scrolls).toBe(false)
  // The real picture image_gen gets is in 확인.
  await tab('고칠 것').click()
  await expect(sideCanvas()).toBeVisible()
  await tab('선택한 뼈').click()

  // The sword in the description adds a weapon bone. It can still be removed, restored, and attached by hand.
  expect(savedBones()).toContain('weapon')
  const tools = page.getByRole('toolbar', { name: '뼈대 도구' })
  const moreTools = tools.locator('.mk-advanced-tools')
  await expect(moreTools).not.toHaveAttribute('open', '')
  await moreTools.locator('summary').click()
  await tools.getByRole('button', { name: '무기 떼기' }).click()
  await expect.poll(savedBones).not.toContain('weapon')
  await expect(tools).toContainText('무기 뼈가 없어 ‘sword’ 그림이 팔 부위에 섞입니다.')
  await tools.getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(savedBones).toContain('weapon')
  await tools.getByRole('button', { name: '무기 떼기' }).click()
  await tools.getByRole('button', { name: '무기 붙이기', exact: true }).last().click()
  await expect.poll(savedBones).toContain('weapon')
  await expect(tools.getByRole('button', { name: '무기 떼기' })).toBeVisible()

  await tree.getByRole('button', { name: /(^| )arm_near_lo$/ }).click()
  await tab('선택한 뼈').click()
  await page.getByRole('group', { name: '고칠 관절' }).getByRole('button', { name: '뼈 끝' }).click()
  const x = page.getByLabel('앞 x', { exact: true })
  const before = await sidePixels()
  const to = Number(await x.inputValue()) + 6
  await x.fill(String(to))
  await x.press('Enter')
  await expect.poll(sidePixels).not.toBe(before)
  await expect.poll(savedTailX).toBe(to)
  // The arrow keys move the picked joint 1px along the screen (옆 보기: → is forward).
  await views.getByRole('button', { name: '옆' }).click()
  await screen3d.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(savedTailX).toBe(to + 1)

  // A foot below the ground: 닫기 stays on, with how many are left to fix beside it; the page still does not scroll.
  await tree.getByRole('button', { name: /(^| )foot_near$/ }).click()
  await tab('선택한 뼈').click()
  const y = page.getByLabel('위 y', { exact: true })
  const footY = await y.inputValue()
  await y.fill('-20')
  await y.press('Enter')
  // 고칠 것 stays in sight above the tools, with how many.
  const toFix = page.getByRole('status', { name: '고칠 것' }).getByRole('button', { name: /^고칠 것 \d+개$/ })
  await expect(toFix).toBeVisible()
  await expect.poll(scrolls).toBe(false)
  await page.getByRole('toolbar', { name: '뼈대 도구' }).getByRole('button', { name: '되돌리기' }).click()
  await expect(toFix).toBeHidden()
  await expect(y).toHaveValue(footY)

  const [w, h] = await sideSize()
  await tab('체형').click()
  const height = page.getByLabel('키 px', { exact: true })
  await height.fill(String(Number(await height.inputValue()) + 16))
  await height.press('Enter')
  await expect.poll(async () => (await sideSize())[0]).toBeGreaterThan(w)
  expect((await sideSize())[1]).toBeGreaterThan(h)
})

test('자세: a new skeleton starts in the assembly pose, the menu changes it, 내 자세 saves one and brings it back', async () => {
  const assembly = savedPose()
  expect(Object.keys(assembly)).toEqual(expect.arrayContaining(['arm_near_up', 'arm_far_up', 'leg_near_up', 'leg_far_up', 'weapon']))
  const advanced = page.locator('.mk-advanced-tools')
  if (await advanced.getAttribute('open') === null) await advanced.locator('summary').click()
  await page.getByRole('group', { name: '편집 방식' }).getByRole('button', { name: '자세 잡기' }).click()
  const menu = page.getByRole('combobox', { name: '자세 고르기' })
  await expect(menu).toHaveValue('preset:assembly')
  const spread = await sidePixels()

  await menu.selectOption({ label: '서 있기' })
  await expect.poll(savedPose).toEqual({})
  await expect.poll(sidePixels).not.toBe(spread)

  // 걷기 from 자세 모음, saved as 내 자세, then picked again from the menu.
  await menu.selectOption({ label: '걷기' })
  await expect.poll(() => Object.keys(savedPose()).length).toBeGreaterThan(0)
  const walk = savedPose()
  await page.getByRole('button', { name: '내 자세로 저장' }).click()
  await page.getByLabel('자세 이름').fill('칼 들고 걷기')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '내 자세에 ‘칼 들고 걷기’로 저장했습니다.' })).toBeVisible()
  expect(readdirSync(join(game, 'art', 'make', '_presets', 'poses'))).toHaveLength(1)
  await menu.selectOption({ label: '팔다리 벌린 자세' })
  await expect.poll(savedPose).not.toEqual(walk)
  await menu.selectOption({ label: '칼 들고 걷기' })
  await expect.poll(savedPose).toEqual(walk)
  await expect(menu).toHaveValue(/^saved:pose_[0-9a-f]{8}$/)

  await menu.selectOption({ label: '팔다리 벌린 자세' })
  // 무기 붙이기 turned the weapon from the hand's rounded turns, 조립 자세 from whole degrees: the same to 1e-6.
  const same = (pose: Record<string, number[]>): boolean =>
    Object.keys(pose).join() === Object.keys(assembly).join() && Object.entries(pose).every(([k, q]) => q.every((v, i) => Math.abs(v - assembly[k][i]) <= 2e-6))
  await expect.poll(() => same(savedPose())).toBe(true)
  // 무기 떼기 / 무기 붙이기 stay in the toolbar in 자세 too.
  await expect(page.getByRole('toolbar', { name: '뼈대 도구' }).getByRole('button', { name: '무기 떼기' })).toBeVisible()
})

test('기준 → 요청 → 요청 저장 writes the app files and shows both tools', async ({}, testInfo) => {
  await foldDetail()
  const styles = page.getByRole('group', { name: '그림체', exact: true })
  await styles.scrollIntoViewIfNeeded()
  const catalog = styles.getByRole('group', { name: '그림체 프리셋' })
  const images = catalog.locator('img')
  await expect(images).toHaveCount(3)
  await expect(styles.getByRole('radio', { name: '그림체 지정 안 함' })).toBeChecked()
  await styles.locator('summary').filter({ hasText: '그림 AI에게 보낼 그림체 문장' }).click()
  for (const [family, presets] of [
    ['클래식 게임풍', [['초기 콘솔', 'Early console'], ['16비트 RPG', 'Classic 16-bit RPG'], ['아케이드', 'Arcade sprite']]],
    ['만화·캐릭터풍', [['둥근 카툰', 'Cartoon pixel art'], ['셀 애니', 'Cel-animation'], ['그래픽 포스터', 'Graphic poster']]],
    ['간결한 픽셀풍', [['아이콘 미니멀', 'Minimal icon-like'], ['클린 픽셀', 'Clean contemporary'], ['소프트 픽셀', 'Softly modeled']]],
    ['재질·입체풍', [['미니어처', 'Miniature-like'], ['픽셀 페인터리', 'Painterly'], ['거친 레트로', 'Retro pixel art']]]
  ] as const) {
    await styles.getByRole('button', { name: new RegExp(family) }).click()
    await expect(images).toHaveCount(3)
    await expect.poll(() => images.evaluateAll((elements) => elements.every((element) => {
      const img = element as unknown as { complete: boolean; naturalWidth: number }
      return img.complete && img.naturalWidth > 0
    }))).toBe(true)
    for (const [label, words] of presets) {
      await catalog.getByRole('radio', { name: label, exact: true }).check()
      await expect(styles.getByLabel('그림체 문장')).toContainText(words)
    }
  }
  const bonesBefore = savedSpec().skeleton
  const paletteBefore = savedSpec().criteria.palette
  await expect(styles.locator('summary').filter({ hasText: '조합에서 시작하기' })).toHaveCount(0)
  await expect(styles.locator('summary').filter({ hasText: '세부 조정' })).toHaveCount(0)
  await styles.getByRole('button', { name: /클래식 게임풍/ }).click()
  await catalog.getByRole('radio', { name: '초기 콘솔', exact: true }).check()
  await catalog.getByRole('radio', { name: '16비트 RPG', exact: true }).check()
  await expect.poll(() => savedSpec().criteria.artStyleOverrides).toEqual({})
  await expect(styles.getByLabel('그림체 문장')).toContainText('Several discrete shade bands')
  await styles.getByRole('button', { name: /만화·캐릭터풍/ }).click()
  await catalog.getByRole('radio', { name: '셀 애니', exact: true }).check()
  // The related links navigate; they never replace skeleton or palette choices.
  await styles.getByRole('button', { name: '휴대용 게임기 색감 → 팔레트 정하기' }).click()
  await expect(page.getByRole('group', { name: '팔레트', exact: true }).getByRole('button', { name: /파일 고르기$/ })).toBeFocused()
  await page.getByRole('button', { name: '셀 애니 · 바꾸기', exact: true }).click()
  await styles.getByRole('button', { name: '귀여운 SD → 뼈대에서 체형 정하기' }).click()
  await expect(page.getByRole('region', { name: '3D 뼈대' })).toBeInViewport()
  await expect.poll(() => savedSpec().criteria.artStyleOverrides).toEqual({})
  expect(savedSpec().skeleton).toEqual(bonesBefore)
  expect(savedSpec().criteria.palette).toEqual(paletteBefore)
  await foldDetail()
  await styles.scrollIntoViewIfNeeded()
  await expect(catalog.getByRole('radio', { name: '셀 애니', exact: true })).toBeChecked()
  await styles.screenshot({ path: testInfo.outputPath('art-styles-wide.png') })
  await styles.locator('summary').filter({ hasText: '예시 이미지 확대' }).click()
  await expect(styles.getByRole('img', { name: '셀 애니 얼굴 확대' })).toBeVisible()
  await styles.screenshot({ path: testInfo.outputPath('art-styles-inspect.png') })
  await styles.locator('summary').filter({ hasText: '예시 이미지 확대' }).click()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1100, height: 960 }))
  await expect.poll(() => page.evaluate(() => globalThis.innerWidth)).toBe(1100)
  await expect.poll(() => page.evaluate(() => {
    const g = globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } } }
    return g.document.documentElement.scrollWidth <= g.document.documentElement.clientWidth
  })).toBe(true)
  const fields = page.getByRole('group', { name: '그림체와 색', exact: true })
  await expect.poll(() => fields.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  const catalogBox = (await catalog.boundingBox())!
  for (const card of await catalog.locator('.mk-art-style-card').all()) {
    const box = (await card.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(150)
    expect(box.x + box.width).toBeLessThanOrEqual(catalogBox.x + catalogBox.width + 1)
  }
  await styles.screenshot({ path: testInfo.outputPath('art-styles-narrow.png') })
  await page.screenshot({ path: testInfo.outputPath('criteria-compact-1100.png') })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('Goblin swordsman with a rusty sword')
  // No 빛 방향 to pick: the light stays upper left in spec.json.
  await expect(page.getByText('빛 방향')).toHaveCount(0)
  expect(savedSpec().criteria.light).toBe('top-left')
  // 팔레트: 파일 고르기 opens a file dialog (answered here in the main process); a file outside the game is copied in.
  const answer = (file: string | null): Promise<void> =>
    app.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: picked === null, filePaths: picked === null ? [] : [picked] })) as typeof dialog.showOpenDialog
    }, file)
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  await answer(join(EXAMPLE, '..', 'part-lab', 'palettes', 'squad.gpl'))
  await palette.getByRole('button', { name: /파일 고르기$/ }).click()
  await expect(fields.getByText(/게임 폴더 밖 파일이라 palettes\/squad\.gpl로 복사했습니다\. \d+색을 읽어 팔레트 색에 넣었습니다\./)).toBeVisible()
  expect(existsSync(join(game, 'palettes', 'squad.gpl'))).toBe(true)
  await expect.poll(() => savedSpec().criteria.palette.file).toBe('palettes/squad.gpl')
  // Cancelling the dialog keeps the file and colours there are.
  const squad = savedSpec().criteria.palette.colors
  await answer(null)
  await palette.getByRole('button', { name: '다른 파일 고르기' }).click()
  await page.waitForTimeout(600)
  expect([savedSpec().criteria.palette.file, savedSpec().criteria.palette.colors]).toEqual(['palettes/squad.gpl', squad])
  await answer(join(game, 'palettes', 'sprite-lab.gpl'))
  await palette.getByRole('button', { name: '다른 파일 고르기' }).click()
  await expect(fields.getByText('24색을 읽어 팔레트 색에 넣었습니다.')).toBeVisible()
  await expect(palette.getByRole('list', { name: '팔레트 24색' })).toBeVisible()
  // A swatch opens the app's colour picker right under it (not the system one): a code changes it, Esc closes it.
  const first = palette.getByRole('button', { name: /^1번째 색 #[0-9a-f]{6} 바꾸기$/ })
  await first.click()
  const picker = page.getByRole('dialog', { name: '1번째 색 고르기' })
  await expect(picker).toBeVisible()
  // 8px under the swatch, its left edge on the swatch's, inside the window; it starts on the 색상 bar.
  const width = await page.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth)
  const under = async (swatch: Locator, dialog: Locator): Promise<{ gap: number; left: number; right: number; inside: boolean }> => {
    const [a, b] = [await swatch.boundingBox(), await dialog.boundingBox()]
    if (a === null || b === null) throw new Error('no box')
    return { gap: b.y - (a.y + a.height), left: b.x - a.x, right: b.x + b.width - (a.x + a.width), inside: b.x >= 0 && b.x + b.width <= width }
  }
  const placed = await under(first, picker)
  expect(placed.gap).toBeGreaterThanOrEqual(6)
  expect(placed.gap).toBeLessThanOrEqual(10)
  expect(Math.abs(placed.left)).toBeLessThanOrEqual(2)
  expect(placed.inside).toBe(true)
  await expect(picker.getByRole('slider', { name: '색상' })).toBeFocused()
  await picker.getByLabel('색 코드').fill('#ff0000')
  await expect.poll(() => savedSpec().criteria.palette.colors[0]).toBe('#ff0000')
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(first).toBeFocused()
  // The last swatch of the first row: its picker opens to the left (right edges lined up) when opening to the right would
  // leave the window, otherwise to the right as above. Either way it stays inside the window.
  const rowY = (await first.boundingBox())?.y
  const swatchesAll = palette.getByRole('button', { name: /번째 색 #[0-9a-f]{6} 바꾸기$/ })
  let edge = first
  for (const s of await swatchesAll.all()) if ((await s.boundingBox())?.y === rowY) edge = s
  await edge.click()
  const edgePicker = page.getByRole('dialog', { name: /번째 색 고르기$/ })
  const flipped = await under(edge, edgePicker)
  const [edgeBox, edgePickerBox] = [await edge.boundingBox(), await edgePicker.boundingBox()]
  if (edgeBox === null || edgePickerBox === null) throw new Error('no box')
  if (edgeBox.x + edgePickerBox.width > width) expect(Math.abs(flipped.right)).toBeLessThanOrEqual(2)
  else expect(Math.abs(flipped.left)).toBeLessThanOrEqual(2)
  expect(flipped.inside).toBe(true)
  // Tab out of the picker closes it and leaves the focus where it went.
  await edgePicker.getByLabel('색 코드').focus()
  await page.keyboard.press('Tab')
  await expect(edgePicker).toBeHidden()
  // The × shows (and takes clicks) on the swatch under the pointer.
  await palette.getByRole('button', { name: /^24번째 색 #[0-9a-f]{6} 바꾸기$/ }).hover()
  await palette.getByRole('button', { name: /^24번째 색 #[0-9a-f]{6} 빼기$/ }).click()
  await expect.poll(() => savedSpec().criteria.palette.colors.length).toBe(23)
  expect(savedSpec().criteria.palette.file).toBe('palettes/sprite-lab.gpl')
  // 색 추가: a grey not in the palette yet, with its picker open under it; a press outside closes it.
  await palette.getByRole('button', { name: '색 추가' }).click()
  await expect(page.getByRole('dialog', { name: '24번째 색 고르기' })).toBeVisible()
  await expect.poll(() => savedSpec().criteria.palette.colors.length).toBe(24)
  expect(savedSpec().criteria.palette.colors.at(-1)).toMatch(/^#([0-9a-f]{2})\1\1$/)
  await page.getByRole('textbox', { name: '설명', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '24번째 색 고르기' })).toBeHidden()
  await expect(page.getByRole('textbox', { name: '설명', exact: true })).toBeFocused()
  // Picking the file again reads all its colours back.
  await palette.getByRole('button', { name: '다른 파일 고르기' }).click()
  await expect.poll(() => savedSpec().criteria.palette.colors[0]).not.toBe('#ff0000')
  await expect.poll(() => savedSpec().criteria.palette.colors.length).toBe(24)
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await page.getByLabel('꼭 남길 디테일 추가').fill('orange eyes')
  await page.keyboard.press('Enter')
  // A character's first detail opens its colour choice: one of the palette's swatches.
  const eyeColor = savedSpec().criteria.palette.colors[0]
  await page.getByRole('group', { name: 'orange eyes의 색', exact: true }).getByRole('button', { name: eyeColor, exact: true }).click()
  await expect.poll(() => savedSpec().criteria.mustKeep).toEqual([{ text: 'orange eyes', color: eyeColor }])
  await expect(page.getByRole('button', { name: `orange eyes 색 고르기 (지금 ${eyeColor})`, exact: true })).toBeVisible()

  await showRequests()
  await expect(page.getByRole('region', { name: '요청문 목록' })).toContainText('디자인')
  await expect(page.getByLabel('요청문 내용')).toContainText('skeleton-ref.png')
  await expect(page.getByLabel('요청문 내용')).toContainText('STYLE CONCEPT: Cel-animation pixel art')

  // The selection stays in 기준. Removing it removes the actual prompt text too.
  await closeRequestPreview()
  await page.getByRole('button', { name: '셀 애니 · 바꾸기' }).click()
  await expect(styles.getByRole('radio', { name: '셀 애니', exact: true })).toBeChecked()
  await styles.getByRole('radio', { name: '그림체 지정 안 함' }).check()
  await showRequests()
  await expect(page.getByLabel('요청문 내용')).not.toContainText('STYLE CONCEPT:')
  await closeRequestPreview()
  await expect(styles.getByRole('radio', { name: '그림체 지정 안 함' })).toBeChecked()
  await styles.getByRole('button', { name: /만화·캐릭터풍/ }).click()
  await catalog.getByRole('radio', { name: '둥근 카툰', exact: true }).check()
  await showRequests()
  await expect(page.getByLabel('요청문 내용')).toContainText('STYLE CONCEPT: Cartoon pixel art')

  // One request per step (관절 and 부위 too: this one moves by parts); no 8방향 request any more.
  await expect(page.getByRole('region', { name: '요청문 목록' }).getByRole('button')).toHaveCount(6)
  await expect(page.getByRole('region', { name: '요청문 목록' })).not.toContainText('8방향')
  expect(await page.locator('.mk-requests').innerText()).not.toMatch(/\b0[1-5]\b|\.png|\.json/)

  await expectRequestDetailsLayout()
  await startMaking()
  // The request is saved and nobody ran it: 에셋 한 장 offers 실행, with the copyable commands under 직접 실행하기.
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  const run = page.getByRole('region', { name: '에이전트 실행' })
  // 실행 is the 화면 머리's 주 버튼 when it is next (2026-11-25); the agent to run with stays in the side panel.
  await expect(sheetPage().locator('.screen-head').getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await expect(run.getByRole('button', { name: 'Codex 명령 복사', exact: true })).toBeHidden()
  expect(await run.innerText()).not.toContain('/make')
  await run.getByText('직접 실행하기', { exact: true }).click()
  await expect(run.getByRole('button', { name: '작업 지시 복사', exact: true })).toBeHidden()
  await expect(run.getByRole('button', { name: 'Codex 명령 복사', exact: true })).toBeHidden()
  await run.getByText('상세 보기', { exact: true }).click()
  await expect(run.getByRole('button', { name: 'Claude 명령 복사', exact: true })).toBeVisible()
  await expect(run.getByRole('button', { name: 'Codex 명령 복사', exact: true })).toBeVisible()
  await expect(run.getByText(`/make ${CHAR}`, { exact: true })).toBeVisible()
  await expect(run).toContainText('codex exec -s workspace-write')
  await expect(run).toContainText(join(APP_DIR, '..'))
  await expect(run).toContainText(charDir())
  await run.getByRole('button', { name: 'Codex 명령 복사', exact: true }).click()
  await expect(run.getByRole('button', { name: 'Codex 명령 복사', exact: true })).toHaveText('Codex 명령 복사')
  await expect(run.getByRole('status').filter({ hasText: '복사했습니다. 에이전트에 전달해 실행하세요.' })).toBeVisible()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain(charDir())
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('tools/make/RUNBOOK.md')
  for (const file of ['spec.json', 'skeleton.json', 'skeleton-ref.png', join('requests', 'manifest.json')]) {
    expect(existsSync(join(charDir(), file)), file).toBe(true)
  }
  for (const file of [join('requests', 'directions.md'), join('requests', 'directions'), 'style-ref.png']) expect(existsSync(join(charDir(), file)), file).toBe(false)
  expect(existsSync(join(charDir(), 'status.json'))).toBe(false)
  expect((JSON.parse(readFileSync(join(charDir(), 'spec.json'), 'utf8')) as CharacterSpecFile).parts).toBe(true)
  const manifest = JSON.parse(readFileSync(join(charDir(), 'requests', 'manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
  expect(manifest.steps.filter((s) => s.gate).map((s) => s.id)).toEqual(['04-touch', '05-joints', '06-parts'])
  // 키 grew the canvas before 기준 was saved: 기준 is read from the saved view, so its saves kept the grid on the canvas.
  const spec = savedSpec()
  const side = JSON.parse(readFileSync(join(charDir(), 'skeleton.json'), 'utf8')) as { canvas: number[]; slots: unknown[] }
  expect([spec.criteria.grid.cols, spec.criteria.grid.rows]).toEqual(side.canvas)
  expect([spec.criteria.palette.file, spec.criteria.palette.colors.length]).toEqual(['palettes/sprite-lab.gpl', 24])
  expect(spec.criteria.artStyle).toBe('rounded-cartoon')
  expect(spec.criteria.artStyleOverrides).toEqual({})
  expect(readFileSync(join(charDir(), 'requests', '01-design.md'), 'utf8')).toContain('STYLE CONCEPT: Cartoon pixel art')
  expect(side.slots).toHaveLength(13)

  // Editing saved criteria (자세히 정하기 stays on the page until the design is chosen) makes the request stale:
  // 요청 다시 저장 is the next action, with no run panel until then.
  await page.getByRole('button', { name: '제작 기준 편집', exact: true }).click()
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('Goblin swordsman with orange eyes and a rusty sword')
  await expect.poll(() => savedSpec().criteria.description).toContain('orange eyes')
  await openMade(CHAR)
  await expect(nextTask()).toContainText('저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.')
  await expect(run).toHaveCount(0)
  await expect(page.getByRole('button', { name: '요청 다시 저장', exact: true })).toHaveClass(/btn-primary/)
  // The floating 자세히 정하기 lies over the side card's buttons.
  await foldDetail()
  await page.getByRole('button', { name: '요청 다시 저장', exact: true }).click()
  await expect(page.getByRole('heading', { name: `${CHAR} · 이어서 만들기`, exact: true })).toBeVisible()
  await startMaking()
  await expect(run).toBeVisible()
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  expect(readFileSync(join(charDir(), 'requests', '01-design.md'), 'utf8')).toContain('Goblin swordsman with orange eyes and a rusty sword')
  expect(existsSync(join(charDir(), 'status.json'))).toBe(false)
})

test('픽셀 그림 review → 내 확인 차례, 확정 appends a decision and waits for an agent', async () => {
  await expect(stage('디자인')).toContainText('실행 전')
  await expect(stageItem('픽셀 그림')).toHaveAttribute('data-state', 'later')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toBeVisible()
  expect(existsSync(join(charDir(), 'status.json'))).toBe(false)
  // prepare and short gaps between steps are still agent work, not another request to launch an agent.
  const pending = progressFixture('gate1')
  for (const step of Object.values(pending.steps)) {
    step.state = 'pending'
    step.outputs = []
    step.candidates = []
    step.checks = []
    step.handled = []
  }
  writeProgress(pending, 0)
  await expect(stage('디자인')).toContainText('작업 중')
  await expect(nextTask()).toContainText('에이전트가 디자인을 만들고 있습니다')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
  pending.updatedAt = new Date(Date.now() - 4 * 60_000).toISOString()
  writeProgress(pending, 0)
  await expect(stage('디자인')).toContainText('에이전트 차례')

  const review = progressFixture('gate1')
  review.steps['04-touch'].checks.push({ id: 'outlineGaps', ok: false, detail: '04-touch/base.png: 1곳' })
  review.steps['04-touch'].checks.find((c) => c.id === 'review')!.detail = '04 손질: 04-touch/base.png의 칼날을 확인하세요.'
  writeProgress(review, 1)

  await expect(stage('픽셀 그림')).toContainText('내 차례')
  await expect(nextTask()).toContainText('픽셀 그림을 확인하고 확정하거나 다시 요청하세요')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
  const checkSummary = page.getByText('자동 검사 2개 중 안 맞음 1 · 주의 0 · 외곽선 빈 곳', { exact: true })
  const touchDetails = page.getByRole('region', { name: '손질 확인' }).getByText('상세 보기', { exact: true })
  await expect(checkSummary).toBeHidden()
  await touchDetails.click()
  await expect(checkSummary).toBeVisible()
  await touchDetails.click()
  await expect(page.getByText('에이전트의 검토 의견: 픽셀 그림: 결과 파일의 칼날을 확인하세요.', { exact: true })).toBeVisible()
  expect(await sheetPage().innerText()).not.toMatch(/\b0[1-5]\b|\.png|\.json/)
  await expect(page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox')).toHaveValue('')
  await expect(page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox')).toBeEnabled()
  // 에셋 관리 open: R stays in the menu (no cursor in 고칠 점); Esc closes it back to its button.
  await page.getByRole('button', { name: '에셋 관리', exact: true }).click()
  await page.keyboard.press('r')
  await expect(page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('textbox')).not.toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: '에셋 관리' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '에셋 관리', exact: true })).toBeFocused()
  // With "?" open (it hides the side panel's content) 이름 변경 still shows its dialog, and 뼈대 고치기 its editor (U2 review).
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  await helpButton.click()
  await page.getByRole('button', { name: '에셋 관리', exact: true }).click()
  await page.getByRole('menuitem', { name: '이름 변경', exact: true }).click()
  const rename = page.getByRole('dialog', { name: '에셋 이름 변경' })
  await expect(rename).toBeVisible()
  await expect(rename.getByLabel('보이는 이름')).toBeInViewport()
  await rename.getByRole('button', { name: '취소', exact: true }).click()
  await expect(rename).toHaveCount(0)
  const manage = page.getByRole('button', { name: '에셋 관리', exact: true })
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  const skeleton = page.getByRole('dialog', { name: '뼈대 고치기', exact: true })
  await manage.click()
  await page.getByRole('menuitem', { name: '뼈대 고치기', exact: true }).click()
  await expect(help).toHaveCount(0)
  await expect(skeleton).toBeVisible()
  // Asked for again behind "?" while still open, it shows again: every request closes the help (U2 re-review P2).
  await helpButton.click()
  await expect(skeleton).toBeHidden()
  await manage.click()
  await page.getByRole('menuitem', { name: '뼈대 고치기', exact: true }).click()
  await expect(help).toHaveCount(0)
  await expect(skeleton).toBeVisible()
  await page.getByRole('button', { name: '뼈대 고치기 닫기', exact: true }).click()
  await expect(skeleton).toHaveCount(0)
  // Opened from the keyboard the editor takes the focus; closed with Esc, or Enter on its 닫기, the focus goes back to
  // 에셋 관리, so the next Enter does not confirm 픽셀 그림 (U2 re-review P1).
  const made = (): { step: string; kind: string }[] => JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')).decisions
  const before = made().length
  for (const how of ['Escape', '닫기'] as const) {
    await manage.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('menuitem', { name: '뼈대 고치기', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => skeleton.evaluate((el) => el.contains(el.ownerDocument.activeElement))).toBe(true)
    if (how === 'Escape') await page.keyboard.press('Escape')
    else { await page.getByRole('button', { name: '뼈대 고치기 닫기', exact: true }).focus(); await page.keyboard.press('Enter') }
    await expect(skeleton).toHaveCount(0)
    await expect(manage).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menu', { name: '에셋 관리' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(manage).toBeFocused()
  }
  await page.waitForTimeout(300)
  expect(made()).toHaveLength(before)

  // The design is chosen: 기준 can no longer change, and 에셋 한 장 no longer offers 자세히 정하기.
  await expect(detail().getByRole('button', { name: '자세히 정하기', exact: true })).toHaveCount(0)

  await stage('디자인').click()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '결과 확인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '픽셀 그림', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await expectDecisionLayout()
  const decisions = (): { step: string; kind: string }[] => JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')).decisions
  await expect.poll(decisions).toEqual([
    expect.objectContaining({ step: '01-design', kind: 'pick' }),
    expect.objectContaining({ step: '04-touch', kind: 'confirm' })
  ])
  // Until the agent records the confirm, 픽셀 그림 reads 확정함 and the next stage is the agent's.
  await expect(stage('픽셀 그림')).toContainText('확정함')
  await expect(stage('관절')).toContainText('에이전트 차례')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  const run = page.getByRole('region', { name: '에이전트 실행' })
  // 실행 is the 화면 머리's 주 버튼 when it is next (2026-11-25); the agent to run with stays in the side panel.
  await expect(sheetPage().locator('.screen-head').getByRole('button', { name: '실행', exact: true })).toBeVisible()
  // With 뼈대 고치기 open in the side panel, a start that fails (no agent at the set path) is told above it, and the
  // editor stays open (rule 4, U2·U3 re-review).
  await page.getByRole('button', { name: '에셋 관리', exact: true }).click()
  await page.getByRole('menuitem', { name: '뼈대 고치기', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '뼈대 고치기', exact: true })
  await expect(editor).toBeVisible()
  await editor.getByRole('button', { name: '선택한 뼈', exact: true }).click()
  // A value edited in the editor (the picked bone's 굵기, not sent yet) and a mark on the editor itself survive the
  // failed start: the editor is not closed or made again, its edit not reset (U2·U3 re-review).
  const thick = editor.getByLabel('굵기 px', { exact: true })
  const edited = String(Number(await thick.inputValue()) + 2)
  await thick.fill(edited)
  await thick.press('Enter')
  await expect(thick).toHaveValue(edited)
  await editor.evaluate((el) => { el.setAttribute('data-test-mark', 'kept') })
  await sheetPage().locator('.screen-head').getByRole('button', { name: '실행', exact: true }).click()
  const notice = page.getByRole('complementary', { name: '옆 패널' }).getByRole('alert')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('경로에 실행 파일이 없습니다')
  await expect(editor).toBeVisible()
  await expect(editor).toHaveAttribute('data-test-mark', 'kept')
  await expect(thick).toHaveValue(edited)
  await page.getByRole('button', { name: '뼈대 고치기 닫기', exact: true }).click()
  await run.getByText('직접 실행하기', { exact: true }).click()
  await expect(run.getByRole('button', { name: '작업 지시 복사', exact: true })).toBeHidden()
  await expect(run.getByRole('button', { name: 'Codex 명령 복사', exact: true })).toBeHidden()
  await run.getByText('상세 보기', { exact: true }).click()
  for (const name of ['Claude 명령 복사', 'Codex 명령 복사']) await expect(run.getByRole('button', { name, exact: true })).toBeVisible()
})

test('redo from 자동 정리 resets to 손질 after the agent finishes the new attempt', async () => {
  writeProgress(progressFixture('gate1'), 1)
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('내 차례')
  await pixel.click()
  const details = await openStageDetails('픽셀 그림')
  await details.getByRole('region', { name: '03 자동 정리 상세', exact: true }).getByRole('button', { name: '이 단계부터 다시 요청' }).click()
  // The fold closes for the request it pointed at the side panel's foot.
  await expect(details).toHaveCount(0)
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo).toContainText('픽셀 그림 중 자동 정리부터 다시 합니다')
  await page.getByLabel('고칠 점', { exact: true }).fill('외곽선을 다시 정리해 주세요')
  await redo.getByRole('button', { name: '다시 요청', exact: true }).click()
  await expectDecisionLayout()
  const decisions = JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile
  expect(decisions.decisions.at(-1)).toMatchObject({ step: '03-clean', kind: 'redo' })
  await expect(pixel).toContainText('에이전트 차례')

  const handled = progressFixture('gate1')
  handled.steps['03-clean'].handled.push(decisions.decisions.at(-1)!.id)
  handled.steps['03-clean'].attempt += 1
  handled.steps['04-touch'].attempt += 1
  const working = structuredClone(handled)
  Object.assign(working.steps['03-clean'], { state: 'running', outputs: [] })
  Object.assign(working.steps['04-touch'], { state: 'pending', outputs: [] })
  working.updatedAt = new Date().toISOString()
  const archive = join(charDir(), '03-clean/_attempt-1')
  mkdirSync(archive, { recursive: true })
  writeFileSync(join(archive, 'clean.png'), PNG.sync.write(new PNG({ width: 8, height: 8 })))
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(working))
  const oldPicture = page.getByRole('img', { name: '지난 시도 · 2 픽셀 그림 1번째 · 고치기 전 그림' })
  await expect(oldPicture).toBeVisible()
  await expect(page.getByRole('region', { name: '보낸 고칠 점' })).toContainText('외곽선을 다시 정리해 주세요')
  await expect(page.locator('.read-bar')).toContainText('아직 결과가 없습니다')
  await expect(page.locator('.view-bar')).not.toContainText('실루엣')
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(handled, null, 2))
  await expect(pixel).toContainText('내 차례')
  await expect(oldPicture).toHaveCount(0)
  // 다시 요청 stays at the foot (2026-11-25), empty again for the new attempt.
  await expect(redo.getByRole('textbox')).toHaveValue('')
  await expect(details).toHaveCount(0)
  await openRedo()
  await expect(redo).toContainText('픽셀 그림 중 손질부터 다시 합니다')
  expect(await sheetPage().innerText()).not.toMatch(/\b0[1-5]\b|\.png|\.json/)
  await page.getByLabel('고칠 점', { exact: true }).fill('칼날을 조금 더 길게 해 주세요')
  await redo.getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '04-touch', kind: 'redo', reason: '칼날을 조금 더 길게 해 주세요'
  })
})

test('부위 review → large result first; an old record without layers keeps its review pictures', async () => {
  const decisions = JSON.parse(readFileSync(join(FIXTURE, 'decisions.json'), 'utf8'))
  // The decisions gate2 has handled (d1–d5); d6 would already be a saved parts confirmation.
  writeFileSync(join(charDir(), 'decisions.json'), JSON.stringify({ ...decisions, decisions: decisions.decisions.slice(0, 5) }, null, 2))
  const status = JSON.parse(readFileSync(join(FIXTURE, 'status.gate2.json'), 'utf8'))
  // A tall review sheet like the real parts-sheet.png (1161×1638): any tall PNG of the game will do (1360×2448).
  mkdirSync(join(charDir(), '06-parts', 'review'), { recursive: true })
  cpSync(join(game, 'art', 'review', 'palette-compare-4x.png'), join(charDir(), '06-parts', 'review', 'parts-sheet.png'))
  const split = status.steps['06-parts']
  // Three more saved review pictures, as an old record has them (U2 review: six views in all).
  for (const file of ['joints.png', 'order.png', 'stand.png']) cpSync(join(game, 'art', 'review', 'palette-compare-4x.png'), join(charDir(), '06-parts', 'review', file))
  split.outputs = [...split.outputs, { file: '06-parts/review/parts-sheet.png', label: '부위 하나씩' },
    { file: '06-parts/review/joints.png', label: '관절' }, { file: '06-parts/review/order.png', label: '순서' }, { file: '06-parts/review/stand.png', label: '서 있기' }]
  split.checks.push({ id: 'tinyParts', ok: false, detail: '먼 발이 작음' }, { id: 'review', ok: true, detail: '06-parts/rig.json: foot_far 부위는 그림 때문에 작아 그대로 두었습니다.' })
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify({ ...status, updatedAt: new Date().toISOString() }, null, 2))

  const row = stage('부위')
  await expect(row).toContainText('내 차례')
  await row.click()
  const makerRow = (await library()).locator(`[data-card="make:${CHAR}"]`)
  await expect(makerRow).toContainText('· 부위')
  await expect(makerRow).toContainText('내 차례')
  expect(await makerRow.innerText()).not.toMatch(/\b0[1-5]\b|확인 필요/)
  await makerRow.click()
  await expect(sheetPage().locator('.screen-head')).toContainText('소인')
  await expect(page.getByText('자동 검사 3개 중 안 맞음 1 · 주의 0 · 먼 발이 작음', { exact: true })).toBeVisible()
  await expect(page.getByText('에이전트의 검토 의견: 결과 파일: foot_far 부위는 그림 때문에 작아 그대로 두었습니다.', { exact: true })).toBeVisible()
  expect(await sheetPage().innerText()).not.toMatch(/\b0[1-5]\b|\.png|\.json/)
  // Without layers there is no part list or rotation note; the layer names were the part list again (removed 2026-11-18).
  await expect(page.getByRole('region', { name: '부위 목록', includeHidden: true })).toHaveCount(0)
  await expect((await openStageDetails('부위')).getByRole('region', { name: '회전 점검' })).toHaveCount(0)
  await closeStageDetails('부위')

  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  // Six saved pictures: three buttons and the rest in 다른 보기 (U2 review); at 1100×800 nothing in the 보기 줄 is covered.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
  await expectViewBarOnTop()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
  await views.getByRole('button', { name: '다른 보기' }).click()
  await expect(page.getByRole('menu', { name: '다른 보기' }).getByRole('menuitemradio')).toHaveText(['관절 위치', '겹침 순서', '기본 자세로 돌려 보기'])
  await page.getByRole('menuitemradio', { name: '겹침 순서', exact: true }).click()
  await expect(views.getByRole('button', { name: '겹침 순서' })).toBeVisible()
  await views.getByRole('button', { name: '부위 하나씩', exact: true }).click()
  const sheet = page.getByRole('region', { name: '검토 그림' }).getByRole('img', { name: '부위 하나씩' })
  await expect(sheet).toBeVisible()
  // Fitted into its stage, which keeps to the window (not the sheet's own 1638 px); layout rounding can add a fraction.
  // 2026-11-25 (U2): the stage ends above the 읽는 줄, inside the window.
  const stageHeight = await page.locator('.mk-result .mk-img-stage').evaluate((el) => el.clientHeight)
  const [stageTop, stageBottom] = await page.locator('.mk-result .mk-img-stage').evaluate((el) => [el.getBoundingClientRect().top, el.getBoundingClientRect().bottom])
  const windowHeight = await page.evaluate(() => globalThis.innerHeight)
  expect(stageTop).toBeGreaterThanOrEqual(0)
  expect(stageBottom).toBeLessThanOrEqual(windowHeight - 36 + 1)
  await expect.poll(async () => (await sheet.boundingBox())?.height ?? Infinity).toBeLessThanOrEqual(stageHeight + 1)
  // The whole picture is in the window: its top and its bottom (U2 review).
  const sheetBox = (await sheet.boundingBox())!
  expect(sheetBox.y).toBeGreaterThanOrEqual(stageTop - 1)
  expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(stageBottom + 1)
  await expect(page.locator('.mk-result').getByRole('img')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '부위 그림' })).toHaveCount(0)
})

test('running → 12 minutes still working, over 20 minutes stale, failed reason and redo', async () => {
  const status = progressFixture('gate1')
  status.steps['04-touch'].state = 'pending'
  writeProgress(status, 1)
  const row = stage('픽셀 그림')
  await expect(row).toContainText('작업 중')
  await row.click()
  await expect(nextTask()).toContainText('에이전트가 픽셀 그림을 만들고 있습니다')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
  await expectNoPageScroll()
  status.updatedAt = new Date(Date.now() - 4 * 60_000).toISOString()
  writeProgress(status, 1)
  await expect(row).toContainText('에이전트 차례')
  await expectNoPageScroll()
  status.steps['04-touch'].state = 'running'
  status.updatedAt = new Date(Date.now() - 12 * 60_000).toISOString()
  writeProgress(status, 1)
  await expect(row).toContainText('작업 중')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '확정', exact: true })).toHaveCount(0)
  await expectNoPageScroll()

  status.updatedAt = new Date(Date.now() - 21 * 60_000).toISOString()
  writeProgress(status, 1)
  await expect(row).toContainText('응답 없음')
  await expect(nextTask()).toContainText('에이전트 창에서 멈췄는지 보고, 멈췄으면')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toBeVisible()
  await expectNoPageScroll()

  writeProgress(progressFixture('04-failed'), 2)
  await expect(row).toContainText('실패')
  await expect(page.getByRole('alert')).toContainText('칼 손잡이')
  await expectNoPageScroll()
  await openRedo()
  await expect(page.getByLabel('고칠 점', { exact: true })).toBeFocused()
  await page.getByLabel('고칠 점', { exact: true }).fill('칼 손잡이를 분리해 주세요')
  await page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '04-touch', kind: 'redo', reason: '칼 손잡이를 분리해 주세요'
  })
  await expect(row).toContainText('에이전트 차례')
})

test('pixel conversion failure sends a redo to 디자인', async () => {
  const status = progressFixture('gate1')
  status.steps['02-pixel'].state = 'failed'
  status.steps['02-pixel'].message = '01 디자인: 01-design/design-v2.png의 칸이 너무 작습니다.'
  for (const id of ['03-clean', '04-touch', '05-joints', '06-parts'] as const) {
    status.steps[id].state = 'pending'
    status.steps[id].outputs = []
    status.steps[id].checks = []
  }
  writeProgress(status, 1)
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('실패')
  await pixel.click()
  await expect(nextTask()).toContainText('픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요')
  await expect(page.getByRole('alert')).toContainText('디자인: 결과 파일의 칸이 너무 작습니다.')
  expect(await sheetPage().innerText()).not.toMatch(/\b0[1-5]\b|\.png|\.json/)
  await page.getByRole('button', { name: '디자인으로 이동', exact: true }).click()
  await expect(page.getByRole('heading', { name: '디자인', exact: true })).toBeVisible()
  await expect(page.getByLabel('고칠 점', { exact: true })).toBeFocused()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo).toContainText('디자인부터 다시 합니다')
  await page.getByLabel('고칠 점', { exact: true }).fill('칸이 선명한 디자인으로 다시 그려 주세요')
  await redo.getByRole('button', { name: '다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '01-design', kind: 'redo', reason: '칸이 선명한 디자인으로 다시 그려 주세요'
  })
  // The redo goes back to 디자인: that stage is the agent's turn, and 픽셀 그림 waits again behind it.
  await expect(stage('디자인')).toContainText('에이전트 차례')
  await expect(stageItem('픽셀 그림')).toHaveAttribute('data-state', 'later')
})

test('design candidate pick waits for an agent; final confirm becomes complete only when handled', async () => {
  const status = progressFixture('01-pick')
  status.steps['01-design'].candidates.push('01-design/design-v3.png')
  mkdirSync(join(charDir(), '01-design'), { recursive: true })
  for (const file of status.steps['01-design'].candidates) cpSync(join(game, 'art', 'review', 'palette-compare-4x.png'), join(charDir(), file))
  const candidates = status.steps['01-design'].candidates
  writeFileSync(join(charDir(), '01-design', 'human-check.json'), JSON.stringify({
    version: 1, stage: '01-design',
    subject: [...candidates].reverse().map(path => ({ path, sha256: createHash('sha256').update(readFileSync(join(charDir(), path))).digest('hex') })),
    items: ['모자 챙', '등짐 끈', '신발 끝'].map((what, index) => ({
      id: `design-${index}`, what, why: '밝은 배경에서도 모양이 읽히는지',
      where: [{ image: candidates[index === 0 ? 1 : 0], box: [2, 2, 3, 3] }]
    }))
  }))
  // The agent's dry run of 02 on each candidate (pixel.py --preview) is shown under it in plain words.
  writeFileSync(join(charDir(), '01-design', 'design-v1.preview.json'), JSON.stringify({ version: 1, ok: true, height: 44, targetHeight: 44, block: [7, 7], fits: true, problems: [] }))
  writeFileSync(join(charDir(), '01-design', 'design-v2.preview.json'), JSON.stringify({ version: 1, ok: false, height: 30, targetHeight: 44, block: [6.9, 7.2], fits: false, problems: ['키가 30px로 줄어 기준 키에 모자랍니다.'] }))
  writeProgress(status, 0)
  const design = stage('디자인')
  await expect(design).toContainText('내 차례')
  await design.click()
  await expect(nextTask()).toContainText('후보 하나 고르기 (1–3)')
  const review = page.getByRole('region', { name: '사람이 볼 것 (선택)', exact: true })
  const hatCheck = review.getByRole('listitem').filter({ hasText: '모자 챙' })
  await expect(hatCheck).toContainText('후보 2')
  await expect(hatCheck).not.toContainText('(2, 2)')
  await expect(review.getByRole('button', { name: '위치 보기', exact: true })).toHaveCount(0)
  await expect(page.getByRole('img', { name: /^후보 [123]$/ })).toHaveCount(3)
  await expect(page.getByRole('button', { name: '후보 3으로 진행 (3)', exact: true })).toContainText('후보 3으로 진행')
  const looks = page.getByRole('group', { name: '후보 보기', exact: true })
  const original = looks.getByRole('button', { name: '원래 그림', exact: true })
  const silhouette = looks.getByRole('button', { name: '실루엣', exact: true })
  await expect(original).toHaveAttribute('aria-pressed', 'true')
  await expectHelp('실루엣을 눌러 전체 모양을 확인하세요')
  await silhouette.click()
  await expect(silhouette).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.mk-candidates')).toHaveAttribute('data-view', 'silhouette')
  await openMade(CHAR)
  await design.click()
  await expect(silhouette).toHaveAttribute('aria-pressed', 'true')
  await original.click()
  await expect(page.locator('.mk-candidates')).toHaveAttribute('data-view', 'original')
  await expect(candidate(1)).toContainText('미리보기: 한 칸 7px · 키 44px(목표 44px) · 정한 크기에 들어감')
  await expect(candidate(2)).toContainText('미리보기: 한 칸 6.9×7.2px · 키 30px(목표 44px) · 정한 크기에 안 들어감')
  await expect(candidate(2)).toContainText('키가 30px로 줄어 기준 키에 모자랍니다.')
  await page.getByRole('button', { name: '후보 2로 진행 (2)', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    kind: 'pick', choice: '01-design/design-v2.png'
  })
  await expect(design).toContainText('확정함')
  await expect(stage('픽셀 그림')).toContainText('에이전트 차례')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toBeVisible()

  writeProgress(progressFixture('gate2'), 5)
  const parts = stage('부위')
  await expect(parts).toContainText('내 차례')
  await parts.click()
  await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
  await chooseRegistrationRole('enemy')
  await expectDecisionLayout()
  // The recorded last confirm waits for 게임에 넣기 (2026-11-14), not for an agent.
  await expect(parts).toContainText('게임에 넣기 전')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'later')
  writeProgress(progressFixture('done'), 6)
  await expect(parts).toContainText('확정함')
  const complete = stage('게임에 들어감')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'current')
  await complete.click()
  await expect(nextTask()).toContainText('제작이 끝났습니다')
  // 에셋 관리 (2026-11-25): the management buttons are one menu in the 화면 머리.
  await page.getByRole('button', { name: '에셋 관리', exact: true }).click()
  await expect(page.getByRole('menu', { name: '에셋 관리' }).getByRole('menuitem', { name: '파일 위치 열기', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
})

test('pixel conversion failure: the cause and diagnosis, a redo of the same design, and another candidate picked with 1', async () => {
  const status = progressFixture('gate1')
  const failed = status.steps['02-pixel']
  Object.assign(failed, { state: 'failed', outputs: [], cause: 'size', diagnosis: '02-pixel/diagnosis.md',
    checks: [{ id: 'height', ok: false, detail: '키 30px (기준 44px)' }], message: '키가 30px로 줄어 캔버스에 맞추지 못했습니다.' })
  for (const id of ['03-clean', '04-touch', '05-joints', '06-parts'] as const) {
    status.steps[id].state = 'pending'
    status.steps[id].outputs = []
    status.steps[id].checks = []
  }
  mkdirSync(join(charDir(), '02-pixel'), { recursive: true })
  writeFileSync(join(charDir(), '02-pixel', 'diagnosis.md'), '# 진단\n\n- 뼈대의 첫 뼈가 엉덩이에 있어 그림이 왼쪽으로 넘칩니다.\n- **같은 디자인**으로 다시 변환하면 맞습니다.\n')
  writeProgress(status, 1)
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('실패')
  await pixel.click()
  await expect(nextTask()).toContainText('픽셀 그림을 정한 크기에 맞추지 못했습니다')
  await expect(page.getByRole('alert')).toContainText('키가 30px로 줄어 캔버스에 맞추지 못했습니다.')
  const cause = page.getByRole('region', { name: '실패 원인', exact: true })
  await expect(cause).toContainText('원인: 크기·뼈대 문제')
  await expect(cause).toContainText('뼈대의 첫 뼈가 엉덩이에 있어 그림이 왼쪽으로 넘칩니다.')
  await expect(cause).toContainText('같은 디자인으로 다시 변환하면 맞습니다.')
  await expect(cause).not.toContainText('**')
  // A size failure is asked again from the conversion with the same design, not with a new design.
  await expect(page.getByRole('region', { name: '다시 요청', exact: true })).toContainText('픽셀 그림 중 변환부터 다시 합니다')
  await expect(page.getByRole('button', { name: '디자인으로 이동', exact: true })).toHaveCount(0)
  // The candidates are offered again with their dry runs; the second is the one 02 failed on.
  await expect(candidate(2)).toContainText('지난번에 고른 후보')
  await expect(candidate(1)).toContainText('미리보기: 한 칸 7px · 키 44px(목표 44px) · 정한 크기에 들어감')
  await expect(page.getByRole('button', { name: '후보 1로 다시 진행 (1)', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: '후보 2로 다시 진행 (2)', exact: true })).toBeEnabled()
  await expectNoPageScroll()
  // The number on the button picks it.
  await page.keyboard.press('1')
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '01-design', kind: 'pick', choice: '01-design/design-v1.png'
  })
  await expect(stage('디자인')).toContainText('확정함')
  await expect(pixel).toContainText('에이전트 차례')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  await expect(candidate(1)).toContainText('고름')
  await expect(page.getByRole('button', { name: /^후보 \d로 (다시 )?진행/ })).toHaveCount(0)
  await expectDecisionLayout()
})

test('픽셀 그림 확정: split comparison, with 고친 칸, 꼭 남길 디테일 and the comparison sheets', async () => {
  const skeleton = JSON.parse(readFileSync(join(charDir(), 'skeleton.json'), 'utf8')) as SkeletonFile
  const [width, height] = skeleton.canvas
  const picture = (rgb: number[]): Buffer => {
    const png = new PNG({ width, height })
    for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) png.data.set([...rgb, 255], (y * width + x) * 4)
    return PNG.sync.write(png)
  }
  for (const folder of ['02-pixel', '04-touch/review']) mkdirSync(join(charDir(), folder), { recursive: true })
  writeFileSync(join(charDir(), '02-pixel/pixel.png'), picture([82, 150, 77]))
  writeFileSync(join(charDir(), '02-pixel/resample.json'), JSON.stringify({ mustReview: ['orange eyes', 'rusty sword'] }))
  writeFileSync(join(charDir(), '04-touch/base.png'), picture([90, 160, 80]))
  const basePath = '04-touch/base.png'
  writeFileSync(join(charDir(), '04-touch/human-check.json'), JSON.stringify({
    version: 1, stage: '04-touch',
    subject: [{ path: basePath, sha256: createHash('sha256').update(readFileSync(join(charDir(), basePath))).digest('hex') }],
    items: ['손잡이와 손', '칼끝', '팔꿈치'].map((what, index) => ({
      id: `check-${index}`, what, why: '손목을 굽힐 자리가 보이는지', where: [{ image: basePath, box: [2, 2, 3, 3] }]
    }))
  }))
  for (const name of ['1x-light', '1x-dark', '4x-light', '4x-dark']) writeFileSync(join(charDir(), `04-touch/review/base-${name}.png`), picture([40, 40, 40]))
  const patch = (x: number, reason: string): Record<string, unknown> => ({ x, y: 4, before: '#52964d', after: '#ffffff', reason })
  writeFileSync(join(charDir(), '04-touch/patches.json'), JSON.stringify({ patches: [
    patch(9, '칼날 끝 정리'), patch(3, '눈: 주황 눈을 2px로'), patch(4, '눈: 주황 눈을 2px로'), patch(12, '손잡이'), patch(15, '옷자락')
  ] }))
  writeProgress(progressFixture('gate1'), 1)
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('내 차례')
  await pixel.click()
  const views = page.getByRole('group', { name: '픽셀 그림 보기 전환', exact: true })
  const compare = page.getByRole('group', { name: '픽셀 그림 보기', exact: true }).locator('.mk-split-stage')
  const pictured = (name: string) => compare.locator('.mk-split-layer').getByRole('img', { name, exact: true })
  await expect(pictured('손질한 픽셀 그림')).toBeVisible()
  await expect(compare.getByRole('slider', { name: '비교 분할선' })).toHaveCount(0)
  await views.getByRole('button', { name: '변환 결과와 비교', exact: true }).click()
  await expect(compare.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
  for (const name of ['변환 결과', '손질한 픽셀 그림']) {
    const picture = pictured(name)
    await expect(picture).toBeVisible()
    expect(await picture.evaluate((el) => getComputedStyle(el).imageRendering)).toBe('pixelated')
  }
  await expectCompactReview(compare, '확정')
  // 픽셀 그림 보기: 실루엣 (white on the dark backdrop) and 흑백 change the two pixel pictures only, in place.
  const filterOf = (name: string): Promise<string> => pictured(name).evaluate((el) => getComputedStyle(el).filter)
  const before = await pictured('손질한 픽셀 그림').boundingBox()
  await views.getByRole('button', { name: '실루엣', exact: true }).click()
  expect(await filterOf('손질한 픽셀 그림')).toBe('brightness(0) invert(1)')
  expect(await filterOf('변환 결과')).toBe('brightness(0) invert(1)')
  const design = views.getByRole('button', { name: '고른 디자인과 비교' })
  await design.click()
  expect(await filterOf('고른 디자인')).toBe('none')
  await views.getByRole('button', { name: '변환 결과와 비교', exact: true }).click()
  await views.getByRole('button', { name: '흑백', exact: true }).click()
  expect(await filterOf('손질한 픽셀 그림')).toBe('grayscale(1)')
  expect(await pictured('손질한 픽셀 그림').boundingBox()).toEqual(before)
  await views.getByRole('button', { name: '원래', exact: true }).click()
  expect(await filterOf('손질한 픽셀 그림')).toBe('none')
  const notes = page.getByRole('region', { name: '손질 확인', exact: true })
  const reasons = notes.getByRole('list', { name: '손질 이유', exact: true })
  const details = notes.getByText('상세 보기', { exact: true })
  await expect(reasons).toBeHidden()
  await details.click()
  await expect(reasons.getByRole('listitem').first()).toContainText(/눈: 주황 눈을 2px로\s*· 2칸/)
  await expect(reasons.getByRole('button', { name: '옷자락', exact: true })).toBeVisible()
  const paint = notes.getByRole('button', { name: '고친 칸 보기', exact: true })
  const eyes = reasons.getByRole('button', { name: '눈: 주황 눈을 2px로', exact: true })
  const marks = compare.getByRole('img', { name: '고친 칸 표시', exact: true })
  const path = marks.locator('path')
  const stageBox = await compare.boundingBox()
  const notesHeight = (await notes.boundingBox())?.height
  const shown = notes.getByRole('status')
  await expect(shown).toHaveText('보는 중: 전체')
  await expect(marks).toHaveCount(0)
  await paint.click()
  await expect(paint).toHaveAttribute('aria-pressed', 'true')
  await expect(path).toHaveCSS('fill', 'rgba(255, 0, 170, 0.82)')
  await expect(path).toHaveAttribute('d', 'M9 4h1v1h-1zM3 4h2v1h-2zM12 4h1v1h-1zM15 4h1v1h-1z')
  await expect(compare.locator('.mk-split-layer').filter({ has: page.getByRole('img', { name: '손질한 픽셀 그림', exact: true }) })
    .getByRole('img', { name: '고친 칸 표시' })).toBeVisible()
  await eyes.click()
  await expect(eyes).toHaveAttribute('aria-pressed', 'true')
  await expect(path).toHaveAttribute('d', 'M3 4h2v1h-2z')
  await expect(shown).toHaveText('보는 중: 눈')
  expect((await notes.boundingBox())?.height).toBe(notesHeight)
  await paint.click()
  await expect(shown).toHaveText('보는 중: 전체')
  expect((await notes.boundingBox())?.height).toBe(notesHeight)
  await expect(marks).toHaveCount(0)
  expect(await compare.boundingBox()).toEqual(stageBox)
  await expectHelp('실루엣만으로 무엇인지 읽히나요?')
  await expectHelp('표시 창에서 고칠 칸과 이유를 보냅니다.')
  const keep = notes.getByRole('group', { name: /^꼭 남길 디테일/ })
  await expect(keep.getByRole('checkbox')).toHaveCount(2)
  await keep.getByRole('checkbox', { name: 'orange eyes', exact: true }).check()
  await expect(keep).toContainText('꼭 남길 디테일 (1/2)')
  await details.click()
  const sheets = notes.locator('.mk-touch-sheets')
  await expect(sheets).toHaveCount(0)
  await details.click()
  await expect(notes).toContainText(/눈: 주황 눈을 2px로\s*· 2칸/)
  await expect(notes).toContainText(/칼날 끝 정리\s*· 1칸/)
  await expect(sheets.getByRole('img')).toHaveCount(4)
  await expect(sheets.getByRole('img', { name: '4배 · 어두운 바탕', exact: true })).toBeVisible()
  await expectNoPageScroll()
  await details.click()
  await expect(sheets).toHaveCount(0)
  // Looking decides nothing: only the pick the fixture had.
  expect((JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions).toHaveLength(1)
  const review = page.getByRole('region', { name: '사람이 볼 것 (선택)', exact: true })
  await expect(review).toContainText('답하지 않아도 확정할 수 있습니다. 이상함을 고르면 다시 요청의 고칠 점에 들어갑니다.')
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
  const firstCheck = review.getByRole('listitem').filter({ hasText: '손잡이와 손' })
  await expect(review.getByRole('listitem')).toHaveCount(3)
  await paint.click()
  await details.click()
  await eyes.click()
  await expect(marks).toHaveCount(1)
  await expect(firstCheck).toContainText('픽셀 그림')
  await expect(firstCheck).not.toContainText('(2, 2)')
  await firstCheck.getByRole('button', { name: '위치 보기', exact: true }).click()
  await expect(marks).toHaveCount(0)
  await expect(compare.getByRole('img', { name: '사람이 볼 위치', exact: true }).locator('.stage-mark')).toBeVisible()
  await expect(firstCheck).not.toContainText('아직 고르지 않음')
  const checkHeight = (await firstCheck.boundingBox())?.height
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  const notice = redo.locator('.mk-human-check-redo-note')
  await expect(notice.getByText('이상함으로 표시한 항목 없음', { exact: true })).toBeVisible()
  const noticeHeight = (await notice.boundingBox())?.height
  await firstCheck.getByRole('button', { name: '이상함', exact: true }).click()
  await expect(firstCheck).toContainText('이상함으로 표시함')
  expect((await firstCheck.boundingBox())?.height).toBe(checkHeight)
  expect((await notice.boundingBox())?.height).toBe(noticeHeight)
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
  await expect(notice.getByText('이상함 1개가 다시 요청 이유에 함께 들어갑니다', { exact: true })).toBeVisible()
  await redo.getByRole('textbox').fill('손잡이를 조금 더 밝게')
  await redo.getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '04-touch', kind: 'redo', reason: '손잡이를 조금 더 밝게\n사람이 볼 것 · 이상함: 손잡이와 손 (04-touch/base.png · (2, 2)부터 3×3)'
  })
  const saved = page.getByRole('status').filter({ hasText: '저장한 결정' })
  await expect(saved).toHaveCSS('white-space', 'pre-wrap')
  expect(await saved.textContent()).toContain('손잡이를 조금 더 밝게\n사람이 볼 것')
})

test('관절: dragging snaps to picture pixels and saves a fix without changing the confirmed picture', async () => {
  const skeleton = writeNewProgress('05-joints', 'warning', {
    jointReview: ['어깨를 그림에 맞췄습니다.', '손목을 손잡이에 붙였습니다.', '두 발목이 그림 안에 있습니다.', '먼 발이 살짝 가려집니다.'].join('\n')
  })
  const row = stage('관절')
  await expect(row).toContainText('내 차례')
  await row.click()
  const canvas = page.getByRole('group', { name: '그림 위 관절', exact: true })
  await expectCompactReview(canvas, '확정')
  await expect(page.getByRole('button', { name: '전체 회전 점검', exact: true })).toHaveCount(0)
  await expect(page.locator('output')).toHaveCount(0)
  const opinion = page.getByText(/^에이전트의 검토 의견:/)
  await expect(opinion).toContainText('두 발목이 그림 안에 있습니다.')
  await expect(opinion).toHaveCSS('white-space', 'pre-wrap')
  const remainingOpinion = page.getByText('먼 발이 살짝 가려집니다.', { exact: true })
  await expect(remainingOpinion).toBeHidden()
  const moreOpinion = page.locator('.review-side').getByText('더 보기', { exact: true })
  await moreOpinion.click()
  await expect(remainingOpinion).toBeVisible()
  await moreOpinion.click()
  const redoPanel = page.getByRole('region', { name: '다시 요청', exact: true })
  const sendJoints = redoPanel.getByRole('button', { name: '옮긴 관절 위치로 다시 요청', exact: true })
  await expect(redoPanel.getByPlaceholder('예. 손목 관절을 한 칸 아래로')).toHaveValue('')
  await expect(redoPanel.getByText('관절을 끌어 옮기면 켜집니다', { exact: true })).toBeVisible()
  await expect(sendJoints).toBeDisabled()
  await expect(redoPanel.getByRole('button', { name: '글로만 다시 요청', exact: true })).toBeDisabled()
  const sendTop = await sendJoints.evaluate((button) => button.getBoundingClientRect().top - button.closest('.review-redo')!.getBoundingClientRect().top)
  const before = readFileSync(join(charDir(), '04-touch/base.png'))
  const joint = canvas.getByRole('button', { name: '머리 관절', exact: true })
  const dragJoint = async (name: string, dx: number, dy: number, grab = 0): Promise<void> => {
    const start = await canvas.getByRole('button', { name, exact: true }).boundingBox()
    const box = await canvas.boundingBox()
    if (start === null || box === null) throw new Error('관절 그림이 없습니다')
    const sx = box.width / skeleton.canvas[0]
    const sy = box.height / skeleton.canvas[1]
    const at: [number, number] = [start.x + start.width / 2 + grab * sx, start.y + start.height / 2]
    await page.mouse.move(...at)
    await page.mouse.down()
    await page.mouse.move(at[0] + dx * sx, at[1] + dy * sy, { steps: 4 })
    await page.mouse.up()
  }
  const [x, y] = skeleton.bones.find((b) => b.name === 'head')!.pivot
  for (const name of ['먼 손목 관절', '먼 발 관절', '가까운 발 관절', '무기 관절', '무기 끝', '머리 끝']) {
    await expect(canvas.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await expect(canvas.getByRole('button', { name: '먼 어깨 관절', exact: true })).toHaveCount(0)
  await dragJoint('머리 관절', 2.2, 1.2, 0.7)
  await expect(sendJoints).toBeEnabled()
  await expect(redoPanel.getByText('관절을 끌어 옮기면 켜집니다', { exact: true })).toHaveCount(0)
  expect(await sendJoints.evaluate((button) => button.getBoundingClientRect().top - button.closest('.review-redo')!.getBoundingClientRect().top)).toBe(sendTop)
  await expect(page.locator('output')).toContainText(`위치 ${x + 2}, ${y + 1}`)
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.')
  await row.click()
  await expect(page.locator('output')).toContainText(`위치 ${x + 2}, ${y + 1}`)
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.')
  // Another stage tab and back on the same attempt: the unsent joints come back (renderer 6, research/w26-poteto-renderer.md).
  // The circle's centre: a picked joint is drawn larger, and picking does not come back with the tab.
  const centre = async (): Promise<[number, number]> => { const box = (await joint.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] }
  const movedHead = await centre()
  await stage('픽셀 그림').click()
  await expect(canvas).toHaveCount(0)
  await row.click()
  await expect(page.getByRole('alert')).toContainText('바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.')
  await expect(sendJoints).toBeEnabled()
  await expect.poll(centre).toEqual(movedHead)
  await page.getByRole('button', { name: '관절 처음으로', exact: true }).click()
  await expect(sendJoints).toBeDisabled()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
  await expect(page.locator('output')).toHaveCount(0)
  await dragJoint('머리 관절', 2.2, 1.2, 0.7)
  const views = page.getByRole('group', { name: '관절 보기', exact: true })
  await views.getByRole('button', { name: '픽셀 그림', exact: true }).click()
  await expect(page.getByRole('group', { name: '픽셀 그림 보기', exact: true })).toBeVisible()
  await expect(canvas).toHaveCount(0)
  await views.getByRole('button', { name: '관절', exact: true }).click()
  await expect(page.locator('output')).toContainText(`위치 ${x + 2}, ${y + 1}`)
  await joint.focus()
  await joint.press('ArrowRight')
  const foot = skeleton.bones.find((b) => b.name === 'foot_far')!.pivot
  const wrist = skeleton.ik.arm_far.end
  const spec = JSON.parse(readFileSync(join(charDir(), 'spec.json'), 'utf8')) as CharacterSpecFile
  const tip = projectSide(spec.skeleton).bones.find((b) => b.name === 'weapon')!.end
  for (const [name, line, point, dx, dy] of [
    ['먼 발 관절', 'leg_far_lo', foot, 3, -2],
    ['먼 손목 관절', 'arm_far_lo', wrist, 1, -2],
    ['무기 끝', 'weapon', tip, -1, -2]
  ] as const) {
    await dragJoint(name, dx, dy)
    await expect(canvas.locator(`line[data-bone="${line}"]`)).toHaveAttribute('x2', String(point[0] + dx + 0.5))
    await expect(canvas.locator(`line[data-bone="${line}"]`)).toHaveAttribute('y2', String(point[1] + dy + 0.5))
  }
  await openRedo()
  // 2026-11-25 (U1 review): the cursor goes in the reason here too; the moved joints go with the request either way.
  await expect(page.getByLabel('고칠 점 (선택)', { exact: true })).toBeFocused()
  await expectCompactReview(canvas, '옮긴 관절 위치로 다시 요청')
  await page.getByLabel('고칠 점 (선택)', { exact: true }).fill('목 아래에 맞춰 주세요')
  await expectCompactReview(canvas, '옮긴 관절 위치로 다시 요청')
  await page.getByRole('button', { name: '옮긴 관절 위치로 다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-joints', kind: 'fix', edits: { joints: {
      head: [x + 3, y + 1], foot_far: [foot[0] + 3, foot[1] - 2],
      'arm_far.end': [wrist[0] + 1, wrist[1] - 2], 'weapon.tip': [tip[0] - 1, tip[1] - 2]
    } }, reason: '목 아래에 맞춰 주세요'
  })
  await expect(row).toContainText('에이전트 차례')
  await expect(page.locator('.mk-result')).toContainText('저장된 관절 위치입니다.')
  await expect(page.locator('output')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(readFileSync(join(charDir(), '04-touch/base.png'))).toEqual(before)
})

test('관절: a new attempt while 관절 is open drops the edits brought back from another tab, joints and warning together', async () => {
  // Review W26-2c-final 1: the canvas of the new attempt took the old attempt's edits as where it starts.
  writeNewProgress('05-joints')
  const row = stage('관절')
  await expect(row).toContainText('내 차례')
  await row.click()
  const canvas = page.getByRole('group', { name: '그림 위 관절', exact: true })
  const joint = canvas.getByRole('button', { name: '머리 관절', exact: true })
  const send = page.getByRole('region', { name: '다시 요청', exact: true }).getByRole('button', { name: '옮긴 관절 위치로 다시 요청', exact: true })
  const unsent = page.getByRole('alert').filter({ hasText: '바꾼 관절을 아직 보내지 않았습니다.' })
  const centre = async (): Promise<[number, number]> => { const box = (await joint.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] }
  await expect(joint).toBeVisible()
  const start = await centre()
  await joint.focus()
  await joint.press('ArrowRight')
  await joint.press('ArrowRight')
  await expect(unsent).toBeVisible()
  await stage('픽셀 그림').click()
  await expect(canvas).toHaveCount(0)
  await row.click()
  await expect(unsent).toBeVisible()
  await expect.poll(centre).not.toEqual(start)

  const file = join(charDir(), 'status.json')
  const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
  const joints = status.steps['05-joints']
  writeFileSync(file, JSON.stringify({ ...status, updatedAt: new Date().toISOString(),
    steps: { ...status.steps, '05-joints': { ...joints, attempt: joints.attempt + 1, endedAt: new Date().toISOString() } } }))
  await expect(unsent).toHaveCount(0)
  await expect(send).toBeDisabled()
  await expect.poll(centre).toEqual(start)
})

test('관절: the wheel zooms around the pointer, empty space pans at any zoom, a name shows under the pointer, and joints are added and removed', async () => {
  const { canvas: [pixelWidth] } = writeNewProgress('05-joints')
  const specBefore = readFileSync(join(charDir(), 'spec.json'))
  const skeletonBefore = readFileSync(join(charDir(), 'skeleton.json'))
  await stage('관절').click()
  // The files just written bring one more refresh about a second later (watch.ts RESCAN_SETTLE_MS); start after it.
  await page.waitForTimeout(1200)
  const canvas = page.getByRole('group', { name: '그림 위 관절', exact: true })
  const picture = page.locator('.mk-review-canvas .mk-img-stage')
  const names = picture.locator('.mk-joint-tag-text').getByText('머리 끝', { exact: true })
  await expect(names).toHaveCount(0)
  const headTip = await canvas.getByRole('button', { name: '머리 끝', exact: true }).boundingBox()
  if (headTip === null) throw new Error('머리 끝이 없습니다')
  await page.mouse.move(headTip.x + headTip.width / 2, headTip.y + headTip.height / 2)
  await expect(names).toHaveText('머리 끝')
  await page.mouse.move(0, 0)
  await expect(names).toHaveCount(0)
  // Empty space pans the fitted picture; the badge shows its scale in screen pixels per picture pixel.
  const badge = picture.locator('.mk-zoom-badge')
  const fitted = await canvas.boundingBox()
  const frame = await picture.boundingBox()
  if (fitted === null || frame === null) throw new Error('관절 그림이 없습니다')
  const fitPercent = `${Math.round(fitted.width / pixelWidth * 100)}%`
  await expect(badge).toHaveText(fitPercent)
  const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
    const b = await canvas.boundingBox()
    if (b === null) throw new Error('관절 그림이 없습니다')
    return b
  }
  const empty = { x: frame.x + 6, y: frame.y + 6 }
  const panBy = async (dx: number, dy: number): Promise<void> => {
    await page.mouse.move(empty.x, empty.y)
    await page.mouse.down()
    await page.mouse.move(empty.x + dx, empty.y + dy, { steps: 4 })
    await page.mouse.up()
  }
  await panBy(40, 30)
  await expect.poll(async () => { const b = await box(); return [Math.round(b.x - fitted.x), Math.round(b.y - fitted.y)] }).toEqual([40, 30])
  // The wheel zooms around the pointer, quick turns adding up from where the last one left; the stage keeps its height.
  const tip = canvas.getByRole('button', { name: '머리 끝', exact: true })
  const tipBox = await tip.boundingBox()
  if (tipBox === null) throw new Error('머리 끝이 없습니다')
  const at = { x: tipBox.x + tipBox.width / 2, y: tipBox.y + tipBox.height / 2 }
  await page.mouse.move(at.x, at.y)
  for (const dy of [-200, -200, -200, -200, 100]) await page.mouse.wheel(0, dy)
  await expect.poll(async () => (await box()).width).toBeGreaterThan(fitted.width * 3)
  // Within the pointer's own sub-pixel rounding, magnified by the zoom (a wrong anchor is off by tens of pixels).
  const still = await tip.boundingBox()
  expect(Math.abs((still?.x ?? 0) + (still?.width ?? 0) / 2 - at.x)).toBeLessThan(4)
  expect(Math.abs((still?.y ?? 0) + (still?.height ?? 0) / 2 - at.y)).toBeLessThan(4)
  expect(Math.round((await picture.boundingBox())?.height ?? 0)).toBe(Math.round(frame.height))
  await expect(badge).toHaveText(`${Math.round((await box()).width / pixelWidth * 100)}%`)
  const zoomed = await box()
  await panBy(-30, 20)
  await expect.poll(async () => { const b = await box(); return [Math.round(b.x - zoomed.x), Math.round(b.y - zoomed.y)] }).toEqual([-30, 20])
  // A double click fits and centres it again.
  await page.mouse.dblclick(empty.x, empty.y)
  await expect.poll(async () => { const b = await box(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width)] }).toEqual([Math.round(fitted.x), Math.round(fitted.y), Math.round(fitted.width)])
  await expect(badge).toHaveText(fitPercent)
  // Picking a joint with a hand that jiggles a pixel moves nothing, so the confirm button stays enabled.
  const pick = await canvas.getByRole('button', { name: '머리 끝', exact: true }).boundingBox()
  if (pick === null) throw new Error('머리 끝이 없습니다')
  await page.mouse.move(pick.x + pick.width / 2, pick.y + pick.height / 2)
  await page.mouse.down()
  await page.mouse.move(pick.x + pick.width / 2 + 1, pick.y + pick.height / 2, { steps: 2 })
  await page.mouse.up()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  // A joint continues past the picked tip; the weapon goes with its tip picked.
  await page.getByRole('button', { name: '관절 추가', exact: true }).click()
  await expect(canvas.getByRole('button', { name: '머리 1 끝', exact: true })).toBeVisible()
  await expect(canvas.getByRole('button', { name: '머리 끝', exact: true })).toHaveCount(0)
  await canvas.getByRole('button', { name: '무기 끝', exact: true }).click()
  await page.getByRole('button', { name: '관절 지우기', exact: true }).click()
  await expect(canvas.getByRole('button', { name: /^무기/ })).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('아직 보내지 않았습니다')
  await openRedo()
  await page.getByRole('button', { name: '옮긴 관절 위치로 다시 요청', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-joints', kind: 'fix', edits: { bones: [{ op: 'add', name: 'head_1', parent: 'head' }, { op: 'remove', name: 'weapon' }] }
  })
  const saved = (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)?.edits
  expect(saved && 'joints' in saved ? Object.keys(saved.joints).sort() : []).toEqual(['head_1', 'head_1.tip'])
  // skeleton.json (what the agent reads) follows; the request itself stays as sent.
  const written = JSON.parse(readFileSync(join(charDir(), 'skeleton.json'), 'utf8')) as SkeletonFile
  expect(written.bones.map((b) => b.name)).toContain('head_1')
  expect(written.bones.map((b) => b.name)).not.toContain('weapon')
  expect(written.slots.map((s) => s.part)).toContain('head_1')
  expect(readFileSync(join(charDir(), 'spec.json'))).toEqual(specBefore)
  await expect(canvas.getByRole('button', { name: '머리 1 끝', exact: true })).toBeVisible()
  await expect(canvas.getByRole('button', { name: /^무기/ })).toHaveCount(0)
  // The tests after this one start from the skeleton as sent.
  writeFileSync(join(charDir(), 'skeleton.json'), skeletonBefore)
})

test('부위 고치기: painted cells show at once in the receiving part, undo and erase work, and nothing is saved before 적용하기', async () => {
  const skeleton = writeNewProgress('06-parts')
  const row = stage('부위')
  await expect(row).toContainText('내 차례')
  await row.click()
  const picture = page.getByRole('region', { name: '검토 그림' })
  await expectCompactReview(picture, '확정하고 게임에 넣기')
  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  await expect(views.getByRole('button', { name: '부위 색', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await views.getByRole('button', { name: '원래 색', exact: true }).click()
  const plain = picture.getByRole('img', { name: '부위 원래 색', exact: true })
  await expect(plain).toBeVisible()
  await expect(picture.getByRole('img')).toHaveCount(1)
  const before = readFileSync(join(charDir(), '04-touch/base.png'))
  // 부위's 다시 요청 is a reason only now (2026-11-18): moving cells happens on the parts picture.
  await openRedo()
  const request = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(page.getByRole('combobox', { name: '고칠 부위', exact: true })).toHaveCount(0)
  await expect(request.getByRole('button', { name: '다시 요청', exact: true })).toBeDisabled()

  const fixing = page.getByRole('region', { name: '부위 고치기', exact: true })
  await expect(fixing.getByRole('button', { name: '부위 영역 넓히기', exact: true })).toBeDisabled()
  await views.getByRole('button', { name: '부위 색', exact: true }).click()
  const head = page.getByRole('region', { name: '부위 목록', exact: true }).getByRole('button', { name: '머리', exact: true })
  await head.click()
  await fixing.getByRole('button', { name: '머리 영역 넓히기', exact: true }).click()
  await expect(picture).toContainText('노란 테두리가 머리 영역')
  const tools = page.getByRole('toolbar', { name: '부위 고치기 도구', exact: true })
  const map = picture.getByRole('img', { name: '부위 색 지도', exact: true })
  const box = (await map.boundingBox())!
  const at = (x: number, y: number): [number, number] => [box.x + (x + 0.5) * box.width / skeleton.canvas[0], box.y + (y + 0.5) * box.height / skeleton.canvas[1]]
  const moved = map.locator('rect[data-move="head"]')
  const parts = skeleton.slots.flatMap((slot) => slot.part === null ? [] : [slot.part])
  // In writeNewProgress, the head's band starts just to the right of this column.
  const neighborX = Math.floor(parts.indexOf('head') * (skeleton.canvas[0] - 2) / parts.length) - 1
  await page.mouse.click(...at(0, 0))
  await expect(map.locator('rect[data-move]')).toHaveCount(0)
  await page.mouse.move(...at(neighborX, 4))
  await page.mouse.down()
  await page.mouse.move(...at(neighborX, 7))
  await page.mouse.up()
  await expect(moved).toHaveCount(4)
  await expect(page.getByRole('status').filter({ hasText: '옮길 칸 ' })).toContainText('머리 +4')
  // Each moved cell touches the head, so Alt can erase one without disconnecting the others.
  await page.keyboard.down('Alt')
  await page.mouse.click(...at(neighborX, 5))
  await page.keyboard.up('Alt')
  await expect(moved).toHaveCount(3)
  await tools.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect(moved).toHaveCount(4)
  await tools.getByRole('button', { name: '처음으로', exact: true }).click()
  await expect(moved).toHaveCount(0)
  await expect(tools.getByRole('button', { name: '적용하기', exact: true })).toBeDisabled()
  await tools.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect(moved).toHaveCount(4)
  await expect(tools.getByRole('button', { name: '적용하기', exact: true })).toBeEnabled()
  // Another stage tab and back on the same attempt: the unapplied cells come back (renderer 6).
  await stage('픽셀 그림').click()
  await expect(fixing).toHaveCount(0)
  await row.click()
  await expect(picture).toContainText('노란 테두리가 머리 영역')
  await expect(moved).toHaveCount(4)
  await expect(tools.getByRole('button', { name: '적용하기', exact: true })).toBeEnabled()
  // Shown at once, saved only by 적용하기 (the apply itself is covered with a stand-in tool runner in unit tests).
  expect((JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions).toHaveLength(0)
  await tools.getByRole('button', { name: '그만두기', exact: true }).click()
  await expect(map.locator('rect[data-move]')).toHaveCount(0)
  expect(readFileSync(join(charDir(), '04-touch/base.png'))).toEqual(before)
  // The next test starts with no pinned part.
  await head.click()
  await expect(head).toHaveAttribute('aria-pressed', 'false')
})

test('부위: hovering a part lights it on the whole picture; a pinned part or a suggestion opens the paint; rotation notes stay in 자세히', async ({}, testInfo) => {
  const skeleton = writeNewProgress('06-parts', 'warning', { weaponAdjacentSuspects: true })
  mkdirSync(join(charDir(), '02-pixel'), { recursive: true })
  writeFileSync(join(charDir(), '02-pixel/resample.json'), JSON.stringify({ actualHeight: 54 }))
  const row = stage('부위')
  await expect(row).toContainText('내 차례')
  await row.click()
  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  const picture = page.getByRole('region', { name: '검토 그림' })
  const map = picture.getByRole('img', { name: '부위 색 지도', exact: true })
  await expect(views.getByRole('button', { name: '부위 색', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expectCompactReview(map, '확정하고 게임에 넣기')
  await expect(page.getByText('작업 메모와 자동 검사', { exact: true })).toBeVisible()
  // The same picture twice is not offered: 합친 그림 = 기준 그림 is one line.
  await expect(views.getByRole('button', { name: '합친 그림', exact: true })).toHaveCount(0)
  await expect(page.locator('.mk-same')).toContainText('같음')
  for (const gone of ['부위 하나씩', '겹침 순서', '전체 회전', '연결 점검']) await expect(page.getByRole('button', { name: gone, exact: true })).toHaveCount(0)
  // A later shared flex rule used to put the tabs and select on one overflowing line.
  for (const [width, height] of [[1440, 960], [1280, 960], [1100, 960], [1100, 720]]) {
    await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), { width, height })
    await expect.poll(() => page.evaluate(() => globalThis.innerWidth)).toBe(width)
    await expect.poll(() => views.evaluate((el) => {
      const box = el as unknown as { clientWidth: number; scrollWidth: number }
      return box.scrollWidth - box.clientWidth
    })).toBeLessThanOrEqual(0)
    const overflow = await page.locator('html').evaluate((el) => {
      const box = el as unknown as { clientWidth: number; scrollWidth: number }
      return box.scrollWidth - box.clientWidth
    })
    expect(overflow).toBeLessThanOrEqual(0)
    const pictureBox = (await picture.boundingBox())!
    const reviewBox = (await page.locator('.review-side').boundingBox())!
    const overlapWidth = Math.min(pictureBox.x + pictureBox.width, reviewBox.x + reviewBox.width) - Math.max(pictureBox.x, reviewBox.x)
    const overlapHeight = Math.min(pictureBox.y + pictureBox.height, reviewBox.y + reviewBox.height) - Math.max(pictureBox.y, reviewBox.y)
    expect(overlapWidth > 0 && overlapHeight > 0).toBe(false)
    await page.screenshot({ path: testInfo.outputPath(`parts-compact-${width}x${height}.png`) })
  }
  await expectNoPageScroll()
  const legend = page.getByRole('region', { name: '부위 목록', exact: true })
  await expect(legend.getByRole('listitem')).toHaveCount(13)
  await expect(legend.getByRole('listitem').first()).toContainText('먼 아래팔')
  await expect(legend.getByRole('listitem').first()).toContainText('섞인 듯한 칸 2')
  await expect(legend.getByRole('listitem').last()).toHaveText('무기')
  // Suspect cells are hidden until their item or their part is hovered: then the part they are in is outlined in yellow
  // and the part they may belong to in sky blue.
  const pink = map.locator('rect[fill="#ff00c8"]')
  await expect(pink).toHaveCount(0)
  const suspectItem = page.getByRole('region', { name: '부위 배정 확인', exact: true }).getByRole('listitem').first()
  await suspectItem.hover()
  await expect(pink).toHaveCount(2)
  await expect(map.locator('g[data-lit="arm_far_lo"]')).toHaveCount(1)
  await expect(map.locator('g[data-counterpart="weapon"] rect[data-outline="#5fd4ff"]')).toHaveCount(1)
  await expect(picture).toContainText('분홍 2칸은 하늘색 테두리 부위(무기) 것일 수 있습니다')
  await page.mouse.move(0, 0)
  await expect(pink).toHaveCount(0)
  await expect(map.locator('g[data-counterpart]')).toHaveCount(0)
  await legend.getByRole('button', { name: /^먼 아래팔/ }).hover()
  await expect(pink).toHaveCount(2)
  await expect(map.locator('g[data-counterpart="weapon"]')).toHaveCount(1)
  await page.mouse.move(0, 0)

  // List hover: the head is drawn on top with its outline and joint; the bands overlap, so its hidden fill is hatched.
  const head = legend.getByRole('button', { name: '머리', exact: true })
  await head.hover()
  await expect(map.locator('g[data-lit="head"]')).toHaveCount(1)
  await expect(map.locator('circle')).toHaveCount(1)
  await expect(map.locator('g[data-lit="head"] rect[data-hidden-fill]')).toHaveCount(1)
  await expect(pink).toHaveCount(0)
  await expect(map.locator('image[data-part="weapon"]')).toHaveAttribute('opacity', '0.25')
  await expect(picture).toContainText('빗금은 가려진 곳을 채운 칸')
  await page.mouse.move(0, 0)
  await expect(map.locator('g[data-lit]')).toHaveCount(0)
  await expect(map.locator('image[data-part="weapon"]')).toHaveAttribute('opacity', '1')

  // Picture hover: the front-most part under the pointer is lit, named beside it and marked in the list; a click pins it.
  // (The stage never scrolls since 2026-11-25: the picture is in view without scrolling the page back up.)
  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(map.locator('g[data-lit]')).toHaveCount(1)
  const lit = await map.locator('g[data-lit]').getAttribute('data-lit')
  const tooltip = picture.getByRole('tooltip')
  await expect(tooltip.locator('.mk-part-label')).not.toHaveText('')
  await expect(tooltip.locator('code')).toHaveText(lit!)
  await expect(page.locator('.read-bar code')).toHaveText(lit!)
  await page.mouse.down()
  await page.mouse.up()
  await page.mouse.move(0, 0)
  await expect(map.locator('g[data-lit]')).toHaveAttribute('data-lit', lit!)
  await expect(legend.getByRole('button', { pressed: true })).toHaveCount(1)
  expect(await map.boundingBox()).toEqual(box)
  // A click on an empty cell (the transparent top-left corner) lets go of the pinned part.
  await page.mouse.move(box.x + 1, box.y + 1)
  await page.mouse.down()
  await page.mouse.up()
  await page.mouse.move(0, 0)
  await expect(map.locator('g[data-lit]')).toHaveCount(0)
  await expect(legend.getByRole('button', { pressed: true })).toHaveCount(0)

  // The list supports keyboard pinning in all three views. The layer stack stays in its own order.
  for (const label of ['부위 색', '원래 색', '겹쳐 보기']) {
    await views.getByRole('button', { name: label, exact: true }).click()
    await head.focus()
    await head.press('Enter')
    await expect(head).toHaveAttribute('aria-pressed', 'true')
    await expect(tooltip.locator('.mk-part-label')).toHaveText('머리')
    await expect(tooltip.locator('code')).toHaveText('head')
    await expect(page.locator('.read-bar code')).toHaveText('head')
    await head.press('Enter')
  }
  await views.getByRole('button', { name: '부위 색', exact: true }).click()

  // As on 관절: the wheel zooms around the pointer, a drag pans without pinning, and a double click fits the picture again.
  const badge = picture.locator('.mk-zoom-badge')
  const fitPercent = `${Math.round(box.width / skeleton.canvas[0] * 100)}%`
  await expect(badge).toHaveText(fitPercent)
  const middle: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(...middle)
  await page.mouse.wheel(0, -400)
  await expect.poll(async () => (await map.boundingBox())!.width).toBeGreaterThan(box.width * 1.5)
  const zoomed = (await map.boundingBox())!
  await expect(badge).toHaveText(`${Math.round(zoomed.width / skeleton.canvas[0] * 100)}%`)
  // The picture point under the pointer stays under it.
  expect(Math.abs((middle[0] - zoomed.x) / zoomed.width - (middle[0] - box.x) / box.width)).toBeLessThan(0.02)
  await page.mouse.down()
  await page.mouse.move(middle[0] + 40, middle[1] + 20, { steps: 4 })
  await page.mouse.up()
  const panned = (await map.boundingBox())!
  expect(Math.abs(panned.x - zoomed.x - 40)).toBeLessThanOrEqual(1)
  expect(Math.abs(panned.y - zoomed.y - 20)).toBeLessThanOrEqual(1)
  await expect(legend.getByRole('button', { pressed: true })).toHaveCount(0)
  await page.mouse.dblclick(...middle)
  await expect(badge).toHaveText(fitPercent)
  await expect.poll(async () => Math.abs((await map.boundingBox())!.x - box.x)).toBeLessThanOrEqual(1)
  await page.mouse.move(0, 0)

  // The rotation checks are only notes behind 자세히; a warning does not block the confirm.
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeEnabled()
  const notes = (await openStageDetails('부위')).getByRole('region', { name: '회전 점검', exact: true })
  await expect(notes).toContainText('확정을 막지 않습니다')
  await expect(notes).toContainText('변환한 그림의 키는 54px입니다.')
  await notes.getByRole('group', { name: '돌려 본 연결', exact: true }).getByRole('button', { name: '가까운 아래팔 ↔ 가까운 위팔', exact: true }).click()
  await expect(notes.getByRole('img', { name: '가까운 아래팔 연결 확인', exact: true })).toBeVisible()
  await expect(notes).toContainText('회전 후 관절 주변에서 비게 된 픽셀 최대 2개')
  await closeStageDetails('부위')

  // A pinned part starts 부위 고치기 receiving cells; a suggestion puts its cells on the suggested part at once.
  await head.click()
  await expect(head).toHaveAttribute('aria-pressed', 'true')
  const fixing = page.getByRole('region', { name: '부위 고치기', exact: true })
  const expandHead = fixing.getByRole('button', { name: '머리 영역 넓히기', exact: true })
  await expect(expandHead).toBeEnabled()
  await expandHead.click()
  await expect(picture).toContainText('노란 테두리가 머리 영역')
  const before = readFileSync(join(charDir(), '04-touch/base.png'))
  await page.getByRole('region', { name: '부위 배정 확인', exact: true }).getByRole('button', { name: '무기 부위로 고치기', exact: true }).click()
  await expect(legend.getByRole('button', { name: '무기', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('rect[data-move="weapon"]')).toHaveCount(2)
  await expect(page.getByRole('status').filter({ hasText: '옮길 칸 ' })).toContainText('무기 +2')
  await expectCompactReview(map, '확정하고 게임에 넣기')
  expect((JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions).toHaveLength(0)
  expect(readFileSync(join(charDir(), '04-touch/base.png'))).toEqual(before)
})

test('부위: rotation failures ask no reason; a recombined picture that differs from the confirmed one blocks the confirm', async () => {
  writeNewProgress('06-parts', 'fail')
  const differs = JSON.parse(readFileSync(join(charDir(), 'status.json'), 'utf8')) as StatusFile
  differs.updatedAt = new Date(Date.now() + 1000).toISOString()
  differs.steps['06-parts'].checks = differs.steps['06-parts'].checks.map((c) => c.id === 'recompose' ? { ...c, ok: false, detail: '기준 그림과 차이 3px' } : c)
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(differs, null, 2))
  const row = stage('부위')
  await expect(row).toContainText('내 차례')
  await row.click()
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  await expect(page.locator('.mk-same')).toContainText('다름')
  await expect(page.locator('.mk-same')).toContainText('차이 3px')
  // Five views: the two pictures to compare are in 다른 보기 (the 보기 줄 keeps three buttons, U2 review).
  await views.getByRole('button', { name: '다른 보기' }).click()
  await expect(page.getByRole('menu', { name: '다른 보기' }).getByRole('menuitemradio')).toHaveText(['합친 그림', '기준 그림'])
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)

  const same = JSON.parse(readFileSync(join(charDir(), 'status.json'), 'utf8')) as StatusFile
  same.updatedAt = new Date(Date.now() + 2000).toISOString()
  same.steps['06-parts'].checks = same.steps['06-parts'].checks.map((c) => c.id === 'recompose' ? { ...c, ok: true, detail: '합친 그림과 기준 그림이 같습니다.' } : c)
  writeFileSync(join(charDir(), 'status.json'), JSON.stringify(same, null, 2))
  await expect(confirm).toBeEnabled()
  await expect(page.getByRole('textbox', { name: '그대로 확정할 이유', exact: true })).toHaveCount(0)
  await expect(views.getByRole('button', { name: '다른 보기' })).toHaveCount(0)
  await expect(views.getByRole('button', { name: '합친 그림', exact: true })).toHaveCount(0)
  const before = readFileSync(join(charDir(), '04-touch/base.png'))
  const statusBefore = readFileSync(join(charDir(), 'status.json'))
  await confirm.click()
  // No role dialog: the app remembers the role chosen for this asset earlier in the session (게이트 2 test).
  await expect(page.getByRole('dialog', { name: '에셋 역할 고르기' })).toHaveCount(0)
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '06-parts', kind: 'confirm', reason: null
  })
  expect(readFileSync(join(charDir(), '04-touch/base.png'))).toEqual(before)
  // 2026-11-14: the last confirm is also 게임에 넣기. status.py prepare records the confirm (the agent's own tool, no
  // agent session), then the asset is registered; the picture is still the confirmed one.
  const registered = join(game, 'assets', 'characters', CHAR)
  await expect.poll(() => existsSync(registered)).toBe(true)
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'status.json'), 'utf8')) as StatusFile).steps['06-parts'].state).toBe('done')
  await expect(page.getByRole('heading', { name: CHAR, exact: true })).toBeVisible()
  // Put the fixture back for the next tests: not registered, the step waiting for review again.
  rmSync(registered, { recursive: true, force: true })
  writeFileSync(join(charDir(), 'status.json'), statusBefore)
  const cards = (await library()).locator(`[data-card="make:${CHAR}"]`)
  await expect(cards).toHaveCount(1)
  await cards.click()
})

test('부위: missing layers fall back to part cells and old checks stay readable', async () => {
  writeNewProgress('06-parts')
  rmSync(join(charDir(), '06-parts/layers/head.png'))
  rmSync(join(charDir(), '06-parts/layers/weapon.png'))
  rmSync(join(charDir(), '06-parts/parts/weapon.json'))
  rmSync(join(charDir(), '06-parts/checks.json'))
  await expect(stage('부위')).toContainText('내 차례')
  await stage('부위').click()
  const legend = page.getByRole('region', { name: '부위 목록', exact: true })
  await expect(legend.getByRole('button', { name: '무기', exact: true })).toBeDisabled()
  await legend.getByRole('button', { name: '머리', exact: true }).click()
  await page.mouse.move(0, 0)
  await expect(page.getByRole('img', { name: '부위 색 지도', exact: true }).locator('g[data-lit="head"]')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '검토 그림' })).toContainText('일부 부위 그림이 없습니다')
  const edits = page.getByRole('region', { name: '부위 고치기', exact: true })
  await expect(edits).toContainText('일부 부위 파일이 없어 칸을 옮길 수 없습니다.')
  await expect(edits.getByRole('button', { name: '머리 영역 넓히기', exact: true })).toBeDisabled()
  await expect(page.getByRole('region', { name: '부위 배정 확인', exact: true })).toContainText('섞인 칸을 찾는 검사를 아직 하지 않았습니다.')
  await expect((await openStageDetails('부위')).getByRole('region', { name: '회전 점검', exact: true })).toContainText('연결 검사 기록이 없습니다.')
  await closeStageDetails('부위')
  await stage('관절').click()
  await expect(page.getByRole('button', { name: '전체 회전 점검', exact: true })).toHaveCount(0)
})

test('부위: a failed attempt shows read-only parts and falls back to saved pictures', async () => {
  const holdReview = await app.evaluateHandle(({ ipcMain }, channel) => {
    type Handler = Parameters<typeof ipcMain.handle>[1]
    const original = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)!
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => { release = resolve })
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (event, ...args) => {
      await released
      return original(event, ...args)
    })
    return () => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, original)
      release()
    }
  }, IPC.makerPartReview)

  writeNewProgress('06-parts')
  rmSync(join(charDir(), `06-parts/${CHAR}.aseprite`))
  const statusPath = join(charDir(), 'status.json')
  const status = JSON.parse(readFileSync(statusPath, 'utf8')) as StatusFile
  const failed = status.steps['06-parts']
  Object.assign(failed, { state: 'failed', cause: 'tool', message: '부위 검사에 실패했습니다.' })
  failed.checks = [{ id: 'crumbs', ok: false, detail: '몸통에 부스러기 1칸이 남았습니다.' }]
  function writeFailure(): void {
    const ended = new Date(Math.max(Date.now(), Date.parse(status.updatedAt)) + 1000).toISOString()
    status.updatedAt = failed.endedAt = ended
    writeFileSync(statusPath, JSON.stringify(status))
  }
  writeFailure()

  await openMade(CHAR)
  await expect(stage('부위')).toContainText('멈춤')
  await stage('부위').click()
  const views = page.getByRole('group', { name: '그림 보기', exact: true })
  const picture = page.getByRole('region', { name: '검토 그림', exact: true })
  const map = picture.getByRole('img', { name: '부위 색 지도', exact: true })
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  const send = redo.getByRole('button', { name: '다시 요청', exact: true })
  const stageBox = picture.locator('.mk-img-stage')
  const positions = () => Promise.all([nextTask(), views, stageBox, send].map((locator) => locator.boundingBox()))
  let before: Awaited<ReturnType<typeof positions>>
  try {
    await expect(picture).toHaveAttribute('aria-busy', 'true')
    for (const name of ['부위 색', '원래 색', '겹쳐 보기']) {
      await expect(views.getByRole('button', { name, exact: true })).toBeDisabled()
    }
    await expect(send).toBeVisible()
    before = await positions()
  } finally {
    await holdReview.evaluate((release) => release())
    await holdReview.dispose()
  }

  await expect(map).toBeVisible()
  await expect(page.getByRole('region', { name: '부위 목록', exact: true })).toBeVisible()
  await expect.poll(positions).toEqual(before)
  await expect(page.getByRole('button', { name: /확정하고 게임에 넣기|부위 고치기/ })).toHaveCount(0)
  const edits = page.getByRole('region', { name: '부위 고치기', exact: true })
  await expect(edits).toContainText('부위 Aseprite 파일을 읽을 수 없습니다.')
  await expect(edits.getByRole('button', { name: '올가미로 고르기', exact: true })).toBeDisabled()
  await expect(await openStageDetails('부위')).toContainText('몸통에 부스러기 1칸이 남았습니다.')
  await closeStageDetails('부위')

  rmSync(join(charDir(), '06-parts/layers/weapon.png'))
  rmSync(join(charDir(), '06-parts/parts/weapon.json'))
  failed.attempt += 1
  writeFailure()
  await expect(picture.getByRole('img', { name: '합친 그림', exact: true })).toBeVisible()
  await expect(views.getByRole('button', { name: '부위 하나씩', exact: true })).toBeVisible()
  await expect(map).toHaveCount(0)
  await expect(page.getByRole('region', { name: '부위 목록', exact: true })).toHaveCount(0)
  const after = await positions()
  expect(after[0]).toEqual(before[0])
  expect(after[2]).toEqual(before[2])
  expect(after[3]).toEqual(before[3])

  failed.checks = []
  writeFailure()
  await expect(await openStageDetails('부위')).toContainText('저장된 검사 결과가 없습니다.')
  await closeStageDetails('부위')
  await redo.getByRole('textbox').fill('가려진 몸통을 다시 나눠 주세요.')
  await send.click()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    kind: 'redo', step: '06-parts'
  })
})

test('관절로 돌아가기: from 부위 the confirmed joints open again; joining a part keeps the joints and sends a fix', async () => {
  writeNewProgress('06-parts')
  const skeletonBefore = readFileSync(join(charDir(), 'skeleton.json'))
  const row = stage('부위')
  await expect(row).toContainText('내 차례')
  await row.click()
  await stage('관절').click()
  const canvas = page.getByRole('group', { name: '그림 위 관절', exact: true })
  await expect(canvas).toBeVisible()
  await expectHelp('부위를 확인하는 중에도 관절을 고칠 수 있습니다')
  const actions = page.getByRole('toolbar', { name: '고른 관절 편집' })
  await expect(actions).toHaveCount(0)
  await expect(page.locator('.mk-part-count')).toHaveText('부위 13개')
  await canvas.getByRole('button', { name: '가까운 아래팔 관절', exact: true }).focus()
  const joinButton = actions.getByRole('button', { name: '부위 합치기', exact: true })
  await expect(joinButton).toBeEnabled()
  await expect(joinButton).toHaveAttribute('title', '가까운 아래팔 부위를 가까운 위팔 부위에 합칩니다')
  await joinButton.click()
  await expect(page.locator('.mk-part-count')).toHaveText('부위 12개')
  await expect(page.getByText('가까운 아래팔 · 가까운 위팔 부위', { exact: true })).toBeVisible()
  await expect(canvas.locator('line[data-bone="arm_near_lo"]')).toBeVisible()
  // Joined, the same joint offers to split it off again; the joints themselves are all still there.
  await expect(actions.getByRole('button', { name: '부위 나누기', exact: true })).toBeEnabled()
  await expect(canvas.getByRole('button', { name: '가까운 아래팔 관절', exact: true })).toBeVisible()
  await openRedo()
  await page.getByRole('button', { name: '옮긴 관절 위치로 다시 요청', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-joints', kind: 'fix', edits: { joints: {}, bones: [{ op: 'join', name: 'arm_near_lo', into: 'arm_near_up' }] }
  })
  const written = JSON.parse(readFileSync(join(charDir(), 'skeleton.json'), 'utf8')) as SkeletonFile
  expect(written.slots.map((s) => s.part)).not.toContain('arm_near_lo')
  expect(written.slots.find((s) => s.part === 'arm_near_up')?.bones).toContain('arm_near_lo')
  expect(written.bones.map((b) => b.name)).toContain('arm_near_lo')
  await expect(stage('관절')).toContainText('에이전트 차례')
  // The tests after this one start from the skeleton as sent.
  writeFileSync(join(charDir(), 'skeleton.json'), skeletonBefore)
})

test('관절 다시 요청: later parts wait and cannot complete until the joints and parts are reviewed again', async () => {
  writeNewProgress('06-parts')
  const status = JSON.parse(readFileSync(join(charDir(), 'status.json'), 'utf8')) as StatusFile
  const save = (): void => {
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(charDir(), 'status.json'), JSON.stringify(status))
  }
  for (const step of Object.values(status.steps)) step.state = 'done'
  save()
  const joints = stage('관절')
  const parts = stage('부위')
  const complete = stage('게임에 들어감')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'current')
  await complete.click()
  const legend = page.getByRole('region', { name: '부위 목록', exact: true })
  await expect(legend.getByRole('listitem')).toHaveCount(13)
  await legend.getByRole('button', { name: '머리', exact: true }).click()
  await expectCompactReview(page.getByRole('img', { name: '부위 색 지도', exact: true }), '에셋 관리')
  await expect(page.getByRole('region', { name: '부위 고치기', exact: true })).toHaveCount(0)
  const from = page.getByRole('group', { name: '어디부터 다시' })
  await expect(from.getByRole('button')).toHaveCount(4)
  await expect(from.getByRole('button', { name: '4 부위' })).toHaveAttribute('aria-pressed', 'true')
  await from.getByRole('button', { name: '3 관절' }).click()
  await expect(page.getByRole('region', { name: '다시 요청', exact: true })).toContainText('뒤 단계인 부위도 다시 확인합니다.')
  await page.keyboard.press('KeyR')
  const reason = page.getByLabel('고칠 점', { exact: true })
  await expect(reason).toBeFocused()
  await reason.fill('발목을 그림에 맞춰 주세요')
  await reason.press('Tab')
  await page.keyboard.press('KeyR')
  await expect.poll(() => (JSON.parse(readFileSync(join(charDir(), 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-joints', kind: 'redo', reason: '발목을 그림에 맞춰 주세요'
  })
  await expectDecisionLayout()
  await expect(joints).toContainText('에이전트 차례')
  await expect(stageItem('부위')).toHaveAttribute('data-state', 'later')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'later')
  // These writes represent prepare and the agent, never an optimistic app-side confirmation.
  status.steps['05-joints'] = { ...status.steps['05-joints'], state: 'pending', attempt: 2, handled: ['d1'], outputs: [], checks: [] }
  const oldParts = status.steps['06-parts']
  status.steps['06-parts'] = { ...oldParts, state: 'pending', attempt: 2, outputs: [], checks: [] }
  save()
  await expect(stageItem('부위')).toHaveAttribute('data-state', 'later')
  await parts.click()
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toHaveCount(0)
  status.steps['05-joints'].state = 'needs_review'
  status.steps['05-joints'].outputs = [{ file: '05-joints/fit.json', label: '관절 위치' }]
  save()
  await expect(joints).toContainText('내 차례')
  await joints.click()
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await expectDecisionLayout()
  await expect(joints).toContainText('확정함')
  await expect(parts).toContainText('에이전트 차례')
  status.steps['05-joints'].state = 'done'
  status.steps['05-joints'].handled.push('d2')
  save()
  await expect(joints).toContainText('확정함')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'later')
  await parts.click()
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toHaveCount(0)
  status.steps['06-parts'] = { ...oldParts, attempt: 2, state: 'needs_review' }
  save()
  await expect(parts).toContainText('내 차례')
  await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
  // The screen was opened again, so the role chosen earlier is asked once more.
  await chooseRegistrationRole('enemy')
  // The earlier test removed the installed folder and kept its registration record.
  const registered = join(game, 'assets', 'characters', CHAR)
  const reinstall = page.getByRole('button', { name: '게임에 넣기', exact: true })
  await expect(reinstall).toHaveCount(0)
  await page.getByRole('button', { name: '이동한 등록본 찾기', exact: true }).click()
  await reinstall.click()
  await expect.poll(() => existsSync(registered)).toBe(true)
  const done = JSON.parse(readFileSync(join(charDir(), 'status.json'), 'utf8')) as StatusFile
  expect(done.steps['06-parts']).toMatchObject({ state: 'done', handled: expect.arrayContaining(['d3']) })
  await takeOutOfGame(CHAR)
})

test('부위 없는 캐릭터: 그림체 참고, two stages, and the pixel-picture confirm puts it in the game', async () => {
  const name = 'slime_pal'
  const form = await newAsset()
  await describeAsset('캐릭터', name, 'A small green slime with a leaf on its head')
  // New characters stop at the pixel picture: 디자인 and 픽셀 그림, whose confirm puts it in the game.
  await expect(form.getByRole('checkbox', { name: '팔다리를 따로 움직일 캐릭터 (관절·부위까지 만들기)', exact: true })).not.toBeChecked()
  await foldDetail()
  const order = form.getByRole('complementary', { name: '진행 순서' })
  await expect(order.getByRole('listitem')).toHaveCount(2)
  await expect(order.getByRole('listitem').last()).toContainText('확정하면 게임에 들어갑니다.')
  // 그림체 참고: a registered asset of this game; its confirmed picture goes with the design request (style only).
  const style = form.getByRole('combobox', { name: '그림체 참고', exact: true })
  await expect(style).toHaveValue('없음')
  await style.click()
  const knight = page.getByRole('option', { name: 'knight 캐릭터', exact: true })
  await expect(knight).toHaveCount(1)
  await knight.click()
  await expect(style).toBeFocused()
  await style.press('ArrowUp')
  await style.press('Home')
  await style.press('Enter')
  await expect(style).toHaveValue('없음')
  await style.click()
  await knight.click()
  await expectHelp('그림체만 따라 그리고 모양·자세는 따르지 않습니다.')
  await startMaking()
  const dir = join(game, 'art', 'make', name)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as CharacterSpecFile
  expect([spec.parts, spec.styleRef]).toEqual([false, 'knight'])
  expect(existsSync(join(dir, 'style-ref.png'))).toBe(true)
  const manifestBytes = readFileSync(join(dir, 'requests', 'manifest.json'))
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as ManifestFile
  expect(manifest.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch'])
  expect(manifest.steps.filter((s) => s.gate).map((s) => s.id)).toEqual(['04-touch'])
  expect(readFileSync(join(dir, 'requests', '01-design.md'), 'utf8')).toContain('style-ref.png')
  // The pills follow the request: 디자인 → 픽셀 그림 → 게임에 들어감, no 관절 or 부위.
  await expect(stageList().getByRole('listitem')).toHaveCount(3)
  await expect(stage('관절')).toHaveCount(0)
  await expect(stage('부위')).toHaveCount(0)

  // The agent made the pixel picture (as /make records it): 픽셀 그림 is the last confirm.
  const png = new PNG({ width: 16, height: 16 })
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) png.data.set([82, 150, 77, 255], (y * 16 + x) * 4)
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  writeFileSync(join(dir, '04-touch', 'base.png'), PNG.sync.write(png))
  cpSync(join(EXAMPLE, 'art/make/slime_lava/04-touch/base.aseprite'), join(dir, '04-touch/base.aseprite'))
  mkdirSync(join(dir, '02-pixel'), { recursive: true })
  writeFileSync(join(dir, '02-pixel/pixel.png'), PNG.sync.write(new PNG({ width: 16, height: 16 })))
  const now = new Date().toISOString()
  const record = (state: StepRecord['state']): StepRecord => ({ state, attempt: 1, startedAt: now, endedAt: now, handled: [], outputs: [], candidates: [], checks: [], message: null })
  const status: StatusFile = {
    version: 1, char: name, manifestSha256: createHash('sha256').update(manifestBytes).digest('hex'), updatedAt: now,
    steps: {
      '01-design': record('done'), '02-pixel': { ...record('done'), outputs: [{ file: '02-pixel/pixel.png', label: '변환본' }] }, '03-clean': record('done'),
      '04-touch': { ...record('needs_review'), attempt: 3, outputs: [{ file: '04-touch/base.png', label: '기준 그림' }], checks: [{ id: 'fits', ok: true, detail: '그림이 칸에 맞습니다.' }] }
    }
  }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status, null, 2))
  await expect(stage('픽셀 그림')).toContainText('내 차례')
  await expect(page.getByRole('group', { name: '픽셀 그림 보기', exact: true }).locator('.mk-split-layer').getByRole('img', { name: '손질한 픽셀 그림', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toHaveCount(0)
  await expectEnterKeepsReview(dir)
  await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
  await chooseRegistrationRole('enemy')
  // status.py prepare records the confirm (no agent session) and the confirmed picture becomes the 기준 그림.
  const registered = join(game, 'assets', 'characters', name)
  await expect.poll(() => existsSync(join(registered, '기준그림.png'))).toBe(true)
  expect((JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile).steps['04-touch'].state).toBe('done')
  expect(readFileSync(join(registered, '기준그림.png'))).toEqual(readFileSync(join(dir, '04-touch', 'base.png')))
  await openRegisteredForRemake(name)
  const from = page.getByRole('group', { name: '어디부터 다시' })
  await expect(from.getByRole('button')).toHaveText(['1 디자인', '2 픽셀 그림'])
  await expect(from.getByRole('button', { name: '2 픽셀 그림' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: '다시 요청', exact: true })).toContainText('기준 그림이 바뀌면 등록한 동작과 맞지 않아 게임에 다시 넣을 수 없습니다.')
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo).toContainText('손질한 내용은 새 그림에 들어가지 않습니다. 이전 시도에 보관됩니다.')
  await redo.getByRole('textbox').fill('외곽선을 한 칸 줄여 주세요')
  await redo.getByRole('button', { name: '다시 요청', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1))
    .toMatchObject({ kind: 'redo', step: '02-pixel' })
  const tool = join(APP_DIR, '..', 'tools/make/status.py')
  execFileSync('python3', [tool, 'prepare', dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  execFileSync('python3', [tool, 'start', dir, '02-pixel'], { timeout: 60_000, killSignal: 'SIGKILL' })
  const archive = readFileSync(join(dir, '04-touch/_attempt-3/base.png'))
  expect(archive).not.toEqual(readFileSync(join(dir, '02-pixel/_attempt-1/pixel.png')))
  const previous = page.getByRole('img', { name: '지난 시도 · 2 픽셀 그림 3번째 · 고치기 전 손질본', exact: true })
  await expect(previous).toHaveAttribute('src', `data:image/png;base64,${archive.toString('base64')}`)
  rmSync(registered, { recursive: true, force: true })
})

test('새 에셋 무기: 설명에서 붙은 무기를 제안하고 직접 고른 방식을 요청에 씁니다', async () => {
  const form = await newAsset('캐릭터')
  await foldDetail()
  await describeAsset('캐릭터', 'pickaxe_hero', '곡괭이를 든 광부')
  const weapons = form.getByRole('radiogroup', { name: '무기', exact: true })
  await expect(weapons.getByRole('radio', { name: '그림에 붙은 무기', exact: true })).toBeChecked()
  await expect(weapons).toContainText('설명에 ‘곡괭이’')
  const detail = weapons.locator('.caption').first()
  const before = await weapons.boundingBox()
  await weapons.getByRole('radio', { name: '바꿔 끼우는 무기', exact: true }).check()
  await expect(detail).toHaveText('직접 고른 무기 방식을 씁니다.')
  expect((await weapons.boundingBox())?.height).toBe(before?.height)
  await form.getByRole('checkbox', { name: '팔다리를 따로 움직일 캐릭터 (관절·부위까지 만들기)', exact: true }).check()
  await startMaking()
  const dir = join(game, 'art', 'make', 'pickaxe_hero')
  expect(JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8'))).toMatchObject({ weapon: 'item', parts: true })
  expect(readFileSync(join(dir, 'requests/01-design.md'), 'utf8')).toContain('visible closed fist')
})

test('새 에셋 무기: 설명에 무기 낱말이 없어도 이유 줄 높이를 유지합니다', async () => {
  const form = await newAsset('캐릭터')
  await foldDetail()
  await describeAsset('캐릭터', 'cave_miner', '어두운 동굴을 탐험하는 광부')
  const weapons = form.getByRole('radiogroup', { name: '무기', exact: true })
  const detail = weapons.locator('.caption').first()
  const before = await detail.boundingBox()
  expect(before?.height).toBeGreaterThan(0)
  await weapons.getByRole('radio', { name: '그림에 붙은 무기', exact: true }).check()
  await expect(detail).toHaveText('직접 고른 무기 방식을 씁니다.')
  expect((await detail.boundingBox())?.height).toBe(before?.height)
})

test('새 에셋 무기: 손에 들 아이템에 캐릭터를 고르면 무기 자세 단계를 추가합니다', async () => {
  const form = await newAsset('아이템')
  await foldDetail()
  await describeAsset('아이템', 'miner_pickaxe', 'A small iron pickaxe.')
  await form.getByRole('radiogroup', { name: '손에 드는 물건' }).getByRole('radio', { name: '예', exact: true }).check()
  const order = page.getByRole('complementary', { name: '진행 순서' }).getByRole('listitem')
  await expect(order.last()).toContainText('확정하면 게임에 들어갑니다.')
  await form.getByRole('combobox', { name: /무기를 들 캐릭터/ }).selectOption('knight')
  await expect(order).toHaveCount(4)
  await expect(order.nth(2)).toContainText('아이콘의 잡는 점을 확정합니다.')
  await expect(order.filter({ hasText: '확정하면 게임에 들어갑니다.' })).toHaveCount(1)
  await expect(order.last()).toContainText('확정하면 게임에 들어갑니다.')
  await startMaking()
  const dir = join(game, 'art', 'make', 'miner_pickaxe')
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-item', '06-poses'])
  expect(readFileSync(join(dir, 'requests/06-poses.md'), 'utf8')).toContain('knight')

  const { item: { size } } = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as ItemSpecFile
  const icon = new PNG({ width: size, height: size })
  for (let x = 4; x <= 10; x++) icon.data.set([128, 128, 128, 255], (7 * size + x) * 4)
  const iconBytes = PNG.sync.write(icon)
  const heldPicture = new PNG({ width: 64, height: 68 })
  for (let y = 6; y < heldPicture.height - 1; y++) {
    heldPicture.data.set([128, 128, 128, 255], (y * heldPicture.width + 24) * 4)
  }
  PNG.bitblt(icon, heldPicture, 4, 7, 7, 1, 24, 19)
  const heldBytes = PNG.sync.write(heldPicture)
  const assertHeldPreview = async () => {
    const preview = page.getByRole('region', { name: '캐릭터가 무기를 쥔 모습' })
    for (const scale of [1, 4]) {
      const held = page.getByRole('img', { name: `knight 손에 쥔 무기 · ${scale}배` })
      const image = preview.locator(held)
      await expect.poll(async () => (await image.boundingBox())?.width).toBe(heldPicture.width * scale)
      expect((await image.boundingBox())?.height).toBe(heldPicture.height * scale)
      const tile = preview.locator('.mk-img-stage').filter({ has: held })
      const frame = (await tile.boundingBox())!
      const picture = (await image.boundingBox())!
      expect(picture.x).toBeGreaterThanOrEqual(frame.x)
      expect(picture.x + picture.width).toBeLessThanOrEqual(frame.x + frame.width)
      expect(picture.y).toBeGreaterThanOrEqual(frame.y)
      expect(picture.y + picture.height).toBeLessThanOrEqual(frame.y + frame.height)
      expect(await tile.evaluate((node) => ({
        x: node.scrollWidth - node.clientWidth,
        y: node.scrollHeight - node.clientHeight
      }))).toEqual({ x: 0, y: 0 })
    }
    return preview
  }
  // Focusing the grip may scroll the review. Compare its layout position within the scrollable content.
  const previewTop = (preview: Locator) => preview.evaluate((node) => {
    const container = node.parentElement!
    return node.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
  })
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  writeFileSync(join(dir, '04-touch/base.png'), iconBytes)
  writeFileSync(join(dir, 'miner_pickaxe.png'), iconBytes)
  writeFileSync(join(dir, 'miner_pickaxe.aseprite'), emptyAseprite())
  const grip = [4, 7]
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size, grip }))

  const now = new Date().toISOString()
  const passed = [{ id: 'fits', ok: true, detail: '1px 여백' }]
  const scaleNote = '캐릭터 키 36px · 무기 길이 6.0px (0.17) · 자루 두께 약 1px'
  const output05 = '05-item/review/held-character.png'
  mkdirSync(join(dir, '05-item/review'), { recursive: true })
  writeFileSync(join(dir, output05), heldBytes)
  const status: StatusFile = {
    version: 1, char: 'miner_pickaxe', updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map(({ id }): [string, StepRecord] => [id, {
      state: id === '05-item' ? 'needs_review' : id === '06-poses' ? 'pending' : 'done',
      attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [],
      outputs: id === '05-item' ? [{ file: 'miner_pickaxe.png', label: '아이콘' }, { file: 'item.json', label: '잡는 점' }, { file: output05, label: '쥔 모습' }] : [],
      checks: id === '05-item' ? [...passed, { id: 'weaponScale', ok: true, detail: scaleNote }] : [], message: null
    }]))
  }
  const statusFile = join(dir, 'status.json')
  writeFileSync(statusFile, JSON.stringify(status))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1100, height: 720 }))
  await stage('마무리').click()
  const preview05 = await assertHeldPreview()
  const zoomed05 = preview05.getByRole('img', { name: /4배$/ })
  await zoomed05.scrollIntoViewIfNeeded()
  await expect(zoomed05).toBeInViewport({ ratio: 1 })
  const preview05Top = await previewTop(preview05)
  const note = page.getByRole('region', { name: '아이템 마무리' }).getByText(scaleNote, { exact: true })
  await expect(note).toBeVisible()
  await page.getByRole('region', { name: '아이템 마무리' }).getByRole('button', { name: '잡는 점', exact: true }).press('ArrowRight')
  await expect(page.getByRole('button', { name: '잡는 점 되돌리기', exact: true })).toBeVisible()
  expect(await previewTop(preview05)).toBe(preview05Top)
  await page.getByRole('button', { name: '잡는 점 되돌리기', exact: true }).click()
  await page.getByRole('button', { name: '확정', exact: true }).click()

  const poseDir = join(dir, '06-poses')
  const ref = join(poseDir, 'poses-ref.png')
  await expect.poll(() => existsSync(ref)).toBe(true)
  const { width: refWidth, height: refHeight } = PNG.sync.read(readFileSync(ref))
  expect(refWidth / refHeight).toBe(4)
  for (const pose of WEAPON_POSES) expect(existsSync(join(poseDir, `ref-${pose}.png`))).toBe(true)

  const tool = join(APP_DIR, '..', 'tools/make/status.py')
  execFileSync('python3', [tool, 'prepare', dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  const reviewed = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  expect(reviewed.steps['05-item'].state).toBe('done')
  const sheet = new PNG({ width: size * 4, height: size })
  WEAPON_POSES.forEach((_, cell) => PNG.bitblt(icon, sheet, 0, 0, size, size, cell * size, 0))
  const sheetBytes = PNG.sync.write(sheet)
  const sheetName = 'miner_pickaxe.poses.png'
  const aseName = 'miner_pickaxe-poses.aseprite'
  const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) => [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip, tip: [10, 7] }]))
  const item = { size, grip, poseSet: { version: 1, sheet: sheetName, poses, madeFor: 'knight' } }
  writeFileSync(join(poseDir, sheetName), sheetBytes)
  writeFileSync(join(poseDir, aseName), emptyAseprite())
  writeFileSync(join(poseDir, 'item.json'), JSON.stringify(item))
  mkdirSync(join(poseDir, 'review'), { recursive: true })
  writeFileSync(join(poseDir, 'review/held-character.png'), heldBytes)
  Object.assign(reviewed.steps['06-poses'], {
    state: 'needs_review', endedAt: new Date().toISOString(), checks: passed,
    outputs: [sheetName, aseName, 'item.json', 'review/held-character.png'].map((file) => ({ file: `06-poses/${file}`, label: file }))
  })
  writeFileSync(statusFile, JSON.stringify(reviewed))
  await stage('무기 자세').click()
  const output = page.getByRole('region', { name: '무기 자세', exact: true })
  const stages = output.locator('.mk-weapon-poses .mk-img-stage')
  await expect(stages).toHaveCount(4)
  const assertUnclipped = async (scale: number) => {
    await output.getByRole('button', { name: `${scale}배`, exact: true }).click()
    for (const stage of await stages.all()) {
      const svg = stage.locator('svg')
      await expect(svg).toHaveAttribute('width', String(size * scale))
      const box = await stage.boundingBox()
      const picture = await svg.boundingBox()
      expect(picture!.height).toBe(size * scale)
      expect(picture!.y).toBeGreaterThanOrEqual(box!.y)
      expect(picture!.y + picture!.height).toBeLessThanOrEqual(box!.y + box!.height)
    }
  }
  await assertUnclipped(1)
  await assertUnclipped(4)
  const preview06 = await assertHeldPreview()
  const preview06Top = await previewTop(preview06)
  const marker = output.getByRole('button', { name: '들기 잡는 점', exact: true })
  await marker.scrollIntoViewIfNeeded()
  const point = (await marker.boundingBox())!
  const x = point.x + point.width / 2
  const y = point.y + point.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 4, y)
  await page.mouse.up()
  await expect(marker).toHaveAttribute('cx', String(grip[0] + 1.5))
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  await expect(confirm).toBeDisabled()
  expect(await previewTop(preview06)).toBe(preview06Top)
  await output.getByRole('button', { name: '잡는 점 되돌리기', exact: true }).click()
  await confirm.click()
  await chooseRegistrationRole('item')

  const registered = join(game, 'assets/characters/miner_pickaxe')
  await expect.poll(() => existsSync(join(registered, sheetName))).toBe(true)
  expect(readFileSync(join(registered, sheetName))).toEqual(sheetBytes)
  expect(JSON.parse(readFileSync(join(registered, 'item.json'), 'utf8'))).toEqual(item)
  expect(readFileSync(join(registered, 'miner_pickaxe.png'))).toEqual(iconBytes)
})

test('아이템: 새 에셋 → 크기 → 기준 → 요청 저장 writes an item request without skeleton files', async () => {
  const assets = await library()
  await expect(assets.getByRole('heading', { name: '에셋', exact: true })).toBeVisible()
  await expect(assets.locator('[data-card="registered:knight"]')).toContainText('캐릭터')
  const form = await newAsset('아이템')
  await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8')).view).toBe('quarter')
  await describeAsset('아이템', 'iron_sword', 'A short iron sword with a red gem.')
  await expect(form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: '아이템', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // 자세히 정하기's panel covers the right of the form: folded to choose the size, opened again for the draft.
  await foldDetail()
  await form.getByRole('radiogroup', { name: '아이콘 크기' }).getByRole('radio', { name: '24px', exact: true }).check()
  await form.getByRole('radiogroup', { name: '손에 드는 물건' }).getByRole('radio', { name: '예', exact: true }).check()
  await expectNoPageScroll()
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await saveDraft('iron_sword')
  await expect(form.getByRole('radiogroup', { name: '아이콘 크기' }).getByRole('radio', { name: '24px', exact: true })).toBeChecked()
  await expect.poll(() => savedSpec('iron_sword').criteria.grid).toMatchObject({ cols: 24, rows: 24 })
  await expect(page.getByRole('region', { name: '뼈대에서 정해진 것' })).toHaveCount(0)
  await expectNoPageScroll()
  await expect(page.getByRole('button', { name: /뼈대에서 체형 정하기/ })).toHaveCount(0)
  await expect(page.getByLabel('꼭 남길 디테일 추가', { exact: true })).toHaveAttribute('placeholder', '예: 붉은 보석과 손잡이의 금빛 징')
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('A short iron sword with a red gem.')
  await page.getByLabel('꼭 남길 디테일 추가', { exact: true }).fill('Red gem')
  await page.getByLabel('꼭 남길 디테일 추가', { exact: true }).press('Enter')
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  const colors = savedSpec('iron_sword').criteria.palette.colors.length
  await palette.getByRole('button', { name: '색 추가', exact: true }).click()
  await page.keyboard.press('Escape')
  await palette.getByRole('button', { name: '색 추가', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect.poll(() => savedSpec('iron_sword').criteria.palette.colors.length).toBe(colors + 2)
  await expect(page.getByRole('main', { name: '새 에셋' }).getByRole('button', { name: '만들기 시작', exact: true })).toBeEnabled()
  await expectNoPageScroll()
  await showRequests()
  const requests = page.getByRole('region', { name: '요청문 목록' })
  await expect(requests.getByRole('button')).toHaveCount(5)
  await expect(requests).toContainText('마무리')
  await expect(requests).not.toContainText('관절')
  await expect(requests).not.toContainText('8방향')
  await expect(page.getByLabel('요청문 내용', { exact: true })).toContainText('isometric 2:1')
  await expect(page.getByLabel('요청문 내용', { exact: true })).not.toContainText('skeleton-ref.png')
  await expect(page.getByRole('img', { name: `팔레트 ${colors + 2}색`, exact: true }).locator('span')).toHaveCount(colors + 2)
  await expectRequestDetailsLayout()
  await startMaking()

  const dir = join(game, 'art', 'make', 'iron_sword')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as ItemSpecFile
  expect(spec).toMatchObject({ kind: 'item', item: { size: 24, held: true }, criteria: { grid: { cols: 24, rows: 24 }, mustKeep: [{ text: 'Red gem', color: null }] } })
  expect(spec).not.toHaveProperty('skeleton')
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-item'])
  expect(manifest.view).toBe('quarter')
  expect(readFileSync(join(dir, 'requests/01-design.md'), 'utf8')).toContain('isometric 2:1')
  expect(JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8'))).toMatchObject({ char: 'iron_sword', decisions: [] })
  for (const file of ['skeleton.json', 'skeleton-ref.png', 'status.json', 'requests/directions.md']) expect(existsSync(join(dir, file))).toBe(false)
  await expectAssetPage('iron_sword', '아이템 · 24px')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')

  // The game's view changes after the request was saved: 요청 다시 저장 (새 에셋) writes it again for the new view.
  expect((await page.evaluate(() => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    return wb.makerSaveGameSettings('sprite-lab', 'side')
  })).ok).toBe(true)
  await expect(nextTask()).toContainText('시점이 바뀌었습니다. 요청을 다시 저장하세요.')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toHaveCount(0)
  await page.getByRole('button', { name: '요청 다시 저장', exact: true }).click()
  await startMaking()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile).view).toBe('side')
  expect(readFileSync(join(dir, 'requests/01-design.md'), 'utf8')).toContain('a clear side or 45-degree profile')
  await expect(page.getByRole('region', { name: '에이전트 실행' })).toBeVisible()
})

test('아이템 마무리: one icon with view switches fits the window; grip edits send a fix without changing the picture', async () => {
  const dir = join(game, 'art', 'make', 'iron_sword')
  const size = 24
  const png = new PNG({ width: size, height: size })
  for (let y = 2; y < size - 2; y++) for (let x = 7; x < 13; x++) png.data.set([128, 128, 128, 255], (y * size + x) * 4)
  const base = PNG.sync.write(png)
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  writeFileSync(join(dir, '04-touch/base.png'), base)
  writeFileSync(join(dir, 'iron_sword.png'), base)
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size, grip: [8, 18] }))
  writeFileSync(join(dir, 'iron_sword.aseprite'), emptyAseprite())
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const now = new Date().toISOString()
  const status: StatusFile = {
    version: 1, char: 'iron_sword', updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((s): [string, StepRecord] => [s.id, {
      state: s.id === '05-item' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [],
      outputs: s.id === '05-item' ? [{ file: 'iron_sword.png', label: '아이콘' }, { file: 'item.json', label: '잡는 점' }] : [],
      checks: s.id === '05-item' ? [{ id: 'fits', ok: true, detail: '24×24, 1px 여백' }, { id: 'grip', ok: true, detail: '잡는 점을 저장함' }] : [], message: null
    }]))
  }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const statusBefore = readFileSync(join(dir, 'status.json'))
  const finish = stage('마무리')
  await expect(stageList().getByRole('button')).toHaveCount(4)
  await expect(finish).toContainText('내 차례')
  await finish.click()
  await expect(page.locator('.mk-result > .mk-finish-note')).toHaveText('아이콘 크기와 잡는 점을 정했습니다. 손에 쥘 점이 맞는지 보세요.')
  const output = page.getByRole('region', { name: '아이템 마무리' })
  await expect(output.locator('svg')).toHaveCount(1)
  for (const bg of ['밝은', '어두운']) for (const scale of [1, 2, 4]) {
    await page.getByRole('group', { name: '바탕', exact: true }).getByRole('button', { name: `${bg} 바탕`, exact: true }).click()
    await output.getByRole('group', { name: '아이콘 배율' }).getByRole('button', { name: `${scale}배`, exact: true }).click()
    const sample = output.getByLabel(`${scale}배 · ${bg} 바탕 아이콘`, { exact: true })
    await expect(sample).toHaveAttribute('width', String(size * scale))
    await expect(sample.locator('circle')).toHaveAttribute('cx', '8.5')
    await expectCompactReview(sample, '확정하고 게임에 넣기')
  }
  // Real clicks catch a picture spilling over the right column, even when both controls are visible.
  await openRedo()
  await expect(page.getByRole('region', { name: '다시 요청', exact: true })).toBeVisible()
  await openStageDetails('마무리')
  await closeStageDetails('마무리')
  const grip = output.getByRole('button', { name: '잡는 점', exact: true })
  await grip.focus()
  await grip.press('ArrowRight')
  await grip.press('ArrowUp')
  await expect(output).toContainText('잡는 점 9, 17')
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('옮긴 잡는 점을 아직 보내지 않았습니다')
  const picture = (await output.getByLabel('4배 · 어두운 바탕 아이콘', { exact: true }).boundingBox())!
  await page.mouse.move(picture.x + 9.5 * 4, picture.y + 17.5 * 4)
  await page.mouse.down()
  await page.mouse.move(picture.x + 11.5 * 4, picture.y + 16.5 * 4, { steps: 4 })
  await page.mouse.up()
  await expect(output).toContainText('잡는 점 11, 16')
  await expectCompactReview(output.locator('svg'), '이 잡는 점으로 다시 요청')
  await page.getByRole('button', { name: '이 잡는 점으로 다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-item', kind: 'fix', edits: { grip: [11, 16] }, reason: null
  })
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  expect(readFileSync(join(dir, 'status.json'))).toEqual(statusBefore)

  // The agent handles the fix, the user confirms, then the agent marks it done.
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-item'].handled.push(fix.id)
  status.steps['05-item'].attempt = 2
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size, grip: [11, 16] }))
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('내 차례')
  await expectEnterKeepsReview(dir)
  await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
  await chooseRegistrationRole('item')
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-item', kind: 'confirm' })
  const confirm = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  // 2026-11-14: the last confirm puts the item in the game (status.py prepare records it, then it is registered).
  await takeOutOfGame('iron_sword')
  status.steps['05-item'].handled.push(confirm.id)
  status.steps['05-item'].state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const complete = stage('게임에 들어감')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'current')
  await complete.click()
  await expectCompactReview(output.locator('svg'), '에셋 관리')
  await expect(output.getByRole('button', { name: '잡는 점', exact: true })).toHaveCount(0)
  await openStageDetails('완성')
  // The panel lies over the stage buttons; another stage would not show it anyway.
  await closeStageDetails('완성')
  await finish.click()
  await expect(stageDetails('마무리')).toHaveCount(0)
  await openRedo()
  await expect(page.getByRole('region', { name: '다시 요청', exact: true })).toBeVisible()
})

test('아이템: a non-held icon has only a required reason and no grip controls', async () => {
  const result = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const created = await wb.makerCreate('sprite-lab', 'potion', { kind: 'item', item: { size: 24, held: false } })
    if (!created.ok) return created
    const view = await wb.makerGet('sprite-lab', 'potion')
    if (view === null) throw new Error('아이템을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria('sprite-lab', 'potion', { ...view.spec.criteria, description: 'A red potion.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend('sprite-lab', 'potion')
  })
  expect(result.ok).toBe(true)
  const dir = join(game, 'art', 'make', 'potion')
  const swordDir = join(game, 'art', 'make', 'iron_sword')
  const status = JSON.parse(readFileSync(join(swordDir, 'status.json'), 'utf8')) as StatusFile
  status.char = 'potion'
  status.manifestSha256 = createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex')
  status.updatedAt = new Date().toISOString()
  status.steps['05-item'] = { ...status.steps['05-item'], state: 'needs_review', handled: [], attempt: 1, outputs: [{ file: 'potion.png', label: '아이콘' }, { file: 'item.json', label: '아이템 정보' }] }
  writeFileSync(join(dir, 'potion.png'), readFileSync(join(swordDir, 'iron_sword.png')))
  // Even a stale grip from an old output must not add controls to a non-held item.
  writeFileSync(join(dir, 'item.json'), JSON.stringify({ size: 24, grip: [8, 18] }))
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await openMade('potion')
  await expect(page.locator('.mk-result > .mk-finish-note')).toHaveText('아이콘 크기를 정했습니다. 이 크기에서 물건이 잘 보이는지 보세요.')
  const output = page.getByRole('region', { name: '아이템 마무리' })
  await expectCompactReview(output.locator('svg'), '확정하고 게임에 넣기')
  await expect(output.locator('circle')).toHaveCount(0)
  await expect(output).not.toContainText('잡는 점')
  await openRedo()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo.getByLabel('고칠 점', { exact: true })).toBeFocused()
  await expect(redo.getByRole('button', { name: /잡는 점/ })).toHaveCount(0)
  await expect(redo.getByRole('button', { name: '이유만 적고 다시 요청', exact: true })).toHaveCount(0)
  await expect(redo.getByRole('button', { name: '다시 요청', exact: true })).toBeDisabled()
  await redo.getByLabel('고칠 점', { exact: true }).fill('마개를 조금 더 크게')
  await expectCompactReview(output.locator('svg'), '확정하고 게임에 넣기')
  await redo.getByRole('button', { name: '다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-item', kind: 'redo', reason: '마개를 조금 더 크게' })
})

test('아이템: a bad fit cannot confirm pixels; a failed final picture requests the pixel stage', async () => {
  const dir = join(game, 'art', 'make', 'potion')
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  const fits = { id: 'fits', ok: false, detail: '가장자리에 닿음: 왼쪽' }
  status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'needs_review', outputs: [{ file: 'potion.png', label: '픽셀 그림' }], checks: [fits] }
  status.steps['05-item'] = { ...status.steps['05-item'], state: 'pending', outputs: [], checks: [] }
  const save = (): void => {
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: 'potion', decisions: [] }))
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  }
  save()
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('내 차례')
  await pixel.click()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toHaveCount(0)
  await expect(await openStageDetails('픽셀 그림')).toContainText(fits.detail)
  await closeStageDetails('픽셀 그림')
  status.steps['04-touch'].state = 'done'
  status.steps['05-item'] = { ...status.steps['05-item'], state: 'failed', checks: [fits], message: '픽셀 그림을 다시 요청하세요.' }
  save()
  await expect(nextTask()).toContainText('픽셀 그림을 다시 요청하세요')
  await stage('마무리').click()
  await page.getByRole('button', { name: '픽셀 그림으로 이동', exact: true }).click()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await redo.getByLabel('고칠 점', { exact: true }).fill('그림을 테두리 안으로 옮기기')
  await redo.getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '04-touch', kind: 'redo', reason: '그림을 테두리 안으로 옮기기' })
})

test('프롭: game tile size → footprint → criteria → five requests and a camera reference', async () => {
  const form = await newAsset('프롭')
  const tileSize = page.getByLabel('한 칸 크기 (px)', { exact: true })
  await expect(tileSize).toHaveValue('16')
  await tileSize.fill('24')
  await tileSize.blur()
  await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art', 'make', '_game.json'), 'utf8'))).toMatchObject({ tileSize: 24, view: 'quarter' })
  await expect(form.getByRole('radio', { name: /^쿼터뷰/ })).toBeChecked()
  await expect(tileSize).toHaveValue('24')
  await describeAsset('프롭', 'oak_tree', 'An oak tree with a solid trunk and red leaves.')
  await saveDraft('oak_tree')
  // The form shows the footprint, height and shadow on the game's grid.
  await foldDetail()
  const setup = page.getByRole('region', { name: '프롭 크기', exact: true })
  await setup.getByLabel('차지하는 칸 (가로)', { exact: true }).fill('2')
  await setup.getByLabel('차지하는 칸 (세로)', { exact: true }).fill('1')
  await setup.getByLabel('위로 솟는 높이 (칸)', { exact: true }).fill('1')
  await setup.getByRole('checkbox', { name: '그림자 바닥 그림자 그리기', exact: true }).check()
  // Quarter-view props can give off light; its color and range sit next to the switch.
  await setup.getByRole('checkbox', { name: '빛 빛을 냄 (촛대, 횃불)', exact: true }).check()
  await expect(setup.getByLabel('빛 범위', { exact: true }).locator('option')).toHaveText(['좁게 · 약 3칸', '보통 · 약 4칸', '넓게 · 약 5칸'])
  await setup.getByLabel('빛 범위', { exact: true }).selectOption('large')
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'art', 'make', 'oak_tree', 'spec.json'), 'utf8')) as PropSpecFile).prop)
    .toMatchObject({ light: { color: 'warm', range: 'large' } })
  await expect(setup.getByRole('img', { name: '차지하는 칸과 바닥선', exact: true }).locator('polygon')).toHaveCount(2) // quarter: the filled diamond under the grid and its outline above it
  await expectNoPageScroll()
  const previewRequest = form.getByRole('button', { name: '요청문 보기', exact: true })
  await setup.getByLabel('차지하는 칸 (가로)', { exact: true }).fill('0')
  await expect(setup).toContainText('그림 —')
  await expect(previewRequest).toBeDisabled()
  await setup.getByLabel('차지하는 칸 (가로)', { exact: true }).fill('2')
  await expect(previewRequest).toBeEnabled()
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'art', 'make', 'oak_tree', 'spec.json'), 'utf8')) as PropSpecFile).prop).toMatchObject({ footprint: [2, 1], heightAllowance: 1, shadow: true })
  await expect(setup.getByLabel('차지하는 칸 (가로)', { exact: true })).toHaveValue('2')
  await expect(setup.getByLabel('차지하는 칸 (세로)', { exact: true })).toHaveValue('1')
  await expect(setup).toContainText('한 칸 24px · 그림 36×42px')
  await setup.getByRole('checkbox', { name: '빛 빛을 냄 (촛대, 횃불)', exact: true }).uncheck()
  await expectNoPageScroll()
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('An oak tree with a solid trunk and red leaves.')
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  for (let i = 0; i < 2; i++) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await expectNoPageScroll()
  await showRequests()
  await expect(page.getByRole('region', { name: '요청문 목록', exact: true }).getByRole('button')).toHaveCount(5)
  await expect(page.getByLabel('요청문 내용', { exact: true })).toContainText('isometric 2:1')
  await expect(page.getByLabel('요청문 내용', { exact: true })).toContainText('prop-ref.png')
  await expect(page.getByLabel('요청문 내용', { exact: true })).not.toContainText('skeleton-ref.png')
  await expectRequestDetailsLayout()
  await startMaking()
  const dir = join(game, 'art', 'make', 'oak_tree')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as PropSpecFile
  expect(spec).toMatchObject({ kind: 'prop', prop: { footprint: [2, 1], tileSize: 24, heightAllowance: 1, shadow: true, view: 'quarter' }, criteria: { grid: { cols: 36, rows: 42 } } })
  expect(spec.prop).not.toHaveProperty('light')
  expect(spec).not.toHaveProperty('skeleton')
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-prop'])
  expect(manifest.view).toBe('quarter')
  const reference = PNG.sync.read(readFileSync(join(dir, 'prop-ref.png')))
  expect(reference.width).toBe(36 * magnification(spec.criteria.grid))
  expect(reference.height).toBe(42 * magnification(spec.criteria.grid))
  for (const file of ['skeleton.json', 'skeleton-ref.png', 'requests/directions.md']) expect(existsSync(join(dir, file))).toBe(false)
  await expectAssetPage('oak_tree', '프롭 · 2×1칸')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
})

test('프롭 마무리: review placement, then request light from the finished prop without redrawing', async () => {
  const dir = join(game, 'art', 'make', 'oak_tree')
  const png = new PNG({ width: 36, height: 42 })
  for (let y = 8; y < 42; y++) for (let x = 9; x < 27; x++) png.data.set([128, 128, 128, 255], (y * 36 + x) * 4)
  const base = PNG.sync.write(png)
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  writeFileSync(join(dir, '04-touch/base.png'), base)
  writeFileSync(join(dir, 'oak_tree.png'), base)
  writeFileSync(join(dir, 'oak_tree.aseprite'), emptyAseprite())
  writeFileSync(join(dir, 'prop.json'), JSON.stringify({ footprint: [2, 1], tileSize: 24, anchor: [18, 42], collision: { x: 0, y: 24, width: 36, height: 18 },
    light: { color: '#ffc773', radius: 128, at: [18, 10] } }))
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const now = new Date().toISOString()
  const status: StatusFile = {
    version: 1, char: 'oak_tree', updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((s): [string, StepRecord] => [s.id, {
      state: s.id === '05-prop' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [],
      outputs: s.id === '05-prop' ? [{ file: 'oak_tree.png', label: '프롭' }, { file: 'prop.json', label: '위치와 영역' }] : [],
      checks: s.id === '05-prop' ? [{ id: 'fits', ok: true, detail: '36×42, 바닥선과 여백' }, { id: 'anchor', ok: true, detail: '기준점 저장' }, { id: 'collision', ok: true, detail: '영역 저장' }] : [], message: null
    }]))
  }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const statusBefore = readFileSync(join(dir, 'status.json'))
  const finish = stage('마무리')
  await expect(stageList().getByRole('button')).toHaveCount(4)
  await expect(finish).toContainText('내 차례')
  await finish.click()
  await expect(page.locator('.mk-result > .mk-finish-note')).toHaveText('바닥 기준점과 부딪히는 영역을 정했습니다. 놓일 자리와 영역이 맞는지 보세요.')
  const output = page.getByRole('region', { name: '프롭 마무리', exact: true })
  const picture = output.getByLabel('타일 격자 위 프롭', { exact: true })
  await expectPropHandlesFit(output, 6)
  await expectViewBarOnTop()
  await expectHelp('빨간 점은 프롭을 놓을 바닥 기준점')
  for (const bg of ['밝은', '어두운']) for (const scale of [1, 2, 4]) {
    await page.getByRole('group', { name: '바탕', exact: true }).getByRole('button', { name: `${bg} 바탕`, exact: true }).click()
    await page.locator('.view-bar').getByRole('group', { name: '프롭 배율', exact: true }).getByRole('button', { name: `${scale}배`, exact: true }).click()
    await expect(picture).toHaveAttribute('width', String(36 * scale + 20))
    await expectCompactReview(picture, '확정하고 게임에 넣기')
  }
  await expect(output.getByRole('button')).toHaveCount(6)
  await expect(page.getByRole('group', { name: '프롭 배율' }).getByRole('button')).toHaveCount(4)
  // The light prop shows where its light comes from, and the point moves like the anchor.
  const light = output.getByRole('button', { name: '빛이 나오는 자리', exact: true })
  await expect(output).toContainText('빛 자리 18, 10')
  await light.focus()
  await light.press('ArrowLeft')
  await expect(output).toContainText('빛 자리 17, 10')
  await output.getByRole('button', { name: '위치, 영역, 빛 자리 되돌리기', exact: true }).click()
  await expect(output).toContainText('빛 자리 18, 10')
  const anchor = output.getByRole('button', { name: '바닥 기준점', exact: true })
  await anchor.focus()
  await anchor.press('ArrowRight')
  await anchor.press('ArrowUp')
  await expect(output).toContainText('기준점 19, 41')
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('옮긴 위치와 영역을 아직 보내지 않았습니다')
  await output.getByRole('button', { name: '위치, 영역, 빛 자리 되돌리기', exact: true }).click()
  await expect(output).toContainText('기준점 18, 42')
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeEnabled()
  await anchor.focus()
  await anchor.press('ArrowRight')
  await anchor.press('ArrowUp')
  await output.getByRole('button', { name: '부딪히는 영역 왼쪽 위', exact: true }).press('ArrowRight')
  const corner = (await output.getByRole('button', { name: '부딪히는 영역 오른쪽 아래', exact: true }).boundingBox())!
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(corner.x + corner.width / 2 - 4 * 4, corner.y + corner.height / 2 - 2 * 4, { steps: 4 })
  await page.mouse.up()
  await expect(output).toContainText('영역 왼쪽 1 · 위 24 · 크기 31×16')
  const glow = output.getByRole('checkbox', { name: '빛을 냄', exact: true })
  await glow.uncheck()
  await expectCompactReview(picture, '이 위치, 영역, 빛으로 다시 요청')
  await page.getByRole('button', { name: '이 위치, 영역, 빛으로 다시 요청', exact: true }).click()
  await expectDecisionLayout()
  const placement = { anchor: [19, 41], collision: { x: 1, y: 24, width: 31, height: 16 } }
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({
    step: '05-prop', kind: 'fix', edits: { ...placement, glow: null }, reason: null
  })
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  expect(readFileSync(join(dir, 'status.json'))).toEqual(statusBefore)
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-prop'].handled.push(fix.id)
  status.steps['05-prop'].attempt = 2
  status.updatedAt = new Date().toISOString()
  mkdirSync(join(dir, '05-prop'), { recursive: true })
  writeFileSync(join(dir, '05-prop/placement.json'), JSON.stringify({
    ...placement, glow: null, source: { anchor: 'app', collision: 'app', glow: 'app' }
  }))
  writeFileSync(join(dir, 'prop.json'), JSON.stringify({ footprint: [2, 1], tileSize: 24, ...placement }))
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('내 차례')
  const resetGlow = output.getByRole('button', { name: '위치, 영역, 빛 되돌리기', exact: true })
  await expect(glow).not.toBeChecked()
  await glow.check()
  await resetGlow.click()
  await expect(glow).not.toBeChecked()
  await confirmIntoGame('oak_tree', '확정하고 게임에 넣기', 'prop')
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-prop', kind: 'confirm' })
  const confirm = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-prop'].handled.push(confirm.id)
  status.steps['05-prop'].state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'prop.json'), JSON.stringify({ footprint: [2, 1], tileSize: 24, ...placement,
    light: { color: '#FFFFFF', radius: 75, at: [18, 10] } }))
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const complete = stage('게임에 들어감')
  await expect(stageItem('게임에 들어감')).toHaveAttribute('data-state', 'current')
  await complete.click()
  await expectCompactReview(picture, '에셋 관리')
  await expect(output.getByRole('button', { name: '바닥 기준점', exact: true })).toHaveCount(0)
  await expect(glow).toBeEnabled()
  await expect(glow).toBeChecked()
  const color = output.getByRole('combobox', { name: '빛 색', exact: true })
  const range = output.getByRole('combobox', { name: '빛 범위', exact: true })
  await expect(color).toHaveValue('white')
  await expect(range.locator('option:checked')).toHaveText('지금 값 · 75')
  await color.selectOption('warm')
  await expect(range.locator('option:checked')).toHaveText('지금 값 · 75')
  await resetGlow.click()
  await range.selectOption('small')
  await output.getByRole('button', { name: '이 빛 설정으로 마무리 다시 요청', exact: true }).click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.slice(-2)).toMatchObject([
    { id: confirm.id, kind: 'confirm' },
    { step: '05-prop', kind: 'fix', edits: { glow: { color: 'white', range: 'small' } }, reason: null }
  ])
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
})

test('프롭: floating pixels cannot confirm and failed final checks request the pixel stage', async () => {
  const dir = join(game, 'art', 'make', 'oak_tree')
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  const fits = { id: 'fits', ok: false, detail: '그림이 바닥선에 닿지 않습니다.' }
  status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'needs_review', checks: [fits], outputs: [{ file: 'oak_tree.png', label: '픽셀 그림' }] }
  status.steps['05-prop'] = { ...status.steps['05-prop'], state: 'pending', checks: [], outputs: [], handled: [] }
  const save = (): void => {
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: 'oak_tree', decisions: [] }))
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  }
  save()
  const pixel = stage('픽셀 그림')
  await expect(pixel).toContainText('내 차례')
  await pixel.click()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toHaveCount(0)
  await expect(await openStageDetails('픽셀 그림')).toContainText(fits.detail)
  await closeStageDetails('픽셀 그림')
  status.steps['04-touch'].state = 'done'
  status.steps['05-prop'] = { ...status.steps['05-prop'], state: 'failed', checks: [fits], message: '픽셀 그림을 다시 요청하세요.' }
  save()
  await expect(nextTask()).toContainText('픽셀 그림을 다시 요청하세요')
  await stage('마무리').click()
  await page.getByRole('button', { name: '픽셀 그림으로 이동', exact: true }).click()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await redo.getByLabel('고칠 점', { exact: true }).fill('나무 밑동을 바닥선에 붙이기')
  await redo.getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '04-touch', kind: 'redo', reason: '나무 밑동을 바닥선에 붙이기' })
})

test('프롭: a large canvas warns without capping; fit keeps all handles visible and an invalid placement keeps the picture', async () => {
  const created = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 64)
    const result = await wb.makerCreate('sprite-lab', 'large_prop', { kind: 'prop', prop: { footprint: [8, 8], tileSize: 64, heightAllowance: 8, shadow: false } })
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
    return result
  })
  expect(created.ok).toBe(true)
  // Made through the API, it is still a draft: its card opens the existing draft in 새 에셋.
  await openMade('large_prop')
  await page.getByRole('button', { name: '세부 설정', exact: true }).click()
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  const setup = page.getByRole('region', { name: '프롭 크기', exact: true })
  await expect(setup).toContainText('512×1024px')
  await expect(setup.getByRole('alert')).toContainText('한 번에 만들 수 있는 크기를 넘었습니다')
  const tileSnapshot = detail().getByText(/^이 초안의 시점 · /)
  await expect(tileSnapshot).toHaveText(/한 칸 크기 · 64px$/)
  await expect(detail().getByLabel('한 칸 크기 (px)', { exact: true })).toHaveCount(0)
  await expectNoPageScroll()
  const dir = join(game, 'art', 'make', 'large_prop')
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as PropSpecFile).prop.tileSize).toBe(64)
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 48)
  })
  await foldDetail()
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await expect(tileSnapshot).toHaveText(/한 칸 크기 · 64px$/)
  await expect(setup).toContainText('512×1024px')
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as PropSpecFile).prop.tileSize).toBe(64)
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 64)
  })
  const sent = await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    const view = await wb.makerGet('sprite-lab', 'large_prop')
    if (view === null) throw new Error('프롭을 읽을 수 없습니다')
    const saved = await wb.makerSaveCriteria('sprite-lab', 'large_prop', { ...view.spec.criteria, description: 'A tall stone house.', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null })
    if (!saved.ok) return saved
    return wb.makerSend('sprite-lab', 'large_prop')
  })
  expect(sent.ok).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as PropSpecFile
  const [width, height] = propCanvas(spec.prop)
  expect([width, height]).toEqual([512, 1024])
  const png = new PNG({ width, height })
  for (let y = 300; y < height; y++) for (let x = 160; x < 350; x++) png.data.set([128, 128, 128, 255], (y * width + x) * 4)
  writeFileSync(join(dir, 'large_prop.png'), PNG.sync.write(png))
  const placement = { ...defaultPropPlacement(spec.prop), anchor: [width, height] }
  writeFileSync(join(dir, 'prop.json'), JSON.stringify(placement))
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const now = new Date().toISOString()
  const status: StatusFile = {
    version: 1, char: 'large_prop', updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((step): [string, StepRecord] => [step.id, {
      state: step.id === '05-prop' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], message: null,
      outputs: step.id === '05-prop' ? [{ file: 'large_prop.png', label: '프롭' }, { file: 'prop.json', label: '위치와 영역' }] : [],
      checks: step.id === '05-prop' ? [{ id: 'fits', ok: true, detail: '512×1024, 바닥선과 여백' }, { id: 'anchor', ok: true, detail: '기준점 저장' }, { id: 'collision', ok: true, detail: '영역 저장' }] : []
    }]))
  }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await openMade('large_prop')
  await stage('마무리').click()
  const output = page.getByRole('region', { name: '프롭 마무리', exact: true })
  const fit = page.getByRole('group', { name: '프롭 배율' }).getByRole('button', { name: '맞춤', exact: true })
  await expect(fit).toHaveAttribute('aria-pressed', 'true')
  await expectPropHandlesFit(output)
  await expectCompactReview(output.locator('.mk-figure'), '확정하고 게임에 넣기')
  await expect(output.locator('svg').getByRole('button').last()).toHaveAccessibleName('바닥 기준점')
  const anchor = (await output.getByRole('button', { name: '바닥 기준점', exact: true }).boundingBox())!
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2)
  await page.mouse.down()
  await page.mouse.move(anchor.x + anchor.width / 2 - 10, anchor.y + anchor.height / 2 - 10, { steps: 4 })
  await page.mouse.up()
  await expect(output).not.toContainText('기준점 512, 1024')
  await expect(output).toContainText('영역 왼쪽 0 · 위 512 · 크기 512×512')
  await output.getByRole('button', { name: '위치와 영역 되돌리기', exact: true }).click()
  for (const scale of [1, 2, 4]) {
    await page.getByRole('group', { name: '프롭 배율' }).getByRole('button', { name: `${scale}배`, exact: true }).click()
    const box = (await output.getByRole('button', { name: '바닥 기준점', exact: true }).boundingBox())!
    expect(Math.abs(box.width - 12)).toBeLessThanOrEqual(1.5) // 12 px across plus the white ring
    expect(Math.abs(box.height - 12)).toBeLessThanOrEqual(1.5) // 12 px across plus the white ring
  }
  await fit.click()
  await expectPropHandlesFit(output)
  rmSync(join(dir, 'prop.json'))
  status.steps['05-prop'].state = 'failed'
  status.steps['05-prop'].outputs = [{ file: 'large_prop.png', label: '프롭' }]
  status.steps['05-prop'].checks = [{ id: 'anchor', ok: false, detail: '기준점이 그림 밖에 있습니다.' }]
  status.steps['05-prop'].message = '위치와 영역을 다시 정하세요.'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('에이전트가 ‘마무리’ 단계를 마치지 못했습니다')
  await expect(output.getByLabel('타일 격자 위 프롭', { exact: true })).toBeVisible()
  await expect(output.locator('svg').getByRole('button')).toHaveCount(0)
  await expect(output.getByRole('alert')).toContainText('위치와 영역을 아직 정하지 못했습니다')
  await expectNoPageScroll()
})

test('재질: game tile snapshot, repeat direction and variants lead to five flat swatch requests without page scrolling', async () => {
  await newAsset('재질')
  const tile = page.getByLabel('한 칸 크기 (px)', { exact: true })
  await tile.fill('24')
  await tile.blur()
  await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art/make/_game.json'), 'utf8'))).toMatchObject({ tileSize: 24, view: 'quarter' })
  await describeAsset('재질', 'stone_floor', 'A grey stone floor with small cracks and even light.')
  await saveDraft('stone_floor')
  const setup = page.getByRole('region', { name: '재질 크기', exact: true })
  const tileSnapshot = detail().getByText(/^이 초안의 시점 · /)
  await expect(tileSnapshot).toHaveText(/한 칸 크기 · 24px$/)
  await expect(detail().getByLabel('한 칸 크기 (px)', { exact: true })).toHaveCount(0)
  await foldDetail()
  const repeat = setup.getByRole('radiogroup', { name: '반복 방향', exact: true })
  for (const direction of ['가로', '세로', '모두']) {
    await repeat.getByRole('radio', { name: direction, exact: true }).check()
    await expect(repeat.getByRole('radio', { name: direction, exact: true })).toBeChecked()
  }
  await setup.getByLabel('변형 수', { exact: true }).selectOption('3')
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'art/make/stone_floor/spec.json'), 'utf8')) as MaterialSpecFile).material).toMatchObject({ repeat: 'both', variants: 3 })
  await expectNoPageScroll()
  // The game's tile size changes later: the material keeps the size it was made with.
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
  })
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await expect(tileSnapshot).toHaveText(/한 칸 크기 · 24px$/)
  await foldDetail()
  await expect(repeat.getByRole('radio', { name: '모두', exact: true })).toBeChecked()
  await expect(setup.getByLabel('변형 수', { exact: true })).toHaveValue('3')
  await expect.poll(() => savedSpec('stone_floor').criteria.grid).toMatchObject({ cols: 48, rows: 48 })
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('A grey stone floor with small cracks and even light.')
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  for (let i = 0; i < 2; i++) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await showRequests()
  await expectNoPageScroll()
  await expect(page.getByRole('region', { name: '요청문 목록', exact: true }).getByRole('button')).toHaveCount(5)
  const prompt = page.getByLabel('요청문 내용', { exact: true })
  for (const text of ['48x48 logical pixel grid', 'the top face of an isometric tile', 'Flat and evenly lit', 'No outline']) await expect(prompt).toContainText(text)
  await expect(prompt).not.toContainText('skeleton-ref.png')
  await expectRequestDetailsLayout()
  await startMaking()
  const dir = join(game, 'art/make/stone_floor')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MaterialSpecFile
  expect(spec).toMatchObject({ kind: 'material', material: { tileSize: 24, repeat: 'both', variants: 3, view: 'quarter' }, criteria: { grid: { cols: 48, rows: 48 }, outline: 'none', equipment: [] } })
  expect(spec).not.toHaveProperty('skeleton')
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((step) => step.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-material'])
  expect(manifest.view).toBe('quarter')
  for (const file of ['skeleton.json', 'skeleton-ref.png', 'prop-ref.png', 'requests/directions.md']) expect(existsSync(join(dir, file))).toBe(false)
  await expectAssetPage('stone_floor', '재질 · 24px · 3종')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  await expect(stage('디자인')).toContainText('실행 전')
  await expectNoPageScroll()
})

test('재질 마무리: nine tiles, variant switcher, pointer and keyboard edge fixes, checked confirmation and completion', async () => {
  const dir = join(game, 'art/make/stone_floor')
  const size = 24
  const png = new PNG({ width: size * 3, height: size })
  png.data.fill(128)
  for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255
  for (let variant = 1; variant < 3; variant++) for (let y = 10; y < 13; y++) for (let x = 4 + variant * 5; x < 7 + variant * 5; x++) png.data.set([64, 64, 64, 255], (size * 3 * y + variant * size + x) * 4)
  const tile = new PNG({ width: size, height: size })
  for (let y = 0; y < size; y++) png.data.copy(tile.data, y * size * 4, y * size * 3 * 4, (y * size * 3 + size) * 4)
  const base = PNG.sync.write(tile)
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  writeFileSync(join(dir, '04-touch/base.png'), base)
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(png))
  const material: MaterialOutput = { version: 1, tileSize: size, repeat: 'both', variants: 3, seams: Array.from({ length: 3 }, (_, variant) => materialEdges('both').map((edge) => {
    const ok = variant !== 0 || (edge !== 'left' && edge !== 'right')
    return { edge, difference: ok ? 0 : 32, inside: 0, threshold: 8, score: ok ? 0 : 4, ok }
  })) }
  writeFileSync(join(dir, 'material.json'), JSON.stringify(material))
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const now = new Date().toISOString()
  const status: StatusFile = {
    version: 1, char: 'stone_floor', updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((step): [string, StepRecord] => [step.id, {
      state: step.id === '05-material' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], message: null,
      outputs: step.id === '05-material' ? [{ file: 'tiles.png', label: '재질 그림' }, { file: 'material.json', label: '반복 검사' }] : [],
      checks: step.id === '05-material' ? [{ id: 'seams', ok: false, detail: '1번 왼쪽과 오른쪽 이음새를 고쳐주세요.' }, { id: 'edges', ok: true, detail: '변형의 가장자리가 같습니다.' }, { id: 'variants', ok: true, detail: '변형 3종' }] : []
    }]))
  }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const statusBefore = readFileSync(join(dir, 'status.json'))
  const finish = stage('마무리')
  await expect(stageList().getByRole('button')).toHaveCount(4)
  await expect(finish).toContainText('내 차례')
  await finish.click()
  const output = page.getByRole('region', { name: '재질 마무리', exact: true })
  const picture = output.getByLabel('재질 3×3 반복 보기', { exact: true })
  await expect(picture.locator('image')).toHaveCount(9)
  await expect(picture.locator('line')).toHaveCount(4)
  await expect(picture.locator('g[data-failed="true"]')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '확정하고 등록', exact: true })).toBeDisabled()
  await expect(nextTask()).toContainText('이음새만 실패했다면 이유를 적고 확정')
  await expect(page.getByRole('group', { name: '바탕', exact: true })).toHaveCount(0)
  for (const line of await picture.locator('line').all()) {
    const x = Number(await line.getAttribute('x1'))
    const y = Number(await line.getAttribute('y1'))
    expect(x < 0 || y < 0).toBe(true)
  }
  await expectNoPageScroll()
  await output.getByRole('combobox', { name: '확인할 변형', exact: true }).selectOption('1')
  await expect(picture.locator('g[data-failed="true"]')).toHaveCount(0)
  await output.getByRole('combobox', { name: '확인할 변형', exact: true }).selectOption('0')
  await output.getByRole('button', { name: '변형 나란히', exact: true }).click()
  await expect(output.getByLabel('재질 변형 나란히 보기', { exact: true }).locator('image')).toHaveCount(1)
  await expect(output.getByRole('combobox')).toHaveCount(0)
  await expect(output).not.toContainText('가운데 타일의 변 근처')
  await expectNoPageScroll()
  await output.getByRole('button', { name: '섞어 붙이기', exact: true }).click()
  await expect(output.getByLabel('재질 3×3 섞어 보기', { exact: true }).locator('image')).toHaveCount(9)
  await expect(output.getByRole('combobox')).toHaveCount(0)
  await expect(output.getByRole('button', { name: '왼쪽 이음새', exact: true })).toHaveCount(0)
  await output.getByRole('button', { name: '이어 붙이기', exact: true }).click()
  const left = output.getByRole('button', { name: '왼쪽 이음새', exact: true })
  const right = output.getByRole('button', { name: '오른쪽 이음새', exact: true })
  await left.focus()
  await expect(left).toHaveAttribute('aria-description', /현재 가로 좌표 24/)
  await left.press('ArrowRight')
  await expect(right).toBeFocused()
  await expect(right).toHaveAttribute('aria-description', /현재 가로 좌표 48/)
  await right.press('Enter')
  await expect(right).toHaveAttribute('aria-pressed', 'true')
  await expect(right.locator('line')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  await expect(right.locator('line')).toHaveCSS('stroke-width', '5px')
  await left.focus()
  await expect(right.locator('line')).toHaveCSS('stroke', 'rgb(255, 210, 77)')
  await expect(right.locator('line')).toHaveCSS('stroke-width', '3px')
  await output.getByRole('button', { name: '표시 지우기', exact: true }).click()
  const band = (await left.locator('rect').boundingBox())!
  expect(band.width).toBeGreaterThan(8)
  await page.mouse.click(band.x + band.width * 0.85, band.y + band.height * 0.55)
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  await expect(output).toContainText('수정 표시: 왼쪽')
  await page.screenshot({ path: test.info().outputPath('material-compact.png') })
  await expectCompactReview(picture, '표시한 이음새 다시 요청')
  const clear = (await output.getByRole('button', { name: '표시 지우기', exact: true }).boundingBox())!
  const column = (await page.locator('.mk-result .mk-picture').boundingBox())!
  expect(clear.y + clear.height).toBeLessThanOrEqual(column.y + column.height)
  const alert = (await page.locator('.mk-side').getByRole('alert').boundingBox())!
  const side = (await page.locator('.mk-side').boundingBox())!
  expect(alert.y).toBeGreaterThanOrEqual(side.y)
  await page.getByRole('button', { name: '표시한 이음새 다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-material', kind: 'fix', edits: { edges: ['left'] }, reason: null })
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  expect(readFileSync(join(dir, 'status.json'))).toEqual(statusBefore)
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-material'].handled.push(fix.id)
  status.steps['05-material'].attempt = 2
  status.steps['05-material'].checks = status.steps['05-material'].checks.map((check) => ({ ...check, ok: true }))
  material.seams = material.seams.map((row) => row.map((edge) => ({ ...edge, difference: 0, score: 0, ok: true })))
  writeFileSync(join(dir, 'material.json'), JSON.stringify(material))
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('내 차례')
  await expect(output).toContainText('모든 변형의 이음새가 이어집니다.')
  await expectCompactReview(picture, '확정하고 등록')
  await confirmIntoGame('stone_floor', '확정하고 등록')
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-material', kind: 'confirm' })
  const confirm = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-material'].handled.push(confirm.id)
  status.steps['05-material'].state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const complete = stage('완성')
  await expect(stageItem('완성')).toHaveAttribute('data-state', 'current')
  await complete.click()
  await expectCompactReview(picture, '에셋 관리')
  await expect(picture.getByRole('button')).toHaveCount(0)
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
})

test('재질: seam-only failure needs a typed reason to confirm and keeps the confirmed picture', async () => {
  const dir = join(game, 'art/make/stone_floor')
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  status.steps['05-material'].state = 'needs_review'
  status.steps['05-material'].attempt++
  status.steps['05-material'].checks = [{ id: 'seams', ok: false, severity: 'fail', detail: '반복 무늬를 확인하세요.' }, { id: 'variants', ok: true, detail: '변형이 다릅니다.' }]
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const finish = stage('마무리')
  await expect(finish).toContainText('내 차례')
  await finish.click()
  const confirm = page.getByRole('button', { name: '확정하고 등록', exact: true })
  const reason = page.getByLabel('그대로 확정할 이유', { exact: true })
  await expect(confirm).toBeDisabled()
  await reason.fill('   ')
  await expect(confirm).toBeDisabled()
  await reason.fill('  이어 붙인 무늬를 눈으로 확인했습니다.  ')
  await expect(confirm).toBeEnabled()
  await expectCompactReview(page.getByLabel('재질 3×3 반복 보기', { exact: true }), '확정하고 등록')
  await confirm.click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-material', kind: 'confirm', reason: '이어 붙인 무늬를 눈으로 확인했습니다.' })
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  await page.getByRole('button', { name: '이동한 등록본 찾기', exact: true }).click()
  await page.getByRole('button', { name: '등록하기', exact: true }).click()
  await takeOutOfGame('stone_floor')
})

test('재질: failed working tiles redo only the finish; an invalid confirmed input routes to the pixel picture', async () => {
  const dir = join(game, 'art/make/stone_floor')
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  const touch = structuredClone(status.steps['04-touch'])
  for (const confirmed of [true, false]) {
    const decisions = JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile
    status.steps['05-material'] = { ...status.steps['05-material'], state: 'failed', attempt: status.steps['05-material'].attempt + 1, handled: decisions.decisions.map((decision) => decision.id),
      checks: [{ id: 'confirmedPicture', ok: confirmed, detail: confirmed ? '확정한 그림은 맞습니다.' : '확정한 그림에 빈 칸이 있습니다.' }, { id: 'alpha', ok: false, detail: '빈 칸이 있습니다.' }], message: '빈 칸을 채워 주세요.' }
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
    const finish = stage('마무리')
    await expect(finish).toContainText('실패')
    await finish.click()
    await expect(nextTask()).toContainText(confirmed ? '에이전트가 ‘마무리’ 단계를 마치지 못했습니다' : '픽셀 그림을 다시 요청하세요')
    await expect(page.getByRole('alert').filter({ hasText: '실패: 빈 칸을 채워 주세요.' })).toBeVisible()
    const action = confirmed ? '다시 요청' : '픽셀 그림으로 이동'
    await expectCompactReview(page.getByLabel('재질 3×3 반복 보기', { exact: true }), action)
    if (!confirmed) await page.getByRole('button', { name: action, exact: true }).click()
    const redo = page.getByRole('region', { name: '다시 요청', exact: true })
    await redo.getByLabel('고칠 점', { exact: true }).fill('빈 칸을 채워 주세요.')
    await redo.getByRole('button', { name: confirmed ? '다시 요청' : '글로 다시 요청 · 손질 처음부터', exact: true }).click()
    await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: confirmed ? '05-material' : '04-touch', kind: 'redo' })
    expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
    expect((JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile).steps['04-touch']).toEqual(touch)
    await expectDecisionLayout()
  }
})

test('재질: one-axis repeats show only that direction and a single variant has no unused selector', async () => {
  const dir = join(game, 'art/make/stone_floor')
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MaterialSpecFile
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  writeFileSync(join(dir, 'tiles.png'), readFileSync(join(dir, '04-touch/base.png')))
  for (const repeat of ['horizontal', 'vertical'] as const) {
    spec.material = { ...spec.material, variants: 1, repeat }
    writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec))
    manifest.specSha256 = createHash('sha256').update(readFileSync(join(dir, 'spec.json'))).digest('hex')
    writeFileSync(join(dir, 'requests/manifest.json'), JSON.stringify(manifest))
    status.manifestSha256 = createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex')
    const decisions = JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile
    status.steps['05-material'] = { ...status.steps['05-material'], state: 'needs_review', attempt: status.steps['05-material'].attempt + 1, checks: [{ id: 'seams', ok: true, detail: '이어집니다.' }], handled: decisions.decisions.map((decision) => decision.id), message: null }
    const material: MaterialOutput = { version: 1, ...spec.material, seams: [materialEdges(repeat).map((edge) => ({ edge, difference: 0, inside: 0, threshold: 8, score: 0, ok: true }))] }
    writeFileSync(join(dir, 'material.json'), JSON.stringify(material))
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
    const finish = stage('마무리')
    await expect(finish).toContainText('내 차례')
    await finish.click()
    const output = page.getByRole('region', { name: '재질 마무리', exact: true })
    const picture = output.getByLabel(`재질 ${repeat === 'horizontal' ? '3×1' : '1×3'} 반복 보기`, { exact: true })
    await expect(picture.locator('image')).toHaveCount(3)
    await expect(picture.getByRole('button')).toHaveCount(2)
    await expect(output.getByRole('combobox')).toHaveCount(0)
    await expect(output.getByRole('button', { name: '변형 나란히', exact: true })).toHaveCount(0)
    await expectCompactReview(picture, '확정하고 등록')
  }
})

test('새 타일셋: 세부 설정을 펼치지 않고 재질을 정해 만들기 시작', async () => {
  await (await library()).getByRole('button', { name: '새 에셋', exact: true }).click()
  const form = await describeAsset('타일셋', 'new_terrain', '풀과 흙의 경계.')
  const details = form.getByRole('button', { name: '세부 설정', exact: true })
  const problem = form.getByRole('alert').filter({ hasText: '위와 아래에 쓸 재질을 고르거나 설명을 적으세요.' })
  const start = form.getByRole('button', { name: '만들기 시작', exact: true })
  await expect(details).toHaveAttribute('aria-expanded', 'false')
  await expect(problem).toBeVisible()
  await expect(start).toBeDisabled()
  await form.getByRole('textbox', { name: '위 재질(땅) 설명', exact: true }).fill('밝은 풀')
  await form.getByRole('textbox', { name: '아래 재질(빈 곳) 설명', exact: true }).fill('어두운 흙')
  await expect(problem).toHaveCount(0)
  await expect(details).toHaveAttribute('aria-expanded', 'false')
  await start.click()
  await expect(sheetPage()).toBeVisible()
})

test('타일셋: finished material references, 47 corners and the game camera snapshot lead to five requests', async () => {
  const materialDir = join(game, 'art/make/stone_floor')
  const materialStatus = JSON.parse(readFileSync(join(materialDir, 'status.json'), 'utf8')) as StatusFile
  materialStatus.steps['05-material'].state = 'done'
  materialStatus.updatedAt = new Date().toISOString()
  writeFileSync(join(materialDir, 'status.json'), JSON.stringify(materialStatus))
  const form = await newAsset('타일셋')
  const tile = page.getByLabel('한 칸 크기 (px)', { exact: true })
  await tile.fill('24')
  await tile.blur()
  await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art/make/_game.json'), 'utf8'))).toMatchObject({ tileSize: 24, view: 'quarter' })
  await describeAsset('타일셋', 'grass_dirt', '회색 돌바닥 섬과 갈색 흙이 이어지는 경계.')
  // Choose both materials and the corner count on 새 에셋.
  await form.getByRole('combobox', { name: '위 재질(땅)', exact: true }).selectOption('stone_floor')
  await form.getByRole('textbox', { name: '아래 재질(빈 곳) 설명', exact: true }).fill('작은 돌이 섞인 갈색 흙')
  await form.getByRole('region', { name: '타일셋 구성', exact: true }).locator('summary').click()
  await form.getByRole('radiogroup', { name: '경계 타일 수', exact: true }).getByRole('radio', { name: '47장 (이웃 8칸으로 맞추고 Godot에서 칸마다 칠함)', exact: true }).check()
  await saveDraft('grass_dirt')
  const setup = page.getByRole('region', { name: '타일셋 구성', exact: true })
  await expectNoPageScroll()
  await setup.scrollIntoViewIfNeeded()
  await expect(setup.getByRole('radiogroup', { name: '경계 타일 수', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(detail().getByText(/^이 초안의 시점 · /)).toBeInViewport({ ratio: 1 })
  await expect(setup).toContainText('16장 (귀퉁이 4점으로 맞추고 반 칸 옮긴 레이어로 그림)')
  await expect(setup).toContainText('47장 (이웃 8칸으로 맞추고 Godot에서 칸마다 칠함)')
  await expect(detail().getByText(/^이 초안의 시점 · /)).toHaveText(/한 칸 크기 · 24px$/)
  await expect(detail().getByLabel('한 칸 크기 (px)', { exact: true })).toHaveCount(0)
  await expect(setup.getByLabel('위 재질(땅)', { exact: true })).toHaveValue('stone_floor')
  await expect(setup.getByRole('img', { name: '위 재질(땅) 첫 타일', exact: true })).toBeVisible()
  await expect(setup.getByLabel('아래 재질(빈 곳) 설명', { exact: true })).toHaveValue('작은 돌이 섞인 갈색 흙')
  await expect(setup.getByRole('radio', { name: '47장 (이웃 8칸으로 맞추고 Godot에서 칸마다 칠함)', exact: true })).toBeChecked()
  await expectNoPageScroll()
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
  })
  await expect(detail().getByText(/^이 초안의 시점 · /)).toHaveText(/한 칸 크기 · 24px$/)
  await expectHelp('마름모')
  await expectNoPageScroll()
  await expect.poll(() => savedSpec('grass_dirt').criteria.grid).toMatchObject({ cols: 456, rows: 168 })
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('회색 돌바닥 섬과 갈색 흙이 이어지는 경계.')
  await showRequests()
  const preview = page.getByRole('region', { name: '요청문', exact: true })
  await expect(preview.getByRole('region', { name: '요청문 목록', exact: true }).getByRole('button')).toHaveCount(5)
  await expect(preview.getByRole('img', { name: '경계 견본', exact: true })).toBeVisible()
  await expect(preview.getByRole('img', { name: '위 재질 첫 타일', exact: true })).toBeVisible()
  await expectNoPageScroll()
  await expectRequestDetailsLayout()
  await startMaking()
  const dir = join(game, 'art/make/grass_dirt')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as TilesetSpecFile
  const materialSpec = JSON.parse(readFileSync(join(materialDir, 'spec.json'), 'utf8')) as MaterialSpecFile
  expect(spec).toMatchObject({ kind: 'tileset', tileset: { layout: 47, tileSize: 24, view: 'quarter', upper: { source: 'asset', name: 'stone_floor' }, lower: { source: 'words', description: '작은 돌이 섞인 갈색 흙' } }, criteria: { grid: { cols: 456, rows: 168 }, outline: 'none', equipment: [] } })
  expect(spec.criteria.palette.colors).toEqual(expect.arrayContaining(materialSpec.criteria.palette.colors))
  const scale = tilesetScale(spec.tileset)
  const ref = PNG.sync.read(readFileSync(join(dir, 'tileset-ref.png')))
  expect([ref.width, ref.height]).toEqual([456 * scale, 168 * scale])
  const upperRef = PNG.sync.read(readFileSync(join(dir, 'upper-ref.png')))
  const source = PNG.sync.read(readFileSync(join(materialDir, 'tiles.png')))
  expect([upperRef.width, upperRef.height]).toEqual([24 * scale, 24 * scale])
  expect(upperRef.data.subarray(0, 4)).toEqual(source.data.subarray(0, 4))
  for (const file of ['skeleton.json', 'skeleton-ref.png', 'prop-ref.png', 'lower-ref.png', 'requests/directions.md']) expect(existsSync(join(dir, file))).toBe(false)
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((step) => step.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-tileset'])
  expect(manifest.view).toBe('quarter')
  const design = readFileSync(join(dir, manifest.steps[0].file), 'utf8')
  for (const text of ['ONE sample sheet', 'upper-ref.png', '2:1 isometric diamonds', ...materialSpec.criteria.palette.colors]) expect(design).toContain(text)
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  await expect(stageList().getByRole('button')).toHaveCount(4)
  await expect(stage('디자인')).toContainText('실행 전')
  await expect(stageItem('마무리')).toHaveAttribute('data-state', 'later')
  await expectNoPageScroll()
  mkdirSync(join(dir, '01-design'), { recursive: true })
  writeFileSync(join(dir, '01-design/design-v1.png'), readFileSync(join(dir, 'tileset-ref.png')))
  const now = new Date().toISOString()
  const status: StatusFile = { version: 1, char: spec.char, updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((step): [string, StepRecord] => [step.id, {
      state: step.id === '01-design' ? 'needs_review' : 'pending', attempt: 1, startedAt: now, endedAt: now,
      handled: [], candidates: step.id === '01-design' ? ['01-design/design-v1.png'] : [], outputs: [], checks: [], message: null
    }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(stage('디자인')).toContainText('내 차례')
  await expect(nextTask()).toContainText('후보 하나 고르기 (1–1)')
  await expect(page.getByRole('img', { name: '후보 1', exact: true })).toBeVisible()
  await expectNoPageScroll()
})

test('타일셋 마무리: island seams, bitmask hover, pointer and keyboard fixes, running states and checked confirmation', async () => {
  const dir = join(game, 'art/make/grass_dirt')
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as TilesetSpecFile
  const settings = spec.tileset
  const [w, h] = tileDimensions(settings)
  const [iw, ih] = tilesetCanvas(settings)
  const guide = tilesetReference({ ...settings, variantPatch: undefined })
  const island = new PNG({ width: iw, height: ih })
  for (const pixel of guide.pixels) island.data.set([128, 128, 128, 255], (pixel.y * iw + pixel.x) * 4)
  const atlas = new PNG({ width: w * 8, height: h * 6 })
  const entries = tileEntries(settings)
  const masks = tilesetMasks(settings.layout)
  const [cols, rows] = islandSize(settings.layout)
  const mismatches: TilesetOutput['mismatches'] = []
  for (let y = 0; y < rows && !mismatches.length; y++) {
    for (let x = 0; x < cols - 1 && !mismatches.length; x++) {
      const a = maskAt(settings.layout, x, y)
      const b = maskAt(settings.layout, x + 1, y)
      if (a === null || b === null) continue
      mismatches.push({ a: masks.indexOf(a), b: masks.indexOf(b), direction: 'right', pixels: 1 })
    }
  }
  const output: TilesetOutput = { version: 1, layout: 47, tileSize: 24, view: 'quarter', tileWidth: w, tileHeight: h, columns: 8, tiles: entries, pairs: 392, mismatches, harmonized: { changedPixels: 1 },
    variants: { file: 'variants.png', upper: 0, lower: 1, weights: { upper: [1], lower: [1, 1] } } }
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  mkdirSync(join(dir, '05-tileset/review'), { recursive: true })
  writeFileSync(join(dir, '04-touch/base.png'), PNG.sync.write(island))
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(atlas))
  writeFileSync(join(dir, 'lower.png'), PNG.sync.write(new PNG({ width: w, height: h })))
  writeFileSync(join(dir, 'variants.png'), PNG.sync.write(new PNG({ width: w, height: h })))
  writeFileSync(join(dir, 'tiles.aseprite'), emptyAseprite())
  writeFileSync(join(dir, '05-tileset/review/island.png'), PNG.sync.write(island))
  const changed = PNG.sync.read(PNG.sync.write(island))
  changed.data.set([255, 0, 255, 255], (guide.pixels[0].y * iw + guide.pixels[0].x) * 4)
  writeFileSync(join(dir, '05-tileset/review/harmonized.png'), PNG.sync.write(changed))
  writeFileSync(join(dir, 'tileset.json'), JSON.stringify(output))
  const workPngSha256 = Object.fromEntries(['tiles.png', 'lower.png'].map((file) => {
    const bytes = readFileSync(join(dir, file))
    writeFileSync(join(dir, '05-tileset', file), bytes)
    return [file, createHash('sha256').update(bytes).digest('hex')]
  }))
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const now = new Date().toISOString()
  const status: StatusFile = { version: 1, char: spec.char, updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((step): [string, StepRecord] => [step.id, {
      state: step.id === '05-tileset' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], message: null,
      ...(step.id === '05-tileset' ? { workPngSha256 } : {}),
      outputs: step.id === '05-tileset' ? [{ file: 'tiles.png', label: '타일 모음' }, { file: 'tileset.json', label: '연결 검사' }, { file: '05-tileset/review/island.png', label: '검토 섬' }] : [],
      checks: step.id === '05-tileset' ? ['confirmedPicture', 'fits', 'alpha', 'palette', 'masks', 'neighbours', 'aseprite'].map((id) => ({ id, ok: id !== 'neighbours', detail: id === 'neighbours' ? '이웃 한 쌍의 경계가 다릅니다.' : '통과' })) : []
    }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const statusBefore = readFileSync(join(dir, 'status.json'))
  const finish = stage('마무리')
  await expect(finish).toContainText('내 차례')
  await finish.click()
  const result = page.getByRole('region', { name: '타일셋 마무리', exact: true })
  const picture = result.getByRole('img', { name: '이어 붙인 섬', exact: true })
  await expect(picture.locator('image')).toHaveCount(1)
  expect(await picture.locator('polyline').count()).toBeGreaterThan(0)
  await expect(result).toContainText('맞지 않는 경계 1쌍')
  await expect(nextTask()).toContainText('이유를 적고 확정')
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeDisabled()
  await expect(page.getByLabel('그대로 확정할 이유', { exact: true })).toBeVisible()
  await expect(result).toContainText('에이전트가 경계를 1칸 고쳤습니다')
  const originalPicture = await picture.locator('image').getAttribute('href')
  await result.getByRole('button', { name: '고친 경계 보기', exact: true }).click()
  await expect(picture.locator('image')).not.toHaveAttribute('href', originalPicture!)
  await expect(result).toContainText('분홍색이 고친 위치')
  await result.getByRole('button', { name: '고친 경계 보기', exact: true }).click()
  await expect(page.getByRole('group', { name: '바탕', exact: true })).toHaveCount(0)
  // 다시 요청 is the side panel's foot (2026-11-25); with a fix to send its reason-only button is this one.
  await expectCompactReview(picture, '이유만 적고 다시 요청')
  await expect(result.getByText('바닥 변형 위 0장 · 아래 1장 · 비율은 바닥 변형에서', { exact: true })).toBeVisible()
  await result.getByRole('button', { name: '바닥 변형', exact: true }).click()
  const variants = result.getByRole('region', { name: '바닥 변형 비율과 미리보기' })
  await variants.getByRole('button', { name: '위 재질', exact: true }).click()
  const zeroGuide = variants.getByText('위 재질 변형 0장. ‘고칠 점’에 ‘점을 지운 위 재질 바닥 한 장’을 적고 ‘이유만 적고 다시 요청’을 누르세요.', { exact: true })
  await expect(zeroGuide).toBeVisible()
  await expect(page.getByLabel('고칠 점 (선택)', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '이유만 적고 다시 요청', exact: true })).toBeVisible()
  await variants.getByRole('button', { name: '아래 재질', exact: true }).click()
  await expect(zeroGuide).toHaveCount(0)
  const preview = variants.getByRole('img', { name: '아래 재질 16×12칸 미리보기' })
  const mixed = preview.locator('use')
  await expect(mixed).toHaveCount(192)
  await expect(preview.locator('use[href$="-1"]').first()).toBeAttached()
  const basicWeight = variants.getByRole('spinbutton', { name: '기본 타일' })
  const extraWeight = variants.getByRole('spinbutton', { name: '변형 1' })
  const saveWeights = variants.getByRole('button', { name: '비율 저장' })
  await extraWeight.fill('0')
  await expect(preview.locator('use[href$="-1"]')).toHaveCount(0)
  await basicWeight.fill('0')
  await expect(saveWeights).toBeDisabled()
  await basicWeight.fill('2')
  await saveWeights.click()
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'tileset.json'), 'utf8')).variants.weights).toEqual({ upper: [1], lower: [2, 0] })
  await expect(variants.getByRole('button', { name: '아래 재질', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(extraWeight).toHaveValue('0')
  if (output.variants) output.variants.weights.lower = [2, 0]
  await result.getByRole('button', { name: '타일 모음', exact: true }).click()
  const sheet = result.getByLabel('타일 모음과 수정 표시', { exact: true })
  await expect(sheet.getByRole('button')).toHaveCount(48)
  const first = sheet.getByRole('button', { name: '타일 1, 가로 0 세로 0', exact: true })
  const second = sheet.getByRole('button', { name: '타일 2, 가로 1 세로 0', exact: true })
  await expect(first.locator('title')).toHaveText('타일 1 · 이웃에 땅 없음')
  await first.hover()
  const bitmask = result.getByLabel('타일 연결 값', { exact: true })
  await expect(bitmask).toBeVisible()
  await expect(bitmask).toHaveText('타일 1 · 가로 0 세로 0 · 이웃에 땅 없음')
  await first.focus()
  await first.press('ArrowRight')
  await expect(second).toBeFocused()
  await expect(bitmask).toContainText('가로 1 세로 0')
  await second.press('ArrowUp')
  await expect(second).toBeFocused()
  await second.press('ArrowDown')
  await expect(sheet.getByRole('button', { name: '타일 10, 가로 1 세로 1', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(second).toBeFocused()
  const lower = sheet.getByRole('button', { name: '아래 재질, 가로 7 세로 5', exact: true })
  await lower.click()
  await expect(lower).toHaveAttribute('aria-pressed', 'true')
  await expect(bitmask).toHaveText('아래 재질 · 가로 7 세로 5')
  await lower.press('ArrowDown')
  await expect(lower).toBeFocused()
  await lower.press('Enter')
  await expect(lower).toHaveAttribute('aria-pressed', 'false')
  await second.focus()
  await second.press('Enter')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(result).toContainText('수정 표시 타일 2, 타일 1')
  await expectCompactReview(sheet, '표시한 타일 다시 요청')
  await page.getByRole('button', { name: '표시한 타일 다시 요청', exact: true }).click()
  await expectDecisionLayout()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-tileset', kind: 'fix', edits: { tiles: [1, 0] }, reason: null })
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  expect(readFileSync(join(dir, 'status.json'))).toEqual(statusBefore)
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['05-tileset'].handled.push(fix.id)
  status.steps['05-tileset'].state = 'running'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('작업 중')
  await expect(nextTask()).toContainText(/에이전트 작업 중.*마무리 다시 요청함/)
  status.updatedAt = new Date(Date.now() - 25 * 60 * 1000).toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('응답 없음')
  await expect(nextTask()).toContainText('에이전트 창에서 멈췄는지 보고')
  await expectDecisionLayout()
  output.mismatches = []
  writeFileSync(join(dir, 'tileset.json'), JSON.stringify(output))
  status.steps['05-tileset'].state = 'needs_review'
  status.steps['05-tileset'].attempt = 2
  status.steps['05-tileset'].checks = status.steps['05-tileset'].checks.map((check) => ({ ...check, ok: true }))
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('내 차례')
  await result.getByRole('button', { name: '이어 붙인 섬', exact: true }).click()
  await expect(picture.locator('polyline')).toHaveCount(0)
  await expect(result).toContainText('모든 이웃 타일의 경계가 이어집니다.')
  await expectCompactReview(picture, '확정하고 게임에 넣기')
  await confirmIntoGame('grass_dirt')
  const confirm = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  expect(confirm).toMatchObject({ step: '05-tileset', kind: 'confirm' })
  status.steps['05-tileset'].handled.push(confirm.id)
  status.steps['05-tileset'].state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('제작이 끝났습니다')
  await stage('게임에 들어감').click()
  await expect(picture).toBeVisible()
  await expectNoPageScroll()
  await result.getByRole('button', { name: '타일 모음', exact: true }).click()
  await expect(first).toHaveAttribute('aria-disabled', 'true')
  await first.click({ force: true }) // aria-disabled: Playwright would wait forever for it to become enabled
  await expect(first).toHaveAttribute('aria-pressed', 'false')
  expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
  await expectNoPageScroll()
})

test('타일셋: only an edited neighbour failure may be confirmed with a short reason; an editor failure needs the tool', async () => {
  const dir = join(game, 'art/make/grass_dirt')
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  const decisions = JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile
  const step = status.steps['05-tileset']
  step.state = 'needs_review'
  step.attempt++
  step.handled = decisions.decisions.map((decision) => decision.id)
  step.checks = step.checks.map((check) => ({ ...check, ok: check.id !== 'aseprite' }))
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const finish = stage('마무리')
  await expect(finish).toContainText('내 차례')
  await finish.click()
  await expect(nextTask()).toContainText('Aseprite가 설치돼 있는지 확인하고 마무리를 다시 요청하세요')
  await expect(page.getByText('타일 모음에서 누르거나 방향키와 Enter로 고칠 타일을 표시하세요.', { exact: true })).toHaveCount(0)
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  const reason = page.getByLabel('그대로 확정할 이유', { exact: true })
  await expect(confirm).toHaveCount(0)
  await expect(reason).toHaveCount(0)
  await expectNoPageScroll()
  step.checks = step.checks.map((check) => ({ ...check, ok: check.id !== 'neighbours' }))
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('이유를 적고 확정')
  await expect(confirm).toBeDisabled()
  await reason.fill('눈으로 이웃 경계를 확인했습니다.')
  await expect(confirm).toBeEnabled()
  await page.getByRole('region', { name: '타일셋 마무리', exact: true }).getByRole('button', { name: '이어 붙인 섬', exact: true }).click()
  await expectCompactReview(page.getByRole('img', { name: '이어 붙인 섬', exact: true }), '확정하고 게임에 넣기')
  const before = readFileSync(join(dir, 'status.json'))
  await confirm.click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-tileset', kind: 'confirm', reason: '눈으로 이웃 경계를 확인했습니다.' })
  await page.getByRole('button', { name: '이동한 등록본 찾기', exact: true }).click()
  await page.getByRole('button', { name: '게임에 넣기', exact: true }).click()
  await takeOutOfGame('grass_dirt')
  const decision = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  step.handled.push(decision.id)
  step.state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('제작이 끝났습니다')
})

test('타일셋: invalid working tiles redo the finish; invalid confirmed samples redo the pixel picture', async () => {
  const dir = join(game, 'art/make/grass_dirt')
  const before = readFileSync(join(dir, '04-touch/base.png'))
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  const touch = structuredClone(status.steps['04-touch'])
  for (const confirmed of [true, false]) {
    const decisions = JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile
    status.steps['05-tileset'] = { ...status.steps['05-tileset'], state: 'failed', attempt: status.steps['05-tileset'].attempt + 1, handled: decisions.decisions.map((decision) => decision.id),
      checks: [{ id: 'confirmedPicture', ok: confirmed, detail: confirmed ? '확정한 견본은 맞습니다.' : '확정한 견본의 칸이 비었습니다.' }, { id: 'alpha', ok: false, detail: '빈 칸이 있습니다.' }], message: '빈 칸을 채워 주세요.' }
    status.updatedAt = new Date().toISOString()
    writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
    const finish = stage('마무리')
    await expect(finish).toContainText('실패')
    await finish.click()
    await expect(nextTask()).toContainText(confirmed ? '에이전트가 ‘마무리’ 단계를 마치지 못했습니다' : '픽셀 그림을 다시 요청하세요')
    await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toHaveCount(0)
    const action = confirmed ? '다시 요청' : '픽셀 그림으로 이동'
    await expectCompactReview(page.getByRole('region', { name: '타일셋 마무리', exact: true }), action)
    if (!confirmed) await page.getByRole('button', { name: action, exact: true }).click()
    const redo = page.getByRole('region', { name: '다시 요청', exact: true })
    await redo.getByLabel('고칠 점', { exact: true }).fill('빈 칸을 채워 주세요.')
    await redo.getByRole('button', { name: confirmed ? '다시 요청' : '글로 다시 요청 · 손질 처음부터', exact: true }).click()
    await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: confirmed ? '05-tileset' : '04-touch', kind: 'redo' })
    expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(before)
    expect((JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile).steps['04-touch']).toEqual(touch)
    await expectDecisionLayout()
  }
})

test('타일셋: 16 corner tiles can describe both materials in words with side-view ground edges', async () => {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  const form = await newAsset()
  await describeAsset('타일셋', 'wall_edge', '벽돌 면과 흙의 경계.')
  await form.getByRole('region', { name: '타일셋 구성', exact: true }).locator('summary').click()
  await expect(form.getByRole('radiogroup', { name: '경계 타일 수', exact: true }).getByRole('radio', { name: '16장 (귀퉁이 4점으로 맞추고 반 칸 옮긴 레이어로 그림)', exact: true })).toBeChecked()
  const material = '🧱'.repeat(199) + '끝'
  const initialMaterial = form.getByRole('textbox', { name: '위 재질(땅) 설명', exact: true })
  await expect(initialMaterial).toHaveAccessibleDescription('200자 남음')
  await initialMaterial.fill(material + '흙')
  await expect(initialMaterial).toHaveValue(material)
  await expect(initialMaterial).toHaveAccessibleDescription(/0자 남음.*넘친 1자는 입력되지 않았습니다/)
  await initialMaterial.evaluate((input: HTMLInputElement) => input.setSelectionRange(2, 2))
  await page.keyboard.insertText('새')
  await expect(initialMaterial).toHaveValue(material)
  await expect(initialMaterial).toHaveJSProperty('selectionStart', 2)
  await form.getByRole('textbox', { name: '아래 재질(빈 곳) 설명', exact: true }).fill('어두운 흙')
  await expectNoPageScroll()
  await saveDraft('wall_edge')
  const setup = page.getByRole('region', { name: '타일셋 구성', exact: true })
  await expectHelp('지면과 그 경계')
  await expect(setup.getByRole('radio', { name: '16장 (귀퉁이 4점으로 맞추고 반 칸 옮긴 레이어로 그림)', exact: true })).toBeChecked()
  await expectNoPageScroll()
  await setup.scrollIntoViewIfNeeded()
  await expect(setup.getByRole('radiogroup', { name: '경계 타일 수', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(detail().getByText(/^이 초안의 시점 · /)).toBeInViewport({ ratio: 1 })
  const savedMaterial = setup.getByLabel('위 재질(땅) 설명', { exact: true })
  await expect(savedMaterial).toHaveValue(material)
  await expect(savedMaterial).toHaveAccessibleDescription(/^0자 남음/)
  const beforeReplacement = '🍃'.repeat(199) + '끝'
  await savedMaterial.fill(beforeReplacement + '잎')
  await expect(savedMaterial).toHaveValue(beforeReplacement)
  await savedMaterial.evaluate((input: HTMLInputElement) => input.setSelectionRange(2, 4))
  await page.keyboard.insertText('새🍃')
  const updated = '🍃새' + '🍃'.repeat(197) + '끝'
  await expect(savedMaterial).toHaveValue(updated)
  await expect(savedMaterial).toHaveJSProperty('selectionStart', 3)
  await expect(savedMaterial).toHaveAccessibleDescription(/0자 남음.*넘친 1자는 입력되지 않았습니다/)
  await savedMaterial.press('Delete')
  await expect(savedMaterial).toHaveAccessibleDescription('1자 남음')
  await page.keyboard.insertText('🍃')
  await expect(savedMaterial).toHaveValue(updated)
  await expect(setup.getByLabel('아래 재질(빈 곳) 설명', { exact: true })).toHaveValue('어두운 흙')
  await page.getByRole('textbox', { name: '설명', exact: true }).fill('벽돌 면과 흙의 경계.')
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  for (let i = 0; i < 2; i++) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await showRequests()
  await expectNoPageScroll()
  await expectRequestDetailsLayout()
  await startMaking()
  const dir = join(game, 'art/make/wall_edge')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as TilesetSpecFile
  expect(spec.tileset).toMatchObject({ layout: 16, tileSize: 32, view: 'side', upper: { source: 'words', description: updated }, lower: { source: 'words' } })
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  const design = readFileSync(join(dir, manifest.steps[0].file), 'utf8')
  expect(design).toContain('16 four-corner masks')
  expect(design).toContain('side view: ground surface and its edge only')
  for (const file of ['upper-ref.png', 'lower-ref.png']) expect(existsSync(join(dir, file))).toBe(false)
  await expectNoPageScroll()
})

test('타일셋: odd quarter sizes explain how to choose an even game size before starting', async () => {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 15 }))
  await newAsset('타일셋')
  const form = await describeAsset('타일셋', 'odd_terrain', '풀과 흙의 경계.')
  await form.getByRole('textbox', { name: '위 재질(땅) 설명', exact: true }).fill('초록 풀')
  await form.getByRole('textbox', { name: '아래 재질(빈 곳) 설명', exact: true }).fill('갈색 흙')
  // Before anything is made, the reason says how to choose an even size in the game's view, and nothing can start.
  await expect(form.getByRole('alert')).toContainText('짝수')
  await expect(form.getByRole('alert')).toContainText('게임 시점 옆의 한 칸 크기')
  await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeDisabled()
  await expect(detail().getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true })).toBeDisabled()
  await expectNoPageScroll()
  expect(existsSync(join(game, 'art/make/odd_terrain'))).toBe(false)
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
  })
})

test('맵: choose finished assets, review a tiny colour map, paint and move props, then confirm a Godot draft', async () => {
  // Registration needs a loader that can draw the room pictures.
  cpSync(join(APP_DIR, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
  })
  const now = new Date().toISOString()
  const tileset = { tileSize: 32, view: 'side' as const, layout: 16 as const, upper: { source: 'words' as const, description: '갈색 흙' }, lower: { source: 'words' as const, description: '초록 풀' } }
  const resources = [
    newSpec('map_ground', { kind: 'tileset', tileset }, now, []),
    newSpec('map_tree', { kind: 'prop', prop: { tileSize: 32, view: 'side', footprint: [1, 1], heightAllowance: 1, shadow: false } }, now, [])
  ]
  for (const result of resources) {
    if (!result.ok) throw new Error('map resource fixture')
    const spec = result.value
    const dir = join(game, 'art/make', spec.char)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec))
    writeFileSync(join(dir, '_display.json'), JSON.stringify({ name: spec.kind === 'tileset' ? '숲 바닥' : '숲 나무' }))
    const record: StepRecord = { state: 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [], outputs: [], checks: [], message: null }
    writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, char: spec.char, updatedAt: now, manifestSha256: '' /* status.json requires a string */, steps: { [`05-${spec.kind}`]: record } }))
    const meta = spec.kind === 'tileset'
      ? { version: 1, ...tileset, tileWidth: 32, tileHeight: 32, columns: 8, tiles: tileEntries(tileset), pairs: 128, mismatches: [] }
      : { version: 1, tileSize: 32, footprint: [1, 1], anchor: [16, 64], collision: { x: 0, y: 32, width: 32, height: 32 } }
    writeFileSync(join(dir, `${spec.kind}.json`), JSON.stringify(meta))
    const image = new PNG({ width: spec.kind === 'tileset' ? 256 : 32, height: 64 })
    image.data.fill(255)
    if (spec.kind === 'tileset') {
      const [x, y] = tileEntries(tileset).at(-1)!.atlas
      for (let row = y * 32; row < (y + 1) * 32; row++) {
        for (let col = x * 32; col < (x + 1) * 32; col++) {
          const offset = (row * image.width + col) * 4
          image.data.set([128, 80, 48, 255], offset)
        }
      }
    }
    writeFileSync(join(dir, spec.kind === 'tileset' ? 'tiles.png' : `${spec.char}.png`), PNG.sync.write(image))
  }
  const form = await newAsset()
  await describeAsset('맵', 'forest_village', '숲 가운데 작은 마을과 흙길')
  // 새 에셋's map choices: the finished tilesets and props to use (same tile size and view as the game).
  // 자세히 정하기's panel covers the right of the form: folded to choose, opened again for the draft.
  await foldDetail()
  const uses = form.getByRole('group', { name: '쓸 재료', exact: true })
  await expect(uses.getByText('위 갈색 흙 · 아래 초록 풀')).toBeVisible()
  await expect(uses.getByText('1×1칸', { exact: true })).toBeVisible()
  await expect(uses.locator('.mk-map-asset img')).toHaveCount(2)
  await uses.getByRole('checkbox', { name: '숲 바닥', exact: true }).check()
  await uses.getByRole('checkbox', { name: '숲 나무', exact: true }).check()
  await detail().getByRole('button', { name: '자세히 정하기', exact: true }).click()
  await saveDraft('forest_village')
  const setup = page.getByRole('region', { name: '맵 구성', exact: true })
  await expectNoPageScroll()
  const descriptionField = form.getByRole('textbox', { name: '설명', exact: true })
  await descriptionField.scrollIntoViewIfNeeded()
  await expect(descriptionField).toBeInViewport({ ratio: 1 })
  await setup.scrollIntoViewIfNeeded()
  await expect(setup.getByRole('group', { name: '쓸 프롭', exact: true })).toBeInViewport({ ratio: 1 })
  expect(await setup.locator('xpath=ancestor::fieldset[1]').evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop)).toBe(0)
  const previewRequest = form.getByRole('button', { name: '요청문 보기', exact: true })
  await setup.getByLabel('가로 칸', { exact: true }).fill('7')
  await expect(page.getByRole('alert').filter({ hasText: '8–128' })).toBeVisible()
  await expect(previewRequest).toBeDisabled()
  await setup.getByLabel('가로 칸', { exact: true }).fill('8')
  await setup.getByLabel('세로 칸', { exact: true }).fill('8')
  await expect(setup.getByRole('group', { name: '쓸 타일셋', exact: true }).getByRole('checkbox', { name: '숲 바닥', exact: true })).toBeChecked()
  await expect(setup.getByRole('group', { name: '쓸 프롭', exact: true }).getByRole('checkbox', { name: '숲 나무', exact: true })).toBeChecked()
  await expect(page.getByRole('textbox', { name: '설명', exact: true })).toHaveValue('숲 가운데 작은 마을과 흙길')
  await expectHelp('그림과 Godot용 배치 초안')
  await expect(previewRequest).toBeEnabled()
  await expectNoPageScroll()
  await expect(setup.getByLabel('가로 칸', { exact: true })).toHaveValue('8')
  const description = '숲 가운데 작은 마을과 흙길, 북쪽 연못'
  await page.getByRole('textbox', { name: '설명', exact: true }).fill(description)
  await expect(page.getByRole('textbox', { name: '설명', exact: true })).toHaveAttribute('maxlength', '2000')
  await expect.poll(() => (JSON.parse(readFileSync(join(game, 'art/make/forest_village/spec.json'), 'utf8')) as MapSpecFile).map.description).toBe(description)
  // The description beside the map choices reflects the saved draft.
  await expect(page.getByRole('textbox', { name: '설명', exact: true })).toHaveValue(description)
  await expectNoPageScroll()
  await expect(page.getByRole('textbox', { name: '설명', exact: true })).toHaveValue(description)
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  for (let i = 0; i < 2; i++) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await showRequests()
  const godotDraft = page.getByText('받는 것: 그림과 Godot용 배치 초안. Godot에서 직접 배치하세요.', { exact: true })
  await expect(godotDraft).toBeVisible()
  await expect(godotDraft.locator('xpath=ancestor::details')).toHaveCount(0)
  await expectNoPageScroll()
  await expectRequestDetailsLayout()
  await startMaking()
  const dir = join(game, 'art/make/forest_village')
  await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MapSpecFile
  expect(spec.map).toMatchObject({ size: [8, 8], tileSize: 32, view: 'side', tilesets: ['map_ground'], props: ['map_tree'] })
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.steps.map((step) => step.id)).toEqual(['01-design', '02-pixel', '05-map'])
  expect(existsSync(join(dir, 'skeleton.json'))).toBe(false)
  const design = readFileSync(join(dir, manifest.steps[0].file), 'utf8')
  expect(design).toContain('초록 풀')
  expect(design).toContain('draft layout for Godot')
  await expect(nextTask()).toContainText('실행을 눌러 다음 단계를 시작하세요')
  await expect(page.getByRole('region', { name: '에이전트 실행', exact: true })).toBeVisible()
  await expectNoPageScroll() // before the first run there is no picture or review note yet
  await expect(stageList().getByRole('button')).toHaveCount(4)
  mkdirSync(join(dir, '01-design'), { recursive: true })
  mkdirSync(join(dir, '02-pixel'), { recursive: true })
  const concept = new PNG({ width: 256, height: 256 })
  concept.data.fill(255)
  const conceptBytes = PNG.sync.write(concept)
  for (const file of ['01-design/a.png', '01-design/b.png']) writeFileSync(join(dir, file), conceptBytes)
  const colour = new PNG({ width: 8, height: 8 })
  colour.data.fill(255)
  const colourBytes = PNG.sync.write(colour)
  writeFileSync(join(dir, '02-pixel/pixel.png'), colourBytes)
  const status: StatusFile = { version: 1, char: spec.char, updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(manifest.steps.map((step): [string, StepRecord] => [step.id, {
      state: step.id === '01-design' ? 'needs_review' : 'pending', attempt: 1, startedAt: now, endedAt: now, handled: [],
      candidates: step.id === '01-design' ? ['01-design/a.png', '01-design/b.png'] : [], outputs: [], checks: [], message: null
    }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('후보 하나 고르기 (1–2)')
  await expectNoPageScroll()
  // Hold the roster for the next prompt until the review has scrolled once.
  const releaseRoster = await app.evaluateHandle(({ ipcMain }, channel) => {
    const roster: TeamRoster = { members: [{ team: 'maker-test', name: 'reviewer' }] }
    const reply = new Promise<TeamRoster>((resolve) => {
      ipcMain.once('test:release-team-roster', () => resolve(roster))
    })
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => reply)
    return () => { ipcMain.emit('test:release-team-roster') }
  }, IPC.getTeamRoster)
  await page.getByRole('button', { name: '후보 1로 진행 (1)', exact: true }).click()
  await expectDecisionLayout(async () => {
    const team = page.getByRole('combobox', { name: '작업 지시를 받을 팀원' })
    await expect(team).toBeHidden()
    await releaseRoster.evaluate((release) => release())
    await expect(team.locator('option', { hasText: 'maker-test · reviewer' })).toHaveCount(1)
    await expect(team).toBeEnabled()
  })
  await releaseRoster.dispose()
  const pick = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  status.steps['01-design'].handled.push(pick.id)
  status.steps['01-design'].state = 'done'
  status.steps['01-design'].outputs = [{ file: '01-design/a.png', label: '고른 디자인' }]
  status.steps['02-pixel'].state = 'needs_review'
  status.steps['02-pixel'].outputs = [{ file: '02-pixel/pixel.png', label: '칸 색상표' }]
  const grass = 'words:초록 풀'
  const dirt = 'words:갈색 흙'
  const terrains = [{ id: grass, name: '초록 풀', color: '#205020' }, { id: dirt, name: '갈색 흙', color: '#805030' }]
  const initialTerrain = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => grass))
  const terrainPath = join(dir, '02-pixel/terrain.json')
  writeFileSync(terrainPath, JSON.stringify({ version: 1, terrains, terrain: initialTerrain }))
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await stage('칸 색상표').click()
  const terrainReview = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
  const terrainDrawing = terrainReview.getByLabel('맵 편집 그림', { exact: true })
  await expect(nextTask()).toContainText('확인 대기')
  const comparison = terrainReview.getByRole('figure', { name: '방 콘셉트 / 칸 색상표', exact: true })
  await expect(comparison.getByRole('slider', { name: '비교 분할선' })).toBeVisible()
  await expect(terrainDrawing.locator('image')).toHaveAttribute('href', /^data:image\/png/)
  await expect(terrainDrawing).toBeVisible()
  await terrainReview.getByRole('button', { name: '칸 고치기', exact: true }).click()
  await terrainReview.getByLabel('칠할 지형', { exact: true }).selectOption(dirt)
  const box = await terrainDrawing.boundingBox()
  await terrainReview.getByRole('button', { name: '지형 칸', exact: true }).press('Enter')
  await expect(terrainDrawing.locator('path[fill="#805030"]')).toHaveCount(1)
  expect(await terrainDrawing.boundingBox()).toEqual(box)
  expect(JSON.parse(readFileSync(terrainPath, 'utf8')).terrain[0][0]).toBe(grass)
  await page.getByRole('button', { name: /^칸 색상표 확정/ }).click()
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).steps['02-pixel'].state).toBe('done')
  expect(JSON.parse(readFileSync(terrainPath, 'utf8')).terrain[0][0]).toBe(dirt)
  await expect(stage('배치 초안')).toContainText('에이전트 차례')
  await expect(sheetPage().locator('.screen-head').getByRole('button', { name: '실행', exact: true })).toBeVisible()
  const mapTool = join(APP_DIR, '..', 'tools/make/map.py')
  execFileSync('python3', [mapTool, dir, '--prop', 'map_tree', '2', '2'], { timeout: 60_000, killSignal: 'SIGKILL' })
  Object.assign(status, JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')))
  let finishStep = status.steps['05-map']
  const originalChecks = finishStep.checks
  finishStep.checks = [{ id: 'terrain', ok: false, detail: '지형을 다시 확인하세요.' }]
  const treeFile = join(game, 'art/make/map_tree/map_tree.png')
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const finish = stage('배치 초안')
  await expect(finish).toContainText('내 차례')
  await stage('칸 색상표').click()
  await expect(nextTask()).toContainText('확정됨')
  await expect(terrainDrawing.locator('path[fill="#805030"]')).toHaveCount(1)
  await expectNoPageScroll()
  await finish.click()
  const result = page.getByRole('region', { name: '맵 배치 초안', exact: true })
  await expectViewBarOnTop()
  await page.locator('.view-bar').getByRole('group', { name: '맵 보기' }).getByRole('button', { name: '디자인', exact: true }).click()
  await expect(result.getByRole('img', { name: '고른 맵 디자인', exact: true })).toBeVisible()
  await expectNoPageScroll()
  await page.getByRole('group', { name: '맵 보기' }).getByRole('button', { name: '배치 보기', exact: true }).click()
  await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toHaveCount(0)
  await expectNoPageScroll()
  finishStep.checks = originalChecks
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  await expect(confirm).toBeEnabled()
  const editPlacement = result.getByRole('button', { name: '칸과 소품을 고쳐서 다시', exact: true })
  const comparePlacement = result.getByRole('button', { name: '견주기', exact: true })
  await editPlacement.click()
  const prop = result.getByRole('button', { name: '프롭 1 map_tree', exact: true })
  const zoom = page.locator('.view-bar').getByRole('group', { name: '맵 배율', exact: true })
  for (const value of [1, 2, 4]) {
    await zoom.getByRole('button', { name: `${value}배`, exact: true }).click()
    const marker = (await prop.boundingBox())!
    expect(Math.abs(marker.width - 12)).toBeLessThanOrEqual(1)
    expect(Math.abs(marker.height - 12)).toBeLessThanOrEqual(1)
    await expectNoPageScroll()
  }
  await zoom.getByRole('button', { name: '맞춤', exact: true }).click()
  // 아래 재질 빼기 (G-112): the white base goes away, with a 16×16 brown corner and the 32×64 white prop still visible.
  const backdrop = page.locator('.view-bar').getByRole('group', { name: '맵 바탕', exact: true })
  await backdrop.getByRole('button', { name: '아래 재질 빼기', exact: true }).click()
  await expect(result.getByRole('status').first()).toContainText('아래 재질과 같은 픽셀 63,232개를 빼고 회색 위에 보임')
  await expect(result.locator('.mk-map-stage')).toHaveAttribute('data-clear', 'true')
  await expectNoPageScroll()
  await backdrop.getByRole('button', { name: '그림 그대로', exact: true }).click()
  await expect(result.locator('.mk-map-stage')).not.toHaveAttribute('data-clear', 'true')
  // The prop's picture changes after the draft was made: the view is off and says why (T7 re-review P2-5).
  const treeBytes = readFileSync(treeFile)
  const redrawn = new PNG({ width: 32, height: 64 })
  redrawn.data.fill(128)
  writeFileSync(treeFile, PNG.sync.write(redrawn))
  await stage('칸 색상표').click()
  await finish.click()
  await expect(backdrop.getByRole('button', { name: '아래 재질 빼기', exact: true })).toBeDisabled()
  await expect(result).toContainText('아래 재질 빼기 꺼짐: 맵을 만든 뒤 프롭 그림(map_tree)이 바뀌어')
  // Read out as a status, and as the button's description (T7 last P3).
  await expect(result.getByRole('status').filter({ hasText: '아래 재질 빼기 꺼짐' })).toHaveCount(1)
  await expect(backdrop.getByRole('button', { name: '아래 재질 빼기', exact: true })).toHaveAccessibleDescription(/맵을 만든 뒤 프롭 그림\(map_tree\)이 바뀌어/)
  // Moving over the cells says where the cursor is; why the view is off stays (T7 final P3-3).
  await editPlacement.click()
  const offCell = result.getByRole('button', { name: '지형 칸', exact: true })
  await offCell.focus()
  await offCell.press('ArrowRight')
  await expect(result.getByRole('status').first()).toContainText('지형 칸 현재 1, 0')
  await expect(result).toContainText('아래 재질 빼기 꺼짐: 맵을 만든 뒤 프롭 그림(map_tree)이 바뀌어')
  await offCell.press('ArrowLeft')
  writeFileSync(treeFile, treeBytes)
  await expect(result).toContainText('초록 풀')
  await result.getByLabel('칠할 지형', { exact: true }).selectOption(dirt)
  const cell = result.getByRole('button', { name: '지형 칸', exact: true })
  await cell.focus()
  await cell.press('ArrowRight')
  await cell.press('Enter')
  await expect(cell).toHaveAttribute('aria-description', /현재 1, 0/)
  const svg = result.getByLabel('맵 편집 그림', { exact: true })
  const cellPoint = async (x: number, y: number): Promise<{ x: number; y: number }> => svg.evaluate((element, cell) => {
    const drawing = element as SVGSVGElement
    const point = drawing.createSVGPoint()
    point.x = (cell.x + 0.5) * 32
    point.y = (cell.y + 0.5) * 32
    const screen = point.matrixTransform(drawing.getScreenCTM()!)
    return { x: screen.x, y: screen.y }
  }, { x, y })
  let target = await cellPoint(0, 1)
  await page.mouse.move(target.x, target.y)
  await page.mouse.down()
  target = await cellPoint(7, 1)
  await page.mouse.move(target.x, target.y, { steps: 1 })
  await page.mouse.up()
  await prop.focus()
  await prop.press('ArrowRight')
  await expect(prop).toHaveAttribute('aria-description', /현재 3, 2/)
  const marker = (await prop.boundingBox())!
  await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2)
  await page.mouse.down()
  target = await cellPoint(4, 3)
  await page.mouse.move(target.x, target.y, { steps: 3 })
  await page.mouse.up()
  await expect(prop).toHaveAttribute('aria-description', /현재 4, 3/)
  await expect(result.getByRole('status').first()).toContainText('map_tree 현재 4, 3')
  await expect(confirm).toBeDisabled()
  const redo = page.getByRole('region', { name: '다시 요청', exact: true })
  await expect(redo).toContainText('칠한 칸과 옮긴 프롭을 보존합니다. 에이전트가 적은 이유에 맞춰 프롭이나 칸을 바꿉니다.')
  await expect(redo.getByRole('button', { name: '이유만 적고 다시 요청', exact: true })).toBeDisabled()
  await comparePlacement.click()
  await page.getByRole('group', { name: '맵 보기' }).getByRole('button', { name: '칸 색상표', exact: true }).click()
  await expect(svg.locator('path')).toHaveCount(64)
  await expect(svg.getByRole('img', { name: '옮긴 소품 map_tree · 4, 3', exact: true })).toBeVisible()
  const fixAction = '이 배치로 다시 요청'
  await expectCompactReview(svg, fixAction)
  await page.getByRole('button', { name: fixAction, exact: true }).click()
  await expectDecisionLayout()
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  expect(fix).toMatchObject({ step: '05-map', kind: 'fix', edits: { props: [{ index: 0, x: 4, y: 3 }] } })
  expect(fix.edits && 'terrain' in fix.edits ? fix.edits.terrain : []).toEqual(expect.arrayContaining([
    { x: 1, y: 0, terrain: dirt }, ...Array.from({ length: 8 }, (_, x) => ({ x, y: 1, terrain: dirt }))
  ]))
  await expect(finish).toContainText('에이전트 차례')
  expect(readFileSync(join(dir, '02-pixel/pixel.png'))).toEqual(colourBytes)
  const statusTool = join(APP_DIR, '..', 'tools/make/status.py')
  execFileSync('python3', [statusTool, 'prepare', dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  Object.assign(status, JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')))
  finishStep = status.steps['05-map']
  const preparedStatus = JSON.stringify(status)
  finishStep.state = 'running'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText(/에이전트 작업 중.*배치 초안 다시 요청함/)
  status.updatedAt = new Date(Date.now() - 25 * 60 * 1000).toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(finish).toContainText('응답 없음')
  await expectNoPageScroll()
  finishStep.state = 'failed'
  finishStep.checks = [{ id: 'terrain', ok: false, detail: '지형을 다시 확인하세요.' }]
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('에이전트가 ‘배치 초안’ 단계를 마치지 못했습니다')
  await expect(confirm).toHaveCount(0)
  await expectNoPageScroll()
  writeFileSync(join(dir, 'status.json'), preparedStatus)
  execFileSync('python3', [mapTool, dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  const readLayout = (): MapOutput => JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as MapOutput
  expect(readLayout().terrain[0].slice(0, 2)).toEqual([dirt, dirt])
  expect(readLayout().terrain[1]).toEqual(Array(8).fill(dirt))
  expect(readLayout().props[0]).toMatchObject({ name: 'map_tree', x: 4, y: 3 })
  Object.assign(status, JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')))
  finishStep = status.steps['05-map']
  await expect(confirm).toBeEnabled()
  await expectCompactReview(svg, '확정하고 게임에 넣기')
  await expectEnterKeepsReview(dir)
  await confirm.click()
  await expect.poll(() => (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)).toMatchObject({ step: '05-map', kind: 'confirm' })
  const decision = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  await takeOutOfGame('forest_village', true)
  finishStep.handled.push(decision.id)
  finishStep.state = 'done'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(nextTask()).toContainText('Godot에서 직접 배치')
  await stage('게임에 들어감').click()
  await expectHelp('그림과 Godot용 배치 초안')
  await expect(result.getByRole('button', { name: '지형 칸', exact: true })).toHaveCount(0)
  await expect(result.getByRole('button', { name: /^프롭 / })).toHaveCount(0)
  await expectNoPageScroll()
  expect(readFileSync(join(dir, '02-pixel/pixel.png'))).toEqual(colourBytes)
  await app.close()
  await launchMaker()
  await openMade('forest_village')
  await stage('칸 색상표').click()
  const reopenedTerrain = page.getByRole('region', { name: '칸 색상표 확인', exact: true }).getByLabel('맵 편집 그림', { exact: true })
  await expect(reopenedTerrain.locator('path[fill="#805030"]')).toHaveCount(1)
  await stage('게임에 들어감').click()
  await page.getByRole('group', { name: '맵 보기' }).getByRole('button', { name: '칸 색상표', exact: true }).click()
  const reopenedMap = page.getByRole('region', { name: '맵 배치 초안', exact: true }).getByLabel('맵 편집 그림', { exact: true })
  await expect(reopenedMap.locator('path[fill="#805030"]')).toHaveCount(10)
  expect(readLayout().terrain.flat().filter((cell) => cell === dirt)).toHaveLength(10)
})

test('맵: quarter view uses a diamond grid, refuses odd tiles and allows no finished assets', async () => {
  await newAsset('맵')
  const tile = page.getByLabel('한 칸 크기 (px)', { exact: true })
  await tile.fill('15')
  await tile.blur()
  await page.getByRole('radiogroup', { name: '이 게임의 시점' }).getByRole('radio', { name: /^쿼터뷰/ }).check()
  const form = await describeAsset('맵', 'quarter_map', '작은 마을과 흙길')
  await expect(detail().getByText('쿼터뷰의 한 칸 크기는 짝수로 정하세요.')).toBeVisible()
  await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeDisabled()
  await expect(detail().getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true })).toBeDisabled()
  await expectNoPageScroll()
  expect(existsSync(join(game, 'art/make/quarter_map'))).toBe(false)
  await tile.fill('16')
  await tile.blur()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'art/make/_game.json'), 'utf8'))).toMatchObject({ tileSize: 16, view: 'quarter' })
  await expect(form.getByRole('alert')).toHaveCount(0)
  await form.getByLabel('가로 칸', { exact: true }).fill('8')
  await form.getByLabel('세로 칸', { exact: true }).fill('10')
  await saveDraft('quarter_map')
  const setup = page.getByRole('region', { name: '맵 구성', exact: true })
  const guide = setup.getByRole('img', { name: '맵 칸 구성', exact: true })
  await expect(guide.locator('path')).toHaveCount(80)
  await expect(guide).toHaveAttribute('viewBox', '0 0 144 72')
  await expect(guide.locator('path').first()).toHaveAttribute('d', /l8 4l-8 4l-8 -4z/)
  await expectNoPageScroll()
  await expect.poll(() => existsSync(join(game, 'art/make/quarter_map/spec.json'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(game, 'art/make/quarter_map/spec.json'), 'utf8')) as MapSpecFile
  expect(spec.map).toMatchObject({ size: [8, 10], tileSize: 16, view: 'quarter', tilesets: [], props: [] })
})

test('맵: zoom and scroll a large colour map to paint its last cell', async () => {
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'side', 32)
  })
  const form = await newAsset()
  await describeAsset('맵', 'large_colour_map', '넓은 숲과 흙길')
  await form.getByLabel('가로 칸', { exact: true }).fill('128')
  await form.getByLabel('세로 칸', { exact: true }).fill('96')
  await expectNoPageScroll()
  await saveDraft('large_colour_map')
  await openPalette()
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  for (let i = 0; i < 2; i++) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await startMaking()
  const dir = join(game, 'art/make/large_colour_map')
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as MapSpecFile
  const now = new Date().toISOString()
  const output: MapOutput = { version: 1, size: [128, 96], tileSize: 32, view: 'side',
    terrains: [{ id: 'color:#205020', name: '#205020', color: '#205020' }, { id: 'color:#805030', name: '#805030', color: '#805030' }],
    terrain: Array.from({ length: 96 }, () => Array.from({ length: 128 }, () => 'color:#205020')), props: [],
    missingTilesets: [{ a: 'color:#205020', b: 'color:#805030' }], junctions: 0, preview: { size: mapCanvas(spec.map), origin: [0, 0] } }
  writeFileSync(join(dir, 'map.json'), JSON.stringify(output))
  const preview = new PNG({ width: 128, height: 96 })
  preview.data.fill(255)
  writeFileSync(join(dir, 'map-preview.png'), PNG.sync.write(preview))
  const status: StatusFile = { version: 1, char: spec.char, updatedAt: now,
    manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
    steps: Object.fromEntries(['01-design', '02-pixel', '05-map'].map((id): [string, StepRecord] => [id, {
      state: id === '05-map' ? 'needs_review' : 'done', attempt: 1, startedAt: now, endedAt: now, handled: [], candidates: [],
      outputs: id === '05-map' ? [{ file: 'map-preview.png', label: '배치 미리보기' }, { file: 'map.json', label: 'Godot용 배치 초안' }] : [],
      checks: id === '05-map' ? [{ id: 'terrain', ok: true, detail: '모든 칸을 채웠습니다.' }] : [], message: null
    }])) }
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await stage('배치 초안').click()
  const result = page.getByRole('region', { name: '맵 배치 초안', exact: true })
  await expect(result).toContainText('색 블록으로 그립니다.')
  await expect(result.getByText(/이어 줄 타일셋 없음/)).toHaveCount(0)
  await result.getByRole('button', { name: '칸과 소품을 고쳐서 다시', exact: true }).click()
  const terrain = result.getByLabel('칠할 지형', { exact: true })
  await expect(terrain.locator('option')).toHaveText(['색 1', '색 2'])
  await terrain.selectOption('color:#805030')
  await expect(result.locator('.mk-map-swatch')).toHaveCSS('background-color', 'rgb(128, 80, 48)')
  await page.locator('.view-bar').getByRole('group', { name: '맵 배율', exact: true }).getByRole('button', { name: '4배', exact: true }).click()
  const mapStage = result.locator('.mk-map-stage')
  const overflow = await mapStage.evaluate((el) => {
    const box = el as unknown as { scrollLeft: number; scrollTop: number; scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number }
    box.scrollLeft = box.scrollWidth
    box.scrollTop = box.scrollHeight
    return [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight]
  })
  expect(overflow[0]).toBeGreaterThan(0)
  expect(overflow[1]).toBeGreaterThan(0)
  const svg = result.getByLabel('맵 편집 그림', { exact: true })
  const lastCell = await svg.evaluate((el) => {
    const drawing = el as SVGSVGElement
    const point = drawing.createSVGPoint()
    point.x = 127.5 * 32
    point.y = 95.5 * 32
    const screen = point.matrixTransform(drawing.getScreenCTM()!)
    return { x: screen.x, y: screen.y }
  })
  await page.mouse.click(lastCell.x, lastCell.y)
  await expect(result.getByRole('button', { name: '지형 칸', exact: true })).toHaveAttribute('aria-description', /현재 127, 95/)
  await expectNoPageScroll()
  await page.locator('.view-bar').getByRole('group', { name: '맵 배율', exact: true }).getByRole('button', { name: '맞춤', exact: true }).click()
  await expect(svg).toBeInViewport({ ratio: 1 })
  await expectNoPageScroll()
  await page.getByRole('button', { name: '이 배치로 다시 요청', exact: true }).click()
  const fix = (JSON.parse(readFileSync(join(dir, 'decisions.json'), 'utf8')) as DecisionsFile).decisions.at(-1)!
  expect(fix).toMatchObject({ kind: 'fix', edits: { terrain: [{ x: 127, y: 95, terrain: 'color:#805030' }], props: [] } })
  await page.screenshot({ path: test.info().outputPath('map-compact.png') })
})

test('quarter-view characters preview a limbless body and save a request without parts', async () => {
  await page.evaluate(async () => {
    const { wb } = globalThis as unknown as { wb: WorkbenchApi }
    await wb.makerSaveGameSettings('sprite-lab', 'quarter', 24)
  })
  await newAsset('캐릭터')
  const form = await describeAsset('캐릭터', 'ink_drop', '바닥에 닿는 둥근 먹물방울')
  await page.getByRole('button', { name: '팔다리 없음', exact: true }).click()
  await expect(page.getByRole('img', { name: /^쿼터뷰 참조 그림: 팔다리 없음/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /관절·부위까지 만들기/ })).toBeDisabled()
  await showRequests()
  const requests = page.getByRole('dialog', { name: '에이전트에게 보낼 요청문', exact: true })
  await requests.getByText('자세히', { exact: true }).click()
  await expect(requests.getByLabel('요청문 내용')).toContainText('Place the flat underside on the 2:1 ground diamond')
  await closeRequestPreview()
  await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeEnabled()
  await startMaking()
  const dir = join(game, 'art', 'make', 'ink_drop')
  expect(existsSync(join(dir, 'skeleton-ref.png'))).toBe(true)
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')) as CharacterSpecFile
  expect(spec).toMatchObject({ parts: false, view: 'three-quarter' })
  const manifest = JSON.parse(readFileSync(join(dir, 'requests', 'manifest.json'), 'utf8')) as ManifestFile
  expect(manifest.view).toBe('quarter')
  expect(manifest.steps.map((step) => step.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch'])
})

test.describe('Wave 14 타일셋 재질 입력', () => {
  test('한글 조합을 유지하고 확정할 때 원래 선택 범위로 200자를 맞춘다', async () => {
    writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
    await newAsset('타일셋')
    const form = await describeAsset('타일셋', 'ime_terrain', '풀과 흙의 경계.')
    const cdp = await page.context().newCDPSession(page)
    const edit = async (field: Locator, value: string, start: number, end = start) => {
      await field.fill(value)
      await field.evaluate((input: HTMLInputElement, [from, to]) => input.setSelectionRange(from, to), [start, end])
    }
    const compose = async (text: string, caret: number) => {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: caret, selectionEnd: caret })
    }
    const original = '가'.repeat(199) + '끝'
    const initial = form.getByRole('textbox', { name: '위 재질(땅) 설명', exact: true })
    for (const start of [4, 0]) {
      await edit(initial, original, start)
      for (const syllable of ['ㅎ', '하', '한']) {
        await compose(syllable, 0)
        await expect(initial).toHaveValue(original.slice(0, start) + syllable + original.slice(start))
        await expect(initial).toHaveJSProperty('selectionStart', start)
        await expect(initial).toHaveAccessibleDescription('0자 남음')
      }
      await cdp.send('Input.insertText', { text: '한' })
      await expect(initial).toHaveValue(original)
      await expect(initial).toHaveJSProperty('selectionStart', start)
      await expect(initial).toHaveAccessibleDescription(/0자 남음.*넘친 1자는 입력되지 않았습니다/)
    }
    const partial = '가'.repeat(198) + '끝'
    const updated = '가'.repeat(198) + '한끝'
    await edit(initial, partial, 198)
    await compose('한그', 2)
    await expect(initial).toHaveValue('가'.repeat(198) + '한그끝')
    await expect(initial).toHaveAccessibleDescription('1자 남음')
    await cdp.send('Input.insertText', { text: '한글' })
    await expect(initial).toHaveValue(updated)
    await expect(initial).toHaveAccessibleDescription(/0자 남음.*넘친 1자는 입력되지 않았습니다/)
    await edit(initial, original, 4, 5)
    await compose('하', 1)
    await compose('', 0)
    await expect(initial).toHaveValue(original)
    await expect(initial).toHaveAccessibleDescription('0자 남음')
    await form.getByRole('textbox', { name: '아래 재질(빈 곳) 설명', exact: true }).fill('갈색 흙')
    await saveDraft('ime_terrain')

    const setup = page.getByRole('region', { name: '타일셋 구성', exact: true })
    const saved = setup.getByLabel('위 재질(땅) 설명', { exact: true })
    await expect(saved).toHaveValue(original)
    // Replacing one selected character gives the same capacity as inserting into a 199-character description.
    await edit(saved, original, 198, 199)
    await compose('한그', 2)
    await expect(saved).toHaveValue('가'.repeat(198) + '한그끝')
    await expect(saved).toHaveJSProperty('selectionStart', 200)
    await expect(saved).toHaveAccessibleDescription('0자 남음')
    await cdp.send('Input.insertText', { text: '한글' })
    await expect(saved).toHaveValue(updated)
    await expect(saved).toHaveJSProperty('selectionStart', 199)
    await expect(saved).toHaveAccessibleDescription(/0자 남음.*넘친 1자는 입력되지 않았습니다/)
    const specPath = join(game, 'art/make/ime_terrain/spec.json')
    await expect.poll(() => (JSON.parse(readFileSync(specPath, 'utf8')) as TilesetSpecFile).tileset.upper)
      .toEqual({ source: 'words', description: updated })
  })
})
