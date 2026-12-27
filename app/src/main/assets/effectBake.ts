import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { DISPLAY_EDGE } from '../../shared/display'
import { layerPaint, paintMaterial, pixelOpacity, type PaintPixel } from '../../shared/effectPixels'
import type { BakedEffectLayer, EffectBakeInput, EffectBakePreview, EffectBakeRecord, EffectBakeResult, EffectBakeStatus } from '../../shared/effectBake'
import { canonical, effectDefinition, effectLayers, HEX, materialLife, PLAY_ID, resolveEffectColor, sheetCycle, sheetFrameAt, sheetLoops, type EffectFile, type EffectLayer, type EffectPalettes, type SheetSpec } from '../../shared/playAssets'
import { readJsonOptional } from '../infra/jsonStore'
import { isRecord, readSettings, writeJsonAtomic } from '../workbench'
import { readEffect } from './playAssets'
import { readPalette } from './scan'

const MAX_FRAMES = 2048
const FPS = 60
const ORIGIN = { x: 0, y: 0 }
const HASH = /^[a-f0-9]{64}$/
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

function plainFile(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false
}

function directory(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return false
  if (!stat.isDirectory()) throw new Error(`일반 폴더가 아닙니다: ${path}`)
  return true
}

type ImportedEffect = { effect: EffectFile; bytes: Buffer; dir: string; sheet: Buffer | null; layerSheets?: ReadonlyMap<string, Buffer>; nativeValues?: boolean }

function bakeSource(game: string, input: EffectBakeInput, imported?: ImportedEffect) {
  const { effectId, seed, sampleMs } = input
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('시드는 0~4294967295 사이의 정수여야 합니다.')
  if (!Number.isInteger(sampleMs) || sampleMs < 1 || sampleMs > 1000) throw new Error('샘플 간격은 1~1000ms 사이의 정수여야 합니다.')
  const attacker = input.paletteContext?.attacker
  if (attacker !== undefined && (!Array.isArray(attacker) || attacker.length > 256 || !attacker.every((color) => HEX.test(color)))) {
    throw new Error('공격자 팔레트는 #rrggbb 형식의 색을 최대 256개 담을 수 있습니다.')
  }

  const entry = imported ?? readEffect(game, effectId)
  if (!entry.effect) throw new Error(('problem' in entry && entry.problem) || '이펙트를 읽을 수 없습니다.')
  const layers = effectLayers(entry.effect).filter(layer => !layer.hidden)
  const smoothLayers = layers.filter((layer) => layer.style === 'sheet').filter((layer) => layer.sheet.display === 'smooth')
  const rendererVersion = smoothLayers.length ? 2 : 1
  // Only bakes affected by the new frame bounds or resampling need a new cache entry.
  const smoothRasterChanged = smoothLayers.some(({ sheet, scale, curves }) =>
    sheet.anchor.x === sheet.frameWidth || sheet.anchor.y === sheet.frameHeight ||
    (curves?.size ? curves.size.some(({ value }) => scale * value < 1) : scale < 1))
  const used = new Set(layers.flatMap((layer) => (layer.colorRamp ?? []).flatMap(({ color }) => typeof color === 'string' ? [] : [color.palette])))
  const gamePalette = used.has('game') ? readPalette(game, readSettings(game).palette).palette : null
  const palettes = { ...(gamePalette ? { game: gamePalette } : {}), ...(used.has('attacker') && attacker ? { attacker } : {}) }
  const dir = join(game, entry.dir)
  const fromUrl = (url: string) => Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
  const sheet = 'sheet' in entry ? entry.sheet : entry.sheetImage ? fromUrl(entry.sheetImage) : null
  const layerSheets = 'sheet' in entry ? entry.layerSheets ?? new Map<string, Buffer>() :
    new Map(Object.entries(entry.layerImages ?? {}).map(([file, url]) => [file, fromUrl(url)]))
  const files = effectLayers(entry.effect).flatMap(layer =>
    layer.style === 'sheet' && layer.sheet.file !== 'sheet.png' ? [layer.sheet.file] : [])
  const layerFileHashes = files.length ? Object.fromEntries(files.map(file => {
    const bytes = layerSheets.get(file)
    return [file, bytes ? sha256(bytes) : null]
  })) : null
  const sheetFileHash = sheet && sha256(sheet)
  const sourceHash = sha256(canonical({
    effect: effectDefinition(entry.effect),
    ...(layerFileHashes ? { sheets: { ...layerFileHashes, ...(sheetFileHash && { 'sheet.png': sheetFileHash }) } } : { sheet: sheetFileHash }),
    palettes, seed, sampleMs, rendererVersion,
    ...(smoothRasterChanged && { smoothRaster: 1 }),
    ...(layers.some(layer => layer.style === 'orb' || layer.style === 'streak') && { projectileLoop: 1 })
  }))
  return {
    layers, palettes, rendererVersion, sourceHash, sheet, layerSheets, layerFileHashes, sheetFileHash,
    sheetProblem: 'problem' in entry ? entry.problem : null, resourceDir: entry.dir, baked: join(dir, 'baked'),
    effectFileHash: sha256(imported?.bytes ?? readFileSync(join(dir, 'effect.json')))
  }
}

function latestHash(baked: string): string | null {
  const file = join(baked, 'latest.json')
  if (!plainFile(file)) return null
  const pointer = JSON.parse(readFileSync(file, 'utf8')) as { sourceHash?: unknown }
  return typeof pointer?.sourceHash === 'string' && HASH.test(pointer.sourceHash) ? pointer.sourceHash : null
}

function readRecord(baked: string, hash: string): EffectBakeRecord | null {
  const dir = join(baked, hash)
  if (!directory(dir)) return null
  const file = join(dir, 'manifest.json')
  if (plainFile(file)) {
    const record = JSON.parse(readFileSync(file, 'utf8')) as EffectBakeRecord | null
    if (record?.sourceHash === hash && Array.isArray(record.layers) && Array.isArray(record.warnings) &&
      record.layers.every((layer) => PLAY_ID.test(layer.id) &&
        layer.png === `baked/${hash}/${layer.id}.png` && layer.spriteFrames === `baked/${hash}/${layer.id}.tres` &&
        plainFile(join(dir, `${layer.id}.png`)) && plainFile(join(dir, `${layer.id}.tres`)))) return record
  }
  throw new Error(`이전 굽기 기록이나 파일이 빠져 있습니다. 기존 파일을 보존했습니다: ${hash}`)
}

export function latestEffectBake(dir: string) {
  const baked = join(dir, 'baked')
  const hash = latestHash(baked)
  return hash ? readRecord(baked, hash) : null
}

export function effectBakeStatus(game: string, input: EffectBakeInput): EffectBakeStatus {
  const source = bakeSource(game, input)
  if (!directory(source.baked)) return { latest: null, matches: false }
  const hash = latestHash(source.baked)
  const latest = hash ? readRecord(source.baked, hash) : null
  return { latest, matches: latest?.sourceHash === source.sourceHash }
}

function skipReason(layer: EffectLayer, palettes: EffectPalettes, sheetProblem: string | null): string | null {
  const colors = (layer.colorRamp ?? []).map((stop) => stop.color)
  if ((layer.style === 'sparks' && layer.params.colorSource === 'target') ||
    colors.some((color) => typeof color !== 'string' && color.palette === 'target')) return '피격자 색을 실행 중에 결정하는 층입니다.'
  if (layer.style === 'trail') return '공격자의 이동·동작 프레임 이력이 필요합니다.'
  const unresolved = colors.find((color) => !resolveEffectColor(color, palettes))
  if (unresolved !== undefined && typeof unresolved !== 'string') return `${unresolved.palette} 팔레트 ${unresolved.index + 1}번 색이 필요합니다.`
  return layer.style === 'sheet' ? sheetProblem : null
}

function frameTimes(layer: EffectLayer, life: number, sampleMs: number): number[] {
  const points = new Set([0, life])
  if (layer.style !== 'sheet' || layer.curves?.size || layer.curves?.opacity) {
    if (Math.ceil(life / sampleMs) > MAX_FRAMES) throw new Error('샘플 간격을 늘려 프레임 수를 2048장 이하로 줄이세요.')
    for (let age = sampleMs; age < life; age += sampleMs) points.add(age)
  }
  if (layer.style === 'sheet') {
    let age = 0
    for (const duration of layer.sheet.durations) {
      age += duration
      points.add(age)
    }
  }
  return [...points].sort((a, b) => a - b)
}

function composite(data: Buffer, i: number, r: number, g: number, b: number, alpha: number): void {
  const rest = data[i + 3] / 255 * (1 - alpha)
  const out = alpha + rest
  if (out <= 0) return
  data[i] = Math.round((r * alpha + data[i] * rest) / out)
  data[i + 1] = Math.round((g * alpha + data[i + 1] * rest) / out)
  data[i + 2] = Math.round((b * alpha + data[i + 2] * rest) / out)
  data[i + 3] = Math.round(out * 255)
}

function shrinkSmoothFrame(
  source: PNG, sourceX: number, spec: SheetSpec, target: PNG, targetRow: (y: number) => number,
  size: { w: number; h: number }, opacity: number
): void {
  const { frameWidth: width, frameHeight: height } = spec
  const stepX = width / size.w, stepY = height / size.h
  for (let y = 0; y < size.h; y++) {
    const top = y * stepY, bottom = Math.min(height, (y + 1) * stepY)
    const start = targetRow(y)
    for (let x = 0; x < size.w; x++) {
      const left = x * stepX, right = Math.min(width, (x + 1) * stepX)
      let alpha = 0, red = 0, green = 0, blue = 0
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        const coverY = Math.min(bottom, sy + 1) - Math.max(top, sy)
        for (let sx = Math.floor(left); sx < right; sx++) {
          const coverX = Math.min(right, sx + 1) - Math.max(left, sx)
          const pixel = (sy * source.width + sourceX + sx) * 4
          const weight = source.data[pixel + 3] * coverX * coverY
          alpha += weight
          red += source.data[pixel] * weight
          green += source.data[pixel + 1] * weight
          blue += source.data[pixel + 2] * weight
        }
      }
      if (alpha === 0) continue
      const pixel = start + x * 4
      target.data[pixel] = Math.round(red / alpha)
      target.data[pixel + 1] = Math.round(green / alpha)
      target.data[pixel + 2] = Math.round(blue / alpha)
      target.data[pixel + 3] = Math.round(alpha * opacity / ((right - left) * (bottom - top)))
    }
  }
}

function rasterSmoothFrame(
  source: PNG, sourceX: number, spec: SheetSpec, target: PNG, targetRow: (y: number) => number,
  size: { w: number; h: number }, scale: number, opacity: number, copy: boolean
): void {
  if (size.w === 0 || size.h === 0 || (!copy && opacity <= 0)) return
  if (scale < 1) {
    shrinkSmoothFrame(source, sourceX, spec, target, targetRow, size, opacity)
    return
  }
  const { frameWidth: width, frameHeight: height } = spec
  const data = source.data
  for (let y = 0; y < size.h; y++) {
    const start = targetRow(y)
    if (copy) {
      const row = (y * source.width + sourceX) * 4
      source.data.copy(target.data, start, row, row + width * 4)
      if (opacity !== 1) {
        for (let i = start + 3; i < start + width * 4; i += 4) target.data[i] = Math.round(target.data[i] * opacity)
      }
      continue
    }
    const sy = Math.max(0, Math.min(height - 1, (y + 0.5) / scale - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(y0 + 1, height - 1)
    const ty = sy - y0
    for (let x = 0; x < size.w; x++) {
      const sx = Math.max(0, Math.min(width - 1, (x + 0.5) / scale - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(x0 + 1, width - 1)
      const tx = sx - x0
      const a = (y0 * source.width + sourceX + x0) * 4
      const b = (y0 * source.width + sourceX + x1) * 4
      const c = (y1 * source.width + sourceX + x0) * 4
      const d = (y1 * source.width + sourceX + x1) * 4
      // Weight the colors by their alpha so a transparent source pixel cannot tint its neighbors.
      const wa = (1 - tx) * (1 - ty) * data[a + 3]
      const wb = tx * (1 - ty) * data[b + 3]
      const wc = (1 - tx) * ty * data[c + 3]
      const wd = tx * ty * data[d + 3]
      const alpha = wa + wb + wc + wd
      if (alpha === 0) continue
      const pixel = start + x * 4
      for (let channel = 0; channel < 3; channel++) {
        target.data[pixel + channel] = Math.round((wa * data[a + channel] + wb * data[b + channel] + wc * data[c + channel] + wd * data[d + channel]) / alpha)
      }
      target.data[pixel + 3] = Math.round(alpha * opacity)
    }
  }
}

function rasterLayer(layer: EffectLayer, input: EffectBakeInput, palettes: EffectPalettes, sheet: PNG | null) {
  const life = layer.style === 'sheet' ? sheetCycle(layer.sheet) :
    layer.style === 'orb' ? Math.min(layer.params.pulseMs, layer.params.lifeMs) : materialLife(layer)
  const times = frameTimes(layer, life, input.sampleMs)
  const durations = times.slice(1).map((time, i) => time - times[i])
  const frameCount = durations.length
  if (frameCount > MAX_FRAMES) throw new Error('샘플 간격을 늘려 프레임 수를 2048장 이하로 줄이세요.')
  const styles = times.slice(0, -1).map((age) => layerPaint(layer, age, life, palettes))
  if (styles.some(({ scale }) => !Number.isFinite(scale) || scale > DISPLAY_EDGE)) throw new Error('층의 크기를 줄이세요.')
  const procedural = (frame: number, paint: PaintPixel) => {
    const { scale, color, alpha } = styles[frame]
    if (scale <= 0 || alpha === 0) return
    paintMaterial(layer, times[frame], ORIGIN, scale, input.seed, false, [], color, alpha, paint)
  }
  const sheetRect = (spec: { frameWidth: number; frameHeight: number; anchor: { x: number; y: number } }, scale: number) => ({
    x: Math.round(-spec.anchor.x * scale), y: Math.round(-spec.anchor.y * scale),
    w: Math.floor(spec.frameWidth * scale + 0.5), h: Math.floor(spec.frameHeight * scale + 0.5)
  })
  const tightBounds = layer.style === 'sheet' && (layer.sheet.display === 'smooth' || layer.sheet.file !== 'sheet.png')
  let left = 0, top = 0, right = 1, bottom = 1
  let hasBounds = !tightBounds
  const bounds = (x: number, y: number, w: number, h: number) => {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + w)
    bottom = Math.max(bottom, y + h)
  }
  for (let frame = 0; frame < frameCount; frame++) {
    if (layer.style === 'sheet') {
      const { x, y, w, h } = sheetRect(layer.sheet, styles[frame].scale)
      if (tightBounds && (w === 0 || h === 0)) continue
      if (!hasBounds) {
        left = x
        top = y
        right = x + w
        bottom = y + h
        hasBounds = true
      } else bounds(x, y, w, h)
    } else procedural(frame, bounds)
  }
  const cellWidth = right - left, cellHeight = bottom - top
  if (cellWidth > DISPLAY_EDGE || cellHeight > DISPLAY_EDGE) throw new Error('이펙트 한 칸이 4096×4096px을 넘습니다.')
  const columns = Math.min(frameCount, Math.floor(DISPLAY_EDGE / cellWidth))
  const rows = Math.ceil(frameCount / columns)
  if (cellHeight * rows > DISPLAY_EDGE) throw new Error('시트가 4096×4096px을 넘습니다. 샘플 간격을 늘리거나 크기를 줄이세요.')
  const png = new PNG({ width: columns * cellWidth, height: rows * cellHeight })
  for (let frame = 0; frame < frameCount; frame++) {
    const tx = frame % columns * cellWidth - left
    const ty = Math.floor(frame / columns) * cellHeight - top
    const index = (x: number, y: number) => ((ty + y) * png.width + tx + x) * 4
    if (layer.style === 'sheet' && sheet) {
      const spec = layer.sheet
      const { scale, alpha = 1 } = styles[frame]
      if (scale <= 0) continue
      const rect = sheetRect(spec, scale)
      const { x, y, w, h } = rect
      const sx = sheetFrameAt(spec, times[frame]) * spec.frameWidth
      if (spec.display === 'smooth') {
        rasterSmoothFrame(sheet, sx, spec, png, (py) => index(x, y + py), rect, scale, alpha, scale === 1 && !layer.curves?.size)
        continue
      }
      if (alpha <= 0) continue
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const ix = Math.min(spec.frameWidth - 1, Math.floor((px + 0.5) / scale))
          const iy = Math.min(spec.frameHeight - 1, Math.floor((py + 0.5) / scale))
          const src = (iy * sheet.width + sx + ix) * 4
          composite(png.data, index(x + px, y + py), sheet.data[src], sheet.data[src + 1], sheet.data[src + 2], sheet.data[src + 3] / 255 * alpha)
        }
      }
    } else procedural(frame, (x, y, w, h, color, opacity) => {
      const ink = Number.parseInt(color.slice(1), 16)
      const alpha = Number(pixelOpacity(opacity).toFixed(3))
      if (alpha <= 0) return
      for (let py = y; py < y + h; py++) {
        for (let px = x; px < x + w; px++) composite(png.data, index(px, py), ink >> 16, (ink >> 8) & 255, ink & 255, alpha)
      }
    })
  }
  return { png, cellWidth, cellHeight, columns, frameCount, durations, anchor: { x: -left || 0, y: -top || 0 }, loop: layer.style === 'orb' || layer.style === 'streak' || layer.style === 'sheet' && sheetLoops(layer.sheet, layer.lasts) }
}

function spriteFrames(layer: BakedEffectLayer, path: string): string {
  const cells = layer.durations.map((_, i) => {
    const x = i % layer.columns * layer.cellWidth
    const y = Math.floor(i / layer.columns) * layer.cellHeight
    return `[sub_resource type="AtlasTexture" id="frame_${i}"]\natlas = ExtResource("1")\nregion = Rect2(${x}, ${y}, ${layer.cellWidth}, ${layer.cellHeight})\nfilter_clip = true\n`
  })
  const frames = layer.durations.map((ms, i) => `{ "duration": ${ms * FPS / 1000}, "texture": SubResource("frame_${i}") }`)
  return `[gd_resource type="SpriteFrames" load_steps=${cells.length + 2} format=3]\n\n[ext_resource type="Texture2D" path="${path}" id="1"]\n\n${cells.join('\n')}\n[resource]\nanimations = [{ "frames": [${frames.join(',\n')}], "loop": ${layer.loop}, "name": &"default", "speed": ${FPS}.0 }]\n`
}

function bakePreview(baked: string, record: EffectBakeRecord): EffectBakePreview {
  const layers = record.layers.flatMap(layer => {
    const sheet = PNG.sync.read(readFileSync(join(baked, layer.png.slice('baked/'.length))))
    const { cellWidth, cellHeight, columns, frameCount } = layer
    for (let y = 0; y < sheet.height; y++) {
      for (let x = 0; x < sheet.width; x++) {
        if (!sheet.data[(y * sheet.width + x) * 4 + 3]) continue
        const column = Math.floor(x / cellWidth)
        const row = Math.floor(y / cellHeight)
        if (row * columns + column >= frameCount) continue
        const frame = new PNG({ width: cellWidth, height: cellHeight })
        PNG.bitblt(sheet, frame, column * cellWidth, row * cellHeight, cellWidth, cellHeight, 0, 0)
        return [{ id: layer.id, image: `data:image/png;base64,${PNG.sync.write(frame).toString('base64')}`,
          pixelated: layer.display !== 'smooth' }]
      }
    }
    return []
  })
  if (layers.length) return { layers }
  const reasons = [...new Set(record.warnings.map(({ reason }) => reason))]
  const transparency = record.layers.length ? ['구운 층의 모든 픽셀이 투명합니다.'] : []
  return { layers, emptyReason: [...transparency, ...reasons].join(' ') || '구운 층이 없습니다.' }
}

function writeBake(source: ReturnType<typeof bakeSource>, input: EffectBakeInput, write: (path: string, data: Buffer) => void) {
  const { effectId, seed, sampleMs } = input
  const { sourceHash, effectFileHash, rendererVersion, palettes } = source
  const record: EffectBakeRecord = { effectId, sourceHash, effectFileHash, rendererVersion, seed, sampleMs, resolution: 1,
    palettes, bakedAt: new Date().toISOString(), layers: [], warnings: [] }
  let visible = false
  const sheets = new Map<string, PNG>()
  if (source.sheet && !source.sheetProblem) sheets.set('sheet.png', PNG.sync.read(source.sheet))
  for (const [file, bytes] of source.layerSheets) {
    try { sheets.set(file, PNG.sync.read(bytes)) } catch { /* Report the affected layer below. */ }
  }
  for (const layer of source.layers) {
    const sheet = layer.style === 'sheet' ? sheets.get(layer.sheet.file) ?? null : null
    let problem: string | null = null
    if (layer.style === 'sheet') {
      const { file, frameWidth, frameCount, frameHeight } = layer.sheet
      if (!sheet) problem = file === 'sheet.png' && source.sheetProblem || `${file}을 PNG로 읽을 수 없습니다.`
      else if (file !== 'sheet.png' && (sheet.width !== frameWidth * frameCount || sheet.height !== frameHeight)) {
        problem = `${file}의 PNG 크기와 프레임 정보를 확인하세요.`
      }
    }
    const reason = skipReason(layer, palettes, problem)
    if (reason) {
      record.warnings.push({ layerId: layer.id, reason })
      continue
    }
    const { png, ...cells } = rasterLayer(layer, input, palettes, sheet)
    const entry: BakedEffectLayer = { id: layer.id, png: `baked/${sourceHash}/${layer.id}.png`,
      spriteFrames: `baked/${sourceHash}/${layer.id}.tres`, ...cells, ...(layer.lasts !== undefined && { lasts: layer.lasts }),
      ...(layer.blend && { blend: layer.blend }) }
    if (layer.style === 'sheet' && layer.sheet.display === 'smooth') {
      entry.display = 'smooth'
      entry.resolution = layer.sheet.resolution ?? 1
    }
    write(`${layer.id}.png`, PNG.sync.write(png))
    visible ||= png.data.some((value, index) => index % 4 === 3 && value !== 0)
    write(`${layer.id}.tres`, Buffer.from(spriteFrames(entry, `res://${source.resourceDir}/${entry.png}`)))
    record.layers.push(entry)
  }
  write('manifest.json', jsonBytes(record))
  return { record, visible }
}

const jsonBytes = (data: unknown) => Buffer.from(JSON.stringify(data, null, 2) + '\n')

export function prepareImportedEffectBake(game: string, imported: ImportedEffect, add: (path: string, data: Buffer) => void): void {
  const input = { effectId: imported.effect.id, seed: imported.effect.seed ?? 1, sampleMs: 16 }
  const source = bakeSource(game, input, imported)
  const { baked, sourceHash, effectFileHash } = source
  const record = directory(baked) ? readRecord(baked, sourceHash) : null
  const visible = record ? !bakePreview(baked, record).emptyReason
    : writeBake(source, input, (path, data) => add(`baked/${sourceHash}/${path}`, data)).visible
  add('baked/latest.json', jsonBytes({ sourceHash, effectFileHash, sheetFileHash: source.sheetFileHash, visible,
    ...(source.layerFileHashes && { layerFileHashes: source.layerFileHashes }),
    ...((imported.nativeValues || source.layerFileHashes) && { nativeValues: true }) }))
}

export function bakeEffect(game: string, input: EffectBakeInput): EffectBakeResult {
  try {
    const source = bakeSource(game, input)
    const { baked, sourceHash, effectFileHash } = source
    if (!directory(baked)) mkdirSync(baked)
    let record = readRecord(baked, sourceHash)
    if (!record) {
      const staging = mkdtempSync(join(baked, '.tmp-'))
      try {
        record = writeBake(source, input, (path, data) => writeFileSync(join(staging, path), data)).record
        renameSync(staging, join(baked, sourceHash))
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
    }
    const preview = bakePreview(baked, record)
    const latest = join(baked, 'latest.json')
    if (lstatSync(latest, { throwIfNoEntry: false }) && !plainFile(latest)) throw new Error('baked/latest.json은 일반 파일이어야 합니다.')
    const previous = plainFile(latest) ? readFileSync(latest, 'utf8') : ''
    const previousPointer = readJsonOptional(latest)
    const nativeValues = source.layerFileHashes || isRecord(previousPointer) && previousPointer.nativeValues === true
    const pointer = { sourceHash, effectFileHash, sheetFileHash: source.sheetFileHash, visible: !preview.emptyReason,
      ...(source.layerFileHashes && { layerFileHashes: source.layerFileHashes }),
      ...(nativeValues && { nativeValues: true }) }
    if (previous !== `${JSON.stringify(pointer, null, 2)}\n`) writeJsonAtomic(latest, pointer)
    return { ok: true, record, preview }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
