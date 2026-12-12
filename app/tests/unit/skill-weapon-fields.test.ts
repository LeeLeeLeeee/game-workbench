import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { EffectListFields } from '../../src/renderer/assets/play/SkillFields'
import type { MotionView } from '../../src/shared/contracts/assets'
import type { SkillEffect } from '../../src/shared/playAssets'
import fixture from '../fixtures/weapon-tip.json'

it('offers the weapon tip and explains whether the attack has tip data', () => {
  const ref: SkillEffect = { effect: 'slash', at: 'start', frame: 0, when: 'always', attach: 'weapon',
    offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const props = { refs: [ref], onChange: () => {}, hitFrame: 0, plays: { effects: [], skills: [] },
    effects: new Map(), frameCount: 4, onOpenEffect: () => {} }
  const withTip = renderToStaticMarkup(createElement(EffectListFields, {
    ...props, aMotion: { partRig: fixture.partRig } as MotionView
  }))
  expect(withTip).toContain('value="weapon" selected="">무기 끝</option>')
  expect(withTip).toContain('무기 끝 · aixel 동작에서 받음 · 4컷')
  const withoutTip = renderToStaticMarkup(createElement(EffectListFields, { ...props, aMotion: null }))
  expect(withoutTip).toContain('이 동작에는 무기 끝 자료가 없어 공격자 자리에 붙습니다.')
})
