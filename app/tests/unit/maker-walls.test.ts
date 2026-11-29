import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { wallReferences } from '../../src/main/maker/wallReference'
import { createAsset, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import { DEFAULT_WALL, isWallSettings, wallSlots } from '../../src/shared/maker/wall'

const NOW = '2026-11-29T12:00:00.000Z'

it('uses the saved quarter grid and writes two gray references without including a floor image', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-wall-'))
  try {
    const store = createMakeStore(game)
    const start = { kind: 'wall' as const, wall: DEFAULT_WALL }
    expect(createAsset(store, 'stone_wall', start, NOW).ok).toBe(false)
    expect(saveGameMake(store, 'quarter', 31).ok).toBe(false)
    store.writeGame({ version: 1, view: 'quarter', tileSize: 31 })
    expect(createAsset(store, 'stone_wall', start, NOW).ok).toBe(false)
    expect(saveGameMake(store, 'quarter', 32).ok).toBe(true)
    expect(createAsset(store, 'stone_wall', start, NOW).ok).toBe(true)
    const spec = store.readSpec('stone_wall')
    if (spec?.kind !== 'wall') throw new Error('wall spec')
    expect(spec.wall).toEqual({ ...DEFAULT_WALL, tileSize: 32 })
    expect(saveCriteria(store, spec.char, { ...spec.criteria, description: 'Stone library wall', palette: { file: null, colors: ['#606060', '#808080', '#a0a0a0'] } }).ok).toBe(true)
    expect(sendToAgent(store, spec.char, NOW).ok).toBe(true)
    const dir = join(game, 'art/make', spec.char)
    const manifest = store.readManifest(spec.char)
    expect(manifest?.steps.map(({ id }) => id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-wall'])
    const design = readFileSync(join(dir, 'requests/01-design.md'), 'utf8')
    expect(design).toContain('wall-ref.png')
    expect(design).toContain('wall-ref-room.png')
    expect(design).toContain('#606060')
    expect(design).toContain('(±16, +8)')
    expect(design).toContain('x=18.75%, 50.00%, 81.25% and y=26.56%, 73.44%')
    expect(design).toContain('opaque flat #FA00FA')
    const sheet = PNG.sync.read(readFileSync(join(dir, 'wall-ref.png')))
    const room = PNG.sync.read(readFileSync(join(dir, 'wall-ref-room.png')))
    expect([sheet.width, sheet.height]).toEqual([1024, 1024])
    expect([...sheet.data.subarray(0, 4)]).toEqual([250, 0, 250, 255])
    expect(room.data.some((value) => value !== 0)).toBe(true)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('draws each slot with the same cap, sides and solid chroma key gutter', () => {
  const settings = { ...DEFAULT_WALL, tileSize: 18, layout: 10 as const }
  const { width, height, boxes } = wallSlots(settings)
  const sheet = PNG.sync.read(Buffer.from(wallReferences(settings)[0].image.split(',')[1], 'base64'))
  const rgba = (x: number, y: number) => [...sheet.data.subarray((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 4)]
  expect([sheet.width, sheet.height]).toEqual([width, height])
  expect(boxes).toHaveLength(10)
  for (const [x, y] of boxes) {
    expect(rgba(x + 9, y)).toEqual([160, 160, 160, 255])
    expect(rgba(x, y + 10)).toEqual([128, 128, 128, 255])
    expect(rgba(x + 17, y + 10)).toEqual([96, 96, 96, 255])
    expect(rgba(x - 1, y + 10)).toEqual([250, 0, 250, 255])
  }
  expect(isWallSettings({ ...settings, layout: 3 })).toBe(false)
})
