// Result of every domain function that can refuse (architecture §1-4).

export interface Problem {
  field: string
  /** Korean sentence shown as is. */
  message: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; problems: Problem[] }

export const ok = <T>(value: T): Result<T> => ({ ok: true, value })

export const fail = <T>(problems: Problem[]): Result<T> => ({ ok: false, problems })
