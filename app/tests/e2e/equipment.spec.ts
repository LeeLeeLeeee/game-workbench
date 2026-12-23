import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig, WorkbenchApi } from '../../src/shared/types'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import { MANUAL_AGENTS } from './agents-off'
import { toAssetPictures } from '../fixtures/asset-pictures'

const APP = join(__dirname, '../..')

test('equipment swaps and edits a moving grip without moving the stage', async () => {
  const root = mkdtempSync(join(tmpdir(), 'w19-3b-equipment-'))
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
  // The left and right hands aixel sent, which editing the plain one must keep.
  const hands = { left: [{ at: [5, 5], pose: 'held', layer: 'back' }, null], right: [{ at: [2, 3], pose: 'held', layer: 'front' }, null] }
  put(manifest, {
    version: 1, kind: 'character', swapWeapon: true,
    motions: { attack: { frameWidth: 8, frameHeight: 8, frameCount: 2, hand: {
      version: 1, source: 'rig', frames: [{ at: [2, 3], pose: 'held', layer: 'front' }, null], hands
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
    await toAssetPictures(page)

    const side = page.getByRole('complementary', { name: '옆 패널' })
    await side.getByRole('button', { name: '장비', exact: true }).click()
    await expect(side.getByRole('button', { name: '빛', exact: true })).toHaveCount(0)
    await expect(side).toContainText('들 무기빈손')
    const player = page.getByRole('main', { name: '그림 작업 공간' })
    await player.getByRole('button', { name: /^컷 1,/ }).click()
    const canvas = player.getByRole('img', { name: /번 컷/ })
    await expect(player.locator('.as-actual canvas')).toHaveAttribute('width', '72')
    const boxes = async () => Promise.all([
      player.locator('.as-stage').boundingBox(),
      canvas.boundingBox(),
      player.locator('.as-actual canvas').boundingBox(),
    ])
    await expect(side).toContainText('잡는 점 1/2')
    const pixel = (x: number, y: number) => canvas.evaluate((element, point) => {
      const image = element as HTMLCanvasElement
      const scale = image.width / 72 // 8px frame, plus the largest registered item (32px) on each side
      return [...image.getContext('2d')!.getImageData((32 + point.x) * scale, (32 + point.y) * scale, 1, 1).data]
    }, { x, y })
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    const original = await boxes()

    /** The weapon a character starts with, as its stage writes it. */
    const start = (weapon: string | undefined) => put(join(game, 'workbench-characters.json'), { version: 1, characters: { hero: { weapon }, imported: { weapon: 'pick' } } })
    start('pick')
    await expect(side).toContainText('들 무기광부 곡괭이')
    await expect.poll(() => pixel(2, 3)).toEqual(pick)
    expect(await boxes()).toEqual(original)
    // An older choice is only for previews: the one the game starts with goes first.
    put(join(game, '.workbench/equipment.json'), { version: 1, held: { hero: 'pick' } })
    start('sword')
    await expect.poll(() => pixel(2, 3)).toEqual(sword)
    expect(await boxes()).toEqual(original)

    await side.getByRole('button', { name: '잡는 점 고치기' }).click()
    await side.getByRole('button', { name: '몸 뒤' }).click()
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side.getByRole('button', { name: '잡는 점 고치기' })).toBeVisible()
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    await player.getByRole('button', { name: /^컷 2,/ }).click()
    await expect(side).toContainText('잡는 점 없음')
    await expect.poll(() => pixel(3, 4)).toEqual(body)
    expect(await boxes()).toEqual(original)

    await side.getByRole('button', { name: '잡는 점 고치기' }).click()
    await side.getByRole('button', { name: '앞 컷과 같게' }).click()
    await expect(side).toContainText('잡는 점 2/2')
    await expect(side.getByRole('button', { name: '몸 뒤' })).toHaveAttribute('aria-pressed', 'true')
    const scale = (await canvas.boundingBox())!.width / 72
    await canvas.click({ position: { x: 35.5 * scale, y: 36.5 * scale } })
    await side.getByRole('button', { name: '치켜들기' }).click()
    await side.getByRole('button', { name: '몸 앞' }).click()
    expect(await boxes()).toEqual(original)
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side).toContainText('컷 2 · 치켜들기, 몸 앞')
    await expect.poll(() => pixel(3, 4)).toEqual(sword)
    expect(JSON.parse(readFileSync(manifest, 'utf8')).motions.attack.hand).toEqual({
      version: 1, source: 'marked', frames: [
        { at: [2, 3], pose: 'held', layer: 'back' }, { at: [3, 4], pose: 'raised', layer: 'front' }
      ], hands, edited: ['any']
    })
    start('gone')
    await expect.poll(() => pixel(3, 4)).toEqual(body)
    expect(await boxes()).toEqual(original)

    await page.evaluate(async () => {
      const { wb } = globalThis as unknown as { wb: WorkbenchApi }
      await wb.setLast({ gameId: 'equipment', tab: 'assets', item: 'imported' })
    })
    await page.reload()
    await toAssetPictures(page)
    await side.getByRole('button', { name: '장비', exact: true }).click({ timeout: 5000 })
    await player.getByRole('button', { name: /^컷 1,/ }).click()
    await expect(side).toContainText('잡는 점 0/2')
    await expect(side.getByRole('button', { name: '잡는 점 선택' })).toBeVisible()
    await expect.poll(() => pixel(2, 3)).toEqual(body)
    const unmarked = await boxes()

    await side.getByRole('button', { name: '잡는 점 선택' }).click()
    await canvas.click({ position: { x: 34.5 * scale, y: 35.5 * scale } })
    await side.getByRole('button', { name: '저장', exact: true }).click()
    await expect(side).toContainText('컷 1 · 들기, 몸 앞')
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
