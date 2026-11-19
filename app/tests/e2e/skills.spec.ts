import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'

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
  execFileSync('python3', [TOOL, 'start', dir])
  execFileSync('python3', [TOOL, 'result', dir, '--bundle', join(dir, 'work/bundle.json'), '--summary', summary])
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
  cpSync(join(SOURCE, 'assets/skills/lava-burst'), join(game, 'assets/skills/lava-burst'), { recursive: true })
  cpSync(join(SOURCE, 'assets/effects/lava-impact'), join(game, 'assets/effects/lava-impact'), { recursive: true })
  // Four more skills to fill the three automatic runs and wait in line.
  for (const id of ['queue-a', 'queue-b', 'queue-c', 'queue-d']) {
    mkdirSync(join(game, 'assets/skills', id))
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify({ ...read<SkillJson>(join(SOURCE, 'assets/skills/lava-burst/skill.json')), id, name: `줄 ${id.slice(-1)}` }))
  }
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
const sheet = (): Locator => page.getByRole('main', { name: '스킬 한 장' })

test('the list opens one sheet; 값 직접 고치기 saves by itself; without Godot the Godot and map views say so', async () => {
  await menu('스킬·이펙트').click()
  // The earlier 실험 · 자유 실험 · 스킬·피격 modes are not offered next to the sheet.
  await expect(page.getByRole('navigation', { name: '스킬·이펙트 보기' })).toHaveCount(0)
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  await expect(sheet().getByText(/^스킬 · .+의 attack 동작 · 맞는 프레임 \d+ · 이펙트 1개 사용$/)).toBeVisible()
  await expect(sheet().getByRole('button', { name: '에이전트 제안' })).toBeDisabled()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()

  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  const hitstop = values.getByRole('spinbutton', { name: '타격 정지 (ms)' })
  await hitstop.fill('55')
  await hitstop.press('Enter')
  await expect.poll(() => skill().staging.hitstop).toBe(55)
  await expect(values.getByRole('status')).toHaveText('저장됨')

  // A value with a problem waits, and says so; fixing it saves.
  await values.getByRole('button', { name: /모든 값 펼치기/ }).click()
  await values.getByLabel('스킬 이름').fill('')
  await expect(values.getByRole('status')).toHaveText(/저장 안 됨 · 문제 \d+개/)
  await values.getByLabel('스킬 이름').fill('용암 폭발')
  await expect(values.getByRole('status')).toHaveText('저장됨')
  // 2026-11-17: the full list floats over the screen; the card's toggle says it is open and the panel's 닫기 folds it.
  await expect(values.getByRole('button', { name: '자주 쓰는 값만 보기' })).toHaveAttribute('aria-expanded', 'true')
  await values.getByRole('dialog', { name: '모든 값 · 용암 폭발' }).getByRole('button', { name: '모든 값 · 용암 폭발 닫기' }).click()
  await expect(values.getByRole('button', { name: /모든 값 펼치기/ })).toHaveAttribute('aria-expanded', 'false')
  expect(skill().name).toBe('용암 폭발')

  await sheet().getByRole('button', { name: 'Godot에서 맞는지 검사' }).click()
  await expect(sheet().getByRole('note')).toContainText('Godot이 연결되지 않아')
  await sheet().getByRole('button', { name: '게임 설정 열기' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).first().click()
  await sheet().getByRole('button', { name: '맵에서 싸워 보기' }).click()
  await expect(sheet().getByRole('note')).toContainText('Godot이 연결되지 않아')
  await sheet().getByRole('button', { name: '앱에서 미리 보기' }).click()
})

test('에이전트와 다듬기: request → the agent starts by itself → compare → 다시 요청 builds on the proposal → 확정 writes the skill', async () => {
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await request(refine, '에이전트에게 부탁할 것', '맞는 순간이 가볍다. 묵직하게.', 1)
  await expect(sheet().getByRole('status').filter({ hasText: '에이전트 작업 중' })).toBeVisible()
  await expect(refine.getByRole('button', { name: '다시 요청' })).toBeDisabled()

  agentResult(1, (b) => { b.skill.staging.hitstop = 90; b.skill.staging.knockback = 8; b.skill.staging.shake = 3 }, '타격 정지를 늘리고 밀림을 두 배로 했습니다.')
  await expect(refine.getByRole('button', { name: '이 값으로 확정' })).toBeVisible()
  await expect(sheet().getByRole('status').filter({ hasText: '내 차례 · 에이전트 제안을 비교해 보세요' })).toBeVisible()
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
  await refine.getByRole('button', { name: '이 값으로 확정' }).click()
  await expect.poll(() => skill().staging).toMatchObject({ hitstop: 90, knockback: 8, shake: 1 })
  await expect(refine.getByRole('button', { name: '이 값으로 확정' })).toHaveCount(0)
  expect(read<{ adopted: string }>(join(game, 'gym/experiments', experiments()[0], 'experiment.json')).adopted).toBe('a2')
  await expect(sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '타격 정지 (ms)' })).toHaveValue('90')
})

test('제안 버리기 keeps the skill; 할 일 decides the next proposal on the same sheet with Enter', async () => {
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
  agentResult(4, (b) => { b.skill.staging.knockback = 6 }, '밀림을 6px로 줄였습니다.')
  await expect(refine.getByRole('button', { name: '이 값으로 확정' })).toBeVisible()
  // A value edited by hand after the proposal is kept by 확정 (the agent did not change it), and the panel says so.
  const damage = sheet().getByRole('region', { name: '값 직접 고치기' }).getByRole('spinbutton', { name: '피해량' })
  await damage.fill('21')
  await damage.press('Enter')
  await expect.poll(() => skill().damage).toBe(21)
  await expect(refine).toContainText('제안이 온 뒤 직접 고친 값은 확정할 때 그대로 남습니다')

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ }).click()
  const decision = page.getByRole('main', { name: '결정' })
  await expect(decision.getByRole('main', { name: '스킬 한 장' })).toBeVisible()
  await expect(decision.getByRole('region', { name: '바뀐 곳' })).toContainText('밀림 8→6px')
  await expect(decision.getByRole('region', { name: '값 직접 고치기' })).toHaveCount(0)
  await expect(decision.getByRole('button', { name: '이 값으로 확정 (Enter)' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect.poll(() => skill().staging.knockback).toBe(6)
  expect(skill().damage).toBe(21)
  await expect(page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /용암 폭발 다듬기/ })).toHaveCount(0)
})

test('an effect opens in the same frame: 값 직접 고치기 saves by itself and its skills open their sheets', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 접촉 파편/ }).first().click()
  const effect = page.getByRole('main', { name: '이펙트 한 장' })
  await expect(effect.getByRole('heading', { level: 1, name: '용암 접촉 파편' })).toBeVisible()
  await expect(effect.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  const values = effect.getByRole('region', { name: '값 직접 고치기' })
  const life = values.getByRole('spinbutton', { name: '수명 (ms)' })
  await life.fill('300')
  await life.press('Enter')
  await expect.poll(() => read<{ params: { lifeMs: number } }>(join(game, 'assets/effects/lava-impact/effect.json')).params.lifeMs).toBe(300)
  await expect(values.getByRole('status')).toHaveText('저장됨')
  await effect.getByRole('region', { name: '에이전트와 다듬기' }).getByRole('button', { name: '용암 폭발 한 장 열기' }).click()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
})

test('이펙트 원본 편집 opens the effect in a panel over the skill: its values save by themselves and the skill stays open', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const values = sheet().getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /모든 값 펼치기/ }).click()
  const all = sheet().getByRole('dialog', { name: '모든 값 · 용암 폭발' })
  // The card keeps the values used most while the full list is open.
  await expect(values.getByRole('spinbutton', { name: '타격 정지 (ms)' })).toBeVisible()
  await all.getByRole('region', { name: '이펙트 참조' }).getByRole('button', { name: '이펙트 원본 편집' }).click()
  const editor = sheet().getByRole('dialog', { name: '이펙트 원본 편집 · 용암 접촉 파편' })
  await expect(editor.getByRole('img', { name: '용암 접촉 파편 미리보기' })).toBeVisible()
  await expect(sheet().getByRole('heading', { level: 1, name: '용암 폭발' })).toBeVisible()
  await expect(sheet().getByRole('img', { name: /연출 미리보기/ })).toBeVisible()
  const life = editor.getByRole('spinbutton', { name: '수명 (ms)' })
  await life.fill('320')
  await life.press('Enter')
  await expect.poll(() => read<{ params: { lifeMs: number } }>(join(game, 'assets/effects/lava-impact/effect.json')).params.lifeMs).toBe(320)
  await expect(editor.getByRole('region', { name: '값 직접 고치기' }).getByRole('status')).toHaveText('저장됨')
  await editor.getByRole('button', { name: '이펙트 원본 편집 · 용암 접촉 파편 닫기' }).click()
  await expect(editor).toHaveCount(0)
  await all.getByRole('button', { name: '모든 값 · 용암 폭발 닫기' }).click()
  await expect(all).toHaveCount(0)
})

test('past three running agents a request waits in line: 대기 with 대기 취소 instead of 실행', async () => {
  writeFileSync(join(root, 'agent.json'), JSON.stringify([{ wait: join(root, 'release-q') }]))
  for (const name of ['줄 a', '줄 b', '줄 c', '줄 d']) {
    await menu('스킬·이펙트').click()
    await page.getByRole('button', { name: new RegExp(name) }).first().click()
    await expect(sheet().getByRole('heading', { level: 1, name })).toBeVisible()
    const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
    await refine.getByLabel('에이전트에게 부탁할 것').fill('맞는 순간을 더 묵직하게')
    await refine.getByRole('button', { name: '요청', exact: true }).click()
    await expect(sheet().getByRole('status').filter({ hasText: name === '줄 d' ? '대기 · 자동 실행 차례를 기다립니다' : '에이전트 작업 중' })).toBeVisible()
  }
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await expect(refine.getByRole('status').filter({ hasText: '대기 · 다음 차례입니다' })).toBeVisible()
  await expect(refine.getByRole('button', { name: '실행', exact: true })).toHaveCount(0)
  await refine.getByRole('button', { name: '대기 취소' }).click()
  await expect(refine.getByRole('button', { name: '대기 취소' })).toHaveCount(0)
  await expect(refine.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await expect(sheet().getByRole('status').filter({ hasText: '요청 저장 · 실행 전' })).toBeVisible()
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
  const effect = page.getByRole('main', { name: '이펙트 한 장' })
  await expect(effect.getByRole('heading', { level: 1, name: '작은 고리' })).toBeVisible()
  const values = effect.getByRole('region', { name: '값 직접 고치기' })
  await values.getByRole('button', { name: /모든 값 펼치기/ }).click()
  await values.getByLabel('이펙트 이름').fill('작은 흰 고리')
  await expect.poll(effectNames).toContain('작은 흰 고리')
  await values.getByRole('button', { name: '복제', exact: true }).click()
  await expect(page.getByRole('main', { name: '이펙트 한 장' }).getByRole('heading', { level: 1, name: '작은 흰 고리 복사' })).toBeVisible()
  expect(effectNames()).toContain('작은 흰 고리 복사')

  await page.getByRole('main', { name: '이펙트 한 장' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암 접촉 파편/ }).first().click()
  const used = page.getByRole('main', { name: '이펙트 한 장' }).getByRole('region', { name: '값 직접 고치기' })
  await used.getByRole('button', { name: /모든 값 펼치기/ }).click()
  await used.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(used.getByRole('alert')).toContainText('이 이펙트를 쓰는 스킬이 있어 지울 수 없습니다')
  expect(effectNames()).toContain('용암 접촉 파편')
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
  execFileSync('python3', [TOOL, 'result', dir, '--summary', '코요테 타임 5프레임', '--file', 'gym/coyote_time.gd'])
  writeFileSync(join(root, 'release-logic'), 'go')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /coyote_time 고치기/ }).click()
  const decision = page.getByRole('main', { name: '결정' })
  await expect(decision.getByRole('region', { name: '실제 Godot 검사' })).toContainText('Godot 검사 기록이 없습니다')
  await expect(decision.getByRole('button', { name: /이 값으로 확정/ })).toBeDisabled()
  await decision.getByRole('button', { name: '로직 검사에서 열기' }).first().click()
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('a past result compares with the current values (read only); 새 에셋 › 자세히 정하기 saves a draft and opens the old editors', async () => {
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /용암 폭발/ }).first().click()
  const refine = sheet().getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByRole('button', { name: '결과 1을 지금 값과 비교' }).click()
  await expect(sheet().getByRole('status').filter({ hasText: '결과 1을 지금 값과 비교하는 중' })).toBeVisible()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toBeVisible()
  await sheet().getByRole('button', { name: '비교 끝내기' }).click()
  await expect(sheet().getByRole('region', { name: '바뀐 곳' })).toHaveCount(0)

  // 2026-11-15: the step-by-step maker's skeleton editor and full 기준 live under 새 에셋's folded 자세히 정하기.
  await page.getByRole('button', { name: '새로 만들기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('textbox', { name: '이름', exact: true }).fill('detail_bat')
  await form.getByRole('textbox', { name: '설명' }).fill('A small purple bat with wide wings.')
  const detail = form.getByRole('region', { name: '자세히 정하기' })
  await detail.getByRole('button', { name: /자세히 정하기/ }).click()
  await detail.getByRole('button', { name: '초안으로 저장하고 자세히 정하기' }).click()
  await expect.poll(() => existsSync(join(game, 'art/make/detail_bat/spec.json'))).toBe(true)
  await expect(detail).toContainText('뼈대')
  await expect(detail).toContainText('이 게임의 시점')
})
