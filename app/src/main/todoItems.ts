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
export function item(target: AgentTarget, group: TodoGroup, title: string, task: string, run: AgentRunView | null, updatedAt: string, progressed = group !== 'stopped'): TodoItem {
  const key = agentTargetKey(target)
  const denied = run !== null && run.state !== 'running' ? run.denied.length : 0
  if (denied === 0) return { key, target, group, title, task, run, updatedAt }
  if (!progressed) return { key, target, group: 'stopped', title, task: `${deniedText(denied, false)} · ${task}`, run, updatedAt }
  return { key, target, group, title, task: `${task} · ${deniedText(denied, true)}`, run, updatedAt }
}

/** 멈춘 것: why it stopped, then what to do next. */
export const stopped = (target: AgentTarget, title: string, reason: string, next: string, run: AgentRunView | null, updatedAt: string, progressed = false): TodoItem =>
  item(target, 'stopped', title, `${sentence(reason)} · ${next}`, run, updatedAt, progressed)

/** Why the app's last run left a target waiting, when it did. */
/** Why a run that is not going did not finish the step (shared with the experiment screen, V3 review P2). */
export { runReason } from '../shared/agents'

export const activity = (run: AgentRunView | null, fallback: string): string => (run?.state === 'running' ? run.activity : fallback)

/** Place in the 대기 line for automatic runs (agents/orchestrator queuedOf), or null. */
export type QueuedOf = (target: AgentTarget) => number | null

/** What a target adapter is given to list its lines (todo.ts todoList). */
export interface TodoQuery { runOf: RunOf; now: string; auto: boolean; queued: QueuedOf; repo: string }
