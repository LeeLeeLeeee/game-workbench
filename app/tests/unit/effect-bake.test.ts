import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect, effectBakeStatus } from '../../src/main/assets/effectBake'
import { newEffectLayer, TEMPLATES, type EffectLayer } from '../../src/shared/playAssets'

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
    expect(first.record.rendererVersion).toBe(1)
    expect(first.record.sourceHash).toBe('7f4ca4b0c2f71b120117dd37a57dab754cdbd14ae5320ac7c782d372374d7da9')
    expect(createHash('sha256').update(png).digest('hex')).toBe('ff8454222a772019e2b433d34227bdbd310365763ac683ab3349ff23ebd2093f')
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
    const output = readFileSync(join(dir, baked.record.layers[0].png))
    expect(baked.record.rendererVersion).toBe(1)
    expect(baked.record.sourceHash).toBe('6c006df194641bdd0a8188b6ac8450c02bf5da50b77463dc3d89358e1f8b643c')
    expect(createHash('sha256').update(output).digest('hex')).toBe('1e2bb3db74a5d511c7f216ba0196c8f04dbf14fcc72b3b3f38fe9fe2f7d181d3')
    expect(PNG.sync.read(output).data).toEqual(png.data)
    expect(readFileSync(join(dir, 'sheet.png'))).toEqual(original)
  } finally { rmSync(game, { recursive: true, force: true }) }
})

function bakeSmoothSheet(change: (layer: EffectLayer) => EffectLayer) {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-smooth-'))
  try {
    const dir = join(game, 'assets/effects/sheet')
    mkdirSync(dir, { recursive: true })
    const png = new PNG({ width: 4, height: 1 })
    png.data.set([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 128, 255, 255, 0, 255])
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(png))
    const layer = newEffectLayer('sheet', { style: 'sheet', sheet: { file: 'sheet.png', frameWidth: 2, frameHeight: 1,
      frameCount: 2, durations: [40, 40], loop: false, anchor: { x: 1, y: 0 }, display: 'smooth', resolution: 2.5 } })
    const ring = newEffectLayer('ring', TEMPLATES.ring)
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'sheet', name: 'Smooth', layers: [change(layer), ring] }))
    const input = { effectId: 'sheet', seed: 0, sampleMs: 100 }
    const result = bakeEffect(game, input)
    if (!result.ok) throw new Error(result.message)
    expect(effectBakeStatus(game, input)).toEqual({ latest: result.record, matches: true })
    const baked = PNG.sync.read(readFileSync(join(dir, result.record.layers[0].png)))
    return { record: result.record, original: png.data, baked }
  } finally { rmSync(game, { recursive: true, force: true }) }
}

it('copies smooth frames at source resolution and writes display metadata only for the smooth layer', () => {
  const { record, original, baked } = bakeSmoothSheet((layer) => layer)
  expect(record.rendererVersion).toBe(2)
  expect(record.layers[0]).toMatchObject({ display: 'smooth', resolution: 2.5, cellWidth: 2, cellHeight: 1,
    columns: 2, anchor: { x: 1, y: 0 }, durations: [40, 40] })
  expect(record.layers[1]).not.toHaveProperty('display')
  expect(record.layers[1]).not.toHaveProperty('resolution')
  expect(baked.data).toEqual(original)
})

it('preserves smooth sheet RGB when applying an opacity curve to unscaled frames', () => {
  const { baked } = bakeSmoothSheet((layer) => ({ ...layer, curves: { opacity: [
    { t: 0, value: 0 }, { t: 0.5, value: 0.5 }, { t: 1, value: 1 }
  ] } }))
  expect([...baked.data]).toEqual([255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 64, 255, 255, 0, 128])
})

it('resamples a smooth size curve with premultiplied bilinear colors within each frame', () => {
  const { record, baked } = bakeSmoothSheet((layer) => ({ ...layer, curves: { size: [
    { t: 0, value: 2 }, { t: 0.5, value: 2 }, { t: 1, value: 1 }
  ] } }))
  expect(record.layers[0]).toMatchObject({ cellWidth: 4, cellHeight: 2, anchor: { x: 2, y: 0 } })
  expect([...baked.data.subarray(0, 20)]).toEqual([255, 0, 0, 255, 255, 0, 0, 191, 255, 0, 0, 64, 0, 0, 0, 0, 0, 0, 255, 128])
})

it.each([128, 4096])('bakes a %ipx smooth frame with a bottom-edge anchor at its original size', (height) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-edge-'))
  try {
    const dir = join(game, 'assets/effects/sheet')
    mkdirSync(dir, { recursive: true })
    const width = 128
    const png = new PNG({ width, height })
    png.data.set([30, 80, 220, 180], png.data.length - 4)
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(png))
    const layer = newEffectLayer('sheet', { style: 'sheet', sheet: { file: 'sheet.png', frameWidth: width, frameHeight: height,
      frameCount: 1, durations: [40], loop: false, anchor: { x: width / 2, y: height }, display: 'smooth', resolution: 2 } })
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'sheet', name: 'Smooth', layers: [layer] }))

    const result = bakeEffect(game, { effectId: 'sheet', seed: 0, sampleMs: 100 })
    if (!result.ok) throw new Error(result.message)
    const baked = result.record.layers[0]
    expect(baked).toMatchObject({ cellWidth: width, cellHeight: height, anchor: { x: width / 2, y: height } })
    expect(PNG.sync.read(readFileSync(join(dir, baked.png))).data).toEqual(png.data)
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 20_000)

it('keeps one-pixel lines when a smooth size curve shrinks the frame to a quarter', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-lines-'))
  try {
    const dir = join(game, 'assets/effects/sheet')
    mkdirSync(dir, { recursive: true })
    const png = new PNG({ width: 16, height: 16 })
    for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
      const color = x % 4 === 0 || y % 4 === 0 ? [60, 120, 240, 255] : [0, 255, 0, 0]
      png.data.set(color, (y * png.width + x) * 4)
    }
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(png))
    const layer = newEffectLayer('sheet', { style: 'sheet', sheet: { file: 'sheet.png', frameWidth: 16, frameHeight: 16,
      frameCount: 1, durations: [40], loop: false, anchor: { x: 0, y: 0 }, display: 'smooth', resolution: 2 } })
    const curves = { size: [0, 0.5, 1].map((t) => ({ t, value: 0.25 })) }
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'sheet', name: 'Smooth', layers: [{ ...layer, curves }] }))

    const result = bakeEffect(game, { effectId: 'sheet', seed: 0, sampleMs: 100 })
    if (!result.ok) throw new Error(result.message)
    const baked = result.record.layers[0]
    expect(baked).toMatchObject({ cellWidth: 4, cellHeight: 4, resolution: 2 })
    const pixels = PNG.sync.read(readFileSync(join(dir, baked.png))).data
    expect([...pixels]).toEqual(Array.from({ length: 16 }, () => [60, 120, 240, 112]).flat())
  } finally { rmSync(game, { recursive: true, force: true }) }
})
