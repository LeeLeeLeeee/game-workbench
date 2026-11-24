import { describe, expect, it } from 'vitest'
import { newEffectLayer, parseEffect, TEMPLATES, type EffectBody } from '../../src/shared/playAssets'
import { paintMaterial } from '../../src/shared/effectPixels'
import { parseToolArgs } from '../../src/shared/mcpSchemas'

// 물결 3 E5: 새 재료 넷(휘두르기 궤적·충격선·투사체 몸통·꼬리). 그리기는 앱 캔버스와 굽기가 같이 쓰는 paintMaterial로 확인한다.
type Dot = { x: number; y: number; color: string; alpha: number }
function paint(body: EffectBody, age: number, flip = false, seed = 7): Dot[] {
  const out: Dot[] = []
  paintMaterial(body, age, { x: 100, y: 100 }, 1, seed, flip, [], undefined, undefined, (x, y, w, h, color, alpha) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: x + dx, y: y + dy, color, alpha })
  })
  return out
}
const NEW = ['slash', 'lines', 'orb', 'streak'] as const

describe('E5 새 재료', () => {
  it('reads each one as a v2 layer and through save_effect, and refuses a value out of range', () => {
    for (const style of NEW) {
      const layer = newEffectLayer('layer-1', TEMPLATES[style])
      const effect = { version: 2, id: 'x', name: style, description: '', layers: [layer] }
      expect(parseEffect(effect).ok).toBe(true)
      expect(parseToolArgs('save_effect', { gameId: 'g', effect: { version: 2, name: style, layers: [layer] } }).ok).toBe(true)
    }
    const wide = { version: 2, id: 'x', name: 'x', description: '', layers: [{ ...newEffectLayer('l', TEMPLATES.slash), params: { ...TEMPLATES.slash.params, radius: 200 } }] }
    const parsed = parseEffect(wide)
    expect(parsed.ok ? [] : parsed.problems.join()).toContain('params.radius: 4–64')
    const flat = { version: 2, id: 'x', name: 'x', description: '', layers: [{ ...newEffectLayer('l', TEMPLATES.slash), params: { ...TEMPLATES.slash.params, toDeg: -70 } }] }
    expect(parseEffect(flat).ok).toBe(false)
  })

  it('draws every new material during its life and nothing after', () => {
    for (const style of NEW) {
      const body = TEMPLATES[style]
      expect(paint(body, body.params.lifeMs * 0.3).length, style).toBeGreaterThan(0)
      expect(paint(body, body.params.lifeMs).length, style).toBe(0)
    }
  })

  it('swings the slash head from fromDeg to toDeg (forward is +x, flip mirrors)', () => {
    const p = TEMPLATES.slash.params
    const lowest = (dots: Dot[]): number => Math.max(...dots.map((d) => d.y))
    expect(lowest(paint(TEMPLATES.slash, p.lifeMs * p.sweep / 100 * 0.2))).toBeLessThan(lowest(paint(TEMPLATES.slash, p.lifeMs * p.sweep / 100 * 0.95)))
    const right = paint(TEMPLATES.slash, 60).every((d) => d.x >= 100)
    const left = paint(TEMPLATES.slash, 60, true).every((d) => d.x <= 100)
    expect([right, left]).toEqual([true, true])
  })

  it('pulls the tail behind the travel direction and fades it; the orb has its core colour in the middle', () => {
    const tail = paint(TEMPLATES.streak, 100)
    expect(tail.every((d) => d.x < 100)).toBe(true)
    expect(paint(TEMPLATES.streak, 100, true).every((d) => d.x > 100)).toBe(true)
    const far = tail.reduce((a, b) => a.x < b.x ? a : b), near = tail.reduce((a, b) => a.x > b.x ? a : b)
    expect(far.alpha).toBeLessThan(near.alpha)
    const orb = paint(TEMPLATES.orb, 0)
    expect(orb.find((d) => d.x === 100 && d.y === 100)?.color).toBe(TEMPLATES.orb.params.core)
    expect(orb.some((d) => d.color === TEMPLATES.orb.params.color)).toBe(true)
  })

  it('paints one value per pixel, and the same lines for the same seed', () => {
    for (const style of ['slash', 'lines', 'streak'] as const) {
      const dots = paint(TEMPLATES[style], 50)
      expect(new Set(dots.map((d) => `${d.x},${d.y}`)).size, style).toBe(dots.length)
    }
    expect(paint(TEMPLATES.lines, 80, false, 3)).toEqual(paint(TEMPLATES.lines, 80, false, 3))
    expect(paint(TEMPLATES.lines, 80, false, 3)).not.toEqual(paint(TEMPLATES.lines, 80, false, 4))
  })
})
