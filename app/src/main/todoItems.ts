// The lines of 할 일, the same for every kind of target: a group, a title, what to do next, and the refused commands
// of the last run. The target adapters (maker, assets, gym) make their lines with these.
import { agentTargetKey, deniedText, type AgentRunView, type AgentTarget } from '../shared/agents'
import type { TodoGroup, TodoItem } from '../shared/todo'

export type RunOf = (target: AgentTarget) => AgentRunView | null

export const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)
const sentence = (text: string): string => text.trim().replace(/[.。]$/, '')

/**
 * One line. Refused commands of the last run block the item (멈춘 것) unless the target moved on after that run
 * (`progressed`): then they were only skipped and stay a note on the line.
 */
export function item(target: AgentTarget, group: TodoGroup, title: string, task: string, run: AgentRunView | null, updatedAt: string, progressed = true): TodoItem {
  const key = agentTargetKey(target)
  const denied = run !== null && run.state !== 'running' ? run.denied.length : 0
  if (denied === 0) return { key, target, group, title, task, run, updatedAt }
  if (group === 'stopped' || !progressed) return { key, target, group: 'stopped', title, task: `${deniedText(denied, false)} · ${task}`, run, updatedAt }
  return { key, target, group, title, task: `${task} · ${deniedText(denied, true)}`, run, updatedAt }
}

/** 멈춘 것: why it stopped, then what to do next. */
export const stopped = (target: AgentTarget, title: string, reason: string, next: string, run: AgentRunView | null, updatedAt: string): TodoItem =>
  item(target, 'stopped', title, `${sentence(reason)} · ${next}`, run, updatedAt)

/** Why the app's last run left a target waiting, when it did. */
export function runReason(run: AgentRunView | null): string | null {
  if (run === null || run.state === 'running') return null
  if (run.state === 'stopped') return run.reason ?? '실행을 멈췄습니다'
  if (run.state === 'failed') return `실행 실패: ${run.reason ?? '이유가 기록되지 않았습니다'}`
  return '지난 실행은 끝났고, 이 단계는 아직 실행하지 않았습니다'
}

export const activity = (run: AgentRunView | null, fallback: string): string => (run?.state === 'running' ? run.activity : fallback)

/** Place in the 대기 line for automatic runs (agents/orchestrator queuedOf), or null. */
export type QueuedOf = (target: AgentTarget) => number | null

/** What a target adapter is given to list its lines (todo.ts todoList). */
export interface TodoQuery { runOf: RunOf; now: string; auto: boolean; queued: QueuedOf; repo: string }
