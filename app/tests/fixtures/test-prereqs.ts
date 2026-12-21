import { spawnSync } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { delimiter, extname, resolve } from 'node:path'
import { PYTHON_FIX, PYTHON_REQUIREMENT } from './test-python.mjs'
import { missingRegistrationGame, registrationGameRepository } from './registration-game'

/**
 * What a check needs from outside this repository. A test file declares what it uses at its top level with
 * `requirePrereqs('godot', ...)` (string literals, so a run can read the declarations before loading the file; screen
 * checks take it from e2e-prereqs). A missing one fails the run before any check starts;
 * `WB_TEST_SKIP_MISSING=<names>|all` skips the checks of a file that needs it instead, saying why.
 */
interface Prereq {
  /** Where the value comes from. */
  env: string
  /** What it is, for the message. */
  what: string
  /** Its value (a path), from the environment or the default place. */
  value: (env: NodeJS.ProcessEnv) => string | undefined
  /** Whether that value is usable. */
  resolve?: (value: string, env: NodeJS.ProcessEnv) => string | undefined
  /** How to provide it. */
  fix: (env: NodeJS.ProcessEnv) => string
}

const DEFAULT_GODOT = process.platform === 'darwin' ? '/Applications/Godot_mono.app/Contents/MacOS/Godot' : 'godot'
/** Names checks read the Godot path from before GODOT_BIN was the one name. */
const OLD_GODOT_NAMES = ['WB_TEST_GODOT'] as const
const warned = new Set<string>()

function godotPath(env: NodeJS.ProcessEnv): string {
  if (env.GODOT_BIN) return env.GODOT_BIN
  for (const name of OLD_GODOT_NAMES) {
    const value = env[name]
    if (!value) continue
    if (!warned.has(name)) {
      warned.add(name)
      console.warn(`${name}는 옛 이름입니다. Godot 경로는 GODOT_BIN에 지정하세요.`)
    }
    return value
  }
  return DEFAULT_GODOT
}

const verifiedGodot = new Map<string, string>()

/** Find a runnable Godot, pinning PATH commands so workers and child processes use the same binary. */
function resolveGodot(command: string, env: NodeJS.ProcessEnv): string | undefined {
  const path = env.PATH ?? process.env.PATH ?? ''
  const roots = /[/\\]/.test(command) ? [resolve(command)] : path.split(delimiter).map(dir => resolve(dir, command))
  const extensions = process.platform === 'win32' && !extname(command)
    ? ['', ...(env.PATHEXT ?? process.env.PATHEXT ?? '.EXE;.COM').split(';')]
    : ['']
  for (const root of roots) {
    for (const extension of extensions) {
      const candidate = root + extension
      try {
        const stat = statSync(candidate)
        if (!stat.isFile()) continue
        accessSync(candidate, constants.X_OK)
        const stamp = `${stat.dev}:${stat.ino}:${stat.size}:${stat.ctimeMs}`
        if (verifiedGodot.get(candidate) !== stamp) {
          const probe = spawnSync(candidate, ['--version'], { env: { ...process.env, ...env }, timeout: 5000 })
          if (probe.status !== 0) continue
          verifiedGodot.set(candidate, stamp)
        }
      } catch {
        continue
      }
      return candidate
    }
  }
  return undefined
}

export const PREREQS = {
  python: {
    env: 'WB_TEST_PYTHON',
    what: PYTHON_REQUIREMENT,
    // vitest.config finds it (tests/fixtures/test-python) and sets the variable when there is one.
    value: (env) => env.WB_TEST_PYTHON || undefined,
    fix: () => PYTHON_FIX
  },
  godot: {
    env: 'GODOT_BIN',
    what: 'Godot 실행 파일',
    value: godotPath,
    resolve: resolveGodot,
    fix: () => 'GODOT_BIN에 Godot 실행 파일 경로를 지정하세요.'
  },
  'ink-archive': {
    env: 'WB_REGISTRATION_GAMES',
    what: '등록 시험 게임 ink-archive',
    value: () => registrationGameRepository('ink-archive'),
    fix: () => missingRegistrationGame('ink-archive') ?? ''
  },
  'ember-miner': {
    env: 'WB_REGISTRATION_GAMES',
    what: '등록 시험 게임 ember-miner',
    value: () => registrationGameRepository('ember-miner'),
    fix: () => missingRegistrationGame('ember-miner') ?? ''
  }
} satisfies Record<string, Prereq>

export type PrereqName = keyof typeof PREREQS

const isName = (name: string): name is PrereqName => Object.hasOwn(PREREQS, name)

/** The prerequisites the environment lets be skipped. */
function skippable(env: NodeJS.ProcessEnv): (name: PrereqName) => boolean {
  const names = (env.WB_TEST_SKIP_MISSING ?? '').split(',').map((name) => name.trim()).filter(Boolean)
  return (name) => names.includes('all') || names.includes(name)
}

interface PrereqState<N extends PrereqName> {
  /** Each value, undefined where it is missing. */
  values: Record<N, string | undefined>
  /** What is missing and may be skipped. */
  skipped: N[]
  /** The message for what is missing and may not be skipped, if anything. */
  blocking: string | undefined
}

/** Where the named prerequisites stand in this environment. */
export function prereqState<N extends PrereqName>(names: readonly N[], env: NodeJS.ProcessEnv = process.env,
  told: ReadonlySet<PrereqName> = new Set()): PrereqState<N> {
  const unique = [...new Set(names)]
  const values = Object.fromEntries(unique.map((name) => {
    const prereq: Prereq = PREREQS[name]
    const value = prereq.value(env)
    return [name, value && prereq.resolve ? prereq.resolve(value, env) : value]
  })) as Record<N, string | undefined>
  const allowed = skippable(env)
  const missing = unique.filter((name) => !values[name])
  const blocked = missing.filter((name) => !allowed(name))
  const lines = blocked.map((name) => {
    if (told.has(name)) return `- ${name}: 없음(안내는 앞 오류)`
    const prereq: Prereq = PREREQS[name]
    const value = prereq.value(env) ?? (name === 'python' ? env.WB_TEST_PYTHON_UNAVAILABLE : undefined)
    return `- ${name}: ${prereq.what} 없음${value ? ` (${prereq.env}=${value})` : ''}. ${prereq.fix(env)}`
  })
  const blocking = blocked.length === 0 ? undefined : ['시험 준비물이 없어 시작하지 않습니다.', ...lines,
    `준비물 없이 해당 시험을 건너뛰려면 WB_TEST_SKIP_MISSING=${blocked.join(',')} (또는 all)로 실행하세요.`].join('\n')
  return { values, skipped: missing.filter(allowed), blocking }
}

/** One message for every prerequisite that is missing and may not be skipped; undefined when there is none. */
export const missingPrereqsMessage = (names: readonly PrereqName[], env: NodeJS.ProcessEnv = process.env,
  told: ReadonlySet<PrereqName> = new Set()): string | undefined => prereqState(names, env, told).blocking

/** Why a file's checks are skipped when the run allows its missing prerequisites. */
export const skipReason = (names: readonly string[]): string =>
  `시험 준비물 없음(${names.join(', ')}), WB_TEST_SKIP_MISSING으로 건너뜀`

export function requirePrereqs<N extends PrereqName>(...names: N[]): Record<N, string | undefined> {
  const state = prereqState(names)
  if (state.blocking && process.env.WB_TEST_COLLECT_NAMES !== String(process.pid)) throw new Error(state.blocking)
  return state.values
}

/** The prerequisites a test file declares with requirePrereqs. */
export function declaredPrereqs(source: string): PrereqName[] {
  const names = new Set<PrereqName>()
  for (const [, args] of source.matchAll(/\brequirePrereqs\(([^)]*)\)/g)) {
    for (const [, name] of args.matchAll(/['"]([\w-]+)['"]/g)) {
      if (!isName(name)) throw new Error(`알 수 없는 시험 준비물: ${name}`)
      names.add(name)
    }
  }
  return [...names]
}

/** What the chosen test files need, read from their declarations. */
export const prereqsOf = (files: readonly string[]): PrereqName[] =>
  [...new Set(files.flatMap((file) => declaredPrereqs(readFileSync(file, 'utf8'))))]

/** Before a run starts: one message for everything the chosen test files need and do not have. */
export function checkPrereqsOf(files: readonly string[], env: NodeJS.ProcessEnv = process.env): void {
  const message = missingPrereqsMessage(prereqsOf(files), env)
  if (message) throw new Error(message)
}
