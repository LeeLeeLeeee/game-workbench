import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { chromium } from '@playwright/test'
import { PNG } from 'pngjs'
import { build } from 'vite'
import { expect, it } from 'vitest'
import { makeEffectMaterial } from '../../src/main/assets/effectMaterial'
import { writeSettings } from '../../src/main/workbench'
import type { AssetEffect } from '../../src/shared/assetEffects'
import { effectMargin } from '../../src/shared/effectShader'
import type { PreviewInput, capture } from './asset-effects-preview'
import { requirePrereqs } from '../fixtures/test-prereqs'

declare global {
  interface Window { FxPreview: { capture: typeof capture } }
}

const godot = requirePrereqs('godot').godot ?? ''
const width = 48
const height = 24
const middleRow = height / 2

function prepareProject(game: string) {
  writeSettings(game, { characterDir: 'assets', defaultFps: null, palette: null })
  // macOS keychain access can fail in test runners. Use the system PEM bundle when available.
  const tls = process.platform === 'darwin' && existsSync('/etc/ssl/cert.pem')
    ? '[network]\ntls/certificate_bundle_override="/etc/ssl/cert.pem"\n' : ''
  writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n' + tls)
}

function sourceImage(character: boolean): Buffer {
  // Render the middle of a three-frame strip. Both neighbours are solid red; the current
  // frame has one white pixel at its right edge. A bad UV lookup makes a red fringe.
  const png = new PNG({ width: character ? width * 3 : width, height })
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4
      if (!character) png.data.set([32, 32, 32, 255], i)
      else if (x < width || x >= width * 2) png.data.set([255, 0, 0, 255], i)
      else if (x === width * 2 - 1 && y === middleRow) png.data.set([255, 255, 255, 255], i)
    }
  }
  return PNG.sync.write(png)
}

function prepare(game: string, asset: 'character' | 'map', effects: AssetEffect[], folder: string = asset) {
  const character = asset === 'character'
  const dir = join(game, 'assets', folder)
  const name = character ? 'walk' : 'background'
  const target = character ? name : name + '.png'
  const source = join(dir, name + '.png')
  const frames = character ? 3 : 1
  mkdirSync(dir, { recursive: true })
  writeFileSync(source, sourceImage(character))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: asset, motions: {
    [name]: { frameCount: frames, frameWidth: width, frameHeight: height }
  } }))
  writeFileSync(join(dir, 'asset-effects.json'), JSON.stringify({ version: 1, targets: { [target]: effects } }))
  const material = makeEffectMaterial(game, folder, target)
  return { source, effects, frames, material: 'res://' + relative(game, join(material.folder, 'effect.tres')).split('\\').join('/') }
}

function characterMetrics(png: PNG, pad: number) {
  const row = middleRow + pad
  let left = png.width, right = -1, peak = -1, neighborPixels = 0
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i] !== png.data[i + 1]) neighborPixels++
  }
  for (let x = 0; x < png.width; x++) {
    const value = png.data[(row * png.width + x) * 4]
    if (value > 0) { left = Math.min(left, x); right = x }
    if (value === 255) peak = x
  }
  return { shake: peak - (width - 1 + pad), glowLeft: peak - left, glowRight: right - peak, neighborPixels }
}

function fogTravel(first: PNG, later: PNG): number {
  let best = Infinity, travel = NaN
  for (let dx = -10; dx <= 10; dx++) {
    let difference = 0
    for (let y = 0; y < height; y++) {
      for (let x = 10; x < width - 10; x++) {
        difference += Math.abs(first.data[(y * width + x) * 4] - later.data[(y * width + x + dx) * 4])
      }
    }
    if (difference < best) { best = difference; travel = dx }
  }
  return travel
}

// cd app && npm run test:godot -- tests/godot/asset-effects.test.ts
it.skipIf(!existsSync(godot))('compiles the exported effect material in headless Godot', () => {
  const game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-effect-headless-')))
  try {
    prepareProject(game)
    const { material } = prepare(game, 'character', [
      { id: 'mist', kind: 'fog', on: true, values: { color: '#BDD3DF', density: 100, direction: 'right', speed: 2 } },
      { id: 'edge', kind: 'glow', on: true, values: { threshold: 70, strength: 100, radius: 3 } },
      { id: 'move-x', kind: 'shake', on: true, values: { axis: 'x', amount: 3, rate: 1 } },
      { id: 'move-y', kind: 'shake', on: true, values: { axis: 'y', amount: 1, rate: 2 } }
    ])
    writeFileSync(join(game, 'check.gd'), `extends SceneTree

func _initialize():
	var material: ShaderMaterial = load("${material}")
	quit(0 if material and material.shader else 1)
`)
    const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'check.gd'], { encoding: 'utf8', timeout: 10000 })
    const log = result.stdout + result.stderr
    expect(result.status, log).toBe(0)
    expect(log).not.toMatch(/(?:SCRIPT |SHADER )?ERROR:/)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

// Requires a display for Godot's compatibility renderer; --headless uses the dummy renderer.
it.skipIf(!existsSync(godot))('compares exported Sprite2D materials with WebGL2 at fixed times', async () => {
  const game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-effect-compare-')))
  const browser = await chromium.launch({
    channel: existsSync('/Applications/Google Chrome.app') ? 'chrome' : undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  try {
    prepareProject(game)
    const char = prepare(game, 'character', [
      { id: 'move', kind: 'shake', on: true, values: { axis: 'x', amount: 3, rate: 1 } },
      { id: 'edge', kind: 'glow', on: true, values: { threshold: 70, strength: 100, radius: 3 } }
    ])
    const map = prepare(game, 'map', [
      { id: 'mist', kind: 'fog', on: true, values: { color: '#BDD3DF', density: 100, direction: 'right', speed: 2 } }
    ])
    const fastFog = prepare(game, 'map', [
      { id: 'fast', kind: 'fog', on: true, values: { color: '#BDD3DF', density: 100, direction: 'right', speed: 15 } }
    ], 'fast-fog')
    const fogTimes = [4.19, 4.2, 4.201, 3599.999, 0]
    const cases: (ReturnType<typeof prepare> & {
      seconds: number; scale?: number; rectScale?: number; trimLeft?: number; animated?: boolean; flipH?: boolean; flipV?: boolean
    })[] = [
      { ...char, seconds: 0.25 }, { ...char, seconds: 0.75 },
      { ...map, seconds: 0 }, { ...map, seconds: 3 },
      { ...char, seconds: 0.25, rectScale: 0.5 }, { ...char, seconds: 0.25, rectScale: 2 },
      ...[false, true].flatMap(animated => [[true, false], [false, true], [true, true]].map(([flipH, flipV]) =>
        ({ ...char, seconds: 0.25, animated, flipH, flipV, scale: 2 }))),
      ...[false, true].map(flipH => ({ ...char, seconds: 0.25, animated: true, trimLeft: 6, flipH, flipV: false })),
      ...fogTimes.map(seconds => ({ ...fastFog, seconds }))
    ]
    const samples = cases.map((sample, i) => {
      const pad = effectMargin(sample.effects)
      const scale = sample.scale ?? 1
      return { ...sample, scale, frame: sample.frames === 1 ? 0 : 1, pad, width: (width + 2 * pad) * scale, height: (height + 2 * pad) * scale, output: join(game, i + '.png') }
    })
    writeFileSync(join(game, 'samples.json'), JSON.stringify(samples))
    const result = spawnSync(godot, ['--path', game, '--resolution', '128x128', '--rendering-method', process.env.GODOT_RENDERING_METHOD ?? 'gl_compatibility', '--script', join(__dirname, 'asset-effects-capture.gd')], { encoding: 'utf8', timeout: 30000 })
    const log = result.stdout + result.stderr
    expect(result.status, log).toBe(0)
    expect(log).not.toMatch(/(?:SCRIPT |SHADER )?ERROR:/)

    await build({ configFile: false, logLevel: 'warn', define: { 'process.env.NODE_ENV': '"production"' }, build: { emptyOutDir: true,
      outDir: join(game, 'web'), lib: { entry: join(__dirname, 'asset-effects-preview.ts'), name: 'FxPreview', formats: ['iife'], fileName: () => 'preview.js' }
    } })
    const page = await browser.newPage()
    page.on('pageerror', error => console.error(error.message))
    await page.addScriptTag({ path: join(game, 'web/preview.js') })
    const web: PNG[] = [], engine: PNG[] = []
    let maxDelta = 0
    for (const sample of samples) {
      const input: PreviewInput = {
        source: 'data:image/png;base64,' + readFileSync(sample.source).toString('base64'),
        frame: { x: sample.frame * width, y: 0, width, height }, effects: sample.effects, timeMs: sample.seconds * 1000,
        scale: sample.scale, flipH: sample.flipH ?? false, flipV: sample.flipV ?? false
      }
      const base64 = await page.evaluate((data) =>
        window.FxPreview.capture(data), input)
      const a = PNG.sync.read(Buffer.from(base64, 'base64')), b = PNG.sync.read(readFileSync(sample.output))
      expect([a.width, a.height, b.width, b.height]).toEqual([sample.width, sample.height, sample.width, sample.height])
      if (sample.trimLeft) expect(characterMetrics(b, sample.pad).neighborPixels).toBe(0)
      for (let i = 0; i < a.data.length; i++) maxDelta = Math.max(maxDelta, Math.abs(a.data[i] - b.data[i]))
      web.push(a)
      engine.push(b)
    }
    for (const [renderer, pictures] of [['web', web], ['godot', engine]] as const) {
      const positive = characterMetrics(pictures[0], samples[0].pad)
      const negative = characterMetrics(pictures[1], samples[1].pad)
      const fog = fogTravel(pictures[2], pictures[3])
      const [early, boundary, next, beforeRollover, afterRollover] = pictures.slice(-fogTimes.length)
      expect(early.data.equals(boundary.data)).toBe(true)
      expect(fogTravel(boundary, next)).toBe(1)
      expect(fogTravel(beforeRollover, afterRollover)).toBe(1)
      console.info(renderer, { positive, negative, fog })
      expect(positive).toEqual({ shake: 3, glowLeft: 3, glowRight: 3, neighborPixels: 0 })
      expect(negative).toEqual({ ...positive, shake: -3 })
      expect(fog).toBe(6)
      expect(characterMetrics(pictures[4], samples[4].pad)).toEqual(positive)
    }
    console.info('Maximum RGBA channel difference on black', maxDelta)
    expect(maxDelta).toBeLessThanOrEqual(1)
  } finally {
    await browser.close()
    rmSync(game, { recursive: true, force: true })
  }
})
