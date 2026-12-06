// 2026-11-15: 설정's model and thinking depth (effort) per agent. Empty leaves every argument list and copied command
// exactly as before; a value goes in the place the CLI's --help gives (Claude Code 2.1.325 --model/--effort, codex exec
// 0.168 -m / -c model_reasoning_effort=…), before Claude Code's variadic --allowedTools; a value that would be a second
// argument is refused. No CLI is run.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, readEffort, readModel } from '../../src/shared/agents'
import type { AgentLaunch } from '../../src/main/agents/launch'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => h.dir }, dialog: {}, shell: {}, ipcMain: { handle: vi.fn() } }))
vi.mock('../../src/main/watch', () => ({ syncWatchers: vi.fn() }))

const launch: AgentLaunch = { cwd: '/repo', prompt: 'RUNBOOK를 읽고 이어서 하세요', dirs: ['/game/art/make/potion'], edit: ['/game/art/make/potion'], bash: ['tools/agent/run python3 tools/make/status.py *'] }
/** The run folders codex's shell commands get even when the user's config drops the environment (Wave 27 D3). */
const SCOPE = ['-c', `shell_environment_policy.set.WB_AGENT_SCOPE=${JSON.stringify(JSON.stringify({ dirs: launch.edit }))}`] as const
type Launch = typeof import('../../src/main/agents/launch')
type Config = typeof import('../../src/main/config')
/** Both modules fresh; the arguments take the choice config reads from the saved settings (config modelChoice). */
async function load(saved?: object): Promise<{ l: Launch; config: Config }> {
  if (saved) writeFileSync(join(h.dir, 'config.json'), JSON.stringify(saved))
  const config = await import('../../src/main/config')
  const l = await import('../../src/main/agents/launch')
  config.loadConfig()
  return { l, config }
}

beforeEach(() => { h.dir = mkdtempSync(join(tmpdir(), 'agent-model-')); vi.resetModules() })
afterEach(() => rmSync(h.dir, { recursive: true, force: true }))

describe('empty model and effort', () => {
  it('leave every argument list and copied command exactly as before (also an older config.json)', async () => {
    const { l, config } = await load({ games: [], agents: { defaultAgent: 'codex', codexPath: '/custom/codex', autoContinue: false } })
    expect(config.agentSettings()).toEqual({ ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex', codexPath: '/custom/codex', autoContinue: false })
    const rules = ['Read', 'Glob', 'Grep', 'Edit(//game/art/make/potion/**)', 'Bash(tools/agent/run python3 tools/make/status.py *)']
    expect(l.claudeRunArgs(launch, config.modelChoice('claude'))).toEqual(['-p', launch.prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk',
      '--append-system-prompt', expect.any(String), '--allowedTools', ...rules, '--add-dir', '/game/art/make/potion'])
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--add-dir', '/game/art/make/potion'])
    expect(l.codexArgs(launch, config.modelChoice('codex'))).toEqual(['exec', '-s', 'workspace-write', '-C', '/repo', '--add-dir', '/game/art/make/potion', launch.prompt])
    expect(l.codexRunArgs(launch, config.modelChoice('codex'))).toEqual(['exec', '--json', '--skip-git-repo-check', ...SCOPE, '-s', 'workspace-write', '-C', '/repo', '--add-dir', '/game/art/make/potion', launch.prompt])
    expect(l.codexCommand(launch, config.modelChoice('codex'))).toBe(`codex exec -s workspace-write -C /repo --add-dir /game/art/make/potion '${launch.prompt}'`)
    expect(l.claudeCommand(launch, config.modelChoice('claude'))).toBe(`cd /repo && claude '${launch.prompt}' --add-dir /game/art/make/potion`)
    expect(l.choiceText(config.modelChoice('claude'))).toBe('')
  })
})

describe('a chosen model and effort', () => {
  it('go in the same place of the run arguments and the copied commands; permissions stay', async () => {
    const { l, config } = await load({ games: [] })
    config.setAgentSettings({ ...config.agentSettings(), claudeModel: '  opus  ', claudeEffort: 'high', codexModel: 'gpt-6.1-sol', codexEffort: 'xhigh' })
    const run = l.claudeRunArgs(launch, config.modelChoice('claude'))
    expect(run.slice(0, 9)).toEqual(['-p', launch.prompt, '--output-format', 'stream-json', '--verbose', '--model', 'opus', '--effort', 'high'])
    expect(run.slice(9, 11)).toEqual(['--permission-mode', 'dontAsk'])
    expect(run.indexOf('--allowedTools')).toBeGreaterThan(run.indexOf('--effort'))
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--model', 'opus', '--effort', 'high', '--add-dir', '/game/art/make/potion'])
    expect(l.codexArgs(launch, config.modelChoice('codex'))).toEqual(['exec', '-m', 'gpt-6.1-sol', '-c', 'model_reasoning_effort="xhigh"', '-s', 'workspace-write', '-C', '/repo', '--add-dir', '/game/art/make/potion', launch.prompt])
    expect(l.codexRunArgs(launch, config.modelChoice('codex')).slice(0, 9)).toEqual(['exec', '--json', '--skip-git-repo-check', ...SCOPE, '-m', 'gpt-6.1-sol', '-c', 'model_reasoning_effort="xhigh"'])
    expect(l.codexCommand(launch, config.modelChoice('codex'))).toContain(`codex exec -m gpt-6.1-sol -c 'model_reasoning_effort="xhigh"' -s workspace-write`)
    expect(l.claudeCommand(launch, config.modelChoice('claude'))).toContain(`claude '${launch.prompt}' --model opus --effort high --add-dir`)
    expect(l.choiceText(config.modelChoice('codex'))).toBe('모델 gpt-6.1-sol · 생각하는 깊이 xhigh')
    // Saved, and read back by a fresh app.
    expect(JSON.parse(readFileSync(join(h.dir, 'config.json'), 'utf8')).agents).toMatchObject({ claudeModel: 'opus', claudeEffort: 'high', codexModel: 'gpt-6.1-sol', codexEffort: 'xhigh' })
    vi.resetModules()
    const again = await load()
    expect(again.l.claudeRunArgs(launch, again.config.modelChoice('claude')).slice(5, 9)).toEqual(['--model', 'opus', '--effort', 'high'])
  })

  it('keeps the selected agy model and effort for app runs and the interactive command', async () => {
    const { config } = await load({ games: [] })
    const { agyProvider } = await import('../../src/main/agents/providers/agy')
    config.setAgentSettings({ ...config.agentSettings(), defaultAgent: 'agy', agyPath: '/custom/agy', agyModel: 'gemini-test', agyEffort: 'xhigh' })
    expect(config.modelChoice('agy')).toEqual({ model: 'gemini-test', effort: 'xhigh' })
    const manual = agyProvider.buildManualCommand({ ...launch, gameDir: '/game' }, config.modelChoice('agy'))
    expect(manual).toContain("agy -i '")
    expect(manual).toContain('--model gemini-test --effort xhigh --settings')
    vi.resetModules()
    const again = await load()
    expect(again.config.agentSettings()).toMatchObject({ defaultAgent: 'agy', agyPath: '/custom/agy', agyModel: 'gemini-test', agyEffort: 'xhigh' })
  })

  it('emptied again, leave no argument', async () => {
    const { l, config } = await load({ games: [], agents: { claudeModel: 'opus', claudeEffort: 'max' } })
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--model', 'opus', '--effort', 'max', '--add-dir', '/game/art/make/potion'])
    config.setAgentSettings({ ...config.agentSettings(), claudeModel: '', claudeEffort: null })
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--add-dir', '/game/art/make/potion'])
  })
})

describe('values that cannot be one argument', () => {
  it('are refused in plain words', () => {
    expect(readModel('  opus ')).toEqual({ model: 'opus' })
    expect(readModel('')).toEqual({ model: null })
    expect(readModel(undefined)).toEqual({ model: null })
    expect(readModel('opus --dangerously-skip-permissions')).toEqual({ problem: '모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.' })
    expect(readModel('opus\nhaiku')).toEqual({ problem: '모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.' })
    expect(readModel('--permission-mode')).toEqual({ problem: '모델 이름은 -로 시작할 수 없습니다.' })
    expect(readEffort('claude', 'high')).toBe('high')
    expect(readEffort('claude', 'ultra')).toBeNull()
    expect(readEffort('codex', 'high"; rm -rf /')).toBeNull()
  })
  it('never reach the arguments, whether sent over IPC or written into config.json by hand', async () => {
    const { l, config } = await load({ games: [], agents: { claudeModel: '-p', codexModel: 'a b', codexEffort: 'turbo' } })
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--add-dir', '/game/art/make/potion'])
    expect(l.codexArgs(launch, config.modelChoice('codex'))[1]).toBe('-s')
    config.setAgentSettings({ ...config.agentSettings(), claudeModel: 'sonnet' })
    config.setAgentSettings({ ...config.agentSettings(), claudeModel: '--model x', claudeEffort: 'ultra' })
    // A refused model keeps the saved one; an effort the CLI does not take is the default.
    expect(config.agentSettings()).toMatchObject({ claudeModel: 'sonnet', claudeEffort: null })
    expect(l.claudeArgs(launch, config.modelChoice('claude'))).toEqual([launch.prompt, '--model', 'sonnet', '--add-dir', '/game/art/make/potion'])
  })
})
