import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')

test('맵 낙서를 그리고 저장한 후보를 고치는 동안 보낸 첨부를 유지한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-doodle-'))
  const game = join(root, 'game')
  const dir = join(game, 'art/make/doodle_map')
  const userData = join(root, 'userData')
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(userData)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Doodle Test"\n')
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
  const config: AppConfig = {
    games: [{ id: 'doodle', path: game, name: 'Doodle Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'doodle', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).flatMap(([key, value]) =>
    key !== 'ELECTRON_RENDERER_URL' && value !== undefined ? [[key, value]] : []))
  const app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  const read = (path: string) => readFileSync(join(dir, path), 'utf8')
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 1000))
    const newButton = page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first()
    await newButton.click()
    const form = page.getByRole('main', { name: '새 에셋' })
    await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: '맵', exact: true }).click()
    await form.getByRole('textbox', { name: '이름', exact: true }).fill('doodle_map')
    await form.getByRole('textbox', { name: '설명', exact: true }).fill('숲 안의 작은 마을')
    await form.getByRole('button', { name: '기본 팔레트 만들기 (24색)', exact: true }).click()
    await form.getByLabel('가로 칸', { exact: true }).fill('128')
    await form.getByLabel('세로 칸', { exact: true }).fill('128')
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const drawing = form.getByLabel('방 배치 낙서 캔버스', { exact: true })
    await expect(drawing).toHaveAttribute('width', '128')
    const fitWidth = (await drawing.boundingBox())!.width
    await form.getByRole('button', { name: '확대', exact: true }).click()
    await expect.poll(async () => (await drawing.boundingBox())!.width).toBeGreaterThan(fitWidth)
    await form.getByRole('button', { name: '맞춤', exact: true }).click()
    await form.getByRole('button', { name: '벽', exact: true }).click()
    await form.getByRole('button', { name: '네모 채우기', exact: true }).click()
    await drawing.scrollIntoViewIfNeeded()
    const bounds = (await drawing.boundingBox())!
    const box = (x: number, y: number) => ({ x: bounds.x + (x + 0.5) * bounds.width / 128, y: bounds.y + (y + 0.5) * bounds.height / 128 })
    const start = box(0, 0)
    const end = box(1, 1)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y)
    await page.mouse.up()
    await form.getByRole('button', { name: '한 획 되돌리기', exact: true }).click()
    await form.getByRole('button', { name: '1칸 붓', exact: true }).click()
    await drawing.click({ position: { x: 1, y: 1 } })
    await form.getByLabel('벽 색 뜻 (선택)', { exact: true }).fill('낮은 돌담')
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
    const first = read('requests/manifest.json')
    expect(first).toContain('layout-ref.png')
    const { roomDoodle } = JSON.parse(first)
    expect(JSON.parse(read(roomDoodle.path)).cells).toEqual([{ x: 0, y: 0, key: 'structure:wall' }])
    expect(read('requests/01-design.md')).toContain('낮은 돌담')
    expect(read('requests/05-map.md')).toContain('프롭의 발판 전체')

    const now = new Date().toISOString()
    const record = { state: 'pending', attempt: 0, startedAt: null, endedAt: null, handled: [], candidates: [], outputs: [], checks: [], message: null }
    const candidate = '01-design/design-v1.png'
    mkdirSync(join(dir, '01-design'))
    const image = new PNG({ width: 64, height: 64 })
    image.data.fill(255)
    writeFileSync(join(dir, candidate), PNG.sync.write(image))
    writeFileSync(join(dir, 'status.json'), JSON.stringify({
      version: 1, char: 'doodle_map', updatedAt: now, manifestSha256: createHash('sha256').update(first).digest('hex'),
      steps: {
        '01-design': { ...record, state: 'needs_review', attempt: 1, startedAt: now, endedAt: now, candidates: [candidate] },
        '02-pixel': record, '05-map': record
      }
    }))
    const panel = page.getByRole('region', { name: '다시 요청', exact: true })
    await panel.getByText('방 배치 낙서 고치기', { exact: true }).click()
    await panel.getByRole('button', { name: '출입구', exact: true }).click()
    await panel.getByLabel('방 배치 낙서 캔버스', { exact: true }).click({ position: { x: 10, y: 10 } })
    const retry = panel.getByRole('button', { name: '다시 요청', exact: true })
    await panel.getByLabel('고칠 점', { exact: true }).fill('길을 출입구와 이어요.')
    await expect(retry).toBeDisabled()
    await panel.getByRole('button', { name: '낙서 저장', exact: true }).click()
    await expect(retry).toBeEnabled()
    expect(read('requests/manifest.json')).toBe(first)
    await retry.click()
    await expect.poll(() => JSON.parse(read('requests/manifest.json')).roomDoodle.revision).toBe(2)
    const next = read('requests/manifest.json')
    expect(JSON.parse(read(JSON.parse(next).roomDoodle.path)).cells).toEqual([
      { x: 0, y: 0, key: 'structure:wall' },
      expect.objectContaining({ key: 'structure:entrance' })
    ])
    expect(JSON.parse(read('decisions.json')).decisions.at(-1)).toMatchObject({
      step: '01-design', kind: 'redo', roomDoodleManifestSha256: createHash('sha256').update(next).digest('hex')
    })
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
