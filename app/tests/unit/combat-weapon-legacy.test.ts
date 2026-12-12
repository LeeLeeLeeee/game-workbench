import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill, TEMPLATES, type EffectAttach, type SkillEffect } from '../../src/shared/playAssets'
import { CombatReplay } from '../../src/renderer/gym/CombatReplay'
import { Playhead } from '../../src/renderer/gym/playback'

vi.mock('../../src/renderer/gym/playback', async (original) => ({
  ...await original<typeof import('../../src/renderer/gym/playback')>(),
  usePlayhead: (playhead: Playhead) => playhead.t
}))
vi.mock('../../src/renderer/gym/heldWeapon', async (original) => ({
  ...await original<typeof import('../../src/renderer/gym/heldWeapon')>(),
  useHeldWeapon: () => null
}))

it('shows a weapon effect on the attacker in a legacy lane replay before contact', () => {
  const render = (attach: EffectAttach): string => {
    const ref: SkillEffect = { effect: 'ring', at: 'start', frame: 0, when: 'always', attach, offsetX: 0, offsetY: 0, scale: 1, flip: false }
    const skill = { ...newSkill('strike', 'Strike', 'knight', 'attack', 1, 0), effects: [ref] }
    return renderToStaticMarkup(createElement(CombatReplay, { bundle: { skill, effects: [{ version: 1, id: 'ring', name: 'Ring', description: '', ...TEMPLATES.ring }] },
      scene: DEFAULT_SCENE, attacker: null, target: null, playhead: new Playhead() }))
  }
  expect(render('target')).toContain('기준점을 찾을 수 없는 이펙트')
  expect(render('weapon')).not.toContain('기준점을 찾을 수 없는 이펙트')
})
