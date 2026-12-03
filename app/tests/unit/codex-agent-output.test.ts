import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTargetKey, type AgentId, type AgentTarget } from '../../src/shared/agents'
import { createAgentRunner, OUTPUT_MAX, type AgentRunner } from '../../src/main/agents/runner'

const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'output' }
const key = agentTargetKey(target)
let root: string
let runner: AgentRunner

async function run(body: string, agent: AgentId = 'claude', timeout = 12000): Promise<void> {
  const path = join(root, 'fake-output.mjs')
  writeFileSync(path, body)
  expect(runner.start({ target, agent, executable: process.execPath, args: [path], cwd: root, env: { ...process.env } }).ok).toBe(true)
  await vi.waitFor(() => expect(runner.get(key)?.state).not.toBe('running'), { timeout, interval: 10 })
}

function output(): string {
  const log = runner.log(key)
  if (log === null) throw new Error('missing log')
  return log.outputFile
}

function rapidRows(count: number): string {
  return `
    import { once } from 'node:events';
    for (let i = 0; i < ${count}; i++) {
      const row = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'row ' + i + ' ' + 'x'.repeat(300) }] } }) + '\\n';
      if (!process.stdout.write(row)) await once(process.stdout, 'drain');
    }
  `
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-agent-output-'))
  runner = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined, stopGraceMs: 50 })
})

afterEach(async () => {
  await runner.stopAll('test cleanup')
  rmSync(root, { recursive: true, force: true })
})

describe('independent fake CLI output stress', () => {
  it.each(['claude', 'codex', 'agy'] as const)('reassembles split UTF-8 JSON for %s and ignores junk and truncated JSON', async (agent) => {
    const results = {
      claude: { type: 'result', subtype: 'success', result: '한글 완료' },
      codex: { type: 'item.completed', item: { type: 'agent_message', text: '한글 완료' } },
      agy: { event: 'result', result: { status: 'SUCCESS', response: '한글 완료', denied_actions: [] } }
    }
    const init = agent === 'agy' ? JSON.stringify({ event: 'init', init: { permission_mode: 'request-review' } }) + '\n' : ''
    await run(`
      import { once } from 'node:events';
      const row = Buffer.from(${JSON.stringify(JSON.stringify(results[agent]) + '\n')});
      const split = row.indexOf(Buffer.from('한')) + 1;
      process.stdout.write(${JSON.stringify(init)});
      process.stdout.write('not JSON\\n{"type":\\n');
      process.stdout.write(row.subarray(0, split));
      await new Promise((r) => setTimeout(r, 30));
      process.stdout.write(row.subarray(split));
      process.stdout.write('\\n{"truncated":');
    `, agent)
    expect(runner.get(key)).toMatchObject({ state: 'succeeded' })
    expect(runner.log(key)?.lines.some((l) => l.text.includes('한글 완료'))).toBe(true)
    expect(readFileSync(output(), 'utf8')).toContain('not JSON')
  })

  it('records code-zero termination without any output (current behavior: success)', async () => {
    await run('process.exit(0)')
    expect(runner.get(key)).toMatchObject({ state: 'succeeded', exitCode: 0, reason: null })
    expect(runner.log(key)?.lines.at(-1)?.text).toContain('성공')
  })

  it('cuts a two-megabyte line even when it is never newline-terminated', async () => {
    await run("process.stdout.write('x'.repeat(2 * 1024 * 1024))")
    expect(statSync(output()).size).toBeLessThan(70_000)
    expect(readFileSync(output(), 'utf8')).toContain('줄이 길어 잘랐습니다')
  })

  it('keeps the raw log within its byte cap when the final row contains Korean', async () => {
    await run(`
      import { once } from 'node:events';
      for (let i = 0; i < 159; i++) {
        if (!process.stdout.write('x'.repeat(65535) + '\\n')) await once(process.stdout, 'drain');
      }
      process.stdout.write('한'.repeat(65535) + '\\n');
    `)
    expect(statSync(output()).size).toBeLessThanOrEqual(OUTPUT_MAX)
  })

  it('keeps the activity log within one MiB for an oversized structured event', async () => {
    await run("process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', model: '한'.repeat(400000) }) + '\\n')")
    expect(statSync(join(output(), '..', 'activity.log')).size).toBeLessThanOrEqual(1024 * 1024)
  })

  it('keeps every row in a short burst of JSON output', async () => {
    await run(rapidRows(100))
    expect(runner.get(key)?.state).toBe('succeeded')
    const rows = runner.log(key)?.lines.flatMap((line) => /^에이전트: (row \d+) /.exec(line.text)?.[1] ?? [])
    expect(rows).toEqual(Array.from({ length: 100 }, (_, index) => `row ${index}`))
    expect(readFileSync(output(), 'utf8')).toContain('row 99 ')
  })

  it.runIf(process.env.WORKBENCH_TEST_AGENT_LOAD === '1')('handles 30000 rapid JSON rows with bounded logs', async () => {
    await run(rapidRows(30000), 'claude', 55_000)
    expect(runner.get(key)?.state).toBe('succeeded')
    expect(runner.log(key)?.lines).toHaveLength(500)
    expect(statSync(output()).size).toBeLessThanOrEqual(OUTPUT_MAX + 100)
    expect(statSync(join(output(), '..', 'activity.log')).size).toBeLessThan(1024 * 1024 + 512)
  }, 60_000)
})
