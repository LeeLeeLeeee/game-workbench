import { createHash } from 'node:crypto'
import { effectDefinition, effectLayers, newEffectLayer, newSkill, parseEffect, skillDefinition, skillEffectIds, withDelivery, withEffectLayers, TEMPLATES, type EffectFile, type SkillFile } from '../../src/shared/playAssets'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { type SkillPathLink, type TimedPath } from '../../src/shared/paths'
import { launchApp } from '../fixtures/launch'
import { writePathFixture } from '../fixtures/paths'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'
import type { AppConfig } from '../../src/shared/types'
import { DEFAULT_SCENE, type CombatScene } from '../../src/shared/combat'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

requirePrereqs('python')

// 스킬 한 장 (Skill.dc.html, 2026-11-15): 목록 opens a skill as one sheet; 에이전트와 다듬기 asks the agent (started by
// 자동 이어서 실행 — a fake agent, never the real CLIs), its result is written with tools/gym/gym.py as an agent would,
// 이 값으로 확정 writes the skill file at once, and 할 일 decides with the same sheet. Values changed on the stage save by themselves.

const APP_DIR = join(__dirname, '..', '..')
const REPO = join(APP_DIR, '..')
const SOURCE = join(REPO, 'examples/sprite-lab')
const FAKE = join(APP_DIR, 'tests', 'unit', 'fixtures', 'agents', 'fake-agent.mjs')
const TOOL = join(REPO, 'tools/gym/gym.py')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

interface SkillJson { name: string; damage: number; staging: { hitstop: number; knockback: number; shake: number } }
interface Bundle { skill: SkillJson }
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const skill = (): SkillJson => read<SkillJson>(join(game, 'assets/skills/lava-burst/skill.json'))
const experiments = (): string[] => existsSync(join(game, 'gym/experiments')) ? readdirSync(join(game, 'gym/experiments')).filter((name) => !name.startsWith('.') && !name.startsWith('coyote')) : []
const attemptDir = (n: number): string => join(game, 'gym/experiments', experiments()[0], 'attempts', `a${n}`)

/** The next agent run announces itself in `args-<n>.json` and waits for `release-<n>` (the run file is read per start). */
function nextRun(n: number): void {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ out: { type: 'system', subtype: 'init', model: 'fake' } }, { write: [join(root, `started-${n}`), 'yes'] }, { wait: join(root, `release-${n}`) }]))
}

/** What a real agent leaves: gym.py start, then gym.py result with the changed bundle. */
function agentResult(n: number, edit: (bundle: Bundle) => void, summary: string): void {
  const dir = attemptDir(n)
  const bundle = read<{ staging: { bundle: Bundle } }>(join(dir, 'input.json')).staging.bundle
  edit(bundle)
  mkdirSync(join(dir, 'work'), { recursive: true })
  writeFileSync(join(dir, 'work/bundle.json'), JSON.stringify(bundle))
  execFileSync('python3', [TOOL, 'start', dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  execFileSync('python3', [TOOL, 'result', dir, '--bundle', join(dir, 'work/bundle.json'), '--summary', summary], { timeout: 60_000, killSignal: 'SIGKILL' })
  writeFileSync(join(root, `release-${n}`), 'go')
}

async function request(refine: Locator, label: string, text: string, n: number): Promise<void> {
  nextRun(n)
  await refine.getByLabel(label).fill(text)
  await refine.getByRole('button', { name: /^(요청|다시 요청)$/ }).click()
  await expect.poll(() => existsSync(join(root, `started-${n}`)), { timeout: 20_000 }).toBe(true)
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-skills-'))
  game = join(root, 'game')
  for (const name of ['lava_shaman', 'bat_cave']) cpSync(join(SOURCE, 'assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
  // Per-frame notes on the attacker's attack, long ones (U2·U3 re-review: the play line's next change stays readable).
  const shaman = join(game, 'assets/characters/lava_shaman/asset.json')
  const asset = read<{ motions: Record<string, { frameCount: number; frameIntents?: { intent: string; next: string }[] }> }>(shaman)
  asset.motions.attack.frameIntents = Array.from({ length: asset.motions.attack.frameCount }, (_, i) => ({
    intent: `${i + 1}번 그림 · 지팡이를 높이 들어 올려 용암 기운을 모으고 몸을 앞으로 기울이며 망토 자락이 뒤로 길게 휘날리고 발밑의 돌이 갈라지는 아주 긴 설명`,
    next: `${i + 2}번에서 지팡이 끝이 내려옴`
  }))
  writeFileSync(shaman, JSON.stringify(asset))
  const skillDir = join(game, 'assets/skills/lava-burst')
  mkdirSync(skillDir, { recursive: true })
  const editable = skillDefinition(withDelivery(read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), 'area'))
  writeFileSync(join(skillDir, 'skill.json'), JSON.stringify(editable))
  cpSync(join(SOURCE, 'assets/effects/lava-impact'), join(game, 'assets/effects/lava-impact'), { recursive: true })
  const effectPath = join(game, 'assets/effects/lava-impact/effect.json')
  const effect = parseEffect(read<unknown>(effectPath))
  if (!effect.ok) throw new Error(effect.problems.join(', '))
  writeFileSync(effectPath, JSON.stringify(effectDefinition(withEffectLayers(effect.value, [...effectLayers(effect.value)]))))
  for (const [id, name] of [['radius-review', '반경 확인'], ['radius-block', '막힘 확인']]) {
    const preview = { ...editable, id, name }
    if (id === 'radius-block') {
      preview.combat = { ...preview.combat!, delivery: { ...preview.combat!.delivery!, radius: 6, origin: 'ground' } }
      preview.anchors = { ground: [{ frame: 0, x: 64, y: 0 }] }
    }
    mkdirSync(join(game, 'assets/skills', id))
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify(preview))
  }
  // Four more skills to fill the three automatic runs and wait in line.
  for (const id of ['queue-a', 'queue-b', 'queue-c', 'queue-d']) {
    mkdirSync(join(game, 'assets/skills', id))
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify({ ...read<SkillJson>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id, name: `줄 ${id.slice(-1)}` }))
  }
  // A new-format skill of its own for the 확정 conflict checks (U2·U3 re-review).
  mkdirSync(join(game, 'assets/skills/clash'))
  writeFileSync(join(game, 'assets/skills/clash/skill.json'), JSON.stringify({ ...editable, id: 'clash', name: '충돌 시험' }))
  // An old (v1) skill with no way of attacking written (U3 review: its state line says edits are not saved).
  const noWay = { ...read<SkillJson & { combat?: { delivery?: unknown } }>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id: 'no-way', name: '방식 없음' }
  if (noWay.combat) delete noWay.combat.delivery
  mkdirSync(join(game, 'assets/skills/no-way'))
  writeFileSync(join(game, 'assets/skills/no-way/skill.json'), JSON.stringify(noWay))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  // A real Gym add-on and scene (copies), so 로직 검사 lists a scene to ask the agent about.
  const knights = join(REPO, 'examples/pixel-knights')
  cpSync(join(knights, 'project.godot'), join(game, 'project.godot'))
  cpSync(join(knights, 'addons/gym'), join(game, 'addons/gym'), { recursive: true })
  mkdirSync(join(game, 'gym'))
  for (const file of ['coyote_time.tscn', 'coyote_time.gd']) cpSync(join(knights, 'gym', file), join(game, 'gym', file))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: FAKE, codexPath: FAKE, autoContinue: true, notify: false }, last: { gameId: 'sprite-lab', tab: 'skills', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  nextRun(0)
  app = await launchApp(userData, { env: { FAKE_AGENT_SCRIPT: join(root, 'agent.json') } })
  page = await app.firstWindow()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  for (const n of ['0', '1', '2', '3', '4', 'q', 'logic']) writeFileSync(join(root, `release-${n}`), 'go')
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

// A badge joins the button's name (「할 일 내가 확인할 것 3건」), so the menu name only has to start it.
const menu = (name: string): Locator => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: new RegExp(`^${name}(?: |$)`) })
// 2026-11-25 (ux-redesign U3): 스킬 한 장 is a review screen — 화면 머리, the stage and the side panel with 값 · 공격 범위 ·
// 에이전트 tabs (Skill-Sheet.dc.html); 할 일 keeps its decision layout (a main named 스킬 화면).
const sheet = (): Locator => page.getByRole('region', { name: '스킬 화면' })
const assetCard = (name: string): Locator => page.locator('.al-card')
  .filter({ has: page.locator('.al-name').and(page.getByText(name, { exact: true })) })
const timeline = (): Locator => sheet().getByRole('region', { name: '시간줄' })
/** What was pressed on the stage or the timeline opens its choices beside it. */
const pop = (name: string | RegExp): Locator => sheet().getByRole('dialog', { name })
const row = (name: string): Locator => timeline().locator('.st-row').filter({ has: page.locator('.st-name', { hasText: new RegExp(`^${name}$`) }) })
const cue = (name: string | RegExp): Locator => timeline().locator('.st-cue').filter({ hasText: name })
/** W158: values are changed on the picture. 에이전트 opens beside the stage and 값 closes it again. */
async function sideTab(name: string): Promise<void> {
  await expect(sheet().locator('.view-bar')).toBeVisible()
  const agent = sheet().locator('.view-bar').getByRole('button', { name: '에이전트', exact: true })
  await expect(agent).toBeVisible()
  if (await agent.getAttribute('aria-pressed') !== String(name === '에이전트')) await agent.click()
}
const underTab = (name: string): Promise<void> => timeline().getByRole('group', { name: '아래 보기' }).getByRole('button', { name, exact: true }).click()
/** Pressed, a number on the picture is typed right there. */
async function typeNumber(scope: Locator, label: string, value: string): Promise<void> {
  await scope.getByRole('button', { name: new RegExp(`^${label} .*눌러서 숫자 치기$`) }).click()
  const field = scope.getByRole('textbox', { name: label, exact: true })
  await field.fill(value)
  await field.press('Enter')
}
const setHitstop = async (ms: number): Promise<void> => {
  await timeline().locator('[data-band=touch]').press('Enter')
  await typeNumber(pop('맞으면'), '멈칫 초', String(ms / 1000))
  await page.keyboard.press('Escape')
}
const shownNotice = (): Locator => sheet().getByRole('alert')

async function expectAddonInsideHeader(screen: Locator): Promise<void> {
  const header = screen.locator('.screen-head')
  const install = header.getByRole('button', { name: '앱의 애드온 넣기' })
  await expect(install).toBeVisible()
  const [head, button] = await Promise.all([header.boundingBox(), install.boundingBox()])
  if (!head || !button) throw new Error('missing header or add-on button')
  expect(button.y + button.height).toBeLessThanOrEqual(head.y + head.height)
}

test('the list opens one sheet; values are changed on the stage and saved by themselves; without Godot the Godot and map views say so', async () => {
  await menu('스킬·이펙트').click()
  // The earlier 실험 · 자유 실험 · 스킬·피격 modes are not offered next to the sheet.
  await expect(page.getByRole('navigation', { name: '스킬·이펙트 보기' })).toHaveCount(0)
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const title = sheet().getByRole('heading', { level: 1, name: '용암 폭발', exact: true })
  await expect(title).toBeVisible()
  await expect(sheet().locator('.screen-head-meta')).toHaveText('스킬 · 바닥에 깔림')
  const state = sheet().locator('.screen-head-status')
  // Without Godot the off 주 버튼 says on the state line what turns it on (rule 5).
  await expect(state).toHaveText(/^저장됨 · 다음: 게임 설정에서 Godot 실행 파일 정하기/)
  // W158: no form beside the stage, and one row for the head.
  await expect(sheet().getByRole('region', { name: '값 직접 고치기' })).toHaveCount(0)
  await expect(sheet().getByRole('complementary', { name: '옆 패널' })).toBeHidden()
  await expect(sheet().getByRole('spinbutton')).toHaveCount(0)
  expect((await sheet().locator('.screen-head').boundingBox())!.height).toBeLessThanOrEqual(50)
  await expect(sheet().getByRole('img', { name: '용암 폭발 미리 보기' })).toBeVisible()
  await expect(sheet().getByRole('group', { name: '공격 방식' }).getByRole('button', { name: '바닥' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet().getByRole('button', { name: /^바닥 범위 반지름 칸 수 반지름 3칸/ })).toBeVisible()
  await expect(sheet().getByRole('button', { name: '제안 값' })).toHaveCount(0)
  await underTab('프레임 미터')
  await expect(sheet().getByRole('region', { name: '프레임 미터' })).toContainText('다음 공격까지')
  await underTab('시간줄')

  // Opened only, the file stays as it is. One change is saved, undone and done again.
  const file = join(game, 'assets/skills/lava-burst/skill.json')
  const opened = readFileSync(file)
  const hitstop = skill().staging.hitstop
  await setHitstop(55)
  await expect.poll(() => skill().staging.hitstop).toBe(55)
  await expect(state).toContainText('저장됨')
  expect(readFileSync(file).equals(opened)).toBe(false)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => skill().staging.hitstop).toBe(hitstop)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => skill().staging.hitstop).toBe(55)

  // The name is typed in the head; an empty one is not taken.
  await title.getByRole('button').click()
  await sheet().getByRole('textbox', { name: '스킬 이름' }).fill('')
  await sheet().getByRole('textbox', { name: '스킬 이름' }).press('Enter')
  await expect(title).toBeVisible()
  expect(skill().name).toBe('용암 폭발')
  await title.getByRole('button').click()
  await sheet().getByRole('textbox', { name: '스킬 이름' }).fill('용암 폭발 둘')
  await sheet().getByRole('textbox', { name: '스킬 이름' }).press('Enter')
  await expect.poll(() => skill().name).toBe('용암 폭발 둘')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => skill().name).toBe('용암 폭발')
  await page.screenshot({ path: test.info().outputPath('skill-values.png') })

  // What a cut does, as written with the motion, is read on the cut (U3 review).
  await timeline().locator('.st-cut').nth(1).click()
  await expect(pop('2번 컷')).toContainText('2번 그림 · 지팡이를 높이 들어 올려')
  await page.keyboard.press('Escape')

  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  // The screen's one white button runs the check; without Godot it stays off.
  await expect(sheet().getByRole('button', { name: 'Godot로 검사' })).toBeDisabled()
  const venue = sheet().getByLabel('실행할 곳')
  const bar = sheet().locator('.view-bar')
  const install = bar.getByRole('button', { name: '앱의 애드온 넣기' })
  await expect(install).toBeVisible()
  const barHeight = (await bar.boundingBox())!.height
  await venue.selectOption('game')
  const prepare = sheet().getByRole('region', { name: '내 게임 검사 준비' })
  await expect(prepare).toContainText('실행 애드온')
  await expect(prepare).toContainText('게임 코드')
  await expect(prepare).toContainText('이 스킬로 내 게임 검사 통과 전')
  await expect(prepare.getByRole('button', { name: '실행 애드온 넣기' })).toBeEnabled()
  await expect(install).toHaveCount(0)
  expect((await bar.boundingBox())!.height).toBe(barHeight)
  await expect(prepare.getByRole('button', { name: '이미 이은 장면 고르기' })).toBeDisabled()
  await venue.selectOption('workbench')
  await expect(install).toBeVisible()
  await expect(sheet().getByRole('status').filter({ hasText: '기본 배치 · 이번 실행에만' })).toBeVisible()
  await sheet().getByRole('button', { name: '이 배치와 기대 저장', exact: true }).click()
  await expect(sheet().getByRole('status').filter({ hasText: /^저장한 배치$/ })).toBeVisible()
  await expect(sheet().getByRole('note')).toContainText('Godot 연결 전')
  await sheet().getByRole('button', { name: '게임 설정 열기' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).first().click()
  await sheet().getByRole('button', { name: '맵에서 싸워 보기' }).click()
  await expect(sheet().getByRole('note')).toContainText('Godot 연결 전')
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '무대' }).click()
})

test('에이전트와 다듬기: request → the agent starts by itself → compare → 다시 요청 builds on the proposal → 확정 writes the skill', async () => {
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await request(refine, '에이전트에게 맡길 것', '맞는 순간이 가볍다. 묵직하게.', 1)
  await expect(sheet().getByRole('status').filter({ hasText: '에이전트 작업 중' })).toBeVisible()
  await expect(refine.getByRole('button', { name: '다시 요청' })).toBeDisabled()

  agentResult(1, (b) => { b.skill.staging.hitstop = 90; b.skill.staging.knockback = 8; b.skill.staging.shake = 3 }, '타격 정지를 늘리고 밀림을 두 배로 했습니다.')
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await expect(sheet().locator('.screen-head-status')).toContainText('내 차례')
  const changes = sheet().getByRole('region', { name: '바뀐 곳' })
  await expect(changes.getByRole('heading')).toHaveText('바뀐 곳 3개')
  await expect(changes).toContainText('타격 정지 55→90ms')
  await expect(sheet().getByRole('button', { name: '제안 값' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '현재 값' }).click()
  await expect(row('맞으면')).toContainText('0.06초')
  await expect(sheet().getByText('고치려면 현재 값으로')).toHaveCount(0)
  await sheet().getByRole('button', { name: '번갈아 보기' }).click()
  await expect(sheet().getByRole('button', { name: '번갈아 보기' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '제안 값' }).click()
  await expect(row('맞으면')).toContainText('0.09초')
  // The proposal is only looked at: nothing on the stage can be taken hold of.
  await expect(sheet().getByText('제안 값 보는 중 · 고치려면 현재 값으로')).toBeVisible()
  await expect(sheet().locator('.ss-layer')).toHaveAttribute('inert', '')
  expect(skill().staging.hitstop).toBe(55)

  await request(refine, '더 고칠 점이 있다면', '흔들림은 원래대로', 2)
  expect(read<{ base: string; staging: { bundle: Bundle } }>(join(attemptDir(2), 'input.json'))).toMatchObject({ base: 'a1', staging: { bundle: { skill: { staging: { hitstop: 90 } } } } })
  await expect(refine.getByRole('list', { name: '요청과 결과' }).getByRole('listitem')).toHaveCount(2)
  agentResult(2, (b) => { b.skill.staging.shake = 1 }, '흔들림을 원래대로 돌렸습니다.')
  // 2026-11-25 (U3 lead decision): while a proposal waits, 이 값으로 확정 is the screen's white button and Godot로 검사 an
  // outlined one. With "?" open, Enter and R decide nothing; closed, Enter confirms.
  const confirm = sheet().getByRole('button', { name: '스킬에 반영' })
  await expect(confirm).toHaveClass(/btn-primary/)
  await expect(sheet().getByRole('button', { name: 'Godot로 검사' })).not.toHaveClass(/btn-primary/)
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  const shakeBefore = skill().staging.shake
  await helpButton.click()
  await help.getByText(/값 고치기\(바로 저장\)/).click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('r')
  // The shortcut handlers invoke IPC synchronously. Read after those key events have reached main.
  await page.evaluate(() => window.wb.listExperiments('sprite-lab'))
  expect(skill().staging.shake).toBe(shakeBefore)
  expect(read<{ adopted?: string }>(join(game, 'gym/experiments', experiments()[0], 'experiment.json')).adopted).toBeFalsy()
  // R did not move the focus to 더 고칠 점 (the panel's body is hidden behind the help).
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT')
  await helpButton.click()
  await expect(help).toHaveCount(0)
  // 확정 failing (the skill's folder cannot be written) says why and what to do in the side panel's notice, seen from
  // 값 and over "?" (rule 4, U2·U3 re-review).
  const skillDir = join(game, 'assets/skills/lava-burst')
  const notice = shownNotice()
  chmodSync(skillDir, 0o555)
  try {
    await sideTab('값')
    await confirm.click()
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('스킬 파일에 반영하지 못해 확정하지 않았습니다')
    await expect(notice).toContainText('다시 확정하세요')
    await helpButton.click()
    await expect(help).toBeVisible()
    await confirm.click()
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('다시 확정하세요')
  } finally { chmodSync(skillDir, 0o755) }
  await helpButton.click()
  await expect(help).toHaveCount(0)
  await sheet().locator('.screen-head-meta').click()
  await page.keyboard.press('Enter')
  await expect.poll(() => skill().staging).toMatchObject({ hitstop: 90, knockback: 8, shake: 1 })
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toHaveCount(0)
  expect(read<{ adopted: string }>(join(game, 'gym/experiments', experiments()[0], 'experiment.json')).adopted).toBe('a2')
  await sideTab('값')
  await expect(row('맞으면')).toContainText('0.09초')
})

test('제안 버리기 keeps the skill; 할 일 decides the next proposal on the same sheet with Enter', async () => {
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await request(refine, '더 고칠 점이 있다면', '피해를 더 크게', 3)
  // The confirmed result is the current skill: the request continues the same experiment from it.
  expect(experiments()).toHaveLength(1)
  expect(read<{ base: string }>(join(attemptDir(3), 'input.json')).base).toBe('a2')
  agentResult(3, (b) => { b.skill.damage = 40 }, '피해량을 40으로 올렸습니다.')
  await refine.getByRole('button', { name: '제안 버리기' }).click()
  await expect(refine).toContainText('버림 · 쓰지 않음')
  // W77 review: the screen shortens it, the record keeps the reason as it was always saved.
  expect(read<{ attempts: { n: number; rejected: { reason: string } | null }[] }>(join(game, 'gym/experiments', experiments()[0], 'experiment.json'))
    .attempts.find((attempt) => attempt.n === 3)?.rejected?.reason).toBe('제안을 쓰지 않기로 했습니다.')
  expect(skill().damage).not.toBe(40)

  await request(refine, '더 고칠 점이 있다면', '밀림을 조금 줄여', 4)
  expect(read<{ base: string }>(join(attemptDir(4), 'input.json')).base).toBe('a2')
  // A result arriving while a value is typed leaves the current values on the stage, the focus and what was typed (U3
  // review rule 2). A value edited by hand after the proposal is kept by 확정 (the agent did not change it).
  await sideTab('값')
  await sheet().getByRole('button', { name: /^피해 피해 \d+, 눌러서 숫자 치기$/ }).click()
  const damage = sheet().getByRole('textbox', { name: '피해', exact: true })
  await damage.pressSequentially('2')
  agentResult(4, (b) => { b.skill.staging.knockback = 6 }, '밀림을 6px로 줄였습니다.')
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await expect(damage).toBeFocused()
  await damage.pressSequentially('1')
  await damage.press('Enter')
  await expect.poll(() => skill().damage).toBe(21)
  await expect(sheet().getByRole('button', { name: '현재 값' })).toHaveAttribute('aria-pressed', 'true')
  // A value the agent changed too, edited by hand: before 확정 the notice names it and the value it becomes, with the
  // panel closed and over "?" (U2·U3 re-review P1); 확정 then writes the proposal's value (below, 6).
  await typeNumber(sheet(), '밀리는 거리 px', '7')
  await expect.poll(() => skill().staging.knockback).toBe(7)
  const conflict = shownNotice()
  await expect(conflict).toBeVisible()
  await expect(conflict).toContainText('제안 값으로 바뀝니다')
  await expect(conflict).toContainText('밀림 7→6px')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(conflict).toBeVisible()
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await sideTab('에이전트')
  await expect(refine).toContainText('내가 고친 값은 반영해도 남음')

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ }).click()
  // 2차 V3 (Todo-Experiment.dc.html): the skill's stage and 보기 줄 with the experiment's 화면 머리 (확정 at its right
  // end) and side panel (바뀐 곳, 요청과 결과, 다시 요청 at the foot).
  const decision = page.getByRole('region', { name: '스킬 화면' })
  await expect(decision.getByRole('main', { name: '스킬 무대' })).toBeVisible()
  await expect(decision.locator('.screen-head h1')).toHaveText('실험 · 용암 폭발 다듬기')
  await expect(decision.locator('.screen-head-status')).toContainText('내 차례 · 다음: 재생해 보고 고르기')
  await expect(decision.getByRole('region', { name: '바뀐 곳' })).toContainText('밀림 7→6px')
  await expect(decision.getByRole('region', { name: '값 직접 고치기' })).toHaveCount(0)
  await expect(decision.locator('.screen-head').getByRole('button', { name: '스킬에 반영', exact: true })).toBeVisible()
  await expect(decision.locator('.side-panel-foot').getByRole('button', { name: '다시 요청', exact: true })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect.poll(() => skill().staging.knockback).toBe(6)
  expect(skill().damage).toBe(21)
  await expect(page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ })).toHaveCount(0)
})

test('an effect opens in the same frame read-only: its layers and where to change it, no 값 or 에이전트 tab (M35c)', async () => {
  await menu('스킬·이펙트').click()
  await assetCard('용암 접촉 파편').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('heading', { level: 1, name: '용암 접촉 파편' })).toBeVisible()
  await expectAddonInsideHeader(effect)
  await expect(effect.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  const tabs = effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button')
  await expect(tabs).toHaveText(['레이어', '굽기'])
  const layers = effect.getByRole('region', { name: '레이어', exact: true })
  await expect(layers).toContainText('aixel에서 새로 만들어 스킬에서 바꿔 끼우기')
  await expect(effect.getByRole('region', { name: '레이어별 시간' })).toContainText('각 레이어의 시작 사건 기준')
  await expect(layers.getByRole('spinbutton')).toHaveCount(0)
  await effect.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['게임에서 빼기', '폴더 열기'])
  await page.keyboard.press('Escape')
})

test('picks an effect by its picture, moves it on the stage with keys and a drag, and says when nothing is touched yet', async () => {
  const file = (): SkillFile => read(join(game, 'assets/skills/lava-burst/skill.json'))
  await menu('스킬·이펙트').click()
  const card = assetCard('용암 폭발')
  await expect(card.locator('canvas')).toBeVisible()
  await card.click()
  await timeline().locator('[data-chip=effect]').press('Enter')
  const pick = pop('이펙트 붙이기').getByRole('button', { name: '용암 접촉 파편' })
  await expect(pick.locator('canvas')).toBeVisible()
  await pick.click()
  await pop('이펙트 붙이기').getByRole('button', { name: '맞았을 때', exact: true }).click()
  await expect.poll(() => file().effects.length).toBe(2)
  expect(file().effects[1]).toMatchObject({ effect: 'lava-impact', at: 'hit', offsetX: 0, offsetY: 0 })
  const spot = sheet().locator('[data-spot="effect:1"]')
  await spot.press('ArrowRight')
  await expect.poll(() => file().effects[1].offsetX).toBe(1)
  // Both effects lie on the same place: the second is the upper one.
  const box = (await spot.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => file().effects[1].offsetY).toBeLessThan(0)
  expect(file().effects[0]).toMatchObject({ offsetX: 0, offsetY: 0 })
  // C5: moved before the touch, a contact effect would not show. It is said before saving, with the ways out.
  const saved = readFileSync(join(game, 'assets/skills/lava-burst/skill.json'))
  await cue('용암 접촉 파편').last().press('Enter')
  await pop('용암 접촉 파편').getByRole('group', { name: '붙는 곳' }).getByRole('button', { name: '접촉점', exact: true }).click()
  await page.keyboard.press('Escape')
  const marks = cue('용암 접촉 파편')
  await marks.last().press('ArrowLeft')
  const ask = pop('이펙트가 보일 곳')
  await expect(ask).toContainText('닿은 곳이 없어')
  expect(readFileSync(join(game, 'assets/skills/lava-burst/skill.json')).equals(saved)).toBe(true)
  await ask.getByRole('button', { name: '몸에 붙이기' }).click()
  await expect.poll(() => file().effects[1].attach).toBe('attacker')
  await cue('용암 접촉 파편').first().focus()
  for (const mark of await cue('용암 접촉 파편').all()) if (await mark.getAttribute('data-cue') === 'effect:1') { await mark.press('Delete'); break }
  await expect.poll(() => file().effects.length).toBe(1)
})

test('이펙트 원본 보기 opens the effect read-only in a panel over the skill, and the skill stays open', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const before = readFileSync(join(game, 'assets/effects/lava-impact/effect.json'))
  await cue('용암 접촉 파편').press('Enter')
  await pop('용암 접촉 파편').getByRole('button', { name: '원본 보기' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 보기 · 용암 접촉 파편' })
  await expect(editor.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  await expect(sheet().getByRole('img', { name: '용암 폭발 미리 보기' })).toBeVisible()
  await expect(editor.getByRole('region', { name: '레이어', exact: true })).toContainText('aixel에서 새로 만들어 스킬에서 바꿔 끼우기')
  await expect(editor.getByRole('spinbutton', { name: '수명 (ms)' })).toHaveCount(0)
  // Two stages on screen, the skill's and the panel's 거미와 기사 (V2 re-review): a key goes to the stage that holds the
  // focus, else to the newest one (the panel's).
  await editor.getByRole('group', { name: '이펙트 보기' }).getByRole('button', { name: '거미와 기사', exact: true }).click()
  const skillPlay = sheet().locator('.ss-play')
  const editorPlay = editor.locator('.fx-stage-card .fx-play')
  const editorFrame = editor.locator('.fx-readout b')
  const skillFrame = (): Promise<string | null> => sheet().locator('.ss-root').getAttribute('data-frame')
  await expect(editorPlay).toBeVisible()
  if (await skillPlay.getAttribute('aria-label') === '멈추기') await skillPlay.click()
  await expect(skillPlay).toHaveAttribute('aria-label', '재생')
  if (await editorPlay.getAttribute('aria-label') === '일시정지') await editorPlay.click()
  await skillPlay.focus()
  await page.keyboard.press('Space')
  await expect(skillPlay).toHaveAttribute('aria-label', '멈추기')
  await expect(editorPlay).not.toHaveAttribute('aria-label', '일시정지')
  await page.keyboard.press('Space')
  await expect(skillPlay).toHaveAttribute('aria-label', '재생')
  await page.keyboard.press('Home')
  await expect.poll(skillFrame).toBe('0')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect.poll(skillFrame).toBe('2')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(skillFrame).toBe('1')
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await expect(editorFrame).toHaveText('프레임 2')
  expect(await skillFrame()).toBe('1')
  await page.keyboard.press('Space')
  await expect(editorPlay).toHaveAttribute('aria-label', '일시정지')
  await expect(skillPlay).toHaveAttribute('aria-label', '재생')
  await editor.getByRole('button', { name: '이펙트 원본 보기 · 용암 접촉 파편 닫기' }).click()
  await expect(editor).toHaveCount(0)
  expect(readFileSync(join(game, 'assets/effects/lava-impact/effect.json'))).toEqual(before)
})

test('past three running agents a request waits in line: 대기 with 대기 취소 instead of 실행', async () => {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ wait: join(root, 'release-q') }]))
  for (const name of ['줄 a', '줄 b', '줄 c', '줄 d']) {
    await menu('스킬·이펙트').click()
    await page.getByRole('button', { name: new RegExp(name) }).first().click()
    await expect(sheet().getByRole('heading', { level: 1, name })).toBeVisible()
    await sideTab('에이전트')
    const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
    await refine.getByLabel('에이전트에게 맡길 것').fill('맞는 순간을 더 묵직하게')
    await refine.getByRole('button', { name: '요청', exact: true }).click()
    await expect(sheet().locator('.screen-head-status')).toContainText(name === '줄 d' ? '대기' : '에이전트 작업 중')
  }
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await expect(refine.getByRole('status').filter({ hasText: '이 게임에서 1번째 · 전체 1번째 · 에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.' })).toBeVisible()
  await expect(refine.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
  await refine.getByRole('button', { name: '대기 취소' }).click()
  await expect(refine.getByRole('button', { name: '대기 취소' })).toHaveCount(0)
  await expect(refine.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await expect(sheet().locator('.screen-head-status')).toContainText('요청 저장됨')
  writeFileSync(join(root, 'release-q'), 'go')
})

const effectNames = (): string[] => readdirSync(join(game, 'assets/effects')).flatMap((id) => {
  const file = join(game, 'assets/effects', id, 'effect.json')
  return existsSync(file) ? [read<{ name: string }>(file).name] : []
})

test('effects: an unused one has no skill view, its bake record shows without a bake button, and one a skill uses stays in the game (was 이펙트 편집)', async () => {
  // 새 이펙트 is made in aixel (M35c); the effect file stands in for one it sent.
  const effectDir = join(game, 'assets/effects/small-ring')
  mkdirSync(effectDir)
  writeFileSync(join(effectDir, 'effect.json'), JSON.stringify({ version: 2, id: 'small-ring', name: '작은 고리', layers: [newEffectLayer('layer-1', TEMPLATES.ring)] }))
  await menu('스킬·이펙트').click()
  await assetCard('작은 고리').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('heading', { level: 1, name: '작은 고리' })).toBeVisible()
  const views = effect.getByRole('group', { name: '이펙트 보기' })
  await expect(views.getByRole('button', { name: '거미와 기사', exact: true })).toBeDisabled()
  await expect(views).not.toContainText('이펙트를 쓰는 스킬 없음')
  // Why it is off is the button's own title (the sentence under the 보기 줄 went to it and to "?").
  await expect(views.getByRole('button', { name: '거미와 기사', exact: true })).toHaveAttribute('title', '이펙트를 쓰는 스킬 없음')
  await expect(effect.getByText('1배', { exact: true })).toBeVisible()
  const effectTab = (name: string) => effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  // Bakes are automatic (M35a), so the head has no 굽기 button; the record is the 굽기 tab.
  await effectTab('굽기')
  const bake = effect.getByRole('region', { name: '굽기', exact: true })
  await expect(bake.getByRole('status')).toHaveText('굽기 기록 없음')
  await expect(effect.getByRole('button', { name: 'Godot용 시트 굽기' })).toHaveCount(0)
  await expect(bake.getByRole('spinbutton', { name: '굽기 시드' })).toHaveCount(0)
  await page.getByRole('region', { name: '이펙트 화면' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await assetCard('용암 접촉 파편').click()
  const used = page.getByRole('region', { name: '이펙트 화면' })
  await used.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '게임에서 빼기', exact: true }).click()
  const removal = page.getByRole('dialog', { name: /게임에서 빼기/ })
  await expect(removal.getByRole('region', { name: '먼저 치울 곳' })).toContainText('스킬에 붙인 이펙트')
  await removal.getByRole('button', { name: '닫기' }).click()
  expect(effectNames()).toContain('용암 접촉 파편')
})

test('로직 검사 asks the agent about a scene; its result is decided in 할 일 and needs a real Godot run first (was 실험 › 새 실험)', async () => {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ wait: join(root, 'release-logic') }]))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
  await page.getByRole('button', { name: '검사 장면', exact: true }).click()
  await page.getByRole('button', { name: /coyote_time/ }).first().click()
  await page.getByLabel('에이전트에게 맡길 것').fill('발판 끝에서 늦게 눌러도 점프')
  await page.getByRole('button', { name: '에이전트에게 맡기기', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /요청 저장함 · 결과는 할 일에서|할 일에 올라옵니다/ })).toBeVisible()
  const id = readdirSync(join(game, 'gym/experiments')).find((name) => name.startsWith('coyote'))
  if (!id) throw new Error('no logic experiment')
  const dir = join(game, 'gym/experiments', id, 'attempts/a1')
  execFileSync('python3', [TOOL, 'result', dir, '--summary', '코요테 타임 5프레임', '--file', 'gym/coyote_time.gd'], { timeout: 60_000, killSignal: 'SIGKILL' })
  writeFileSync(join(root, 'release-logic'), 'go')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /coyote_time 고치기/ }).click()
  // 2차 V3 (Todo-Experiment-Logic.dc.html): the stage is the real check record; 로직 검사에서 열기 is the 주 버튼 and in
  // one place, with 확정 off to its left until a Godot run is recorded.
  const decision = page.getByRole('main', { name: '결정' })
  await expect(decision.getByRole('region', { name: '실제 Godot 검사' })).toContainText('Godot 검사아직 안 함')
  const head = page.locator('.screen-head')
  await expect(head.locator('.screen-head-status')).toContainText('내 차례 · 다음: 검사에서 열기')
  await expect(head.getByRole('button', { name: '결과 선택 기록' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '검사에서 열기' })).toHaveCount(1)
  await head.getByRole('button', { name: '검사에서 열기' }).click()
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true })).toHaveAttribute('aria-current', 'page')
})

/** A new-format skill's experiment with a result (as the app writes it: hitboxes only); `remove` takes the skill away after. */
function skillExperiment(skillId: string, name: string, remove: 'folder' | 'broken' | null, withResult = true, combat: CombatScene | null = null): { id: string; attempt: string; folder: string; finish: () => void } {
  const definition = withDelivery(read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), 'area')
  const current = { ...definition, id: skillId, name: `${name} 스킬`, effects: [], sounds: [] }
  const folder = join(game, 'assets/skills', current.id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'skill.json'), JSON.stringify(skillDefinition(current)))
  const experiment = createExperiment(game, {
    name, kind: 'staging', targetLabel: current.name, scene: null, importedFrom: null,
    staging: { bundle: { skill: skillDefinition(current) as SkillFile, effects: [] }, conditions: { target: { name: 'bat_cave', motion: 'idle', facesLeft: true }, attackerFacesLeft: false, scene: 'hit', seed: 1234, ...(combat ? { combat } : {}) } }
  })
  if (!experiment.ok) throw new Error(experiment.message)
  const attempt = saveRequest(game, REPO, experiment.id, { want: '타격 정지 늘리기', problem: '', keep: '' }, null)
  if (!attempt.ok) throw new Error(attempt.message)
  const dir = join(game, 'gym/experiments', experiment.id, 'attempts', attempt.id)
  mkdirSync(join(dir, 'work'))
  const proposal = join(dir, 'work/bundle.json')
  writeFileSync(proposal, JSON.stringify({ skill: skillDefinition({ ...current, staging: { ...current.staging, hitstop: 90 } }), effects: [] }))
  const finish = (): void => { execFileSync('python3', [TOOL, 'result', dir, '--bundle', proposal, '--summary', '타격 정지를 늘렸습니다.'], { timeout: 60_000, killSignal: 'SIGKILL' }) }
  if (withResult) finish()
  if (remove === 'folder') rmSync(folder, { recursive: true })
  if (remove === 'broken') writeFileSync(join(folder, 'skill.json'), '{ 깨진')
  return { id: experiment.id, attempt: attempt.id, folder, finish }
}
const todoRow = (name: RegExp): Locator => page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name })
const toTodo = (): Promise<void> => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()

test('an experiment whose new-format skill was deleted opens in 할 일 without stopping the app (audit-r2 60)', async () => {
  const made = skillExperiment('gone-skill', '지운 스킬 다듬기', 'folder')
  await toTodo()
  // The row's second words are its short state (design-notes-r2).
  await expect(todoRow(/지운 스킬 다듬기/)).toContainText('결과 1')
  await todoRow(/지운 스킬 다듬기/).click()
  await expect(page.locator('.screen-head h1')).toHaveText('실험 · 지운 스킬 다듬기')
  await expect(page.locator('.screen-head-status')).toContainText('내 차례 · 다음: 재생해 보고 고르기')
  await expect(page.getByRole('region', { name: '새 스킬로 저장' })).toBeVisible()
  await expect(page.locator('.side-panel-foot')).toContainText('스킬 파일은 그대로')
  await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible()
  // The stage as on 스킬 한 장 (V3 lead decision): the result's choices in the 보기 줄, the timeline and 바뀐 점 as tabs
  // under the play line, and a stage that does not scroll.
  await expect(page.locator('.view-bar').getByRole('group', { name: '재생할 쪽' })).toBeVisible()
  const under = page.getByRole('region', { name: '무대 아래' })
  await expect(under.getByRole('button', { name: '타임라인' })).toBeVisible()
  await under.getByRole('button', { name: /^바뀐 점/ }).click()
  await expect(under).toContainText('타격 정지')
  expect(await page.locator('.stage-area').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  // The 화면 머리's 확정 records the choice only (V3 review P3): the experiment is adopted, no skill file is made.
  await page.locator('.screen-head').getByRole('button', { name: '결과 선택 기록', exact: true }).click()
  await expect.poll(() => read<{ adopted: string | null }>(join(game, 'gym/experiments', made.id, 'experiment.json')).adopted).toBe(made.attempt)
  expect(existsSync(made.folder)).toBe(false)
  await expect(todoRow(/지운 스킬 다듬기/)).toHaveCount(0)
})

test('what is being written stays when the result arrives (V3 re-review P2)', async () => {
  const made = skillExperiment('gone-skill-wait', '결과 기다림', 'folder', false)
  execFileSync('python3', [TOOL, 'start', join(game, 'gym/experiments', made.id, 'attempts', made.attempt)], { timeout: 60_000, killSignal: 'SIGKILL' })
  await toTodo()
  await todoRow(/결과 기다림/).click()
  await expect(page.locator('.screen-head-status')).toContainText('에이전트 작업 중')
  const foot = page.locator('.side-panel-foot').getByRole('textbox')
  await foot.fill('흔들림은 원래대로')
  const feedback = page.getByRole('textbox', { name: '피드백' })
  await feedback.fill('4프레임에서 고리가 먼저 사라짐')
  made.finish()
  // Exercise the screen’s refresh with the completed result on disk, independent of watcher delivery.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send('wb:changed', { gameId: 'sprite-lab', scope: 'gym' })
  })
  await expect(page.locator('.screen-head-status')).toContainText('내 차례')
  await expect(foot).toHaveValue('흔들림은 원래대로')
  await expect(feedback).toHaveValue('4프레임에서 고리가 먼저 사라짐')
  await foot.fill('')
  await feedback.fill('')
  expect(setVerdict(game, REPO, made.id, made.attempt, { kind: 'reject', reason: '정리' })).toMatchObject({ ok: true })
})

test('a combat experiment whose skill was deleted lays out as 스킬 한 장: 보기 줄, stage, 사건 with the real events (V3 re-review 3)', async () => {
  // As 스킬·피격 실험's 실험으로 남기기 makes it (the scene in its conditions), then its skill taken away.
  skillExperiment('gone-combat', '지운 전투 스킬 다듬기', 'folder', true, { ...DEFAULT_SCENE, targetX: 120 })
  await toTodo()
  await todoRow(/지운 전투 스킬 다듬기/).click()
  await expect(page.locator('.view-bar').getByRole('group', { name: '재생할 쪽' })).toBeVisible()
  await expect(page.locator('.view-bar').getByRole('checkbox', { name: '공격·피격 범위 보기' })).toBeVisible()
  await expect(page.getByRole('main', { name: '결정' }).getByRole('region', { name: '스킬 판정 재생' })).toBeVisible()
  await expect(page.locator('.read-bar').getByRole('slider', { name: '스킬 시점' })).toBeVisible()
  const under = page.getByRole('region', { name: '무대 아래' })
  await expect(under.getByRole('button', { name: '사건', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(under.locator('.combat-events button').first()).toBeVisible()
  await expect(under.locator('.combat-readout')).toBeVisible()
  expect(await page.locator('.stage-area').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await page.locator('.screen-head').getByRole('button', { name: '결과 선택 기록', exact: true }).click()
  await expect(todoRow(/지운 전투 스킬 다듬기/)).toHaveCount(0)
})

test('R with a reason written asks again from outside the field (V3 review P2)', async () => {
  const made = skillExperiment('gone-skill-r', '다시 요청 R', 'folder')
  await toTodo()
  await todoRow(/다시 요청 R/).click()
  const foot = page.locator('.side-panel-foot')
  nextRun(61)
  await foot.getByRole('textbox').fill('흔들림은 원래대로')
  await page.locator('.screen-head h1').click()
  await page.keyboard.press('r')
  await expect.poll(() => existsSync(join(game, 'gym/experiments', made.id, 'attempts/a2/input.json'))).toBe(true)
  await expect.poll(() => existsSync(join(root, 'started-61')), { timeout: 20_000 }).toBe(true)
  writeFileSync(join(root, 'release-61'), 'go')
  expect(setVerdict(game, REPO, made.id, 'a2', { kind: 'reject', reason: '정리' })).toMatchObject({ ok: true })
})

test('a target skill whose file cannot be read keeps 할 일 around it: its list, head and the way to the file (V3 review P2)', async () => {
  const made = skillExperiment('broken-skill', '깨진 스킬 다듬기', 'broken')
  await toTodo()
  await todoRow(/깨진 스킬 다듬기/).click()
  await expect(page.getByRole('alert').filter({ hasText: '대상 스킬 파일 읽기 실패' })).toBeVisible()
  await expect(page.getByRole('button', { name: '폴더 열기' })).toBeVisible()
  await expect(page.locator('.screen-head h1')).toHaveText('실험 · 깨진 스킬 다듬기')
  await expect(page.getByRole('complementary', { name: '할 일 목록' })).toBeVisible()
  rmSync(made.folder, { recursive: true })
  expect(setVerdict(game, REPO, made.id, made.attempt, { kind: 'reject', reason: '정리' })).toMatchObject({ ok: true })
})

test('a past result compares with the current skill values without saving', async () => {
  const definition = withDelivery(read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), 'area')
  const current = { ...definition, id: 'past-result', name: '지난 결과 스킬', effects: [], sounds: [] }
  const folder = join(game, 'assets/skills', current.id)
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'skill.json')
  const original = JSON.stringify(skillDefinition(current))
  writeFileSync(file, original)
  const experiment = createExperiment(game, {
    name: 'Past result', kind: 'staging', targetLabel: current.name, scene: null, importedFrom: null,
    staging: { bundle: { skill: current, effects: [] }, conditions: { target: { name: 'bat_cave', motion: 'idle', facesLeft: true }, attackerFacesLeft: false, scene: 'hit', seed: 1234 } }
  })
  if (!experiment.ok) throw new Error(experiment.message)
  const attempt = saveRequest(game, REPO, experiment.id, { want: '타격 정지 늘리기', problem: '', keep: '' }, null)
  if (!attempt.ok) throw new Error(attempt.message)
  const dir = join(game, 'gym/experiments', experiment.id, 'attempts', attempt.id)
  mkdirSync(join(dir, 'work'))
  const proposal = join(dir, 'work/bundle.json')
  writeFileSync(proposal, JSON.stringify({ skill: skillDefinition({ ...current, staging: { ...current.staging, hitstop: 90 } }), effects: [] }))
  execFileSync('python3', [TOOL, 'result', dir, '--bundle', proposal, '--summary', '타격 정지를 늘렸습니다.'], { timeout: 60_000, killSignal: 'SIGKILL' })
  expect(setVerdict(game, REPO, experiment.id, attempt.id, { kind: 'reject', reason: '기존 타격 정지 유지' })).toMatchObject({ ok: true })

  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /지난 결과 스킬/ }).click()
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByRole('button', { name: '결과 1을 현재 값과 비교' }).click()
  await expect(sheet().getByRole('status').filter({ hasText: '결과 1을 현재 값과 비교 중' })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toBeVisible()
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).toBe(original)
})

/** A legacy skill with its own saved request, independent of the queue test. */
function saveSkillRequest(id: string, name: string, as: (skill: SkillFile) => SkillFile = (skill) => skill): void {
  const skill = as({ ...read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id, name })
  const effect = read<EffectFile>(join(SOURCE, 'assets/effects/lava-impact/effect.json'))
  const dir = join(game, 'assets/skills', id)
  mkdirSync(dir)
  writeFileSync(join(dir, 'skill.json'), JSON.stringify(skillDefinition(skill)))
  const experiment = createExperiment(game, {
    name, kind: 'staging', targetLabel: name, scene: null, importedFrom: null,
    staging: {
      bundle: { skill, effects: [effect] },
      conditions: { target: { name: 'bat_cave', motion: 'idle', facesLeft: true }, attackerFacesLeft: false, scene: 'hit', seed: 1234 }
    }
  })
  if (!experiment.ok) throw new Error(experiment.message)
  const attempt = saveRequest(game, REPO, experiment.id, { want: '타격 정지 늘리기', problem: '', keep: '' }, null)
  if (!attempt.ok) throw new Error(attempt.message)
}

test('S5: the 목록 view is a skill table whose 재사용 cell saves; 조건 바꿔 돌리기 runs 39 cases and a cell previews that distance', async () => {
  const legacy = '옛 폭발'
  saveSkillRequest('legacy-table', legacy)
  await menu('스킬·이펙트').click()
  await page.getByRole('group', { name: '에셋 표시 방식' }).getByRole('button', { name: '목록' }).click()
  const table = page.getByRole('region', { name: '스킬 표' })
  const row = table.getByRole('row').filter({ has: page.getByRole('button', { name: '용암 폭발', exact: true }) })
  await expect(row).toContainText('바닥에 깔림')
  await expect(row).toContainText('반경 48px')
  await expect(row).toContainText(/\d+ \/ \d+ \/ \d+/)
  // An old (v1) file shows the way written in it (as the checks run it) and is not editable here.
  const legacyRow = table.getByRole('row').filter({ hasText: legacy })
  await expect(legacyRow).toContainText('바닥에 깔림')
  await expect(legacyRow.getByRole('spinbutton')).toHaveCount(0)
  const cooldown = row.getByRole('spinbutton', { name: '용암 폭발 재사용 시간 ms' })
  await cooldown.fill('1300')
  await cooldown.press('Enter')
  await expect.poll(() => read<{ cooldownMs: number }>(join(game, 'assets/skills/lava-burst/skill.json')).cooldownMs).toBe(1300)
  await expect(row).toContainText('저장됨')

  await row.getByRole('button', { name: '용암 폭발', exact: true }).click()
  await underTab('조건 바꿔 돌리기')
  const sweep = sheet().getByRole('region', { name: '조건 바꿔 돌리기' })
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await expect(sweep.getByRole('button', { name: '다시 돌리기' })).toBeVisible({ timeout: 20_000 })
  await expect(sweep.getByRole('button', { name: /이 거리로 미리 보기$/ })).toHaveCount(39)
  const cell = sweep.getByRole('button', { name: /^거리 96px · HP 30 · / })
  await cell.click()
  await expect(cell).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet().locator('.ss-said')).toHaveText(/^6칸 거리 · /)
  // W158: every cell says what the stage shows when it is pressed (both aim where the game does).
  for (const distance of [0, 48, 64, 80, 96]) {
    const one = sweep.getByRole('button', { name: new RegExp(`^거리 ${distance}px · HP 30 · `) })
    const missed = (await one.getAttribute('aria-label'))!.includes('빗나감')
    await one.click()
    await expect(sheet().locator('.ss-said')).toHaveText(missed ? `${distance / 16}칸 거리 · 안 닿음` : new RegExp(`^${distance / 16}칸 거리 · 표적이 이만큼 떨어져도 맞음 · \\d+번 컷에 (맞음|죽임)$`))
  }
  // 맞음 · 빗나감 go back to the automatic placement.
  await sheet().getByRole('group', { name: '장면' }).getByRole('button', { name: '맞음' }).click()
  await expect(sheet().locator('.ss-said')).toHaveText(/^[1-9][\d.]*칸 거리 · 표적이 이만큼 떨어져도 맞음 · \d+번 컷에 맞음$/)

  // A v1 area with repeated hits names its way and says why it cannot move to the new format.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: legacy }).first().click()
  // The legacy warning comes before the request state (U3 review).
  const state = sheet().locator('.screen-head-status')
  await expect(state).toHaveText(/^옛 형식 · 볼 수만 있음 · 요청 저장됨 · /)
  // 복제 failing (an old file is not copied) is told over the help too (U3 review).
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await sheet().getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '복제', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  await expect(shownNotice()).toBeVisible()
  await sideTab('값')
  const way = sheet().getByRole('group', { name: '공격 방식' })
  await expect(way.getByRole('button', { name: '바닥' })).toHaveAttribute('aria-pressed', 'true')
  await expect(way.getByRole('button', { name: '때리기' })).toBeDisabled()
  await expect(sheet().locator('.ss-ask')).toHaveText('3번까지 0.24초마다 맞는 옛 형식입니다. 게임 코드에서 새 형식으로 옮긴 뒤 고칠 수 있습니다')
  await expect(sheet().getByRole('button', { name: '새 형식으로 옮기기' })).toHaveCount(0)
  // With no way written, it names the next step: choosing one.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: /방식 없음/ }).first().click()
  await expect(state).toHaveText(/^옛 형식 · 볼 수만 있음 · 다음: 공격 방식 고르기/)
  await expect(sheet().locator('.ss-ask')).toHaveText('공격 방식을 고르면 고칠 수 있습니다')
  await expect(way.locator('[aria-pressed=true]')).toHaveCount(0)
})

test('S2 review: with a distance picked, a wider ground area hits there, and the stage, the scene and the meter all say so', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /반경 확인/ }).first().click()
  const scene = sheet().getByRole('group', { name: '장면' })
  const said = sheet().locator('.ss-said')
  const meter = sheet().getByRole('region', { name: '프레임 미터' })
  await underTab('조건 바꿔 돌리기')
  const sweep = sheet().getByRole('region', { name: '조건 바꿔 돌리기' })
  await sweep.getByRole('button', { name: '돌리기' }).click()
  await sweep.getByRole('button', { name: /^거리 96px · HP 30 · 빗나감/ }).click()
  await expect(scene.getByRole('button', { name: '빗나감' })).toHaveAttribute('aria-pressed', 'true')
  await expect(said).toHaveText('6칸 거리 · 안 닿음')
  await underTab('프레임 미터')
  await expect(meter).toContainText('맞지 않음')

  await typeNumber(sheet(), '바닥 범위 반지름 칸 수', '6')
  await expect(said).toHaveText(/^6칸 거리 · 표적이 이만큼 떨어져도 맞음 · \d+번 컷에 맞음$/)
  await expect(scene.getByRole('button', { name: '맞음' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => read<SkillFile>(join(game, 'assets/skills/radius-review/skill.json')).combat?.delivery).toMatchObject({ radius: 96 })
  await expect(meter).toContainText(/경직 \d+/)

  await typeNumber(sheet(), '바닥 범위 반지름 칸 수', '3')
  await expect(said).toHaveText('6칸 거리 · 안 닿음')
  await expect(scene.getByRole('button', { name: '빗나감' })).toHaveAttribute('aria-pressed', 'true')
  await expect(meter).toContainText('맞지 않음')
})

test('S2 review: a new piece follows the selected block scene when the area misses', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /막힘 확인/ }).first().click()
  const scene = sheet().getByRole('group', { name: '장면' })
  await scene.getByRole('button', { name: '막힘' }).click()
  await expect(scene.getByRole('button', { name: '막힘' })).toHaveAttribute('aria-pressed', 'true')
  await timeline().locator('[data-band=touch]').press('Enter')
  await pop('막으면').getByRole('button', { name: '번쩍임', exact: true }).click()
  const file = join(game, 'assets/skills/radius-block/skill.json')
  await expect.poll(() => read<SkillFile>(file).feedbacks?.at(-1)?.trigger).toEqual({ kind: 'block' })
})

test('S4: 결과 네 개 · a piece put on that result is saved, ←→ moves its delay, a motion event is added from the cut', async () => {
  const file = (): SkillFile => read(join(game, 'assets/skills/lava-burst/skill.json'))
  await menu('스킬·이펙트').click()
  const card = assetCard('용암 폭발')
  await expect(card).toContainText('이펙트 1개')
  await card.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(card).toBeFocused()
  await expect.soft(card).toHaveAccessibleDescription('이펙트 1개 · 용암 접촉 파편', { timeout: 1500 })
  await expect.soft(card.getByText('이펙트 1개 · 용암 접촉 파편', { exact: true })).toBeVisible({ timeout: 1500 })
  await page.screenshot({ path: test.info().outputPath('skill-card-keyboard-focus.png') })
  await card.click()
  const scene = sheet().getByRole('group', { name: '장면' })
  await expect(scene.getByRole('button')).toHaveText(['맞음', '막힘', '죽임', '빗나감'])
  await scene.getByRole('button', { name: '막힘' }).click()
  const attach = async (band: string, kind: string): Promise<void> => {
    await timeline().locator('[data-band=touch]').press('Enter')
    await pop(band).getByRole('button', { name: kind, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await attach('막으면', '번쩍임')
  await expect.poll(() => file().feedbacks?.map((piece) => `${piece.kind}:${piece.trigger.kind}`)).toEqual(['flash:block'])
  const band = cue(/^번쩍임 · 막힘/)
  await expect(band).toBeVisible()
  await band.press('ArrowRight')
  await expect.poll(() => file().feedbacks?.[0].delayMs).toBe(10)
  // On 맞음 the block piece does not happen, and says so; its mark stays.
  await scene.getByRole('button', { name: '맞음' }).click()
  await expect(band).toHaveAccessibleName(/맞음에서는 나오지 않음$/)
  await attach('맞으면', '이펙트')
  await expect.poll(() => file().feedbacks?.map((piece) => `${piece.kind}:${piece.trigger.kind}`)).toEqual(['flash:block', 'effect:hit'])
  const newEvent = timeline().locator('[data-chip=event]')
  // At a short window both actions stay above the frame buttons and can be reached.
  await resize(1280, 760)
  await newEvent.click()
  const adding = page.getByRole('dialog', { name: '동작 사건 더하기' })
  await expect(adding.getByRole('button', { name: '더하기' })).toBeDisabled()
  const actionsInReach = () => adding.getByRole('button', { name: /^(더하기|그만두기)$/ }).evaluateAll((buttons) =>
    buttons.length === 2 && buttons.every((button) => {
      const rect = button.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= innerHeight &&
        button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }))
  await expect.soft.poll(actionsInReach, { timeout: 1500 }).toBe(true)
  const currentFrame = timeline().locator('.st-cut[data-hit]')
  const [eventBox, frameBox] = await Promise.all([adding.boundingBox(), currentFrame.boundingBox()])
  expect(eventBox!.y + eventBox!.height).toBeLessThan(frameBox!.y)
  await adding.getByRole('radio', { name: '직접 이름' }).click()
  await expect.poll(actionsInReach).toBe(true)
  await adding.getByRole('button', { name: '고치기', exact: true }).click()
  const enlarged = await page.addStyleTag({ content: '.tr-pop :is(.btn, .input, .caption, .tr-detail-name) { font-size: 31px !important; line-height: 1.65 !important; min-height: 58px; }' })
  await expect.soft.poll(actionsInReach, { timeout: 1500 }).toBe(true)
  await adding.getByRole('textbox', { name: '코드 이름' }).scrollIntoViewIfNeeded()
  await expect.soft.poll(actionsInReach, { timeout: 1500 }).toBe(true)
  await page.screenshot({ path: test.info().outputPath('motion-event-enlarged-1280.png') })
  await enlarged.evaluate((style) => style.parentNode?.removeChild(style))
  await adding.getByRole('radio', { name: '발이 바닥에 닿음' }).click()
  await page.screenshot({ path: test.info().outputPath('motion-event.png') })
  await page.keyboard.press('Escape')
  await expect(adding).toHaveCount(0)
  await resize(1440, 900)
  // A press outside closes it like 그만두기.
  await newEvent.click()
  await expect(adding).toBeVisible()
  await timeline().getByText('끌어 놓기', { exact: true }).click()
  await expect(adding).toHaveCount(0)
  expect(file().motionEvents).toBeUndefined()
  await timeline().locator('.st-cut').first().click({ button: 'right' })
  await adding.getByRole('radio', { name: '발이 바닥에 닿음' }).click()
  await adding.getByRole('button', { name: '더하기' }).click()
  await expect.poll(() => file().motionEvents).toEqual([{ id: 'foot_down', frame: 0 }])
  await expect(cue('발이 바닥에 닿음')).toHaveAccessibleName(/ 0초/)
  // 직접 이름: the visible name is kept, the code name is made from it.
  await newEvent.click()
  await expect(adding.getByRole('radio', { name: /발이 바닥에 닿음 · 이미 있음/ })).toBeDisabled()
  await adding.getByRole('radio', { name: '직접 이름' }).click()
  await adding.getByLabel('보이는 이름').fill('꼬리 휘두름')
  await expect(adding).toContainText('kkori_hwidureum')
  // While typing in the window, a press outside does not close it.
  await timeline().getByText('끌어 놓기', { exact: true }).click()
  await expect(adding).toBeVisible()
  await adding.getByRole('button', { name: '더하기' }).click()
  await expect.poll(() => file().motionEvents?.[1]).toMatchObject({ id: 'kkori_hwidureum', name: '꼬리 휘두름' })
  // Pressed, the event's choices open beside it, with 이 순간에 연출 붙이기.
  await cue('꼬리 휘두름').press('Enter')
  const values = pop(/꼬리 휘두름/)
  await expect(values).toContainText('꼬리 휘두름')
  await expect(values).toBeInViewport({ ratio: 1 })
  await values.getByRole('group', { name: '이 순간에 연출 붙이기' }).getByRole('button', { name: '흔들림' }).click()
  await expect.poll(() => file().feedbacks?.at(-1)?.trigger).toEqual({ kind: 'motion', id: 'kkori_hwidureum' })
  await page.keyboard.press('Escape')
  await expect(cue(/^흔들림 · .*꼬리 휘두름/)).toBeVisible()

  // Many pieces at 1100×800 (U3 review rule 1): the timeline scrolls inside itself, every mark and its choices in reach,
  // and the stage keeps its size whichever tab is under it.
  await resize(1100, 800)
  const adds = (file().feedbacks ?? []).length
  for (let i = 0; i < 20; i++) await attach('맞으면', '흔들림')
  await expect.poll(() => file().feedbacks?.length ?? 0).toBe(adds + 20)
  const height = async (): Promise<number> => Math.round((await sheet().locator('.ss-stage').boundingBox())?.height ?? 0)
  const before = await height()
  expect(before).toBeGreaterThan(150)
  const last = timeline().locator('.st-cue').last()
  await last.scrollIntoViewIfNeeded()
  await onTop(last)
  await last.click()
  await expect(sheet().locator('.cs-pop')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  expect(await height()).toBe(before)
  for (const name of ['프레임 미터', '조건 바꿔 돌리기', '시간줄']) {
    await underTab(name)
    expect(await height()).toBe(before)
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  const piece = file().feedbacks?.find((item) => item.kind === 'effect')
  if (!piece) throw new Error('Missing timeline effect')
  const pieceName = read<EffectFile>(join(game, 'assets/effects', piece.effect, 'effect.json')).name
  const effects = `2개 · 용암 접촉 파편, ${pieceName}`
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await expect(card.getByTitle(`이펙트 ${effects}`, { exact: true })).toHaveText('이펙트 2개')
  const views = page.getByRole('group', { name: '에셋 표시 방식' })
  await views.getByRole('button', { name: '목록', exact: true }).click()
  const listed = page.getByRole('row').filter({ has: page.getByRole('button', { name: '용암 폭발', exact: true }) })
  await expect(listed.getByRole('cell').last()).toHaveText(effects)
  await views.getByRole('button', { name: '카드', exact: true }).click()
})

/** Wraps the main process's handler of one wb channel; `wrap` gets the original. Undone by restoreHandlers(). */
async function wrapHandler(channel: string, wrap: string): Promise<void> {
  await app.evaluate(({ ipcMain }, [name, source]) => {
    type Fn = (...args: unknown[]) => unknown
    const g = globalThis as unknown as { __wbOrig?: Map<string, Fn> }
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Fn> })._invokeHandlers
    const orig = g.__wbOrig?.get(name) ?? handlers.get(name)
    if (!orig) throw new Error(`no handler ${name}`)
    g.__wbOrig = new Map([...(g.__wbOrig ?? new Map<string, Fn>()), [name, orig]])
    ipcMain.removeHandler(name)
    ipcMain.handle(name, (new Function('orig', 'g', `return ${source}`) as (orig: Fn, g: unknown) => Fn)(orig, globalThis))
  }, [channel, wrap] as const)
}
async function restoreHandlers(): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    type Fn = (...args: unknown[]) => unknown
    const g = globalThis as unknown as { __wbOrig?: Map<string, Fn> }
    for (const [name, orig] of g.__wbOrig ?? []) { ipcMain.removeHandler(name); ipcMain.handle(name, orig) }
    g.__wbOrig = new Map()
  })
}
const resize = async (width: number, height: number): Promise<void> => {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height] as const)
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
}
/** What lies under the middle of `locator` is it (nothing covers it), and it is inside the window. */
async function onTop(locator: Locator): Promise<void> {
  await expect(locator).toBeInViewport()
  await expect.poll(() => locator.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return top !== null && el.contains(top)
  })).toBe(true)
}

test('re-review: a mark shows its choices over the help and beside the agent panel; the reason Godot is off is never cut', async () => {
  const legacy = '옛 스킬 · Godot 안내'
  saveSkillRequest('legacy-godot-notice', legacy)
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await timeline().locator('[data-band=touch]').press('Enter')
  await pop('맞으면').getByRole('button', { name: '흔들림', exact: true }).click()
  await page.keyboard.press('Escape')
  await resize(1100, 800)

  const piece = cue(/^흔들림 · 맞음/).first()
  await sideTab('에이전트')
  await expect(sheet().getByRole('region', { name: '에이전트와 다듬기' })).toBeVisible()
  await piece.click()
  await expect(sheet().locator('.cs-pop')).toBeInViewport({ ratio: 1 })
  await onTop(sheet().locator('.cs-pop').getByRole('button').first())
  await page.keyboard.press('Escape')
  await sideTab('값')
  await piece.press('Delete')

  // Rule 5: the reason Godot is off is whole inside the line, also for 옛 형식 with a request.
  const reasonFits = async (): Promise<void> => {
    const reason = sheet().locator('.screen-head-next')
    await expect(reason).toBeVisible()
    const [r, line] = await Promise.all([reason.boundingBox(), sheet().locator('.screen-head-status').boundingBox()])
    expect(r!.x + r!.width).toBeLessThanOrEqual(line!.x + line!.width + 0.5)
    await expect(reason).toContainText('게임 설정에서 Godot 실행 파일 정하기')
  }
  await reasonFits()
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: legacy }).first().click()
  await expect(sheet().locator('.screen-head-status')).toHaveText(/^옛 형식 · 볼 수만 있음 · 요청 저장됨/)
  await reasonFits()
  await resize(1440, 960)
})

test('re-review: a request list read late leaves the stage as wide as it was, the focus and the number being typed', async () => {
  const name = '늦게 읽는 요청 목록'
  saveSkillRequest('late-request', name, (skill) => withDelivery(skill, 'melee'))
  await menu('스킬·이펙트').click()
  await wrapHandler('wb:list-experiments', `async (...args) => { if (g.__wbHolding) await new Promise((r) => g.__wbWaiting.push(r)); return orig(...args) }`)
  const releaseList = async (): Promise<void> => {
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __wbWaiting: unknown[] }).__wbWaiting.length)).toBeGreaterThan(0)
    await app.evaluate(() => {
      const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }
      g.__wbHolding = false
      for (const respond of g.__wbWaiting.splice(0)) respond()
    })
  }
  await app.evaluate(() => { const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }; g.__wbHolding = true; g.__wbWaiting = [] })
  // With its saved request, the sheet would open with 에이전트 beside the stage if the list arrived first.
  await page.getByRole('button', { name }).first().click()
  const number = sheet().getByRole('button', { name: /^피해 피해 \d+, 눌러서 숫자 치기$/ })
  await number.click()
  const damage = sheet().getByRole('textbox', { name: '피해', exact: true })
  await damage.pressSequentially('7')
  await releaseList()
  await expect(sheet().locator('.screen-head-status')).toContainText('요청 저장됨')
  await expect(sheet().locator('.view-bar').getByRole('button', { name: '에이전트', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(damage).toBeFocused()
  await damage.pressSequentially('7')
  await damage.press('Enter')
  await expect.poll(() => read<SkillFile>(join(game, 'assets/skills/late-request/skill.json')).damage).toBe(77)
  await restoreHandlers()
})

test('re-review: Godot with many 상황, events and 배치 at 1100×800 keeps every control in reach', async () => {
  // A test bridge in the main process: Godot is set, the plan has 12 상황, a run returns 30 events each, and the agent
  // found 10 배치 (no Godot is started).
  await wrapHandler('wb:get-settings', `async (...args) => ({ ...(await orig(...args)), godotPath: '/fake/godot', godotPathExists: true })`)
  await wrapHandler('wb:gym-combat-prepare', `async (...args) => {
    const r = await orig(...args)
    if (!r.ok || !r.cases.length) return r
    const cases = Array.from({ length: 12 }, (_, i) => ({ ...r.cases[0], id: 'case-' + (i + 1), name: '상황 ' + (i + 1) }))
    g.__wbPrepared = { ...r, cases, unavailable: [], saved: false }
    return g.__wbPrepared
  }`)
  await wrapHandler('wb:gym-combat-run', `async (_event, gameId, input) => {
    const p = g.__wbPrepared
    const events = Array.from({ length: 30 }, (_, i) => ({ kind: i % 3 === 0 ? 'cast' : 'hit', seq: i, timeMs: 100 * i, time: 100 * i, frame: null, animFrame: 4,
      castId: 1 + Math.floor(i / 3), skillId: input.bundle.skill.id, attackerId: 'attacker', attackId: i, group: 1, targetId: i % 3 === 0 ? null : 'A', view: 'side',
      attackShape: null, hurtShape: null, attackShapeId: null, hurtShapeId: null, contact: null, direction: { x: 1, y: 0 }, anchors: {},
      hpBefore: i % 3 === 0 ? null : 60 - i, hpAfter: i % 3 === 0 ? null : 59 - i, label: 'hit' }))
    const checks = p.cases.map((c) => ({ name: c.name, passed: true, detail: '', scope: 'skill', caseId: c.id, skillId: input.bundle.skill.id, expectedPassed: true, parity: true,
      godotActual: { x: 40, y: 100, targets: [{ id: 'A', x: 120, y: 100, hp: 40, hits: 20 }], events } }))
    return { ok: true, dir: 'combat-runs/fake', passed: true, checks, fingerprint: p.fingerprint }
  }`)
  await wrapHandler('wb:gym-skill-agent-report', `async (_event, gameId, skillId) => {
    const p = g.__wbPrepared
    if (!p) return null
    const cases = Array.from({ length: 10 }, (_, i) => ({ ...p.cases[0], id: 'found-' + (i + 1), name: '찾은 배치 ' + (i + 1), targetAsset: 'bat_cave' }))
    return { skillId, skillSha256: p.skillSha256, checks: { version: 1, cases, skillSha256: p.skillSha256, createdAt: '2026-11-25T00:00:00Z' },
      notApplicable: [], intent: '', results: [], mutations: [], outdated: false }
  }`)
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  await expect(sheet().getByRole('table', { name: '스킬 검사 상황' }).getByRole('row')).toHaveCount(13)
  // The agent's 배치 are read with the plan in hand: back to the view once more so its table is there too.
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '무대' }).click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  await sheet().getByRole('button', { name: 'Godot로 검사' }).click()
  await expect(sheet().getByRole('status').filter({ hasText: '기본 장면에서 통과' })).toBeVisible()
  await resize(1280, 760)
  const replay = sheet().getByRole('region', { name: '스킬 판정 재생' })
  const hit = replay.locator('.combat-event-strip').getByRole('button', { name: /맞음/ }).first()
  await hit.click()
  const common = sheet().locator('details.combat-common').filter({ hasText: '공통 전투 규칙' })
  await common.locator('summary').click()
  await expect.soft.poll(() => common.evaluate((el) => {
    const rules = el.getBoundingClientRect()
    return [...document.querySelectorAll('.combat-event-detail, .combat-check-venue')].every((other) => {
      const r = other.getBoundingClientRect()
      return r.right <= rules.left || r.left >= rules.right || r.bottom <= rules.top || r.top >= rules.bottom
    })
  }), { timeout: 1500 }).toBe(true)
  const picked = replay.getByLabel('고른 사건').getByText(/피해 1/)
  await expect(picked).toBeInViewport({ ratio: 1, timeout: 1500 })
  await onTop(picked)
  await onTop(sheet().getByLabel('실행할 곳'))
  await page.screenshot({ path: test.info().outputPath('combat-rules.png') })
  const lastRule = common.getByText('소품 · 실행 전')
  await lastRule.scrollIntoViewIfNeeded()
  await onTop(lastRule)
  await onTop(picked)
  await onTop(sheet().getByLabel('실행할 곳'))
  await common.locator('summary').click()
  await resize(1100, 800)
  await expect(replay.locator('.combat-event-strip button')).toHaveCount(30)
  expect(await replay.locator('.combat-event-strip').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await onTop(replay.getByRole('button', { name: '기록 재생', exact: true }))
  await onTop(sheet().getByRole('button', { name: '검사 파일 보기', exact: true }))
  await onTop(sheet().getByRole('button', { name: '이 배치와 기대 저장', exact: true }))
  const adds = await sheet().getByRole('button', { name: /검사에 넣기$/ }).all()
  expect(adds).toHaveLength(10)
  for (const add of adds) {
    await add.scrollIntoViewIfNeeded()
    await onTop(add)
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await restoreHandlers()
  await resize(1440, 960)
})

/** The newest attempt folder of the experiments about `skill` (a request after values changed may start a new one). */
function latestAttempt(skill: string): string {
  const dir = join(game, 'gym/experiments')
  const attempts = readdirSync(dir).filter((name) => { const file = join(dir, name, 'experiment.json'); return existsSync(file) && read<{ target?: { skill?: string } }>(file).target?.skill === skill })
    .flatMap((name) => existsSync(join(dir, name, 'attempts')) ? readdirSync(join(dir, name, 'attempts')).map((a) => join(dir, name, 'attempts', a)) : [])
    .filter((a) => existsSync(join(a, 'input.json')))
    .sort((a, b) => statSync(join(b, 'input.json')).mtimeMs - statSync(join(a, 'input.json')).mtimeMs)
  if (!attempts.length) throw new Error(`no attempt for ${skill}`)
  return attempts[0]
}
/** agentResult for a skill's newest attempt; `run` is the fake agent's run number to release. */
function resultFor(skill: string, run: number, edit: (bundle: { skill: Record<string, unknown> & { staging: Record<string, number>; combat?: Record<string, unknown> } }) => void, summary: string): void {
  const dir = latestAttempt(skill)
  const bundle = read<{ staging: { bundle: { skill: Record<string, unknown> & { staging: Record<string, number>; combat?: Record<string, unknown> } } } }>(join(dir, 'input.json')).staging.bundle
  edit(bundle)
  mkdirSync(join(dir, 'work'), { recursive: true })
  writeFileSync(join(dir, 'work/bundle.json'), JSON.stringify(bundle))
  execFileSync('python3', [TOOL, 'start', dir], { timeout: 60_000, killSignal: 'SIGKILL' })
  execFileSync('python3', [TOOL, 'result', dir, '--bundle', join(dir, 'work/bundle.json'), '--summary', summary], { timeout: 60_000, killSignal: 'SIGKILL' })
  writeFileSync(join(root, `release-${run}`), 'go')
}

test('re-review: 확정 warns of what it overwrites (a long list, a past result on the stage, a retry), from 값 and over "?"; its failure is told once and cleared', async () => {
  type Clash = { staging: Record<string, number>; combat: Record<string, number> }
  const clash = (): Clash => read<Clash>(join(game, 'assets/skills/clash/skill.json'))
  const staging = ['hitstop', 'flash', 'knockback', 'shake', 'shakeMs', 'screenFlash', 'soundOffset', 'volume'] as const
  const combat = ['stunMs', 'recoveryMs', 'knockMs', 'dashMs'] as const
  const proposed: Record<string, number> = { hitstop: 123, flash: 121, knockback: 21, shake: 7, shakeMs: 210, screenFlash: 45, soundOffset: 25, volume: 85, stunMs: 515, recoveryMs: 315, knockMs: 315, dashMs: 315 }
  const byHand: Record<string, number> = { hitstop: 101, flash: 101, knockback: 17, shake: 5, shakeMs: 170, screenFlash: 35, soundOffset: 15, volume: 65, stunMs: 455, recoveryMs: 255, knockMs: 255, dashMs: 255 }
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /충돌 시험/ }).first().click()
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  const confirm = sheet().getByRole('button', { name: '스킬에 반영' })
  const notice = shownNotice()

  // 1. Twelve values changed both by the agent and by hand (written to the file, as another window would): at 1100×800
  // the notice scrolls inside itself, its last line and the tabs in reach; 확정 from 값 writes the proposal's values.
  await request(refine, '에이전트에게 맡길 것', '연출을 모두 바꿔', 31)
  resultFor('clash', 31, (b) => {
    for (const key of staging) b.skill.staging[key] = proposed[key]
    b.skill.combat = { ...b.skill.combat, ...Object.fromEntries(combat.map((key) => [key, proposed[key]])) }
  }, '연출 12곳')
  await expect(confirm).toBeVisible()
  const file = clash()
  for (const key of staging) file.staging[key] = byHand[key]
  for (const key of combat) file.combat[key] = byHand[key]
  writeFileSync(join(game, 'assets/skills/clash/skill.json'), JSON.stringify(file))
  await resize(1100, 800)
  await expect(notice).toContainText('12곳이 제안 값으로 바뀝니다')
  const [box, panel] = await Promise.all([notice.boundingBox(), sheet().getByRole('complementary', { name: '옆 패널' }).boundingBox()])
  expect(box!.y + box!.height).toBeLessThanOrEqual(panel!.y + panel!.height / 2 + 1)
  const lastLine = notice.locator('li').last()
  await lastLine.scrollIntoViewIfNeeded()
  await expect(lastLine).toBeInViewport()
  // With the panel closed the notice stands over the stage, and stays inside it.
  await sideTab('값')
  await expect(notice).toContainText('12곳이 제안 값으로 바뀝니다')
  await notice.locator('li').last().scrollIntoViewIfNeeded()
  await onTop(notice.locator('li').last())
  await confirm.click()
  await expect.poll(() => clash().staging.hitstop).toBe(123)
  expect(clash().staging).toMatchObject(Object.fromEntries(staging.map((key) => [key, proposed[key]])))
  expect(clash().combat).toMatchObject(Object.fromEntries(combat.map((key) => [key, proposed[key]])))
  await resize(1440, 960)

  // 2. A past result on the stage while the latest waits: the notice says which result 확정 writes and its conflict;
  // 확정 pressed with "?" open writes the latest one.
  await sideTab('에이전트')
  await request(refine, '더 고칠 점이 있다면', '타격 정지를 더 길게', 32)
  resultFor('clash', 32, (b) => { b.skill.staging.hitstop = 150 }, '타격 정지 150')
  await expect(confirm).toBeVisible()
  await sideTab('값')
  await sheet().getByRole('button', { name: '현재 값' }).click()
  await setHitstop(130)
  await expect.poll(() => clash().staging.hitstop).toBe(130)
  await sideTab('에이전트')
  await refine.getByRole('button', { name: '결과 1을 현재 값과 비교' }).click()
  await expect(notice).toContainText('보고 있는 것: 결과 1 · 반영할 것: 최신 결과 2')
  await expect(notice).toContainText('타격 정지 130→150ms')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(notice).toBeVisible()
  await confirm.click()
  await expect.poll(() => clash().staging.hitstop).toBe(150)
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()

  // 3. 확정 whose skill write fails (the skill folder cannot be written): the skill file is written first and the
  // adoption only after it (V3 review P1), so nothing is adopted and the skill stays; the failure is told in the notice
  // only; after a hand edit the retry warns of its conflict and writes the proposal.
  await request(refine, '더 고칠 점이 있다면', '조금 더', 33)
  resultFor('clash', 33, (b) => { b.skill.staging.hitstop = 170 }, '타격 정지 170')
  await expect(confirm).toBeVisible()
  const attempt33 = latestAttempt('clash')
  const clashDir = join(game, 'assets/skills/clash')
  chmodSync(clashDir, 0o555)
  try {
    await confirm.click()
    await expect(notice).toContainText('스킬 파일에 반영하지 못해 확정하지 않았습니다')
  } finally { chmodSync(clashDir, 0o755) }
  await expect(refine).not.toContainText('반영하지 못해')
  expect(clash().staging.hitstop).toBe(150)
  expect(read<{ adopted: string | null }>(join(attempt33, '../../experiment.json')).adopted).not.toBe(attempt33.split('/').at(-1))
  await expect(confirm).toBeEnabled()
  await sideTab('값')
  await sheet().getByRole('button', { name: '현재 값' }).click()
  await setHitstop(160)
  await expect.poll(() => clash().staging.hitstop).toBe(160)
  await expect(notice).toContainText('타격 정지 160→170ms')
  await confirm.click()
  await expect.poll(() => clash().staging.hitstop).toBe(170)
  await expect(notice).toHaveCount(0)

  // 4. A failed 확정 (the skill folder cannot be written) is cleared once the proposal is thrown away.
  await sideTab('에이전트')
  await request(refine, '더 고칠 점이 있다면', '한 번 더', 34)
  resultFor('clash', 34, (b) => { b.skill.staging.hitstop = 180 }, '타격 정지 180')
  await expect(confirm).toBeVisible()
  const skillDir = join(game, 'assets/skills/clash')
  chmodSync(skillDir, 0o555)
  try {
    await confirm.click()
    await expect(notice).toContainText('반영하지 못해')
  } finally { chmodSync(skillDir, 0o755) }
  await refine.getByRole('button', { name: '제안 버리기' }).click()
  await expect(notice).toHaveCount(0)
  expect(clash().staging.hitstop).toBe(170)

  // 5. Result numbers start again in each request: an earlier request's result 1 on the stage, the latest request's
  // result 1 waiting. The notice tells them apart.
  await sideTab('값')
  await typeNumber(sheet(), '피해', '9')
  await expect.poll(() => read<{ damage: number }>(join(game, 'assets/skills/clash/skill.json')).damage).toBe(9)
  await sideTab('에이전트')
  await request(refine, '더 고칠 점이 있다면', '새로 시작', 35)
  resultFor('clash', 35, (b) => { b.skill.staging.hitstop = 190 }, '타격 정지 190')
  await expect(confirm).toBeVisible()
  await expect(refine.getByRole('list', { name: '요청과 결과' }).getByRole('listitem')).toHaveCount(1)
  const earlier = refine.locator('details.sk-earlier')
  await earlier.locator('summary').click()
  await earlier.getByRole('button', { name: '결과 1을 현재 값과 비교' }).first().click()
  await expect(notice).toContainText('보고 있는 것: 지난 요청의 결과 1 · 반영할 것: 최신 요청의 결과 1')
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()
})

test('re-review: the longest state line (옛 형식, no way, a proposal, no Godot) keeps its 다음: whole at 1100×800', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /방식 없음/ }).first().click()
  await sideTab('에이전트')
  await request(sheet().getByRole('region', { name: '에이전트와 다듬기' }), '에이전트에게 맡길 것', '묵직하게', 41)
  resultFor('no-way', 41, (b) => { b.skill.staging.hitstop = 77 }, '타격 정지 77')
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await resize(1100, 800)
  const line = sheet().locator('.screen-head-status')
  await expect(line).toHaveText(/^옛 형식 · 볼 수만 있음 · 내 차례 · 다음: 스킬에 반영/)
  const next = sheet().locator('.screen-head-next')
  const [r, l] = await Promise.all([next.boundingBox(), line.boundingBox()])
  expect(r!.x + r!.width).toBeLessThanOrEqual(l!.x + l!.width + 0.5)
  // The off 보조 버튼's reason is in "?" (and its title), not on the line.
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('Godot 실행 파일 없으면 게임 설정에서 정하기')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await resize(1440, 960)
})

test('saves delivery settings when editing skills of each way of attacking', async () => {
  await menu('스킬·이펙트').click()
  const skills = join(game, 'assets/skills')
  for (const [kind, combat, expected] of [
    ['projectile', { delivery: { speed: 225, pierce: true, radius: 14 } }, { delivery: { kind: 'projectile', speed: 310, pierce: false, radius: 21 } }],
    ['area', { delivery: { lifetimeMs: 720, radius: 40 } }, { delivery: { kind: 'area', lifetimeMs: 940, radius: 55 } }],
    ['dash', { delivery: {}, dashDistance: 62 }, { delivery: { kind: 'dash' }, dashDistance: 85 }]
  ] as const) {
    const name = `공격 방식 시험 ${kind}`
    const made = newSkill(`way-${kind}`, name, 'lava_shaman', 'attack', 8, 4, kind)
    const file = join(skills, made.id, 'skill.json')
    mkdirSync(join(skills, made.id))
    writeFileSync(file, JSON.stringify(skillDefinition({ ...made, combat: { ...made.combat!, ...combat, delivery: { ...made.combat!.delivery!, ...combat.delivery } } })))
    await menu('스킬·이펙트').click()
    await assetCard(name).click()
    await expect(sheet().getByRole('heading', { level: 1, name })).toBeVisible()
    const values = (): SkillFile['combat'] => read<SkillFile>(file).combat
    const ways = sheet().getByRole('group', { name: '공격 방식' })
    const bodySummary = '1개 · 용암 접촉 파편'
    if (kind === 'projectile') {
      await typeNumber(sheet(), '1초에 날아가는 칸 수', '19.375')
      await expect.poll(() => values()?.delivery).toMatchObject({ speed: 310 })
      const ball = sheet().getByRole('button', { name: '탄 크기와 그림' })
      for (let i = 0; i < 7; i++) await ball.press('ArrowRight')
      await ball.press('Enter')
      await pop('탄').getByRole('button', { name: '뚫고 지나감' }).click()
      await expect.poll(values).toMatchObject(expected)
      await pop('탄').getByRole('group', { name: '날아가는 그림' }).getByRole('button', { name: '용암 접촉 파편' }).click()
      await expect.poll(() => values()?.delivery).toMatchObject({ bodyEffect: 'lava-impact' })
      await page.keyboard.press('Escape')
    }
    if (kind === 'area') {
      await typeNumber(sheet(), '바닥 범위 반지름 칸 수', '3.4375')
      const end = timeline().getByRole('button', { name: '바닥 끝', exact: true })
      for (let i = 0; i < 22; i++) await end.press('ArrowRight')
      await expect.poll(values).toMatchObject(expected)
      await ways.getByRole('button', { name: '쏘기' }).click()
      await expect.poll(() => values()?.delivery).toEqual({ kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: false, origin: 'muzzle' })
      // A new shot leaves from the hand or the middle of the body, over the feet.
      expect(read<SkillFile>(file).anchors?.muzzle).toEqual([{ frame: 0, x: expect.any(Number), y: expect.any(Number) }])
      expect(read<SkillFile>(file).anchors!.muzzle![0].y).toBeLessThan(0)
    }
    if (kind === 'dash') {
      await typeNumber(sheet(), '돌진하는 칸 수', '5.3125')
      await expect.poll(values).toMatchObject(expected)
      await typeNumber(sheet(), '돌진하는 칸 수', '0')
      await expect.poll(() => values()?.dashDistance).toBe(1)
    }
    await menu('스킬·이펙트').click()
    if (kind === 'projectile') {
      const card = assetCard(name)
      await expect(card.getByTitle(`이펙트 ${bodySummary}`, { exact: true })).toHaveText('이펙트 1개')
      const views = page.getByRole('group', { name: '에셋 표시 방식' })
      await views.getByRole('button', { name: '목록', exact: true }).click()
      const row = page.getByRole('row').filter({ has: page.getByRole('button', { name, exact: true }) })
      await expect(row.getByRole('cell').last()).toHaveText(bodySummary)
      await views.getByRole('button', { name: '카드', exact: true }).click()
    }
  }
})

test('warns when applying a proposal for a previous delivery kind', async () => {
  const id = 'delivery-conflict'
  const name = '공격 방식 충돌 시험'
  const dir = join(game, 'assets/skills', id)
  mkdirSync(dir)
  const file = join(dir, 'skill.json')
  const source = read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json'))
  const projectile = withDelivery({ ...source, id, name }, 'projectile')
  writeFileSync(file, JSON.stringify(skillDefinition(projectile)))
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: new RegExp(name) }).first().click()
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await request(refine, '에이전트에게 맡길 것', '투사체 관통과 타격 정지 바꾸기', 41)
  resultFor(id, 41, (bundle) => {
    bundle.skill.combat = { ...bundle.skill.combat, delivery: { kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: true } }
    bundle.skill.staging.hitstop = 135
  }, '관통과 정지를 바꿈')

  const confirm = sheet().getByRole('button', { name: '스킬에 반영' })
  await expect(confirm).toBeVisible()
  await sideTab('값')
  await sheet().getByRole('button', { name: '현재 값' }).click()
  await sheet().getByRole('group', { name: '공격 방식' }).getByRole('button', { name: '때리기' }).click()
  await expect.poll(() => read<SkillFile>(file).combat?.delivery).toEqual({ kind: 'melee' })
  await expect(shownNotice()).toContainText('실험 뒤 공격 방식이 바뀜')
  await confirm.click()
  await expect.poll(() => read<SkillFile>(file).staging.hitstop).toBe(135)
  expect(read<SkillFile>(file).combat?.delivery).toEqual({ kind: 'melee' })
})

test('a path sent from aixel is chosen as the skill guide, and the guide keeps its copy when the source changes (M35c)', async () => {
  // Paths are drawn in aixel; the saved revision stands in for one it sent.
  const meaning = '반달을 그리다 꼭대기에서 잠깐 멈춤'
  const path: TimedPath = { version: 1, id: 'test-path', revision: 1, createdAt: '2026-12-11T00:00:00.000Z',
    name: '시험 반달', meaning, view: 'side', anchor: 'actorFeet', kind: 'timed',
    backdrop: { width: 96, height: 80, heightPx: 4 },
    points: [{ x: -4, y: -2, tMs: 0 }, { x: 0, y: -6, tMs: 120 }, { x: 4, y: -6, tMs: 180 }, { x: 8, y: -1, tMs: 300 }] }
  const source = writePathFixture(game, path)
  const id = path.id
  const file = join(game, 'art/make/.paths', id, 'v1.json')
  await menu('스킬·이펙트').click()
  await expect(page.getByRole('button', { name: '새 경로로 칼 베기' })).toHaveCount(0)

  const skillFile = join(game, 'assets/skills/lava-burst/skill.json')
  const skillBefore = readFileSync(skillFile)
  const definition = read<SkillFile>(skillFile)
  const definitions = skillEffectIds(definition)
    .map((effect) => read<EffectFile>(join(game, 'assets/effects', effect, 'effect.json')))
  const experiment = createExperiment(game, {
    name: '왼쪽 원화 참고선', kind: 'staging', targetLabel: definition.name, scene: null, importedFrom: null,
    staging: {
      bundle: { skill: definition, effects: definitions },
      conditions: { target: { name: 'bat_cave', motion: 'idle', facesLeft: true }, attackerFacesLeft: true, scene: 'hit', seed: 4172 }
    }
  })
  if (!experiment.ok) throw new Error(experiment.message)
  const attackerIdle = join(game, 'assets/characters/lava_shaman/idle.png')
  const idle = PNG.sync.read(readFileSync(attackerIdle))
  idle.data.fill(0)
  writeFileSync(attackerIdle, PNG.sync.write(idle))
  await menu('스킬·이펙트').click()
  await assetCard('용암 폭발').click()
  const guide = sheet().getByRole('group', { name: '참고선 고치기' }), choices = pop(/참고/).getByRole('group', { name: '참고 경로' })
  const canvas = sheet().getByRole('img', { name: '용암 폭발 미리 보기' })
  const meaningLine = timeline().getByText(meaning, { exact: true })
  const openGuide = (): Promise<void> => timeline().getByRole('button', { name: /^참고선/ }).click()
  const goTo = async (n: number): Promise<void> => {
    await timeline().locator('.st-cut').nth(n - 1).press('Enter')
    await page.keyboard.press('Escape')
    await expect(sheet().locator('.ss-root')).toHaveAttribute('data-frame', String(n - 1))
  }
  const stagePixels = () => canvas.evaluate((image: HTMLCanvasElement) => image.toDataURL())
  const afterPaint = () => page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  await expect(canvas).toBeVisible()
  await goTo(2)
  await afterPaint()
  const originalStage = await stagePixels()

  await openGuide()
  await choices.getByRole('button', { name: '시험 반달 · 1판' }).click()
  const save = guide.getByRole('button', { name: '참고선 저장' })
  await expect(guide).toContainText('대상 키를 읽지 못했습니다')
  await expect(save).toBeDisabled()
  await typeNumber(guide, '참고선을 맞출 키 px', '2')
  // Its start is pulled along the cuts; past the end of the motion it says what is cut off.
  const start = timeline().locator('[data-grip=guide]')
  for (let i = 0; i < 12; i++) await start.press('ArrowRight')
  await expect(sheet().getByText(/동작 끝에서 [1-9]\d*ms 잘림/)).toBeVisible()
  for (let i = 0; i < 12; i++) await start.press('ArrowLeft')
  await start.press('ArrowRight')
  await expect(start).toHaveAccessibleName('참고선이 시작하는 컷 2번')
  // The line itself is pulled on the picture; a number is still typed exactly.
  const line = sheet().getByRole('button', { name: '참고선', exact: true })
  await line.press('Shift+ArrowRight')
  await expect(guide.getByRole('button', { name: /^참고선 옆으로 px 옆으로 5,/ })).toBeVisible()
  await typeNumber(guide, '참고선 옆으로 px', '40')
  await save.click()
  await expect(save).toBeDisabled()
  await guide.getByRole('button', { name: '닫기' }).click()
  const linkFile = join(game, 'art/make/.paths/.skill-links/lava-burst.json')
  expect(read<SkillPathLink>(linkFile)).toMatchObject({ path, sha256: source.sha256, startFrame: 1, placement: { targetHeightPx: 2, offsetX: 40 } })
  await expect(meaningLine).toBeVisible()
  await expect.poll(stagePixels).not.toBe(originalStage)
  await expect.poll(() => canvas.evaluate((image: HTMLCanvasElement) => {
    const { data } = image.getContext('2d')!.getImageData(0, 0, image.width, image.height)
    let leftmost = Infinity
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 118 && data[i + 1] === 227 && data[i + 2] === 255)
        leftmost = Math.min(leftmost, i / 4 % image.width)
    }
    // The attacker's feet stand three tenths in, or further when its picture is wide. The guide sits ahead of them.
    return Number.isFinite(leftmost) && leftmost > image.width * 0.3
  })).toBe(true)
  await page.keyboard.press('Escape')
  const guideStart = await stagePixels()
  await goTo(4)
  await expect.poll(stagePixels).not.toBe(guideStart)
  await goTo(2)
  await expect.poll(stagePixels).toBe(guideStart)
  await openGuide()
  await guide.getByRole('button', { name: '보임' }).click()
  await expect(meaningLine).toHaveCount(0)
  await expect.poll(stagePixels).toBe(originalStage)
  await guide.getByRole('button', { name: '숨김' }).click()
  await guide.getByRole('button', { name: '닫기' }).click()

  // A second revision sent later is offered too; the saved guide stays on the first.
  writePathFixture(game, { ...path, name: '바꾼 반달', revision: 2 })
  await menu('스킬·이펙트').click()
  await assetCard('용암 폭발').click()
  await expect(meaningLine).toBeVisible()
  await openGuide()
  await guide.getByRole('button', { name: '시험 반달 · 1판' }).click()
  await expect(choices.getByRole('button', { name: '바꾼 반달 · 2판' })).toHaveAttribute('aria-pressed', 'false')
  await expect(choices.getByRole('button', { name: '시험 반달 · 1판' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  expect(read<TimedPath>(file)).toEqual(path)

  writeFileSync(file, JSON.stringify({ ...path, name: '외부 변경' }))
  await expect(guide.getByText('원본 없음 · 저장된 사본')).toBeVisible()
  await expect(guide.getByRole('button', { name: '시험 반달 · 1판' })).toBeVisible()
  rmSync(file)
  await menu('스킬·이펙트').click()
  await assetCard('용암 폭발').click()
  await expect(meaningLine).toBeVisible()
  await openGuide()
  await expect(guide.getByText('원본 없음 · 저장된 사본')).toBeVisible()
  await expect(guide.getByRole('button', { name: '시험 반달 · 1판' })).toBeVisible()
  expect(readFileSync(skillFile)).toEqual(skillBefore)
})

test('an equipped weapon takes pixel bounds for its active frames; its tip path is no longer drawn here (M35c)', async () => {
  const writeJson = (file: string, value: object) => writeFileSync(file, JSON.stringify(value))
  const hero = join(game, 'assets/characters/tip-hero')
  const weapon = join(game, 'assets/characters/tip-pick')
  const skillDir = join(game, 'assets/skills/tip-strike')
  const effectDir = join(game, 'assets/effects/tip-effect')
  for (const dir of [hero, weapon, skillDir]) mkdirSync(dir)
  const hand: MotionHand = { version: 1, source: 'marked', frames: [
    null, { at: [3, 5], pose: 'held', layer: 'front' }, { at: [4, 4], pose: 'raised', layer: 'back' },
    null, { at: [5, 3], pose: 'swing_a', layer: 'front' }, { at: [3, 6], pose: 'swing_b', layer: 'front' }
  ] }
  const hurtboxes = [{ id: 'body', from: 0, to: 5, box: { x: -2, y: -6, width: 4, height: 6 } }]
  const animation = new PNG({ width: 42, height: 8 })
  animation.data.fill(255)
  const picture = PNG.sync.write(animation)
  // The tail is drawn in the second cut only.
  const partRig = { version: 1, frames: hand.frames.map((_, frame) => ({ parts: [
    { id: 'torso', name: '몸통', box: { x: 1, y: 1, width: 5, height: 7 } }, { id: 'hand_near', name: '가까운 손', box: { x: 5, y: 3, width: 2, height: 2 } },
    ...(frame === 1 ? [{ id: 'tail', name: '꼬리', box: { x: 0, y: 5, width: 1, height: 2 } }] : [])
  ] })) }
  const manifest = join(hero, 'asset.json')
  writeJson(manifest, { version: 1, kind: 'character', displayName: '무기 끝 시험', swapWeapon: true, motions: {
    attack: { frameWidth: 7, frameHeight: 8, frameCount: 6, durations: [40, 50, 60, 70, 80, 90], hand, hurtboxes, partRig, partRigSheetSha256: createHash('sha256').update(picture).digest('hex') }
  } })
  writeFileSync(join(hero, 'attack.png'), picture)
  const poses = new PNG({ width: 64, height: 16 })
  const tips = [[6, 5], [1, 1], [9, 2], [3, 10]]
  const grips = [[2, 3], [2, 7], [3, 4], [2, 3]]
  for (const [cell, [x, y]] of tips.entries()) {
    poses.data.set([0, 252, 213, 255], (y * poses.width + cell * 16 + x) * 4)
    const [gx, gy] = grips[cell]
    poses.data.set([0, 252, 213, 255], (gy * poses.width + cell * 16 + gx) * 4)
  }
  writeFileSync(join(weapon, 'tip-pick.poses.png'), PNG.sync.write(poses))
  writeJson(join(weapon, 'asset.json'), { version: 1, kind: 'item', displayName: '광부 곡괭이' })
  writeJson(join(weapon, 'item.json'), { size: 16, poseSet: {
    version: 1, sheet: 'tip-pick.poses.png', madeFor: 'tip-hero', poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) =>
      [pose, { cell, grip: grips[cell], tip: tips[cell], angle: WEAPON_POSE_ANGLES[pose] }]))
  } })
  cpSync(join(SOURCE, 'assets/effects/lava-impact'), effectDir, { recursive: true })
  const effectFile = join(effectDir, 'effect.json')
  writeJson(effectFile, { ...read<EffectFile>(effectFile), id: 'tip-effect', name: '무기 끝 이펙트' })
  const anchors = { ground: [{ frame: 1, x: 1, y: 0 }] }
  const skillFile = join(skillDir, 'skill.json')
  const definition = newSkill('tip-strike', '무기 끝 베기', 'tip-hero', 'attack', 6, 1, 'melee')
  writeJson(skillFile, skillDefinition({
    ...definition, activeEnd: 4, anchors, effects: [{ effect: 'tip-effect', at: 'frame', frame: 1, when: 'always', attach: 'attacker',
      offsetX: 0, offsetY: 0, scale: 1, flip: false }]
  }))

  writeJson(join(game, '.workbench/equipment.json'), { version: 1, held: { 'tip-hero': 'tip-pick' } })
  await menu('스킬·이펙트').click()
  await expect(assetCard('무기 끝 이펙트')).toBeVisible()
  await expect(page.getByRole('button', { name: '무기 끝 길로 칼 베기' })).toHaveCount(0)
  await assetCard('무기 끝 이펙트').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('button', { name: '경로 그리기', exact: true })).toHaveCount(0)

  await menu('스킬·이펙트').click()
  await assetCard('무기 끝 베기').click()
  const range = sheet().getByRole('img', { name: '무기 끝 베기 미리 보기' })
  const hasWeapon = () => range.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((red, i) => i % 4 === 0 && red === 0 && pixels[i + 1] === 252 && pixels[i + 2] === 213 && pixels[i + 3] === 255)
  })
  const goTo = async (n: number): Promise<void> => {
    await timeline().locator('.st-cut').nth(n - 1).press('Enter')
    await page.keyboard.press('Escape')
  }
  await goTo(2)
  await expect.poll(hasWeapon).toBe(true)
  await goTo(1)
  await expect.poll(hasWeapon).toBe(false)
  await goTo(2)
  await sideTab('에이전트')
  await sheet().getByRole('button', { name: '그림에서 상자 찾기' }).click()
  const proposeWeapon = sheet().getByRole('button', { name: '무기에서 제안', exact: true })
  await expect(sheet().getByRole('button', { name: '부위에서 제안', exact: true })).toBeEnabled()
  // A part is pressed on the picture: first for the attack, then for where the character is hit.
  await sheet().getByRole('button', { name: '부위에서 제안', exact: true }).click()
  await expect(sheet().getByRole('button', { name: '공격 부위: 가까운 손' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '공격 부위: 꼬리' }).click()
  const choosing = sheet().getByRole('group', { name: '고를 부위' })
  await expect(choosing).toContainText('공격 부위 · 꼬리')
  await choosing.getByRole('button', { name: /^피격 범위/ }).click()
  await sheet().getByRole('button', { name: '피격 범위: 가까운 손' }).press('Enter')
  await expect(choosing).toContainText('피격 범위 · 가까운 손')
  // A part this cut does not show is still there to choose.
  await goTo(3)
  await expect(sheet().getByRole('group', { name: '이 컷에 안 보이는 부위' }).getByRole('button', { name: '꼬리' })).toBeVisible()
  await goTo(2)
  if (process.env.WB_W232_SHOTS) await page.screenshot({ path: join(process.env.WB_W232_SHOTS, 'part.png') })
  await sheet().getByRole('button', { name: '그림에서 상자 찾기' }).click()
  await proposeWeapon.click()
  await expect(sheet().getByRole('heading', { name: '바뀐 곳 · 무기에서 제안' })).toBeVisible()
  // The proposal of the cut being looked at lies on the stage, and its corner resizes it before it is taken.
  const suggested = sheet().locator('.sk-box-suggestion')
  await expect(suggested).toBeVisible()
  const corner = sheet().getByRole('button', { name: '2번 제안 공격 범위 크기 조절' })
  await corner.press('ArrowRight')
  await expect(sheet().getByText('제안을 고침')).toBeVisible()
  await corner.press('ArrowLeft')
  await goTo(1)
  await expect(suggested).toHaveCount(0)
  await goTo(3)
  await expect(sheet().getByRole('button', { name: '3번 제안 공격 범위 크기 조절' })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toContainText('3번 상자')
  await sheet().getByRole('button', { name: '제안 받기' }).click()
  await expect.poll(() => read<SkillFile>(skillFile).hitboxes?.map(({ from, to, box }) => ({ from, to, box }))).toEqual([
    { from: 1, to: 1, box: { x: 0, y: -3, width: 5, height: 3 } },
    { from: 2, to: 2, box: { x: 0, y: -10, width: 2, height: 7 } },
    { from: 4, to: 4, box: { x: 2, y: -7, width: 7, height: 3 } }
  ])
  expect(read<SkillFile>(skillFile).anchors).toEqual(anchors)
  expect(read<{ motions: { attack: { hurtboxes: unknown } } }>(manifest).motions.attack.hurtboxes).toEqual(hurtboxes)
})

test('W56c: the stage draws the target at its game scale, and everything on it stays inside', async () => {
  const bat = join(game, 'assets/characters/bat_cave/asset.json')
  await menu('할 일').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const target = sheet().getByRole('button', { name: /^맞는 쪽 / })
  await target.press('Enter')
  await pop('맞는 쪽').getByRole('button', { name: read<{ displayName: string }>(bat).displayName }).click()
  /** How tall the target stands, in the game's own pixels: the ground area of this skill is 96 across. */
  const tall = async (): Promise<number> => {
    const [it, stage] = await Promise.all([target.boundingBox(), sheet().locator('.ss-stage').boundingBox()])
    expect(it!.x + it!.width).toBeLessThanOrEqual(stage!.x + stage!.width)
    const zoom = await sheet().getByRole('button', { name: '바닥 범위', exact: true }).evaluate((node: HTMLElement) => node.offsetWidth) / 96
    return it!.height / zoom
  }
  await expect(target).toBeVisible()
  const whole = await tall()
  writeFileSync(bat, JSON.stringify({ ...read<object>(bat), gameScale: 0.5 }))
  await menu('할 일').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await expect.poll(async () => Math.abs(await tall() - whole / 2)).toBeLessThan(2)
  const canvas = sheet().getByRole('img', { name: '용암 폭발 미리 보기' })
  expect(await canvas.evaluate((node) => node.getBoundingClientRect().width <= node.parentElement!.getBoundingClientRect().width + 0.5)).toBe(true)
})

test('W56c review 1: an attack box behind a scaled-down attacker stays on the stage', async () => {
  const writeJson = (file: string, value: object) => writeFileSync(file, JSON.stringify(value))
  const hero = join(game, 'assets/characters/small-hero')
  const skillDir = join(game, 'assets/skills/back-strike')
  for (const dir of [hero, skillDir]) mkdirSync(dir)
  writeJson(join(hero, 'asset.json'), { version: 1, kind: 'character', displayName: '작은 용사', gameScale: 0.444, motions: {
    attack: { frameWidth: 72, frameHeight: 72, frameCount: 6, durations: [40, 50, 60, 70, 80, 90] }
  } })
  const animation = new PNG({ width: 432, height: 72 })
  animation.data.fill(255)
  writeFileSync(join(hero, 'attack.png'), PNG.sync.write(animation))
  // 30 world pixels behind the feet: inside the 72px picture at 1×, past the 32px one at 0.444×.
  writeJson(join(skillDir, 'skill.json'), skillDefinition({
    ...newSkill('back-strike', '뒤 베기', 'small-hero', 'attack', 6, 1, 'melee'), activeEnd: 4,
    hitboxes: [{ id: 'back', group: 1, from: 1, to: 1, box: { x: -30, y: -3, width: 2, height: 3 } }]
  }))
  await menu('스킬·이펙트').click()
  await assetCard('뒤 베기').click()
  const [box, stage] = await Promise.all([sheet().getByRole('button', { name: '때리는 상자', exact: true }).boundingBox(), sheet().locator('.ss-stage').boundingBox()])
  expect(box!.x).toBeGreaterThanOrEqual(stage!.x)
  expect(box!.x + box!.width).toBeLessThanOrEqual(stage!.x + stage!.width)
})
