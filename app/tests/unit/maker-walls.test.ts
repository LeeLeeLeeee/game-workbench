import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { wallReferences } from '../../src/main/maker/wallReference'
import { createAsset, getMake, requestRedo, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { DEFAULT_WALL, isWallSettings, wallSlots } from '../../src/shared/maker/wall'

import topColumns from './fixtures/maker/wall-top-columns.json'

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

it('matches the Python faces outline at every even tile size', () => {
  // First top pixel of each column from Python faces(size, 2 * size). The bottom tip mirrors the top.
  for (const [i, row] of topColumns.entries()) {
    const size = 8 + 2 * i
    const [, columns] = row
    if (!Array.isArray(columns)) throw new Error('wall top columns')
    expect(row[0]).toBe(size)
    expect(columns).toHaveLength(size)
    const settings = { ...DEFAULT_WALL, tileSize: size }
    const [[left, top]] = wallSlots(settings).boxes
    const sheet = PNG.sync.read(Buffer.from(wallReferences(settings)[0].image.split(',')[1], 'base64'))
    const height = size / 2 + settings.height * size
    const shades = []
    const expected = []
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const first = columns[x]
        const last = size / 2 - 1 - first
        expected.push(y < first || y >= height - first ? 250 : y <= last ? 160 : x < size / 2 ? 128 : 96)
        shades.push(sheet.data[((top + y) * sheet.width + left + x) * 4])
      }
    }
    expect(shades, `wall slot at ${size}px`).toEqual(expected)
  }
  expect(topColumns).toHaveLength(29)
})

it('keeps the previous sample room visible after the agent starts a finish redo', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-wall-redo-'))
  const char = 'stone_wall'
  try {
    const store = createMakeStore(game)
    expect(saveGameMake(store, 'quarter', 32).ok).toBe(true)
    expect(createAsset(store, char, { kind: 'wall', wall: DEFAULT_WALL }, NOW).ok).toBe(true)
    const spec = store.readSpec(char)!
    expect(saveCriteria(store, char, { ...spec.criteria, description: 'Stone wall', palette: { file: null, colors: ['#606060', '#808080', '#a0a0a0'] } }).ok).toBe(true)
    expect(sendToAgent(store, char, NOW).ok).toBe(true)
    const dir = join(game, 'art/make', char)
    const complete: StepRecord = { state: 'done', attempt: 1, startedAt: NOW, endedAt: NOW, handled: [], outputs: [], candidates: [], checks: [], message: null }
    const status: StatusFile = {
      version: 1, char, updatedAt: NOW,
      manifestSha256: createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex'),
      steps: Object.fromEntries(store.readManifest(char)!.steps.map(({ id }) => [id, { ...complete }]))
    }
    const room = '05-wall/review/room.png'
    status.steps['05-wall'] = { ...complete, state: 'needs_review', outputs: [{ file: room, label: '인물을 세운 견본 방' }] }
    const saveStatus = () => writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
    saveStatus()
    expect(requestRedo(store, char, '05-wall', '이음을 다시 확인해 주세요', NOW).ok).toBe(true)
    const redo = store.readDecisions(char).decisions.at(-1)!
    const archivedRoom = '05-wall/_attempt-1/review/room.png'
    mkdirSync(join(dir, '05-wall/_attempt-1/review'), { recursive: true })
    writeFileSync(join(dir, archivedRoom), PNG.sync.write(new PNG({ width: 1, height: 1 })))
    status.steps['05-wall'] = { ...complete, state: 'running', attempt: 2, endedAt: null, handled: [redo.id] }
    saveStatus()
    expect(getMake(store, char, NOW)?.workingStage?.picture).toMatchObject({ file: archivedRoom })
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
