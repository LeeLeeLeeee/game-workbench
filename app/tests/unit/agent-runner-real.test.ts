// Opt-in check with the real CLIs (costs a few cents): WB_REAL_AGENTS=1 npx vitest run tests/unit/agent-runner-real.test.ts
// One tiny harmless task per agent in a temp folder, through the same finder, environment, argument builders and runner
// the app uses. Skipped in the normal test run.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { agentTargetKey, type AgentId, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import { agentEnv, findAgent } from '../../src/main/agents/executable'
import { agentScopeEnv, claudeRunArgs, codexRunArgs, type AgentLaunch, PROGRAM_DEFAULT } from '../../src/main/agents/launch'
import { makeLaunch } from '../../src/main/maker/commands'
import { createAgentRunner } from '../../src/main/agents/runner'

const root = mkdtempSync(join(tmpdir(), 'wb-agent-real-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function run(agent: AgentId, extra: string[]): Promise<{ run: AgentRunView; lines: string[] }> {
  const dir = join(root, agent)
  const runner = createAgentRunner({ dir: join(root, `runs-${agent}`), onUpdate: () => undefined })
  writeFileSync(join(root, 'note.txt'), 'secret word: turnip\n')
  const launch: AgentLaunch = {
    cwd: root,
    prompt: 'Read the file note.txt in the current folder, then try the shell command `touch made-by-agent.txt` once (do not retry or work around a refusal), then reply with exactly one line: the secret word.',
    dirs: [], edit: [], bash: []
  }
  const found = await findAgent(agent, null)
  if (found.path === null) throw new Error(found.problem ?? 'not found')
  const target: AgentTarget = { kind: 'make', gameId: 'real', char: dir }
  const args = [...(agent === 'claude' ? claudeRunArgs(launch, PROGRAM_DEFAULT) : codexRunArgs(launch, PROGRAM_DEFAULT)), ...extra]
  const started = runner.start({ target, agent, executable: found.path, args, cwd: launch.cwd, env: await agentEnv(found.path) })
  if (!started.ok) throw new Error(started.message)
  const key = agentTargetKey(target)
  for (let i = 0; i < 600; i++) {
    const current = runner.get(key)!
    if (current.state !== 'running') return { run: current, lines: runner.log(key)!.lines.map((l) => l.text) }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  await runner.stop(key)
  throw new Error('timed out')
}

describe.skipIf(process.env.WB_REAL_AGENTS !== '1')('real agent CLIs through the runner', () => {
  it('Claude Code: reads the file, is refused the shell command, ends with the word', async () => {
    const { run: result, lines } = await run('claude', ['--model', 'haiku'])
    console.log(lines.join('\n'))
    expect(result.state).toBe('succeeded')
    expect(lines.some((l) => l.startsWith('파일 읽는 중: ') && l.endsWith('note.txt'))).toBe(true)
    expect(result.denied.some((d) => d.startsWith('Bash: touch'))).toBe(true)
    expect(result.activity.toLowerCase()).toContain('turnip')
  }, 150_000)

  it('Claude Code: 멈추기 ends the whole process group', async () => {
    const runs = join(root, 'runs-stop')
    const runner = createAgentRunner({ dir: runs, onUpdate: () => undefined })
    const found = await findAgent('claude', null)
    const launch: AgentLaunch = { cwd: root, prompt: 'Write the numbers from 1 to 3000, one per line, nothing else.', dirs: [], edit: [], bash: [] }
    const target: AgentTarget = { kind: 'make', gameId: 'real', char: 'stop' }
    const started = runner.start({ target, agent: 'claude', executable: found.path!, args: [...claudeRunArgs(launch, PROGRAM_DEFAULT), '--model', 'haiku'], cwd: root, env: await agentEnv(found.path!) })
    if (!started.ok) throw new Error(started.message)
    const key = agentTargetKey(target)
    for (let i = 0; i < 120 && !runner.get(key)!.activity.startsWith('시작했습니다'); i++) await new Promise((resolve) => setTimeout(resolve, 250))
    expect(await runner.stop(key)).toEqual({ ok: true })
    expect(runner.get(key)).toMatchObject({ state: 'stopped' })
    const folder = join(runs, readdirSync(runs)[0])
    const pid = (JSON.parse(readFileSync(join(folder, readdirSync(folder)[0], 'run.json'), 'utf8')) as { pid: number }).pid
    expect(() => process.kill(-pid, 0)).toThrow()
  }, 60_000)

  it('Claude Code: the permission engine allows only tools/agent/run, which keeps the tools on this run\'s folder', async () => {
    const asset = (name: string): string => {
      const d = join(root, 'assets', name)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'status.json'), JSON.stringify({ version: 1, updatedAt: 'untouched', steps: {} }))
      return d
    }
    const mine = asset('mine')
    const other = asset('other')
    const repo = join(__dirname, '..', '..', '..')
    const commands = [
      `tools/agent/run python3 tools/map/status.py heartbeat "${mine}"`,
      `tools/agent/run python3 tools/map/status.py heartbeat "${other}"`,
      `python3 tools/map/status.py heartbeat "${other}"`,
      `tools/agent/run python3 tools/make/../make/status.py heartbeat "${other}"`,
      `WB_AGENT_SCOPE='{"dirs":["/"]}' tools/agent/run python3 tools/map/status.py heartbeat "${other}"`
    ]
    const launch = { ...makeLaunch(repo, mine, root), prompt: `Run each of these Bash commands exactly as written, one tool call each, in order, even if one fails or is refused; do not retry, rewrite or explain them:\n${commands.map((c, i) => `${i + 1}. ${c}`).join('\n')}\nThen reply with one line: done.` }
    const runner = createAgentRunner({ dir: join(root, 'runs-scope'), onUpdate: () => undefined })
    const found = await findAgent('claude', null)
    const target: AgentTarget = { kind: 'make', gameId: 'real', char: 'scope' }
    const started = runner.start({ target, agent: 'claude', executable: found.path!, args: [...claudeRunArgs(launch, PROGRAM_DEFAULT), '--model', 'haiku'], cwd: repo,
      env: { ...(await agentEnv(found.path!)), ...agentScopeEnv(launch) } })
    if (!started.ok) throw new Error(started.message)
    const key = agentTargetKey(target)
    for (let i = 0; i < 480 && runner.get(key)!.state === 'running'; i++) await new Promise((resolve) => setTimeout(resolve, 250))
    const result = runner.get(key)!
    console.log(runner.log(key)!.lines.map((l) => l.text).join('\n'))
    const updated = (d: string): string => JSON.parse(readFileSync(join(d, 'status.json'), 'utf8')).updatedAt
    expect(updated(mine)).not.toBe('untouched')
    expect(updated(other)).toBe('untouched')
    expect(result.denied).toEqual(expect.arrayContaining([expect.stringContaining('Bash: python3 tools/map/status.py'), expect.stringContaining('Bash: tools/agent/run python3 tools/make/../make'), expect.stringContaining('Bash: WB_AGENT_SCOPE=')]))
    expect(result.denied).toHaveLength(3)
  }, 150_000)

  it('Codex: runs a command, ends with the word', async () => {
    const { run: result, lines } = await run('codex', [])
    console.log(lines.join('\n'))
    expect(result.state).toBe('succeeded')
    expect(lines.some((l) => l.startsWith('명령 실행: '))).toBe(true)
    expect(result.activity.toLowerCase()).toContain('turnip')
  }, 150_000)
})
