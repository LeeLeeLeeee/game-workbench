import { execFile, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { _electron as electron, expect, test } from '@playwright/test'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import type { StatusFile } from '../../src/shared/maker/files'
import { MANUAL_AGENTS } from './agents-off'

const APP = resolve(__dirname, '../..')
const MAKE = resolve(APP, '../tools/make')
const V4 = resolve(APP, '../docs/design/app-update/notes/W5-B8-exp')
const exec = promisify(execFile)

test('쿼터뷰 벽 세트를 요청하고 높은 벽과 낮은 벽을 견본 방에서 확인한다', async () => {
  test.setTimeout(90_000)
  const root = mkdtempSync(join(tmpdir(), 'wb-wall-e2e-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const art = join(game, 'art/make')
  const dir = join(art, 'stone_wall')
  for (const path of [userData, art, join(game, '.workbench'), join(game, 'palettes')]) mkdirSync(path, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Wall test"\n')
  const actor = join(game, 'assets/characters/goblin')
  mkdirSync(actor, { recursive: true })
  copyFileSync(resolve(APP, '../examples/part-lab/art/_archive/goblin_sword/04-touch/base.png'), join(actor, '기준그림.png'))
  writeFileSync(join(art, '_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ palette: 'palettes/gray.gpl' }))
  const prompt = readFileSync(join(V4, 'design-v4.prompt.txt'), 'utf8')
  const colors = prompt.match(/^PALETTE: use only (.*?) on the walls/m)?.[1].match(/[\da-f]{6}/g) ?? []
  expect(colors).toHaveLength(24)
  const rgb = colors.map((hex) => hex.match(/../g)?.map((byte) => parseInt(byte, 16)).join(' '))
  writeFileSync(join(game, 'palettes/gray.gpl'), ['GIMP Palette', 'Name: V4', '#', ...rgb].join('\n') + '\n')
  const config: AppConfig = {
    games: [{ id: 'wall-test', path: game, name: 'Wall test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'wall-test', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const run = (script: string, ...args: string[]) => exec('python3', [join(MAKE, script), ...args], { timeout: 30_000 })
  const env: Record<string, string> = { WB_USER_DATA: userData }
  for (const [key, value] of Object.entries(process.env)) {
    if (key !== 'ELECTRON_RENDERER_URL' && key !== 'WB_USER_DATA' && value !== undefined) env[key] = value
  }
  const app = await electron.launch({ args: ['.'], cwd: APP, env }).catch((error: unknown) => {
    rmSync(root, { recursive: true, force: true })
    throw error
  })
  try {
    const page = await app.firstWindow()
    const capture = async (name: string) => {
      if (process.env.WB_FLOW2_CAPS) await page.screenshot({ path: join(process.env.WB_FLOW2_CAPS, name + '.png') })
    }
    const stages = page.getByRole('list', { name: '제작 단계', exact: true })
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first().click()
    const form = page.getByRole('main', { name: '새 에셋' })
    const wallKind = form.getByRole('button', { name: '벽 세트', exact: true })
    await expect(wallKind).toBeDisabled()
    await expect(wallKind).toHaveAccessibleDescription('게임 설정에서 시점을 쿼터뷰로 바꾸면 벽 세트를 만들 수 있습니다.')
    await form.getByRole('button', { name: '타일셋', exact: true }).click()
    await form.getByRole('button', { name: '세부 설정', exact: true }).click()
    await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    const detail = page.getByRole('dialog', { name: '자세히 정하기', exact: true })
    await detail.getByRole('radio', { name: /^쿼터뷰/ }).check()
    await expect.poll(() => JSON.parse(readFileSync(join(art, '_game.json'), 'utf8')).view).toBe('quarter')
    await form.getByRole('button', { name: '벽 세트', exact: true }).click()
    await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('stone_wall')
    await expect(form.getByRole('textbox', { name: '파일 ID', exact: true })).toHaveValue('stone_wall')
    const description = form.getByRole('textbox', { name: '설명', exact: true })
    await expect(form.getByRole('textbox', { name: '파일 ID', exact: true })).toHaveAttribute('placeholder', 'archive_wall')
    await capture('a02-wall-kind')
    await expect(description).toHaveAttribute('placeholder', /윗면은 얕고/)
    await description.fill('회색 돌벽')
    await detail.getByRole('button', { name: '초안으로 저장하고 자세히 정하기', exact: true }).click()
    await expect(detail.getByText('이 초안의 시점 · 쿼터뷰 / 한 칸 크기 · 32px')).toBeVisible()
    await expect(detail.getByRole('radiogroup', { name: '이 게임의 시점' })).toHaveCount(0)
    await expect(detail.getByRole('spinbutton', { name: '한 칸 크기 (px)' })).toHaveCount(0)
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    const list = page.getByRole('main', { name: '에셋 목록' })
    const wallFilter = list.getByRole('button', { name: '벽 세트 1', exact: true })
    await wallFilter.click()
    await expect(wallFilter).toHaveAttribute('aria-pressed', 'true')
    await list.locator('[data-card="make:stone_wall"]').click()
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
    expect(readFileSync(join(dir, 'requests/01-design.md'), 'utf8')).toContain('wall-ref-room.png')
    await expect(page.getByText('실행 기다림', { exact: true }).first()).toBeVisible()
    await expect(page.getByText(/실행을 눌러 다음 단계를 시작하세요/).first()).toBeVisible()
    await capture('a03-started')
    await run('status.py', 'prepare', dir)
    await run('status.py', 'start', dir, '01-design')
    mkdirSync(join(dir, '01-design'), { recursive: true })
    const candidate = '01-design/design-v1.png'
    copyFileSync(join(V4, 'design-v4.png'), join(dir, candidate))
    await run('pixel.py', dir, '--preview', candidate)
    await run('status.py', 'finish', dir, '01-design', 'needs_review', '--candidate', candidate)
    await expect(page.locator('.mk-candidates')).toHaveAttribute('data-view', 'original')
    await expect(page.getByText(/이 후보는 픽셀 변환\(02\)에서 실패합니다/)).toBeVisible()
    const repaint = /3번 뒤 모서리 · 틀보다 1\.67배 넓게.*조각을 다시 칠하세요/
    await expect(page.getByText(repaint)).toBeVisible()
    await page.getByText('윤곽이 다른 칸 보기', { exact: true }).click()
    const candidateOutline = page.getByRole('img', { name: '분홍색으로 표시한 윤곽 차이' })
    await candidateOutline.scrollIntoViewIfNeeded()
    await expect(candidateOutline).toBeInViewport({ ratio: 0.8 })
    await capture('a04-candidate')
    await page.getByRole('button', { name: /^후보 1로 진행/ }).click()
    await run('status.py', 'prepare', dir)
    const failed = spawnSync('python3', [join(MAKE, 'pixel.py'), dir], { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' })
    if (failed.error) throw failed.error
    expect(failed.status, failed.stderr).toBe(1)
    await expect(page.getByText(repaint).first()).toBeVisible()
    const failureOutline = page.getByRole('img', { name: '분홍색 칸을 손질하세요' })
    await expect(failureOutline).toBeInViewport({ ratio: 0.8 })
    const recover = page.getByRole('button', { name: '이대로 쓰기', exact: true })
    await expect(recover).toBeEnabled()
    await capture('a07-pixel-failed')
    await recover.click()
    await expect.poll(() => existsSync(join(dir, '03-clean/clean.png'))).toBe(true)
    const statusFile = () => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
    expect(statusFile().steps['02-pixel'].state).toBe('done')
    expect(statusFile().steps['02-pixel'].message).toMatch(repaint)
    await run('status.py', 'start', dir, '04-touch')
    await run('touch.py', dir)
    const checksFile = join(dir, '04-touch/checks.json')
    const before = JSON.parse(readFileSync(checksFile, 'utf8')) as { ok: boolean }[]
    expect(before.some((check) => !check.ok)).toBe(true)
    // Apply the archived v4 finish to the current conversion. The original
    // patch's before colors were recorded against the compressed corner.
    await exec('python3', ['-c', `
import json
import sys
from pathlib import Path
from touch import edits, load_rgba
from wall_geometry import slots

folder = Path(sys.argv[1])
settings = json.loads((folder / "spec.json").read_text())["wall"]
base = load_rgba(folder / "03-clean/clean.png")
atlas = load_rgba(Path(sys.argv[2]))
drawn = base.copy()
size = settings["tileSize"]
for i, (x, y) in enumerate(slots(settings)[1]):
    drawn[y:y + atlas.shape[0], x:x + size] = atlas[:, i * size:(i + 1) * size]
(folder / "04-touch/patches.json").write_text(json.dumps({"patches": edits(drawn, base)}))
`, dir, join(V4, 'v4-wall/walls.png')], { cwd: MAKE, timeout: 30_000 })
    await run('touch.py', dir)
    await run('status.py', 'finish', dir, '04-touch', 'needs_review', '--checks', join(dir, '04-touch/checks.json'),
      '--output', '04-touch/base.png', '손질한 픽셀 그림')
    await stages.getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
    const room = page.getByRole('img', { name: '인물을 세운 견본 방' })
    const zoom = page.getByRole('group', { name: '견본 방 확대' })
    await expect(room).toBeVisible()
    await zoom.getByRole('button', { name: '2배' }).click()
    await expect(zoom.getByRole('button', { name: '2배' })).toHaveAttribute('aria-pressed', 'true')
    const help = page.getByRole('button', { name: '이 화면 도움말', exact: true })
    await help.click()
    await expect(page.getByRole('region', { name: '이 화면 도움말' })).toContainText('조각 사이 돌 줄눈이 이어지나요?')
    await help.click()
    const notes = page.getByRole('region', { name: '손질 확인' })
    await notes.getByRole('button', { name: '고친 칸 보기', exact: true }).click()
    await page.getByText('디자인과 변환 결과 비교', { exact: true }).click()
    const compare = page.getByRole('group', { name: '픽셀 그림 비교', exact: true })
    const rawSheet = compare.getByRole('img', { name: '손질한 픽셀 그림', exact: true })
    const paint = compare.getByRole('img', { name: '고친 칸 표시', exact: true })
    await expect(paint).toBeVisible()
    expect(await paint.boundingBox()).toEqual(await rawSheet.boundingBox())
    await page.getByText('디자인과 변환 결과 비교', { exact: true }).click()
    await capture('a08-touch-review')
    await page.getByRole('button', { name: '확정', exact: true }).click()
    await run('status.py', 'prepare', dir)
    await run('wall.py', dir)
    await stages.getByRole('button', { name: /^\d+ 마무리(?: ·|$)/ }).click()
    await expect(page.getByRole('img', { name: '인물을 세운 견본 방' })).toBeVisible()
    await zoom.getByRole('button', { name: '4배' }).click()
    await expect(zoom.getByRole('button', { name: '4배' })).toHaveAttribute('aria-pressed', 'true')
    expect(readFileSync(join(dir, '04-touch/review/room.png'))).toEqual(readFileSync(join(dir, '05-wall/review/room.png')))
    await page.getByText('개별 벽 조각', { exact: true }).click()
    await expect(page.getByRole('img', { name: '낮은 벽 조각' })).toBeVisible()
    await page.getByText('개별 벽 조각', { exact: true }).click()
    await zoom.getByRole('button', { name: '2배' }).click()
    expect(JSON.parse(readFileSync(join(dir, 'wall.json'), 'utf8'))).toMatchObject({ columns: 6, low: { height: 16 } })
    const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
    expect(status.steps['05-wall'].state).toBe('needs_review')
    expect(status.steps['05-wall'].checks.every((check) => check.ok)).toBe(true)
    const registered = join(game, 'assets/characters/stone_wall')
    expect(existsSync(registered)).toBe(false)
    await expect(page.getByText(/견본 방에서 벽 이음과 인물 가림을 확인합니다\. 확정하면 게임에 들어갑니다/)).toBeVisible()
    await page.getByLabel('견본 방 그림').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })).toBeVisible()
    expect(existsSync(registered)).toBe(false)
    await capture('a10-finish-review')
    await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
    await expect.poll(() => ['walls.png', 'walls-low.png', 'wall.json'].every((file) => existsSync(join(registered, file)))).toBe(true)
    const record = join(dir, 'registered-v2.json')
    await expect.poll(() => existsSync(record)).toBe(true)
    expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({ kind: 'wall', revision: 1 })
    expect(existsSync(join(registered, 'walls.aseprite'))).toBe(false)

    const lowPath = join(dir, 'walls-low.png')
    const low = PNG.sync.read(readFileSync(lowPath))
    low.data[0] ^= 1
    const revised = PNG.sync.write(low)
    writeFileSync(lowPath, revised)
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
    const todo = page.getByRole('complementary', { name: '할 일 목록' })
    const review = todo.getByRole('region', { name: '내가 확인할 것', exact: true })
    const row = review.getByRole('button', { name: /stone_wall/ })
    await expect(row).toContainText('다시 만든 결과를 게임에 반영하세요')
    await row.click()
    await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
    await expect(row).toHaveCount(0)
    expect(readFileSync(join(registered, 'walls-low.png'))).toEqual(revised)
    expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({ kind: 'wall', revision: 2 })

    const unchanged = ['walls.png', 'wall.json'].map((file) => {
      const path = join(registered, file)
      return { file, path, mtimeMs: statSync(path).mtimeMs }
    })
    const installedLowPath = join(registered, 'walls-low.png')
    for (let pixel = 0; pixel < 86; pixel++) low.data[pixel * 4] ^= 2
    const gameEdit = PNG.sync.write(low)
    writeFileSync(installedLowPath, gameEdit)
    await expect(row).toBeVisible()
    await row.click()
    const preview = page.getByRole('region', { name: '등록 미리보기' })
    const files = preview.getByRole('listitem')
    await expect(files.filter({ hasText: 'walls-low.png · 유지 또는 보관 후 교체' })).toBeVisible()
    await expect(preview.getByText('바뀐 픽셀 86개', { exact: true })).toBeVisible()
    for (const { file } of unchanged) {
      await expect(files.filter({ hasText: `${file} · 그대로` })).toBeVisible()
    }
    await page.getByRole('button', { name: '게임 그림 그대로 두기(새 그림은 넣지 않음)', exact: true }).click()
    await expect(row).toHaveCount(0)
    expect(readFileSync(installedLowPath)).toEqual(gameEdit)

    const broken = Buffer.from('partially saved PNG')
    writeFileSync(installedLowPath, broken)
    await expect(row).toBeVisible()
    await row.click()
    await expect(page.getByText('비교 그림을 읽을 수 없습니다.', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: '새 제작 그림', exact: true })).toHaveJSProperty('naturalWidth', low.width)
    const apply = preview.getByRole('button', { name: '선택대로 게임에 다시 넣기', exact: true })
    await expect(apply).toBeDisabled()
    await preview.getByRole('combobox', { name: 'walls-low.png' }).selectOption('replace')
    await apply.click()
    await expect(row).toHaveCount(0)
    const receipt = page.getByRole('region', { name: '게임 원본 보관본' })
    await expect(receipt.getByRole('listitem')).toContainText('walls-low.png · 교체 · 옛 파일은 보관본으로')
    const backup = await receipt.locator('code').filter({ hasText: /^\.workbench\// }).innerText()
    expect(readFileSync(join(game, backup))).toEqual(broken)
    expect(readFileSync(installedLowPath)).toEqual(revised)
    expect(readFileSync(lowPath)).toEqual(revised)
    for (const { path, mtimeMs } of unchanged) expect(statSync(path).mtimeMs).toBe(mtimeMs)
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await list.locator('[data-card="registered:stone_wall"]').click()
    const header = page.getByRole('region', { name: '게임에 넣은 에셋', exact: true }).locator('.screen-head')
    await header.getByRole('button', { name: '고쳐서 다시 만들기', exact: true }).click()
    await expect(page.getByRole('group', { name: '어디부터 다시', exact: true })).toBeVisible()
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
