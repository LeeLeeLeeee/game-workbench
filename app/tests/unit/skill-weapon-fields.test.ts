import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { EffectPop } from '../../src/renderer/skills/stage/skillPops'
import { trialSkill } from '../../src/renderer/gym/bundles'
import type { MotionView } from '../../src/shared/contracts/assets'
import { newSkill, type SkillEffect } from '../../src/shared/playAssets'
import fixture from '../fixtures/weapon-tip.json'

it('offers the weapon tip and says when the attack has no tip data', () => {
  const ref: SkillEffect = { effect: 'slash', at: 'start', frame: 0, when: 'always', attach: 'weapon',
    offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const skill = trialSkill([ref], 'knight', 'attack', 4, 0, newSkill('a', 'a', 'knight', 'attack', 4, 0).staging)
  const props = { skill, index: 0, plays: { effects: [], skills: [] }, effects: new Map(), change: () => {}, close: () => {}, onOpen: () => {} }
  const withTip = renderToStaticMarkup(createElement(EffectPop, { ...props, motion: { partRig: fixture.partRig, sheet: { frameCount: fixture.durations.length } } as MotionView }))
  expect(withTip).toContain('aria-pressed="true">무기 끝</button>')
  expect(withTip).not.toContain('무기 끝 자료가 없어')
  const withoutTip = renderToStaticMarkup(createElement(EffectPop, { ...props, motion: null }))
  expect(withoutTip).toContain('이 동작에는 무기 끝 자료가 없어 공격자 자리에 붙습니다')
})
