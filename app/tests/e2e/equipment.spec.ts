import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import { MANUAL_AGENTS } from './agents-off'

const APP = join(__dirname, '../..')

test('equipment swaps and edits a moving grip without moving the stage', async () => {
  const overnight = join(homedir(), 'agent-lab/games/.wb-overnight')
  mkdirSync(overnight, { recursive: true })
  const root = mkdtempSync(join(overnight, 'w19-3b-equipment-'))
  const game = join(root, 'game')
  const registry = join(game, 'assets/characters')
  const asset = join(registry, 'hero')
  const manifest = join(asset, 'asset.json')
  const userData = join(root, 'userData')
  mkdirSync(asset, { recursive: true })
  mkdirSync(join(game, '.workbench'))
  mkdirSync(userData)
  const put = (file: string, value: object) => writeFileSync(file, JSON.stringify(value))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Equipment Test"\n')
  put(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null })
  const body = [24, 48, 144, 255]
  const pick = [220, 48, 30, 255]
  const sword = [80, 210, 48, 255]
  const attack = new PNG({ width: 16, height: 8 })
  attack.data.set(body, (3 * 16 + 2) * 4)
  attack.data.set(body, (4 * 16 + 8 + 3) * 4)
  writeFileSync(join(asset, 'attack.png'), PNG.sync.write(attack))
  put(manifest, {
    version: 1, kind: 'character', swapWeapon: true,
    motions: { attack: { frameWidth: 8, frameHeight: 8, frameCount: 2, hand: {
      version: 1, source: 'rig', frames: [{ at: [2, 3], pose: 'held', layer: 'front' }, null]
    } } }
  })
  const imported = join(registry, 'imported')
  mkdirSync(imported)
  writeFileSync(join(imported, 'attack.png'), PNG.sync.write(attack))
  put(join(imported, 'asset.json'), {
    version: 1, kind: 'character',
    motions: { attack: { frameWidth: 8, frameHeight: 8, frameCount: 2 } }
  })
  put(join(imported, '.workbench-registration'), {
    version: 1, source: { type: 'asset-tool', libraryId: 'fixture', assetId: 'imported', exportVersion: 1 }
  })
  for (const [name, size, color] of [['pick', 16, pick], ['sword', 32, sword]] as const) {
    const dir = join(registry, name)
    mkdirSync(dir)
    const sheet = `${name}.poses.png`
    const png = new PNG({ width: size * 4, height: size })
    const poses = Object.fromEntries(WEAPON_POSES.map((pose, cell) => {
      const gripPixel = (4 * png.width + cell * size + 3) * 4
      png.data.set(color, gripPixel)
      if (name === 'pick' && pose === 'raised') png.data.set(color, gripPixel + 4)
      return [pose, { cell, grip: [3, 4], tip: [7, 8], angle: WEAPON_POSE_ANGLES[pose] }]
    }))
    put(join(dir, 'asset.json'), { version: 1, kind: 'item', ...(name === 'pick' ? { displayName: '광부 곡괭이' } : {}) })
    put(join(dir, 'item.json'), { size, poseSet: { version: 1, sheet, poses, madeFor: name === 'pick' ? 'hero' : 'other' } })
    writeFileSync(join(dir, sheet), PNG.sync.write(png))
  }
  const config: AppConfig = {
    games: [{ id: 'equipment', path: game, name: 'Equipment Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'equipment', tab: 'assets', item: 'hero' }
  }
  put(join(userData, 'config.json'), config)
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  const app = await electron.launch({ args: ['.'], cwd: APP, env: { ...env, WB_USER_DATA: userData } })
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 960 })
    const releaseWeapons = await app.evaluateHandle(({ ipcMain }, channel) => {
      type Handler = (...args: unknown[]) => unknown
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers
      const original = handlers.get(channel)!
      const ready = new Promise<void>((resolve) => ipcMain.once('test:release-weapons', () => resolve()))
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (...args) => {
        await ready
        return original(...args)
      })
      return () => ipcMain.emit('test:release-weapons')
    }, IPC.weaponItems)
    await page.reload()
    await expect(page.getByText('에셋을 불러오는 중…')).toBeVisible()
    await expect(page.locator('.as-stage')).toHaveCount(0)
    await releaseWeapons.evaluate((release) => release())

    const side = page.getByRole('complementary', { name: '옆 패널' })
    await side.getByRole('button', { name: '장비', exact: true }).click()
    await expect(side.getByRole('button', { name: '빛', exact: true })).toHaveCount(0)
    const weapon = side.getByRole('combobox', { name: '들 무기' })
    await expect(weapon).toBeEnabled()
    await expect(weapon.locator('option')).toHaveText(['없음', '광부 곡괭이', 'sword'])
    const player = page.getByRole('main', { name: '그림 작업 공간' })
    await player.getByRole('button', { name: /^프레임 1,/ }).click()
    const canvas = player.getByRole('img', { name: /번 프레임/ })
    await expect(player.locator('.as-actual canvas')).toHaveAttribute('width', '72')
    const boxes = async () => Promise.all([
      player.locator('.as-stage').boundingBox(),
      canvas.boundingBox(),
      player.locator('.as-actual canvas').boundingBox(),
    ])
    await expect(side).toContainText('손 정보 1/2')
    const pixel = (x: number, y: number) => canvas.evaluate((element, point) => {
      const image = element as HTMLCanvasElement
      const scale = image.width / 72 // 8px frame, plus the largest registered item (32px) on each side
      return [...image.getContext('2d')!.getImageData((32 + point.x) * scale, (32 + point.y) * scale, 1, 1).data]
    }, { x, y })
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    const original = await boxes()

    await weapon.selectOption({ label: '광부 곡괭이' })
    await expect.poll(() => pixel(2, 3)).toEqual(pick)
    expect(await boxes()).toEqual(original)
    await weapon.selectOption('sword')
    await expect.poll(() => pixel(2, 3)).toEqual(sword)
    expect(await boxes()).toEqual(original)
    const equipmentFile = join(game, '.workbench/equipment.json')
    expect(JSON.parse(readFileSync(equipmentFile, 'utf8'))).toEqual({ version: 1, held: { hero: 'sword' } })

    await side.getByRole('button', { name: '손 위치 고치기' }).click()
    await side.getByRole('button', { name: '몸 뒤' }).click()
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side.getByRole('button', { name: '손 위치 고치기' })).toBeVisible()
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    await player.getByRole('button', { name: /^프레임 2,/ }).click()
    await expect(side).toContainText('손 정보 없음')
    await expect.poll(() => pixel(3, 4)).toEqual(body)
    expect(await boxes()).toEqual(original)

    await side.getByRole('button', { name: '손 위치 고치기' }).click()
    await side.getByRole('button', { name: '앞 프레임과 같게' }).click()
    await expect(side).toContainText('손 정보 2/2')
    await expect(side.getByRole('button', { name: '몸 뒤' })).toHaveAttribute('aria-pressed', 'true')
    const scale = (await canvas.boundingBox())!.width / 72
    await canvas.click({ position: { x: 35.5 * scale, y: 36.5 * scale } })
    await side.getByRole('button', { name: '치켜들기' }).click()
    await side.getByRole('button', { name: '몸 앞' }).click()
    expect(await boxes()).toEqual(original)
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side).toContainText('2번 프레임 · 치켜들기, 몸 앞')
    await expect.poll(() => pixel(3, 4)).toEqual(sword)
    expect(JSON.parse(readFileSync(manifest, 'utf8')).motions.attack.hand).toEqual({
      version: 1, source: 'marked', frames: [
        { at: [2, 3], pose: 'held', layer: 'back' }, { at: [3, 4], pose: 'raised', layer: 'front' }
      ]
    })
    await weapon.selectOption('')
    await expect.poll(() => pixel(3, 4)).toEqual(body)
    expect(await boxes()).toEqual(original)
    expect(JSON.parse(readFileSync(equipmentFile, 'utf8'))).toEqual({ version: 1, held: {} })

    const request = await page.evaluate(async () => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      const made = await wb.animationCreate('equipment', 'hero', {
        motion: 'swing', sourceMotion: 'attack', sourceFrame: 0, frameCount: 3, durationMs: 100, loop: true,
        route: 'sheet', direction: '기준 방향', brief: '들기, 젖히기, 놓기',
      })
      if (!made.ok) throw new Error(made.message)
      return wb.animationGet('equipment', 'hero', made.id)
    })
    const dir = join(game, request.dir)
    const made = new PNG({ width: 24, height: 8 })
    for (const [frame, x] of [[0, 1], [1, 2], [2, 3]]) made.data.set(body, (3 * 24 + frame * 8 + x) * 4)
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(made))
    writeFileSync(join(dir, 'draft.aseprite'), 'Synthetic review fixture')
    put(join(dir, 'hand.json'), { version: 1, source: 'rig', frames: [
      { at: [1, 3], pose: 'held', layer: 'front' }, { at: [2, 3], pose: 'raised', layer: 'back' }, null,
    ] })
    const sha = (file: string) => createHash('sha256').update(readFileSync(join(dir, file))).digest('hex')
    put(join(dir, 'result.json'), {
      version: 1, requestSha256: sha('request.json'), pngSha256: sha('sheet.png'), asepriteSha256: sha('draft.aseprite'),
      handSha256: sha('hand.json'), durations: [100, 100, 100], review: '합성 프레임에서 무기 앞뒤 표시를 확인합니다.',
    })
    put(join(dir, 'status.json'), { version: 1, state: 'review' })
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
    await page.getByRole('complementary', { name: '할 일 목록' }).getByRole('button', { name: /내 차례 .*swing/ }).click()
    const review = page.getByRole('img', { name: '만든 동작 미리보기' })
    const actual = page.locator('.animation-actual canvas')
    const reviewPixel = (x: number, y: number) => review.evaluate((element, point) => {
      const image = element as HTMLCanvasElement
      const scale = image.width / 40
      return [...image.getContext('2d')!.getImageData((16 + point.x) * scale, (16 + point.y) * scale, 1, 1).data]
    }, { x, y })
    await page.getByRole('button', { name: '제작 프레임 1', exact: true }).click()
    await expect.poll(() => reviewPixel(1, 3)).toEqual(pick)
    await expect(actual).toHaveAttribute('width', '40')
    const reviewBox = await review.boundingBox()
    await page.getByRole('button', { name: '제작 프레임 2', exact: true }).click()
    await expect.poll(() => reviewPixel(2, 3)).toEqual(body)
    await expect.poll(() => reviewPixel(3, 3)).toEqual(pick)
    await page.getByRole('button', { name: '제작 프레임 3', exact: true }).click()
    await expect.poll(() => reviewPixel(3, 3)).toEqual(body)
    await expect.poll(() => reviewPixel(4, 3)).toEqual([0, 0, 0, 0])
    expect(await review.boundingBox()).toEqual(reviewBox)

    await page.evaluate(async () => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      await wb.setLast({ gameId: 'equipment', tab: 'assets', item: 'imported' })
    })
    await page.reload()
    await side.getByRole('button', { name: '장비', exact: true }).click({ timeout: 5000 })
    await player.getByRole('button', { name: /^프레임 1,/ }).click()
    await weapon.selectOption({ label: '광부 곡괭이' })
    await expect(side).toContainText('손 정보 0/2')
    await expect(side.getByText(/손 위치를 찍으면/)).toBeVisible()
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    const unmarked = await boxes()

    await side.getByRole('button', { name: '손 위치 찍기' }).click()
    await canvas.click({ position: { x: 34.5 * scale, y: 35.5 * scale } })
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side).toContainText('1번 프레임 · 들기, 몸 앞')
    await expect.poll(() => pixel(2, 3)).toEqual(pick)
    expect(await boxes()).toEqual(unmarked)
    expect(JSON.parse(readFileSync(join(imported, 'asset.json'), 'utf8')).motions.attack.hand).toEqual({
      version: 1, source: 'marked', frames: [{ at: [2, 3], pose: 'held', layer: 'front' }, null]
    })
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
