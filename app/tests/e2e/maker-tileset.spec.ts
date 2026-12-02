import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { PNG } from 'pngjs'
import { mapCellPosition } from '../../src/shared/maker/map'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP = join(__dirname, '../..')
const MAKE = join(APP, '../tools/make')

for (const { tileSize, view } of [{ tileSize: 16, view: 'quarter' }, { tileSize: 64, view: 'side' }] as const) {
  test(`브러시의 실패 칸에서 보정하고, 미리 보기 뒤 손수정한 작업 PNG는 보존한다 (${view}, ${tileSize}px)`, async () => {
    test.setTimeout(90_000)
    const root = mkdtempSync(join(tmpdir(), 'wb-tileset-'))
    const game = join(root, 'game')
    const userData = join(root, 'userData')
    const dir = join(game, 'art/make/brush_tiles')
    const h = view === 'quarter' ? tileSize / 2 : tileSize
    const xEdit = tileSize / 2 - 1
    const yEdit = h / 2
    mkdirSync(userData)
    mkdirSync(join(game, 'art/make'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Brush test"\n')
    writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize }))
    const config: AppConfig = {
      games: [{ id: 'brush-test', path: game, name: 'Brush test', godotPath: null }],
      godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'brush-test', tab: 'assets', item: null }
    }
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    cpSync(join(APP, 'tests/unit/fixtures/maker/oak_tree'), dir, { recursive: true })
    const app = await (async () => {
      execFileSync('python3', ['-c', `
import sys
from pathlib import Path
from PIL import Image
d, make = map(Path, sys.argv[1:3])
size, view = int(sys.argv[3]), sys.argv[4]
sys.path[:0] = [str(make), str(make / "tests")]
import pixel, status, tileset
from tileset_samples import paint, settings

s = settings(layout=47, view=view, size=size)
spec = status.read_json(d / "spec.json")
del spec["prop"]
spec.update(kind="tileset", char=d.name, tileset=s)
spec["criteria"].update(grid={"cols": 16, "rows": 8}, outline="none",
                        palette={"file": None, "colors": ["#101010", "#a03030"]})
status.write_json_atomic(d / "spec.json", spec)
manifest_path = d / "requests/manifest.json"
manifest = status.read_json(manifest_path)
manifest.update(char=d.name, view=view, specSha256=status.sha256(d / "spec.json"))
manifest["steps"][-1] = {"id": "05-tileset", "file": "requests/05-tileset.md", "gate": True, "outDir": "05-tileset"}
(d / "requests/05-prop.md").rename(d / "requests/05-tileset.md")
status.write_json_atomic(manifest_path, manifest)
status.write_json_atomic(d / "decisions.json", {"version": 1, "char": d.name, "decisions": []})
status.prepare(d)
(d / "04-touch").mkdir()
Image.fromarray(paint(s, (16, 16, 16, 255), (160, 48, 48, 255))).save(d / "04-touch/base.png")
for step in manifest["steps"][:-1]:
    status.finish(d, step["id"], "done")
tileset.run(d)
working = d / "05-tileset/tiles.png"
atlas = pixel.load_rgba(working)
_, height = tileset.tile_size(s)
first = atlas[:height, :size]
first[first[..., 3] == 255] = (16, 16, 16, 255)
first[height // 2, size // 2 - 2] = (160, 48, 48, 255)
Image.fromarray(atlas).save(working)
`, dir, MAKE, String(tileSize), view], { timeout: 30_000 })
      const env: Record<string, string> = { WB_USER_DATA: userData }
      for (const [key, value] of Object.entries(process.env)) {
        if (key !== 'ELECTRON_RENDERER_URL' && key !== 'WB_USER_DATA' && value !== undefined) env[key] = value
      }
      return electron.launch({ args: ['.'], cwd: APP, env })
    })().catch((error: unknown) => {
      rmSync(root, { recursive: true, force: true })
      throw error
    })
    try {
      const page = await app.firstWindow()
      await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:brush_tiles"]').click()
      await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^\d+ 마무리/ }).click()
      const result = page.getByRole('region', { name: '타일셋 마무리' })
      const brush = result.getByRole('button', { name: '브러시 테스트' })
      await brush.click()
      const board = result.getByLabel('8×8 브러시 판', { exact: true })
      const info = result.getByLabel('브러시 칸 정보', { exact: true })
      await expect(board).toBeVisible()
      await expect(result.getByText(/안쪽 6×6/)).toBeVisible()
      for (const width of [1440, 1100]) {
        await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size, 960), width)
        await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width])
        const scale = await board.evaluate((element) => element.clientWidth / element.querySelector('canvas')!.width)
        expect(Number.isInteger(scale) && scale >= 1).toBe(true)
        if (width === 1440) {
          await expect.poll(() => result.locator('.mk-tileset-brush-stage').evaluate((stage) =>
            [stage.scrollWidth - stage.clientWidth, stage.scrollHeight - stage.clientHeight]
          )).toEqual([0, 0])
        }
      }
      await result.getByRole('button', { name: '1배', exact: true }).click()
      await board.scrollIntoViewIfNeeded()
      const bounds = await board.boundingBox()
      const canvasWidth = await board.locator('canvas').evaluate((canvas) => Number(canvas.getAttribute('width')))
      expect(bounds!.width).toBe(canvasWidth)
      await board.focus()
      await expect(info).toContainText('아래 재질')
      await result.getByRole('button', { name: '위 재질 칠하기' }).click()
      await board.press('Enter')
      await expect(info).toContainText('타일 1 · 연결 값 0 (00000000)')
      await expect(info).toContainText('재질 검사(masks) 실패')
      const sheet = result.getByRole('button', { name: '타일 모음', exact: true })
      await sheet.click()
      const tile = result.getByRole('button', { name: '타일 1, 가로 0 세로 0', exact: true })
      await tile.focus()
      await tile.press('Space')
      await expect(tile).toHaveAttribute('aria-pressed', 'true')
      await tile.press('Enter')
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
      await result.getByRole('button', { name: '재질 기대 구역' }).click()
      await expect(result.getByText(/바깥 25%/)).toBeVisible()
      await brush.click()
      await board.focus()
      await expect(info).toContainText('타일 1 · 연결 값 0')

      const dialog = page.getByRole('dialog', { name: '타일 1 검사·보정' })
      const apply = dialog.getByRole('button', { name: '보정 적용·재검사' })
      const flip = dialog.getByRole('button', { name: '좌우 반전' })
      const working = join(dir, '05-tileset/tiles.png')
      const source = readFileSync(join(dir, '04-touch/base.png'))
      const originalDecisions = readFileSync(join(dir, 'decisions.json'))
      const inspect = result.getByRole('button', { name: '실패 칸 고르기' })
      await inspect.click()
      await board.press('Enter')
      await expect(dialog.getByLabel('붙여 볼 이웃')).toBeVisible()
      await expect(dialog.getByText(/예상 불일치.*새 불일치/)).toBeVisible()
      await expect(dialog.getByText(/재질 검사\(masks\)를 통과해야/)).toBeVisible()
      const rotate = dialog.getByRole('button', { name: '시계 방향 90°' })
      if (view === 'quarter') {
        await expect(rotate).toHaveCount(0)
        await expect(dialog.getByText(/가로가 세로의 두 배/)).toBeVisible()
      } else {
        await expect(rotate).toBeVisible()
      }
      await flip.click()
      const manual = PNG.sync.read(readFileSync(working))
      manual.data.set([160, 48, 48, 255], (yEdit * manual.width + xEdit) * 4)
      const manualPng = PNG.sync.write(manual)
      writeFileSync(working, manualPng)
      await apply.click()
      await expect(dialog.getByRole('alert')).toContainText('미리 보기 뒤 작업 PNG가 바뀌었습니다')
      expect(readFileSync(working)).toEqual(manualPng)
      expect(readFileSync(join(dir, 'decisions.json'))).toEqual(originalDecisions)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(board).toBeFocused()
      const pos = (await board.boundingBox())!
      const [x, y] = mapCellPosition({ view, tileSize, size: [8, 8] }, 3, 3)
      await page.mouse.click(pos.x + x + tileSize / 2, pos.y + y + h / 2)
      await flip.click()
      await apply.click()
      await expect(dialog).toHaveCount(0)
      const corrected = PNG.sync.read(readFileSync(working))
      const expected = Buffer.from(manual.data)
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < tileSize; col++) {
          const from = (row * manual.width + tileSize - 1 - col) * 4
          manual.data.copy(expected, (row * manual.width + col) * 4, from, from + 4)
        }
      }
      expect(corrected.data).toEqual(expected)
      expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(source)
      expect(JSON.parse(readFileSync(join(dir, '05-tileset/applied-tile-transform.json'), 'utf8')).version).toBe(1)
      await expect.poll(() => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).steps['05-tileset'], {
        timeout: 45_000
      }).toMatchObject({ state: 'needs_review', checks: expect.arrayContaining([{ id: 'masks', ok: false, detail: expect.any(String), issues: expect.any(Array) }]) })
      await expect(result.getByText(/재질 검사\(masks\) 실패 · 확정하려면/)).toBeVisible()

      if (await brush.getAttribute('aria-pressed') === 'false') await brush.click()
      const one = result.getByRole('button', { name: '1배', exact: true })
      if (await one.getAttribute('aria-pressed') === 'false') await one.click()
      await result.getByRole('button', { name: '판 비우기' }).click()
      await board.focus()
      await expect(info).toContainText('아래 재질')
      await result.getByRole('button', { name: '위 재질 칠하기' }).click()
      const [xx, yy] = mapCellPosition({ view, tileSize, size: [8, 8] }, 5, 3)
      await board.scrollIntoViewIfNeeded()
      const brushPos = (await board.boundingBox())!
      await page.mouse.move(brushPos.x + x + tileSize / 2, brushPos.y + y + h / 2)
      await page.mouse.down()
      await page.mouse.move(brushPos.x + xx + tileSize / 2, brushPos.y + yy + h / 2)
      await page.mouse.up()
      await page.mouse.move(brushPos.x + (x + xx + tileSize) / 2, brushPos.y + (y + yy + h) / 2)
      await expect(info).toContainText('연결 값 68 (01000100)')
    } finally {
      await app.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
}
