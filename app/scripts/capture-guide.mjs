// Refresh the in-app guide's screens from the real UI (W77 menus: 할 일 · 에셋 · 스킬·이펙트 · 검사 · 정리), on a
// disposable copy of examples/sprite-lab. Agents are off and point at missing CLIs, and no Godot path is set, so no AI
// or Godot runs; a skill's result is written with tools/gym/gym.py as the e2e tests do.
// Run after the build (npx electron-vite build): node scripts/capture-guide.mjs
import { _electron as electron, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(appDir, '..')
const output = join(appDir, 'src/renderer/guide/screens')
const root = mkdtempSync(join(tmpdir(), 'wb-guide-capture-'))
const game = join(root, 'Sprite Lab')
const userData = join(root, 'userData')
const source = join(repo, 'examples/sprite-lab')
cpSync(source, game, { recursive: true, filter: (path) => !path.startsWith(join(source, '.godot')) })
mkdirSync(userData, { recursive: true })
writeFileSync(join(userData, 'config.json'), JSON.stringify({
  games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null },
  agents: { defaultAgent: 'claude', claudePath: '/nonexistent/claude', codexPath: '/nonexistent/codex', autoContinue: false, notify: false }
}))
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && key !== 'ELECTRON_RENDERER_URL'))
const app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData, QUIET_WINDOW: '1' } })
const page = await app.firstWindow()
page.setDefaultTimeout(15000)
const screens = {}
const assetsOnly = process.argv.includes('--assets-only')
let size = { width: 1360, height: 850 }
async function resize(width, height) {
  size = { width, height }
  await app.evaluate(({ BrowserWindow }, next) => BrowserWindow.getAllWindows()[0].setContentSize(next.width, next.height), size)
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
  // The screen can be shorter than the asked height; the picture's size is what the window really got.
  size = { width, height: await page.evaluate(() => window.innerHeight) }
}
const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
/** The window as it is (scrolled where the steps left it), with numbered marks; every mark must be inside it. */
async function capture(name, marks) {
  await page.waitForTimeout(400)
  await settle()
  const points = []
  for (const [locator, label] of marks) {
    const box = await locator.boundingBox()
    if (!box) throw new Error(`Missing marker: ${name} / ${label}`)
    if (box.x < 0 || box.y < 0 || box.x + box.width > size.width + 1 || box.y + box.height > size.height + 1) {
      if (process.env.GUIDE_DEBUG) await page.screenshot({ path: join(process.env.GUIDE_DEBUG, `${name}-full.png`), fullPage: true, scale: 'css' })
      throw new Error(`Marker outside captured screen: ${name} / ${label} ${JSON.stringify(box)}`)
    }
    points.push({ x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), label })
  }
  await page.screenshot({ path: join(output, `${name}.png`), scale: 'css' })
  screens[name] = { width: size.width, height: size.height, points }
  console.log(name)
}
/** Every scrolled box back to its top (the app scrolls inside its body, not the window). */
const top = () => page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0 })
/** Scrolls the box holding `locator` so it starts `margin` px below the window's top. */
const scrollTo = (locator, margin = 80) => locator.evaluate((el, gap) => {
  let box = el.parentElement
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
  ;(box ?? document.scrollingElement).scrollTop += el.getBoundingClientRect().top - gap
}, margin)
const menu = (name) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
async function seek(scope, time) {
  await scope.getByRole('slider', { name: '맵 전투 시점' }).evaluate((el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, time)
}
async function number(scope, name, value) {
  const input = scope.getByRole('spinbutton', { name, exact: true })
  await input.fill(String(value)); await input.press('Enter')
}

try {
  await resize(1280, 800)
  // 화면 둘러보기 · 에셋 목록
  await menu('에셋').click()
  const home = page.getByRole('main', { name: '에셋 목록' })
  await expect(home.locator('[data-card="registered:knight"]')).toBeVisible()
  await capture('library', [
    [page.getByRole('navigation', { name: '주 메뉴' }), '할 일 · 에셋 · 스킬·이펙트 · 검사'],
    [page.getByLabel('게임', { exact: true }), '작업할 게임 선택'],
    [page.getByRole('button', { name: /^aixel에서 가져오기/ }), 'aixel에서 가져오기'],
    [home.locator('[data-card]').first(), '카드를 눌러 열기']
  ])

  await page.getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'aixel 라이브러리 없음' })).toBeVisible()
  await capture('aixel-import', [
    [page.getByRole('button', { name: 'aixel 라이브러리 고르기' }), 'aixel 라이브러리 고르기']
  ])
  await page.locator('.ai-top button').last().click()
  await home.locator('[data-card="registered:knight"]').click()
  const motions = page.getByRole('navigation', { name: '동작', exact: true })
  await motions.getByRole('button', { name: /^walk / }).click()
  await page.getByRole('group', { name: '컷', exact: true }).getByRole('button', { name: /^컷 6,/ }).click()
  await capture('character', [
    [motions.getByRole('button', { name: /^walk / }), '확인할 동작'],
    [page.getByRole('group', { name: '컷', exact: true }).getByRole('button', { name: /^컷 6,/ }), '이 컷이 하는 일']
  ])
  await menu('방').click()
  await expect(page.getByRole('heading', { name: '새 방 만들기' })).toBeVisible()
  await capture('room-new', [
    [page.getByLabel('방 이름', { exact: true }), '방 이름'],
    [page.getByLabel('어떤 방인가요?', { exact: true }), '어떤 방인가요? · 방 콘셉트에 씀']
  ])

  if (!assetsOnly) await captureSkillAndGame()
  const old = assetsOnly ? JSON.parse(readFileSync(join(output, 'screens.json'), 'utf8')) : {}
  for (const key of ['new-asset', 'new-asset-detail', 'asset-page', 'asset-review', 'animation']) delete old[key]
  const manifest = { ...old, ...screens }
  for (const file of readdirSync(output)) if (file.endsWith('.png') && !(file.slice(0, -4) in manifest)) rmSync(join(output, file))
  writeFileSync(join(output, 'screens.json'), JSON.stringify(manifest, null, 2) + '\n')
} catch (error) {
  // GUIDE_DEBUG=<folder>: the window where a step stopped, to fix the step against the screen as it is.
  if (process.env.GUIDE_DEBUG) {
    await page.screenshot({ path: join(process.env.GUIDE_DEBUG, 'stopped.png'), scale: 'css' })
    writeFileSync(join(process.env.GUIDE_DEBUG, 'stopped.txt'), await page.locator('body').ariaSnapshot())
  }
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}

async function captureSkillAndGame() {
  // 이펙트와 스킬 1 · 새 이펙트 → 이펙트 한 장
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /^거미 내리찍기 충격파 충격파 고리/ }).click()
  const effect = page.getByRole('region', { name: '이펙트 화면' })
  await effect.getByRole('button', { name: '거미와 기사', exact: true }).click()
  await capture('effect', [
    [effect.getByRole('main', { name: '이펙트 무대' }), '움직임 미리보기'],
    [effect.getByRole('group', { name: '이펙트 보기' }), '원본 크기 · 캐릭터와 함께 · 게임 바닥'],
    [effect.getByRole('region', { name: '레이어별 시간' }), '레이어별 시간']
  ])

  // 이펙트와 스킬 2 · 새 스킬 → 맞는 프레임과 이펙트 연결
  await effect.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: '새 스킬', exact: true }).click()
  await page.getByRole('radio', { name: /^직접 때림/ }).click()
  await page.getByLabel('새 스킬 캐릭터').selectOption('bat_cave')
  await page.getByLabel('새 스킬 동작').selectOption('attack')
  await page.getByLabel('새 스킬 이름').fill('박쥐 물기')
  await page.getByRole('button', { name: '스킬 만들기', exact: true }).click()
  const skill = page.getByRole('region', { name: '스킬 화면' })
  const side = skill.getByRole('region', { name: '값 직접 고치기' })
  await side.getByRole('button', { name: /^발동 시작/ }).click()
  await side.getByRole('button', { name: /^붙인 이펙트/ }).click()
  await side.getByLabel('추가할 이펙트').selectOption({ label: '거미 내리찍기 충격파 · 충격파 고리' })
  await side.getByRole('button', { name: '이펙트 붙이기', exact: true }).click()
  await resize(1440, 1100)
  await scrollTo(side.getByLabel('항목 1 이펙트'), 160)
  await capture('skill', [
    [side.getByLabel('항목 1 이펙트'), '붙일 이펙트'],
    [side.getByLabel('항목 1 시점'), '언제 붙일지'],
    [side.getByLabel('스킬 맞는 프레임'), '공격이 맞는 프레임']
  ])
  await resize(1360, 850)

  // 이펙트와 스킬 3 · 스킬 화면의 미리보기와 에이전트 탭
  await skill.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '에이전트', exact: true }).click()
  await top()
  await capture('skill-preview', [
    [skill.getByRole('group', { name: '보기' }), '앱 · 공격 범위 · Godot · 맵에서 맞혀 보기'],
    [skill.getByRole('group', { name: '비교' }), '현재 값 · 제안 값'],
    [skill.getByRole('group', { name: '옆 패널 탭' }), '값 · 범위 값 · 에이전트'],
    [skill.getByLabel('에이전트에게 맡길 것'), '에이전트에게 맡길 것']
  ])

  // Gym · 맵 전투 (스킬 한 장 → 맵에서 싸워 보기 → 맵 장면 자세히 고치기)
  await resize(1440, 960)
  await skill.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /^용암탄 스킬 열기/ }).click()
  const lava = page.getByRole('region', { name: '스킬 화면' })
  await lava.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await lava.getByRole('button', { name: /맵 장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  const tab = (name) => lab.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name, exact: true })
  await lab.getByRole('group', { name: '장면 종류' }).getByRole('button', { name: '맵 전투', exact: true }).click()
  await lab.getByRole('button', { name: '용암탄 테스트', exact: true }).click()
  const replay = lab.getByRole('region', { name: '맵 전투 재생' })
  const readout = lab.locator('.combat-readout'), log = lab.getByLabel('맵 전투 접촉 기록')
  await top()
  await capture('arena-start', [
    [lab.getByRole('group', { name: '장면 종류' }), '한 번 맞히기 · 맵 전투'],
    [lab.getByRole('button', { name: '용암탄 테스트', exact: true }), '용암탄 예제 시작'],
    [lab.getByLabel('맵 전투 스킬'), '스킬 고르기'],
    [lab.getByRole('button', { name: '실험으로 남기기' }), '지금 장면을 실험으로 저장']
  ])
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 48 · 1회 접촉')
  await capture('arena-contact', [
    [lab.getByRole('button', { name: '기록 재생', exact: true }), '기록 재생 · 일시정지'],
    [lab.getByRole('slider', { name: '맵 전투 시점' }), '문제 순간으로 이동'],
    [readout, 'HP와 접촉 횟수'],
    [log, '명중 · 피해량 기록']
  ])
  await capture('arena-record', [
    [replay.getByLabel('맵 전투 화면'), '장면 누르고 이동 · 조준'],
    [lab.getByRole('button', { name: '직접 조작해 기록하기' }), '직접 조작 기록 시작 · 끝내기'],
    [lab.getByRole('button', { name: '기록 재생', exact: true }), '기록 다시 재생'],
    [lab.getByRole('slider', { name: '맵 전투 시점' }), '기록의 시점 고르기']
  ])
  await tab('맵과 장애물').click()
  await lab.getByRole('checkbox', { name: '지형 칸 편집' }).check()
  const canvas = replay.getByLabel('맵 전투 화면'), box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width * 125 / 320, y: box.height * 112 / 208 } })
  await seek(lab, 1300)
  await expect(readout).toContainText('A · HP 60 · 0회 접촉')
  await capture('arena-terrain', [
    [lab.getByRole('checkbox', { name: '지형 칸 편집' }), '지형 칸 편집 켜기 · 끄기'],
    [canvas, '누른 칸 = 충돌 칸 (주황 테두리)'],
    [readout, '벽에 막혀 HP 그대로'],
    [log, '지형에서 소멸한 기록']
  ])
  await lab.getByRole('checkbox', { name: '지형 칸 편집' }).uncheck()
  await lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }).click()
  await tab('대상').click()
  await number(lab, 'C 무적 시간 (ms)', 600)
  await seek(lab, 1100)
  await expect(readout).toContainText('C · HP 52 · 3회 접촉')
  await resize(1440, 1100)
  await top()
  await capture('arena-hits', [
    [lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }), '폭발 · 방어 · 다단히트 예제'],
    [lab.getByLabel('B 방어 상태'), 'B의 방어와 피해 감소'],
    [lab.getByRole('spinbutton', { name: 'C 무적 시간 (ms)', exact: true }), 'C의 무적 시간 600ms'],
    [readout, '대상별 HP · 접촉 결과']
  ])
  await lab.getByRole('button', { name: '더 보기', exact: true }).click()
  const tryInGodot = page.getByRole('menuitem', { name: 'Godot에서 해 보기' })
  await capture('arena-godot', [
    [tryInGodot, 'Godot에서 해 보기 · 별도 창'],
    [lab.getByRole('button', { name: 'Godot에서 기록 검사', exact: true }), '기록과 판정 대조']
  ])
  await page.keyboard.press('Escape')

  // 맞는 반응 (스킬 화면 → Godot 검사 → 장면 자세히 고치기)
  await top()
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /^draft_knight_lunge 스킬 열기/ }).click()
  const charge = page.getByRole('region', { name: '스킬 화면' })
  await charge.getByRole('group', { name: '보기' }).getByRole('button', { name: 'Godot 검사', exact: true }).click()
  await charge.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const contact = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await expect(contact.getByLabel('판정 스킬')).toHaveValue('skill-1')
  await top()
  await page.evaluate(() => document.querySelector('.combat-lab')?.scrollTo(0, 0))
  await capture('combat', [
    [contact.getByLabel('등록 맵', { exact: true }), '등록 맵 고르기'],
    [contact.getByRole('region', { name: '무대 아래' }), '단계별 사건 · 지금과 다음'],
    [contact.getByRole('group', { name: '옆 패널 탭' }), '경직·회복·밀림은 「이동과 피격」'],
    [contact.getByLabel('피격 동작', { exact: true }), '피격 동작 연결'],
    [contact.getByRole('button', { name: '실험으로 남기기' }), '같은 장면으로 요청·비교 시작']
  ])


  // 비교·저장 · 실험으로 남기기 → 에이전트와 다듬기 → 결과 비교 → 스킬에 반영
  await contact.getByRole('button', { name: '실험으로 남기기' }).click()
  const work = page.getByRole('region', { name: '스킬 화면' })
  await work.getByRole('group', { name: '옆 패널 탭' }).getByRole('button', { name: '에이전트', exact: true }).click()
  const refine = work.getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByLabel('에이전트에게 맡길 것').fill('맞는 순간이 가볍다. 묵직하게.')
  await top()
  await capture('refine-request', [
    [refine.getByLabel('에이전트에게 맡길 것'), '에이전트에게 맡길 것'],
    [refine.getByRole('button', { name: '요청', exact: true }), '요청']
  ])
  await refine.getByRole('button', { name: '요청', exact: true }).click()
  await expect(refine).toContainText('내 요청 1')
  const experiment = readdirSync(join(game, 'gym/experiments')).find((name) => !name.startsWith('.'))
  const attempt = join(game, 'gym/experiments', experiment, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(attempt, 'input.json'), 'utf8'))
  const bundle = input.staging.bundle
  bundle.skill.staging.hitstop = 140
  mkdirSync(join(attempt, 'work'), { recursive: true })
  writeFileSync(join(attempt, 'work/bundle.json'), JSON.stringify(bundle))
  execFileSync('python3', [join(repo, 'tools/gym/gym.py'), 'start', attempt])
  execFileSync('python3', [join(repo, 'tools/gym/gym.py'), 'result', attempt, '--bundle', join(attempt, 'work/bundle.json'), '--summary', '타격 정지를 140ms로 늘림', '--change', '4:맞는 순간 정지 길게'])
  await expect(work.getByRole('button', { name: /^스킬에 반영/ })).toBeVisible()
  await top()
  await capture('refine-compare', [
    [work.getByRole('group', { name: '비교' }), '현재 값 ↔ 제안 값'],
    [work.getByRole('heading', { name: /^바뀐 곳/ }), '바뀐 값'],
    [work.getByRole('button', { name: /^스킬에 반영/ }), '스킬에 반영'],
    [refine.getByRole('button', { name: /^다시 요청/ }), '이전 결과를 남기고 다시 요청']
  ])

}
