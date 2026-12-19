// 할 일 (2026-11-14): one list per game of what waits for the user, what an agent is working on, and what stopped.
import type { AgentRunView, AgentTarget, QueuePosition } from './agents'
import type { AttemptState, ExperimentState } from './experiments'

export function experimentShowsInTodo(state: ExperimentState): boolean {
  return ['review', 'working', 'waiting', 'failed', 'invalid'].includes(state)
}

/** A stopped item's reason and next action, on one line. */
export const stoppedTask = (reason: string, next: string): string => `${reason.trim().replace(/[.。]$/, '')} · ${next}`

/** review = 내가 확인할 것, running = 에이전트가 작업 중, idle = 실행 기다림, stopped = 멈춘 것. */
export type TodoGroup = 'review' | 'running' | 'idle' | 'stopped' | 'notice'

export const TODO_GROUPS: readonly { id: TodoGroup; label: string }[] = [
  { id: 'review', label: '내가 확인할 것' },
  { id: 'running', label: '에이전트가 작업 중' },
  { id: 'idle', label: '실행 기다림' },
  { id: 'stopped', label: '멈춘 것' },
  { id: 'notice', label: '알림' }
]

export interface TodoItem {
  /** agentTargetKey(target). */
  key: string
  target: AgentTarget
  group: TodoGroup
  /** Eligible for a first run through the manual queue. */
  enqueueable?: boolean
  /** 늑대인간 · 기사 · 돌진 · 실험 · 내려치기. */
  title: string
  previousAttempt?: { n: number; state: AttemptState }
  animation?: { assetName: string; motionTitle: string; targetFrames?: number[] }
  /** One line: what to decide, what the agent is doing, or why it stopped. */
  task: string
  /** The app-launched run of this target, if any. */
  run: AgentRunView | null
  /** Oldest first within a group (decide in the order things arrived). */
  updatedAt: string
  /** 대기: its automatic run waits for a free agent (AUTO_RUN_LIMIT), with queue positions within this game and overall. */
  queued?: QueuePosition
  /** The list row's short state words in place of `task`, e.g. `결과 1`, `실패`, `막힘`. */
  short?: string
  /** Why a required tool could not run. Present on blocked make items. */
  blockedReason?: string
  /** The next step `task` ends with (`<state> · <next>`): asset cards show it first, so a long state never hides it. */
  next?: string
}

export interface TodoView {
  gameId: string
  items: TodoItem[]
  production?: { player: boolean; tileset: boolean; room: boolean; skill: boolean }
}

/** The next item to decide after `key`: the following review item, else the first one (not `key` itself). */
export function nextReview(items: readonly TodoItem[], key: string | null): TodoItem | null {
  const reviews = items.filter((item) => item.group === 'review')
  const at = reviews.findIndex((item) => item.key === key)
  return reviews.slice(at + 1).find((item) => item.key !== key) ?? reviews.find((item) => item.key !== key) ?? null
}
