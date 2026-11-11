import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readPresentation, readProductionPalette } from '../../src/main/assets/metadata'
import { getCharacter } from '../../src/main/assets/scan'
import { writeSettings } from '../../src/main/workbench'
import { newSpec } from '../../src/shared/maker/spec'

let game = ''
let dir = ''
const palette = { file: 'palettes/production.gpl', colors: ['#ffffff', '#000000'] }

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-metadata-'))
  dir = join(game, 'assets/characters/test_hero')
  mkdirSync(dir, { recursive: true })
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('registered production palette', () => {
  it('keeps game differences informational while production colors pass', () => {
    writeSettings(game, { characterDir: 'assets/characters', palette: 'game.gpl', defaultFps: 12 })
    writeFileSync(join(game, 'game.gpl'), 'GIMP Palette\n255 0 0 red\n')
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, palette, motions: { base: { frameWidth: 4, frameHeight: 4, frameCount: 1 } } }))
    const png = new PNG({ width: 4, height: 4 })
    png.data.fill(255)
    writeFileSync(join(dir, 'base.png'), PNG.sync.write(png))
    const view = getCharacter(game, 'test_hero')
    expect(view).toMatchObject({ paletteSource: 'production', paletteSwatches: palette.colors, gamePalette: { swatches: ['#ff0000'] } })
    expect(view?.motions[0].checks.find((c) => c.id === 'palette')).toMatchObject({ label: '제작 팔레트', status: 'pass' })
    expect(view?.motions[0].autoBadge.tier).toBe('done')
    expect(view?.motions[0].gamePaletteDifference).toEqual({ colors: 1, pixels: 16 })
  })

  it('uses a legacy request only while its recorded spec hash matches', () => {
    const source = join(game, 'art/make/test_hero')
    mkdirSync(join(source, 'requests'), { recursive: true })
    const spec = newSpec('test_hero', { kind: 'template', template: 'human' }, new Date().toISOString(), [])
    if (!spec.ok) throw new Error('Invalid fixture')
    spec.value.criteria.palette = palette
    const bytes = JSON.stringify(spec.value)
    writeFileSync(join(source, 'spec.json'), bytes)
    writeFileSync(join(source, 'requests/manifest.json'), JSON.stringify({ specSha256: createHash('sha256').update(bytes).digest('hex') }))
    expect(readProductionPalette(game, dir, 'test_hero')?.palette).toEqual(palette)
    writeFileSync(join(source, 'spec.json'), `${bytes}\n`)
    expect(readProductionPalette(game, dir, 'test_hero')).toBeNull()
  })
})

describe('registered kind metadata', () => {
  const fixtures = join(__dirname, '../../../examples/sprite-lab/assets/characters')
  it.each([['material', 'draft_cave_stone'], ['tileset', 'draft_cave_tiles'], ['map', 'draft_cave_arena'], ['prop', 'draft_cave_rock']] as const)('reads existing %s production metadata', (kind, name) => {
    writeFileSync(join(dir, `${kind}.json`), readFileSync(join(fixtures, name, `${kind}.json`)))
    expect(readPresentation(dir, kind)?.kind).toBe(kind)
  })

  it('does not use invalid or external metadata', () => {
    writeFileSync(join(dir, 'prop.json'), JSON.stringify({ footprint: [1, 1], tileSize: 16, anchor: [8, 24], collision: { x: 0, y: 0, width: -1, height: 2 } }))
    expect(readPresentation(dir, 'prop')).toBeUndefined()
    writeFileSync(join(game, 'material.json'), readFileSync(join(fixtures, 'draft_cave_stone/material.json')))
    symlinkSync(join(game, 'material.json'), join(dir, 'material.json'))
    expect(readPresentation(dir, 'material')).toBeUndefined()
  })
})
