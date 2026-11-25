// What screens keep while the app is open, across their remounts (WP-3.2): the asset list's search, a 뼈대 고치기 not
// sent yet, the asset light, 발을 바닥에 붙이기's undo, the last combat check. One store per app shell instead of
// module-level maps, so a test or the shell can start it over (clear).
import { createContext, useContext, useState } from 'react'

export interface SessionMemory {
  /** The slot named `name`, made by `make` the first time it is asked for. */
  slot: <T>(name: string, make: () => T) => T
  /** Forgets every slot. */
  clear: () => void
}

export function createSessionMemory(): SessionMemory {
  const slots = new Map<string, unknown>()
  return {
    slot: <T,>(name: string, make: () => T): T => {
      if (!slots.has(name)) slots.set(name, make())
      // Each name is made by one `make` and read back with its type (the names are the constants of their screens).
      return slots.get(name) as T
    },
    clear: () => slots.clear()
  }
}

export const SessionMemoryContext = createContext<SessionMemory | null>(null)

/** The app's slot `name`; without the shell's provider (a unit test), the component keeps its own for its lifetime. */
export function useSessionSlot<T>(name: string, make: () => T): T {
  const shared = useContext(SessionMemoryContext)
  const [own] = useState(createSessionMemory)
  return (shared ?? own).slot(name, make)
}
