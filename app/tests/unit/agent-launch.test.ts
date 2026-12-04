import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { agentEnv, locateAgent } from '../../src/main/agents/executable'
import { agentScopeEnv, claudeArgs, claudeCommand, claudeRuleProblem, claudeRules, claudeRunArgs, codexArgs, codexCommand, codexRunArgs, ANIMATE_COMMANDS, GYM_COMMANDS, MAKE_COMMANDS, PROGRAM_DEFAULT } from '../../src/main/agents/launch'
import agentTools from '../../src/shared/rules/agentTools.json'
import { makeLaunch } from '../../src/main/maker/commands'

const homebrew = vi.hoisted(() => ({ executable: null as string | null }))
const homebrewClaude = '/opt/homebrew/bin/claude'

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  const installedAgents = new Set(['/opt/homebrew/bin', '/usr/local/bin']
    .flatMap((dir) => ['claude', 'codex'].map((agent) => `${dir}/${agent}`)))
  return {
    ...fs,
    statSync: (path: Parameters<typeof fs.statSync>[0]) => {
      if (path === homebrewClaude && homebrew.executable) return fs.statSync(homebrew.executable)
      if (typeof path === 'string' && installedAgents.has(path)) throw new Error('Agent absent in the test environment')
      return fs.statSync(path)
    },
    accessSync: (path: Parameters<typeof fs.accessSync>[0], mode?: number) =>
      fs.accessSync(path === homebrewClaude && homebrew.executable ? homebrew.executable : path, mode)
  }
})

// Parse only: the shell receives the copied command's words without running any agent.
const words = (command: string): string[] => execFileSync('/bin/sh', ['-c', `set -- ${command}; printf '%s\\0' "$@"`], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8' }).split('\0').slice(0, -1)

const REPO = '/work/game-workbench'
const CHAR = '/games/my game/art/make/goblin'
const PROMPT = `tools/make/RUNBOOK.md를 읽고 에셋 폴더 ${JSON.stringify(CHAR)}의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.`

describe('agent launch arguments', () => {
  it('spawns Claude Code headless with only the permissions the make RUNBOOK needs, tools through tools/agent/run', () => {
    expect(claudeRunArgs(makeLaunch(REPO, CHAR, '/games/my game'), PROGRAM_DEFAULT)).toEqual([
      '-p', PROMPT,
      '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk',
      '--append-system-prompt', expect.stringContaining('tools/agent/run python3 tools/make/status.py prepare'),
      '--allowedTools', 'Read', 'Glob', 'Grep', `Edit(/${CHAR}/**)`,
      ...Object.keys(agentTools.make).map((tool) => `Bash(tools/agent/run python3 ${tool} *)`),
      ...Object.keys(agentTools.makeAndAnimate).map((tool) =>
        `Bash(tools/agent/run ${tool.endsWith('.py') ? 'python3 ' : ''}${tool} *)`),
      '--add-dir', CHAR, '--add-dir', '/games/my game/art/make/.aseprite-bridge'
    ])
    expect(agentScopeEnv(makeLaunch(REPO, CHAR, '/games/my game'))).toEqual({ WB_AGENT_SCOPE: JSON.stringify({ dirs: [CHAR] }) })
  })

  it('allows the tool commands mentioned in the RUNBOOKs, steps and make requests', () => {
    const steps = '../tools/make/steps'
    const files = ['../tools/make/RUNBOOK.md', '../tools/animate/RUNBOOK.md', '../tools/gym/RUNBOOK.md',
      'src/shared/maker/requests.ts', ...readdirSync(steps).filter((name) => name.endsWith('.md')).map((name) => join(steps, name))]
    const documented = files.flatMap((file) =>
      Array.from(readFileSync(file, 'utf8').matchAll(/python3 (tools\/\w+\/\w+\.py)\b/g), ([, tool]) => tool))
    const allowed = new Set([...MAKE_COMMANDS, ...ANIMATE_COMMANDS, ...GYM_COMMANDS])
    expect([...new Set(documented)].filter((tool) => !allowed.has(`tools/agent/run python3 ${tool} *`))).toEqual([])
  })

  it('escapes * and [] in Edit rules and refuses folders a rule cannot name exactly', () => {
    const launch = (dir: string) => ({ cwd: REPO, prompt: 'p', dirs: [dir], edit: [dir], bash: GYM_COMMANDS })
    expect(claudeRules(launch('/g/game*/asset[1]'))).toContain('Edit(//g/game\\*/asset\\[1\\]/**)')
    expect(claudeRuleProblem(launch('/g/My Game (copy)/a'))).toBeNull()
    expect(claudeRuleProblem(launch('/g/what?/a'))).toContain('/g/what?/a')
    expect(claudeRuleProblem(launch('/g/back\\slash/a'))).toContain('Codex로 실행하세요')
  })

  it('spawns Codex with the copied command\'s sandbox and folders, printing JSON', () => {
    const launch = makeLaunch(REPO, CHAR, '/games/my game')
    expect(codexRunArgs(launch, PROGRAM_DEFAULT)).toEqual(['exec', '--json', '--skip-git-repo-check',
      '-c', `shell_environment_policy.set.WB_AGENT_SCOPE=${JSON.stringify(JSON.stringify({ dirs: [CHAR] }))}`, '-s', 'workspace-write', '-C', REPO,
      '--add-dir', CHAR, '--add-dir', '/games/my game/art/make/.aseprite-bridge', PROMPT])
    expect(words(codexCommand(launch, PROGRAM_DEFAULT))).toEqual(['codex', ...codexArgs(launch, PROGRAM_DEFAULT)])
    // The copied command runs in a person's terminal: no run scope in it (tools/agent/run says to run the tools directly there).
    expect(codexCommand(launch, PROGRAM_DEFAULT)).not.toContain('WB_AGENT_SCOPE')
  })

  it('gives both agents the run\'s MCP server and lets a headless Claude Code call only its listed tools', () => {
    const mcp = { name: 'partrig', command: 'python3', args: ['-m', 'partrig.mcp'], env: { PARTRIG_ROOT: '/g/a b' }, tools: ['anim_read', 'anim_patch'] }
    const launch = { cwd: REPO, prompt: 'p', dirs: ['/g/a b'], edit: ['/g/a b'], bash: GYM_COMMANDS, mcp }
    const args = claudeRunArgs(launch, PROGRAM_DEFAULT)
    const at = args.indexOf('--mcp-config')
    // --mcp-config takes every following word: the next one must be a flag.
    expect(JSON.parse(args[at + 1])).toEqual({ mcpServers: { partrig: { type: 'stdio', command: 'python3', args: ['-m', 'partrig.mcp'], env: { PARTRIG_ROOT: '/g/a b' } } } })
    expect(args.slice(at + 2, at + 4)).toEqual(['--strict-mcp-config', '--permission-mode'])
    expect(claudeRules(launch)).toEqual(expect.arrayContaining(['mcp__partrig__anim_read', 'mcp__partrig__anim_patch']))
    expect(claudeArgs(launch, PROGRAM_DEFAULT)).toContain('--strict-mcp-config')
    const codex = codexArgs(launch, PROGRAM_DEFAULT)
    expect(codex[codex.indexOf('-c') + 1]).toBe('mcp_servers.partrig={command="python3",args=["-m","partrig.mcp"],env={PARTRIG_ROOT="/g/a b"},' +
      'default_tools_approval_mode="approve",enabled_tools=["anim_read","anim_patch"]}')
    expect(words(codexCommand(launch, PROGRAM_DEFAULT))).toEqual(['codex', ...codex])
  })

  it('copies a Claude Code command whose prompt is not taken as another --add-dir folder', () => {
    const dir = "/games/it's `x` $(exit 9)/attempts/a1"
    const launch = { cwd: '/work/a b', prompt: `${dir}/request.md를 읽으세요.`, dirs: [dir], edit: [dir], bash: GYM_COMMANDS }
    const copied = words(claudeCommand(launch, PROGRAM_DEFAULT).replace(/^cd (.+?) && /, ''))
    expect(copied).toEqual(['claude', ...claudeArgs(launch, PROGRAM_DEFAULT)])
    expect(copied[1]).toBe(launch.prompt)
    expect(claudeCommand(launch, PROGRAM_DEFAULT).startsWith("cd '/work/a b' && claude ")).toBe(true)
  })
})

describe('finding the agent CLI', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-agent-path-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const bin = (dir: string, name: string): string => {
    mkdirSync(dir, { recursive: true })
    const file = join(dir, name)
    writeFileSync(file, '#!/bin/sh\n')
    chmodSync(file, 0o755)
    return file
  }

  it('uses a configured path, or says in one sentence that it is not an executable', () => {
    const claude = bin(join(root, 'custom'), 'my-claude')
    expect(locateAgent('claude', claude, { env: '', shell: null, home: root })).toEqual({ path: claude, problem: null })
    expect(locateAgent('claude', join(root, 'missing'), { env: '', shell: null, home: root })).toEqual({
      path: null, problem: `설정한 Claude Code 경로에 실행 파일이 없습니다: ${join(root, 'missing')}`
    })
  })

  it('searches the app PATH, then the login shell PATH, then nvm folders', () => {
    const env = join(root, 'app-bin')
    const shell = join(root, 'shell-bin')
    const fromApp = bin(env, 'codex')
    const fromShell = bin(shell, 'codex')
    const fromNvm = bin(join(root, '.nvm', 'versions', 'node', 'v22.12.0', 'bin'), 'codex')
    bin(join(root, '.nvm', 'versions', 'node', 'v9.0.0', 'bin'), 'codex')
    expect(locateAgent('codex', null, { env, shell, home: root }).path).toBe(fromApp)
    expect(locateAgent('codex', null, { env: '', shell, home: root }).path).toBe(fromShell)
    expect(locateAgent('codex', null, { env: '', shell: null, home: root }).path).toBe(fromNvm)
    expect(locateAgent('codex', '  ', { env: '', shell: null, home: join(root, 'nobody') })).toEqual({
      path: null, problem: 'Codex(codex)를 찾지 못했습니다. 설치했다면 설정에서 실행 파일 경로를 지정하세요.'
    })
  })

  it('prefers a Homebrew agent to an agent installed through nvm', () => {
    const home = join(root, 'brew-and-nvm')
    const fromNvm = bin(join(home, '.nvm', 'versions', 'node', 'v22.12.0', 'bin'), 'claude')
    const paths = { env: '', shell: null, home }
    expect(locateAgent('claude', null, paths).path).toBe(fromNvm)
    homebrew.executable = bin(join(home, 'brew-bin'), 'claude')
    try {
      expect(locateAgent('claude', null, paths).path).toBe(homebrewClaude)
    } finally {
      homebrew.executable = null
    }
  })

  it('starts the agent with the terminal PATH first, its own folder last, and without a parent Claude Code session', async () => {
    process.env.SHELL = '/bin/sh'
    const env = await agentEnv('/opt/agents/bin/codex', { PATH: '/usr/bin:/bin', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', ANTHROPIC_API_KEY: 'k' })
    expect(env.PATH?.split(':').slice(0, 2)).toEqual(['/usr/bin', '/bin'])
    expect(env.PATH?.split(':').at(-1)).toBe('/opt/agents/bin')
    expect(env.CLAUDECODE).toBeUndefined()
    expect(env.CLAUDE_CODE_SESSION_ID).toBeUndefined()
    expect(env.ANTHROPIC_API_KEY).toBe('k')
  })

  it('finds the terminal python3 before a python3 that sits next to the agent (Homebrew claude)', async () => {
    const claude = bin(join(root, 'brew-bin'), 'claude')
    bin(join(root, 'brew-bin'), 'python3')
    const terminal = bin(join(root, 'pyenv-shims'), 'python3')
    const env = await agentEnv(claude, { PATH: join(root, 'pyenv-shims') })
    expect((env.PATH ?? '').split(':').map((d) => join(d, 'python3')).find((f) => existsSync(f))).toBe(terminal)
  })
})
