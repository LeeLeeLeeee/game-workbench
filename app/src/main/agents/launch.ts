import agentTools from '../../shared/rules/agentTools.json'

// One launch description per target gives both the copyable terminal commands and the argument arrays the runner
// spawns, so the two cannot drift apart. Arguments are never joined into a shell string for spawning.

export interface AgentLaunch {
  /** Working directory: the workbench repository (tools/ and the RUNBOOKs live there). */
  cwd: string
  /** Game root readable by an agent with scoped reads. */
  gameDir?: string
  agyDesignDir?: string
  agyDesignRun?: string
  /** The instruction the agent gets. */
  prompt: string
  /** Extra folders given with --add-dir (game folders can be outside the repository). */
  dirs: string[]
  /** Folders a headless Claude Code may write files in (Edit rules). */
  edit: string[]
  /** Shell commands a headless Claude Code may run, as Bash rule patterns (`tools/agent/run python3 tools/make/status.py *`). */
  bash: string[]
  /** An MCP server the run gets (only partrig's anim_* tools for animations so far), and the tools it may call. */
  mcp?: McpLaunch
}

/** A stdio MCP server for one run. Headless Claude Code and agy may call `tools` only. */
export interface McpLaunch { name: string; command: string; args: string[]; env: Record<string, string>; tools: string[] }

/**
 * Claude Code's --mcp-config (a JSON string) with --strict-mcp-config, so the repository's .mcp.json (partrig rooted at
 * part-lab) is not loaded beside it. --mcp-config takes every following word, so a flag must come next.
 */
const claudeMcp = (l: AgentLaunch): string[] => l.mcp
  ? ['--mcp-config', JSON.stringify({ mcpServers: { [l.mcp.name]: { type: 'stdio', command: l.mcp.command, args: l.mcp.args, env: l.mcp.env } } }), '--strict-mcp-config']
  : []

/**
 * codex's -c mcp_servers.<name>={…} (a TOML inline table; JSON strings are TOML basic strings). The tools are approved
 * up front and only `tools` are on: with the user's `approval_policy = "never"` codex refuses an MCP call that would
 * ask (Wave 27 D3, codex-cli 0.172).
 */
const codexMcp = (l: AgentLaunch): string[] => {
  if (!l.mcp) return []
  const list = (values: readonly string[]): string => `[${values.map((v) => JSON.stringify(v)).join(',')}]`
  const env = Object.entries(l.mcp.env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(',')
  return ['-c', `mcp_servers.${l.mcp.name}={command=${JSON.stringify(l.mcp.command)},args=${list(l.mcp.args)},env={${env}},` +
    `default_tools_approval_mode="approve",enabled_tools=${list(l.mcp.tools)}}`]
}

/**
 * A headless Claude Code runs the RUNBOOK tools only through tools/agent/run, which checks the tool path and that the
 * target folder is one of this run's folders (WB_AGENT_SCOPE). A plain `python3 tools/make/*` rule would also allow
 * `python3 tools/make/../../x.py` and the tools on another asset's folder.
 */
export const AGENT_RUN = 'tools/agent/run'
const through = (tools: readonly string[]): string[] => tools.map((tool) => `${AGENT_RUN} ${tool.endsWith('.sh') ? tool : `python3 ${tool}`} *`)
export const MAP_COMMANDS = through(Object.keys(agentTools.map))
export const MAKE_COMMANDS = through([...Object.keys(agentTools.make), ...Object.keys(agentTools.makeAndAnimate)])
export const ANIMATE_COMMANDS = through([...Object.keys(agentTools.animate), ...Object.keys(agentTools.makeAndAnimate)])
export const GYM_COMMANDS = through(Object.keys(agentTools.gym))

/** The additional RUNBOOK instructions for scoped headless launches. */
export const SCOPED_HEADLESS_PROMPT = 'Workbench 앱이 비대화형으로 실행한 세션입니다. 질문할 사람이 없으니 막히면 이유를 남기고 끝냅니다. ' +
  `셸 명령은 RUNBOOK의 도구 명령 앞에 \`${AGENT_RUN}\`를 붙여서만 실행할 수 있습니다(예: \`${AGENT_RUN} python3 tools/make/status.py prepare "<폴더>"\`, ` +
  `\`${AGENT_RUN} tools/make/gen.sh "<폴더>" design-v1\`). 대상 폴더는 첫 인수(하위 명령이 있으면 그 다음)에 둡니다. ` +
  '환경 변수 접두어·cd·파이프·다른 명령은 거절됩니다. 거절되면 우회하지 말고 무엇이 막혔는지 알리고 끝냅니다.'

/** The app's folders for tools/agent/run; given to the agent's environment. */
export const agentScopeEnv = (l: AgentLaunch): Record<string, string> => ({ WB_AGENT_SCOPE: JSON.stringify({ dirs: l.edit, agyDesignRun: l.agyDesignRun }) })

/** `*`, `[`, `]` are escaped in Edit rules (checked with Claude Code 2.1.325); `?`, `\\` and control characters cannot be. */
const RULE_UNSAFE = /[?\\\u0000-\u001f]/
const escapeRule = (dir: string): string => dir.replace(/[*?[\]\\]/g, '\\$&')

/** Why a headless Claude Code cannot be limited to these folders; null when it can. */
export function claudeRuleProblem(l: AgentLaunch): string | null {
  const dir = l.edit.find((d) => RULE_UNSAFE.test(d))
  return dir === undefined ? null : `폴더 경로에 Claude Code 권한 규칙으로 정확히 지정할 수 없는 문자(?, \\, 줄바꿈)가 있습니다: ${dir}. 폴더 이름을 바꾸거나 Codex로 실행하세요.`
}

/** Read-only tools a headless Claude Code needs to follow a RUNBOOK and look at pictures. */
const CLAUDE_READ_TOOLS = ['Read', 'Glob', 'Grep']

/** A POSIX shell word: unchanged when it has no special characters, else single-quoted. */
export function shellQuote(value: string): string {
  if (/^[\w@%+=:,./-]+$/.test(value)) return value
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

export const command = (program: string, args: readonly string[]): string => [program, ...args].map(shellQuote).join(' ')

/**
 * 설정's model and thinking depth of one agent; null = the program's own default (no argument). Every argument list and
 * copied command below takes the one config reads now (config modelChoice), so a run and its copied command never
 * differ. Values are checked there (readModel, readEffort).
 */
export interface ModelChoice { model: string | null; effort: string | null }
export const PROGRAM_DEFAULT: ModelChoice = { model: null, effort: null }

/** `--model` and `--effort` (Claude Code 2.1.325 --help). */
const claudeChoice = (c: ModelChoice): string[] => [...(c.model ? ['--model', c.model] : []), ...(c.effort ? ['--effort', c.effort] : [])]
/** `-m` and `-c model_reasoning_effort="…"` (codex exec 0.168 --help; the -c value is read as TOML). */
const codexChoice = (c: ModelChoice): string[] => [...(c.model ? ['-m', c.model] : []), ...(c.effort ? ['-c', `model_reasoning_effort="${c.effort}"`] : [])]

/** What a run was started with, for its first activity line; empty with the programs' defaults. */
export function choiceText({ model, effort }: ModelChoice): string {
  return [model && `모델 ${model}`, effort && `생각하는 깊이 ${effort}`].filter(Boolean).join(' · ')
}
export const addDirs = (dirs: readonly string[]): string[] => dirs.flatMap((dir) => ['--add-dir', dir])

/** `codex exec` with the workspace-write sandbox in the repository and write access to the target folders. */
export const codexArgs = (l: AgentLaunch, c: ModelChoice): string[] => ['exec', ...codexChoice(c), ...codexMcp(l), '-s', 'workspace-write', '-C', l.cwd, ...addDirs(l.dirs), l.prompt]

/**
 * The same, printing JSON events; the repository check is skipped because the app chose the folder. WB_AGENT_SCOPE also
 * goes to codex's shell commands: a `shell_environment_policy.inherit = "core"` in the user's config drops it from the
 * process environment, and tools/agent/run then refuses every tool (Wave 27 D3). The copied command (codexArgs) runs in
 * a person's terminal, where tools/agent/run says to run the tools directly.
 */
export const codexRunArgs = (l: AgentLaunch, c: ModelChoice): string[] => ['exec', '--json', '--skip-git-repo-check',
  '-c', `shell_environment_policy.set.WB_AGENT_SCOPE=${JSON.stringify(agentScopeEnv(l).WB_AGENT_SCOPE)}`, ...codexArgs(l, c).slice(1)]

/** Interactive Claude Code. The prompt comes first: --add-dir takes every following word as another folder. */
export const claudeArgs = (l: AgentLaunch, c: ModelChoice): string[] => [l.prompt, ...claudeChoice(c), ...claudeMcp(l), ...addDirs(l.dirs)]

/**
 * Headless Claude Code. `dontAsk` refuses every tool call that no rule allows (nobody can answer a prompt), and the
 * rules allow only what the RUNBOOKs need: reading, writing inside the target folders, and the repository's tools.
 */
export const claudeRunArgs = (l: AgentLaunch, c: ModelChoice): string[] => [
  '-p', l.prompt,
  '--output-format', 'stream-json', '--verbose',
  // Before --allowedTools, which takes every following word as another rule.
  ...claudeChoice(c),
  ...claudeMcp(l),
  '--permission-mode', 'dontAsk',
  '--append-system-prompt', SCOPED_HEADLESS_PROMPT,
  '--allowedTools', ...claudeRules(l),
  ...addDirs(l.dirs)
]

/** `//` marks an absolute path in Claude Code permission rules. */
export const claudeRules = (l: AgentLaunch): string[] => [
  ...CLAUDE_READ_TOOLS,
  ...l.edit.map((dir) => `Edit(/${escapeRule(dir)}/**)`),
  ...l.bash.map((pattern) => `Bash(${pattern})`),
  ...(l.mcp?.tools.map((tool) => `mcp__${l.mcp?.name}__${tool}`) ?? [])
]

export const codexCommand = (l: AgentLaunch, c: ModelChoice): string => command('codex', codexArgs(l, c))
export const claudeCommand = (l: AgentLaunch, c: ModelChoice): string => `cd ${shellQuote(l.cwd)} && ${command('claude', claudeArgs(l, c))}`
