import { describe, expect, test } from 'vitest'
import { humanCheckLocation, readHumanCheck, withHumanCheckReason, type HumanCheckItem } from '../../src/shared/humanCheck'

const path = '04-touch/base.png'
const digest = 'a'.repeat(64)
const picture = { sha256: digest, width: 16, height: 16 }
const items: HumanCheckItem[] = ['arm', 'back', 'leg'].map(id => ({
  id, what: '손과 어깨', why: '팔을 굽힐 자리', where: [{ image: path, box: [1, 2, 3, 4] }]
}))
const raw = { version: 1, stage: '04-touch', subject: [{ path, sha256: digest }], items }

describe('human review list', () => {
  test('reads three checks for the current picture', () => {
    expect(readHumanCheck(raw, '04-touch', () => picture)).toEqual({ items, stale: false })
  })

  test('rejects a wrong item count, out-of-bounds box and missing candidate', () => {
    expect(readHumanCheck({ ...raw, items: items.slice(1) }, '04-touch', () => picture).problem).toContain('3–5개')
    expect(readHumanCheck(raw, '04-touch', () => ({ ...picture, width: 2 })).problem).toContain('그림 크기')
    expect(readHumanCheck({ ...raw, stage: '01-design' }, '01-design', () => picture, {
      candidates: ['01-design/another.png']
    }).problem).toContain('남은 디자인 후보')
  })

  test('keeps text from replaced or removed pictures with a stale warning', () => {
    expect(readHumanCheck(raw, '04-touch', () => ({ sha256: 'b'.repeat(64), width: 2, height: 2 }))).toEqual({ items, stale: true })
    expect(readHumanCheck(raw, '04-touch', () => undefined)).toEqual({ items, stale: true })
  })

  test('adds the selected check and sorts and groups its frame numbers', () => {
    const flagged = { ...items[0], where: [{ frames: [5, 2, 4, 5, 6] }] }
    expect(withHumanCheckReason('팔을 조금 내려 주세요', [flagged])).toBe(
      '팔을 조금 내려 주세요\n사람이 볼 것 · 이상함: 손과 어깨 (프레임 2, 4–6)'
    )
    expect(withHumanCheckReason('', [])).toBe('')
  })

  test('shows picture names and the displayed candidate order, and saves full locations in the reason', () => {
    expect(humanCheckLocation(items[0].where[0])).toBe('픽셀 그림')
    const candidates = ['01-design/design-v2.main.png', '01-design/design-v1.main.png']
    expect(humanCheckLocation({ image: candidates[1], box: [2, 3, 4, 5] }, { candidates })).toBe('후보 2')
    expect(humanCheckLocation({ frames: [5, 3, 4] })).toBe('프레임 3–5')
    expect(withHumanCheckReason('', items.slice(0, 1))).toBe(
      '사람이 볼 것 · 이상함: 손과 어깨 (04-touch/base.png · (1, 2)부터 3×4)'
    )
  })

  test('fits selected checks and the omitted count within 4000 characters', () => {
    const reason = 'a'.repeat(3930)
    const out = withHumanCheckReason(reason, items, 4000)
    expect(out.length).toBeLessThanOrEqual(4000)
    expect(out).toMatch(/^a{3930}\n사람이 볼 것 · 이상함: .+\n외 2개$/)
  })

  test('preserves the original reason and preview timing at and past the limit', () => {
    const timing = '\n프레임 시간 조정: 3번 150ms'
    const reason = 'a'.repeat(4000 - timing.length) + timing
    for (const text of [reason.slice(1), reason, 'a' + reason]) {
      expect(withHumanCheckReason(text, items, 4000)).toBe(text)
    }
    expect(withHumanCheckReason(reason.slice(6), items, 4000)).toBe(reason.slice(6) + '\n외 3개')
  })
})
