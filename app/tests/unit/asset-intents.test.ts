import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readAssetLayout } from '../../src/main/assets/layout'
import { getCharacter } from '../../src/main/assets/scan'

let game = ''
let dir = ''
const notes = [
  { intent: '날개를 접음', next: '다시 펼치기 시작' },
  { intent: '넓게 펼침', next: '첫 자세로 돌아감' }
]
const layout = { frameWidth: 4, frameHeight: 4, frameCount: 2, durations: [80, 120], loop: true }

function manifest(frameIntents?: unknown, keyPoses?: unknown): void {
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, motions: { walk: { ...layout, frameIntents, keyPoses } } }))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-asset-intents-'))
  dir = join(game, 'assets/characters/bat')
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  writeFileSync(join(dir, 'walk.png'), PNG.sync.write(new PNG({ width: 8, height: 4 })))
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

it('carries frame intentions and transitions from the manifest to the registered asset view', () => {
  manifest(notes)
  expect(readAssetLayout(dir)).toEqual({ issue: null, reactionWarnings: [], motions: { walk: { ...layout, frameIntents: notes } } })
  expect(getCharacter(game, 'bat')?.motions[0]).toMatchObject({
    frameIntents: notes, durations: [80, 120], loop: true,
    sheet: { frameWidth: 4, frameHeight: 4, frameCount: 2 }
  })
})

it.each([undefined, [], [notes[0]], [{ intent: '접음', next: '' }, notes[1]], [null, notes[1]]])(
  'keeps existing geometry and playback intact when optional intentions are absent or invalid: %j', (value) => {
    manifest(value)
    expect(readAssetLayout(dir)).toEqual({ issue: null, reactionWarnings: [], motions: { walk: layout } })
    expect(getCharacter(game, 'bat')?.motions[0]).toMatchObject({
      durations: [80, 120], loop: true, sheet: { frameWidth: 4, frameHeight: 4, frameCount: 2 }
    })
    expect(getCharacter(game, 'bat')?.motions[0].frameIntents).toBeUndefined()
  }
)

it('does not attach notes to a strip whose actual frame count differs from the manifest', () => {
  manifest(notes)
  writeFileSync(join(dir, 'walk.png'), PNG.sync.write(new PNG({ width: 12, height: 4 })))
  const motion = getCharacter(game, 'bat')?.motions[0]
  expect(motion?.sheet.frameCount).toBe(3)
  expect(motion?.frameIntents).toBeUndefined()
})

const poses = { file: 'references/walk.png', columns: 2, frames: [1, 2] }

it('loads generated reference cells without discovering them as extra motions', () => {
  manifest(notes, poses)
  mkdirSync(join(dir, 'references'))
  const bytes = PNG.sync.write(new PNG({ width: 8, height: 4 }))
  writeFileSync(join(dir, poses.file), bytes)
  expect(readAssetLayout(dir).motions.walk.keyPoses).toEqual(poses)
  const motions = getCharacter(game, 'bat')?.motions
  expect(motions).toHaveLength(1)
  expect(motions?.[0].keyPoses).toEqual({ ...poses, image: `data:image/png;base64,${bytes.toString('base64')}` })
})

it.each([
  { ...poses, file: '../outside.png' }, { ...poses, file: '/outside.png' },
  { ...poses, columns: 0 }, { ...poses, columns: 3 },
  { ...poses, frames: [2, 1] }, { ...poses, frames: [1, 1] },
  { ...poses, frames: [1, 3] }, { ...poses, frames: [] }
])('ignores invalid optional key poses without discarding geometry: %j', (value) => {
  manifest(notes, value)
  expect(readAssetLayout(dir)).toEqual({ issue: null, reactionWarnings: [], motions: { walk: { ...layout, frameIntents: notes } } })
})

it('keeps the animation available when a reference is missing, unreadable or leaves the asset folder', () => {
  manifest(notes, poses)
  expect(getCharacter(game, 'bat')?.motions[0].keyPoses).toBeUndefined()
  mkdirSync(join(dir, 'references'))
  writeFileSync(join(dir, poses.file), 'not a PNG')
  expect(getCharacter(game, 'bat')?.motions[0].keyPoses).toBeUndefined()
  rmSync(join(dir, poses.file))
  const outside = join(game, 'outside.png')
  writeFileSync(outside, PNG.sync.write(new PNG({ width: 8, height: 4 })))
  symlinkSync(outside, join(dir, poses.file))
  expect(getCharacter(game, 'bat')?.motions[0]).toMatchObject({
    frameIntents: notes, sheet: { frameWidth: 4, frameHeight: 4, frameCount: 2 }
  })
  expect(getCharacter(game, 'bat')?.motions[0].keyPoses).toBeUndefined()
})

it('does not connect key poses to a strip whose actual frame count differs from the manifest', () => {
  manifest(notes, poses)
  mkdirSync(join(dir, 'references'))
  writeFileSync(join(dir, poses.file), PNG.sync.write(new PNG({ width: 8, height: 4 })))
  writeFileSync(join(dir, 'walk.png'), PNG.sync.write(new PNG({ width: 12, height: 4 })))
  expect(getCharacter(game, 'bat')?.motions[0].keyPoses).toBeUndefined()
})
