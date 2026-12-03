import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'
import type { AgentAccount, AgentId, AgentSettings, AgentUsage } from '../../shared/agents'
import { isAgentId } from './providers'

const accountEnv = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' } as const

export async function teamAccounts(home = homedir(), env = process.env): Promise<(AgentAccount & { home: string })[]> {
  try {
    const team = JSON.parse(await readFile(join(home, '.agent-team/team.json'), 'utf8'))
    if (!Array.isArray(team?.members)) return []
    return team.members.flatMap((m: { name?: unknown; kind?: unknown; home?: unknown } | null) => {
      if (!m || typeof m.name !== 'string' || typeof m.home !== 'string') return []
      const kind = m.kind === 'antigravity' ? 'agy' : m.kind
      if (!isAgentId(kind)) return []
      const dir = normalize(m.home.startsWith('~/') ? join(home, m.home.slice(2)) : m.home)
      if (!isAbsolute(dir)) return []
      const standard = kind === 'agy' ? join(home, '.gemini', 'antigravity-cli') : join(home, '.' + kind)
      // agy has one account in its standard directory; agent-team does not switch its home.
      if (kind === 'agy') return dir === standard ? [{ name: m.name, kind, home: dir, standard: true, inherited: true }] : []
      return [{ name: m.name, kind, home: dir, standard: dir === standard, inherited: dir === (env[accountEnv[kind]] || standard) }]
    })
  } catch { return [] }
}

export async function runAccountEnv(agent: AgentId, settings: AgentSettings, base: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  if (agent === 'agy') return base
  const name = settings[`${agent}Account`]
  if (!name) return base
  const account = (await teamAccounts()).find((a) => a.kind === agent && a.name === name)
  if (!account) return base
  const env = { ...base }
  if (account.standard) delete env[accountEnv[agent]]
  else env[accountEnv[agent]] = account.home
  return env
}

export async function cachedUsage(home = homedir()): Promise<AgentUsage | null> {
  try {
    const cache = JSON.parse(await readFile(join(home, '.agent-team/usage-cache.json'), 'utf8'))
    if (!Number.isFinite(cache?.at) || !Array.isArray(cache.accounts)) return null
    const remaining: Record<string, string> = {}
    for (const account of cache.accounts) {
      if (typeof account?.name !== 'string' || !Array.isArray(account.windows)) continue
      const windows = account.windows.filter((w: { name?: unknown; pct?: unknown } | null) =>
        w && typeof w.name === 'string' && typeof w.pct === 'number' && w.pct >= 0 && w.pct <= 100)
      if (windows.length) remaining[account.name] = windows.map((w: { name: string; pct: number }) => `${w.name} ${Math.round(100 - w.pct)}%`).join(' · ')
    }
    return { at: cache.at, remaining }
  } catch { return null }
}
