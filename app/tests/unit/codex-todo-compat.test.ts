import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS } from '../../src/shared/agents'
import { ATTEMPT_LABEL, EXPERIMENT_LABEL } from '../../src/shared/experiments'
import { STAGE_NOTES, STAGE_STATES, STAGE_TIERS, type MakerStageState } from '../../src/shared/maker/stages'
import { nextReview, type TodoItem } from '../../src/shared/todo'
import { readTab } from '../../src/shared/types'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => h.dir }, dialog: {}, shell: {}, ipcMain: { handle: vi.fn() } }))
vi.mock('../../src/main/watch', () => ({ syncWatchers: vi.fn() }))

beforeEach(() => { h.dir = mkdtempSync(join(tmpdir(), 'codex-todo-config-')); vi.resetModules() })
afterEach(() => rmSync(h.dir, { recursive: true, force: true }))

describe('independent saved configuration compatibility', () => {
  it.each([['assets', 'assets'], ['gym', 'logic']] as const)('loads legacy last.tab=%s', async (saved, expected) => {
    writeFileSync(join(h.dir, 'config.json'), JSON.stringify({ games: [], godotPath: null, last: { gameId: 'old-game', tab: saved, item: 'old-item' } }))
    const { loadConfig, agentSettings } = await import('../../src/main/config')
    const config = loadConfig()
    expect(readTab(config.last.tab)).toBe(expected)
    expect(config.last).toMatchObject({ gameId: 'old-game', item: 'old-item' })
    expect(agentSettings()).toEqual(DEFAULT_AGENT_SETTINGS)
  })
  it('fills missing new settings without overwriting saved CLI/default-agent choices', async () => {
    writeFileSync(join(h.dir, 'config.json'), JSON.stringify({ games: [], agents: { defaultAgent: 'codex', codexPath: '/custom/codex', autoContinue: false } }))
    const { agentSettings } = await import('../../src/main/config')
    expect(agentSettings()).toEqual({ ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex', codexPath: '/custom/codex', autoContinue: false })
  })
  it('uses todo for a fresh installation and unknown saved tabs', async () => {
    const { loadConfig } = await import('../../src/main/config')
    expect(loadConfig().last.tab).toBe('todo')
    expect(readTab(null)).toBe('todo'); expect(readTab(undefined)).toBe('todo')
  })
})

describe('independent complete state-word and badge matrix', () => {
  const rows: [MakerStageState, string, string, string | undefined][] = [
    ['before_run', '실행 기다림', 'stopped', '실행 전'], ['agent_turn', '실행 기다림', 'stopped', '에이전트 차례'],
    ['running', '작업 중', 'review', undefined], ['stale', '멈춤', 'stopped', '응답 없음'],
    ['review', '내 차례', 'attention', undefined], ['done', '완료', 'done', undefined],
    ['failed', '멈춤', 'stopped', '실패'], ['waiting', '대기', 'notyet', undefined]
  ]
  it.each(rows)('maps maker state %s consistently', (state, word, tier, note) => {
    expect(STAGE_STATES[state]).toBe(word); expect(STAGE_TIERS[state]).toBe(tier); expect(STAGE_NOTES[state]).toBe(note)
  })
  it('covers every declared maker state and keeps review and stopped badges distinct', () => {
    expect(Object.keys(STAGE_STATES).sort()).toEqual(rows.map(([state]) => state).sort())
    expect(STAGE_TIERS.review).not.toBe(STAGE_TIERS.failed)
    expect(STAGE_TIERS.review).not.toBe(STAGE_TIERS.agent_turn)
  })
  it('maps every experiment attempt state', () => {
    expect(ATTEMPT_LABEL).toEqual({ waiting: '아직 실행 안 함', working: '작업 중', failed: '멈춤 · 에이전트 실패', review: '내 차례', invalid: '멈춤 · 결과 오류', rejected: '완료 · 쓰지 않음', adopted: '완료 · 확정' })
    expect(EXPERIMENT_LABEL).toEqual({ draft: '요청 작성 중', ...ATTEMPT_LABEL })
  })
})

function item(key: string, group: TodoItem['group']): TodoItem {
  return { key, group, target: { kind: 'make', gameId: 'g', char: key }, title: key, task: '', run: null, updatedAt: '2026-11-14T09:00:00Z' }
}
describe('independent next-decision selection', () => {
  const items = [item('a', 'review'), item('b', 'review'), item('c', 'review'), item('live', 'running'), item('stop', 'stopped')]
  it('advances, wraps, skips other groups and never chooses the just-decided item', () => {
    expect(nextReview(items, 'a')?.key).toBe('b'); expect(nextReview(items, 'c')?.key).toBe('a')
    expect(nextReview(items, 'live')?.key).toBe('a'); expect(nextReview(items, null)?.key).toBe('a')
    expect(nextReview([item('a', 'review')], 'a')).toBeNull(); expect(nextReview([], 'a')).toBeNull()
  })
})
