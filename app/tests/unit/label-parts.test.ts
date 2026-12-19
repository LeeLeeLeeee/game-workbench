import { describe, expect, it } from 'vitest'
import { labelParts } from '../../src/renderer/ui/labelParts'

// W96 clip: a long name keeps its last word and its detail when the middle is cut.
describe('labelParts', () => {
  it('keeps a short last word and the detail apart from the rest', () => {
    expect(labelParts('도토리 왕국의 오랜 비밀 이야기 2편')).toEqual({ head: '도토리 왕국의 오랜 비밀 이야기', tail: ' 2편' })
    expect(labelParts('실험 · 이전 시도 대기')).toEqual({ head: '실험 · 이전 시도', tail: ' 대기' })
    expect(labelParts('Sprite Lab', '확인할 것 1')).toEqual({ head: 'Sprite', tail: ' Lab · 확인할 것 1' })
  })
  it('counts letters, not code units, so emoji and marks do not make the last word too long', () => {
    expect(labelParts('긴 이름 👩‍🚀👩‍🚀2편')).toEqual({ head: '긴 이름', tail: ' 👩‍🚀👩‍🚀2편' })
    expect(labelParts('긴 이름 e\u0301e\u0301e\u0301e\u0301e\u0301')).toEqual({ head: '긴 이름', tail: ' e\u0301e\u0301e\u0301e\u0301e\u0301' })
  })
  it('keeps a number at the end when no space comes before it', () => {
    expect(labelParts('도토리왕국의오랜비밀이야기2편')).toEqual({ head: '도토리왕국의오랜비밀이야기', tail: '2편' })
    expect(labelParts('👩‍🚀👩‍🚀2편')).toEqual({ head: '👩‍🚀👩‍🚀', tail: '2편' })
    expect(labelParts('효과 draft_lunge_trail_12')).toEqual({ head: '효과 draft_lunge_trail_', tail: '12' })
  })
  it('does not split a single word or a long last word', () => {
    expect(labelParts('sprite-lab')).toEqual({ head: 'sprite-lab', tail: '' })
    expect(labelParts('효과 draft_lunge_trail_long')).toEqual({ head: '효과 draft_lunge_trail_long', tail: '' })
    expect(labelParts('12편')).toEqual({ head: '12편', tail: '' })
  })
})
