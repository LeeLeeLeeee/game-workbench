import { describe, expect, it } from 'vitest'
import { ANIMATION_PRESETS, type AnimationRequest, type AnimationView } from '../../src/shared/animation'
import type { CharacterView, MotionView } from '../../src/shared/contracts/assets'
import { directionRequest } from '../../src/renderer/assets/directionRequest'

function motion(name: string, frameCount: number): MotionView {
  return { name, sheet: { image: '', sheetWidth: 4 * frameCount, sheetHeight: 4, frameWidth: 4, frameHeight: 4, frameCount },
    file: '', fps: 10, expectedFrames: null, framesLabel: '', checks: [], autoBadge: { text: '통과', tier: 'done' },
    colors: [], offPalette: [], offPixels: [], offSummary: null, light: null, normalIssuePixels: [], noNormalNote: null }
}

const character: Pick<CharacterView, 'motions' | 'directions'> = {
  motions: [{ ...motion('walk', 2), durations: [120, 210], loop: false }, { ...motion('기준그림-n', 1), of: '기준그림', dir: 'n' }],
  directions: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } }
}
const walk = ANIMATION_PRESETS.find(p => p.id === 'walk')!
const style = { title: walk.styles[0].title, flow: [...walk.styles[0].flow] }

function job(overrides: Partial<AnimationRequest> = {}, state: AnimationView['state'] = 'published'): Pick<AnimationView, 'state' | 'spec'> {
  return { state, spec: { version: 1, id: 'request', asset: 'hero', createdAt: '', parent: null, frameWidth: 4, frameHeight: 4,
    source: { file: '', sha256: '', layout: '', palette: [], paletteSha256: '' },
    motion: 'walk', sourceMotion: 'base', sourceFrame: 0, frameCount: 8, durationMs: 100, loop: true, route: 'sheet', direction: 'e',
    purpose: '앞으로 걷기', brief: '발을 끌기', style, ...overrides } }
}

describe('directionRequest', () => {
  it('uses the published style and text with the registered timing and reference', () => {
    const result = directionRequest(character, [job({ purpose: '다른 요청' }, 'review'), job()], 'walk', 'n')
    expect(result.form).toMatchObject({ preset: walk, custom: false, styleId: walk.styles[0].id, purpose: '앞으로 걷기' })
    expect(result.request).toEqual({ motion: 'walk', direction: 'n', sourceMotion: '기준그림-n', sourceFrame: 0, frameCount: 2,
      durationMs: 120, loop: false, purpose: '앞으로 걷기', brief: '발을 끌기', route: 'sheet', style, styleHint: undefined })
  })

  it('keeps the choice to let the agent decide and the saved hint', () => {
    const result = directionRequest(character, [job({ style: null, styleHint: '날갯짓', purpose: undefined })], 'walk', 'n')
    expect(result.form).toMatchObject({ styleId: 'agent', purpose: walk.purpose, styleHint: '날갯짓' })
    expect(result.request).toMatchObject({ style: null, styleHint: '날갯짓', brief: '발을 끌기' })
  })

  it('preserves a published request that does not hold a weapon in both paths', () => {
    const result = directionRequest(character, [job({ hand: false })], 'walk', 'n')
    expect(result.form.hand).toBe(false)
    expect(result.request?.hand).toBe(false)
  })

  it('keeps the individual form editable when a published request is missing', () => {
    const result = directionRequest(character, [], 'walk', 'n')
    expect(result).toMatchObject({ request: null, reason: '게임에 넣은 요청이 없습니다', form: { styleId: null, purpose: walk.purpose } })
  })

  const omissions: [Partial<AnimationRequest>, string][] = [
    [{ style: { ...style, flow: ['다른 흐름'] } }, '동작 방식을 정할 수 없습니다'],
    [{ purpose: ' ', brief: '' }, '동작 목적과 설명이 비어 있습니다'],
    [{ motion: 'a'.repeat(47), style: null }, '방향을 붙인 동작 이름이 48자를 넘습니다']
  ]
  it.each(omissions)('omits %j from the batch with a reason', (change, reason) => {
    const saved = job(change)
    expect(directionRequest(character, [saved], saved.spec.motion, 'n')).toMatchObject({ request: null, reason })
  })
})
