import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig, AssetManifest } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const SOURCE = join(REPO, 'examples/sprite-lab/assets/characters')
const KNIGHTS = join(REPO, 'examples/pixel-knights')
const SHOTS = '/tmp/wb-effect-skill-assets-claude/screenshots'
let root = ''
let game = ''
let userData = ''
let app: ElectronApplication
let page: Page
const hashes = new Map<string, string>()
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')
const json = (file: string): unknown => JSON.parse(readFileSync(join(game, file), 'utf8'))

async function launch(): Promise<void> {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  page.on('dialog', (dialog) => void dialog.accept())
  await resize(1440, 960)
}

async function resize(width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
}

const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(SHOTS, `${name}.png`) })
const painted = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
const noOverflow = async (): Promise<void> => { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true) }

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-effect-skill-'))
  game = join(root, 'game')
  for (const name of ['bat_cave', 'slime_lava', 'knight']) {
    const to = join(game, 'assets/characters', name)
    mkdirSync(to, { recursive: true })
    const manifest = JSON.parse(readFileSync(join(SOURCE, name, 'asset.json'), 'utf8')) as AssetManifest
    for (const file of ['asset.json', ...Object.keys(manifest.motions).map((motion) => `${motion}.png`)]) {
      copyFileSync(join(SOURCE, name, file), join(to, file))
      hashes.set(join(to, file), sha(join(to, file)))
    }
  }
  // A real Gym add-on and scene (copies) so a logic experiment can target an existing scene.
  copyFileSync(join(KNIGHTS, 'project.godot'), join(game, 'project.godot'))
  cpSync(join(KNIGHTS, 'addons/gym'), join(game, 'addons/gym'), { recursive: true })
  mkdirSync(join(game, 'gym'))
  for (const file of ['coyote_time.tscn', 'coyote_time.gd']) copyFileSync(join(KNIGHTS, 'gym', file), join(game, 'gym', file))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  mkdirSync(SHOTS, { recursive: true })
  await launch()
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

async function newEffect(template: RegExp, name: string): Promise<Locator> {
  await page.getByRole('button', { name: '새 에셋', exact: true }).click()
  await page.getByRole('button', { name: /^이펙트/ }).click()
  await page.getByRole('radio', { name: template }).click()
  await page.getByLabel('새 이펙트 이름').fill(name)
  await page.getByRole('button', { name: '이펙트 만들기', exact: true }).click()
  const editor = page.getByRole('main', { name: '이펙트 편집' })
  await expect(editor.getByRole('heading', { name })).toBeVisible()
  return editor
}

async function setNumber(scope: Locator, name: string, value: number): Promise<void> {
  const input = scope.getByRole('spinbutton', { name, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

/** Moves the effect preview's time slider (paused) to `ms`. */
async function previewAt(editor: Locator, ms: number): Promise<void> {
  await editor.getByRole('slider', { name: '시간 (ms)' }).evaluate((el: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, ms)
  await painted()
}

test('effects are files: create, edit, preview start→spread→fade, import a PNG sheet, duplicate, rename, delete', async () => {
  const ring = await newEffect(/충격파 고리/, '주황 충격파')
  await ring.getByLabel('색', { exact: true }).fill('#ff8a2a')
  await setNumber(ring, '끝 크기 값 (px)', 20)
  await expect(ring.getByRole('status').first()).toContainText('저장 안 한 변경 있음')
  await ring.getByRole('button', { name: '저장', exact: true }).click()
  await expect(ring.getByRole('status').first()).toContainText('저장했습니다')
  expect(json('assets/effects/ring-1/effect.json')).toMatchObject({ id: 'ring-1', name: '주황 충격파', style: 'ring', params: { color: '#ff8a2a', endRadius: 20 } })
  for (const [ms, label] of [[10, 'start'], [110, 'spread'], [200, 'fade']] as const) {
    await previewAt(ring, ms)
    await shot(`1440-effect-ring-${label}`)
  }

  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  const dust = await newEffect(/바닥 먼지/, '착지 먼지')
  for (const [ms, label] of [[30, 'start'], [200, 'spread'], [380, 'fade']] as const) { await previewAt(dust, ms); await shot(`1440-effect-dust-${label}`) }
  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  const sparks = await newEffect(/반짝임/, '불꽃 반짝임')
  await sparks.getByLabel('색 출처').selectOption('fixed')
  await sparks.getByRole('button', { name: '저장', exact: true }).click()
  for (const [ms, label] of [[20, 'start'], [150, 'spread'], [330, 'fade']] as const) { await previewAt(sparks, ms); await shot(`1440-effect-sparks-${label}`) }
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-effect-sparks')
  await resize(1440, 960)

  // Frame sheet: a cancelled dialog changes nothing; a picked PNG is copied, checked against the frame fields, then saved.
  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  const sheet = await newEffect(/프레임 이미지/, '용암 덩어리')
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }) })
  await sheet.getByRole('button', { name: 'PNG 시트 가져오기' }).click()
  await expect(sheet.getByText('아직 시트가 없습니다')).toBeVisible()
  const png = join(SOURCE, 'slime_lava/attack.png')
  const before = sha(png)
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }) }, png)
  await sheet.getByRole('button', { name: 'PNG 시트 가져오기' }).click()
  await expect(sheet.getByText('가져옴 576×64')).toBeVisible()
  await sheet.getByRole('button', { name: '저장', exact: true }).click()
  await expect(sheet.getByRole('status').first()).toContainText('576×64')
  await setNumber(sheet, '프레임 폭', 72)
  await setNumber(sheet, '프레임 높이', 64)
  await setNumber(sheet, '프레임 수', 8)
  await setNumber(sheet, '프레임 5 시간 (ms)', 150)
  await sheet.getByRole('button', { name: '저장', exact: true }).click()
  await expect(sheet.getByRole('status').first()).toContainText('저장했습니다')
  expect(json('assets/effects/sheet-1/effect.json')).toMatchObject({ sheet: { frameWidth: 72, frameCount: 8, durations: [100, 100, 100, 100, 150, 100, 100, 100] } })
  expect(sha(join(game, 'assets/effects/sheet-1/sheet.png'))).toBe(before)
  expect(sha(png)).toBe(before)

  // Duplicate (new ID) and delete an unused effect.
  await sheet.getByRole('button', { name: '복제', exact: true }).click()
  const copy = page.getByRole('main', { name: '이펙트 편집' })
  await expect(copy.locator('.pa-title .mono')).toHaveText('sheet-2')
  await copy.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByRole('main', { name: '캐릭터 목록' })).toBeVisible()
  await expect.poll(() => readdirSync(join(game, 'assets/effects')).sort()).toEqual(['dust-1', 'ring-1', 'sheet-1', 'sparks-1'])

  // Library: kind filter and real thumbnails.
  await page.getByLabel('에셋 종류').selectOption('effect')
  await expect(page.getByRole('button', { name: /주황 충격파/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /동굴 박쥐/ })).toHaveCount(0)
  await shot('1440-library-effects')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-library-effects')
  await resize(1440, 960)
  await page.getByLabel('에셋 종류').selectOption('all')
})

async function newSkill(character: string, motion: string, name: string): Promise<Locator> {
  await page.getByRole('button', { name: '새 에셋', exact: true }).click()
  await page.getByRole('button', { name: /^스킬/ }).click()
  await page.getByLabel('새 스킬 캐릭터').selectOption(character)
  await expect(page.getByLabel('새 스킬 동작')).toHaveValue(motion)
  await page.getByLabel('새 스킬 이름').fill(name)
  await page.getByRole('button', { name: '스킬 만들기', exact: true }).click()
  const editor = page.getByRole('main', { name: '스킬 편집' })
  await expect(editor.getByRole('heading', { name })).toBeVisible()
  return editor
}

test('skills reference effects by ID: one effect edit reaches two skills, a placement override does not touch the effect, delete is refused while used', async () => {
  const bite = await newSkill('bat_cave', 'attack', '박쥐 물기')
  await expect(bite.getByLabel('스킬 맞는 프레임')).toHaveValue('4')
  for (const id of ['ring-1', 'sparks-1', 'dust-1']) {
    await bite.getByLabel('추가할 이펙트').selectOption(id)
    await bite.getByRole('button', { name: '참조 추가', exact: true }).click()
  }
  // dust: always, at frame 6, on the ground under the contact (lands even on a miss)
  await bite.getByLabel('항목 3 시점').selectOption('frame')
  await bite.getByLabel('항목 3 프레임').selectOption('5')
  await bite.getByLabel('항목 3 조건').selectOption('always')
  await expect(bite.getByLabel('항목 3 위치').locator('option[value="contact"]')).toHaveAttribute('disabled', '')
  await bite.getByRole('button', { name: '저장', exact: true }).click()
  await expect(bite.getByRole('status').first()).toContainText('저장했습니다')
  const skillFile = json('assets/skills/skill-1/skill.json') as { effects: { effect: string; when: string }[] }
  expect(skillFile.effects.map((item) => item.effect)).toEqual(['ring-1', 'sparks-1', 'dust-1'])
  expect(JSON.stringify(skillFile)).not.toContain('#ff8a2a') // a reference, not a copy
  await bite.getByRole('button', { name: /^애니 5로 이동/ }).click()
  await expect(bite.getByRole('region', { name: '선택한 프레임' })).toContainText('주황 충격파')
  await shot('1440-skill-editor-hit')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-skill-editor-hit')
  await resize(1440, 960)

  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  const slam = await newSkill('slime_lava', 'attack', '슬라임 내려찍기')
  for (const id of ['ring-1', 'dust-1']) { await slam.getByLabel('추가할 이펙트').selectOption(id); await slam.getByRole('button', { name: '참조 추가', exact: true }).click() }
  await slam.getByRole('button', { name: '저장', exact: true }).click()
  await expect(slam.getByRole('status').first()).toContainText('저장했습니다')

  // Edit the shared ring once: both skills read the new definition through the same id.
  await page.getByRole('button', { name: '에셋 목록', exact: true }).click()
  await page.getByRole('button', { name: /주황 충격파/ }).click()
  const ring = page.getByRole('main', { name: '이펙트 편집' })
  await expect(ring.locator('.pa-side')).toContainText('박쥐 물기')
  await expect(ring.locator('.pa-side')).toContainText('슬라임 내려찍기')
  await setNumber(ring, '끝 크기 값 (px)', 26)
  await ring.getByLabel('이펙트 이름').fill('주황 큰 충격파')
  await ring.getByRole('button', { name: '저장', exact: true }).click()
  await expect(ring.getByRole('status').first()).toContainText('스킬 2개에도 반영')
  const ringHash = sha(join(game, 'assets/effects/ring-1/effect.json'))
  // Delete is refused with the skill names.
  await ring.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(ring.getByRole('status').first()).toContainText('박쥐 물기, 슬라임 내려찍기')

  // A placement override in one skill leaves the effect file alone.
  await ring.getByRole('button', { name: '박쥐 물기' }).click()
  const bite2 = page.getByRole('main', { name: '스킬 편집' })
  await bite2.getByLabel('항목 1 크기').selectOption('2')
  await bite2.getByRole('button', { name: '저장', exact: true }).click()
  await expect(bite2.getByRole('status').first()).toContainText('저장했습니다')
  expect(sha(join(game, 'assets/effects/ring-1/effect.json'))).toBe(ringHash)
  expect((json('assets/skills/skill-1/skill.json') as { effects: { scale: number }[] }).effects[0].scale).toBe(2)
  expect((json('assets/skills/skill-2/skill.json') as { effects: { scale: number }[] }).effects[0].scale).toBe(1)
})

test('Gym plays the saved skill: hit vs miss conditions, one effect at a time, A/B trial values saved to the skill only when asked', async () => {
  const bite = page.getByRole('main', { name: '스킬 편집' })
  await bite.getByRole('button', { name: 'Gym에서 시험', exact: true }).click()
  const lab = page.getByRole('region', { name: '연출 실험', exact: true })
  await expect(lab.getByLabel('스킬', { exact: true })).toHaveValue('skill-1')
  const tl = lab.getByRole('region', { name: '타임라인' })
  await expect(tl).toContainText('주황 큰 충격파')
  await expect(tl).not.toContainText('접촉 파편') // the fixed lab effects do not play on top of the skill
  await tl.getByRole('button', { name: /^애니 5로 이동/ }).click()
  await expect(lab.getByRole('region', { name: '선택한 프레임' })).toContainText('주황 큰 충격파')
  await shot('1440-gym-skill-hit')
  await tl.getByRole('button', { name: /^애니 6로 이동/ }).click()
  await shot('1440-gym-skill-after')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-gym-skill-after')
  await resize(1440, 960)
  await lab.getByRole('button', { name: '빗나감', exact: true }).click()
  await expect(tl.locator('.fx-lane').filter({ hasText: '주황 큰 충격파' })).toContainText('빗나감 · 맞았을 때만')
  await expect(tl.locator('.fx-lane').filter({ hasText: '착지 먼지' }).locator('.fx-band')).toHaveCount(1)
  await lab.getByRole('button', { name: '맞음', exact: true }).click()

  // A/B are trial values; nothing is written until 스킬에 저장.
  const skillHash = sha(join(game, 'assets/skills/skill-1/skill.json'))
  await lab.getByRole('spinbutton', { name: '타격 정지 값 (ms)' }).fill('130')
  await lab.getByRole('spinbutton', { name: '타격 정지 값 (ms)' }).press('Enter')
  await expect(lab.locator('.fx-diff')).toContainText('B 130ms')
  expect(sha(join(game, 'assets/skills/skill-1/skill.json'))).toBe(skillHash)
  await lab.getByRole('button', { name: 'B 값을 스킬에 저장' }).click()
  await expect(lab.getByRole('status').filter({ hasText: '이펙트 에셋은 바뀌지 않았습니다' })).toBeVisible()
  expect((json('assets/skills/skill-1/skill.json') as { staging: { hitstop: number } }).staging.hitstop).toBe(130)

  // Free lab: one effect at a time on the same moment, compared with no effect.
  await lab.getByLabel('스킬', { exact: true }).selectOption('')
  const canvas = lab.getByRole('img', { name: /연출 미리보기/ })
  for (const [id, label, frame] of [['ring-1', 'ring', 6], ['dust-1', 'dust', 6], ['sparks-1', 'sparks', 6]] as const) {
    await lab.getByLabel('시험할 이펙트').selectOption('')
    await tl.getByRole('button', { name: new RegExp(`^애니 ${frame}로 이동`) }).click()
    await painted()
    const none = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
    await lab.getByLabel('시험할 이펙트').selectOption(id)
    await tl.getByRole('button', { name: new RegExp(`^애니 ${frame}로 이동`) }).click()
    await painted()
    expect(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).not.toBe(none)
    await shot(`1440-gym-only-${label}`)
  }
  await lab.getByLabel('시험할 이펙트').selectOption('')
  await page.getByRole('button', { name: '스킬로 돌아가기' }).click()
  await expect(page.getByRole('main', { name: '스킬 편집' })).toBeVisible()
})

/** Plays the agent: runs the real tools/gym/gym.py on an attempt folder with an edited bundle. */
function agentResult(attemptDir: string, edit: (bundle: { skill: { staging: Record<string, number> } }) => void, summary: string, changes: string[]): void {
  const input = JSON.parse(readFileSync(join(attemptDir, 'input.json'), 'utf8')) as { staging: { bundle: { skill: { staging: Record<string, number> } } } }
  const bundle = input.staging.bundle
  edit(bundle)
  mkdirSync(join(attemptDir, 'work'), { recursive: true })
  writeFileSync(join(attemptDir, 'work/bundle.json'), JSON.stringify(bundle))
  const tool = join(REPO, 'tools/gym/gym.py')
  execFileSync('python3', [tool, 'start', attemptDir])
  execFileSync('python3', [tool, 'result', attemptDir, '--bundle', join(attemptDir, 'work/bundle.json'), '--summary', summary, ...changes.flatMap((c) => ['--change', c])])
}

test('Gym experiment: request → handoff → tool result → replay → moment feedback → new attempt → compare → adopt → survives a restart', async () => {
  await page.getByRole('button', { name: 'Gym', exact: true }).click()
  await page.getByRole('button', { name: '실험', exact: true }).click()
  await page.getByRole('button', { name: '새 실험', exact: true }).click()
  const work = page.getByRole('region', { name: '실험 작업' })
  await work.getByLabel('실험 이름').fill('Bite feels weak')
  await work.getByLabel('대상 스킬').selectOption('skill-1')
  await work.getByLabel('피격자').selectOption('slime_lava')
  await work.getByLabel('원하는 결과').fill('묵직한 물기. 맞는 순간이 또렷하게')
  await work.getByLabel('현재 문제').fill('발동 순간이 약함')
  await work.getByLabel('유지할 부분').fill('모션과 고리 색 유지')
  await shot('1440-experiment-new')
  await work.getByRole('button', { name: /실험 만들기/ }).click()
  await expect(work.getByRole('status').first()).toContainText('에이전트에 전달하세요')
  const handoff = work.getByRole('region', { name: '에이전트에게 전달' })
  await expect(handoff).toContainText('요청 저장 완료 · 실행 대기')
  await expect(handoff.locator('details')).toContainText('tools/gym/gym.py start')
  await shot('1440-experiment-handoff')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-experiment-handoff')
  await resize(1440, 960)
  const id = readdirSync(join(game, 'gym/experiments')).find((name) => !name.startsWith('.'))
  if (!id) throw new Error('no experiment folder')
  const attempt = (n: number): string => join(game, 'gym/experiments', id, 'attempts', `a${n}`)

  agentResult(attempt(1), (b) => { b.skill.staging.hitstop = 160 }, '정지를 160ms로', ['5:맞는 프레임 정지 길게'])
  await expect(work.locator('.xp-request .xp-state')).toHaveText('검토 대기')
  await expect(work.getByText('에이전트 완료는 사용자 채택이 아닙니다')).toBeVisible()
  const review = work.getByRole('region', { name: '결과 재생' })
  await expect(review.getByRole('button', { name: '시도 1 결과', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(review.getByTitle('타격 정지 160ms (프레임이 늘지 않음)')).toBeVisible()
  await review.getByRole('button', { name: '비교 대상', exact: true }).click()
  await expect(review.getByTitle('타격 정지 130ms (프레임이 늘지 않음)')).toBeVisible()
  await review.getByRole('button', { name: '시도 1 결과', exact: true }).click()
  await expect(review.getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  await expect(review.getByLabel('바뀐 점')).toContainText('타격 정지 130→160ms')
  await review.getByRole('button', { name: /^애니 6로 이동/ }).click()
  await work.getByLabel('피드백', { exact: true }).fill('맞은 뒤 먼지가 너무 늦게 나옴')
  await work.getByRole('button', { name: '피드백 남기기' }).click()
  await expect(work.locator('.xp-feedback').first()).toContainText('애니 6')
  await shot('1440-experiment-review')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-experiment-review')
  await resize(1440, 960)

  await work.getByRole('button', { name: '수정 요청 (새 시도)' }).click()
  await expect(work.getByRole('region', { name: '요청 작성' })).toContainText('맞은 뒤 먼지가 너무 늦게 나옴')
  await work.getByLabel('원하는 결과').fill('먼지는 맞는 순간에, 정지는 유지')
  await work.getByRole('button', { name: '요청 저장', exact: true }).click()
  await expect(work.locator('.xp-request .xp-state')).toHaveText('실행 대기')
  expect(JSON.parse(readFileSync(join(attempt(2), 'input.json'), 'utf8'))).toMatchObject({ base: 'a1', staging: { bundle: { skill: { staging: { hitstop: 160 } } } } })
  agentResult(attempt(2), (b) => { b.skill.staging.flash = 140 }, '번쩍임을 140ms로', ['5:번쩍임 길게'])
  await expect(work.locator('.xp-request .xp-state')).toHaveText('검토 대기')
  await expect(work.getByRole('button', { name: '시도 2 결과', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await work.getByLabel('비교 대상').selectOption('a1')
  await expect(work.getByLabel('바뀐 점')).toContainText('피격 번쩍임')
  await shot('1440-experiment-compare')
  await work.getByRole('button', { name: '이 시도 채택' }).click()
  await expect(work.getByRole('button', { name: '채택됨' })).toBeDisabled()
  await expect(page.getByRole('complementary', { name: '실험 목록' })).toContainText('채택 시도 2')
  // Adoption did not touch the skill file; applying is a separate action.
  expect((json('assets/skills/skill-1/skill.json') as { staging: { hitstop: number } }).staging.hitstop).toBe(130)
  const history = work.getByRole('complementary', { name: '시도 이력' })
  await history.getByRole('button', { name: /시도 1/ }).click()
  await expect(work.locator('.xp-request')).toContainText('정지를 160ms로')

  // Logic experiment on the existing scene: no Godot run after the result = cannot adopt.
  await page.getByRole('button', { name: '새 실험', exact: true }).click()
  await work.getByLabel('실험 이름').fill('Coyote jump')
  await work.getByRole('button', { name: '로직 검사', exact: true }).click()
  await expect(work.getByLabel('Gym 장면')).toHaveValue('coyote_time')
  await work.getByLabel('원하는 결과').fill('발판 끝에서 늦게 눌러도 점프')
  await work.getByRole('button', { name: /실험 만들기/ }).click()
  const logicId = readdirSync(join(game, 'gym/experiments')).find((name) => name.startsWith('coyote'))
  if (!logicId) throw new Error('no logic experiment')
  const logicDir = join(game, 'gym/experiments', logicId, 'attempts/a1')
  execFileSync('python3', [join(REPO, 'tools/gym/gym.py'), 'result', logicDir, '--summary', '코요테 타임 5프레임', '--file', 'gym/coyote_time.gd'])
  await expect(work.getByRole('region', { name: '실제 Godot 검사' })).toContainText('실행 전')
  await expect(work.getByRole('button', { name: '이 시도 채택' })).toBeDisabled()
  await expect(work.getByRole('note')).toContainText('실제 Godot 검사 기록이 없습니다')
  await work.getByRole('button', { name: '로직 검사에서 열기' }).click()
  await expect(page.getByRole('button', { name: '로직 검사', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.gym-list-row[aria-current=true]')).toContainText('coyote_time')

  // Restart: requests, attempts, feedback and the adopted version come back from the files.
  await app.close()
  await launch()
  await page.getByRole('button', { name: 'Gym', exact: true }).click()
  await page.getByRole('button', { name: '실험', exact: true }).click()
  await page.getByRole('complementary', { name: '실험 목록' }).getByRole('button', { name: /Bite feels weak/ }).click()
  const again = page.getByRole('region', { name: '실험 작업' })
  await expect(again.locator('.xp-attempt')).toHaveCount(2)
  await expect(again.getByText('채택한 버전')).toBeVisible()
  await again.getByRole('complementary', { name: '시도 이력' }).getByRole('button', { name: /시도 1/ }).click()
  await expect(again.locator('.xp-feedback').first()).toContainText('맞은 뒤 먼지가 너무 늦게 나옴')
  await shot('1440-experiment-list')
  await resize(1100, 800)
  await noOverflow()
  await shot('1100-experiment-list')
  await resize(1440, 960)

  for (const [file, hash] of hashes) expect(sha(file)).toBe(hash)
})
