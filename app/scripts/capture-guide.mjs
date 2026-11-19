// Refresh the in-app guide's screens from the real UI (2026-11-15 menus: 할 일 · 에셋 · 스킬·이펙트 · 로직 검사), on a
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
// slime_lava's make waits at 픽셀 그림 (its later stages not done yet) to show a decision; only the copy changes.
const slime = join(game, 'art/make/slime_lava/status.json')
const status = JSON.parse(readFileSync(slime, 'utf8'))
for (const [id, step] of Object.entries(status.steps)) {
  if (id === '04-touch') step.state = 'needs_review'
  if (id === '05-joints' || id === '06-parts') Object.assign(step, { state: 'pending', endedAt: null, outputs: [], checks: [], message: null })
}
writeFileSync(slime, JSON.stringify(status, null, 2))
writeFileSync(join(userData, 'config.json'), JSON.stringify({
  games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null },
  agents: { defaultAgent: 'claude', claudePath: '/nonexistent/claude', codexPath: '/nonexistent/codex', autoContinue: false, notify: false }
}))
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && key !== 'ELECTRON_RENDERER_URL'))
const app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
const page = await app.firstWindow()
page.setDefaultTimeout(15000)
const screens = {}
let size = { width: 1360, height: 850 }
async function resize(width, height) {
  size = { width, height }
  await app.evaluate(({ BrowserWindow }, next) => BrowserWindow.getAllWindows()[0].setContentSize(next.width, next.height), size)
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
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
  await resize(1360, 850)
  // 화면 둘러보기 · 에셋 목록
  await menu('에셋').click()
  const home = page.getByRole('main', { name: '에셋 목록' })
  await expect(home.locator('[data-card="registered:bat_cave"]')).toBeVisible()
  await capture('library', [
    [page.getByRole('navigation', { name: '주 메뉴' }), '할 일 · 에셋 · 스킬·이펙트 · 로직 검사'],
    [page.getByLabel('게임', { exact: true }), '작업할 게임 선택'],
    [page.getByRole('button', { name: '새로 만들기', exact: true }), '새 그림 만들기'],
    [home.locator('[data-card="registered:bat_cave"]'), '카드를 눌러 열기']
  ])

  // 그림 만들기 1 · 새 에셋
  await page.getByRole('button', { name: '새로 만들기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('textbox', { name: '이름', exact: true }).fill('forest_guard')
  await form.getByRole('textbox', { name: '보이는 이름' }).fill('숲 기사')
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('A small forest knight with a green cape and a round iron helmet.')
  await form.getByRole('group', { name: '몸의 뼈대' }).getByRole('button', { name: '소인', exact: true }).click()
  await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeEnabled()
  await capture('new-asset', [
    [form.getByRole('group', { name: '에셋 종류' }), '만들 종류'],
    [form.getByRole('textbox', { name: '이름', exact: true }), '파일 이름'],
    [form.getByRole('textbox', { name: '설명', exact: true }), '어떤 그림인지'],
    [form.getByRole('complementary', { name: '진행 순서' }), '진행 순서와 내가 확정할 곳'],
    [form.getByRole('button', { name: '만들기 시작', exact: true }), '바로 시작']
  ])

  // 그림 만들기 2 · 자세히 정하기 (초안)
  const detail = form.getByRole('region', { name: '자세히 정하기' })
  await detail.getByRole('button', { name: /^자세히 정하기 \(/ }).click()
  await detail.getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true }).click()
  await expect(form.getByRole('heading', { name: '숲 기사 · 이어서 만들기', exact: true })).toBeVisible()
  const fold = detail.getByRole('button', { name: '자세히 정하기 접기', exact: true })
  await expect(detail.getByRole('region', { name: '3D 뼈대' })).toBeVisible()
  await scrollTo(fold, 70)
  await capture('new-asset-detail', [
    [fold, '자세히 정하기 열기 · 닫기'],
    [detail.getByRole('region', { name: '3D 뼈대' }), '뼈대와 자세 (아래에 기준 전체·게임 시점)']
  ])

  // 그림 만들기 3 · 만들기 시작 → 에셋 한 장 (the floating 자세히 정하기 covers the start button, so it closes first)
  await page.getByRole('button', { name: '자세히 정하기 닫기', exact: true }).click()
  await top()
  await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
  const sheet = page.getByRole('main', { name: '에셋 한 장' })
  await expect(sheet.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  await capture('asset-page', [
    [sheet.getByRole('list', { name: '제작 단계' }), '지금 단계'],
    [sheet.getByRole('button', { name: '실행', exact: true }), '에이전트 실행'],
    [sheet.getByText('직접 실행하기', { exact: true }), '직접 실행하기 (지시 복사)'],
    [sheet.getByRole('group', { name: '에셋 관리' }), '이름 변경 · 삭제']
  ])

  // 그림 만들기 4 · 확정 / 다시 요청
  await sheet.getByRole('button', { name: '에셋', exact: true }).click()
  await home.locator('[data-card="make:slime_lava"]').click()
  const review = page.getByRole('main', { name: '에셋 한 장' })
  const confirm = review.getByRole('button', { name: /확정 \(Enter\)$/ })
  await expect(confirm).toBeVisible()
  await capture('asset-review', [
    [review.getByRole('list', { name: '제작 단계' }), '확인할 단계'],
    [confirm, '확정 (Enter)'],
    [review.getByRole('button', { name: '다시 요청', exact: true }), '다시 요청 (R)']
  ])

  // 동작 확인·추가
  await review.getByRole('button', { name: '에셋', exact: true }).click()
  await home.locator('[data-card="registered:bat_cave"]').click()
  const motions = page.getByRole('complementary', { name: '동작', exact: true })
  await motions.getByRole('button', { name: /^walk / }).click()
  await page.getByRole('group', { name: '프레임', exact: true }).getByRole('button', { name: /^프레임 6,/ }).click()
  await capture('character', [
    [motions.getByRole('button', { name: /^walk / }), '확인할 동작'],
    [page.getByRole('region', { name: '프레임 의도', exact: true }), '이 프레임이 하는 일'],
    [page.getByRole('button', { name: '애니메이션 만들기', exact: true }), '새 동작 요청']
  ])
  await page.getByRole('button', { name: '애니메이션 만들기', exact: true }).click()
  await capture('animation', [
    [page.getByRole('combobox', { name: '기준 동작', exact: true }), '참고할 기존 동작'],
    [page.getByRole('spinbutton', { name: '기준 프레임', exact: true }), '캐릭터의 기준 모습'],
    [page.getByRole('button', { name: '제작 요청 만들기', exact: true }), '새 동작 지시 만들기']
  ])

  // 이펙트와 스킬 1 · 새 이펙트 → 이펙트 한 장
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: '새 이펙트', exact: true }).click()
  await page.getByRole('radio', { name: /충격파 고리/ }).click()
  await page.getByLabel('새 이펙트 이름').fill('주황 충격파')
  await page.getByRole('button', { name: '이펙트 만들기', exact: true }).click()
  const effect = page.getByRole('main', { name: '이펙트 한 장' })
  await expect(effect.getByRole('region', { name: '값 직접 고치기' })).toBeVisible()
  await capture('effect', [
    [effect.getByRole('region', { name: '무대' }), '움직임 미리보기'],
    [effect.getByRole('region', { name: '값 직접 고치기' }), '값을 바꾸면 바로 저장'],
    [effect.getByRole('button', { name: /^모든 값 펼치기/ }), '색·모양까지 모두']
  ])

  // 이펙트와 스킬 2 · 새 스킬 → 맞는 프레임과 이펙트 연결
  await effect.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: '새 스킬', exact: true }).click()
  await page.getByLabel('새 스킬 캐릭터').selectOption('bat_cave')
  await page.getByLabel('새 스킬 동작').selectOption('attack')
  await page.getByLabel('새 스킬 이름').fill('박쥐 물기')
  await page.getByRole('button', { name: '스킬 만들기', exact: true }).click()
  const skill = page.getByRole('main', { name: '스킬 한 장' })
  await skill.getByRole('button', { name: /^모든 값 펼치기/ }).click()
  await skill.getByLabel('추가할 이펙트').selectOption({ label: /주황 충격파/ }).catch(async () => {
    const options = await skill.getByLabel('추가할 이펙트').locator('option').allTextContents()
    const pick = options.find((text) => text.includes('주황 충격파'))
    if (!pick) throw new Error(`no 주황 충격파 in ${options.join(', ')}`)
    await skill.getByLabel('추가할 이펙트').selectOption({ label: pick })
  })
  await skill.getByRole('button', { name: '참조 추가', exact: true }).click()
  const hit = skill.getByLabel('스킬 맞는 프레임')
  await scrollTo(hit, 120)
  await capture('skill', [
    [hit, '공격이 맞는 프레임'],
    [skill.getByLabel('항목 1 이펙트'), '붙일 이펙트'],
    [skill.getByLabel('항목 1 시점'), '언제 붙일지']
  ])

  // 이펙트와 스킬 3 · 스킬 한 장의 미리보기
  await skill.getByRole('button', { name: '자주 쓰는 값만 보기', exact: true }).click()
  await top()
  await capture('skill-preview', [
    [skill.getByRole('group', { name: '보기' }), '앱 · Godot · 맵에서 맞혀 보기'],
    [skill.getByRole('group', { name: '비교' }), '지금 값 · 에이전트 제안'],
    [skill.getByRole('region', { name: '에이전트와 다듬기' }), '에이전트에게 부탁'],
    [skill.getByRole('region', { name: '값 직접 고치기' }), '자주 쓰는 값']
  ])

  // Gym · 맵 전투 (스킬 한 장 → 맵에서 싸워 보기 → 맵 장면 자세히 고치기)
  await resize(1440, 960)
  await skill.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /용암탄/ }).first().click()
  const lava = page.getByRole('main', { name: '스킬 한 장' })
  await lava.getByRole('button', { name: '맵에서 싸워 보기', exact: true }).click()
  await lava.getByRole('button', { name: /맵 장면 자세히 고치기/ }).click()
  const lab = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await lab.getByRole('button', { name: '맵 전투 · 원거리', exact: true }).click()
  await lab.getByRole('button', { name: '용암탄 테스트', exact: true }).click()
  const replay = lab.locator('.arena-replay'), readout = replay.locator('.combat-readout')
  await top()
  await capture('arena-start', [
    [lab.getByRole('button', { name: '맵 전투 · 원거리', exact: true }), '맵 전투 · 원거리 열기'],
    [lab.getByRole('button', { name: '용암탄 테스트', exact: true }), '용암탄 예제 시작'],
    [lab.getByLabel('맵 전투 스킬'), '스킬 고르기'],
    [lab.getByRole('button', { name: '실험으로 남기기' }), '현재 장면을 실험으로 저장']
  ])
  await seek(replay, 1300)
  await expect(readout).toContainText('A · HP 48 · 1회 접촉')
  await scrollTo(replay.getByRole('button', { name: '기록 재생', exact: true }), 360)
  await capture('arena-contact', [
    [replay.getByRole('button', { name: '기록 재생', exact: true }), '기록 재생 · 일시정지'],
    [replay.getByRole('slider', { name: '맵 전투 시점' }), '문제 순간으로 이동'],
    [readout, 'HP와 접촉 횟수'],
    [replay.locator('.arena-log'), '명중 · 피해량 기록']
  ])
  await resize(1440, 1100)
  await top()
  await capture('arena-record', [
    [replay.getByLabel('맵 전투 화면'), '클릭해서 이동 · 조준'],
    [replay.getByRole('button', { name: '직접 조작 · 기록' }), '직접 조작 기록 시작 · 종료'],
    [replay.getByRole('button', { name: '기록 재생', exact: true }), '기록 다시 재생'],
    [replay.getByRole('slider', { name: '맵 전투 시점' }), '기록의 시점 선택']
  ])
  await lab.getByRole('button', { name: '지형 칸 편집 꺼짐' }).click()
  const canvas = replay.getByLabel('맵 전투 화면'), box = await canvas.boundingBox()
  await canvas.click({ position: { x: box.width * 125 / 320, y: box.height * 112 / 208 } })
  await seek(replay, 1300)
  await expect(readout).toContainText('A · HP 60 · 0회 접촉')
  await capture('arena-terrain', [
    [lab.getByRole('button', { name: /^지형 칸 편집/ }), '지형 칸 편집 켜기 · 끄기'],
    [canvas, '클릭으로 만든 충돌 칸 (주황 테두리)'],
    [readout, '벽에 막혀 HP 유지'],
    [replay.locator('.arena-log'), '지형에서 소멸한 기록']
  ])
  await lab.getByRole('button', { name: /^지형 칸 편집/ }).click()
  await lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }).click()
  await number(lab, 'C 무적 시간 (ms)', 600)
  await seek(replay, 1100)
  await expect(readout).toContainText('C · HP 52 · 3회 접촉')
  await top()
  await capture('arena-hits', [
    [lab.getByRole('button', { name: '폭발 · 방어 · 다단히트', exact: true }), '폭발 · 방어 · 다단히트 예제'],
    [lab.getByLabel('공격 전달 방식'), '공격 방식'],
    [lab.getByLabel('B 방어 상태'), 'B의 방어와 피해 감소'],
    [lab.getByRole('spinbutton', { name: 'C 무적 시간 (ms)', exact: true }), 'C의 무적 시간 600ms'],
    [readout, '대상별 HP · 접촉 결과']
  ])
  const godot = lab.getByRole('button', { name: 'Godot에서 기록 검사', exact: true })
  await scrollTo(godot, 500)
  await capture('arena-godot', [
    [lab.getByRole('button', { name: 'Godot에서 직접 조작', exact: true }), '별도 Godot 창에서 직접 조작'],
    [godot, '기록과 판정 대조']
  ])

  // 맞는 반응 (스킬 한 장 → Godot에서 맞는지 검사 → 장면 자세히 고치기)
  await top()
  await menu('에셋').click()
  await menu('스킬·이펙트').click()
  await page.getByRole('button', { name: /draft_knight_lunge/ }).first().click()
  const charge = page.getByRole('main', { name: '스킬 한 장' })
  await charge.getByRole('button', { name: 'Godot에서 맞는지 검사', exact: true }).click()
  await charge.getByRole('button', { name: /^장면 자세히 고치기/ }).click()
  const contact = page.getByRole('region', { name: '스킬·피격 실험', exact: true })
  await expect(contact.getByLabel('판정 스킬')).toHaveValue('skill-1')
  await top()
  await page.evaluate(() => document.querySelector('.combat-lab')?.scrollTo(0, 0))
  await capture('combat', [
    [contact.getByLabel('등록 맵', { exact: true }), '등록 맵 선택'],
    [contact.getByRole('region', { name: '스킬 판정 재생' }).locator('.combat-intent'), '지금 단계와 다음 변화'],
    [contact.getByLabel('피격 경직 (ms)', { exact: true }), '경직·회복·밀림 따로 조정'],
    [contact.getByRole('button', { name: '실험으로 남기기' }), '같은 장면으로 요청·비교 시작']
  ])

  // 비교·저장 · 실험으로 남기기 → 에이전트와 다듬기 → 결과 비교 → 확정
  await contact.getByRole('button', { name: '실험으로 남기기' }).click()
  const work = page.getByRole('main', { name: '스킬 한 장' })
  const refine = work.getByRole('region', { name: '에이전트와 다듬기' })
  await refine.getByLabel('에이전트에게 부탁할 것').fill('맞는 순간이 가볍다. 묵직하게.')
  await top()
  await capture('refine-request', [
    [refine.getByLabel('에이전트에게 부탁할 것'), '바라는 점 적기'],
    [refine.getByRole('button', { name: '요청', exact: true }), '요청 저장']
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
  await expect(refine.getByRole('button', { name: /^이 값으로 확정/ })).toBeVisible()
  await top()
  await capture('refine-compare', [
    [work.getByRole('group', { name: '비교' }), '지금 값 ↔ 에이전트 제안'],
    [work.getByRole('region', { name: '바뀐 곳' }), '바뀐 값'],
    [refine.getByRole('button', { name: /^이 값으로 확정/ }), '확정하면 스킬에 반영'],
    [refine.getByRole('button', { name: /^다시 요청/ }), '이전 결과를 남기고 다시 요청']
  ])

  for (const file of readdirSync(output)) if (file.endsWith('.png') && !(file.slice(0, -4) in screens)) rmSync(join(output, file))
  writeFileSync(join(output, 'screens.json'), JSON.stringify(screens, null, 2) + '\n')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
