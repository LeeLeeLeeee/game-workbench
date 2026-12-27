import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { newSkill } from '../../src/shared/playAssets'
import { useSheetBitmap } from '../../src/renderer/assets/sprite'
import { initialRange, RangeView } from '../../src/renderer/skills/RangeEditor'

vi.mock('../../src/renderer/gym/heldWeapon', () => ({ useHeldWeapon: () => null }))
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useSyncExternalStore: () => 800 }))
vi.mock('../../src/renderer/assets/sprite', () => ({ useSheetBitmap: vi.fn() }))

it('loads the weaponless body and hand in the attack range editor', () => {
  const skill = newSkill('strike', 'Strike', 'knight', 'attack', 1, 0)
  const sheet = { image: 'original', frameWidth: 32, frameHeight: 32, frameCount: 1, sheetWidth: 32, sheetHeight: 32 }
  const weaponless = { body: 'body', hand: 'hand', sheetSha256: 'a'.repeat(64) }
  const attacker = { name: 'attack', file: 'attack.png', sheet, expectedFrames: 1, hasVisibleFrames: true, framesLabel: '1', fps: 12, weaponless,
    checks: [], autoBadge: { text: '', tier: 'done' as const }, colors: [], offPalette: [], offPixels: [], offSummary: null, light: null, normalIssuePixels: [] }
  renderToStaticMarkup(createElement(RangeView, { skill, set: vi.fn(), attacker, item: null, gameId: 'test',
    target: { character: '', title: '', motion: null }, state: initialRange(skill), setState: vi.fn(), gap: null }))
  expect(useSheetBitmap).toHaveBeenCalledWith(sheet.image, weaponless)
})
