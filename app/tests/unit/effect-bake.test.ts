import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect, effectBakeStatus } from '../../src/main/assets/effectBake'
import { newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'

it('bakes seeded particles by layer, and reuses the hash while keeping hand edits', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-'))
  try {
    const dir = join(game, 'assets/effects/spark')
    mkdirSync(dir, { recursive: true })
    const original = JSON.stringify({ version: 2, id: 'spark', name: 'Sparks', layers: [
      newEffectLayer('spark-layer', { ...TEMPLATES.sparks, params: { ...TEMPLATES.sparks.params, colorSource: 'fixed' } }),
      { ...newEffectLayer('target-layer', TEMPLATES.ring), colorRamp: [{ t: 0, color: { palette: 'target', index: 0 } }, { t: 1, color: '#ffffff' }] },
      newEffectLayer('trail-layer', TEMPLATES.trail)
    ] })
    const source = join(dir, 'effect.json')
    writeFileSync(source, original)
    const input = { effectId: 'spark', seed: 7, sampleMs: 13 }
    expect(effectBakeStatus(game, input)).toEqual({ latest: null, matches: false })
    const first = bakeEffect(game, input)
    expect(first).toMatchObject({ ok: true, record: { layers: [{ id: 'spark-layer' }], warnings: [
      { layerId: 'target-layer', reason: expect.stringContaining('피격자') }, { layerId: 'trail-layer', reason: expect.stringContaining('이력') }
    ] } })
    if (!first.ok) return
    const layer = first.record.layers[0]
    const png = readFileSync(join(dir, layer.png))
    const image = PNG.sync.read(png)
    expect(image.width).toBe(layer.cellWidth * layer.columns)
    expect(image.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true)
    expect(layer.durations.reduce((a, b) => a + b, 0)).toBe(TEMPLATES.sparks.params.lifeMs)
    expect(readFileSync(join(dir, layer.spriteFrames), 'utf8')).toContain('"duration": 0.78')
    writeFileSync(join(dir, layer.spriteFrames), '# hand-edited')
    expect(bakeEffect(game, input)).toEqual(first)
    expect(readFileSync(join(dir, layer.spriteFrames), 'utf8')).toBe('# hand-edited')
    const different = { ...input, seed: 8 }
    expect(effectBakeStatus(game, different).matches).toBe(false)
    const second = bakeEffect(game, different)
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.record.sourceHash).not.toBe(first.record.sourceHash)
    expect(readFileSync(join(dir, second.record.layers[0].png))).not.toEqual(png)
    expect(bakeEffect(game, input)).toEqual(first)
    expect(effectBakeStatus(game, input).matches).toBe(true)
    expect(readFileSync(source, 'utf8')).toBe(original)
  } finally { rmSync(game, { recursive: true, force: true }) }
})

it('keeps imported frame lengths, colors, and the original sheet', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-sheet-'))
  try {
    const dir = join(game, 'assets/effects/sheet')
    mkdirSync(dir, { recursive: true })
    const png = new PNG({ width: 2, height: 1 })
    png.data.set([255, 0, 0, 255, 0, 0, 255, 255])
    const original = PNG.sync.write(png)
    writeFileSync(join(dir, 'sheet.png'), original)
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 1, id: 'sheet', name: 'Sheet', style: 'sheet',
      sheet: { file: 'sheet.png', frameWidth: 1, frameHeight: 1, frameCount: 2, durations: [37, 217], loop: true, anchor: { x: 0, y: 0 } }
    }))
    const baked = bakeEffect(game, { effectId: 'sheet', seed: 0, sampleMs: 1 })
    expect(baked).toMatchObject({ ok: true, record: { layers: [{ durations: [37, 217], frameCount: 2, loop: true }] } })
    if (!baked.ok) return
    expect(PNG.sync.read(readFileSync(join(dir, baked.record.layers[0].png))).data).toEqual(png.data)
    expect(readFileSync(join(dir, 'sheet.png'))).toEqual(original)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
