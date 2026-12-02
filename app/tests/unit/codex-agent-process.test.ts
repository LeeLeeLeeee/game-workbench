// Independent adversarial checks. Every child is Node running a temporary fake CLI.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTargetKey, type AgentRunLog, type AgentRunView, type AgentStartResult, type AgentTarget } from '../../src/shared/agents'
import { createAgentRunner, type AgentRunner, type RunSpec } from '../../src/main/agents/runner'
import { locateAgent } from '../../src/main/agents/executable'

const target: AgentTarget = { kind: 'make', gameId: '한글 게임', char: 'hero' }
const key = agentTargetKey(target)
let root: string
let runner: AgentRunner
let runners: AgentRunner[]
let descendants: number[]
let serial: number

function fake(body: string): string {
  const path = join(root, `fake-${serial++}.mjs`)
  writeFileSync(path, body)
  return path
}

function spec(body: string, other: AgentTarget = target): RunSpec {
  return { target: other, agent: 'claude', executable: process.execPath, args: [fake(body)], cwd: root, env: { ...process.env } }
}

async function ended(current = runner): Promise<AgentRunView> {
  await vi.waitFor(() => expect(current.get(key)?.state).not.toBe('running'), { timeout: 4000, interval: 10 })
  const run = current.get(key)
  if (run === null) throw new Error('missing run')
  return run
}

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true } catch { return false }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-agent-process-'))
  serial = 0
  descendants = []
  runner = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined, stopGraceMs: 60 })
  runners = [runner]
})

afterEach(async () => {
  await Promise.all(runners.map((r) => r.stopAll('test cleanup')))
  for (const pid of descendants) {
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
  rmSync(root, { recursive: true, force: true })
})

describe('independent fake CLI process lifecycle', () => {
  it('atomically rejects simultaneous starts of the same target and permits a different target', async () => {
    const first = spec('setInterval(() => {}, 1000)')
    const results = await Promise.all([0, 1].map(() => Promise.resolve().then(() => runner.start(first))))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const other: AgentTarget = { ...target, char: 'other' }
    expect(runner.start(spec('setInterval(() => {}, 1000)', other)).ok).toBe(true)
    expect(runner.running()).toHaveLength(2)
  })

  it('kills a SIGTERM-ignoring parent, then allows an immediate restart and rejects a stale stop', async () => {
    const ready = join(root, 'ready')
    runner.start(spec(`import { writeFileSync } from 'node:fs'; process.on('SIGTERM', () => {}); writeFileSync(${JSON.stringify(ready)}, 'ready'); setInterval(() => {}, 1000)`))
    await vi.waitFor(() => expect(existsSync(ready)).toBe(true))
    expect(await runner.stop(key)).toEqual({ ok: true })
    expect(runner.get(key)).toMatchObject({ state: 'stopped', stopping: false })
    expect(runner.start(spec('process.exit(0)')).ok).toBe(true)
    expect((await ended()).state).toBe('succeeded')
    expect(await runner.stop(key)).toMatchObject({ ok: false })
  })

  it('does not report stopped while a SIGTERM-ignoring grandchild with closed pipes survives', async () => {
    const ready = join(root, 'grandchild.pid')
    const heartbeat = join(root, 'grandchild.heartbeat')
    const grandchild = fake(`import { appendFileSync, writeFileSync } from 'node:fs'; process.on('SIGTERM', () => {}); writeFileSync(${JSON.stringify(heartbeat)}, '.'); writeFileSync(${JSON.stringify(ready)}, String(process.pid)); setInterval(() => appendFileSync(${JSON.stringify(heartbeat)}, '.'), 20)`)
    runner.start(spec(`import { spawn } from 'node:child_process'; spawn(process.execPath, [${JSON.stringify(grandchild)}], { stdio: 'ignore' }); setInterval(() => {}, 1000)`))
    await vi.waitFor(() => expect(existsSync(ready)).toBe(true))
    const pid = Number(readFileSync(ready, 'utf8'))
    descendants.push(pid)
    expect(alive(pid)).toBe(true)
    expect(await runner.stop(key)).toEqual({ ok: true })
    const ticks = readFileSync(heartbeat, 'utf8').length
    // The grace timer must still kill descendants after the parent closes its pipes.
    await new Promise((resolve) => setTimeout(resolve, 180))
    expect(readFileSync(heartbeat, 'utf8').length, 'the grandchild keeps writing after stop resolved').toBe(ticks)
    expect(alive(pid), 'stop resolved but the grandchild is still executing').toBe(false)
  })

  it.each([0, 23])('waits for orphan cleanup after natural exit %i and preserves the final output', async (code) => {
    const ready = join(root, 'orphan.pid')
    const orphan = fake(`
      import { writeFileSync } from 'node:fs'
      process.on('SIGTERM', () => {})
      writeFileSync(${JSON.stringify(ready)}, String(process.pid))
      setInterval(() => {}, 1000)
    `)
    const dir = join(root, 'runs')
    const next = spec('process.exitCode = 0')
    let completion: { run: AgentRunView; orphanAlive: boolean; persisted: AgentRunView | null; log: AgentRunLog | null } | undefined
    let restart: AgentStartResult | undefined
    const natural = createAgentRunner({
      dir,
      stopGraceMs: 60,
      onUpdate: (run) => {
        if (run.state === 'running' || completion) return
        const pid = Number(readFileSync(ready, 'utf8'))
        descendants.push(pid)
        const orphanAlive = alive(pid)
        const reopened = createAgentRunner({ dir, onUpdate: () => undefined })
        completion = { run, orphanAlive, persisted: reopened.get(key), log: reopened.log(key) }
        restart = natural.start(next)
      }
    })
    runners.push(natural)
    const output = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: '종료 직전 출력' }] } })
    expect(natural.start(spec(`
      import { spawn } from 'node:child_process'
      import { existsSync } from 'node:fs'
      spawn(process.execPath, [${JSON.stringify(orphan)}], { stdio: 'ignore' }).unref()
      while (!existsSync(${JSON.stringify(ready)})) await new Promise((resolve) => setTimeout(resolve, 10))
      console.log(${JSON.stringify(output)})
      process.exitCode = ${code}
    `)).ok).toBe(true)
    await vi.waitFor(() => expect(completion).toBeDefined(), { timeout: 4000, interval: 10 })
    const { run, orphanAlive, persisted, log } = completion!
    expect(orphanAlive, 'the orphan was still alive in the completion callback').toBe(false)
    expect(run).toMatchObject({
      state: code === 0 ? 'succeeded' : 'failed',
      exitCode: code,
      reason: code === 0 ? null : expect.stringContaining('종료 코드 23')
    })
    expect(persisted).toMatchObject({ state: run.state, exitCode: code, reason: run.reason })
    expect(log?.lines.some((line) => line.text.includes('종료 직전 출력'))).toBe(true)
    expect(readFileSync(log!.outputFile, 'utf8')).toContain(output)
    expect(restart?.ok, 'the same target must be startable in the completion callback').toBe(true)
    expect((await ended(natural)).state).toBe('succeeded')
  })

  it('does not allow another run while an orphan from the previous runner is still alive', async () => {
    const ready = join(root, 'old.pid')
    runner.start(spec(`import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(ready)}, String(process.pid)); setInterval(() => {}, 1000)`))
    await vi.waitFor(() => expect(existsSync(ready)).toBe(true))
    const pid = Number(readFileSync(ready, 'utf8'))
    const reopened = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined, stopGraceMs: 60 })
    runners.push(reopened)
    reopened.get(key) // Simulate the new app reading the old running record.
    expect(alive(pid)).toBe(true)
    expect(reopened.start(spec('setInterval(() => {}, 1000)')).ok, 'a detached process remains live in the old process group').toBe(false)
  })

  it.each([
    ['nonzero without stderr', 'process.exit(23)', '종료 코드 23'],
    ['nonzero with useful stderr', "process.stderr.write('인증 만료: 다시 로그인하세요\\n'); process.exitCode = 9", '인증 만료'],
    ['signal termination', "process.kill(process.pid, 'SIGTERM')", 'SIGTERM']
  ])('explains %s', async (_name, body, message) => {
    runner.start(spec(body))
    expect(await ended()).toMatchObject({ state: 'failed', reason: expect.stringContaining(message) })
  })

  it.each(['ENOENT', 'EACCES'])('reports executable failure %s rather than hanging', async (code) => {
    const path = join(root, 'not-executable')
    if (code === 'EACCES') {
      writeFileSync(path, '#!/bin/sh\nexit 0\n')
      chmodSync(path, 0o600)
    }
    runner.start({ ...spec(''), executable: path, args: [] })
    expect(await ended()).toMatchObject({ state: 'failed', reason: expect.stringContaining(code) })
  })

  it('explains missing execute permission instead of saying the existing executable is absent', () => {
    const path = join(root, 'fake-cli-without-permission')
    writeFileSync(path, '#!/usr/bin/env node\n')
    chmodSync(path, 0o600)
    const found = locateAgent('claude', path, { env: '', shell: null, home: root })
    expect(existsSync(path)).toBe(true)
    expect(found.path).toBeNull()
    expect(found.problem).toMatch(/권한|실행할 수/)
  })
})
