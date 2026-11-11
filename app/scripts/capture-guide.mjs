// Refresh the in-app guide from the real UI, using disposable copies of example assets.
// Run after npm run build: node scripts/capture-guide.mjs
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
mkdirSync(userData, { recursive: true })
mkdirSync(output, { recursive: true })
for (const name of ['bat_cave', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
cpSync(join(repo, 'examples/sprite-lab/palettes'), join(game, 'palettes'), { recursive: true })
mkdirSync(join(game, '.workbench'), { recursive: true })
writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
writeFileSync(join(userData, 'config.json'), JSON.stringify({ games: [{ id: 'sprite-lab', path: game, name: 'Sprite Lab', godotPath: null }], godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: null } }))
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && key !== 'ELECTRON_RENDERER_URL'))
const app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
const page = await app.firstWindow()
page.setDefaultTimeout(15000)
page.on('dialog', (dialog) => void dialog.accept())
const screens = {}
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
async function capture(name, marks, area, keepScroll = false) {
  if (!area && !keepScroll) await page.evaluate(() => window.scrollTo(0, 0))
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const clip = area ? await area.boundingBox() : { x: 0, y: 0, width: 1360, height: 850 }
  if (!clip) throw new Error(`Missing capture area: ${name}`)
  const points = []
  for (const [locator, label] of marks) {
    const box = await locator.boundingBox()
    if (!box) throw new Error(`Missing marker: ${name} / ${label}`)
    if (box.x < clip.x || box.y < clip.y || box.x + box.width > clip.x + clip.width + 1 || box.y + box.height > clip.y + clip.height + 1) throw new Error(`Marker outside captured screen: ${name} / ${label}`)
    points.push({ x: Math.round(box.x - clip.x), y: Math.round(box.y - clip.y), width: Math.round(box.width), height: Math.round(box.height), label })
  }
  await page.screenshot({ path: join(output, `${name}.png`), clip })
  screens[name] = { width: Math.round(clip.width), height: Math.round(clip.height), points }
  console.log(name)
}
async function library() { await button('에셋 목록').click() }

try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 850))
  await expect(button('새 에셋')).toBeVisible()
  await capture('library', [[page.getByLabel('게임', { exact: true }), '작업할 게임 선택'], [button('새 에셋'), '그림·이펙트·스킬 만들기'], [page.getByLabel('에셋 종류'), '종류별로 좁혀 보기'], [button(/동굴 박쥐/), '카드를 눌러 열기']])
  await button('새 에셋').click()
  await capture('kinds', [[page.getByRole('radiogroup', { name: '이 게임의 시점' }), '게임에서 보는 방향'], [page.getByRole('region', { name: '만들 에셋' }), '만들 종류 선택']])
  await button(/^캐릭터/).click()
  await page.getByLabel('이름', { exact: true }).fill('forest_guard')
  await capture('setup', [[page.getByLabel('이름', { exact: true }), '에셋 이름'], [page.getByRole('region', { name: '기본 뼈대' }), '몸의 기본 형태'], [button(/이 뼈대로 시작/), '이 뼈대로 시작']])
  await button(/이 뼈대로 시작/).click()
  await button('기준 정하기').click()
  await page.getByLabel('캐릭터 설명', { exact: true }).fill('숲을 지키는 작은 기사. 초록 망토와 둥근 철제 투구.')
  const palette = page.getByRole('group', { name: '팔레트', exact: true })
  // Two colours are the minimum to save a request; these are demo choices only.
  if (await page.getByRole('button', { name: '요청 만들기', exact: true }).isDisabled()) {
    await palette.getByRole('button', { name: '색 추가', exact: true }).click(); await page.keyboard.press('Escape')
    await palette.getByRole('button', { name: '색 추가', exact: true }).click(); await page.keyboard.press('Escape')
  }
  await expect(button('요청 만들기')).toBeEnabled()
  await page.getByRole('region', { name: '그림체 선택' }).scrollIntoViewIfNeeded()
  await capture('criteria', [[page.locator('.mk-art-style-card').first(), '그림체를 골라 요청에 담기'], [button('요청 만들기'), '요청문 확인으로 이동']])
  await button('요청 만들기').click()
  await button('요청 저장').click()
  await capture('handoff', [[button('작업 지시 복사'), '현재 Codex·Claude 대화에 붙여 넣기'], [button('제작 보기'), '작업 뒤 돌아올 곳']], page.getByRole('main').last())
  await library()
  await button(/동굴 박쥐/).click()
  await page.getByRole('complementary', { name: '동작', exact: true }).getByRole('button', { name: /^walk / }).click()
  await page.getByRole('group', { name: '프레임', exact: true }).getByRole('button', { name: /^프레임 6,/ }).click()
  await capture('character', [[page.getByRole('complementary', { name: '동작', exact: true }).getByRole('button', { name: /^walk / }), '확인할 동작'], [page.getByRole('region', { name: '프레임 의도', exact: true }), '이 프레임이 하는 일'], [button('애니메이션 만들기'), '새 동작 요청']])
  await button('애니메이션 만들기').click()
  await capture('animation', [[page.getByRole('combobox', { name: '기준 동작', exact: true }), '참고할 기존 동작'], [page.getByRole('spinbutton', { name: '기준 프레임', exact: true }), '캐릭터의 기준 모습'], [button('제작 요청 만들기'), '새 동작 지시 만들기']])
  await library()
  await button('새 에셋').click(); await button(/^이펙트/).click()
  await page.getByRole('radio', { name: /충격파 고리/ }).click()
  await page.getByLabel('새 이펙트 이름').fill('주황 충격파')
  await button('이펙트 만들기').click()
  const effect = page.getByRole('main', { name: '이펙트 편집' })
  await effect.getByLabel('색', { exact: true }).fill('#ff8a2a')
  await effect.getByRole('button', { name: '저장', exact: true }).click()
  await capture('effect', [[effect.getByLabel('색', { exact: true }), '이펙트 색'], [effect.getByRole('slider', { name: '시간 (ms)' }), '퍼지는 시간'], [effect.getByRole('button', { name: '저장', exact: true }), '다시 쓸 이펙트로 저장']])
  await library(); await button('새 에셋').click(); await button(/^스킬/).click()
  await page.getByLabel('새 스킬 캐릭터').selectOption('bat_cave')
  await page.getByLabel('새 스킬 동작').selectOption('attack')
  await page.getByLabel('새 스킬 이름').fill('박쥐 물기')
  await button('스킬 만들기').click()
  const skill = page.getByRole('main', { name: '스킬 편집' })
  await skill.getByLabel('추가할 이펙트').selectOption('ring-1')
  await skill.getByRole('button', { name: '참조 추가', exact: true }).click()
  await skill.getByRole('button', { name: '저장', exact: true }).click()
  await skill.getByRole('button', { name: /^애니 5로 이동/ }).click()
  await capture('skill', [[skill.getByLabel('스킬 맞는 프레임'), '공격이 맞는 프레임'], [skill.getByRole('region', { name: '이펙트 참조' }), '어느 순간·위치에 이펙트를 붙일지'], [button('Gym에서 시험'), '공격자와 피격자로 시험']])
  await button('Gym에서 시험').click()
  await capture('free', [[page.getByLabel('스킬', { exact: true }), '공격자·동작·타격 시점은 스킬에서'], [page.getByLabel('피격자 에셋'), '맞을 캐릭터'], [page.getByRole('group', { name: '보고 고칠 쪽' }), '연출을 A/B로 비교']])
  await button('실험').click(); await button('새 실험').click()
  const work = page.getByRole('region', { name: '실험 작업' })
  await work.getByLabel('실험 이름').fill('물기를 더 묵직하게')
  await work.getByLabel('대상 스킬').selectOption('skill-1')
  await work.getByLabel('피격자', { exact: true }).selectOption('slime_lava')
  await work.getByLabel('원하는 결과').fill('맞는 순간을 또렷하게, 묵직한 물기')
  await work.getByLabel('현재 문제').fill('맞았다는 느낌이 약함')
  await work.getByLabel('유지할 부분').fill('캐릭터 그림과 모션, 충격파 색')
  await capture('experiment-new', [[work.getByLabel('대상 스킬'), '시험할 스킬'], [work.getByLabel('원하는 결과'), '원하는 변화'], [work.getByLabel('유지할 부분'), '그대로 둘 것'], [work.getByRole('button', { name: /실험 만들기/ }), '첫 요청 저장']])
  await work.getByRole('button', { name: /실험 만들기/ }).click()
  const experiment = readdirSync(join(game, 'gym/experiments')).find((name) => !name.startsWith('.'))
  const attempt = join(game, 'gym/experiments', experiment, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(attempt, 'input.json'), 'utf8'))
  const bundle = input.staging.bundle
  bundle.skill.staging.hitstop = 160
  mkdirSync(join(attempt, 'work'))
  writeFileSync(join(attempt, 'work/bundle.json'), JSON.stringify(bundle))
  execFileSync('python3', [join(repo, 'tools/gym/gym.py'), 'start', attempt])
  execFileSync('python3', [join(repo, 'tools/gym/gym.py'), 'result', attempt, '--bundle', join(attempt, 'work/bundle.json'), '--summary', '맞는 순간 정지를 160ms로', '--change', '5:맞는 순간 정지 길게'])
  await expect(work.locator('.xp-request .xp-state')).toHaveText('검토 대기')
  await work.getByRole('button', { name: /^애니 6로 이동/ }).click()
  await work.getByLabel('피드백', { exact: true }).fill('맞은 뒤 먼지가 너무 늦게 나옴')
  await work.getByRole('region', { name: '결과 재생' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await capture('experiment-review', [[work.getByRole('group', { name: '재생할 쪽' }), '결과와 비교 대상을 번갈아 보기'], [work.getByLabel('비교 대상', { exact: true }), '시작 입력 또는 이전 시도 선택']], undefined, true)
  await work.getByRole('button', { name: '수정 요청 (새 시도)' }).scrollIntoViewIfNeeded()
  await capture('experiment-feedback', [[work.getByLabel('피드백', { exact: true }), '멈춘 프레임에 의견 적기'], [work.getByRole('button', { name: '피드백 남기기' }), '의견 저장'], [work.getByRole('button', { name: '수정 요청 (새 시도)' }), '이전 결과를 남기고 다시 요청']], undefined, true)
  await work.getByRole('button', { name: '이 시도 채택' }).click()
  const apply = work.locator('.xp-apply')
  await apply.scrollIntoViewIfNeeded()
  await capture('experiment-apply', [[apply.getByRole('button', { name: '스킬에 반영', exact: true }), '원래 스킬에 적용'], [apply.getByRole('button', { name: '새 스킬로 저장' }), '별도 스킬로 저장']], apply)
  writeFileSync(join(output, 'screens.json'), JSON.stringify(screens, null, 2) + '\n')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
