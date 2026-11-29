import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import type { AppConfig } from '../../src/shared/types'
import type { StatusFile } from '../../src/shared/maker/files'
import { MANUAL_AGENTS } from './agents-off'

const APP = resolve(__dirname, '../..')
const MAKE = resolve(APP, '../tools/make')

test('쿼터뷰 벽 세트를 요청하고 높은 벽과 낮은 벽을 견본 방에서 확인한다', async () => {
  test.setTimeout(90_000)
  const root = mkdtempSync(join(tmpdir(), 'wb-wall-e2e-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const art = join(game, 'art/make')
  const dir = join(art, 'stone_wall')
  for (const path of [userData, art, join(game, '.workbench'), join(game, 'palettes')]) mkdirSync(path, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Wall test"\n')
  writeFileSync(join(art, '_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ palette: 'palettes/gray.gpl' }))
  writeFileSync(join(game, 'palettes/gray.gpl'), 'GIMP Palette\nName: Gray\n#\n96 96 96 dark\n128 128 128 middle\n160 160 160 cap\n')
  const config: AppConfig = {
    games: [{ id: 'wall-test', path: game, name: 'Wall test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'wall-test', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const run = (script: string, ...args: string[]) => execFileSync('python3', [join(MAKE, script), ...args], { encoding: 'utf8' })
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
    const stages = page.getByRole('list', { name: '제작 단계', exact: true })
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first().click()
    const form = page.getByRole('main', { name: '새 에셋' })
    await expect(form.getByRole('button', { name: '벽 세트', exact: true })).toHaveCount(0)
    await expect(form.getByText('게임 설정에서 시점을 쿼터뷰로 바꾸면 벽 세트를 만들 수 있습니다.')).toBeVisible()
    await form.getByRole('button', { name: '타일셋', exact: true }).click()
    await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
    const detail = page.getByRole('dialog', { name: '자세히 정하기', exact: true })
    await detail.getByRole('radio', { name: /^쿼터뷰/ }).check()
    await expect.poll(() => JSON.parse(readFileSync(join(art, '_game.json'), 'utf8')).view).toBe('quarter')
    await form.getByRole('button', { name: '벽 세트', exact: true }).click()
    await form.getByRole('textbox', { name: '이름', exact: true }).fill('stone_wall')
    const description = form.getByRole('textbox', { name: '설명', exact: true })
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
    run('status.py', 'prepare', dir)
    run('status.py', 'start', dir, '01-design')
    mkdirSync(join(dir, '01-design'), { recursive: true })
    copyFileSync(join(dir, 'wall-ref.png'), join(dir, '01-design/design-v1.png'))
    run('status.py', 'finish', dir, '01-design', 'needs_review', '--candidate', '01-design/design-v1.png')
    await page.getByRole('button', { name: /^후보 1로 진행/ }).click()
    run('status.py', 'prepare', dir)
    run('pixel.py', dir)
    run('status.py', 'start', dir, '04-touch')
    run('touch.py', dir)
    run('status.py', 'finish', dir, '04-touch', 'needs_review', '--checks', join(dir, '04-touch/checks.json'),
      '--output', '04-touch/base.png', '손질한 픽셀 그림')
    await stages.getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
    await page.getByRole('button', { name: '픽셀 그림 확정', exact: true }).click()
    run('status.py', 'prepare', dir)
    run('wall.py', dir)
    await stages.getByRole('button', { name: /^\d+ 마무리(?: ·|$)/ }).click()
    await expect(page.getByRole('img', { name: '인물을 세운 견본 방' })).toBeVisible()
    await expect(page.getByRole('img', { name: '낮은 벽 조각' })).toBeVisible()
    expect(JSON.parse(readFileSync(join(dir, 'wall.json'), 'utf8'))).toMatchObject({ columns: 6, low: { height: 16 } })
    const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
    expect(status.steps['05-wall'].state).toBe('needs_review')
    expect(status.steps['05-wall'].checks.every((check) => check.ok)).toBe(true)
    const registered = join(game, 'assets/characters/stone_wall')
    expect(existsSync(registered)).toBe(false)
    await expect(page.getByText(/견본 방에서 벽 이음과 인물 가림을 확인합니다\. 확정하면 게임에 들어갑니다/)).toBeVisible()
    await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()
    await expect.poll(() => ['walls.png', 'walls-low.png', 'wall.json'].every((file) => existsSync(join(registered, file)))).toBe(true)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
