import type { FloorRun } from './jumpLayout'

// 「보기」: the hero presses a little late, a little early, or only taps, so what each kind of forgiveness does can be seen.

export type Ease = 'late' | 'early' | 'low'
export interface DemoKeys { dx: number; jump: boolean; held: boolean; done: boolean }
/** What a demo looks at, each millisecond. `drop`: how far the feet are above the next floor under them, in px. */
export interface DemoBody { floored: boolean; airMs: number; vy: number; drop: number }
export interface Demo { at: { x: number; y: number }; facing: 1 | -1; keys: (body: DemoBody) => DemoKeys }

/** How late or early it presses when the time that is let through is not shorter. */
const PRESS_MS = 60
const WAIT_MS = 350
const HOLD_MS = 450

/** Inside the time that is let through, so a demo of a value that is on always gets its jump. */
const pressMs = (ms: number | undefined): number => ms === undefined ? PRESS_MS : Math.min(PRESS_MS, Math.round(ms * 0.6))

/** Null when the room has no end of a floor to run off. */
export function demoOf(kind: Ease, ms: number | undefined, runs: readonly FloorRun[], speed: number, margin: number): Demo | null {
  let time = 0, pressed = 0
  if (kind === 'late') {
    const ends = runs.filter(({ openLeft, openRight }) => openLeft || openRight).sort((a, b) => a.y - b.y || (b.to - b.from) - (a.to - a.from))
    const run = ends[0]
    if (!run) return null
    const facing = run.openRight ? 1 : -1, way = Math.min(run.to - run.from - margin * 2, speed * 0.4)
    const x = facing > 0 ? run.to - margin - Math.max(0, way) : run.from + margin + Math.max(0, way)
    return { at: { x, y: run.y }, facing, keys: ({ floored, airMs }) => {
      time++
      const jump = !pressed && !floored && airMs >= pressMs(ms)
      if (jump) pressed = time
      return { dx: pressed && time > pressed + 850 ? 0 : facing, jump, held: pressed > 0 && time < pressed + HOLD_MS, done: pressed > 0 && time > pressed + 1600 }
    } }
  }
  const run = [...runs].sort((a, b) => (b.to - b.from) - (a.to - a.from) || b.y - a.y)[0]
  if (!run) return null
  const at = { x: (run.from + run.to) / 2, y: run.y }
  if (kind === 'early') return { at, facing: 1, keys: ({ floored, vy, drop }) => {
    time++
    const again = !pressed && time > WAIT_MS + 100 && !floored && vy > 0 && drop <= vy * pressMs(ms) / 1000
    if (again) pressed = time
    return { dx: 0, jump: time === WAIT_MS || again, held: pressed ? time < pressed + HOLD_MS : time >= WAIT_MS && time < WAIT_MS + HOLD_MS, done: pressed > 0 && time > pressed + 1600 }
  } }
  // A tap, then the same jump held.
  let landed = 0, second = 0
  return { at, facing: 1, keys: ({ floored }) => {
    time++
    if (!landed && time > WAIT_MS + PRESS_MS && floored) landed = time
    const again = landed > 0 && !second && time > landed + WAIT_MS
    if (again) second = time
    return { dx: 0, jump: time === WAIT_MS || again, held: second ? time < second + HOLD_MS : time >= WAIT_MS && time < WAIT_MS + PRESS_MS, done: second > 0 && time > second + 1700 }
  } }
}
