import { frameAt } from '../../../shared/combat'

export interface PlayerCuts { bundle: number; game: number; next: number }

const sum = (durations: readonly number[]): number => durations.reduce((total, ms) => total + ms, 0)
const leftIn = (durations: number[], time: number): number => sum(durations.slice(0, frameAt(time, durations) + 1)) - time

/**
 * The cuts on show at `time`, each side by its own cut times, and when the next one changes. A game sheet without cut
 * times (`game` null) goes cut by cut with the bundle's.
 */
export function playerCuts(time: number, bundle: number[], game: number[] | null, gameFrames: number): PlayerCuts {
  const total = sum(bundle), at = time % total, cut = frameAt(at, bundle), bundleNext = time + leftIn(bundle, at)
  if (!game) return { bundle: cut, game: (Math.floor(time / total) * bundle.length + cut) % Math.max(1, gameFrames), next: bundleNext }
  const gameAt = time % sum(game)
  return { bundle: cut, game: frameAt(gameAt, game), next: Math.min(bundleNext, time + leftIn(game, gameAt)) }
}
