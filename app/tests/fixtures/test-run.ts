import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Folders checks save pictures to when the variable is set. Each run writes into `<folder>/<run>` instead, so a run
 * never overwrites an earlier run's pictures and two runs never mix.
 */
export const CAPTURE_DIRS = [
  'AIXEL_SHOTS', 'QUARTER_WALL_SHOTS', 'RFROOM_SHOTS', 'ROOMUI_SHOTS', 'TOP_WALL_SHOTS', 'W154_SHOTS', 'W159_SHOTS', 'W85GW_SHOTS', 'W175_SHOTS', 'WB_CAPS',
  'WB_FLOW2_CAPS', 'WB_REMOVAL_CAPTURES', 'WB_SHOTS', 'WB_TOP_WALL_CAPTURES', 'WB_W156_SHOTS', 'WB_W183_SHOTS', 'WB_W2_SHOTS', 'WB_W232_SHOTS', 'W289_SHOTS', 'WROOM_SHOTS'
] as const

/** Variables that name one file, which the person chose; a run writes exactly there. */
export const CAPTURE_FILES = ['AIXEL_TILE_SHOT', 'W170_SHOT', 'W192_SHOT', 'W231_SHOT'] as const

function branch(): string {
  try {
    const name = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (name && name !== 'HEAD') return name
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'no-git'
  }
}

/**
 * `<YYYYMMDD-HHMMSS>-<branch>-<random>`, in local time, safe as one folder name. The random part keeps two runs that
 * start in the same second (in one checkout, or in worktrees sharing a capture folder) from sharing a folder.
 */
export function runName(now: Date = new Date(), branchName: string = branch(), unique: string = randomBytes(3).toString('hex')): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  const time = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  return `${time}-${branchName.replace(/[^\w.-]+/g, '-')}-${unique}`
}

/**
 * Names this run once (WB_TEST_RUN) and points every set capture folder into its own subfolder. The runner's
 * workers inherit the environment and load the config again; they keep the same name and folders.
 */
export function startTestRun(env: NodeJS.ProcessEnv = process.env, name: () => string = runName): string {
  const owner = env.WB_TEST_RUN_PID
  const worker = env.TEST_WORKER_INDEX !== undefined || env.VITEST_WORKER_ID !== undefined
  const inherited = env.WB_TEST_RUN
  if (inherited && /^[a-z0-9][a-z0-9_.-]*$/i.test(inherited)
    && (owner === String(process.pid) || (worker && owner === String(process.ppid)))) {
    return inherited
  }
  const run = name()
  env.WB_TEST_RUN_PID = String(process.pid)
  env.WB_TEST_RUN = run
  for (const key of CAPTURE_DIRS) {
    const base = env[key]
    if (!base) continue
    env[key] = join(base, run)
    mkdirSync(env[key], { recursive: true })
  }
  return run
}

/** This run's Playwright results folder (test-results/<run>), relative to the app folder. */
export const runResults = (env: NodeJS.ProcessEnv = process.env): string => join('test-results', startTestRun(env))

/** A capture folder: the variable when set (already this run's), else `<name>` in this run's results. */
export function captureDir(key: (typeof CAPTURE_DIRS)[number], name: string, appDir: string,
  env: NodeJS.ProcessEnv = process.env): string {
  const results = runResults(env)
  const dir = env[key] ?? join(appDir, results, name)
  mkdirSync(dir, { recursive: true })
  return dir
}
