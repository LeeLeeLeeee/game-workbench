import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTargetKey, type AgentId, type AgentTarget } from '../../src/shared/agents'
import { agentScopeEnv, ANIMATE_COMMANDS, claudeRules, claudeRunArgs, codexRunArgs, GYM_COMMANDS, MAKE_COMMANDS, type AgentLaunch, PROGRAM_DEFAULT } from '../../src/main/agents/launch'
import { agyProvider, agyPermissionsMatch } from '../../src/main/agents/providers/agy'
import { makeLaunch } from '../../src/main/maker/commands'
import { createAgentRunner, type AgentRunner } from '../../src/main/agents/runner'

const repo = resolve(__dirname, '../../..')
let root: string
let runner: AgentRunner

// Only the documented '*' behavior is modeled here. This is not the Claude permission engine.
function wildcardMatch(pattern: string, command: string): boolean {
  return new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(command)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-agent-policy-'))
  runner = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined, stopGraceMs: 50 })
})

afterEach(async () => {
  await runner.stopAll('test cleanup')
  rmSync(root, { recursive: true, force: true })
})

const hostile = ['two words', `single' double" quote`, '$(touch injection-marker); touch injection-marker', 'line1\nline2', '--permission-mode=bypassPermissions', '한글 에셋', 'folder (copy)*[ab]']

describe('independent argument and permission audit', () => {
  it.each(hostile)('passes hostile values verbatim to both fake CLIs: %s', async (value) => {
    for (const agent of ['claude', 'codex'] satisfies AgentId[]) {
      const target: AgentTarget = { kind: 'make', gameId: value, char: value }
      const key = agentTargetKey(target)
      const captured = join(root, `${agent}.json`)
      const script = join(root, `${agent}.mjs`)
      writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(captured)}, JSON.stringify(process.argv.slice(2)))`)
      const launch: AgentLaunch = { cwd: root, prompt: value, dirs: [value], edit: [value], bash: MAKE_COMMANDS }
      const args = agent === 'claude' ? claudeRunArgs(launch, PROGRAM_DEFAULT) : codexRunArgs(launch, PROGRAM_DEFAULT)
      expect(runner.start({ target, agent, executable: process.execPath, args: [script, ...args], cwd: root, env: { ...process.env } }).ok).toBe(true)
      await vi.waitFor(() => expect(runner.get(key)?.state).toBe('succeeded'))
      expect(JSON.parse(readFileSync(captured, 'utf8'))).toEqual(args)
      expect(args).toContain(value)
      expect(existsSync(join(root, 'injection-marker'))).toBe(false)
    }
    const launch = makeLaunch(repo, join(root, value), root)
    expect(launch.prompt).toContain(JSON.stringify(join(root, value)))
  })

  it.each([
    ['make', MAKE_COMMANDS], ['animation', ANIMATE_COMMANDS], ['experiment', GYM_COMMANDS]
  ] as const)('uses dontAsk without bypass mode for %s and keeps parentheses and spaces in one rule', (_kind, bash) => {
    const dir = join(root, '게임 (copy)', 'asset')
    const launch: AgentLaunch = { cwd: root, prompt: 'work', dirs: [dir], edit: [dir], bash: [...bash] }
    expect(claudeRunArgs(launch, PROGRAM_DEFAULT)).toContain('dontAsk')
    expect(claudeRunArgs(launch, PROGRAM_DEFAULT)).not.toContain('bypassPermissions')
    expect(claudeRules(launch)).toContain(`Edit(/${dir}/**)`)
    expect(claudeRules(launch).filter((s) => s.startsWith('Bash('))).toEqual(bash.map((s) => `Bash(${s})`))
    expect(claudeRules(launch)).not.toContain('Bash')
  })

  it('escapes glob metacharacters in a literal target folder', () => {
    const dir = join(root, 'game*', 'asset[1]')
    const escaped = dir.replace(/([*?\[\]\\])/g, '\\$1')
    expect(claudeRules(makeLaunch(repo, dir, root))).toContain(`Edit(/${escaped}/**)`)
  })

  it.each([
    ['make', MAKE_COMMANDS, 'python3 tools/make/../../escape.py'],
    ['animation', ANIMATE_COMMANDS, 'python3 tools/animate/../../escape.py'],
    ['experiment', GYM_COMMANDS, 'python3 tools/gym/../../escape.py']
  ] as const)('%s command rules do not grant arbitrary Python through path traversal', (_kind, commands, command) => {
    expect(commands.some((pattern) => wildcardMatch(pattern, command))).toBe(false)
  })

  it('does not grant the make heartbeat command writes to another asset folder', async () => {
    const selected = join(root, 'selected')
    const outside = join(root, 'other-asset')
    mkdirSync(outside)
    const stateFile = join(outside, 'status.json')
    writeFileSync(stateFile, JSON.stringify({ version: 1, updatedAt: 'untouched', steps: {} }))
    const command = `python3 tools/make/status.py heartbeat ${outside}`
    // Changed after the fix (Claude, 2026-11-14): the original asserted that this direct command matches a rule and
    // that running it from a plain child process still leaves the other asset alone. No permission rule or runner can
    // give that for an arbitrary process, so the fix removes the match instead: Claude may run the tools only through
    // tools/agent/run, which refuses a target outside this run's folders (WB_AGENT_SCOPE from the launch).
    expect(MAKE_COMMANDS.some((pattern) => wildcardMatch(pattern, command))).toBe(false)
    expect(MAKE_COMMANDS.some((pattern) => wildcardMatch(pattern, `tools/agent/run ${command}`))).toBe(true)
    expect(makeLaunch(repo, selected, root).edit).not.toContain(outside)
    const script = join(root, 'fake-claude.mjs')
    writeFileSync(script, `import { spawnSync } from 'node:child_process'; const r = spawnSync('tools/agent/run', ['python3', 'tools/make/status.py', 'heartbeat', ${JSON.stringify(outside)}], { stdio: 'inherit', timeout: 30_000, killSignal: 'SIGKILL' }); process.exit(r.status ?? 1)`)
    const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'selected' }
    runner.start({ target, agent: 'claude', executable: process.execPath, args: [script], cwd: repo, env: { ...process.env, ...agentScopeEnv(makeLaunch(repo, selected, root)) } })
    await vi.waitFor(() => expect(runner.get(agentTargetKey(target))?.state).toBe('failed'))
    // The fake executes a command matching the generated Bash glob; it does not emulate Claude itself.
    expect(JSON.parse(readFileSync(stateFile, 'utf8')).updatedAt).toBe('untouched')
  })
})

describe('agy permission preflight', () => {
  const executable = join(__dirname, 'fixtures', 'agents', 'fake-agent.mjs')
  const choice = { model: 'gemini-test', effort: 'high' }

  function context(extraRule?: string) {
    chmodSync(executable, 0o755)
    const report = join(root, 'preflight.json')
    const env = { ...process.env, FAKE_AGY_PREFLIGHT: report, FAKE_AGY_EXTRA_RULE: extraRule }
    const recorded = (): { args: string[]; cwd: string; settings: unknown } => JSON.parse(readFileSync(report, 'utf8'))
    return { executable, env, recorded }
  }

  it.each([
    ['make', MAKE_COMMANDS], ['animation', ANIMATE_COMMANDS], ['experiment', GYM_COMMANDS]
  ] as const)('reuses exactly the checked rules and appends the temporary MCP workspace for %s when needed', async (kind, bash) => {
    const gameDir = join(root, '게임 copy')
    const dir = join(gameDir, 'asset')
    const mcp = kind === 'animation' ? { name: 'partrig', command: '/bin/python3', args: ['mcp.py'],
      env: { RIG: dir }, tools: ['anim_read', 'anim_render'] } : undefined
    const launch: AgentLaunch = { cwd: repo, gameDir, prompt: 'work', dirs: [dir], edit: [dir], bash, mcp }
    const run = context()
    const prepared = await agyProvider.prepareRun(launch, choice, run)
    const recorded = run.recorded()
    const file = recorded.args[recorded.args.indexOf('--settings') + 1]
    try {
      expect(recorded.cwd).toBe(repo)
      expect(recorded.settings).toEqual({
        agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false,
        permissions: { allow: [
          `write_file(${dir})`, `read_file(${gameDir})`,
          ...bash.map((rule) => `command(${rule.slice(0, -2)})`),
          ...(mcp?.tools.map((tool) => `mcp(partrig/${tool})`) ?? [])
        ] }
      })
      expect(prepared.args.slice(2, 2 + recorded.args.length - 2)).toEqual(recorded.args.slice(2))
      expect(prepared.args).not.toContain('--sandbox')
      expect(prepared.args).not.toContain('--print-timeout')
      expect(prepared.args).toEqual(expect.arrayContaining(['--model', 'gemini-test', '--effort', 'high', '--disable-slash-commands', '--output-format', 'stream-json']))
      const added = prepared.args.flatMap((arg, index) => arg === '--add-dir' ? [prepared.args[index + 1]] : [])
      expect(added[0]).toBe(dir)
      expect(added).toHaveLength(mcp ? 2 : 1)
      if (kind === 'animation') {
        expect(prepared.args[1]).toContain('clip.py look은 --by claude로 요청합니다.')
        expect(agyProvider.buildManualCommand(launch, choice)).toContain('clip.py look은 --by claude로 요청합니다.')
      }
      if (mcp) {
        expect(JSON.parse(readFileSync(join(added[1], '.agents', 'mcp_config.json'), 'utf8'))).toEqual({
          mcpServers: { partrig: { command: mcp.command, args: mcp.args, env: mcp.env } }
        })
      }
    } finally {
      prepared.cleanup?.()
    }
    expect(existsSync(file)).toBe(false)
  })

  it('refuses additional project rules and removes the temporary settings', async () => {
    const run = context('command(ls)')
    const launch = makeLaunch(repo, join(root, 'asset'), root)
    await expect(agyProvider.prepareRun(launch, PROGRAM_DEFAULT, run)).rejects.toThrow('agy의 현재 권한이 앱이 지정한 권한과 달라')
    const { args } = run.recorded()
    expect(existsSync(args[args.indexOf('--settings') + 1])).toBe(false)
    expect(agyPermissionsMatch('', ['read_file(/game)'])).toBe(false)
  })

  it('refuses to encode a path that could change the rule', () => {
    const launch = makeLaunch(repo, join(root, 'asset*'), root)
    expect(agyProvider.runProblem(launch)).toContain('정확히 지정할 수 없는')
    expect(agyProvider.buildManualCommand(launch, PROGRAM_DEFAULT)).toBe('')
  })
})
