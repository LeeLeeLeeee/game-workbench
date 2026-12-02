import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { exportPathEffect } from '../../src/main/assets/pathEffect'
import { savePath } from '../../src/main/assets/pathStore'
import { duplicateEffect, readEffect, saveEffect } from '../../src/main/assets/playAssets'
import { pathEffectPixels, planPathEffect } from '../../src/shared/pathEffectPixels'
import { DEFAULT_PATH_PLACEMENT, pathValue } from '../../src/shared/paths'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_A, DEFAULT_B, PRESETS, advance, baseAt, buildTimeline, chooseActors, defaultHitFrame, effectWindows, frameAt, frameBounds,
  frozenAt, keepTime, layoutStage, readLab, resumeFrom, sceneAt, soundDue, type EffectProfile, type SceneInput
} from '../../src/renderer/gym/effects'

const durations = [70, 100, 60, 140]
const quiet: EffectProfile = { ...DEFAULT_B, trail: false, ring: false, dust: false, particles: 0, flash: 0, knockback: 0, shake: 0, screenFlash: 0 }
const layout = layoutStage(
  { width: 92, height: 72, box: { x0: 20, y0: 30, x1: 80, y1: 60 }, facesLeft: false },
  { width: 72, height: 64, box: { x0: 6, y0: 16, x1: 66, y1: 62 }, facesLeft: false })
const input = (profile: EffectProfile, contact = true, seed = 4172): SceneInput => ({
  tl: buildTimeline(durations, 1, profile, contact), profile, layout, scene: contact ? 'hit' : 'miss', seed, targetDurations: [200, 160, 150]
})

afterEach(() => vi.restoreAllMocks())

describe('time line', () => {
  it('inserts the hit-stop at the hit frame and keeps the unequal frame durations', () => {
    const tl = buildTimeline(durations, 1, { ...quiet, hitstop: 80 }, true)
    expect(tl.segs.slice(0, 5).map((s) => [s.kind, s.frame, s.t0, s.t1])).toEqual([
      ['frame', 0, 0, 70], ['freeze', 1, 70, 150], ['frame', 1, 150, 250], ['frame', 2, 250, 310], ['frame', 3, 310, 450]])
    expect(tl.segs.filter((s) => s.kind === 'frame')).toHaveLength(4) // the stop is not extra frames
    expect([frameAt(tl, 69), frameAt(tl, 70), frameAt(tl, 249), frameAt(tl, 250), frameAt(tl, 449)]).toEqual([0, 1, 1, 2, 3])
    expect([frozenAt(tl, 69), frozenAt(tl, 70), frozenAt(tl, 149), frozenAt(tl, 150)]).toEqual([false, true, true, false])
    // Both actors' animation time stops during the hit-stop.
    expect([baseAt(tl, 70), baseAt(tl, 110), baseAt(tl, 150), baseAt(tl, 200)]).toEqual([70, 70, 70, 120])
  })

  it('holds the last pose only as long as effects need, and a miss has no hit-stop', () => {
    const late = buildTimeline(durations, 3, { ...DEFAULT_B, hitstop: 50 }, true)
    const hold = late.segs[late.segs.length - 1]
    expect(hold.kind).toBe('hold')
    expect(hold.t0).toBe(late.motionEnd)
    expect(late.total).toBeGreaterThanOrEqual(late.hitAt + 50 + 420)
    const miss = buildTimeline(durations, 1, { ...DEFAULT_B, hitstop: 90, trail: false }, false)
    expect(miss.hitstop).toBe(0)
    expect(miss.segs.some((s) => s.kind === 'freeze')).toBe(false)
    expect(miss.total).toBe(370)
  })

  it('keeps the same moment when A/B or the hit-stop changes, and resumes instead of restarting', () => {
    const a = buildTimeline(durations, 1, { ...quiet, hitstop: 40 }, true)
    const b = buildTimeline(durations, 1, { ...quiet, hitstop: 90 }, true)
    const inStop = a.hitAt + 20
    expect(keepTime(a, b, inStop)).toBe(b.hitAt + 20)
    expect(frozenAt(b, keepTime(a, b, inStop))).toBe(true)
    const third = a.starts[3] + 33
    expect(frameAt(b, keepTime(a, b, third))).toBe(3)
    expect(keepTime(a, b, third) - b.starts[3]).toBe(33)
    expect(keepTime(b, a, keepTime(a, b, third))).toBe(third)
    // Paused clock: resume continues from the paused point; only a finished run starts over.
    expect(resumeFrom(inStop, a.total)).toBe(inStop)
    expect(resumeFrom(a.total, a.total)).toBe(0)
    expect(advance(100, 16, 0.5, a.total, true)).toEqual({ t: 108, wrapped: false, ended: false })
    expect(advance(a.total - 1, 16, 1, a.total, true)).toEqual({ t: 0, wrapped: true, ended: false })
    expect(advance(a.total - 1, 16, 1, a.total, false)).toEqual({ t: a.total, wrapped: false, ended: true })
  })
})

describe('hit sound timing', () => {
  /** Plays like the rAF loop: a dt=0 first tick, then 16ms steps; returns the times a sound fired. */
  const play = (at: number, total: number, ticks: number, from = 0): { fired: number[]; t: number } => {
    const fired: number[] = []
    let t = from
    for (let i = 0; i < ticks; i++) {
      const step = advance(t, i === 0 ? 0 : 16, 1, total, true)
      if (soundDue(at, t, step, total)) fired.push(t)
      t = step.t
    }
    return { fired, t }
  }

  it('plays a 0ms sound once from the start and once per loop, and a positive time once per loop', () => {
    // 100ms loop, 1+20 ticks ≈ 3 passes through 0.
    expect(play(0, 100, 21).fired).toEqual([0, 0, 0])
    expect(play(50, 100, 21).fired).toHaveLength(3)
    expect(play(99, 100, 8).fired).toHaveLength(1) // reached in the step that wraps (96 → end)
  })

  it('pausing, resuming and zero-length steps never repeat a sound', () => {
    const first = play(50, 1000, 5) // t 0 → 64, sound at 50 fired
    expect(first.fired).toHaveLength(1)
    expect(play(50, 1000, 5, resumeFrom(first.t, 1000)).fired).toHaveLength(0)
    expect(soundDue(0, 0, { t: 0, wrapped: false }, 100)).toBe(false)
    expect(soundDue(null, 0, { t: 16, wrapped: false }, 100)).toBe(false)
  })
})

describe('effects', () => {
  it('starts flash and shake at contact, knockback/sparks/dust only after the hit-stop', () => {
    const profile: EffectProfile = { ...DEFAULT_B, hitstop: 80, flash: 120 }
    const run = input(profile)
    const { hitAt } = run.tl
    const w = effectWindows(hitAt, 80, profile, true)
    expect(w.flash).toEqual([hitAt, hitAt + 120])
    expect(w.knock?.[0]).toBe(hitAt + 80)
    expect(w.particles?.[0]).toBe(hitAt + 80)
    const before = sceneAt(run, hitAt - 1)
    const stop = sceneAt(run, hitAt + 79)
    const after = sceneAt(run, hitAt + 120)
    expect(before.target.flash).toBe(false)
    expect(stop.frozen && stop.target.flash && stop.shaking).toBe(true)
    expect(stop.target.x).toBe(layout.target.x)
    expect(stop.particles).toHaveLength(0)
    expect(stop.ring?.r).toBe(2) // the ring marks the contact point but does not grow while time is stopped
    expect(after.target.x).toBeGreaterThan(layout.target.x)
    expect(after.particles.length).toBeGreaterThan(0)
    expect(after.dust.length).toBeGreaterThan(0)
    for (const p of after.dust) expect(p.y).toBeGreaterThan(layout.floor - 8)
  })

  it('draws the same sparks and dust for the same seed without Math.random', () => {
    const random = vi.spyOn(Math, 'random')
    const t = input(DEFAULT_B).tl.hitAt + DEFAULT_B.hitstop + 90
    const first = sceneAt(input(DEFAULT_B, true, 4172), t)
    expect(sceneAt(input(DEFAULT_B, true, 4172), t)).toEqual(first)
    expect(sceneAt(input(DEFAULT_B, true, 905), t).particles).not.toEqual(first.particles)
    expect(random).not.toHaveBeenCalled()
  })

  it('sparks start at the contact between the two actors', () => {
    const run = input({ ...DEFAULT_B, particles: 20 })
    const early = sceneAt(run, run.tl.hitAt + DEFAULT_B.hitstop + 1)
    for (const p of early.particles) {
      expect(Math.abs(p.x - layout.contact.x)).toBeLessThan(2)
      expect(Math.abs(p.y - layout.contact.y)).toBeLessThan(2)
    }
  })

  it('a miss still plays the attack and trail but has no target or contact effects', () => {
    const profile = PRESETS[2].profile
    const run = input(profile, false)
    let ghosts = 0
    for (let t = 0; t < run.tl.total; t += 5) {
      const frame = sceneAt(run, t)
      expect(frame.target.flash).toBe(false)
      expect(frame.target.x).toBe(layout.target.x)
      expect(frame.particles).toHaveLength(0)
      expect(frame.dust).toHaveLength(0)
      expect(frame.ring).toBeNull()
      expect(frame.shaking).toBe(false)
      expect(frame.screenFlash).toBe(0)
      ghosts += frame.ghosts.length
    }
    expect(ghosts).toBeGreaterThan(0)
    expect(effectWindows(run.tl.hitAt, 0, profile, false).sound).toBeNull()
  })
})

describe('stage layout', () => {
  it('faces the actors, overlaps them at the hit frame and stops a miss short, with room to knock back', () => {
    const attackerFront = layout.attacker.path.hit.hit + 80
    expect(attackerFront - layout.target.front).toBe(3)
    expect(layout.target.front - (layout.attacker.path.miss.hit + 80)).toBe(20)
    expect(layout.target.flip).toBe(true)
    expect(layout.attacker.flip).toBe(false)
    expect(layout.width).toBeGreaterThanOrEqual(layout.target.x + 72)
    expect(layout.width - (layout.target.x + 72 - 6)).toBeGreaterThanOrEqual(40)
    expect(layout.floor - layout.attacker.y).toBe(72)
    expect(layout.floor - layout.target.y).toBe(64)
    const leftFacing = layoutStage({ width: 92, height: 72, box: { x0: 12, y0: 30, x1: 72, y1: 60 }, facesLeft: true },
      { width: 96, height: 84, box: null, facesLeft: true })
    expect(leftFacing.attacker.flip).toBe(true)
    expect(leftFacing.target.flip).toBe(false)
    expect(leftFacing.attacker.path.hit.hit + (92 - 12) - leftFacing.target.front).toBe(3)
  })

  it('reads opaque bounds per frame of a strip', () => {
    const data = new Uint8ClampedArray(4 * 3 * 2 * 2)
    data[(1 * 6 + 3 + 1) * 4 + 3] = 255 // sheet 6 wide; frame 1 (x 3..5), pixel (1,1)
    expect(frameBounds(data, 6, 3, 2, 2)).toEqual([null, { x0: 1, y0: 1, x1: 2, y1: 2 }])
  })
})

describe('defaults and stored lab', () => {
  it('picks an attack-capable attacker and a standing target from what is registered', () => {
    const motions = (...names: string[]) => names.map((name) => ({ name, frameCount: name === '기준그림' ? 1 : 8 }))
    const list = [
      { name: 'b_bat', kind: 'character', motions: motions('기준그림', 'idle', 'walk', 'attack') },
      { name: 'k_knight', kind: 'character', motions: motions('idle', 'walk', 'attack') },
      { name: 's_slime', kind: 'character', motions: motions('기준그림', 'idle', 'attack') },
      { name: 'w_wolf', kind: 'character', motions: motions('기준그림') }
    ]
    expect(chooseActors(list, null)).toEqual({ attacker: 'b_bat', target: 's_slime' })
    expect(chooseActors(list, 'w_wolf')).toEqual({ attacker: 'w_wolf', target: 'b_bat' })
    expect(chooseActors([list[3]], null)).toEqual({ attacker: 'w_wolf', target: 'w_wolf' })
    expect(defaultHitFrame(8, [{ intent: '준비', next: '' }, { intent: '물기 타격', next: '' }])).toBe(1)
    expect(defaultHitFrame(8)).toBe(3)
  })

  it('carries the old five values into B and keeps saved experiments', () => {
    const legacy = '{"hitstop":110,"flash":130,"knockback":24,"shake":6,"particles":18}'
    const lab = readLab(null, legacy)
    expect(lab.A).toEqual(DEFAULT_A)
    expect(lab.B).toEqual({ ...DEFAULT_B, hitstop: 110, flash: 130, knockback: 24, shake: 6, particles: 18 })
    expect(readLab(null, '{').B).toEqual(DEFAULT_B)
    const saved = { name: '묵직', memo: '', pick: 'B', A: lab.A, B: lab.B, scene: 'miss', seed: 9, hitFrame: 4, savedAt: '',
      attacker: { name: 'bat', motion: 'attack', facesLeft: false }, target: { name: 'slime', motion: 'idle', facesLeft: true } }
    const stored = JSON.stringify({ version: 1, A: { ...DEFAULT_A, hitstop: 999 }, B: lab.B, saved: [saved, { name: '' }] })
    const next = readLab(stored, '{"hitstop":5}')
    expect(next.A.hitstop).toBe(200)
    expect(next.B.hitstop).toBe(110)
    expect(next.saved).toHaveLength(1)
    expect(next.saved[0]).toMatchObject({ name: '묵직', scene: 'miss', seed: 9, hitFrame: 4, target: { facesLeft: true } })
  })
})

it('uses the saved skill knock direction, duration and easing throughout its preview', () => {
  const preview = input({ ...quiet, knockback: 32 })
  preview.tl = buildTimeline(durations, 1, preview.profile, true, 0, { knockMs: 800, knockEase: 'linear', knockDirection: 'toward' })
  const resume = preview.tl.hitAt + preview.tl.hitstop
  expect(preview.tl.total).toBe(resume + 800)
  expect(sceneAt(preview, resume + 400).target.x).toBe(layout.target.x - 16)
  expect(sceneAt(preview, resume + 800).target.x).toBe(layout.target.x - 32)
})

it('exports the exact preview pixels and preserves the source through effect edits and copies', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-path-effect-'))
  try {
    const source = pathValue(savePath(game, null, {
      name: '반달', meaning: '칼끝', view: 'side', anchor: 'actorFeet', kind: 'timed',
      backdrop: { width: 30, height: 24, heightPx: 20 },
      points: [{ x: 4, y: -8, tMs: 0 }, { x: 10, y: -4, tMs: 80 }]
    }))
    const placement = { ...DEFAULT_PATH_PLACEMENT, targetHeightPx: 10, offsetX: 2 }
    const result = exportPathEffect(game, source.path, source.sha256, placement)
    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    const entry = readEffect(game, result.id)
    const ordinaryEffectDir = join(game, 'assets/effects/ordinary')
    mkdirSync(ordinaryEffectDir)
    expect(statSync(join(game, entry.dir)).mode & 0o777).toBe(statSync(ordinaryEffectDir).mode & 0o777)
    const effect = entry.effect
    expect(effect).toMatchObject({
      version: 2, pathSource: { ...source, placement },
      layers: [{ attach: 'attacker', follow: 'world', style: 'sheet' }]
    })
    if (effect?.version !== 2) throw new Error(entry.problem ?? 'Expected an exported v2 effect')
    const png = PNG.sync.read(readFileSync(join(game, entry.dir, 'sheet.png')))
    const plan = pathValue(planPathEffect(source.path, placement))
    const { frameWidth: w, frameHeight: h, frameCount: count } = plan.sheet
    expect([png.width, png.height]).toEqual([w * count, h])
    for (let i = 0; i < count; i++) {
      const cell = Buffer.alloc(w * h * 4)
      for (let y = 0; y < h; y++) {
        const start = (y * count + i) * w * 4
        cell.set(png.data.subarray(start, start + w * 4), y * w * 4)
      }
      expect(cell).toEqual(Buffer.from(pathEffectPixels(plan, i)))
    }
    writeFileSync(join(game, 'art/make/.paths', source.path.id, 'v1.json'), JSON.stringify(source.path))
    expect(exportPathEffect(game, source.path, source.sha256, placement)).toMatchObject({ ok: false, message: expect.stringContaining('달라졌습니다') })
    rmSync(join(game, 'art/make/.paths'), { recursive: true })
    const copy = duplicateEffect(game, result.id)
    expect(copy).toMatchObject({ ok: true })
    if (!copy.ok) return
    expect(readEffect(game, copy.id).effect).toMatchObject({ pathSource: { ...source, placement } })
    expect(saveEffect(game, { ...effect, name: '고친 이름', pathSource: undefined }, false).ok).toBe(true)
    expect(readEffect(game, result.id).effect).toMatchObject({ name: '고친 이름', pathSource: { ...source, placement } })
  } finally { rmSync(game, { recursive: true, force: true }) }
})
