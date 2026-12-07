import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    test.setTimeout(120_000)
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
(d / "clean-tiles.png").write_bytes(working.read_bytes())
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
      const working = join(dir, '05-tileset/tiles.png')
      const decisions = join(dir, 'decisions.json')
      const originalDecisions = readFileSync(decisions)
      const status = () => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).steps['05-tileset']
      const manualBeforeConfirm = readFileSync(working)
      const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
      await expect(confirm).toBeEnabled()
      await confirm.click()
      await expect(page.getByText(/작업 PNG가 바뀌어 다시 검사했습니다/)).toBeVisible({ timeout: 45_000 })
      expect(readFileSync(decisions)).toEqual(originalDecisions)
      expect(readFileSync(working)).toEqual(manualBeforeConfirm)
      expect(PNG.sync.read(readFileSync(join(dir, 'tiles.png'))).data).toEqual(PNG.sync.read(manualBeforeConfirm).data)
      expect(status()).toMatchObject({ state: 'needs_review', checks: expect.arrayContaining([expect.objectContaining({ id: 'masks', ok: false })]) })
      await expect(confirm).toHaveCount(0)
      expect(existsSync(join(game, 'assets/characters/brush_tiles/tiles.png'))).toBe(false)
      const sheet = result.getByRole('button', { name: '타일 모음', exact: true })
      const tile = result.getByRole('button', { name: '타일 1, 가로 0 세로 0', exact: true })
      const redo = page.getByRole('region', { name: '다시 요청', exact: true })
      const redoMarked = redo.getByRole('button', { name: '표시한 타일 다시 요청', exact: true })
      await expect(sheet).toHaveAttribute('aria-pressed', 'true')
      await expect(tile).toHaveAttribute('aria-pressed', 'true')
      await expect(result.locator('rect[role="button"][aria-pressed="true"]')).toHaveCount(1)
      await expect(result.getByText('수정 표시를 확인한 뒤 「표시한 타일 다시 요청」을 누르세요.')).toBeVisible()
      await expect(redoMarked).toBeEnabled()
      await expect(redo.getByRole('button', { name: '이유만 적고 다시 요청', exact: true }))
        .toHaveAccessibleDescription(/재질 검사 실패가 그대로 남습니다/)
      const brush = result.getByRole('button', { name: '브러시 테스트' })
      await brush.click()
      const board = result.getByLabel('8×8 브러시 판', { exact: true })
      const info = result.getByLabel('브러시 칸 정보', { exact: true })
      await expect(board).toBeVisible()
      await expect(result.getByText(/안쪽 6×6/)).toBeVisible()
      for (const width of [1440, 1100]) {
        await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size, 960), width)
        await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width])
        await expect.poll(() => board.evaluate((element) => {
          const canvas = element.querySelector('canvas')!
          const stage = element.parentElement!
          const fitted = Math.max(1, Math.floor(Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height)))
          return element.clientWidth === canvas.width * fitted && element.clientHeight === canvas.height * fitted
        })).toBe(true)
        await expect.poll(() => result.locator('.mk-tileset-brush-stage').evaluate((stage) =>
          [stage.scrollWidth - stage.clientWidth, stage.scrollHeight - stage.clientHeight]
        )).toEqual([0, 0])
        const scale = await board.evaluate((element) => element.clientWidth / element.querySelector('canvas')!.width)
        await expect(result.getByLabel('브러시 배율')).toContainText(`${scale}배로 보는 중`)
      }
      await result.getByRole('button', { name: '1배', exact: true }).click()
      await board.scrollIntoViewIfNeeded()
      const bounds = await board.boundingBox()
      const canvasWidth = await board.locator('canvas').evaluate((canvas) => Number(canvas.getAttribute('width')))
      expect(bounds!.width).toBe(canvasWidth)
      await expect(result.getByLabel('브러시 배율')).toContainText('1배로 보는 중')
      await board.focus()
      await expect(info).toContainText('아래 재질')
      await result.getByRole('button', { name: '위 재질 칠하기' }).click()
      await board.press('Enter')
      await expect(info).toContainText('타일 1 · 이웃에 땅 없음')
      await expect(info).toContainText('재질 검사 실패')
      const failedCell = board.locator('svg > g').nth(3 * 8 + 3)
      await expect(failedCell).toHaveAttribute('data-failed', 'true')
      await expect(failedCell.locator('circle')).toBeVisible()
      await sheet.click()
      await tile.focus()
      await tile.press('Space')
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
      await expect(redoMarked).toBeDisabled()
      await tile.press('Enter')
      await expect(tile).toHaveAttribute('aria-pressed', 'true')
      await result.getByRole('button', { name: '표시 지우기' }).click()
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
      const choose = result.getByRole('button', { name: '이웃 보기·보정' })
      await choose.click()
      await expect(choose).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await result.getByRole('button', { name: '타일 2, 가로 1 세로 0', exact: true }).hover()
      await tile.click()
      const dialog = page.getByRole('dialog', { name: '타일 1 검사·보정' })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByText(/^이웃에 땅 없음/)).toBeVisible()
      await dialog.getByRole('button', { name: '닫기', exact: true }).click()
      await expect(choose).toHaveAttribute('aria-pressed', 'false')
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
      await expect(result.getByText(/분홍 테두리는 재질 검사 실패/)).toBeVisible()
      await result.getByRole('button', { name: '재질 기대 구역' }).click()
      await expect(result.getByText(/바깥 25%/)).toBeVisible()
      await brush.click()
      await board.focus()
      await expect(info).toContainText('타일 1 · 이웃에 땅 없음')

      const apply = dialog.getByRole('button', { name: '보정 적용·재검사' })
      const flip = dialog.getByRole('button', { name: '좌우 반전' })
      const source = readFileSync(join(dir, '04-touch/base.png'))
      const inspect = result.getByRole('button', { name: '실패 칸 고르기' })
      await inspect.click()
      await board.press('Enter')
      await expect(dialog.getByLabel('붙여 볼 이웃')).toBeVisible()
      await expect(dialog.getByText(/예상 불일치.*새 불일치/)).toBeVisible()
      await expect(dialog.getByText(/재질 검사를 통과해야/)).toBeVisible()
      const failure = (picture: string) => dialog.locator('figure').filter({ hasText: picture }).locator('.mk-tile-mask-failure')
      const beforeFailure = failure('보정 전')
      const afterFailure = failure('보정 후 예상')
      await expect(beforeFailure.first()).toBeAttached()
      const paths = (locator: typeof beforeFailure) => locator.evaluateAll((items) => items.map((item) => item.getAttribute('d')))
      const beforePaths = await paths(beforeFailure)
      expect(await paths(afterFailure)).toEqual(beforePaths)
      await expect(dialog.getByText(/재질 실패 픽셀.*보정 후에도/)).toBeVisible()
      await expect(dialog.getByText(/붉은 선은 맞지 않는 이웃 경계 픽셀/)).toBeVisible()
      await expect(dialog.locator('figure').filter({ hasText: '보정 전' }).locator('.mk-tile-seam-failure')).toBeAttached()
      const rotate = dialog.getByRole('button', { name: '시계 방향 90°' })
      if (view === 'quarter') {
        await expect(rotate).toHaveCount(0)
        await expect(dialog.getByText(/가로가 세로의 두 배/)).toBeVisible()
      } else {
        await expect(rotate).toBeVisible()
      }
      await flip.click()
      await expect(afterFailure.first()).toBeAttached()
      await dialog.getByRole('button', { name: '보정 초기화' }).click()
      expect(await paths(afterFailure)).toEqual(beforePaths)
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
      await (view === 'quarter' ? flip : rotate).click()
      await apply.click()
      await expect(dialog).toHaveCount(0)
      const notice = view === 'quarter' ? /타일 1을 좌우 반전했습니다.*되돌리려면/ : /타일 1을 시계 방향 90° 돌렸습니다.*되돌리려면.*3번/
      await expect(result.getByText(notice)).toBeVisible()
      const corrected = PNG.sync.read(readFileSync(working))
      const expected = Buffer.from(manual.data)
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < tileSize; col++) {
          const from = view === 'quarter' ? row * manual.width + tileSize - 1 - col : (h - 1 - col) * manual.width + row
          manual.data.copy(expected, (row * manual.width + col) * 4, from * 4, from * 4 + 4)
        }
      }
      expect(corrected.data).toEqual(expected)
      expect(readFileSync(join(dir, '04-touch/base.png'))).toEqual(source)
      expect(JSON.parse(readFileSync(join(dir, '05-tileset/applied-tile-transform.json'), 'utf8')).version).toBe(1)
      await expect.poll(() => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).steps['05-tileset'], {
        timeout: 45_000
      }).toMatchObject({ state: 'needs_review', checks: expect.arrayContaining([{ id: 'masks', ok: false, detail: expect.any(String), issues: expect.any(Array) }]) })
      await expect(result.getByText('수정 표시를 확인한 뒤 「표시한 타일 다시 요청」을 누르세요.')).toBeVisible()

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
      await expect(info).toContainText(view === 'quarter' ? '오른쪽 아래, 왼쪽 위에 땅' : '오른쪽, 왼쪽에 땅')

      const clean = readFileSync(join(dir, 'clean-tiles.png'))
      writeFileSync(working, clean)
      execFileSync('python3', [join(MAKE, 'tileset_edit.py'), dir, '--recheck'], { timeout: 30_000 })
      await expect(confirm).toBeEnabled()
      await confirm.click()
      const registered = join(game, 'assets/characters/brush_tiles/tiles.png')
      await expect.poll(() => existsSync(registered)).toBe(true)
      expect(PNG.sync.read(readFileSync(registered)).data).toEqual(PNG.sync.read(clean).data)
      const registeredAsset = page.getByRole('region', { name: '게임에 넣은 에셋', exact: true })
      await registeredAsset.getByRole('button', { name: '고쳐서 다시 만들기', exact: true }).click()
      await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: '완성', exact: true }).click()
      await sheet.click()
      await result.getByRole('button', { name: '이웃 보기·보정' }).click()
      await tile.click()
      await expect(dialog.getByText('확정한 타일셋은 마무리를 다시 요청한 뒤 보정할 수 있습니다.')).toBeVisible()
      await expect(apply).toHaveCount(0)
    } finally {
      await app.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
}

test('실패한 타일셋 디자인도 고친 후보를 「현재 후보 다시 검사」로 확인 대기에 올린다', async () => {
  test.setTimeout(120_000)
  const root = mkdtempSync(join(tmpdir(), 'wb-tileset-recheck-'))
  const game = join(root, 'game')
  const userData = join(root, 'userData')
  const dir = join(game, 'art/make/cellar_tiles')
  mkdirSync(userData)
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Recheck test"\n')
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 16 }))
  const config: AppConfig = {
    games: [{ id: 'recheck-test', path: game, name: 'Recheck test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'recheck-test', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  cpSync(join(APP, 'tests/unit/fixtures/maker/oak_tree'), dir, { recursive: true })
  const design = join(dir, '01-design/design-v1.png')
  const app = await (async () => {
    execFileSync('python3', ['-c', `
import sys
from pathlib import Path
from PIL import Image
d, make = map(Path, sys.argv[1:3])
sys.path[:0] = [str(make), str(make / "tests")]
import status
from tileset_samples import paint, settings

s = settings(layout=47, view="quarter", size=16)
spec = status.read_json(d / "spec.json")
del spec["prop"]
spec.update(kind="tileset", char=d.name, tileset=s)
spec["criteria"].update(grid={"cols": 16, "rows": 8}, outline="none",
                        palette={"file": None, "colors": ["#101010", "#a03030"]})
status.write_json_atomic(d / "spec.json", spec)
manifest_path = d / "requests/manifest.json"
manifest = status.read_json(manifest_path)
manifest.update(char=d.name, view="quarter", specSha256=status.sha256(d / "spec.json"))
manifest["steps"][-1] = {"id": "05-tileset", "file": "requests/05-tileset.md", "gate": True, "outDir": "05-tileset"}
(d / "requests/05-prop.md").rename(d / "requests/05-tileset.md")
status.write_json_atomic(manifest_path, manifest)
status.write_json_atomic(d / "decisions.json", {"version": 1, "char": d.name, "decisions": []})
status.prepare(d)
picture = paint(s, (16, 16, 16, 255), (160, 48, 48, 255))
Image.fromarray(picture).resize((picture.shape[1] * 4, picture.shape[0] * 4), Image.NEAREST).save(d / "good.png")
y, x = picture.shape[0] // 2, picture.shape[1] // 2
picture[y - 3:y + 3, x - 3:x + 3, 3] = 0
(d / "01-design").mkdir()
Image.fromarray(picture).resize((picture.shape[1] * 4, picture.shape[0] * 4), Image.NEAREST).save(d / "01-design/design-v1.png")
status.finish(d, "01-design", "failed", message="견본 면에 빈 칸이 있습니다.")
`, dir, MAKE], { timeout: 30_000 })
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
    await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:cellar_tiles"]').click()
    await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^\d+ 디자인/ }).click()
    const recheck = page.getByRole('button', { name: '현재 후보 다시 검사', exact: true })
    await expect(recheck).toBeEnabled()
    await expect(page.getByText(/검사 기준이 바뀌었으면 「현재 후보 다시 검사」로/)).toBeVisible()
    const state = () => (JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as { steps: Record<string, { state: string }> }).steps['01-design'].state

    await recheck.click()
    await expect(page.getByText(/통과한 후보가 없습니다\. .*면 안 빈 칸 \d+개/)).toBeVisible({ timeout: 45_000 })
    expect(state()).toBe('failed')

    // The user fixes the candidate file by hand, as the misfit message asks, then checks it again.
    writeFileSync(design, readFileSync(join(dir, 'good.png')))
    // An exclusion by eye outlives the recheck and keeps 「이대로 쓰기」 named beside it (2026-12-07 review).
    const checksFile = join(dir, '01-design/checks.json')
    writeFileSync(checksFile, JSON.stringify([{ id: 'visualExclusion', ok: false, candidate: '01-design/design-v1.png', detail: '참조와 재질 경계가 다릅니다.' }]))
    await recheck.click()
    await expect(page.getByText(/그림 판단으로 제외돼 있습니다\. 후보의 「이대로 쓰기」로 직접 고를 수 있습니다\./)).toBeVisible({ timeout: 45_000 })
    expect(state()).toBe('failed')
    await expect(page.getByText(/후보의 「이대로 쓰기」를 눌러 직접 고를 수도 있습니다\./)).toBeVisible()
    await expect(page.getByRole('button', { name: '이대로 쓰기', exact: true })).toBeVisible()

    writeFileSync(checksFile, '[]')
    await recheck.click()
    await expect.poll(state, { timeout: 45_000 }).toBe('needs_review')
    await expect(recheck).toHaveCount(0)
    await expect(page.getByRole('button', { name: /로 진행 \(1\)$/ })).toBeEnabled()
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
