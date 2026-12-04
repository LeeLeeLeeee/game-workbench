import { describe, expect, it } from 'vitest'
import { createLineReader } from '../../src/main/agents/activity'

describe('animation activity', () => {
  const read = createLineReader('codex')
  const command = (command: string) => read(JSON.stringify({ type: 'item.started', item: { type: 'command_execution', command } }))

  it.each([
    ['look', '다른 모델에게 그림 보이는 중'], ['review', '검사하고 검토 글 쓰는 중'],
    ['rigplan', '동작 계획 세우는 중'], ['rigbuild', '부위로 프레임 만드는 중'],
    ['rigwhere', '부위 위치 확인하는 중'], ['rigoutline', '외곽선 정리하는 중'],
    ['import', '프레임 가져오는 중'], ['patch-frames', '프레임 고치는 중'],
    ['pose', '자세 잡는 중'], ['gait', '자세 잡는 중'], ['hold', '자세 잡는 중'], ['hand', '자세 잡는 중'], ['guide', '자세 잡는 중'],
    ['start', '작업 준비하는 중'], ['fail', '막힌 이유 적는 중']
  ])('shows the activity for clip.py %s and logs the command', (subcommand, activity) => {
    const call = `python3 tools/animate/clip.py ${subcommand} /tmp/request`
    expect(command(call)).toEqual([{ activity, log: `명령 실행: ${call}` }])
    const wrapped = `tools/agent/run ${call}`
    expect(command(`/bin/zsh -lc '${wrapped}'`)).toEqual([{ activity, log: `명령 실행: ${wrapped}` }])
  })

  it('logs heartbeat without changing the activity', () => {
    const call = 'tools/agent/run python3 tools/animate/clip.py heartbeat /tmp/request'
    expect(command(call)).toEqual([{ log: `명령 실행: ${call}` }])
  })

  it.each([
    ['anim_read', '프레임 살펴보는 중'], ['anim_render', '프레임 살펴보는 중'], ['anim_pixels', '프레임 살펴보는 중'],
    ['anim_patch', '프레임 손질하는 중'], ['anim_shift', '프레임 손질하는 중'],
    ['anim_copy', '프레임 손질하는 중'], ['anim_undo', '프레임 손질하는 중'], ['anim_timing', '컷 시간 맞추는 중']
  ])('shows the same activity for %s across providers, with the original tool name in the log', (tool, activity) => {
    const claude = createLineReader('claude')
    const name = `mcp__partrig__${tool}`
    expect(claude(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name }] } })))
      .toEqual([{ activity, log: `도구 사용: ${name}` }])
    expect(read(JSON.stringify({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'partrig', tool } })))
      .toEqual([{ activity, log: `도구 사용: partrig.${tool}` }])
    const agy = createLineReader('agy')
    agy(JSON.stringify({ event: 'init', init: { permission_mode: 'request-review' } }))
    expect(agy(JSON.stringify({
      event: 'step_update',
      step_update: { step_type: 'tool', state: 'ACTIVE', tool_info: { parameters: { ServerName: 'partrig', ToolName: tool } } }
    }))).toEqual([{ activity, log: `도구 사용: partrig/${tool}` }])
  })
})

describe('MCP calls the program refused (Wave 27 D4)', () => {
  it('makes a call that needed approval the block candidate, in words and with the tool name', () => {
    const read = createLineReader('codex')
    const reason = 'partrig.anim_read 도구를 쓸 허락을 받지 못해 멈췄습니다.'
    expect(read(JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'partrig', tool: 'anim_read', status: 'failed',
      error: { message: 'user cancelled MCP tool call: MCP tool call requires approval, but approval policy is never' } } })))
      .toEqual([{ activity: `주의: ${reason}`, warning: reason, blockCandidate: reason }])
  })
})

describe('tool preparation and maker activity', () => {
  it.each([
    ['ToolSearch', {}, '도구 준비하는 중', '도구 사용: ToolSearch'],
    ['Skill', { skill: 'clear-writing' }, '글 다듬는 중', '스킬 실행: clear-writing'],
    ['Skill', { skill: 'imagegen' }, '지침 확인하는 중', '스킬 실행: imagegen']
  ])('shows a short activity for %s and keeps the detailed log', (name, input, activity, log) => {
    const read = createLineReader('claude')
    const event = { type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } }
    expect(read(JSON.stringify(event))).toEqual([{ activity, log }])
  })

  it.each([
    ['python3 tools/make/human_check.py /tmp/asset', '사람이 볼 것 정리하는 중'],
    ['tools/agent/run python3 tools/make/human_check.py /tmp/asset', '사람이 볼 것 정리하는 중'],
    ['python3 tools/make/status.py prepare /tmp/asset', '단계 확인'],
    ['tools/make/gen.sh /tmp/asset design-v1', '그림 AI에 요청하는 중']
  ])('shows the activity for %s and logs the command', (command, activity) => {
    const read = createLineReader('codex')
    const event = { type: 'item.started', item: { type: 'command_execution', command: `/bin/zsh -lc '${command}'` } }
    expect(read(JSON.stringify(event))).toEqual([{ activity, log: `명령 실행: ${command}` }])
  })
})
