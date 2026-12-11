import { describe, expect, it } from 'vitest'
import { combatMotionLine, motionUse } from '../../src/shared/motionUse'

describe('motion use (1-1)', () => {
  it('counts aixel motions named in Korean as the game motions', () => {
    expect(combatMotionLine([{ name: '기준그림' }, { name: '걷기' }])).toBe('대기 없음, 걷기 있음, 공격 없음')
    expect(combatMotionLine([{ name: '서 있기' }, { name: '공격' }])).toBe('대기 있음, 걷기 없음, 공격 있음')
  })

  it('keeps older bundles with English names and direction motions by `of`', () => {
    expect(combatMotionLine([{ name: 'idle' }, { name: 'Walk' }, { name: 'attack-left', of: 'attack' }])).toBe('대기 있음, 걷기 있음, 공격 있음')
    expect(motionUse('뛰기')).toBeNull()
  })
})
