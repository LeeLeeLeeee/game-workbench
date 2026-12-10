import { describe, expect, it } from 'vitest'
import { assetAutoBadge, assetJudgmentBadge, characterBadge, checkBadge, normalCheck, type NormalFacts } from '../../src/shared/assetsStatus'

describe('asset statuses', () => {
  it('check and auto badges', () => {
    expect(checkBadge('pass')).toEqual({ text: '통과', tier: 'done' })
    expect(checkBadge('fail')).toEqual({ text: '실패', tier: 'attention' })
    expect(checkBadge('no_baseline')).toEqual({ text: '기준 없음', tier: 'review' })
    expect(checkBadge('warn')).toEqual({ text: '다시 확인', tier: 'review' })
    expect(assetAutoBadge(['pass', 'warn', 'fail'])).toEqual({ text: '실패 1', tier: 'attention' })
    expect(assetAutoBadge(['pass', 'warn'])).toEqual({ text: '다시 확인', tier: 'review' })
    expect(assetAutoBadge(['pass', 'fail', 'pass', 'fail'])).toEqual({ text: '실패 2', tier: 'attention' })
    expect(assetAutoBadge(['pass', 'no_baseline', 'pass', 'pass'])).toEqual({ text: '통과', tier: 'done' })
    expect(assetAutoBadge(['no_baseline', 'no_baseline'])).toEqual({ text: '기준 없음', tier: 'review' })
  })

  it('judgment badges', () => {
    expect(assetJudgmentBadge(null, false)).toEqual({ text: '미확인', tier: 'notyet' })
    expect(assetJudgmentBadge('good', false)).toEqual({ text: '좋음', tier: 'done' })
    expect(assetJudgmentBadge('fix', false)).toEqual({ text: '수정 필요', tier: 'attention' })
    expect(assetJudgmentBadge('good', true)).toEqual({ text: '바뀜', tier: 'review' })
  })

  it('shows the most urgent automatic check across the character’s motions', () => {
    expect(characterBadge([])).toEqual({ text: '미확인', tier: 'notyet' })
    expect(characterBadge([assetAutoBadge(['pass']), assetAutoBadge(['fail'])])).toEqual({ text: '실패 1', tier: 'attention' })
  })

  it('노멀맵 row wording and the light card note', () => {
    const clean: NormalFacts = {
      sizes: null,
      silhouette: { pixels: 0, frames: [] },
      direction: { pixels: 0, frames: [] },
      greenDownFrames: [],
      rimOutward: 0.997,
      rimInward: 0,
      rimFrames: []
    }
    expect(normalCheck(clean)).toEqual({ status: 'pass', detail: '크기·실루엣 같음 · 초록 위 · 가장자리 바깥 99%' })
    expect(normalCheck({ ...clean, sizes: { color: [640, 64], normal: [320, 64] } })).toEqual({
      status: 'fail',
      detail: '크기 다름 · 그림 640×64, 노멀맵 320×64'
    })
    expect(normalCheck({ ...clean, silhouette: { pixels: 12, frames: [3, 7] } }).detail).toBe('실루엣 다름 12픽셀 (프레임 3, 7)')
    expect(normalCheck({ ...clean, direction: { pixels: 5, frames: [2] } }).detail).toBe('방향 이상 5픽셀 (프레임 2)')
    expect(normalCheck({ ...clean, greenDownFrames: [1, 2, 3, 4, 5, 6, 7, 8] }).detail).toBe('초록이 아래 (프레임 1–8). DirectX식 노멀맵')
    expect(normalCheck({ ...clean, rimOutward: 0.7, rimInward: 0.24, rimFrames: [4] })).toEqual({
      status: 'warn',
      detail: '가장자리 안쪽 24% (프레임 4)'
    })
  })
})
