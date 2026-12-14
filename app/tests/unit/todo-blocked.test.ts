// U2-3 (G-077): an agent that stopped for a missing tool or a refused command shows as 막힘 with its reason at once,
// in the 할 일 row and the screen's 상태 한 줄. Sample items in the shape 구현 B's agentTarget makes (U4 notes).
import { describe, expect, it } from 'vitest'
import type { TodoItem } from '../../src/shared/todo'
import { itemStatus, rowTask, rowStatus } from '../../src/renderer/todo/TodoTab'

const base: TodoItem = { key: 'make:g:tiles', group: 'stopped', target: { kind: 'make', gameId: 'g', char: 'tiles' }, title: '갱도 타일',
  task: '실패: 이유를 보고 다시 요청하세요', run: null, updatedAt: '2026-11-27T03:00:00.000Z' }
const blocked: TodoItem = { ...base, short: '막힘', blockedReason: 'Aseprite를 찾을 수 없습니다.', task: 'Aseprite를 찾을 수 없습니다. · 편집 도구를 확인하고 마무리를 다시 요청하세요' }

describe('막힘 in 할 일', () => {
  it('says 막힘 and the reason with the next step in the 상태 한 줄, 멈춤 for a plain stop', () => {
    expect(itemStatus(blocked)).toEqual({ word: '막힘', rest: 'Aseprite를 찾을 수 없습니다. · 편집 도구를 확인하고 마무리를 다시 요청하세요' })
    expect(itemStatus(base)).toEqual({ word: '멈춤', rest: base.task })
    expect(itemStatus({ ...base, group: 'review' }).word).toBe('내 차례')
  })
  it('puts 막힘 and its reason on the list row; other short words and tasks stay as they were', () => {
    expect(rowStatus({ ...blocked, queued: { game: 1, total: 1 } })).toBe('막힘')
    expect(rowStatus({ ...base, queued: { game: 1, total: 1 }, short: '결과 1' })).toBe('대기 중 · 이 게임에서 1번째 · 전체 1번째')
    expect(rowStatus({ ...base, group: 'running' })).toBe('실행 중')
    expect(rowTask(blocked)).toBe('Aseprite를 찾을 수 없습니다.')
    expect(rowTask({ ...base, group: 'idle', task: '실행 기다림 · 실행하세요' })).toBe('실행하세요')
    expect(rowTask({ ...base, short: '결과 1' })).toBe('결과 1')
    expect(rowTask(base)).toBe(base.task)
  })
})
