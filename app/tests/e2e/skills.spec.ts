import { effectDefinition, effectLayers, newSkill, parseEffect, skillDefinition, skillEffectIds, withDelivery, withEffectLayers, type EffectFile, type SkillFile } from '../../src/shared/playAssets'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { parsePath, type SkillPathLink, type TimedPath } from '../../src/shared/paths'
import { WEAPON_POSES, WEAPON_POSE_ANGLES, type MotionHand } from '../../src/shared/weapon'
import type { EffectBakeRecord } from '../../src/shared/effectBake'
import type { AppConfig } from '../../src/shared/types'
import { DEFAULT_SCENE, type CombatScene } from '../../src/shared/combat'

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

const menu = (name: string): Locator => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
// 2026-11-25 (ux-redesign U3): 스킬 한 장 is a review screen — 화면 머리, the stage and the side panel with 값 · 공격 범위 ·
// 에이전트 tabs (Skill-Sheet.dc.html); 할 일 keeps its decision layout (a main named 스킬 화면).
const sheet = (): Locator => page.getByRole('region', { name: '스킬 화면' })
const assetCard = (name: string): Locator => page.locator('.al-card')
  .filter({ has: page.locator('.al-name').and(page.getByText(name, { exact: true })) })
const sideTab = (name: string): Promise<void> => sheet().getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
const underTab = (name: string): Promise<void> => sheet().getByRole('group', { name: '무대 아래 탭' }).getByRole('button', { name, exact: true }).click()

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
  await expect(state).toHaveText(/판정 \d+~\d+번 · 맞는 프레임 \d+ · 피해 \d+ · 다음 공격까지 [\d.~]+초 · 이펙트 1개 · 용암 접촉 파편$/)
  // Without Godot the off 주 버튼 says on the state line what turns it on, before the summary (rule 5).
  await expect(state).toHaveText(/^저장됨 · 다음: 게임 설정에서 Godot 실행 파일 정하기 · 판정 /)
  // S3: the frame meter under the stage (its tab).
  await underTab('프레임 미터')
  await expect(sheet().getByRole('region', { name: '프레임 미터' })).toContainText('다음 공격까지')
  await underTab('타임라인')
  // S2: the 공격 범위 view; an area skill has no boxes and says so in the view and the card.
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  await expect(sheet().getByRole('img', { name: /공격 범위 편집 무대/ })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '공격 물체' })).toContainText('공격 물체의 원으로 맞힙니다')
  await expect(sheet().locator('.sk-range-line')).toHaveText(/^반경 48px 안의 피격자가 맞음 · 피격자 거리 \d+px$/)
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '앱에서 미리 보기' }).click()
  await expect(sheet().getByRole('button', { name: '에이전트 제안' })).toBeDisabled()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  await expect(sheet().locator('.fx-miss-tag')).toHaveText('반경 48px 안의 피격자가 맞음')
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
  await expect(values.getByRole('status')).toHaveText('저장됨')

  // A value with a problem waits, and says so; fixing it saves.
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 이름').fill('')
  await expect(values.getByRole('status')).toHaveText(/저장 안 됨 · 문제 \d+개/)
  await values.getByLabel('스킬 이름').fill('용암 폭발')
  await expect(values.getByRole('status')).toHaveText('저장됨')
  // 2026-11-25 (Skill-Values.dc.html): 모든 값 opens its groups in place; the group's head says it is open and folds it.
  await expect(values.getByRole('button', { name: /^기본/ })).toHaveAttribute('aria-expanded', 'true')
  await values.getByRole('button', { name: /^기본/ }).click()
  await expect(values.getByRole('button', { name: /^기본/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(values.getByLabel('스킬 이름')).toHaveCount(0)
  expect(skill().name).toBe('용암 폭발')

  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사' }).click()
  // The screen's one white button runs the check; without Godot it stays off.
  await expect(sheet().getByRole('button', { name: 'Godot로 검사' })).toBeDisabled()
  const venue = sheet().getByLabel('실행할 곳')
  const headerInstall = sheet().locator('.screen-head').getByRole('button', { name: '앱의 애드온 넣기' })
  await expect(headerInstall).toBeVisible()
  await venue.selectOption('game')
  const prepare = sheet().getByRole('region', { name: '내 게임 검사 준비' })
  await expect(prepare).toContainText('실행 애드온')
  await expect(prepare).toContainText('게임 코드')
  await expect(prepare).toContainText('이 스킬로 내 게임에서 검사 1건이 통과하면 연결됨으로 표시합니다.')
  await expect(prepare.getByRole('button', { name: '실행 애드온 넣기' })).toBeEnabled()
  await expect(headerInstall).toHaveCount(0)
  await expect(prepare.getByRole('button', { name: '이미 이은 장면 고르기' })).toBeDisabled()
  await venue.selectOption('workbench')
  await expect(headerInstall).toBeVisible()
  await expect(sheet().getByRole('status').filter({ hasText: '기본 배치 · 이번 실행에만' })).toBeVisible()
  await sheet().getByRole('button', { name: '이 배치와 기대 저장', exact: true }).click()
  await expect(sheet().getByRole('status').filter({ hasText: /^저장한 배치$/ })).toBeVisible()
  await expect(sheet().getByRole('note')).toContainText('Godot이 연결되지 않아')
  await sheet().getByRole('button', { name: '게임 설정 열기' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).first().click()
  await sheet().getByRole('button', { name: '맵에서 싸워 보기' }).click()
  await expect(sheet().getByRole('note')).toContainText('Godot이 연결되지 않아')
  await sheet().getByRole('button', { name: '앱에서 미리 보기' }).click()
})

test('에이전트와 다듬기: request → the agent starts by itself → compare → 다시 요청 builds on the proposal → 확정 writes the skill', async () => {
  await sideTab('에이전트')
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await request(refine, '에이전트에게 부탁할 것', '맞는 순간이 가볍다. 묵직하게.', 1)
  await expect(sheet().getByRole('status').filter({ hasText: '에이전트 작업 중' })).toBeVisible()
  await expect(refine.getByRole('button', { name: '다시 요청' })).toBeDisabled()

  agentResult(1, (b) => { b.skill.staging.hitstop = 90; b.skill.staging.knockback = 8; b.skill.staging.shake = 3 }, '타격 정지를 늘리고 밀림을 두 배로 했습니다.')
  await expect(sheet().getByRole('button', { name: '이 값으로 확정' })).toBeVisible()
  await expect(sheet().locator('.screen-head-status')).toContainText('내 차례')
  const changes = sheet().getByRole('region', { name: '바뀐 곳' })
  await expect(changes.getByRole('heading')).toHaveText('바뀐 곳 3개')
  await expect(changes).toContainText('타격 정지 55→90ms')
  await expect(sheet().getByRole('button', { name: '에이전트 제안' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '지금 값' }).click()
  await expect(sheet().getByTitle('타격 정지 55ms (프레임이 늘지 않음)')).toBeVisible()
  await sheet().getByRole('button', { name: '번갈아 보기' }).click()
  await expect(sheet().getByRole('button', { name: '번갈아 보기' })).toHaveAttribute('aria-pressed', 'true')
  await sheet().getByRole('button', { name: '에이전트 제안' }).click()
  await expect(sheet().getByTitle('타격 정지 90ms (프레임이 늘지 않음)')).toBeVisible()
  expect(skill().staging.hitstop).toBe(55)

  await request(refine, '더 고칠 점이 있다면', '흔들림은 원래대로', 2)
  expect(read<{ base: string; staging: { bundle: Bundle } }>(join(attemptDir(2), 'input.json'))).toMatchObject({ base: 'a1', staging: { bundle: { skill: { staging: { hitstop: 90 } } } } })
  await expect(refine.getByRole('list', { name: '요청과 결과' }).getByRole('listitem')).toHaveCount(2)
  agentResult(2, (b) => { b.skill.staging.shake = 1 }, '흔들림을 원래대로 돌렸습니다.')
  // 2026-11-25 (U3 lead decision): while a proposal waits, 이 값으로 확정 is the screen's white button and Godot로 검사 an
  // outlined one. With "?" open, Enter and R decide nothing; closed, Enter confirms.
  const confirm = sheet().getByRole('button', { name: '이 값으로 확정' })
  await expect(confirm).toHaveClass(/btn-primary/)
  await expect(sheet().getByRole('button', { name: 'Godot로 검사' })).not.toHaveClass(/btn-primary/)
  const helpButton = page.getByRole('button', { name: '이 화면 도움말', exact: true })
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  const shakeBefore = skill().staging.shake
  await helpButton.click()
  await help.getByText(/값은 고치는 대로 저장됩니다/).click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('r')
  await page.waitForTimeout(300)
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
  await expect(sheet().getByRole('button', { name: '이 값으로 확정' })).toHaveCount(0)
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
  await expect(refine).toContainText('버림 · 제안을 쓰지 않기로 했습니다.')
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
  await expect(sheet().getByRole('button', { name: '이 값으로 확정' })).toBeVisible()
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
  await expect(conflict).toContainText('확정하면 제안 값이 됩니다')
  await expect(conflict).toContainText('밀림 7→6px')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(conflict).toBeVisible()
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await sideTab('에이전트')
  await expect(refine).toContainText('제안이 온 뒤 내가 고친 값은 확정해도 남습니다')

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ }).click()
  // 2차 V3 (Todo-Experiment.dc.html): the skill's stage and 보기 줄 with the experiment's 화면 머리 (확정 at its right
  // end) and side panel (바뀐 곳, 요청과 결과, 다시 요청 at the foot).
  const decision = page.getByRole('region', { name: '스킬 화면' })
  await expect(decision.getByRole('main', { name: '스킬 무대' })).toBeVisible()
  await expect(decision.locator('.screen-head h1')).toHaveText('실험 · 용암 폭발 다듬기')
  await expect(decision.locator('.screen-head-status')).toContainText('내 차례 · 다음: 재생해 보고 확정')
  await expect(decision.getByRole('region', { name: '바뀐 곳' })).toContainText('밀림 7→6px')
  await expect(decision.getByRole('region', { name: '값 직접 고치기' })).toHaveCount(0)
  await expect(decision.locator('.screen-head').getByRole('button', { name: '이 값으로 확정', exact: true })).toBeVisible()
  await expect(decision.locator('.side-panel-foot').getByRole('button', { name: '다시 요청', exact: true })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect.poll(() => skill().staging.knockback).toBe(6)
  expect(skill().damage).toBe(21)
  await expect(page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ })).toHaveCount(0)
})

test('an effect opens in the same frame: 값 직접 고치기 saves by itself and its skills open their sheets', async () => {
  await menu('스킬·이펙트').click()
  await assetCard('용암 접촉 파편').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('heading', { level: 1, name: '용암 접촉 파편' })).toBeVisible()
  await expect(effect.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  // 2차 V2 (Effect-Sheet.dc.html): the cards are the side panel's tabs 층, 값, 굽기, 에이전트. 용암 접촉 파편 is a
  // new-format effect here, so its 값 tab is on.
  const effectTab = (name: string) => effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  await effectTab('값')
  const values = effect.getByRole('region', { name: '값 직접 고치기' })
  const life = values.getByRole('spinbutton', { name: '수명 (ms)' })
  await life.fill('300')
  await life.press('Enter')
  await expect.poll(() => read<{ layers: { params: { lifeMs: number } }[] }>(join(game, 'assets/effects/lava-impact/effect.json')).layers[0].params.lifeMs).toBe(300)
  await expect(values.getByRole('status')).toHaveText('저장됨')
  await effectTab('에이전트')
  await effect.getByRole('region', { name: '에이전트와 다듬기' }).getByRole('button', { name: '용암 폭발 스킬 화면 열기' }).click()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
})

test('a sheet shows its game size, saves a fractional resolution, and returns to implicit pixel defaults', async () => {
  const dir = join(game, 'assets/effects/display-check')
  mkdirSync(dir, { recursive: true })
  cpSync(join(SOURCE, 'assets/characters/slime_lava/attack.png'), join(dir, 'sheet.png'))
  const file = join(dir, 'effect.json')
  const original = { file: 'sheet.png', frameWidth: 72, frameHeight: 64, frameCount: 8,
    durations: Array(8).fill(100), loop: true, anchor: { x: 36, y: 60 } }
  writeFileSync(file, JSON.stringify({ version: 2, id: 'display-check', name: '표시 시험', layers: [
    { id: 'layer-1', style: 'sheet', sheet: original, order: 0, delayMs: 0, trigger: 'inherit',
      follow: 'world', scale: 1, offsetX: 0, offsetY: 0 }
  ] }))
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /표시 시험/ }).first().click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }).click()
  await effect.locator('summary').filter({ hasText: '모든 값' }).click()
  const display = effect.getByRole('combobox', { name: '표시 방식', exact: true })
  await expect(display).toHaveValue('pixel')
  await expect(effect.getByText('프레임 72×64px → 게임 72×64px')).toBeVisible()
  await display.selectOption('smooth')
  const ratio = effect.getByRole('spinbutton', { name: '게임 1px당 그림 px' })
  await ratio.fill('2.5')
  await ratio.press('Enter')
  await expect(effect.getByText('프레임 72×64px → 게임 28.8×25.6px')).toBeVisible()
  const savedSheet = () => read<{ layers: { sheet: unknown }[] }>(file).layers[0].sheet
  await expect.poll(savedSheet).toEqual({ ...original, display: 'smooth', resolution: 2.5 })
  await display.selectOption('pixel')
  await expect(ratio).toHaveCount(0)
  await expect.poll(savedSheet).toEqual(original)
})

for (const manual of [false, true]) test(manual
  ? 'keeps a manually chosen resolution of 1 when importing the first smooth sheet'
  : 'imports a smooth sheet at the attacker height and bakes its original resolution', async () => {
  const id = manual ? 'smooth-manual' : 'smooth-import'
  const name = manual ? '해상도 직접 설정 시험' : '매끄러운 시트 시험'
  const dir = join(game, 'assets/effects', id)
  mkdirSync(dir)
  const file = join(dir, 'effect.json')
  writeFileSync(file, JSON.stringify({ version: 2, id, name, layers: [
    { id: 'layer-1', style: 'sheet', sheet: { file: 'sheet.png', frameWidth: 160, frameHeight: 160, frameCount: 1,
      durations: [100], loop: true, anchor: { x: 80, y: 150 } }, order: 0, delayMs: 0, trigger: 'inherit',
      follow: 'world', scale: 1, offsetX: 0, offsetY: 0 }
  ] }))
  const skillDir = join(game, 'assets/skills', id)
  mkdirSync(skillDir)
  const attack = read<SkillFile>(join(game, 'assets/skills/lava-burst/skill.json'))
  writeFileSync(join(skillDir, 'skill.json'), JSON.stringify({ ...attack, id, name: '시트 시험 공격',
    effects: attack.effects.map((effect) => ({ ...effect, effect: id })) }))
  const source = join(root, 'smooth-import.png')
  const image = new PNG({ width: 160, height: 160 })
  image.data.set([30, 200, 240, 128], (80 * 160 + 80) * 4)
  const bytes = PNG.sync.write(image)
  writeFileSync(source, bytes)
  await menu('스킬·이펙트').click()
  await assetCard(name).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }).click()
  await effect.locator('summary').filter({ hasText: '모든 값' }).click()
  await effect.getByRole('combobox', { name: '표시 방식', exact: true }).selectOption('smooth')
  await expect(effect.getByRole('button', { name: '공격자 키에 맞추기' })).toBeVisible()
  const ratio = effect.getByRole('spinbutton', { name: '게임 1px당 그림 px' })
  if (manual) {
    await ratio.fill('3')
    await ratio.press('Enter')
    await expect(ratio).toHaveValue('3')
    await ratio.fill('1')
    await ratio.press('Enter')
    await expect(ratio).toHaveValue('1')
  }
  await app.evaluate(({ dialog }, selected) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = (() => {
      dialog.showOpenDialog = show
      return Promise.resolve({ canceled: false, filePaths: [selected] })
    }) as typeof dialog.showOpenDialog
  }, source)
  await effect.getByRole('button', { name: 'PNG 시트 가져오기' }).click()
  await expect(ratio).toHaveValue(manual ? '1' : '2.5')
  await expect(effect.getByText(manual ? '프레임 160×160px → 게임 160×160px' : '프레임 160×160px → 게임 64×64px')).toBeVisible()
  const savedSheet = () => read<{ layers: { sheet: { display?: string; resolution?: number } }[] }>(file).layers[0].sheet
  await expect.poll(() => savedSheet().display).toBe('smooth')
  expect(savedSheet().resolution).toBe(manual ? undefined : 2.5)
  expect(readFileSync(source)).toEqual(bytes)
  expect(readFileSync(join(dir, 'sheet.png'))).toEqual(bytes)
  await effect.getByRole('button', { name: 'Godot용 시트 굽기' }).click()
  const latest = join(dir, 'baked/latest.json')
  await expect.poll(() => existsSync(latest)).toBe(true)
  const { sourceHash } = read<{ sourceHash: string }>(latest)
  const record = read<EffectBakeRecord>(join(dir, 'baked', sourceHash, 'manifest.json'))
  expect(record).toMatchObject({ rendererVersion: 2, layers: [{ display: 'smooth', resolution: manual ? 1 : 2.5, cellWidth: 160, cellHeight: 160 }] })
  expect(PNG.sync.read(readFileSync(join(dir, record.layers[0].png))).data).toEqual(image.data)
})

test('a new sheet effect offers import before all values and proposes five rectangular frames', async () => {
  const source = join(root, 'wide-sheet.png')
  const image = new PNG({ width: 960, height: 160 })
  for (let frame = 0; frame < 5; frame++) {
    for (let x = 40; x < 110; x++) image.data.set([30, 200, 240, 180], (80 * image.width + frame * 192 + x) * 4)
  }
  const bytes = PNG.sync.write(image)
  writeFileSync(source, bytes)
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 이펙트', exact: true }).click()
  await page.getByRole('radio', { name: '프레임 이미지' }).click()
  await page.getByLabel('새 이펙트 이름').fill('가로 시트 시험')
  await page.getByRole('button', { name: '이펙트 만들기', exact: true }).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  const effectHead = effect.locator('.screen-head')
  await expect(effectHead.getByText('매끄러운 이펙트를 게임에서 쓰려면 실행 애드온이 필요합니다.')).toBeVisible()
  await expect(effectHead.getByRole('button', { name: '앱의 애드온 넣기' })).toBeVisible()
  await expect(effect.locator('aside').getByRole('button', { name: '앱의 애드온 넣기' })).toHaveCount(0)
  await expect(effect.getByRole('combobox', { name: '표시 방식' })).toHaveCount(0)
  await app.evaluate(({ dialog }, selected) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = (() => {
      dialog.showOpenDialog = show
      return Promise.resolve({ canceled: false, filePaths: [selected] })
    }) as typeof dialog.showOpenDialog
  }, source)
  await effect.getByRole('button', { name: 'PNG 시트 가져오기' }).click()
  await expect(effect.getByRole('region', { name: '고른 층' }).getByText('시트 960×160px를 가져왔습니다. 프레임 192×160px 5개로 맞췄습니다.')).toBeVisible()
  const records = join(game, 'assets/effects')
  const saved = () => readdirSync(records).map((id) => read<EffectFile>(join(records, id, 'effect.json')))
    .find((entry) => entry.name === '가로 시트 시험')
  await expect.poll(() => saved()).toMatchObject({ layers: [{ sheet: { frameWidth: 192, frameHeight: 160, frameCount: 5 } }] })
  const id = saved()!.id
  expect(readFileSync(join(records, id, 'sheet.png'))).toEqual(bytes)

  const skillId = 'wide-sheet-skill'
  const skillDir = join(game, 'assets/skills', skillId)
  mkdirSync(skillDir)
  const attack = read<SkillFile>(join(game, 'assets/skills/lava-burst/skill.json'))
  writeFileSync(join(skillDir, 'skill.json'), JSON.stringify({ ...attack, id: skillId, name: '가로 시트 공격',
    effects: attack.effects.map((item) => ({ ...item, effect: id })) }))
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /가로 시트 공격/ }).first().click()
  await expect(sheet().getByRole('button', { name: '앱의 애드온 넣기' })).toBeVisible()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  await values.getByRole('button', { name: '이펙트 원본 편집' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 편집 · 가로 시트 시험' })
  await expect(editor.locator('.sk-head').getByRole('button', { name: '앱의 애드온 넣기' })).toBeVisible()
  await expect(editor.locator('aside').getByRole('button', { name: '앱의 애드온 넣기' })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'PNG 시트 가져오기' })).toBeVisible()
  await editor.getByRole('button', { name: /모든 값 펼치기/ }).click()
  const all = page.getByRole('dialog', { name: '모든 값 · 가로 시트 시험' })
  const display = all.getByRole('combobox', { name: '표시 방식' })
  await display.selectOption('smooth')
  const ratio = all.getByRole('spinbutton', { name: '게임 1px당 그림 px' })
  const width = all.getByRole('spinbutton', { name: '프레임 폭' })
  for (const [field, min] of [[display, 95], [ratio, 64], [width, 64]] as const) {
    expect((await field.boundingBox())?.width ?? 0).toBeGreaterThan(min)
  }
  const count = all.getByRole('spinbutton', { name: '프레임 수' })
  await count.fill('4')
  await count.press('Enter')
  await expect(width).toHaveValue('240')
  await expect.poll(() => saved()).toMatchObject({ layers: [{ sheet: { frameWidth: 240, frameHeight: 160, frameCount: 4 } }] })
})

test('이펙트 원본 편집 opens the effect in a panel over the skill: its values save by themselves and the skill stays open', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  const all = values
  // The tab keeps the values used most while a group is open.
  await expect(values.getByRole('spinbutton', { name: '타격 정지 (ms)' })).toBeVisible()
  await all.getByRole('region', { name: '이펙트 참조' }).getByRole('button', { name: '이펙트 원본 편집' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 편집 · 용암 접촉 파편' })
  await expect(editor.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  const life = editor.getByRole('spinbutton', { name: '수명 (ms)' })
  await life.fill('320')
  await life.press('Enter')
  await expect.poll(() => read<{ layers: { params: { lifeMs: number } }[] }>(join(game, 'assets/effects/lava-impact/effect.json')).layers[0].params.lifeMs).toBe(320)
  await expect(editor.getByRole('region', { name: '값 직접 고치기' }).getByRole('status')).toHaveText('저장됨')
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
  await editor.getByRole('button', { name: '이펙트 원본 편집 · 용암 접촉 파편 닫기' }).click()
  await expect(editor).toHaveCount(0)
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
    await refine.getByLabel('에이전트에게 부탁할 것').fill('맞는 순간을 더 묵직하게')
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

test('effects: one from a template, its name saves by itself, a copy, and deleting one a skill uses is refused (was 이펙트 편집)', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 이펙트', exact: true }).click()
  await page.getByRole('radiogroup', { name: '이펙트 시작 모양' }).getByRole('radio').first().click()
  await page.getByLabel('새 이펙트 이름').fill('작은 고리')
  await page.getByRole('button', { name: '이펙트 만들기', exact: true }).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('heading', { level: 1, name: '작은 고리' })).toBeVisible()
  const views = effect.getByRole('group', { name: '이펙트 보기' })
  await expect(views.getByRole('button', { name: '거미와 기사', exact: true })).toBeDisabled()
  await expect(views).not.toContainText('이 이펙트를 쓰는 스킬이 없습니다')
  // Why it is off is the button's own title (the sentence under the 보기 줄 went to it and to "?").
  await expect(views.getByRole('button', { name: '거미와 기사', exact: true })).toHaveAttribute('title', '이 이펙트를 쓰는 스킬이 없습니다')
  await expect(effect.getByText('1배', { exact: true })).toBeVisible()
  const effectTab = (name: string) => effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true }).click()
  await effectTab('값')
  const values = effect.getByRole('region', { name: '값 직접 고치기' })
  await values.getByText('크기 곡선 · 기본 모양', { exact: true }).click()
  await values.getByRole('button', { name: '크기 곡선 추가' }).click()
  const graph = values.getByRole('img', { name: '크기 곡선 그래프' })
  await expect(graph.locator('circle')).toHaveCount(3)
  await expect(graph.locator('polyline')).toHaveCSS('stroke-width', '1.5px')
  const middle = graph.locator('circle').nth(1)
  const point = await middle.boundingBox()
  if (!point) throw new Error('크기 곡선의 가운데 점이 보이지 않습니다.')
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2)
  await page.mouse.down()
  await page.mouse.move(point.x + point.width / 2 + 30, point.y + point.height / 2 + 10)
  await page.mouse.up()
  await expect(values.getByRole('slider', { name: /가운데 점/ })).not.toHaveValue('0.5')
  const strip = values.getByRole('img', { name: '시간 순서대로 본 실제 크기' })
  await expect.poll(() => strip.evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0)
  )).toBe(true)
  // Godot용 시트 굽기 is the 화면 머리's 주 버튼 of a new-format effect; its record is the 굽기 tab.
  await effectTab('굽기')
  const bake = effect.getByRole('region', { name: '굽기', exact: true })
  await effect.locator('.screen-head').getByRole('button', { name: 'Godot용 시트 굽기' }).click()
  await expect(bake.getByRole('status')).toHaveText('지금 값과 같음')
  await expect(bake.getByText(/layer-1 · \d+칸 · \d+×\d+px · 기준점/)).toBeVisible()
  await bake.getByRole('spinbutton', { name: '굽기 시드' }).fill('42')
  await bake.getByRole('spinbutton', { name: '굽기 시드' }).press('Enter')
  await expect(bake.getByRole('status')).toHaveText('지금 값과 다름')
  // A bake from the 화면 머리 that fails says so at the side panel's top, over another tab and the help (V2 review P2-1);
  // a bake that works clears it.
  const effectDir = readdirSync(join(game, 'assets/effects')).map((id) => join(game, 'assets/effects', id))
    .find((dir) => existsSync(join(dir, 'effect.json')) && read<{ name: string }>(join(dir, 'effect.json')).name === '작은 고리')
  if (!effectDir) throw new Error('작은 고리 폴더가 없습니다.')
  rmSync(join(effectDir, 'baked/latest.json'))
  mkdirSync(join(effectDir, 'baked/latest.json'))
  await effectTab('층')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await effect.locator('.screen-head').getByRole('button', { name: 'Godot용 시트 굽기' }).click()
  await expect(effect.locator('.side-panel-notice')).toContainText('굽기 실패: baked/latest.json은 일반 파일이어야 합니다.')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  rmSync(join(effectDir, 'baked/latest.json'), { recursive: true })
  await effect.locator('.screen-head').getByRole('button', { name: 'Godot용 시트 굽기' }).click()
  await expect(effect.locator('.side-panel-notice')).toHaveCount(0)
  await expect(effect.locator('.screen-head-status')).toContainText('지금 값과 같음')
  // 모든 값 folds open in the 값 tab; 복제 and 삭제 are in the 화면 머리's 더 보기.
  await effectTab('값')
  await effect.locator('summary').filter({ hasText: '모든 값' }).click()
  await effect.getByLabel('이펙트 이름').fill('작은 흰 고리')
  await expect.poll(effectNames).toContain('작은 흰 고리')
  await effect.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '복제', exact: true }).click()
  await expect(page.getByRole('region', { name: '이펙트 화면' }).getByRole('heading', { level: 1, name: '작은 흰 고리 복사' })).toBeVisible()
  expect(effectNames()).toContain('작은 흰 고리 복사')

  await page.getByRole('region', { name: '이펙트 화면' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await assetCard('용암 접촉 파편').click()
  const used = page.getByRole('region', { name: '이펙트 화면' })
  await used.getByRole('button', { name: '더 보기', exact: true }).click()
  await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
  await expect(used.getByRole('alert')).toContainText('이 이펙트를 쓰는 스킬이 있어 지울 수 없습니다')
  expect(effectNames()).toContain('용암 접촉 파편')
})

test('an effect in the 거미와 기사 view: Space on 모든 값 opens it and leaves the stage playing (V2 review P2-5)', async () => {
  await menu('스킬·이펙트').click()
  await assetCard('용암 접촉 파편').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await effect.getByRole('group', { name: '이펙트 보기' }).getByRole('button', { name: '거미와 기사', exact: true }).click()
  const play = effect.locator('.fx-stage-card .fx-play')
  await expect(play).toBeVisible()
  const before = await play.getAttribute('aria-label')
  await effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }).click()
  const fold = effect.locator('details').filter({ has: page.locator('summary', { hasText: '모든 값' }) })
  await fold.locator('summary').focus()
  await page.keyboard.press('Space')
  await expect(fold).toHaveAttribute('open', '')
  await expect(play).toHaveAttribute('aria-label', before ?? '')
  // Space on the stage's own play button still plays and pauses.
  await play.focus()
  await page.keyboard.press('Space')
  await expect(play).not.toHaveAttribute('aria-label', before ?? '')
  await page.getByRole('region', { name: '이펙트 화면' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
})

test('로직 검사 asks the agent about a scene; its result is decided in 할 일 and needs a real Godot run first (was 실험 › 새 실험)', async () => {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ wait: join(root, 'release-logic') }]))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
  await page.getByRole('button', { name: /coyote_time/ }).first().click()
  await page.getByLabel('에이전트에게 고쳐 달라고 할 것').fill('발판 끝에서 늦게 눌러도 점프')
  await page.getByRole('button', { name: '에이전트에게 고쳐 달라고 하기', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '결과가 오면 할 일에 올라옵니다' })).toBeVisible()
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
  await expect(head.locator('.screen-head-status')).toContainText('내 차례 · 다음: 로직 검사에서 Godot으로 검사')
  await expect(head.getByRole('button', { name: '이 값으로 확정' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '로직 검사에서 열기' })).toHaveCount(1)
  await head.getByRole('button', { name: '로직 검사에서 열기' }).click()
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true })).toHaveAttribute('aria-current', 'page')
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
  await expect(page.locator('.screen-head-status')).toContainText('내 차례 · 다음: 재생해 보고 확정')
  await expect(page.getByRole('region', { name: '새 스킬로 저장' })).toBeVisible()
  await expect(page.locator('.side-panel-foot')).toContainText('확정은 고른 기록만 남김 · 스킬 파일은 그대로')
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
  await page.locator('.screen-head').getByRole('button', { name: '이 값으로 확정', exact: true }).click()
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
  await expect(page.locator('.view-bar').getByRole('checkbox', { name: '공격·피격 영역 보기' })).toBeVisible()
  await expect(page.getByRole('main', { name: '결정' }).getByRole('region', { name: '스킬 판정 재생' })).toBeVisible()
  await expect(page.locator('.read-bar').getByRole('slider', { name: '스킬 시점' })).toBeVisible()
  const under = page.getByRole('region', { name: '무대 아래' })
  await expect(under.getByRole('button', { name: '사건', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(under.locator('.combat-events button').first()).toBeVisible()
  await expect(under.locator('.combat-readout')).toBeVisible()
  expect(await page.locator('.stage-area').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await page.locator('.screen-head').getByRole('button', { name: '이 값으로 확정', exact: true }).click()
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
  await expect(page.getByRole('alert').filter({ hasText: '대상 스킬 파일을 읽을 수 없습니다' })).toBeVisible()
  await expect(page.getByRole('button', { name: '파일 위치 열기' })).toBeVisible()
  await expect(page.locator('.screen-head h1')).toHaveText('실험 · 깨진 스킬 다듬기')
  await expect(page.getByRole('complementary', { name: '할 일 목록' })).toBeVisible()
  rmSync(made.folder, { recursive: true })
  expect(setVerdict(game, REPO, made.id, made.attempt, { kind: 'reject', reason: '정리' })).toMatchObject({ ok: true })
})

test('a past result compares with the current values (read only); 새 에셋 › 자세히 정하기 saves a draft and opens the old editors', async () => {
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
  await refine.getByRole('button', { name: '결과 1을 지금 값과 비교' }).click()
  await expect(sheet().getByRole('status').filter({ hasText: '결과 1을 지금 값과 비교하는 중' })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toBeVisible()
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).toBe(original)

  // 2026-11-15: the step-by-step maker's skeleton editor and full 기준 live under 새 에셋's folded 자세히 정하기.
  await page.getByRole('button', { name: '새로 만들기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('detail_bat')
  await form.getByRole('textbox', { name: '설명' }).fill('A small purple bat with wide wings.')
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  // 2026-11-25 (ux-redesign U2): the toggle stays in the form; the editors open in the side panel.
  const detail = page.locator('section.na-detail, section.na-detail-panel')
  await detail.getByRole('button', { name: /자세히 정하기/ }).click()
  await detail.getByRole('button', { name: '초안으로 저장하고 자세히 정하기' }).click()
  await expect.poll(() => existsSync(join(game, 'art/make/detail_bat/spec.json'))).toBe(true)
  await expect(page.getByRole('dialog', { name: '자세히 정하기', exact: true })).toContainText('뼈대')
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
  await expect(sheet().getByText(/자리 96px · 조건 바꿔 돌리기에서 고름/)).toBeVisible()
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
  await expect(way).toContainText('고쳐도 저장되지 않음')
  await expect(way).toContainText('새 형식으로 옮길 수 없습니다')
  await expect(way.getByRole('button', { name: '새 형식으로 옮기기' })).toHaveCount(0)
  // With no way written, it names the next step: choosing one.
  await sheet().getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: /방식 없음/ }).first().click()
  await expect(state).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 다음: 공격 방식 고르기/)
  await expect(sheet().getByRole('region', { name: '공격 방식' })).toContainText('고쳐도 저장되지 않음')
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
        const scale = Number(bar?.textContent?.match(/(\d+)배/)?.[1])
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
    await expect(notice).toHaveText(/자리 32px · 조건 바꿔 돌리기에서 고름 · 반경 96px 안의 피격자가 맞음$/)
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
    await expect(notice).toContainText('자리 32px · 조건 바꿔 돌리기에서 고름')
    await expect(notice).toContainText('반경 48px · 이 자리에서는 빗나감')
    await expect(scene.getByRole('button', { name: '빗나감' })).toHaveAttribute('aria-pressed', 'true')
    await expect(meter).toContainText('맞지 않음 · 피격자 줄 없음')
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
  // A motion event is chosen in a small window, never added without asking; Esc adds nothing.
  await timeline.getByRole('button', { name: /^\+ 동작 사건/ }).click()
  const adding = page.getByRole('dialog', { name: '동작 사건 더하기' })
  await expect(adding.getByRole('button', { name: '더하기' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(adding).toHaveCount(0)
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
  await expect(card).toContainText(`이펙트 ${effects}`)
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
  await app.evaluate(() => { const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }; g.__wbHolding = true; g.__wbWaiting = [] })
  // With its saved request, the sheet would open on 에이전트 if the list arrived first.
  await page.getByRole('button', { name: legacy }).first().click()
  const hitstop = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })
  await hitstop.selectText()
  await hitstop.pressSequentially('7')
  // Something else is used before the list arrives (the stage's 다음 프레임): what was done in the panel still counts.
  await sheet().getByRole('button', { name: '다음 프레임' }).click()
  await expect(hitstop).not.toBeFocused()
  await app.evaluate(() => { const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }; g.__wbHolding = false; for (const r of g.__wbWaiting.splice(0)) r() })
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
  const at = (await body.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => document.activeElement?.closest('.side-panel') ?? null)).toBeNull()
  await app.evaluate(() => { const g = globalThis as unknown as { __wbHolding: boolean; __wbWaiting: (() => void)[] }; g.__wbHolding = false; for (const r of g.__wbWaiting.splice(0)) r() })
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
  await resize(1100, 800)
  const replay = sheet().getByRole('region', { name: '스킬 판정 재생' })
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
  const confirm = sheet().getByRole('button', { name: '이 값으로 확정' })
  const notice = sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')
  const hitstop = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })

  // 1. Twelve values changed both by the agent and by hand (written to the file, as another window would): at 1100×800
  // the notice scrolls inside itself, its last line and the tabs in reach; 확정 from 값 writes the proposal's values.
  await request(refine, '에이전트에게 부탁할 것', '연출을 모두 바꿔', 31)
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
  await expect(notice).toContainText('12곳은 확정하면 제안 값이 됩니다')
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
  await refine.getByRole('button', { name: '결과 1을 지금 값과 비교' }).click()
  await expect(notice).toContainText('보고 있는 것: 결과 1 · 확정하면 반영되는 것: 최신 결과 2')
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
  await earlier.getByRole('button', { name: '결과 1을 지금 값과 비교' }).first().click()
  await expect(notice).toContainText('보고 있는 것: 지난 요청의 결과 1 · 확정하면 반영되는 것: 최신 요청의 결과 1')
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()
})

test('re-review: the longest state line (옛 형식, no way, a proposal, no Godot) keeps its 다음: whole at 1100×800', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /방식 없음/ }).first().click()
  await sideTab('에이전트')
  await request(sheet().getByRole('region', { name: '에이전트와 다듬기' }), '에이전트에게 부탁할 것', '묵직하게', 41)
  resultFor('no-way', 41, (b) => { b.skill.staging.hitstop = 77 }, '타격 정지 77')
  await expect(sheet().getByRole('button', { name: '이 값으로 확정' })).toBeVisible()
  await resize(1100, 800)
  const line = sheet().locator('.screen-head-status')
  await expect(line).toHaveText(/^옛 형식 · 고쳐도 저장되지 않음 · 내 차례 · 다음: 이 값으로 확정 · /)
  const next = sheet().locator('.screen-head-next')
  const [r, l] = await Promise.all([next.boundingBox(), line.boundingBox()])
  expect(r!.x + r!.width).toBeLessThanOrEqual(l!.x + l!.width + 0.5)
  // The off 보조 버튼's reason is in "?" (and its title), not on the line.
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('Godot로 검사는 게임 설정에서 Godot 실행 파일을 정하면 켜집니다.')
  await page.getByRole('button', { name: '이 화면 도움말', exact: true }).click()
  await resize(1440, 960)
})

test('E5: 새 이펙트 shows nine kinds as chips with one description; a 휘두르기 궤적 is made and its values are shown', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 이펙트', exact: true }).click()
  const kinds = page.getByRole('radiogroup', { name: '이펙트 시작 모양' })
  await expect(kinds.getByRole('radio')).toHaveCount(9)
  await kinds.getByRole('radio', { name: '휘두르기 궤적' }).click()
  await expect(page.getByLabel('고른 모양')).toContainText('무기 그림과 다른 층(fx.<이름>)에 둡니다')
  await page.getByLabel('새 이펙트 이름').fill('검 궤적')
  await page.getByRole('button', { name: '이펙트 만들기', exact: true }).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(effect.getByRole('heading', { level: 1, name: '검 궤적' })).toBeVisible()
  await effect.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '값', exact: true }).click()
  await expect(effect.getByRole('spinbutton', { name: '반지름 (px)' })).toHaveValue('20')
  const saved = readdirSync(join(game, 'assets/effects')).map((id) => read<{ name: string; style?: string; layers?: { style: string }[] }>(join(game, 'assets/effects', id, 'effect.json')))
    .find((item) => item.name === '검 궤적')
  expect(saved?.style ?? saved?.layers?.[0].style).toBe('slash')
})

test('새 스킬의 처음 열리는 시험 배치는 네 공격 방식의 판정을 보여 준다', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 스킬', exact: true }).click()
  const form = page.getByRole('main', { name: '새 스킬' })
  const stage = form.getByRole('region', { name: '처음 열리는 시험 배치' })
  await form.getByLabel('새 스킬 캐릭터').selectOption('lava_shaman')
  await expect(stage.locator('canvas')).toBeVisible()
  for (const [way, caption, shape] of [
    ['직접 때림', '1 피격자 · 범위 안 · 2 피격자 · 범위 밖', '.pa-attack-box'],
    ['돌진해서 때림', '1 피격자 · 돌진 끝 안 · 2 피격자 · 바로 밖', '.pa-dash'],
    ['날려서 맞힘', '1 피격자 · 벽 뒤', '.pa-wall'],
    ['바닥에 깔림', '1 피격자 · 범위 안 · 2 피격자 · 범위 밖', '.pa-area']
  ]) {
    await form.getByRole('radio', { name: new RegExp(way) }).click()
    await expect(stage.locator('.pa-trial-caption')).toContainText(caption)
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
  await assetCard('용암 접촉 파편').click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await effect.getByRole('button', { name: 'Godot용 시트 굽기' }).click()
  await expect.poll(() => existsSync(join(game, 'assets/effects/lava-impact/baked/latest.json'))).toBe(true)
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
      await expect(card).toContainText(`이펙트 ${bodySummary}`)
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
  await request(refine, '에이전트에게 부탁할 것', '투사체 관통과 타격 정지 바꾸기', 41)
  resultFor(id, 41, (bundle) => {
    bundle.skill.combat = { ...bundle.skill.combat, delivery: { kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: true } }
    bundle.skill.staging.hitstop = 135
  }, '관통과 정지를 바꿈')

  const confirm = sheet().getByRole('button', { name: '이 값으로 확정' })
  await expect(confirm).toBeVisible()
  await sideTab('값')
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^기본/ }).click()
  await values.getByLabel('스킬 공격 방식').selectOption('melee')
  await expect.poll(() => read<SkillFile>(file).combat?.delivery).toEqual({ kind: 'melee' })
  await expect(sheet().getByRole('complementary', { name: '옆 패널' }).getByRole('alert')).toContainText('공격 방식 충돌')
  await confirm.click()
  await expect.poll(() => read<SkillFile>(file).staging.hitstop).toBe(135)
  expect(read<SkillFile>(file).combat?.delivery).toEqual({ kind: 'melee' })
})

test('draws a timed slash, exports its sheet and keeps the selected skill guide', async () => {
  for (const [id, opaque] of [['odd-pose', true], ['blank-pose', false]] as const) {
    const folder = join(game, 'assets/characters', id)
    mkdirSync(folder)
    const pose = new PNG({ width: 5, height: 4 })
    pose.data.fill(opaque ? 255 : 0)
    writeFileSync(join(folder, 'idle.png'), PNG.sync.write(pose))
    writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: id,
      motions: { idle: { frameWidth: 5, frameHeight: 4, frameCount: 1 } } }))
  }
  await menu('스킬·이펙트').click()
  const newDrawing = () => page.getByRole('button', { name: '새 경로로 칼 베기', exact: true }).click()
  const openDrawing = (screen: Locator) => screen.getByRole('button', { name: '경로 그리기', exact: true }).click()
  await newDrawing()
  const draw = page.getByRole('dialog', { name: '경로 그리기', exact: true })
  const closeDrawing = () => draw.getByRole('button', { name: '경로 그리기 닫기' }).click()
  const length = draw.getByLabel('전체 길이(ms)')
  const savePath = draw.getByRole('button', { name: '경로 판 저장' })
  const anchor = draw.getByRole('combobox', { name: '기준점', exact: true })
  const meaningInput = draw.getByLabel('이 선은 무엇을 나타내나요?')
  await expect(length).toHaveValue('250')
  await expect(anchor).toHaveValue('actorFeet')
  await expect(draw.getByText(/그린 속도 비율은 유지/)).toBeVisible()
  await draw.getByLabel('기준 캐릭터').selectOption('odd-pose')
  await expect(draw.getByLabel('원본 키 (px)')).toHaveValue('4')
  await draw.getByLabel('경로 이름').fill('시험 반달')
  const meaning = '반달을 그리다 꼭대기에서 잠깐 멈춤'
  await draw.getByRole('button', { name: '무기 끝이 지나는 길', exact: true }).click()
  await expect(meaningInput).toHaveValue('무기 끝이 지나는 길')
  await meaningInput.fill(meaning)
  await draw.getByRole('button', { name: '이펙트의 모양', exact: true }).click()
  await expect(meaningInput).toHaveValue(meaning)
  await expect(draw.getByText(/^계산 규칙 · 이펙트의 모양/)).toBeVisible()
  await expect(anchor).toHaveValue('actorFeet')
  await draw.getByRole('button', { name: '계산 규칙 없음' }).click()
  const canvas = draw.getByLabel('경로 캔버스')
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw new Error('경로 캔버스가 보이지 않습니다.')
  const move = (x: number, y: number, steps?: number) => page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps })
  // A there-and-back line: 1ms keeps only its two ends, the same point. The line stays as it was and the clock says why.
  await move(0.5, 0.6)
  await page.mouse.down()
  await move(0.6, 0.6, 4)
  await move(0.5, 0.6, 4)
  await page.mouse.up()
  const stroke = canvas.locator('polyline.path-stroke')
  const drawn = await stroke.getAttribute('points')
  const folded = draw.getByText(/^시간이 짧아 경로가 한 점으로 모입니다\. \d+ms 이상으로 늘리세요\.$/)
  await length.fill('1')
  await expect(folded).toBeVisible()
  await expect(savePath).toBeDisabled()
  expect(await stroke.getAttribute('points')).toBe(drawn)
  await length.fill('250')
  await expect(folded).toBeHidden()
  expect(await stroke.getAttribute('points')).toBe(drawn)
  // A narrow window: both notes take the same room, so 「그린 순서 뒤집기」 stays put (review W26-1c-final 3).
  const reverse = draw.getByRole('button', { name: '그린 순서 뒤집기', exact: true })
  const offset = async (): Promise<number> => (await reverse.boundingBox())!.y
    - await length.evaluate((input) => input.closest('.path-fields')!.getBoundingClientRect().top)
  const resize = async (width: number): Promise<void> => {
    // The window keeps 1100px at least (main/index.ts); the review measured a narrow editor, so the test lowers it.
    await app.evaluate(({ BrowserWindow }, width) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setMinimumSize(Math.min(width, 1100), 600)
      win.setContentSize(width, 960)
    }, width)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  }
  // Widths where the two notes wrap to different line counts (found by scanning 360–1000px).
  for (const width of [496, 384]) {
    await resize(width)
    const steady = await offset()
    await length.fill('1')
    await expect(folded).toBeVisible()
    expect(await offset()).toBe(steady)
    await length.fill('250')
    await expect(folded).toBeHidden()
    expect(await offset()).toBe(steady)
  }
  await resize(1440)
  await move(0.54, 0.63)
  await page.mouse.down()
  await move(0.59, 0.48, 4)
  await move(0.64, 0.41, 4)
  await page.waitForTimeout(210)
  await move(0.69, 0.49, 4)
  await move(0.72, 0.62, 4)
  await page.mouse.up()

  await length.fill('')
  await expect(savePath).toBeDisabled()
  await length.fill('300')
  await savePath.click()
  const pathChoice = draw.getByLabel('경로 판')
  await expect(pathChoice.locator('option:checked')).toHaveText('시험 반달 · 1판')
  await expect(savePath).toBeDisabled()
  const selected = await pathChoice.inputValue()
  const id = selected.split(':')[0]
  const file = join(game, 'art/make/.paths', id, 'v1.json')
  const path = read<TimedPath>(file)
  expect(path.meaning).toBe(meaning)
  expect(path.points.at(-1)?.tMs).toBe(300)
  expect(path.points.some((point, i) => {
    const next = path.points[i + 1]
    return next && next.x === point.x && next.y === point.y && next.tMs - point.tMs >= 30
  })).toBe(true)

  await closeDrawing()
  await newDrawing()
  await pathChoice.selectOption(selected)
  await expect(length).toHaveValue('300')
  await expect(savePath).toBeDisabled()
  const exportButton = draw.getByRole('button', { name: '칼 베기 시트 내보내기' })
  await expect(exportButton).toBeEnabled()
  const makeSettings = join(game, 'art/make/_game.json')
  writeFileSync(makeSettings, JSON.stringify({ version: 1, view: 'quarter' }))
  await expect(draw.getByText('현재 게임 시점 · 쿼터뷰')).toBeVisible()
  await expect(draw.getByText('전투 시점과 제작 시점이 모두 옆모습인 게임에서 옆모습 경로를 적용할 수 있습니다.')).toBeVisible()
  await expect(exportButton).toBeDisabled()
  writeFileSync(makeSettings, JSON.stringify({ version: 1, view: 'side' }))
  await expect(exportButton).toBeEnabled()
  const preview = draw.getByRole('img', { name: '발 기준 칼 베기' })
  await expect(preview).toBeVisible()
  await expect(canvas.locator('image')).toHaveAttribute('x', '-3')
  await expect(preview.locator('image')).toHaveAttribute('x', '-3')
  await draw.getByLabel('대상 캐릭터').selectOption('blank-pose')
  await expect(draw.getByText('대상 키를 읽을 때까지 기다리거나 직접 입력하세요.')).toBeVisible()
  await expect(exportButton).toBeDisabled()
  await draw.getByLabel('대상 키 (px)').fill('2')
  await expect(draw.getByText(/적용 배율 0.50배/)).toBeVisible()
  await expect(exportButton).toBeEnabled()
  await draw.getByLabel('왼쪽 보기').check()
  await draw.getByRole('button', { name: '칼 베기 시트 내보내기' }).click()
  await expect(draw.getByText('칼 베기 시트를 새 이펙트로 저장했습니다.')).toBeVisible()
  const effects = join(game, 'assets/effects')
  const exported = readdirSync(effects).flatMap((name) => {
    const def = join(effects, name, 'effect.json')
    return existsSync(def) ? [read<EffectFile>(def)] : []
  }).find((effect) => effect.pathSource?.path.id === id)
  expect(exported?.pathSource).toMatchObject({ path, placement: { targetHeightPx: 2 } })
  const layer = effectLayers(exported!)[0]
  expect(layer.style === 'sheet' && layer.sheet.durations.reduce((total, ms) => total + ms, 0)).toBe(500)
  expect(existsSync(join(effects, exported!.id, 'sheet.png'))).toBe(true)
  await closeDrawing()
  await expect(assetCard('시험 반달').getByText('경로 칼 베기')).toBeVisible()

  const skillFile = join(game, 'assets/skills/lava-burst/skill.json')
  const skillBefore = readFileSync(skillFile)
  const definition = read<SkillFile>(skillFile)
  const definitions = skillEffectIds(definition)
    .map((effect) => read<EffectFile>(join(effects, effect, 'effect.json')))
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
  const meaningLine = stage.getByText('경로 참고선 · ' + meaning, { exact: true })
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
  await guideChoice.selectOption(selected)
  const startFrame = guide.getByLabel('참고선 시작 프레임')
  const save = guide.getByRole('button', { name: '참고선 저장' })
  await expect(guide.getByText('대상 키를 읽을 때까지 기다리거나 직접 입력하세요.')).toBeVisible()
  await expect(save).toBeDisabled()
  await guide.getByLabel('대상 키 (px)').fill('2')
  await expect(guide.getByText(/적용 배율 0.50배/)).toBeVisible()
  await startFrame.selectOption({ index: await startFrame.locator('option').count() - 1 })
  await expect(sheet().getByText(/동작 끝에서 [1-9]\d*ms 잘림/)).toBeVisible()
  await startFrame.selectOption('1')
  await guide.getByLabel('위치 x (px)').fill('40')
  await save.click()
  await expect(save).toBeDisabled()
  await expect(guide.getByText('참고선을 저장했습니다.')).toBeVisible()
  const linkFile = join(game, 'art/make/.paths/.skill-links/lava-burst.json')
  expect(read<SkillPathLink>(linkFile)).toMatchObject({ path, sha256: exported?.pathSource?.sha256, startFrame: 1, placement: { targetHeightPx: 2 } })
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
  const toggle = guide.getByLabel('경로 참고선 표시')
  await toggle.uncheck()
  await expect(meaningLine).toHaveCount(0)
  await expect.poll(stagePixels).toBe(originalStage)
  await toggle.check()

  // Keep both viewers open while the effect window publishes another revision.
  await sideTab('값')
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /^붙인 이펙트/ }).click()
  await values.getByRole('region', { name: '이펙트 참조' }).getByRole('button', { name: '이펙트 원본 편집' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 편집 · 용암 접촉 파편' })
  await openDrawing(editor)
  await pathChoice.selectOption(selected)
  await expect(draw.getByLabel('이 선은 무엇을 나타내나요?')).toHaveValue(meaning)
  const confirm = page.getByRole('dialog', { name: '저장하지 않은 경로' })
  const name = draw.getByLabel('경로 이름')
  const line = draw.locator('polyline')
  const savedLine = await line.getAttribute('points')
  await name.fill('바꾼 반달')
  await draw.getByRole('button', { name: '그린 순서 뒤집기' }).click()
  const reversed = await line.getAttribute('points')
  expect(reversed).not.toBe(savedLine)
  await pathChoice.selectOption('')
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: '계속 편집' }).click()
  await expect(name).toHaveValue('바꾼 반달')
  await expect(line).toHaveAttribute('points', reversed!)
  await closeDrawing()
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: '계속 편집' }).click()
  await expect(line).toHaveAttribute('points', reversed!)
  await pathChoice.selectOption('')
  await confirm.getByRole('button', { name: '버리기' }).click()
  await expect(name).toHaveValue('')
  await pathChoice.selectOption(selected)
  await expect(line).toHaveAttribute('points', savedLine!)
  await name.fill('바꾼 반달')
  await closeDrawing()
  await confirm.getByRole('button', { name: '저장', exact: true }).click()
  await expect(draw).toBeHidden()
  await openDrawing(editor)
  await pathChoice.selectOption({ label: '바꾼 반달 · 2판' })
  await expect(pathChoice.locator('option:checked')).toHaveText('바꾼 반달 · 2판')
  await expect(guideChoice.getByRole('option', { name: '바꾼 반달 · 2판' })).toHaveCount(1)
  await expect(guideChoice).toHaveValue(selected)
  const second = join(game, 'art/make/.paths', id, 'v2.json')
  const secondBytes = readFileSync(second)
  await pathChoice.selectOption(selected)
  await expect(draw.getByText('옛 판을 바탕으로 새 판을 저장합니다.')).toBeVisible()
  await expect(savePath).toBeDisabled()
  await length.fill('250')
  await savePath.click()
  await expect(pathChoice.locator('option:checked')).toHaveText('시험 반달 · 3판')
  await expect(savePath).toBeDisabled()
  expect(read<TimedPath>(join(game, 'art/make/.paths', id, 'v3.json')).points.at(-1)?.tMs).toBe(250)
  expect(readFileSync(second)).toEqual(secondBytes)
  expect(read<TimedPath>(file)).toEqual(path)
  await expect(guideChoice).toHaveValue(selected)
  await closeDrawing()
  await editor.getByRole('button', { name: '이펙트 원본 편집 · 용암 접촉 파편 닫기' }).click()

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

test('saves an equipped weapon tip path and takes pixel bounds for its active frames', async () => {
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

  await menu('스킬·이펙트').click()
  const buttonName = '무기 끝 길로 칼 베기'
  const weaponTip = page.getByRole('button', { name: buttonName })
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await expect(assetCard('무기 끝 이펙트')).toBeVisible()
  await expect(weaponTip).toHaveCount(0)
  await assetCard('무기 끝 이펙트').click()
  await expect(effect.getByRole('button', { name: '경로 그리기', exact: true })).toBeVisible()
  await expect(effect.getByRole('button', { name: buttonName })).toHaveCount(0)

  writeJson(join(game, '.workbench/equipment.json'), { version: 1, held: { 'tip-hero': 'tip-pick' } })
  await menu('스킬·이펙트').click()
  await weaponTip.click()
  const picker = page.getByRole('dialog', { name: buttonName, exact: true })
  await expect(picker.getByLabel('캐릭터')).toHaveValue('tip-hero')
  await expect(picker.getByLabel('캐릭터').locator('option:checked')).toHaveText('무기 끝 시험 · 광부 곡괭이')
  await expect(picker.getByLabel('동작')).toHaveValue('attack')
  await picker.getByRole('button', { name: '경로 만들기' }).click()
  const draw = page.getByRole('dialog', { name: '경로 그리기', exact: true })
  const verifyPath = async () => {
    const pathChoice = draw.getByLabel('경로 판')
    await expect(pathChoice.locator('option:checked')).toHaveText('광부 곡괭이 attack 끝 · 1판')
    await expect(draw.getByText('끝 길은 2번 프레임부터입니다. 이펙트를 2번 프레임에 붙이세요', { exact: true })).toBeVisible()
    await expect(draw.getByLabel('전체 길이(ms)')).toHaveValue('260')
    await expect(draw.getByRole('button', { name: '경로 판 저장' })).toBeDisabled()
    await expect(draw.getByRole('button', { name: '칼 베기 시트 내보내기' })).toBeEnabled()
    const [id] = (await pathChoice.inputValue()).split(':')
    const path = read<TimedPath>(join(game, 'art/make/.paths', id, 'v1.json'))
    expect(parsePath(path).ok).toBe(true)
    expect(path.meaning).toContain('끝 길은 2번 프레임부터입니다.')
    expect(path).toMatchObject({ kind: 'timed', preset: 'weaponTip', anchor: 'actorFeet', backdrop: { characterId: 'tip-hero' }, points: [
      { x: 3.5, y: -1, tMs: 0 }, { x: -0.5, y: -10, tMs: 50 }, { x: 7.5, y: -7, tMs: 180 }, { x: 0.5, y: 5, tMs: 260 }
    ] })
    await draw.getByRole('button', { name: '경로 그리기 닫기' }).click()
    return id
  }
  const first = await verifyPath()

  await assetCard('무기 끝 이펙트').click()
  await effect.getByRole('button', { name: buttonName }).click()
  expect(await verifyPath()).not.toBe(first)

  await menu('스킬·이펙트').click()
  await assetCard('무기 끝 베기').click()
  await sheet().getByRole('group', { name: '보기' }).getByRole('button', { name: '공격 범위', exact: true }).click()
  const frames = sheet().getByRole('group', { name: '프레임' })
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
  const reason = '판정 구간을 상자가 있는 프레임까지 늘리면 제안할 수 있습니다.'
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
