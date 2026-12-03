// 설정's model lists (최신화, 2026-11-17). Codex prints its catalog (`codex debug models`); Claude Code has no list
// command, so the aliases its `--help` quotes for --model are offered. The result is kept in userData and only
// 최신화 (or a first look with nothing kept) runs the CLIs again.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AGENT_IDS, readModel, type AgentId, type AgentLocation, type AgentModelList, type AgentModelOption, type AgentModelsView } from '../../shared/agents'
import { writeJsonAtomic } from '../workbench'
import { agentEnv } from './executable'

const EMPTY_LIST: AgentModelList = { models: [], problem: null }
export const NO_MODEL_LISTS: AgentModelsView = { fetchedAt: null, lists: { claude: EMPTY_LIST, codex: EMPTY_LIST, agy: EMPTY_LIST } }

/** Offered when `claude --help` quotes no alias. */
export const CLAUDE_FALLBACK = ['opus', 'sonnet']

/** A name that can be saved as the model (one CLI argument, readModel), else null. */
function modelName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const read = readModel(value)
  return 'model' in read ? read.model : null
}

/** The models Codex's own picker lists (visibility "list"), in catalog order; null when the text is not its catalog. */
export function parseCodexModels(text: string): AgentModelOption[] | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const models = typeof data === 'object' && data !== null ? (data as { models?: unknown }).models : undefined
  if (!Array.isArray(models)) return null
  return models.flatMap((entry: unknown): AgentModelOption[] => {
    if (typeof entry !== 'object' || entry === null) return []
    const { slug, display_name: name, visibility } = entry as Record<string, unknown>
    const value = modelName(slug)
    if (visibility !== 'list' || value === null) return []
    return [{ value, label: typeof name === 'string' && name.trim() ? `${name.trim()} (${value})` : value }]
  })
}

/** The aliases `claude --help` quotes for --model ("e.g. 'fable', 'opus', or 'sonnet'"), in order; [] when none. */
export function parseClaudeAliases(help: string): string[] {
  const lines = help.split('\n')
  const at = lines.findIndex((line) => /^\s*(?:-\w,\s*)?--model\b/.test(line))
  if (at < 0) return []
  const rest = lines.slice(at + 1)
  const next = rest.findIndex((line) => /^\s*-/.test(line))
  const text = [lines[at], ...(next < 0 ? rest : rest.slice(0, next))].join(' ')
  const aliases = [...text.matchAll(/'([\w.-]+)'/g)].map((m) => modelName(m[1])).filter((a): a is string => a !== null)
  return [...new Set(aliases)]
}

/** Stdout, or why the program failed (its last stderr line). */
function run(executable: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ stdout: string; problem: string | null }> {
  return new Promise((resolve) => {
    // The Codex catalog carries each model's instructions (about 0.5 MB): more than execFile's default 1 MB is allowed.
    execFile(executable, args, { env, timeout: 30_000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error === null) return resolve({ stdout, problem: null })
      const problem = error.killed ? '30초 안에 끝나지 않았습니다.' : String(stderr).trim().split('\n').at(-1) || error.message
      resolve({ stdout, problem })
    })
  })
}

/** Runs the found CLI; a CLI that was not found fails with why. */
async function runFound(found: AgentLocation, args: string[]): Promise<{ stdout: string; problem: string | null }> {
  if (found.path === null) return { stdout: '', problem: found.problem ?? '실행 파일을 찾지 못했습니다.' }
  return run(found.path, args, await agentEnv(found.path))
}

/** Codex's own copy of its catalog, read when `codex debug models` fails. */
export const codexCacheFile = (): string => join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'models_cache.json')

function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/** Claude Code's list from its --help (as found for running it); never throws. */
export async function listClaudeModels(found: AgentLocation): Promise<AgentModelList> {
  const ran = await runFound(found, ['--help'])
  const aliases = parseClaudeAliases(ran.stdout)
  if (aliases.length > 0) return { models: aliases.map((value) => ({ value, label: value })), problem: null }
  const why = ran.problem ? `: ${ran.problem}` : '.'
  return { models: CLAUDE_FALLBACK.map((value) => ({ value, label: value })), problem: `Claude Code 도움말에서 모델 이름을 찾지 못해 ${CLAUDE_FALLBACK.join(', ')}만 보여 줍니다${why}` }
}

/** Codex's list from `codex debug models`, else the list Codex keeps (as found for running it); never throws. */
export async function listCodexModels(found: AgentLocation, codexCache: string = codexCacheFile()): Promise<AgentModelList> {
  const ran = await runFound(found, ['debug', 'models'])
  const listed = ran.problem === null ? parseCodexModels(ran.stdout) : null
  if (listed !== null && listed.length > 0) return { models: listed, problem: null }
  const why = ran.problem ?? (listed === null ? '목록을 읽을 수 없습니다.' : '목록이 비어 있습니다.')
  const cached = parseCodexModels(readText(codexCache))
  if (cached !== null && cached.length > 0) return { models: cached, problem: `Codex 목록을 불러오지 못해 Codex가 저장해 둔 목록을 보여 줍니다: ${why}` }
  return { models: [], problem: `Codex 목록을 불러오지 못했습니다: ${why}` }
}

/** agy models prints the model id and display name as TSV, in catalog order. */
export function parseAgyModels(stdout: string): AgentModelOption[] {
  const models = new Map<string, AgentModelOption>()
  for (const row of stdout.split(/\r?\n/)) {
    const [id, name] = row.split('\t')
    const value = modelName(id)
    if (value === null || !name?.trim() || models.has(value)) continue
    const label = name.trim()
    models.set(value, { value, label: label === value ? value : `${label} (${value})` })
  }
  return [...models.values()]
}

export async function listAgyModels(found: AgentLocation): Promise<AgentModelList> {
  const ran = await runFound(found, ['models'])
  if (ran.problem !== null) return { models: [], problem: `agy 목록을 불러오지 못했습니다: ${ran.problem}` }
  const models = parseAgyModels(ran.stdout)
  return { models, problem: models.length === 0 ? 'agy에서 모델 목록을 읽지 못했습니다.' : null }
}

const isOption = (value: unknown): value is AgentModelOption =>
  typeof value === 'object' && value !== null && typeof (value as AgentModelOption).value === 'string' && typeof (value as AgentModelOption).label === 'string'

/** The kept lists; null when there are none yet or the file is not one (it is written again on the next 최신화). */
export function readModelLists(file: string): AgentModelsView | null {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
  const saved = data as Partial<AgentModelsView> | null
  if (typeof saved?.fetchedAt !== 'string' || typeof saved.lists !== 'object' || saved.lists === null) return null
  const lists = { ...NO_MODEL_LISTS.lists }
  for (const agent of AGENT_IDS) {
    const list: Partial<AgentModelList> | undefined = saved.lists[agent]
    if (agent === 'agy' && list === undefined) continue // Caches from before agy.
    if (!Array.isArray(list?.models) || !list.models.every(isOption)) return null
    lists[agent] = { models: list.models, problem: typeof list.problem === 'string' ? list.problem : null }
  }
  return { fetchedAt: saved.fetchedAt, lists }
}

/** Agent lists read in parallel and kept in `file`. */
export async function refreshModelLists(file: string, list: (agent: AgentId) => Promise<AgentModelList>): Promise<AgentModelsView> {
  const [claude, codex, agy] = await Promise.all([list('claude'), list('codex'), list('agy')])
  const view: AgentModelsView = { fetchedAt: new Date().toISOString(), lists: { claude, codex, agy } }
  writeJsonAtomic(file, view)
  return view
}
