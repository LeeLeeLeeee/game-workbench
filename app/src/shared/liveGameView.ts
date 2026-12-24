/** The screen that asks: only the files behind it count. */
export type LiveGameOf = { skill: string } | { character: string }

/** The open game's values against the files as they are now. */
export interface LiveGameView {
  at: string
  /** `reopen`: its pictures changed, which only a new start shows. */
  state: 'same' | 'old' | 'reopen' | 'failed'
  failed: { name: string; why: string }[]
  /** Of the skill that was asked for. */
  damage?: { game: number; now: number }
}
