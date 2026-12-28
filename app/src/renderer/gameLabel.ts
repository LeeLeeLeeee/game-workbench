import { createContext, useContext } from 'react'

/** Set only when the current game's name needs a folder to identify it. */
export const GameLabel = createContext<string | undefined>(undefined)

export function useGameLabel(): string | undefined {
  return useContext(GameLabel)
}
