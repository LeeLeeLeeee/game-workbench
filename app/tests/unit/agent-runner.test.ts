// The runner with a fake agent script (tests/unit/fixtures/agents/fake-agent.mjs): never the real claude / codex.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTargetKey, type AgentId, type AgentRunView, type AgentStepProgress, type AgentTarget } from '../../src/shared/agents'
import { createAgentRunner, type AgentRunner, type RunSpec } from '../../src/main/agents/runner'

const FAKE = join(__dirname, 'fixtures', 'agents', 'fake-agent.mjs')
const MAKE: AgentTarget = { kind: 'make', gameId: 'g1', char: 'goblin' }
const OTHER: AgentTarget = { kind: 'animation', gameId: 'g1', asset: 'hero', id: '6f1c2c1e-6c55-4f0e-9d7c-1a2b3c4d5e6f' }

let root = ''
let runner: AgentRunner
let updates: AgentRunView[] = []

const claudeOk = [
  { out: { type: 'system', subtype: 'init', model: 'claude-test', tools: [] } },
  { out: { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 50 } },
  { out: { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 60 } },
  { out: { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'tools/agent/run python3 tools/map/status.py prepare /games/a/art/make/goblin' } }] } } },
  { out: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"next": "01-design"}' }] } } },
  { out: { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/games/a/art/make/goblin/requests/01-design.md' } }] } } },
  { out: { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'internal thoughts' }] } } },
  { out: { type: 'assistant', message: { content: [{ type: 'text', text: '디자인 후보 두 장을 만들었습니다.\n앱에서 고르세요.' }] } } },
  { out: { type: 'rate_limit_event', rate_limit_info: {} } },
  { out: { type: 'result', subtype: 'success', is_error: false, result: '확인 지점에서 멈췄습니다.', permission_denials: [] } }
]

function script(steps: unknown[]): string {
  const file = join(root, `script-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(steps))
  return file
}

function start(steps: unknown[], target: AgentTarget = MAKE, agent: AgentId = 'claude', executable = FAKE, progress?: RunSpec['progress']) {
  return runner.start({ target, agent, executable, args: ['-p', 'prompt'], cwd: root, progress,
    env: { ...process.env, FAKE_AGENT_SCRIPT: script(steps) } })
}

async function ended(target: AgentTarget = MAKE): Promise<AgentRunView> {
  const key = agentTargetKey(target)
  for (let i = 0; i < 200; i++) {
    const run = runner.get(key)
    if (run && run.state !== 'running') return run
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('the fake agent did not end')
}

const activities = (key = agentTargetKey(MAKE)): string[] => runner.log(key)?.lines.map((l) => l.text) ?? []
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-agent-'))
  updates = []
  runner = createAgentRunner({ dir: join(root, 'runs'), onUpdate: (run) => updates.push(run), stopGraceMs: 500 })
})

afterEach(async () => {
  await runner.stopAll('test end')
  rmSync(root, { recursive: true, force: true })
})

describe('agent runner', () => {
  it('ends 멈추기 even when telling the screens that the run ended fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    runner = createAgentRunner({ dir: join(root, 'runs'), stopGraceMs: 500, onUpdate: (run) => { if (run.state !== 'running') throw new Error('창이 없음') } })
    expect(start([{ sleep: 60_000 }])).toMatchObject({ ok: true })
    const stopped = await Promise.race([runner.stop(agentTargetKey(MAKE), '멈춤').then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 5000))])
    expect(stopped).toBe(true)
    expect(runner.running()).toEqual([])
    expect(warn).toHaveBeenCalled()
  })

  it('stores the display stage and estimates it from matching runs that advanced across games', async () => {
    const seed = (n: number, minutes: number, extra: Partial<AgentRunView> = {}) => {
      const target: AgentTarget = { kind: 'make', gameId: `g${n + 1}`, char: 'other' }
      const key = agentTargetKey(target)
      const folder = join(root, 'runs', createHash('sha256').update(key).digest('hex').slice(0, 16), 'past')
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'run.json'), JSON.stringify({
        version: 1, id: 'past', key, target, agent: 'claude', state: 'succeeded', stopping: false,
        startedAt: new Date(0).toISOString(), endedAt: new Date(minutes * 60_000).toISOString(),
        exitCode: 0, activity: '', reason: null, denied: [], advanced: true, stage: '픽셀 그림', assetKind: 'character', ...extra
      }))
    }
    seed(1, 10)
    seed(2, 20)
    seed(3, 80, { assetKind: 'prop' })
    seed(4, 60, { stage: '관절' })
    seed(5, 90, { advanced: false })
    const started = start(claudeOk, MAKE, 'claude', FAKE,
      () => ({ step: '04-touch', at: null, stage: '픽셀 그림', assetKind: 'character' }))
    expect(started).toMatchObject({ ok: true, run: { stage: '픽셀 그림', assetKind: 'character', typicalMinutes: 15 } })
    await ended()
    const reopened = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => {} })
    expect(reopened.get(agentTargetKey(MAKE))).toMatchObject({ stage: '픽셀 그림', assetKind: 'character' })

    const joints = start(claudeOk, MAKE, 'claude', FAKE,
      () => ({ step: '05-joints', at: null, stage: '관절', assetKind: 'character' }))
    expect(joints).toMatchObject({ ok: true, run: { stage: '관절' } })
    if (joints.ok) expect(joints.run.typicalMinutes).toBeUndefined()
    await ended()
  })

  it('runs a Claude Code stream to success and turns its events into readable lines', async () => {
    const started = start(claudeOk)
    expect(started).toMatchObject({ ok: true, run: { state: 'running', agent: 'claude', key: agentTargetKey(MAKE) } })
    const run = await ended()
    expect(run).toMatchObject({ state: 'succeeded', exitCode: 0, reason: null, denied: [], activity: '끝: 확인 지점에서 멈췄습니다.' })
    expect(activities()).toEqual([
      'Claude Code를 시작합니다.',
      '시작했습니다 · claude-test',
      '명령 실행: tools/agent/run python3 tools/map/status.py prepare /games/a/art/make/goblin',
      '파일 읽는 중: /games/a/art/make/goblin/requests/01-design.md',
      '에이전트: 디자인 후보 두 장을 만들었습니다. 앱에서 고르세요.',
      '끝: 확인 지점에서 멈췄습니다.',
      '종료: 성공 (코드 0)'
    ])
    expect(updates[0].state).toBe('running')
    expect(updates.at(-1)?.state).toBe('succeeded')
    expect(updates.filter((u) => u.state === 'running').map((u) => u.activity)).toEqual([
      'Claude Code를 시작합니다.', '시작했습니다 · claude-test', '생각하는 중', '단계 확인', '자료 읽는 중',
      '생각하는 중', '에이전트: 디자인 후보 두 장을 만들었습니다. 앱에서 고르세요.', '끝: 확인 지점에서 멈췄습니다.'
    ])
  })

  it('tracks all stdout movement and throttles updates while the activity stays the same', async () => {
    const key = agentTargetKey(MAKE)
    const repeat = join(root, 'repeat')
    const raw = join(root, 'raw')
    const finish = join(root, 'finish')
    const thinking = claudeOk[1]
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    try {
      start([thinking, { wait: repeat }, thinking, { wait: raw }, { out: 'raw output' }, { wait: finish }, claudeOk[3]])
      const began = new Date(now).toISOString()
      await vi.waitFor(() => expect(updates.at(-1)).toMatchObject({ activity: '생각하는 중', movedAt: began, activityAt: began }))
      const n = updates.length
      now += 15_000
      writeFileSync(repeat, '')
      await vi.waitFor(() => expect(runner.get(key)).toMatchObject({ movedAt: new Date(now).toISOString(), activityAt: began }))
      expect(updates.length).toBe(n)
      now += 15_000
      writeFileSync(raw, '')
      await vi.waitFor(() => expect(updates.at(-1)).toMatchObject({ activity: '생각하는 중', movedAt: new Date(now).toISOString(), activityAt: began }))
      expect(updates.length).toBe(n + 1)
      now += 1000
      writeFileSync(finish, '')
      await ended()
      expect(updates.at(-2)).toMatchObject({ activity: '단계 확인', activityAt: new Date(now).toISOString() })
    } finally {
      clock.mockRestore()
    }
  })

  it('reads Codex JSON events, unwrapping the shell command', async () => {
    start([
      { out: { type: 'thread.started', thread_id: 'x' } },
      { out: { type: 'turn.started' } },
      { out: { type: 'item.completed', item: { id: 'i0', type: 'reasoning', text: '**thinking**' } } },
      { out: { type: 'item.started', item: { id: 'i1', type: 'command_execution', command: "/bin/zsh -lc 'python3 tools/map/status.py prepare '\\''/games/my game/goblin'\\'''", status: 'in_progress' } } },
      { out: { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: "/bin/zsh -lc 'false'", exit_code: 1, status: 'failed' } } },
      { out: { type: 'item.started', item: { id: 'i2', type: 'file_change', changes: [{ path: '/games/a/art/make/goblin/01-design/design-v1.json', kind: 'add' }] } } },
      { out: { type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: '확인 지점입니다.' } } },
      { out: { type: 'item.updated', item: { id: 'i4', type: 'todo_list', items: [] } } },
      { out: { type: 'turn.completed', usage: {} } }
    ], MAKE, 'codex')
    expect(await ended()).toMatchObject({ state: 'succeeded', activity: '끝: 확인 지점입니다.' })
    expect(activities()).toEqual([
      'Codex를 시작합니다.',
      '시작했습니다',
      "명령 실행: python3 tools/map/status.py prepare '/games/my game/goblin'",
      '명령 실패(1): false',
      '파일 고치는 중: /games/a/art/make/goblin/01-design/design-v1.json',
      '에이전트: 확인 지점입니다.',
      '끝: 확인 지점입니다.',
      '종료: 성공 (코드 0)'
    ])
  })

  it.each(['claude', 'codex'] as const)('keeps a structured blocked ending from %s despite exit code 0', async (agent) => {
    const reason = '타일 그림을 편집할 허용 도구가 없습니다.'
    const report = JSON.stringify({ outcome: 'blocked', reason })
    const events = agent === 'claude'
      ? [{ type: 'result', subtype: 'success', result: report }]
      : [{ type: 'item.completed', item: { type: 'agent_message', text: report } }, { type: 'turn.completed' }]
    start(events.map((out) => ({ out })), MAKE, agent)
    expect(await ended()).toMatchObject({ state: 'failed', activity: `막힘: ${reason}`, reason, blockedReason: reason, exitCode: 0 })
    expect(activities().at(-1)).toContain('종료: 막힘')
  })

  it('marks an unavailable Codex MCP tool as blocked at exit if the stage did not move', async () => {
    const reason = 'partrig.edit: tool unavailable'
    const progress = { step: '04-touch', at: null }
    start([
      { out: { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'partrig', tool: 'edit', status: 'failed', error: { message: 'tool unavailable' } } } },
      { out: { type: 'item.completed', item: { type: 'command_execution', command: 'python3 tools/make/tileset_edit.py D --read 3', exit_code: 0 } } },
      { out: { type: 'item.completed', item: { type: 'agent_message', text: '타일 그림을 편집할 허용 도구가 없어 여기서 멈춥니다.' } } },
      { out: { type: 'turn.completed' } }
    ], MAKE, 'codex', FAKE, () => progress)
    expect(await ended()).toMatchObject({ state: 'failed', advanced: false, blockedReason: reason, reason })
    expect(updates.find((update) => update.warning)).toMatchObject({ state: 'running', warning: reason })
    expect(updates.filter((update) => update.state === 'running').every((update) => !update.blockedReason)).toBe(true)
  })

  it('reports the refused MCP approval, not an earlier refused command, when Codex stops (Wave 27 D4)', async () => {
    const reason = 'partrig.anim_read 도구를 쓸 허락을 받지 못해 멈췄습니다.'
    const progress = { step: '04-touch', at: null }
    start([
      { out: { type: 'item.completed', item: { type: 'command_execution', command: 'tools/agent/run python3 tools/animate/clip.py start /a', exit_code: 2,
        aggregated_output: 'tools/agent/run: WB_AGENT_SCOPE 없음' } } },
      { out: { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'partrig', tool: 'anim_read', status: 'failed',
        error: { message: 'MCP tool call requires approval, but approval policy is never' } } } },
      { out: { type: 'turn.completed' } }
    ], MAKE, 'codex', FAKE, () => progress)
    expect(await ended()).toMatchObject({ state: 'failed', advanced: false, blockedReason: reason, reason })
  })

  it('keeps a refusal after the stage finished as a warning in a successful run', async () => {
    const reason = 'tools/agent/run: 도구를 실행할 수 없습니다.'
    const gate = join(root, 'proceed')
    let progress = { step: '04-touch', at: null as string | null }
    const key = agentTargetKey(MAKE)
    runner.start({ target: MAKE, agent: 'codex', executable: FAKE, args: [], cwd: root, progress: () => progress,
      env: { ...process.env, FAKE_AGENT_SCRIPT: script([
        { wait: gate },
        { out: { type: 'item.completed', item: { type: 'command_execution', command: 'paint', exit_code: 126, aggregated_output: reason } } },
        { out: { type: 'turn.completed' } }
      ]) } })
    progress = { step: '04-touch', at: new Date().toISOString() }
    writeFileSync(gate, '')
    expect(await ended()).toMatchObject({ state: 'succeeded', warning: '도구를 실행할 수 없습니다.' })
    expect(runner.get(key)?.blockedReason).toBeUndefined()
    expect(activities()).toContain('명령 실패(126): paint')
    expect(createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined }).get(key)?.warning)
      .toBe('도구를 실행할 수 없습니다.')
  })

  it.each([
    { state: 'failed', reason: '무기 길이가 아이콘보다 깁니다.' },
    { state: 'succeeded', reason: null }
  ] as const)('keeps the recorded $state result when a later tool is refused', async ({ state, reason }) => {
    const gate = join(root, 'recorded')
    const command = 'tools/agent/run ls -la'
    const progress: AgentStepProgress = { step: '06-poses', at: null }
    start([
      { wait: gate },
      { out: { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'late', name: 'Bash', input: { command } }] } } },
      { out: { type: 'result', subtype: 'success', result: `Unable to run ${command}`,
        permission_denials: [{ tool_use_id: 'late', tool_name: 'Bash', tool_input: { command } }] } }
    ], MAKE, 'claude', FAKE, () => ({ ...progress }))
    progress.result = { at: new Date().toISOString(), state, reason }
    writeFileSync(gate, '')

    const run = await ended()
    expect(run).toMatchObject({ state, reason, denied: [] })
    expect(run.warning).toBeUndefined()
    expect(run.blockedReason).toBeUndefined()
    expect(run.activity).not.toContain(command)
    expect(activities()).toContain(`권한 없음: Bash: ${command}`)
  })

  it('keeps an MCP result error as a warning even when no stage advanced', async () => {
    const message = 'base_sha256 does not match: call rig_read first'
    start([
      { out: { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'partrig', tool: 'edit', status: 'failed', error: { message } } } },
      { out: { type: 'turn.completed' } }
    ], MAKE, 'codex')
    expect(await ended()).toMatchObject({ state: 'succeeded', warning: `partrig.edit: ${message}` })
    expect(runner.get(agentTargetKey(MAKE))?.blockedReason).toBeUndefined()
  })

  const agyInit = { out: { event: 'init', init: { permission_mode: 'request-review', model: 'gemini-test' } } }
  const agyResult = (denied_actions: { action: string }[] = []) =>
    ({ out: { event: 'result', result: { status: 'SUCCESS', response: '완료했습니다.', denied_actions } } })

  it('reads agy command and MCP progress and ends with its result', async () => {
    start([
      agyInit,
      { out: { event: 'step_update', step_update: { step_type: 'tool', tool_name: 'run_command', state: 'ACTIVE',
        tool_info: { parameters: { CommandLine: 'tools/agent/run python3 tools/map/status.py prepare /asset' } } } } },
      { out: { event: 'step_update', step_update: { step_type: 'tool', tool_name: 'mcp_tool', state: 'ACTIVE',
        tool_info: { parameters: { ServerName: 'partrig', ToolName: 'anim_read' } } } } },
      agyResult()
    ], MAKE, 'agy')
    expect(await ended()).toMatchObject({ state: 'succeeded', exitCode: 0, activity: '끝: 완료했습니다.' })
    expect(updates.map((u) => u.activity)).toContain('단계 확인')
    expect(activities()).toEqual(expect.arrayContaining([
      '시작했습니다 · gemini-test',
      '명령 실행: tools/agent/run python3 tools/map/status.py prepare /asset',
      '도구 사용: partrig/anim_read'
    ]))
  })

  it.each([
    ['tools/agent/run bash tools/map/gen.sh /asset', '그림 AI에 요청하는 중'],
    ['tools/agent/run python3 tools/map/pixel.py /asset', '그림을 칸에 맞추는 중'],
    ['echo done', '명령 실행 중']
  ])('summarizes %s on screen and keeps the command in the log', async (command, activity) => {
    start([
      { out: { type: 'item.started', item: { type: 'command_execution', command } } },
      { out: { type: 'turn.completed' } }
    ], MAKE, 'codex')
    await ended()
    expect(updates.map((u) => u.activity)).toContain(activity)
    expect(activities()).toContain(`명령 실행: ${command}`)
  })

  it.each([
    { steps: [agyInit, agyResult([{ action: 'write_file' }])], denied: ['write_file'],
      reason: 'agy가 허용되지 않은 일(write_file)을 하려다 멈췄습니다.' },
    { steps: [agyInit], denied: [], reason: 'agy의 실행 결과 줄을 받지 못했습니다.' }
  ])('fails agy despite exit code zero when $reason', async ({ steps, denied, reason }) => {
    start(steps, MAKE, 'agy')
    expect(await ended()).toMatchObject({ state: 'failed', exitCode: 0, denied, reason })
  })

  it('stops agy on the wrong permission mode before it can return a result', async () => {
    start([
      { out: { event: 'init', init: { permission_mode: 'always-allow' } } },
      { wait: join(root, 'never') },
      agyResult()
    ], MAKE, 'agy')
    expect(await ended()).toMatchObject({ state: 'failed', reason: 'agy 실행의 권한 모드가 request-review인지 확인할 수 없어 멈췄습니다.' })
  })

  it('ignores lines it does not understand and fails with the last stderr line', async () => {
    start([{ out: 'not json at all' }, { out: { type: 'brand_new_event', x: 1 } }, { out: [1, 2] }, { err: 'Error: credit exhausted' }, { exit: 3 }])
    const run = await ended()
    expect(run).toMatchObject({ state: 'failed', exitCode: 3, reason: 'Error: credit exhausted', activity: 'Claude Code를 시작합니다.' })
    const output = readFileSync(runner.log(agentTargetKey(MAKE))!.outputFile, 'utf8')
    expect(output).toContain('not json at all')
    expect(output).toContain('[stderr] Error: credit exhausted')
  })

  it('fails with the agent\'s own error (Claude result, Codex turn.failed)', async () => {
    start([{ out: { type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' } }, { exit: 1 }])
    expect(await ended()).toMatchObject({ state: 'failed', exitCode: 1, reason: 'Not logged in · Please run /login' })
    start([{ out: { type: 'error', message: 'model not supported' } }, { out: { type: 'turn.failed', error: { message: 'The model is not supported.' } } }, { exit: 1 }], OTHER, 'codex')
    expect(await ended(OTHER)).toMatchObject({ state: 'failed', reason: 'The model is not supported.' })
  })

  it('lists permission refusals once, from the tool result and the final result', async () => {
    start([
      { out: { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'd1', name: 'Bash', input: { command: 'rm -rf /tmp/x' } }] } } },
      { out: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'd1', is_error: true, content: "Permission to use Bash has been denied because Claude Code is running in don't ask mode." }] } } },
      { out: { type: 'result', subtype: 'success', is_error: false, result: '권한이 없어 멈췄습니다.', permission_denials: [
        { tool_name: 'Bash', tool_use_id: 'd1', tool_input: { command: 'rm -rf /tmp/x' } },
        { tool_name: 'Edit', tool_use_id: 'd2', tool_input: { file_path: '/repo/tools/map/status.py' } }
      ] } }
    ])
    const run = await ended()
    expect(run.denied).toEqual(['Bash: rm -rf /tmp/x', 'Edit: …/tools/map/status.py'])
    expect(activities()).toContain('권한 없음: Bash: rm -rf /tmp/x')
    expect(run).toMatchObject({ state: 'failed', blockedReason: '허용되지 않은 도구입니다. Edit: …/tools/map/status.py' })
  })

  it('refuses a second run of the same target and runs different targets side by side', async () => {
    const gate = join(root, 'go')
    expect(start([{ wait: gate }]).ok).toBe(true)
    expect(start(claudeOk)).toEqual({ ok: false, message: '이 작업은 이미 에이전트가 실행 중입니다. 끝나거나 멈춘 뒤 다시 실행하세요.' })
    expect(start([{ wait: gate }], OTHER, 'codex').ok).toBe(true)
    expect(runner.running().map((r) => r.key).sort()).toEqual([agentTargetKey(MAKE), agentTargetKey(OTHER)].sort())
    writeFileSync(gate, '')
    expect((await ended()).state).toBe('succeeded')
    expect((await ended(OTHER)).state).toBe('succeeded')
    expect(start(claudeOk).ok).toBe(true)
    await ended()
  })

  it('stops the whole process group, including what the agent started', async () => {
    const pidFile = join(root, 'child.pid')
    start([{ out: { type: 'system', subtype: 'init', model: 'm' } }, { child: pidFile }, { wait: join(root, 'never') }])
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await new Promise((resolve) => setTimeout(resolve, 25))
    const grandchild = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(grandchild)).toBe(true)
    expect(await runner.stop(agentTargetKey(MAKE))).toEqual({ ok: true })
    const run = runner.get(agentTargetKey(MAKE))!
    expect(run).toMatchObject({ state: 'stopped', reason: '사용자가 멈췄습니다.', stopping: false })
    expect(updates.some((u) => u.stopping)).toBe(true)
    for (let i = 0; i < 40 && alive(grandchild); i++) await new Promise((resolve) => setTimeout(resolve, 25))
    expect(alive(grandchild)).toBe(false)
    expect(await runner.stop(agentTargetKey(MAKE))).toEqual({ ok: false, message: '실행 중인 에이전트가 없습니다.' })
  })

  it.skipIf(process.platform === 'win32')('reaps a fake agent and its child when the test host is killed', async () => {
    const argsFile = join(root, 'agent.json')
    const pidFile = join(root, 'child.pid')
    const host = spawn(process.execPath, ['--input-type=module', '-e', `
      import { spawn } from 'node:child_process'
      const agent = spawn(process.execPath, [process.argv[1]], { detached: true, stdio: 'ignore' })
      agent.on('exit', (code) => { process.exitCode = code })
    `, FAKE], {
      stdio: 'ignore',
      env: { ...process.env, FAKE_AGENT_ARGS: argsFile, FAKE_AGENT_SCRIPT: script([{ child: pidFile }, { wait: join(root, 'never') }]) }
    })
    try {
      await expect.poll(() => existsSync(pidFile)).toBe(true)
      const { pid } = JSON.parse(readFileSync(argsFile, 'utf8')) as { pid: number }
      const child = Number(readFileSync(pidFile, 'utf8'))
      expect(alive(pid) && alive(child)).toBe(true)
      expect(host.kill('SIGKILL')).toBe(true)
      await expect.poll(() => alive(pid) || alive(child)).toBe(false)
    } finally {
      host.kill('SIGKILL')
      if (existsSync(argsFile)) {
        const { pid } = JSON.parse(readFileSync(argsFile, 'utf8')) as { pid: number }
        try {
          process.kill(-pid, 'SIGKILL')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
        }
      }
    }
  })

  it('reports a missing executable as a failed run', async () => {
    expect(start(claudeOk, MAKE, 'claude', join(root, 'no-such-claude')).ok).toBe(true)
    const run = await ended()
    expect(run.state).toBe('failed')
    expect(run.reason).toContain('ENOENT')
  })

  it('keeps the last result for a new app session and closes a run the app lost', async () => {
    start(claudeOk)
    await ended()
    const next = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined })
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'succeeded', exitCode: 0, activity: '끝: 확인 지점에서 멈췄습니다.' })
    expect(next.log(agentTargetKey(MAKE))?.lines.at(-1)?.text).toBe('종료: 성공 (코드 0)')
    expect(next.get(agentTargetKey(OTHER))).toBeNull()

    // A record still running (the app quit without stopping it) is shown as an unknown end, not as running.
    const folder = join(root, 'runs', readdirSync(join(root, 'runs'))[0])
    const runFile = join(folder, readdirSync(folder)[0], 'run.json')
    writeFileSync(runFile, JSON.stringify({ ...JSON.parse(readFileSync(runFile, 'utf8')), state: 'running', endedAt: null }))
    const third = createAgentRunner({ dir: join(root, 'runs'), onUpdate: () => undefined })
    expect(third.get(agentTargetKey(MAKE))).toMatchObject({ state: 'failed', reason: '앱이 종료되어 실행 결과를 확인하지 못했습니다.' })
  })

  // T7 re-review P3-1 (also at f98c355): a run from an earlier app session, seen alive, ends; its end is told once.
  it('tells the screens when a run from an earlier session is found ended', async () => {
    start(claudeOk)
    await ended()
    const sleeper = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
    const pid = sleeper.pid!
    const pidStart = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim()
    const folder = join(root, 'runs', readdirSync(join(root, 'runs'))[0])
    const runFile = join(folder, readdirSync(folder)[0], 'run.json')
    writeFileSync(runFile, JSON.stringify({ ...JSON.parse(readFileSync(runFile, 'utf8')), state: 'running', endedAt: null, pid, pidStart }))
    const told: AgentRunView[] = []
    const next = createAgentRunner({ dir: join(root, 'runs'), onUpdate: (run) => told.push(run) })
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'running' })
    expect(told).toEqual([])
    process.kill(-pid, 'SIGKILL')
    for (let i = 0; i < 40 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 25))
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'failed' })
    expect(told).toEqual([expect.objectContaining({ key: agentTargetKey(MAKE), state: 'failed' })])
    next.get(agentTargetKey(MAKE))
    expect(told).toHaveLength(1)
  })

  // T7 final P3-2: a run from an earlier session is stopped while the screens keep reading it: its end is told once.
  it('tells one end when a run from an earlier session is stopped while it is read', async () => {
    start(claudeOk)
    await ended()
    // Ignores SIGTERM, so it ends at the SIGKILL after the grace, while the reads below go on.
    const sleeper = spawn('sh', ['-c', 'trap "" TERM; echo ready; sleep 30'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const pid = sleeper.pid!
    await once(sleeper.stdout, 'data')
    const pidStart = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim()
    const folder = join(root, 'runs', readdirSync(join(root, 'runs'))[0])
    const runFile = join(folder, readdirSync(folder)[0], 'run.json')
    writeFileSync(runFile, JSON.stringify({ ...JSON.parse(readFileSync(runFile, 'utf8')), state: 'running', endedAt: null, pid, pidStart }))
    const told: AgentRunView[] = []
    const next = createAgentRunner({ dir: join(root, 'runs'), onUpdate: (run) => told.push(run), stopGraceMs: 200 })
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'running' })
    let done = false
    const stopping = next.stop(agentTargetKey(MAKE)).finally(() => { done = true })
    while (!done) {
      next.get(agentTargetKey(MAKE))
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
    expect(await stopping).toEqual({ ok: true })
    expect(told.filter((run) => run.state !== 'running').map((run) => run.state)).toEqual(['stopped'])
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'stopped' })
  })

  // T7 last P3: a second 멈추기 while the first one still ends the run from an earlier session: its end is told once.
  it('tells one end when a run from an earlier session is stopped twice at once', async () => {
    start(claudeOk)
    await ended()
    const sleeper = spawn('sh', ['-c', 'trap "" TERM; echo ready; sleep 30'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const pid = sleeper.pid!
    await once(sleeper.stdout, 'data')
    const pidStart = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim()
    const folder = join(root, 'runs', readdirSync(join(root, 'runs'))[0])
    const runFile = join(folder, readdirSync(folder)[0], 'run.json')
    writeFileSync(runFile, JSON.stringify({ ...JSON.parse(readFileSync(runFile, 'utf8')), state: 'running', endedAt: null, pid, pidStart }))
    const told: AgentRunView[] = []
    const next = createAgentRunner({ dir: join(root, 'runs'), onUpdate: (run) => told.push(run), stopGraceMs: 200 })
    expect(next.get(agentTargetKey(MAKE))).toMatchObject({ state: 'running' })
    const first = next.stop(agentTargetKey(MAKE))
    const second = next.stop(agentTargetKey(MAKE))
    expect(await first).toEqual({ ok: true })
    expect(await second).toEqual({ ok: true })
    expect(told.filter((run) => run.state !== 'running').map((run) => run.state)).toEqual(['stopped'])
  })

  it('caps a very long output line', async () => {
    start([{ out: 'x'.repeat(100_000) }, { out: { type: 'result', subtype: 'success', result: 'ok' } }])
    await ended()
    const output = readFileSync(runner.log(agentTargetKey(MAKE))!.outputFile, 'utf8')
    expect(output.length).toBeLessThan(70_000)
    expect(output).toContain('[줄이 길어 잘랐습니다]')
  })
})
