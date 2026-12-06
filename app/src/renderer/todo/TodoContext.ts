import { createContext, useContext } from 'react'
import { agentTargetKey, type AgentTarget, type QueuePosition } from '../../shared/agents'
import type { TodoView } from '../../shared/todo'

/** The game's 할 일 as the app already reads it (App's useTodo), for screens that show a target's 대기 place. */
export const TodoContext = createContext<TodoView | null>(null)

/** 대기 (AUTO_RUN_LIMIT): the target's place in line, or null when it is not waiting. */
export function useQueued(target: AgentTarget): QueuePosition | null {
  const todo = useContext(TodoContext)
  const key = agentTargetKey(target)
  return todo?.items.find((item) => item.key === key)?.queued ?? null
}
