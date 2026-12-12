// Finding `claude` / `codex`. An app opened from the Dock gets a short PATH (/usr/bin:/bin:…), so besides the app's
// PATH this asks the user's login shell once (nvm, volta, Homebrew set PATH there) and tries the usual install folders.
import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { AGENT_LABELS, type AgentId, type AgentLocation } from '../../shared/agents'

const PROGRAMS: Record<AgentId, string> = { claude: 'claude', codex: 'codex', agy: 'agy' }
const MARK = '__WB_PATH__'

function executable(path: string): boolean {
  return fileProblem(path) === null
}

/** Why a path cannot be run: missing, a folder, or not executable; null when it can. */
function fileProblem(path: string): 'missing' | 'folder' | 'permission' | null {
  try {
    if (!statSync(path).isFile()) return 'folder'
  } catch {
    return 'missing'
  }
  try {
    accessSync(path, constants.X_OK)
    return null
  } catch {
    return 'permission'
  }
}

/** nvm's node versions, newest first. */
function nvmBins(home: string): string[] {
  const root = join(home, '.nvm', 'versions', 'node')
  try {
    return readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((v) => join(root, v, 'bin'))
  } catch {
    return []
  }
}

export function usualDirs(home: string): string[] {
  return [join(home, '.local', 'bin'), join(home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin', ...nvmBins(home),
    join(home, '.volta', 'bin'), join(home, '.bun', 'bin'), join(home, '.npm-global', 'bin')]
}

let shellPath: Promise<string | null> | null = null

/** PATH as the user's interactive login shell sets it; null when it cannot be read in 5 seconds. Asked once. */
export function loginShellPath(): Promise<string | null> {
  shellPath ??= new Promise((resolve) => {
    const shell = process.env.SHELL || '/bin/zsh'
    execFile(shell, ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`], { timeout: 5000, encoding: 'utf8' }, (_error, stdout) => {
      const match = new RegExp(`${MARK}(.*?)${MARK}`, 's').exec(stdout ?? '')
      resolve(match ? match[1] : null)
    })
  })
  return shellPath
}

export interface SearchPath {
  /** The app's PATH. */
  env: string | undefined
  /** The login shell's PATH (loginShellPath). */
  shell: string | null
  home: string
}

const unique = (dirs: string[]): string[] => [...new Set(dirs.filter(Boolean))]

export const searchDirs = (p: SearchPath): string[] => unique([...(p.env ?? '').split(delimiter), ...(p.shell ?? '').split(delimiter), ...usualDirs(p.home)])

/** The configured path, else the first `claude` / `codex` on the search path; a Korean sentence when there is none. */
export function locateAgent(agent: AgentId, configured: string | null, p: SearchPath): AgentLocation {
  const path = configured?.trim()
  if (path) {
    const problem = fileProblem(path)
    if (problem === null) return { path, problem: null }
    const label = AGENT_LABELS[agent]
    return {
      path: null,
      problem: problem === 'missing' ? `설정한 ${label} 경로에 실행 파일이 없습니다: ${path}`
        : problem === 'folder' ? `설정한 ${label} 경로가 파일이 아니라 폴더입니다: ${path}`
        : `설정한 ${label} 파일에 실행 권한이 없습니다: ${path}. 실행 권한을 주거나(chmod +x) 다른 파일을 지정하세요.`
    }
  }
  const found = searchDirs(p).map((dir) => join(dir, PROGRAMS[agent])).find(executable)
  if (found) return { path: found, problem: null }
  return { path: null, problem: `${AGENT_LABELS[agent]}(${PROGRAMS[agent]})를 찾지 못했습니다. 설치했다면 설정에서 실행 파일 경로를 지정하세요.` }
}

export async function findAgent(agent: AgentId, configured: string | null): Promise<AgentLocation> {
  const quick = locateAgent(agent, configured, { env: process.env.PATH, shell: null, home: homedir() })
  if (quick.path !== null || configured?.trim()) return quick
  return locateAgent(agent, configured, { env: process.env.PATH, shell: await loginShellPath(), home: homedir() })
}

/** PATH as in a terminal (login shell, usual folders) for the repository tools the app runs itself (python3). */
export async function toolEnv(base: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  return { ...base, PATH: searchDirs({ env: base.PATH, shell: await loginShellPath(), home: homedir() }).join(delimiter) }
}

/**
 * What to show when a repository tool (python3) failed (walk check G3): its last error line, or plain words when the
 * terminal's Python has no Pillow. The app has no Python setting of its own: it runs python3 from the terminal's PATH.
 */
export function pythonToolProblem(stderr: string, fallback: string): string {
  if (/No module named '?PIL'?/.test(stderr)) {
    return '맵 도구를 돌릴 Python에 Pillow가 없습니다. 터미널에서 `python3 -m pip install pillow`를 실행한 뒤 다시 여세요.'
  }
  return stderr.trim() || fallback
}

export async function findPosePython(env: NodeJS.ProcessEnv, cwd: string): Promise<string> {
  for (const dir of unique((env.PATH ?? '').split(delimiter)).filter(isAbsolute)) {
    const candidate = join(dir, 'python3')
    if (!executable(candidate)) continue
    const python = await new Promise<string | null>((resolve) => {
      execFile(candidate, ['-c', 'import numpy, PIL.Image, sys; print(sys.executable)'], { cwd, env, timeout: 5000 }, (error, stdout) => {
        const path = stdout.trim().split('\n').at(-1) ?? ''
        resolve(!error && isAbsolute(path) && executable(path) ? path : null)
      })
    })
    if (python) return python
  }
  throw new Error('자세 미리보기에 쓸 Python을 찾지 못했습니다. 터미널의 Python 3에 NumPy와 Pillow를 설치해 주세요.')
}

/** Session variables of a Claude Code that started this app; the app's agent is a new top-level session. */
const PARENT_SESSION = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_PID']

/**
 * The agent's environment: the login shell's PATH, so python3, aseprite and the codex that gen.sh calls are found as in
 * a terminal, then the executable's folder (`codex` is a `#!/usr/bin/env node` script next to nvm's node). The folder
 * goes last: first, its own python3 (Homebrew's, without numpy/Pillow) hid the terminal's (2026-11-20).
 */
export async function agentEnv(executablePath: string, base: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...base }
  for (const name of PARENT_SESSION) delete env[name]
  env.PATH = unique([...searchDirs({ env: base.PATH, shell: await loginShellPath(), home: homedir() }), dirname(executablePath)]).join(delimiter)
  return env
}
