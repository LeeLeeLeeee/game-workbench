import { legacyStaticSpec } from '../fixtures/maker'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { emptyDecisions, type StatusFile } from '../../src/shared/maker/files'
import type { MapSettings } from '../../src/shared/maker/map'
import { buildManifest, buildRequests } from '../../src/shared/maker/mapRequests'
import { newSpec } from '../../src/shared/maker/spec'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'
import { launchApp } from '../fixtures/launch'

const APP_DIR = join(__dirname, '..', '..')
const ROOM = 'painted_room'
const KIT = 'garden_tiles'
const GREEN = 'color:#205020'
const PURPLE = 'color:#6a326a'
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

function write(path: string, content: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function image(path: string, width: number, height: number, color: (x: number, y: number) => number) {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) png.data.writeUInt32BE(color(x, y), (y * width + x) * 4)
  }
  write(path, PNG.sync.write(png))
}

function fixture(root: string) {
  const game = join(root, 'game')
  const room = join(game, 'art/make', ROOM)
  const kit = join(game, 'art/make', KIT)
  const userData = join(root, 'userData')
  const at = new Date().toISOString()
  const map: MapSettings = { size: [8, 8], tileSize: 16, view: 'top-down', tilesets: [], props: [], description: '지형 비교' }
  const tileSettings: TilesetSettings = {
    tileSize: 16, view: map.view, layout: 16,
    upper: { source: 'words', description: '풀' }, lower: { source: 'words', description: '흙' }
  }
  const mapSpec = newSpec(ROOM, { kind: 'map', map }, at)
  const kitSpec = legacyStaticSpec(KIT, { kind: 'tileset', tileset: tileSettings }, at)
  if (!mapSpec.ok || !kitSpec.ok) throw new Error('Invalid terrain fixture')
  const spec = { ...mapSpec.value, criteria: {
    ...mapSpec.value.criteria, palette: { file: null, colors: ['#205020', '#6a326a'] }
  } }
  const specText = JSON.stringify(spec)
  write(join(room, 'spec.json'), specText)
  write(join(kit, 'spec.json'), JSON.stringify(kitSpec.value))
  write(join(game, 'project.godot'), '[application]\nconfig/name="Terrain Test"\n')
  const config: AppConfig = {
    games: [{ id: 'terrain', path: game, name: 'Terrain Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'terrain', tab: 'assets', item: null }
  }
  write(join(userData, 'config.json'), JSON.stringify(config))

  const requests = buildRequests(spec)
  for (const request of requests.steps) write(join(room, request.file), request.markdown)
  const manifest = JSON.stringify(buildManifest(requests, at, sha256(specText), map.view, map.tileSize))
  write(join(room, 'requests/manifest.json'), manifest)
  const progress: StatusFile = { version: 1, char: ROOM, manifestSha256: sha256(manifest), updatedAt: at, steps: {} }
  const makeStep = (state: 'done' | 'needs_review' | 'pending') => ({
    state, attempt: 1, startedAt: null, endedAt: null, handled: [], outputs: [], candidates: [], checks: [], message: null
  })
  progress.steps['01-design'] = { ...makeStep('done'), outputs: [{ file: '01-design/a.png', label: '고른 디자인' }] }
  progress.steps['02-pixel'] = { ...makeStep('needs_review'), outputs: [{ file: '02-pixel/pixel.png', label: '칸 색상표' }] }
  progress.steps['05-map'] = makeStep('pending')
  write(join(room, 'status.json'), JSON.stringify(progress))
  write(join(room, 'decisions.json'), JSON.stringify(emptyDecisions(ROOM)))
  image(join(room, '01-design/a.png'), 128, 128, (x) => x < 64 ? 0x805030ff : 0x205020ff)
  image(join(room, '02-pixel/pixel.png'), 8, 8, () => 0x205020ff)
  const terrain = Array.from({ length: 8 }, () => Array<string>(8).fill(GREEN))
  terrain[0][1] = PURPLE
  write(join(room, '02-pixel/terrain.json'), JSON.stringify({
    version: 1, terrains: [{ id: GREEN, name: '풀색', color: '#205020' }, { id: PURPLE, name: '보라', color: '#6a326a' }],
    terrain, edits: [{ x: 1, y: 0, terrain: PURPLE }]
  }))
  write(join(kit, 'status.json'), JSON.stringify({ ...progress, char: KIT, steps: { '05-tileset': makeStep('done') } }))
  write(join(kit, 'tileset.json'), JSON.stringify({
    ...tileSettings, version: 1, columns: 8, tileWidth: 16, tileHeight: 16, pairs: 0, mismatches: [], tiles: tileEntries(tileSettings)
  }))
  image(join(kit, 'tiles.png'), 128, 32, (x, y) => y >= 16 && x >= 112 ? 0x205020ff : 0x805030ff)
  return { room, userData }
}

test('compares tileset classification and keeps existing and new paint through apply and confirmation', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-terrain-comparison-'))
  let app: ElectronApplication | undefined
  try {
    const { room, userData } = fixture(root)
    const testApp = join(root, 'app')
    cpSync(join(APP_DIR, 'out'), join(testApp, 'out'), { recursive: true })
    // The app reads resources/icon.png at start (7089da3f); without it the window never opens.
    cpSync(join(APP_DIR, 'resources'), join(testApp, 'resources'), { recursive: true })
    cpSync(join(APP_DIR, 'package.json'), join(testApp, 'package.json'))
    symlinkSync(join(APP_DIR, 'node_modules'), join(testApp, 'node_modules'), 'dir')
    symlinkSync(join(APP_DIR, '..', 'tools'), join(root, 'tools'), 'dir')
    app = await launchApp(userData, { cwd: testApp })
    const page = await app.firstWindow()
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${ROOM}"]`).click()
    const review = page.getByRole('region', { name: '칸 색상표 확인', exact: true })
    const split = review.getByRole('slider', { name: '비교 분할선' })
    await expect(split).toHaveAttribute('aria-valuenow', '50')
    await split.press('ArrowRight')
    await expect(split).toHaveAttribute('aria-valuenow', '52')
    const edit = review.getByRole('button', { name: '칸 편집', exact: true })
    await expect.poll(async () => (await edit.boundingBox())?.height).toBe(36)
    await edit.click()
    await review.getByRole('group', { name: '칠할 지형', exact: true }).locator(`[data-pick=\"${GREEN}\"]`).click()
    await review.getByRole('button', { name: '지형 칸', exact: true }).press('Enter')
    await review.getByRole('group', { name: '등록 타일셋' }).locator(`[data-pick="${KIT}"]`).click()
    const compare = review.getByRole('button', { name: '타일셋 두 재질로 다시 나누기' })
    const terrainPath = join(room, '02-pixel/terrain.json')
    const decisionPath = join(room, 'decisions.json')
    const before = readFileSync(terrainPath, 'utf8')
    const decisions = readFileSync(decisionPath, 'utf8')

    await compare.click()
    const dialog = page.getByRole('dialog', { name: '두 재질로 다시 나눈 결과' })
    const current = dialog.getByRole('img', { name: '현재 칸 색상표', exact: true })
    const proposal = dialog.getByRole('img', { name: '다시 나눈 칸 색상표', exact: true })
    await expect(dialog.getByRole('img', { name: '고른 방 콘셉트' })).toHaveJSProperty('naturalWidth', 128)
    await expect(dialog.getByText('현재와 다른 칸 62개', { exact: true })).toBeVisible()
    await expect(dialog.getByText('손으로 칠한 칸 2개 유지', { exact: true })).toBeVisible()
    for (const name of ['바닥', '색 2', '풀', '흙']) {
      await expect(dialog.getByText(name, { exact: true })).toBeVisible()
    }
    await expect(current.locator('[data-cell="2,0"]')).toHaveAttribute('data-terrain', GREEN)
    await expect(proposal.locator('[data-cell="2,0"]')).toHaveAttribute('data-terrain', 'words:흙')
    await expect(proposal.locator('[data-cell="0,0"]')).toHaveAttribute('data-terrain', GREEN)
    await expect(proposal.locator('[data-cell="1,0"]')).toHaveAttribute('data-terrain', PURPLE)
    const green = await current.locator('[data-cell="0,0"]').getAttribute('fill')
    expect(await proposal.locator('[data-cell="0,0"]').getAttribute('fill')).toBe(green)
    expect(await proposal.locator('[data-cell="4,0"]').getAttribute('fill')).not.toBe(green)
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(dialog).toHaveCount(0)
    expect(readFileSync(terrainPath, 'utf8')).toBe(before)
    expect(readFileSync(decisionPath, 'utf8')).toBe(decisions)

    await compare.click()
    await dialog.getByRole('button', { name: '적용', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(edit).toHaveAttribute('aria-pressed', 'true')
    await expect(edit).toHaveAccessibleDescription('미확정 칸 63')
    const pixelState = () => JSON.parse(readFileSync(join(room, 'status.json'), 'utf8')).steps['02-pixel'].state
    expect(pixelState()).toBe('needs_review')
    expect(readFileSync(terrainPath, 'utf8')).toBe(before)
    expect(readFileSync(decisionPath, 'utf8')).toBe(decisions)

    await review.getByRole('group', { name: '칠할 지형', exact: true }).locator(`[data-pick=\"words:풀\"]`).click()
    const cell = review.getByRole('button', { name: '지형 칸', exact: true })
    await cell.press('ArrowRight')
    await cell.press('ArrowRight')
    await cell.press('Enter')
    await page.getByRole('button', { name: /^칸 색상표 확정/ }).click()
    await expect.poll(pixelState).toBe('done')
    expect(JSON.parse(readFileSync(terrainPath, 'utf8'))).toMatchObject({
      classifiedTileset: KIT,
      terrainReviewSettings: { links: [{ name: KIT, upper: 'words:풀', lower: 'words:흙' }] }
    })
    expect(JSON.parse(readFileSync(terrainPath, 'utf8')).terrain[0]).toEqual([
      GREEN, PURPLE, 'words:풀', 'words:흙', 'words:풀', 'words:풀', 'words:풀', 'words:풀'
    ])
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
