/** 달려 보기: the character goes to and fro by itself, resting before it turns. */
export interface Running { dir: 1 | -1; restMs: number }
const REST_MS = 500

/** Which way it goes in this millisecond. */
export function runningWay(run: Running, x: number, low: number, high: number): -1 | 0 | 1 {
  if (run.restMs > 0) {
    run.restMs--
    if (run.restMs === 0) run.dir = run.dir > 0 ? -1 : 1
    return 0
  }
  if (run.dir > 0 ? x < high : x > low) return run.dir
  run.restMs = REST_MS
  return 0
}
