import { expect, it, vi } from 'vitest'
import { buildTimeline, DEFAULT_A, layoutStage, shapeAtScale } from '../../src/renderer/gym/effects'
import { drawLive, type Live } from '../../src/renderer/gym/stagePaint'
import { newEffectLayer, type EffectFile, type PlayWindow } from '../../src/shared/playAssets'
import { paintMaterial } from '../../src/shared/effectPixels'
import type { MotionPartRig } from '../../src/shared/contracts/assets'
import fixture from '../fixtures/weapon-tip.json'
import w55 from '../fixtures/w55-slash.json'

it('draws weapon layers on the shared attack tips and leaves explicit ground layers in place', () => {
  const actorImage = {} as ImageBitmap
  const effectImage = {} as ImageBitmap
  const positions: number[][] = []
  const slashPixels: number[][] = []
  let current = [0, 0]
  let fillStyle = ''
  const ctx = {
    canvas: { width: 300, height: 200 }, globalAlpha: 1, imageSmoothingEnabled: false,
    set fillStyle(value: string) { fillStyle = value },
    setTransform: vi.fn(), fillRect: (x: number, y: number) => {
      if (fillStyle.startsWith('rgba(255,255,255,')) slashPixels.push([x, y])
    }, save: vi.fn(), restore: vi.fn(), scale: vi.fn(), strokeRect: vi.fn(),
    translate: (x: number, y: number) => { current = [x, y] },
    drawImage: (image: ImageBitmap) => { if (image === effectImage) positions.push(current) }
  }
  const sheet = { file: 'sheet.png' as const, frameWidth: 1, frameHeight: 1, frameCount: 1,
    durations: [100], loop: true, anchor: { x: 0, y: 0 } }
  const material = { style: 'sheet' as const, sheet }
  const slash = { ...w55.layers[0], style: 'slash' as const, trigger: 'inherit' as const, follow: 'world' as const, order: 3 }
  const layers = [
    { ...newEffectLayer('inherited', material), lasts: { ms: 2000 } },
    { ...newEffectLayer('attacker', material), attach: 'attacker' as const, lasts: { ms: 2000 } },
    { ...newEffectLayer('ground', material), attach: 'ground' as const, lasts: { ms: 2000 } },
    slash
  ]
  const effect: EffectFile = { version: 2, id: 'slash', name: 'Slash', description: '', ...material, layers }
  const ref = { effect: 'slash', at: 'start' as const, frame: 0, when: 'always' as const,
    attach: 'weapon' as const, offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const window: PlayWindow = { index: 0, ref, effect, startBase: 0, endBase: 2000, t0: 0, t1: 2000 }
  const shape = shapeAtScale({ width: fixture.frameWidth, height: fixture.frameHeight, box: null, facesLeft: false }, 0.44)
  const layout = layoutStage(shape, shape)
  layout.attacker.y = 50
  layout.attacker.flip = true
  layout.attacker.path.miss = { start: 100, hit: 100 }
  layout.floor = 50 + fixture.frameHeight * 0.44
  const actor = { bitmap: actorImage, frameWidth: fixture.frameWidth, frameHeight: fixture.frameHeight,
    partRig: fixture.partRig as MotionPartRig, scale: 0.44 }
  const live: Live = { input: { tl: buildTimeline(fixture.durations, 1, DEFAULT_A, false, 2000), profile: DEFAULT_A,
    layout, scene: 'miss', seed: 1, targetDurations: [100] }, windows: [window], play: null,
  bitmaps: new Map([['e:slash', effectImage]]), attacker: actor, target: actor, sparks: [], reduced: true, scale: 1,
  speed: 1, loop: false, sound: null, soundOn: false, sounds: [], attachedOn: false, alternate: false, showHitbox: false }
  const draw = (time: number) => {
    positions.length = 0
    slashPixels.length = 0
    drawLive(ctx as unknown as CanvasRenderingContext2D, live, time)
    return positions.map(point => [...point])
  }
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  try {
    // Same fixture and transform as the Godot test; canvas pixel snapping differs by at most half a pixel.
    expect(draw(0).slice(0, 2)).toEqual([[116, 78], [116, 78]])
    expect(draw(120).slice(0, 2)).toEqual([[128, 56], [128, 56]])
    const expectedSlash: number[][] = []
    paintMaterial(slash, 120, { x: 127.94, y: 55.94 }, 1, 0, false, [], undefined, undefined,
      (x, y) => expectedSlash.push([x, y]))
    expect(slashPixels.length).toBeGreaterThan(0)
    expect(slashPixels).toEqual(expectedSlash)
    expect(draw(260)).toEqual([[124, 75], [124, 75], [layout.contact.x, Math.round(layout.floor)]])
    expect(draw(340).slice(0, 2)).toEqual([[124, 75], [124, 75]])
    expect(draw(700).slice(0, 2)).toEqual([[124, 75], [124, 75]])
    layout.attacker.path.hit = { start: 100, hit: 100 }
    live.input.scene = 'hit'
    live.input.profile = { ...DEFAULT_A, flash: 0, particles: 0, ring: false, shake: 0 }
    live.input.tl = buildTimeline(fixture.durations, 1, live.input.profile, true, 2000)
    expect(draw(119).slice(0, 2)).toEqual([[116, 78], [116, 78]])
    expect(draw(120).slice(0, 2)).toEqual([[128, 56], [128, 56]])
    expect(draw(140).slice(0, 2)).toEqual([[128, 56], [128, 56]])
    expect(draw(160).slice(0, 2)).toEqual([[128, 56], [128, 56]])
    expect(draw(300).slice(0, 2)).toEqual([[124, 75], [124, 75]])
  } finally { vi.unstubAllGlobals() }
})
