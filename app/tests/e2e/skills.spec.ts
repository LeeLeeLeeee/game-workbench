import { effectDefinition, effectLayers, newEffectLayer, newSkill, parseEffect, skillDefinition, skillEffectIds, withDelivery, withEffectLayers, TEMPLATES, type EffectFile, type SkillFile } from '../../src/shared/playAssets'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { type SkillPathLink, type TimedPath } from '../../src/shared/paths'
import { writePathFixture } from '../fixtures/paths'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'
import type { AppConfig } from '../../src/shared/types'
import { DEFAULT_SCENE, type CombatScene } from '../../src/shared/combat'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

requirePrereqs('python')

// 스킬 한 장 (Skill.dc.html, 2026-11-15): 목록 opens a skill as one sheet; 에이전트와 다듬기 asks the agent (started by
// 자동 이어서 실행 — a fake agent, never the real CLIs), its result is written with tools/gym/gym.py as an agent would,
// 이 값으로 확정 writes the skill file at once, and 할 일 decides with the same sheet. 값 직접 고치기 saves by itself.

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
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, FAKE_AGENT_SCRIPT: join(root, 'agent.json') } })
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
const sideTab = (name: string): Promise<void> => sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
const underTab = (name: string): Promise<void> => sheet().getByRole('group', { name: '무대 아래 탭' }).getByRole('button', { name, exact: true }).click()

async function expectAddonInsideHeader(screen: Locator): Promise<void> {
  const header = screen.locator('.screen-head')
  const install = header.getByRole('button', { name: '앱의 애드온 넣기' })
  await expect(install).toBeVisible()
  const [head, button] = await Promise.all([header.boundingBox(), install.boundingBox()])
  if (!head || !button) throw new Error('missing header or add-on button')
  expect(button.y + button.height).toBeLessThanOrEqual(head.y + head.height)
}

test('the list opens one sheet; 값 직접 고치기 saves by itself; without Godot the Godot and map views say so', async () => {
  await menu('스킬·이펙트').click()
  // The earlier 실험 · 자유 실험 · 스킬·피격 modes are not offered next to the sheet.
  await expect(page.getByRole('navigation', { name: '스킬·이펙트 보기' })).toHaveCount(0)
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  // S1: the title names the way of attacking; the state line under it the real next-cast time.
  await expect(sheet().locator('.screen-head-meta')).toHaveText('스킬 · 바닥에 깔림')
  const state = sheet().locator('.screen-head-status')
  await expect(state).toBeVisible()
  await expect(state).toHaveText(/판정 \d+~\d+번 · 맞는 컷 \d+ · 피해 \d+ · 다음 공격까지 [\d.~]+초 · 이펙트 1개 · 용암 접촉 파편$/)
  // Without Godot the off 주 버튼 says on the state line what turns it on, before the summary (rule 5).
  await expect(state).toHaveText(/^저장됨 · 다음: 게임 설정에서 Godot 실행 파일 정하기 · 판정 /)
  // S3: the frame meter under the stage (its tab).
  await underTab('프레임 미터')
  await expect(sheet().getByRole('region', { name: '프레임 미터' })).toContainText('다음 공격까지')
  await underTab('타임라인')
  // S2: the 공격 범위 view; an area skill has no boxes and says so in the view and the card.
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(sheet().getByRole('img', { name: /공격 범위 편집 무대/ })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '공격 물체' })).toContainText('공격 물체의 원으로 맞힘')
  await expect(sheet().locator('.sk-range-line')).toHaveText(/^반경 48px 안의 피격자가 맞음 · 피격자 거리 \d+px$/)
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '앱에서 미리 보기' }).click()
  await expect(sheet().getByRole('button', { name: '제안 값' })).toBeDisabled()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  await expect(sheet().locator('.fx-miss-tag')).toHaveText('반경 48px 안의 피격자가 맞음')
  // W77 review: the skill's stage says it is a preview, not a real collision.
  await expect(sheet().getByText('앱 미리보기 · 실제 충돌 계산 아님')).toBeVisible()
  // What the frame does is read in words under the play line, kept up to date while it moves (U3 review).
  const doing = sheet().getByLabel('선택한 프레임')
  await expect(doing).toContainText(/^발동 · .*연출 /)
  await sheet().getByRole('button', { name: '처음으로' }).click()
  await expect(doing).toContainText(/^준비 · .*연출 없음/)

  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  const hitstop = values.getByRole('spinbutton', { name: '타격 정지 (ms)' })
  await hitstop.fill('55')
  await hitstop.press('Enter')
  await expect.poll(() => skill().staging.hitstop).toBe(55)
  await expect(state).toContainText('저장됨')

  // A value with a problem waits, and says so; fixing it saves.
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 이름').fill('')
  await expect(state).toContainText('저장 안 됨')
  await expect(sheet().getByRole('alert')).toContainText('name')
  await values.getByLabel('스킬 이름').fill('용암 폭발')
  await expect(state).toContainText('저장됨')
  // 2026-11-25 (Skill-Values.dc.html): 모든 값 opens its groups in place; the group's head says it is open and folds it.
  await expect(values.getByRole('button', { name: /^기본/ })).toHaveAttribute('aria-expanded', 'true')
  await values.getByRole('button', { name: /^기본/ }).click()
  await expect(values.getByRole('button', { name: /^기본/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(values.getByLabel('스킬 이름')).toHaveCount(0)
  expect(skill().name).toBe('용암 폭발')
  await values.getByRole('button', { name: /^피해와 재사용/ }).click()
  await expect(values.getByRole('spinbutton', { name: '피해량', exact: true })).toHaveCount(1)
  await expect(values.getByRole('spinbutton', { name: '재사용 시간 (ms)' })).toBeVisible()
  await expect(values.getByRole('spinbutton', { name: '밀림 (px)' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('skill-values.png') })

  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  // The screen's one white button runs the check; without Godot it stays off.
  await expect(sheet().getByRole('button', { name: 'Godot로 검사' })).toBeDisabled()
  const venue = sheet().getByLabel('실행할 곳')
  const header = sheet().locator('.screen-head')
  const headerInstall = header.getByRole('button', { name: '앱의 애드온 넣기' })
  await expectAddonInsideHeader(sheet())
  const headerHeight = await header.evaluate((element) => element.getBoundingClientRect().height)
  await venue.selectOption('game')
  const prepare = sheet().getByRole('region', { name: '내 게임 검사 준비' })
  await expect(prepare).toContainText('실행 애드온')
  await expect(prepare).toContainText('게임 코드')
  await expect(prepare).toContainText('이 스킬로 내 게임 검사 통과 전')
  await expect(prepare.getByRole('button', { name: '실행 애드온 넣기' })).toBeEnabled()
  await expect(headerInstall).toHaveCount(0)
  expect(await header.evaluate((element) => element.getBoundingClientRect().height)).toBe(headerHeight)
  await expect(prepare.getByRole('button', { name: '이미 이은 장면 고르기' })).toBeDisabled()
  await venue.selectOption('workbench')
  await expect(headerInstall).toBeVisible()
  await expect(sheet().getByRole('status').filter({ hasText: '기본 배치 · 이번 실행에만' })).toBeVisible()
  await sheet().getByRole('button', { name: '이 배치와 기대 저장', exact: true }).click()
  await expect(sheet().getByRole('status').filter({ hasText: /^저장한 배치$/ })).toBeVisible()
  await expect(sheet().getByRole('note')).toContainText('Godot 연결 전')
  await sheet().getByRole('button', { name: '게임 설정 열기' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).first().click()
  await sheet().getByRole('button', { name: '맵에서 싸워 보기' }).click()
  await expect(sheet().getByRole('note')).toContainText('Godot 연결 전')
  await sheet().getByRole('button', { name: '앱에서 미리 보기' }).click()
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
  await expect(sheet().getByTitle('타격 정지 55ms (프레임이 늘지 않음)')).toBeVisible()
  await sheet().getByRole('button', { name: '번갈아 보기' }).click()
  await expect(sheet().getByRole('button', { name: '번갈아 보기' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '제안 값' }).click()
  await expect(sheet().getByTitle('타격 정지 90ms (프레임이 늘지 않음)')).toBeVisible()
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
  const notice = sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')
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
  await sheet().getByRole('region', { name: '타임라인' }).getByText('스킬 구간', { exact: true }).click()
  await page.keyboard.press('Enter')
  await expect.poll(() => skill().staging).toMatchObject({ hitstop: 90, knockback: 8, shake: 1 })
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toHaveCount(0)
  expect(read<{ adopted: string }>(join(game, 'gym/experiments', experiments()[0], 'experiment.json')).adopted).toBe('a2')
  await sideTab('값')
  await expect(sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })).toHaveValue('90')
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
  // A result arriving while a value is typed keeps the 값 tab and the focus (U3 review rule 2: tabs change only for
  // what the person did). A value edited by hand after the proposal is kept by 확정 (the agent did not change it).
  await sideTab('값')
  const damage = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '피해량' })
  await damage.selectText()
  await damage.pressSequentially('2')
  agentResult(4, (b) => { b.skill.staging.knockback = 6 }, '밀림을 6px로 줄였습니다.')
  await expect(sheet().getByRole('button', { name: '스킬에 반영' })).toBeVisible()
  await expect(sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(damage).toBeFocused()
  await damage.pressSequentially('1')
  await damage.press('Enter')
  await expect.poll(() => skill().damage).toBe(21)
  // A value the agent changed too, edited by hand: before 확정 the side panel's notice names it and the value it
  // becomes, on 값 and over "?" (U2·U3 re-review P1); 확정 then writes the proposal's value (below, 6).
  const knockback = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '밀림 (px)' })
  await knockback.fill('7')
  await knockback.press('Enter')
  await expect.poll(() => skill().staging.knockback).toBe(7)
  const conflict = sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')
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
  await expect(page.getByRole('menuitem')).toHaveText(['삭제', '폴더 열기'])
  await page.keyboard.press('Escape')
})

test('previews an effect before attaching it and moves its position with keys and a drag', async () => {
  await menu('스킬·이펙트').click()
  const card = assetCard('용암 폭발')
  await expect(card.locator('canvas')).toBeVisible()
  await card.click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  const attached = values.getByRole('region', { name: '이펙트 참조' }).getByRole('list')
  const listTop = () => attached.evaluate(list => list.getBoundingClientRect().top - list.parentElement!.getBoundingClientRect().top)
  const before = await listTop()
  await values.getByLabel('추가할 이펙트').selectOption('lava-impact')
  const preview = values.getByRole('group', { name: '고른 이펙트 미리 보기' }).locator('canvas')
  await expect(preview).toBeVisible()
  expect(await listTop()).toBe(before)
  await values.getByRole('button', { name: '이펙트 붙이기' }).click()
  await expect(preview).toHaveCount(0)
  expect(await listTop()).toBe(before)
  const position = values.getByRole('button', { name: '이펙트 위치 미리 보기' })
  await position.press('ArrowRight')
  await expect(values.getByLabel('이펙트 2 위치 옮김 x')).toHaveValue('1')
  await position.scrollIntoViewIfNeeded()
  const box = (await position.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 10)
  await page.mouse.up()
  await expect(values.getByLabel('이펙트 2 위치 옮김 y')).not.toHaveValue('0')
  await values.getByRole('button', { name: '이펙트 빼기' }).click()
})

test('이펙트 원본 보기 opens the effect read-only in a panel over the skill, and the skill stays open', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  const all = values
  // The tab keeps the values used most while a group is open.
  await expect(values.getByRole('spinbutton', { name: '타격 정지 (ms)' })).toBeVisible()
  const before = readFileSync(join(game, 'assets/effects/lava-impact/effect.json'))
  await all.getByRole('region', { name: '이펙트 참조' }).getByRole('button', { name: '이펙트 원본 보기' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 보기 · 용암 접촉 파편' })
  await expect(editor.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  await expect(editor.getByRole('region', { name: '레이어', exact: true })).toContainText('aixel에서 새로 만들어 스킬에서 바꿔 끼우기')
  await expect(editor.getByRole('spinbutton', { name: '수명 (ms)' })).toHaveCount(0)
  // Two stages on screen, the skill's and the panel's 거미와 기사 (V2 re-review): Space on the skill's play button plays
  // that stage only (P2-3), and Space on a timeline frame button moves there as before, the play state kept (P2-2).
  await editor.getByRole('group', { name: '이펙트 보기' }).getByRole('button', { name: '거미와 기사', exact: true }).click()
  const outside = ':not([role="dialog"] *)'
  const skillPlay = sheet().locator(`.fx-play${outside}`)
  const editorPlay = editor.locator('.fx-stage-card .fx-play')
  await expect(editorPlay).toBeVisible()
  if (await skillPlay.getAttribute('aria-label') === '일시정지') await skillPlay.click()
  await expect(skillPlay).not.toHaveAttribute('aria-label', '일시정지')
  await sheet().locator(`[aria-label^="프레임 3로 이동"]${outside}`).focus()
  await page.keyboard.press('Space')
  await expect(sheet().locator(`.fx-readout b${outside}`)).toHaveText('프레임 3')
  await expect(skillPlay).not.toHaveAttribute('aria-label', '일시정지')
  if (await editorPlay.getAttribute('aria-label') === '일시정지') await editorPlay.click()
  const editorBefore = await editorPlay.getAttribute('aria-label')
  await skillPlay.focus()
  await page.keyboard.press('Space')
  await expect(skillPlay).toHaveAttribute('aria-label', '일시정지')
  await expect(editorPlay).toHaveAttribute('aria-label', editorBefore ?? '')
  await skillPlay.click()
  // ←→ and Home follow the same rule: with the focus in no stage the newest (the panel's) moves; from the skill's play
  // button, the skill's.
  const skillFrame = sheet().locator(`.fx-readout b${outside}`)
  const editorFrame = editor.locator('.fx-readout b')
  const skillAt = await skillFrame.textContent()
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await expect(editorFrame).toHaveText('프레임 2')
  await expect(skillFrame).toHaveText(skillAt ?? '')
  await skillPlay.focus()
  await page.keyboard.press('Home')
  await expect(skillFrame).toHaveText('프레임 1')
  await expect(editorFrame).toHaveText('프레임 2')
  await editor.getByRole('button', { name: '이펙트 원본 보기 · 용암 접촉 파편 닫기' }).click()
  await expect(editor).toHaveCount(0)
  expect(readFileSync(join(game, 'assets/effects/lava-impact/effect.json'))).toEqual(before)
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  await expect(values.getByRole('region', { name: '이펙트 참조' })).toHaveCount(0)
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

test('effects: an unused one has no skill view, its bake record shows without a bake button, and deleting one a skill uses is refused (was 이펙트 편집)', async () => {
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
  await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
  await expect(used.getByRole('alert')).toContainText('이 이펙트를 쓰는 스킬이 있어 지울 수 없습니다')
  expect(effectNames()).toContain('용암 접촉 파편')
})

test('로직 검사 asks the agent about a scene; its result is decided in 할 일 and needs a real Godot run first (was 실험 › 새 실험)', async () => {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ wait: join(root, 'release-logic') }]))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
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
function saveLegacySkillRequest(id: string, name: string): void {
  const skill = { ...read<SkillFile>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id, name }
  const effect = read<EffectFile>(join(SOURCE, 'assets/effects/lava-impact/effect.json'))
  const dir = join(game, 'assets/skills', id)
  mkdirSync(dir)
  writeFileSync(join(dir, 'skill.json'), JSON.stringify(skill))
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
  saveLegacySkillRequest('legacy-table', legacy)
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
  await expect(sheet().getByText(/자리 96px · /)).toBeVisible()
  const miss = sweep.getByRole('button', { name: /^거리 0px · HP 30 · 빗나감/ })
  await miss.click()
  await expect(sheet().locator('.fx-miss-tag')).toContainText('반경 48px · 이 자리에서는 빗나감')
  const views = sheet().getByRole('group', { name: '보기' })
  await views.getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(sheet().locator('.sk-range-line')).toHaveText('반경 48px · 이 자리에서는 빗나감 · 피격자 거리 0px', { timeout: 3000 })
  await views.getByRole('button', { name: '앱에서 미리 보기' }).click()
  // 맞음 · 빗나감 go back to the automatic placement.
  await sheet().getByRole('group', { name: '장면' }).getByRole('button', { name: '맞음' }).click()
  await expect(sheet().getByText(/자리 96px/)).toHaveCount(0)

  // A v1 area with repeated hits names its way and says why it cannot move to the new format.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: legacy }).first().click()
  // The legacy warning comes before the request state (U3 review).
  const state = sheet().locator('.screen-head-status')
  await expect(state).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 요청 저장됨 · /)
  // 복제 failing (an old file is not copied) is told above the side panel's tabs, over the help too (U3 review).
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await sheet().getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '복제', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  await expect(sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')).toBeVisible()
  await sideTab('값')
  const way = sheet().getByRole('region', { name: '공격 방식' })
  await expect(way.getByRole('heading', { name: '옛 형식 · 바닥에 깔림' })).toBeVisible()
  // W60h (eb41c158): the card says what saving needs; 「고쳐도 저장되지 않음」 stays in the head line above.
  await expect(way).toContainText('반복 타격(최대 3번, 240ms 간격) · 게임 코드에서 새 형식으로 옮긴 뒤 저장')
  await expect(way.getByRole('button', { name: '새 형식으로 옮기기' })).toHaveCount(0)
  // With no way written, it names the next step: choosing one.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: /방식 없음/ }).first().click()
  await expect(state).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 다음: 공격 방식 고르기/)
  await expect(sheet().getByRole('region', { name: '공격 방식' })).toContainText('공격 방식 고르기 전 · 저장 안 됨')
})

test('S2 review: a side-view area draws its radius on both canvases and refreshes the selected distance', async () => {
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype
    const original = proto.arc
    proto.arc = function (x, y, radius, start, end, counterclockwise) {
      const label = this.canvas.getAttribute('aria-label') ?? ''
      if (label.includes('연출 미리보기')) this.canvas.dataset.drawnRadius = radius.toFixed(2)
      if (label.includes('공격 범위 편집 무대')) {
        const bar = this.canvas.closest('.fx-stage-card')?.querySelector('.fx-stage-bar')
        const scale = Number(bar?.textContent?.match(/([\d.]+)배/)?.[1])
        this.canvas.dataset.drawnRadius = (radius / scale).toFixed(2)
      }
      original.call(this, x, y, radius, start, end, counterclockwise)
    }
    window.addEventListener('wb-test-restore-arc', () => { proto.arc = original }, { once: true })
  })
  try {
    await menu('스킬·이펙트').click()
    await page.getByRole('button', { name: /반경 확인/ }).first().click()
    const views = sheet().getByRole('group', { name: '보기' })
    const stage = sheet().getByRole('img', { name: /연출 미리보기/ })
    await expect(stage).toHaveAttribute('data-drawn-radius', '48.00')
    await views.getByRole('button', { name: '공격 범위', exact: true }).click()
    await expect(sheet().getByRole('img', { name: /공격 범위 편집 무대/ })).toHaveAttribute('data-drawn-radius', '48.00')
    await views.getByRole('button', { name: '앱에서 미리 보기' }).click()
    await underTab('조건 바꿔 돌리기')
    const sweep = sheet().getByRole('region', { name: '조건 바꿔 돌리기' })
    const scene = sheet().getByRole('group', { name: '장면' })
    const notice = sheet().locator('.fx-miss-tag')
    await sweep.getByRole('button', { name: '돌리기' }).click()
    await sweep.getByRole('button', { name: /^거리 32px · HP 30 · 빗나감/ }).click()
    await expect(scene.getByRole('button', { name: '빗나감' })).toHaveAttribute('aria-pressed', 'true')
    await expect(notice).toContainText('반경 48px · 이 자리에서는 빗나감')

    const values = sheet().getByRole('region', { name: '값 직접 고치기' })
    await values.getByRole('button', { name: /^기본/ }).click()
    const radius = values.getByRole('spinbutton', { name: '판정 반경 (px)' })
    await radius.fill('96')
    await radius.press('Enter')
    await expect(notice).toHaveText(/자리 32px · 반경 96px 안의 피격자가 맞음$/)
    await expect(scene.getByRole('button', { name: '맞음' })).toHaveAttribute('aria-pressed', 'true')
    await expect(stage).toHaveAttribute('data-drawn-radius', '96.00')
    await views.getByRole('button', { name: '공격 범위', exact: true }).click()
    await expect(sheet().locator('.sk-range-line')).toHaveText('반경 96px 안의 피격자가 맞음 · 피격자 거리 32px')
    await views.getByRole('button', { name: '앱에서 미리 보기' }).click()
    await underTab('프레임 미터')
    const meter = sheet().getByRole('region', { name: '프레임 미터' })
    await expect(meter).toContainText(/경직 \d+/)

    await radius.fill('48')
    await radius.press('Enter')
    await expect(notice).toContainText('자리 32px')
    await expect(notice).toContainText('반경 48px · 이 자리에서는 빗나감')
    await expect(scene.getByRole('button', { name: '빗나감' })).toHaveAttribute('aria-pressed', 'true')
    await expect(meter).toContainText('맞지 않음')
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('wb-test-restore-arc')))
  }
})

test('S2 review: a new piece follows the selected block scene when the area misses', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /막힘 확인/ }).first().click()
  const scene = sheet().getByRole('group', { name: '장면' })
  await scene.getByRole('button', { name: '막힘' }).click()
  await expect(scene.getByRole('button', { name: '막힘' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet().locator('.fx-miss-tag')).toHaveText('반경 6px · 이 자리에서는 빗나감')
  await sheet().getByRole('combobox', { name: '조각 더하기' }).selectOption('flash')
  const file = join(game, 'assets/skills/radius-block/skill.json')
  await expect.poll(() => read<SkillFile>(file).feedbacks?.at(-1)?.trigger).toEqual({ kind: 'block' })
})

test('S4: 결과 네 개 · 조각 더하기 saves a piece on that result, ←→ moves its delay, a motion event is added from the frame', async () => {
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
  const timeline = sheet().getByRole('region', { name: '타임라인' })
  await timeline.getByRole('combobox', { name: '조각 더하기' }).selectOption('flash')
  await expect.poll(() => file().feedbacks?.map((piece) => `${piece.kind}:${piece.trigger.kind}`)).toEqual(['flash:block'])
  const band = timeline.getByRole('button', { name: /^번쩍임 · 막힘 · 지연 0ms/ })
  await expect(band).toBeVisible()
  await band.press('ArrowRight')
  await expect.poll(() => file().feedbacks?.[0].delayMs).toBe(10)
  // On 맞음 the block piece does not happen, and says so; the lane stays.
  await scene.getByRole('button', { name: '맞음' }).click()
  await expect(timeline.getByText('맞음에선 일어나지 않음')).toBeVisible()
  await timeline.getByRole('combobox', { name: '조각 더하기' }).selectOption('effect')
  await expect.poll(() => file().feedbacks?.map((piece) => `${piece.kind}:${piece.trigger.kind}`)).toEqual(['flash:block', 'effect:hit'])
  // At a short window both actions stay above the frame buttons and can be reached.
  await resize(1280, 760)
  await timeline.getByRole('button', { name: /^\+ 동작 사건/ }).click()
  const adding = page.getByRole('dialog', { name: '동작 사건 더하기' })
  await expect(adding.getByRole('button', { name: '더하기' })).toBeDisabled()
  const actionsInReach = () => adding.getByRole('button', { name: /^(더하기|그만두기)$/ }).evaluateAll((buttons) =>
    buttons.length === 2 && buttons.every((button) => {
      const rect = button.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= innerHeight &&
        button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }))
  await expect.soft.poll(actionsInReach, { timeout: 1500 }).toBe(true)
  const currentFrame = timeline.locator('.fx-frame[aria-current=true]')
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
  await timeline.getByRole('button', { name: /^\+ 동작 사건/ }).click()
  await expect(adding).toBeVisible()
  await timeline.getByText('스킬 구간', { exact: true }).click()
  await expect(adding).toHaveCount(0)
  expect(file().motionEvents).toBeUndefined()
  await timeline.getByRole('button', { name: /^프레임 1로 이동/ }).click({ button: 'right' })
  await adding.getByRole('radio', { name: '발이 바닥에 닿음' }).click()
  await adding.getByRole('button', { name: '더하기' }).click()
  await expect.poll(() => file().motionEvents).toEqual([{ id: 'foot_down', frame: 0 }])
  await expect(timeline.getByRole('button', { name: /^동작 사건 발이 바닥에 닿음 · 1번 그림 · 연출 없음/ })).toBeVisible()
  // 직접 이름: the visible name is kept, the code name is made from it.
  await timeline.getByRole('button', { name: /^\+ 동작 사건/ }).click()
  await expect(adding.getByRole('radio', { name: /발이 바닥에 닿음 · 이미 있음/ })).toBeDisabled()
  await adding.getByRole('radio', { name: '직접 이름' }).click()
  await adding.getByLabel('보이는 이름').fill('꼬리 휘두름')
  await expect(adding).toContainText('kkori_hwidureum')
  // While typing in the window, a press outside does not close it.
  await timeline.getByText('스킬 구간', { exact: true }).click()
  await expect(adding).toBeVisible()
  await adding.getByRole('button', { name: '더하기' }).click()
  await expect.poll(() => file().motionEvents?.[1]).toMatchObject({ id: 'kkori_hwidureum', name: '꼬리 휘두름' })
  // The picked event's values sit at the top of the side panel's 값 tab (U3 fix: picking never moves the stage), with 이 순간에 연출 붙이기.
  const values = sheet().getByLabel('고른 것의 값')
  await expect(values).toContainText('동작 사건 · 꼬리 휘두름')
  await expect(values).toBeInViewport()
  await values.getByRole('group', { name: '이 순간에 연출 붙이기' }).getByRole('button', { name: '+ 흔들림' }).click()
  await expect.poll(() => file().feedbacks?.at(-1)?.trigger).toEqual({ kind: 'motion', id: 'kkori_hwidureum' })
  await expect(timeline.getByRole('button', { name: /^동작 사건 꼬리 휘두름 · \d+번 그림 · 붙은 연출 1개/ })).toBeVisible()
  // 기본 연출 lanes go to their value on the right.
  await timeline.getByRole('button', { name: '타격 정지 · 기본', exact: true }).click()
  await expect(sheet().getByRole('region', { name: '값 직접 고치기' }).getByLabel('타격 정지 (ms)')).toBeFocused()
  // A value only in 모든 값 opens that panel and takes the focus there (WP-3.2: no DOM search, the field owner focuses it).
  await timeline.getByRole('button', { name: '피격 번쩍임 · 기본', exact: true }).click()
  await expect(page.getByLabel('피격 번쩍임 값 (ms)', { exact: true })).toBeFocused()
  await timeline.getByRole('button', { name: '합성 타격음 · 기본', exact: true }).click()
  await expect(page.getByLabel('합성 타격음', { exact: true })).toBeFocused()
  await underTab('타임라인')
  // With "?" open a 기본 연출 lane still takes you to its value: the help closes (U3 review rule 3).
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await timeline.getByRole('button', { name: '타격 정지 · 기본', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  await expect(sheet().getByRole('region', { name: '값 직접 고치기' }).getByLabel('타격 정지 (ms)')).toBeFocused()

  // Many pieces at 1100×800 (U3 review rule 1): the timeline scrolls inside its own tab, every lane and the picked
  // piece's values in reach, and the stage keeps its size whichever tab is under it.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
  const adds = (file().feedbacks ?? []).length
  for (let i = 0; i < 20; i++) await timeline.getByRole('combobox', { name: '조각 더하기' }).selectOption('shake')
  await expect.poll(() => file().feedbacks?.length ?? 0).toBe(adds + 20)
  const stageBox = sheet().locator('.fx-stage-fill .fx-stage')
  const height = async (): Promise<number> => Math.round((await stageBox.boundingBox())?.height ?? 0)
  const before = await height()
  expect(before).toBeGreaterThan(150)
  const ruler = timeline.locator('.fx-lane-ruler')
  await ruler.scrollIntoViewIfNeeded()
  await expect(ruler).toBeInViewport()
  const last = timeline.getByRole('button', { name: /^흔들림 · .* · 지연 \d+ms/ }).last()
  await last.scrollIntoViewIfNeeded()
  await last.click()
  await expect(sheet().getByLabel('고른 것의 값', { exact: true })).toBeVisible()
  expect(await height()).toBe(before)
  for (const name of ['프레임 미터', '조건 바꿔 돌리기', '타임라인']) {
    await underTab(name)
    expect(await height()).toBe(before)
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
  const piece = file().feedbacks?.find((item) => item.kind === 'effect')
  if (!piece) throw new Error('Missing timeline effect')
  const pieceName = read<EffectFile>(join(game, 'assets/effects', piece.effect, 'effect.json')).name
  const effects = `2개 · 용암 접촉 파편, ${pieceName}`
  await expect(sheet().locator('.screen-head-status')).toContainText(`이펙트 ${effects}`)
  await sideTab('값')
  await expect(sheet().getByRole('button', { name: /^붙인 이펙트/ })).toContainText(effects)
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await expect(card.getByTitle(`이펙트 ${effects}`, { exact: true })).toHaveText('이펙트 2개')
  const views = page.getByRole('group', { name: '에셋 표시 방식' })
  await views.getByRole('button', { name: '목록', exact: true }).click()
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: '용암 폭발', exact: true }) })
  await expect(row.getByRole('cell').last()).toHaveText(effects)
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

test('re-review: the next change is read at 1100; a pick shows its values over the help and from another tab; the reason Godot is off is never cut', async () => {
  const legacy = '옛 스킬 · Godot 안내'
  saveLegacySkillRequest('legacy-godot-notice', legacy)
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const timeline = sheet().getByRole('region', { name: '타임라인' })
  await timeline.getByRole('combobox', { name: '조각 더하기' }).selectOption('shake')
  await resize(1100, 800)
  const doing = sheet().getByRole('group', { name: '선택한 프레임' })
  const next = doing.getByText(/^다음 변화 /)
  await expect(next).toBeVisible()
  expect(await next.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const before = await next.textContent()
  await sheet().getByRole('button', { name: '다음 프레임' }).click()
  await expect(next).not.toHaveText(before ?? '')
  // A first line too long for its place ends in "…"; it takes the focus and is named by its whole words.
  const now = doing.locator('p').first()
  expect(await now.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await expect(now).toHaveAttribute('tabindex', '0')
  expect(await now.getAttribute('aria-label')).toBe(await now.textContent())

  // A piece picked with "?" open shows its values (the help closes); picked again from 에이전트, 값 comes back.
  const piece = timeline.getByRole('button', { name: /^흔들림 · .* · 지연 \d+ms/ }).first()
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await piece.click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toHaveCount(0)
  await expect(sheet().getByLabel('고른 것의 값', { exact: true })).toBeVisible()
  await sideTab('에이전트')
  await piece.click()
  await expect(sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet().getByLabel('고른 것의 값', { exact: true })).toBeVisible()

  // Rule 5: the reason Godot is off comes before the summary, whole inside the line, also for 옛 형식 with a request.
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
  await expect(sheet().locator('.screen-head-status')).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 요청 저장됨/)
  await reasonFits()
  await resize(1440, 960)
})

test('re-review: a request list read late leaves the 값 tab, the focus and the number being typed', async () => {
  const legacy = '옛 스킬 · 요청 목록'
  saveLegacySkillRequest('legacy-late-request', legacy)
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
  // With its saved request, the sheet would open on 에이전트 if the list arrived first.
  await page.getByRole('button', { name: legacy }).first().click()
  const hitstop = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })
  await hitstop.selectText()
  await hitstop.pressSequentially('7')
  // Something else is used before the list arrives (the stage's 다음 프레임): what was done in the panel still counts.
  await sheet().getByRole('button', { name: '다음 프레임' }).click()
  await expect(hitstop).not.toBeFocused()
  await releaseList()
  await expect(sheet().locator('.screen-head-status')).toContainText('요청 저장됨')
  await expect(sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(hitstop).toHaveValue('7')
  await hitstop.click()
  await hitstop.press('End')
  await hitstop.pressSequentially('7')
  await expect(hitstop).toHaveValue('77')
  // Opened again, only scrolled with the wheel (no press, no focus) before the list arrives: 값 stays too.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await app.evaluate(() => { const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }; g.__wbHolding = true; g.__wbWaiting = [] })
  await page.getByRole('button', { name: legacy }).first().click()
  const body = sheet().getByRole('complementary', { name: '옆 패널' }).locator('.side-panel-body').first()
  await expect(body).toBeVisible()
  // The panel counts a wheel event as use even when there is no overflow.
  await body.evaluate(el => {
    el.addEventListener('wheel', () => el.setAttribute('data-test-wheel', 'received'), { once: true })
  })
  const at = (await body.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.wheel(0, 300)
  await expect(body).toHaveAttribute('data-test-wheel', 'received')
  expect(await page.evaluate(() => document.activeElement?.closest('.side-panel') ?? null)).toBeNull()
  await releaseList()
  await expect(sheet().locator('.screen-head-status')).toContainText('요청 저장됨')
  await expect(sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '앱에서 미리 보기' }).click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  await sheet().getByRole('button', { name: 'Godot로 검사' }).click()
  await expect(sheet().getByRole('status').filter({ hasText: '기본 장면에서 통과' })).toBeVisible()
  await resize(1280, 760)
  const replay = sheet().getByRole('region', { name: '스킬 판정 재생' })
  const hit = replay.locator('.combat-event-strip').getByRole('button', { name: /맞음/ }).first()
  await hit.click()
  const common = sheet().locator('details.combat-common').filter({ hasText: '공통 전투 규칙' })
  await common.locator('summary').click()
  await expect.soft(sheet().getByRole('region', { name: '값 직접 고치기' })).toBeHidden({ timeout: 1500 })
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
  const notice = sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')
  const hitstop = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })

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
  await onTop(sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }))
  await sideTab('값')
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
  await hitstop.fill('130')
  await hitstop.press('Enter')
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
  await hitstop.fill('160')
  await hitstop.press('Enter')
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
  const damage = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '피해량' })
  await damage.fill('9')
  await damage.press('Enter')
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
  await expect(line).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 내 차례 · 다음: 스킬에 반영 · /)
  const next = sheet().locator('.screen-head-next')
  const [r, l] = await Promise.all([next.boundingBox(), line.boundingBox()])
  expect(r!.x + r!.width).toBeLessThanOrEqual(l!.x + l!.width + 0.5)
  // The off 보조 버튼's reason is in "?" (and its title), not on the line.
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('Godot 실행 파일 없으면 게임 설정에서 정하기')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await resize(1440, 960)
})

test('새 스킬의 처음 열리는 시험 배치는 네 공격 방식의 판정을 보여 준다', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 스킬', exact: true }).click()
  const form = page.getByRole('main', { name: '새 스킬' })
  const stage = form.getByRole('region', { name: '처음 열리는 시험 배치' })
  await form.getByLabel('새 스킬 캐릭터').selectOption('lava_shaman')
  await expect(stage.locator('canvas')).toBeVisible()
  const motion = form.getByLabel('새 스킬 동작')
  await expect(motion.locator('option[value="attack"]')).toHaveText(/^공격 · /)
  await expect(motion.locator('option[value="idle"]')).toHaveText(/^대기 · /)
  const fixed = [form.getByLabel('새 스킬 캐릭터'), motion, form.getByLabel('새 스킬 이름'), stage]
  const positions = await Promise.all(fixed.map((element) => element.boundingBox()))
  expect(positions.every(Boolean)).toBe(true)
  for (const [way, caption, shape] of [
    ['직접 때림', '1 피격자 · 범위 안 · 2 피격자 · 범위 밖', '.pa-attack-box'],
    ['돌진해서 때림', '1 피격자 · 돌진 끝 안 · 2 피격자 · 바로 밖', '.pa-dash'],
    ['날려서 맞힘', '1 피격자 · 벽 뒤', '.pa-wall'],
    ['바닥에 깔림', '1 피격자 · 범위 안 · 2 피격자 · 범위 밖', '.pa-area']
  ]) {
    const option = form.getByRole('radio', { name: new RegExp(way) })
    const mark = option.getByText('· 고름')
    await expect(mark).toBeHidden()
    const optionBox = await option.boundingBox()
    expect(optionBox!.height).toBeGreaterThanOrEqual(36)
    await option.click()
    await expect(option).toBeChecked()
    await expect(mark).toBeVisible()
    expect(await option.boundingBox()).toEqual(optionBox)
    await expect(stage.locator('.pa-trial-caption')).toContainText(caption)
    expect(await Promise.all(fixed.map((element) => element.boundingBox()))).toEqual(positions)
    await expect(stage.locator(shape)).toHaveCount(1)
    expect(await stage.locator(shape).evaluate((element) => (element as SVGGeometryElement).getTotalLength())).toBeGreaterThan(0)
    await expect(stage.locator('svg image')).toHaveCount(2)
    await expect(stage.locator('.pa-target-boxes')).toHaveCount(way === '날려서 맞힘' ? 1 : 2)
    await expect(stage.locator('svg text')).toHaveCount(0)
  }
  await form.getByRole('button', { name: '그만두기' }).click()
})

test('saves delivery settings when creating and editing skills', async () => {
  await menu('스킬·이펙트').click()
  const skills = join(game, 'assets/skills')
  const updateNumber = async (scope: Locator, name: string, value: string): Promise<void> => {
    const field = scope.getByRole('spinbutton', { name, exact: true })
    await field.fill(value)
    await field.press('Enter')
  }
  for (const [kind, way, label, initial, edited, expected] of [
    ['projectile', '날려서 맞힘', '투사체 속도 (px/s)', '225', '310', { delivery: { kind: 'projectile', speed: 310, pierce: false, radius: 21 } }],
    ['area', '바닥에 깔림', '범위 유지 시간 (ms)', '720', '940', { delivery: { kind: 'area', lifetimeMs: 940, radius: 55 } }],
    ['dash', '돌진해서 때림', '돌진 거리 (px)', '62', '85', { delivery: { kind: 'dash' }, dashDistance: 85 }]
  ] as const) {
    await page.getByRole('button', { name: '새 스킬', exact: true }).click()
    const form = page.getByRole('main', { name: '새 스킬' })
    const name = `공격 방식 시험 ${kind}`
    await form.getByRole('radio', { name: new RegExp(way) }).click()
    await form.getByLabel('새 스킬 캐릭터').selectOption('lava_shaman')
    await updateNumber(form, label, initial)
    const radius = kind === 'projectile' ? ['14', '21'] : kind === 'area' ? ['40', '55'] : null
    if (radius) await updateNumber(form, '판정 반경 (px)', radius[0])
    if (kind === 'projectile') await form.getByRole('checkbox', { name: '투사체 관통' }).check()
    await form.getByLabel('새 스킬 이름').fill(name)
    await form.getByRole('button', { name: '스킬 만들기', exact: true }).click()
    await expect(sheet().getByRole('heading', { level: 1, name })).toBeVisible()
    const file = readdirSync(skills).map((id) => join(skills, id, 'skill.json')).find((path) => read<SkillFile>(path).name === name)
    if (!file) throw new Error(`Missing saved skill: ${name}`)
    expect(read<SkillFile>(file).combat).toMatchObject(kind === 'dash' ? { delivery: { kind }, dashDistance: 62 }
      : { delivery: kind === 'projectile' ? { kind, speed: 225, pierce: true, radius: 14 } : { kind, lifetimeMs: 720, radius: 40 } })
    await sideTab('값')
    const values = sheet().getByRole('region', { name: '값 직접 고치기' })
    await values.getByRole('button', { name: /^기본/ }).click()
    await expect(values.getByRole('spinbutton', { name: label, exact: true })).toHaveValue(initial)
    await updateNumber(values, label, edited)
    if (radius) {
      await expect(values.getByRole('spinbutton', { name: '판정 반경 (px)' })).toHaveValue(radius[0])
      await updateNumber(values, '판정 반경 (px)', radius[1])
    }
    if (kind === 'projectile') await values.getByRole('checkbox', { name: '투사체 관통' }).uncheck()
    await expect.poll(() => read<SkillFile>(file).combat).toMatchObject(expected)
    const bodySummary = '1개 · 용암 접촉 파편'
    if (kind === 'projectile') {
      await expect(sheet().locator('.screen-head-status')).toContainText('이펙트 0개')
      await values.getByRole('button', { name: /^발동/ }).click()
      await values.getByLabel('날아가는 그림').selectOption('lava-impact')
      await expect.poll(() => read<SkillFile>(file).combat?.delivery).toMatchObject({ bodyEffect: 'lava-impact' })
      await expect(sheet().locator('.screen-head-status')).toContainText(`이펙트 ${bodySummary}`)
      await expect(values.getByRole('button', { name: /^붙인 이펙트/ })).toContainText(bodySummary)
    }
    if (kind === 'area') {
      await values.getByLabel('스킬 공격 방식').selectOption('projectile')
      await expect.poll(() => read<SkillFile>(file).combat?.delivery).toEqual({
        kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: false
      })
    }
    if (kind === 'dash') {
      await updateNumber(values, label, '0')
      await expect.poll(() => read<SkillFile>(file).combat?.dashDistance).toBe(1)
      await updateNumber(values, label, '85')
      await expect.poll(() => read<SkillFile>(file).combat?.dashDistance).toBe(85)
      await values.getByRole('button', { name: /^기본/ }).click()
      await values.getByRole('button', { name: /^이동과 피격/ }).click()
      await updateNumber(values.getByRole('region', { name: '이동과 피격' }), label, '0')
      await expect.poll(() => read<SkillFile>(file).combat?.dashDistance).toBe(1)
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
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 공격 방식').selectOption('melee')
  await expect.poll(() => read<SkillFile>(file).combat?.delivery).toEqual({ kind: 'melee' })
  await expect(sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')).toContainText('실험 뒤 공격 방식이 바뀜')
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
  const selected = path.id + ':' + path.revision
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
  const guide = sheet().locator('.tr-path-guide')
  const guideChoice = guide.getByLabel('참고 경로 판')
  const stage = sheet().getByRole('region', { name: '무대', exact: true })
  const meaningLine = stage.getByText('미리 보기 참고선 · ' + meaning, { exact: true })
  const frame = (n: number) => sheet().getByRole('button', { name: new RegExp(`^프레임 ${n}로 이동`) })
  const stagePixels = () => stage.locator('canvas').evaluate((image: HTMLCanvasElement) => image.toDataURL())
  const afterPaint = () => page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  await expect(stage.locator('canvas')).toBeVisible()
  await frame(2).click()
  await expect(frame(2)).toHaveAttribute('aria-current', 'true')
  await afterPaint()
  const originalStage = await stagePixels()

  await guide.locator('summary').click()
  await expect(guideChoice.getByRole('option', { name: '시험 반달 · 1판' })).toHaveCount(1)
  await guideChoice.selectOption(selected)
  const startFrame = guide.getByLabel('참고선 시작 프레임')
  const save = guide.getByRole('button', { name: '참고선 저장' })
  await expect(guide.getByLabel('대상 키 (px)')).toHaveAccessibleDescription('대상 키를 읽지 못했습니다. 키를 직접 입력하세요.')
  await expect(save).toBeDisabled()
  await guide.getByLabel('대상 키 (px)').fill('2')
  await expect(guide.getByText(/적용 배율 0.50배/)).toBeVisible()
  await startFrame.selectOption({ index: await startFrame.locator('option').count() - 1 })
  await expect(sheet().getByText(/동작 끝에서 [1-9]\d*ms 잘림/)).toBeVisible()
  await startFrame.selectOption('1')
  await guide.getByLabel('위치 x (px)').fill('40')
  await save.click()
  await expect(save).toBeDisabled()
  await expect(guide.getByText('참고선 저장함')).toBeVisible()
  const linkFile = join(game, 'art/make/.paths/.skill-links/lava-burst.json')
  expect(read<SkillPathLink>(linkFile)).toMatchObject({ path, sha256: source.sha256, startFrame: 1, placement: { targetHeightPx: 2 } })
  await expect(meaningLine).toBeVisible()
  await expect.poll(stagePixels).not.toBe(originalStage)
  await expect.poll(() => stage.locator('canvas').evaluate((image: HTMLCanvasElement) => {
    const { data } = image.getContext('2d')!.getImageData(0, 0, image.width, image.height)
    const scale = image.width / Number(image.dataset.worldWidth)
    let leftmost = Infinity
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 118 && data[i + 1] === 227 && data[i + 2] === 255)
        leftmost = Math.min(leftmost, (i / 4 % image.width) / scale)
    }
    // The actor's feet are at most x=99 even after the lunge. The guide sits ahead of them.
    return Number.isFinite(leftmost) && leftmost > 99
  })).toBe(true)
  const guideStart = await stagePixels()
  await frame(4).click()
  await expect.poll(stagePixels).not.toBe(guideStart)
  await frame(2).click()
  await expect.poll(stagePixels).toBe(guideStart)
  const toggle = guide.getByLabel('미리 보기 참고선 표시')
  await toggle.uncheck()
  await expect(meaningLine).toHaveCount(0)
  await expect.poll(stagePixels).toBe(originalStage)
  await toggle.check()

  // A second revision sent later is offered too; the saved guide stays on the first.
  writePathFixture(game, { ...path, name: '바꾼 반달', revision: 2 })
  await menu('스킬·이펙트').click()
  await assetCard('용암 폭발').click()
  await guide.locator('summary').click()
  await expect(guideChoice.getByRole('option', { name: '바꾼 반달 · 2판' })).toHaveCount(1)
  await expect(guideChoice).toHaveValue(selected)
  expect(read<TimedPath>(file)).toEqual(path)

  writeFileSync(file, JSON.stringify({ ...path, name: '외부 변경' }))
  await expect(guide.getByText('원본 없음 · 저장된 사본')).toBeVisible()
  await expect(guideChoice.locator('option:checked')).toHaveText('시험 반달 · 1판')
  rmSync(file)
  await menu('스킬·이펙트').click()
  await assetCard('용암 폭발').click()
  await expect(meaningLine).toBeVisible()
  await guide.locator('summary').click()
  await expect(guide.getByText('원본 없음 · 저장된 사본')).toBeVisible()
  await expect(guideChoice).toHaveValue(selected)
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
  const manifest = join(hero, 'asset.json')
  writeJson(manifest, { version: 1, kind: 'character', displayName: '무기 끝 시험', swapWeapon: true, motions: {
    attack: { frameWidth: 7, frameHeight: 8, frameCount: 6, durations: [40, 50, 60, 70, 80, 90], hand, hurtboxes }
  } })
  const animation = new PNG({ width: 42, height: 8 })
  animation.data.fill(255)
  writeFileSync(join(hero, 'attack.png'), PNG.sync.write(animation))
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
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  const frames = sheet().getByRole('group', { name: '컷' })
  const range = sheet().getByRole('img', { name: /공격 범위 편집 무대/ })
  const hasWeapon = () => range.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((red, i) => i % 4 === 0 && red === 0 && pixels[i + 1] === 252 && pixels[i + 2] === 213 && pixels[i + 3] === 255)
  })
  await frames.getByRole('button', { name: /^2번/ }).click()
  await expect.poll(hasWeapon).toBe(true)
  await frames.getByRole('button', { name: /^1번/ }).click()
  await expect.poll(hasWeapon).toBe(false)
  await frames.getByRole('button', { name: /^2번/ }).click()
  const proposePart = sheet().getByRole('button', { name: '부위에서 제안', exact: true })
  const proposeWeapon = sheet().getByRole('button', { name: '무기에서 제안', exact: true })
  const reason = '판정 구간 밖 · 상자가 있는 프레임까지 늘리기'
  await sheet().getByRole('button', { name: '끄기', exact: true }).click()
  await expect(sheet().getByText('저장 못 함 · 판정 구간 밖 상자', { exact: true })).toBeVisible()
  await expect(proposePart).toBeDisabled({ timeout: 4000 })
  await expect(proposeWeapon).toBeDisabled()
  await expect(proposePart).toHaveAccessibleDescription(reason)
  await expect(proposeWeapon).toHaveAccessibleDescription(reason)
  await expect(sheet().getByText(reason, { exact: true })).toBeVisible()
  await sheet().getByRole('button', { name: '켜기', exact: true }).click()
  await expect(sheet().getByText(reason, { exact: true })).toBeHidden()
  await expect(proposePart).toBeEnabled()
  await expect(proposeWeapon).toBeEnabled()
  await proposeWeapon.click()
  await expect(sheet().getByRole('heading', { name: '바뀐 곳 · 무기에서 제안' })).toBeVisible()
  await sheet().getByRole('button', { name: '제안 받기' }).click()
  await expect.poll(() => read<SkillFile>(skillFile).hitboxes?.map(({ from, to, box }) => ({ from, to, box }))).toEqual([
    { from: 1, to: 1, box: { x: 0, y: -3, width: 5, height: 3 } },
    { from: 2, to: 2, box: { x: 0, y: -10, width: 2, height: 7 } },
    { from: 4, to: 4, box: { x: 2, y: -7, width: 7, height: 3 } }
  ])
  expect(read<SkillFile>(skillFile).anchors).toEqual(anchors)
  expect(read<{ motions: { attack: { hurtboxes: unknown } } }>(manifest).motions.attack.hurtboxes).toEqual(hurtboxes)
})

test('W56c: the preview and 공격 범위 draw the target at its game scale and keep the stage inside its box', async () => {
  const bat = join(game, 'assets/characters/bat_cave/asset.json')
  writeFileSync(bat, JSON.stringify({ ...read<object>(bat), gameScale: 0.5 }))
  await menu('할 일').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await sheet().getByRole('combobox', { name: '피격자' }).selectOption('bat_cave')
  const card = sheet().locator('.fx-stage-card').first()
  await expect(card.locator('.fx-cast')).toContainText(/피격자 \S+ .* · 게임 배율 0\.5배/)
  await expect(card.locator('.fx-cast')).not.toContainText(/공격자 \S+ [^→]*게임 배율/)
  await expect(card.locator('.fx-stage-bar')).toContainText(/화면 [\d.]+배/)
  const fits = async (): Promise<boolean> => card.locator('.fx-stage').evaluate((stage) => {
    const canvas = stage.querySelector('canvas')
    return !!canvas && canvas.getBoundingClientRect().width <= stage.getBoundingClientRect().width + 0.5
  })
  expect(await fits()).toBe(true)
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(sheet().locator('.fx-stage-bar').first()).toContainText(/화면 [\d.]+배/)
  expect(await fits()).toBe(true)
})

test('W56c review 1: an attack box behind a scaled-down attacker stays on the 공격 범위 stage', async () => {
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
  // The white attack box outlines the stage draws, as screen x (canvas css pixels).
  await page.evaluate(() => {
    const original = CanvasRenderingContext2D.prototype.strokeRect
    CanvasRenderingContext2D.prototype.strokeRect = function (x, y, width, height) {
      if (this.canvas.getAttribute('aria-label')?.startsWith('공격 범위 편집 무대') && this.strokeStyle === '#ffffff') {
        this.canvas.dataset.attackLeft = String(x)
        this.canvas.dataset.attackRight = String(x + width)
      }
      original.call(this, x, y, width, height)
    }
  })
  await menu('스킬·이펙트').click()
  await assetCard('뒤 베기').click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  await sheet().getByRole('group', { name: '컷' }).getByRole('button', { name: /^2번/ }).click()
  const range = sheet().getByRole('img', { name: /공격 범위 편집 무대/ })
  await expect.poll(() => range.evaluate((canvas: HTMLCanvasElement) => canvas.dataset.attackLeft ?? null)).not.toBeNull()
  const drawn = await range.evaluate((canvas: HTMLCanvasElement) => ({
    left: Number(canvas.dataset.attackLeft), right: Number(canvas.dataset.attackRight), width: canvas.getBoundingClientRect().width
  }))
  expect(drawn.left).toBeGreaterThanOrEqual(0)
  expect(drawn.right).toBeLessThanOrEqual(drawn.width)
})
