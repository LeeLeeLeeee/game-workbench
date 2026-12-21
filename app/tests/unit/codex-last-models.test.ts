import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readModel } from '../../src/shared/agents'
import type { AgentLaunch } from '../../src/main/agents/launch'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => h.dir }, dialog: {}, shell: {}, ipcMain: { handle: vi.fn() } }))
vi.mock('../../src/main/watch', () => ({ syncWatchers: vi.fn() }))

const launch: AgentLaunch = { cwd: '/repo', prompt: 'RUNBOOK를 읽고 이어서 하세요', dirs: ['/game/art/make/potion'], edit: ['/game/art/make/potion'], bash: ['tools/agent/run python3 tools/map/status.py *'] }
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

describe('last: model configuration boundaries', () => {
  it.each(['--dangerously-skip-permissions', 'ok --dangerously-skip-permissions', 'a\tb', 'a\nb', 'a\u00a0b', 'a\u2003b'])('rejects a second argument or leading option %j', (text) => {
    expect(readModel(text)).toHaveProperty('problem')
  })
  it.each(['a=b', 'a"b', "a'b", 'a\\b', 'x'.repeat(10000)])('keeps a special model in exactly one argument (case %#)', async (model) => {
    const { l, config } = await load({ games: [], agents: { claudeModel: model, codexModel: model, claudeEffort: 'high', codexEffort: 'high' } })
    const split = (command: string): string[] => JSON.parse(execFileSync('python3', ['-c', 'import json,shlex,sys; print(json.dumps(shlex.split(sys.stdin.read())))'], { timeout: 30_000, killSignal: 'SIGKILL', input: command, encoding: 'utf8' })) as string[]
    expect(split(l.codexCommand(launch, config.modelChoice('codex')))).toEqual(['codex', ...l.codexArgs(launch, config.modelChoice('codex'))])
    expect(split(l.claudeCommand(launch, config.modelChoice('claude'))).slice(3)).toEqual(['claude', ...l.claudeArgs(launch, config.modelChoice('claude'))])
    const codex = l.codexRunArgs(launch, config.modelChoice('codex'))
    expect(codex[codex.indexOf('-m') + 1]).toBe(model)
    expect(codex[codex.lastIndexOf('-c') + 1]).toBe('model_reasoning_effort="high"')
    expect(codex[codex.indexOf('-s') + 1]).toBe('workspace-write')
    expect(codex.lastIndexOf('-c')).toBeLessThan(codex.indexOf('-s'))
    const run = l.claudeRunArgs(launch, config.modelChoice('claude'))
    expect(run[run.indexOf('--model') + 1]).toBe(model)
    expect(run[run.indexOf('--effort') + 1]).toBe('high')
    expect(run[run.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    expect(run.indexOf('--model')).toBeLessThan(run.indexOf('--permission-mode'))
    expect(run.indexOf('--permission-mode')).toBeLessThan(run.indexOf('--allowedTools'))
  })
  it.each(['high"', 'high\\', 'ultra', '=high', 42, {}])('discards a directly saved invalid effort %j before making TOML', async (effort) => {
    const { l, config } = await load({ games: [], agents: { codexEffort: effort, claudeEffort: effort } })
    expect(l.codexRunArgs(launch, config.modelChoice('codex')).filter((arg) => arg.startsWith('model_reasoning_effort'))).toEqual([])
    expect(l.claudeRunArgs(launch, config.modelChoice('claude'))).not.toContain('--effort')
  })
  it('loads an old configuration without model settings', async () => {
    const { l, config } = await load({ games: [], agents: { autoContinue: false } })
    expect(l.codexRunArgs(launch, config.modelChoice('codex'))).not.toContain('-m')
    expect(l.claudeRunArgs(launch, config.modelChoice('claude'))).not.toContain('--model')
  })
  it('rejects NUL before it can reach Node spawn', () => {
    expect(readModel('gpt\u0000model')).toHaveProperty('problem')
  })
  it('does not abort application config loading on a non-string model in config.json', async () => {
    await expect(load({ games: [], agents: { codexModel: 42 } })).resolves.toHaveProperty('config')
  })
})
