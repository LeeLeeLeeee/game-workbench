import { describe, expect, it } from 'vitest'
import { createLineReader } from '../../src/main/agents/activity'

describe('animation activity', () => {
  const read = createLineReader('codex')
  const command = (command: string) => read(JSON.stringify({ type: 'item.started', item: { type: 'command_execution', command } }))

  it('logs heartbeat without changing the activity', () => {
    const call = 'tools/agent/run python3 tools/animate/clip.py heartbeat /tmp/request'
    expect(command(call)).toEqual([{ log: `명령 실행: ${call}` }])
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
    ['python3 tools/map/human_check.py /tmp/asset', '사람이 볼 것 정리하는 중'],
    ['tools/agent/run python3 tools/map/human_check.py /tmp/asset', '사람이 볼 것 정리하는 중'],
    ['python3 tools/map/status.py prepare /tmp/asset', '단계 확인'],
    ['tools/map/gen.sh /tmp/asset design-v1', '그림 AI에 요청하는 중']
  ])('shows the activity for %s and logs the command', (command, activity) => {
    const read = createLineReader('codex')
    const event = { type: 'item.started', item: { type: 'command_execution', command: `/bin/zsh -lc '${command}'` } }
    expect(read(JSON.stringify(event))).toEqual([{ activity, log: `명령 실행: ${command}` }])
  })
})
