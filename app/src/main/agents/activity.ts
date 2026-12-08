// Turns Claude Code, Codex and agy JSON streams into short Korean activity lines.

import { plainText } from '../../shared/agents'

export interface LineEvent {
  /** One readable line for the screen. */
  activity?: string
  /** Original work log line; null means an activity for the screen only. */
  log?: string | null
  /** A tool call refused for lack of permission, described once. */
  denied?: string
  /** A tool call that failed while the process can still continue. */
  warning?: string
  /** A refusal or unavailable tool that can explain an exit without stage progress. */
  blockCandidate?: string
  /** An error the agent reported; used as the failure reason when nothing better ends the run. */
  error?: string
  /** An invalid stream that requires terminating the agent. */
  fatal?: string
  /** The agent's own end of the session. */
  end?: { ok: boolean; message: string | null; report?: string; blocked?: true }
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Whitespace collapsed, cut at `max` characters. */
export function oneLine(value: string, max = 160): string {
  const flat = value.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** Long absolute paths keep their last three parts: `…/goblin/04-touch/base.png`. */
function shortPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : path
}

function claudeTool(name: string, input: Json): string {
  const path = text(input.file_path) || text(input.notebook_path) || text(input.path)
  switch (name) {
    case 'Read': return `파일 읽는 중: ${path}`
    case 'Write': return `파일 쓰는 중: ${path}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': return `파일 고치는 중: ${path}`
    case 'Glob': return `파일 찾는 중: ${text(input.pattern)}`
    case 'Grep': return `내용 찾는 중: ${text(input.pattern)}`
    case 'WebFetch': return `웹 읽는 중: ${oneLine(text(input.url))}`
    case 'WebSearch': return `웹 검색: ${oneLine(text(input.query))}`
    case 'TodoWrite': return '할 일 정리'
    case 'Task':
    case 'Agent': return `하위 작업: ${oneLine(text(input.description))}`
    case 'Skill': return `스킬 실행: ${oneLine(text(input.skill) || text(input.command))}`
    default: return `도구 사용: ${name}`
  }
}

/** `Bash: touch x`, `Edit: …/goblin/spec.json`. */
function deniedTool(name: string, input: unknown): string {
  const detail = isObject(input) ? text(input.command) || shortPath(text(input.file_path)) : ''
  return detail ? `${name}: ${oneLine(detail, 120)}` : name
}

/** `/bin/zsh -lc 'cat note.txt'` → `cat note.txt`. */
function unwrapShell(command: string): string {
  const match = /^\S*\/(?:ba|z)?sh -l?c '([\s\S]*)'$/.exec(command)
  return match ? match[1].replaceAll("'\\''", "'") : command
}

const DESIGN_WAITING = '다른 모델의 그림을 기다리는 중'
const COMMAND_FAILED = '명령 하나가 실패했습니다'

function designCollectCommand(command: string): 'single' | 'compound' | null {
  const call = /(?:^|[;&|()\r\n])[ \t]*(?:\S*\/(?:ba|z)?sh -l?c ")?(?:tools\/agent\/run[ \t]+)?(?:(?:\S*\/)?python3?[ \t]+)?tools\/make\/agy_design\.py[ \t]+collect(?=[\s;&|()<>"]|$)/.exec(command)
  if (!call) return null
  // With shell operators, the command's exit status may belong to something other than collect.
  return call.index === 0 && !/[;&|\r\n<>()`$]/.test(command) ? 'single' : 'compound'
}

function isPendingCollect(output: string): boolean {
  const line = output.split('\n').findLast(line => line.trimStart().startsWith('{'))
  if (!line) return false
  try {
    const result: unknown = JSON.parse(line)
    return isObject(result) && result.ok === false && result.pending === true
  } catch {
    return false
  }
}

function designCollectResult(output: string, failure?: LineEvent): LineEvent[] {
  if (isPendingCollect(output)) return [{ activity: DESIGN_WAITING, log: null }]
  // The runner records warnings separately from the current activity.
  if (failure) return [{ activity: '다른 모델의 그림을 받지 못했습니다', log: null }, failure]
  return [{ activity: '다른 모델의 그림을 받았습니다', log: null }]
}

const clipActivities = new Map([
  ['look', '다른 모델에게 그림 보이는 중'],
  ['review', '검사하고 검토 글 쓰는 중'],
  ['rigplan', '동작 계획 세우는 중'],
  ['rigbuild', '부위로 프레임 만드는 중'],
  ['rigwhere', '부위 위치 확인하는 중'],
  ['rigoutline', '외곽선 정리하는 중'],
  ['import', '프레임 가져오는 중'],
  ['patch-frames', '프레임 고치는 중'],
  ...['pose', 'gait', 'hold', 'hand', 'guide'].map((name): [string, string] => [name, '자세 잡는 중']),
  ['start', '작업 준비하는 중'],
  ['fail', '막힌 이유 적는 중']
])

const partrigActivities = new Map([
  ...['anim_read', 'anim_render', 'anim_pixels'].map((name): [string, string] => [name, '프레임 살펴보는 중']),
  ...['anim_patch', 'anim_shift', 'anim_copy', 'anim_undo'].map((name): [string, string] => [name, '프레임 손질하는 중']),
  ['anim_timing', '컷 시간 맞추는 중']
])

function mcpActivity(server: string, tool: string, log: string): LineEvent {
  const activity = server === 'partrig' ? partrigActivities.get(tool) : undefined
  return activity ? { activity, log } : { activity: log }
}

function commandEvent(raw: string): LineEvent {
  const command = unwrapShell(raw)
  const log = `명령 실행: ${command}`
  if (designCollectCommand(command) === 'single') return { activity: '다른 모델의 그림을 확인하는 중', log }
  const clip = /^(?:tools\/agent\/run\s+)?(?:(?:\S*\/)?python3?\s+)?tools\/animate\/clip\.py\s+([\w-]+)(?=\s|$)/.exec(command)?.[1]
  if (clip === 'heartbeat') return { log }
  const clipActivity = clip && clipActivities.get(clip)
  if (clipActivity) return { activity: clipActivity, log }
  const tool = /^(?:tools\/agent\/run\s+)?(?:(?:\S*\/)?(?:python3?|bash|sh)\s+)?tools\/(?:map|make|animate)\/([\w.-]+)(?=\s|$)/.exec(command)
  let activity = '명령 실행 중'
  if (tool?.[1] === 'human_check.py') activity = '사람이 볼 것 정리하는 중'
  else if (tool && /(?:^|\s)--look(?=\s|=|$)/.test(command)) activity = '다른 모델에게 그림 보이는 중'
  else if (tool && /(?:^|\s)--outline(?=\s|=|$)/.test(command)) activity = '외곽선 다듬는 중'
  else if (tool?.[1] === 'gen.sh') activity = '그림 AI에 요청하는 중'
  else if (tool?.[1] === 'pixel.py') activity = '그림을 칸에 맞추는 중'
  else if (tool?.[1] === 'touch.py') activity = '픽셀 그림 손질하는 중'
  else if (tool?.[1] === 'split.py') activity = '부위 나누는 중'
  else if (tool?.[1] === 'status.py' && /^\s+prepare(?=\s|$)/.test(command.slice(tool[0].length))) activity = '단계 확인'
  else if (/^(?:cat|rg|grep|head|tail|ls|find|sed)(?:\s|$)/.test(command)) activity = '자료 읽는 중'
  return { activity, log }
}

function toolBlock(output: string, command: string): string | undefined {
  const wrapper = /^tools\/agent\/run:[ \t]*(.+)$/m.exec(output)
  if (wrapper) return oneLine(wrapper[1])
  const lines = output.split('\n')
  const missing = lines.find((line) => /\bcommand not found\b|can't open file .+\[Errno 2\]/i.test(line))
  if (/\btools\/make\/aseprite_io\.py check\b/.test(command)) {
    const report = lines.find((line) => line.trimStart().startsWith('{'))
    if (report) {
      try {
        const failure: unknown = JSON.parse(report)
        if (isObject(failure) && failure.ok === false && text(failure.error)) return oneLine(text(failure.error))
      } catch { /* no preflight result */ }
    }
  }
  return missing ? oneLine(missing) : undefined
}

function toolWarning(message: string, blockCandidate?: string): LineEvent {
  return { activity: `주의: ${message}`, warning: message, blockCandidate }
}

function withoutExitCode(output: string): string {
  return output.trim().replace(/^Exit code \d+:?[^\S\r\n]*(?:\r?\n|$)/, '').trim()
}

function isJsonOutput(output: string): boolean {
  if (!/^[{\[]/.test(output)) return false
  try {
    JSON.parse(output)
    return true
  } catch {
    return false
  }
}

function mcpWarning(tool: string, output: string): LineEvent {
  output = withoutExitCode(output)
  const body = output.startsWith(`${tool}:`) ? output.slice(tool.length + 1).trim() : output
  if (isJsonOutput(body)) return toolWarning('검사 결과에 실패가 있습니다')
  // The program refused the call before the tool ran (codex: `approval policy is never`); this is why the run stopped.
  if (/\brequires approval\b/i.test(output)) {
    const refused = `${tool} 도구를 쓸 허락을 받지 못해 멈췄습니다.`
    return toolWarning(refused, refused)
  }
  const warning = `${tool}: ${oneLine(body) || '도구 호출 실패'}`
  const unavailable = /\bunknown (?:mcp )?(?:tool|server)\b|\bpermission denied\b/i.test(output) ||
    /\b(?:tool|server)(?: ['"`][^'"`]+['"`])? (?:is )?(?:unavailable|not found)\b/i.test(output)
  return toolWarning(warning, unavailable ? warning : undefined)
}

function blockedEnding(value: string): LineEvent | undefined {
  const message = value.trim()
  if (!message.startsWith('{')) return undefined
  try {
    const result: unknown = JSON.parse(message)
    if (!isObject(result) || result.outcome !== 'blocked') return undefined
    const reason = oneLine(text(result.reason), 300)
    if (reason) return { ...toolWarning(reason, reason), end: { ok: false, message: reason, report: value, blocked: true } }
  } catch { /* ordinary response text */ }
  return undefined
}

export const AGY_PERMISSION_MODE = 'request-review'

/** A provider picks its own format (agents/providers). */
export type StreamFormat = 'claude' | 'codex' | 'agy'

function agyStep(step: Json): LineEvent[] {
  if (step.step_type !== 'tool' || !isObject(step.tool_info)) return []
  const tool = text(step.tool_name) || '도구'
  const info = step.tool_info
  const params = isObject(info.parameters) ? info.parameters : {}
  const cmd = text(params.CommandLine)
  const collect = designCollectCommand(unwrapShell(cmd))
  const mcp = [text(params.ServerName), text(params.ToolName)].filter(Boolean).join('/')
  if (step.state === 'ACTIVE') {
    if (cmd) return [commandEvent(cmd)]
    if (['view_file', 'grep_search', 'find_by_name', 'list_dir'].includes(tool)) {
      return [{ activity: '자료 읽는 중', log: `도구 사용: ${tool} · ${JSON.stringify(params)}` }]
    }
    return [mcpActivity(text(params.ServerName), text(params.ToolName), `도구 사용: ${mcp || tool}`)]
  }
  if (step.state === 'DONE' && cmd) {
    const output = text(info.output)
    const blocker = toolBlock(output, cmd)
    const exit = /^Command exited with code (\d+)\./m.exec(output)?.[1]
    const failure = blocker ? toolWarning(blocker, blocker) : exit && exit !== '0' ? { log: `명령 실패(${exit}): ${cmd}` } : undefined
    if (collect === 'single') return designCollectResult(output, failure)
    if (collect === 'compound' && failure) return [{ ...toolWarning(COMMAND_FAILED), log: failure.log ?? failure.activity }]
    if (failure) return [failure]
  }
  if (step.state !== 'ERROR') return []
  const error = isObject(info.error) ? text(info.error.message) : ''
  const failure = toolWarning(oneLine(error) || `${mcp || tool} 호출 실패`)
  if (collect === 'compound') return [{ ...toolWarning(COMMAND_FAILED), log: failure.activity }]
  return collect === 'single' ? designCollectResult('', failure) : [failure]
}

function agyResult(result: Json): LineEvent[] {
  const raw = result.denied_actions
  if (raw != null && !Array.isArray(raw)) {
    const message = 'agy 결과에서 권한 거절 목록을 읽지 못했습니다.'
    return [{ activity: message, end: { ok: false, message } }]
  }
  if (Array.isArray(raw) && raw.length > 0) {
    const denied = [...new Set(raw.map((item: unknown) => {
      if (!isObject(item)) return '알 수 없는 동작'
      return oneLine(text(item.action) || text(item.display_name)) || '알 수 없는 동작'
    }))]
    const actions = denied.slice(0, 3).join(' · ') + (denied.length > 3 ? ' …' : '')
    const message = `agy가 허용되지 않은 일(${actions})을 하려다 멈췄습니다.`
    return [...denied.map((action) => ({ denied: action })), { ...toolWarning(message), end: { ok: false, message } }]
  }
  const response = text(result.response)
  const ok = result.status === 'SUCCESS'
  const blocked = ok ? blockedEnding(response) : undefined
  if (blocked) return [blocked]
  const message = plainText(response).trim() || (ok ? null : 'agy 실행이 실패했습니다.')
  return [{ activity: `${ok ? '끝' : '실패'}: ${message ? oneLine(message) : '완료'}`, end: { ok, message, report: response } }]
}

/** One reader per run: Claude refusals refer back to the tool call by id. */
export function createLineReader(format: StreamFormat): (line: string) => LineEvent[] {
  const tools = new Map<string, { description: string; collect: ReturnType<typeof designCollectCommand> }>()
  const denied = new Set<string>()
  let lastMessage: string | null = null
  let agyState: 'starting' | 'running' | 'ended' = 'starting'

  const deny = (id: string, description: string): LineEvent[] => {
    if (denied.has(id)) return []
    denied.add(id)
    const bash = description === 'Bash' || description.startsWith('Bash: ')
    const reason = bash ? '명령 실행 권한을 받지 못했습니다.' : `허용되지 않은 도구입니다. ${description}`
    return [{ ...toolWarning(reason, reason), denied: description, log: `권한 없음: ${description}` }]
  }

  const claude = (e: Json): LineEvent[] => {
    if (e.type === 'system' && e.subtype === 'init') return [{ activity: `시작했습니다${text(e.model) ? ` · ${text(e.model)}` : ''}` }]
    if (e.type === 'system' && e.subtype === 'thinking_tokens') return [{ activity: '생각하는 중', log: null }]
    const content = isObject(e.message) && Array.isArray(e.message.content) ? e.message.content.filter(isObject) : []
    if (e.type === 'assistant') {
      return content.flatMap((block): LineEvent[] => {
        if (block.type === 'text' && text(block.text).trim()) return [{ activity: `에이전트: ${oneLine(plainText(text(block.text)))}` }]
        if (block.type === 'thinking') return [{ activity: '생각하는 중', log: null }]
        if (block.type !== 'tool_use') return []
        const name = text(block.name)
        const input = isObject(block.input) ? block.input : {}
        const command = text(input.command)
        tools.set(text(block.id), { description: deniedTool(name, input), collect: name === 'Bash' ? designCollectCommand(unwrapShell(command)) : null })
        if (name === 'Bash') return [commandEvent(command)]
        const log = claudeTool(name, input)
        if (name === 'ToolSearch') return [{ activity: '도구 준비하는 중', log }]
        if (name === 'Skill') {
          const skill = text(input.skill) || text(input.command)
          return [{ activity: skill === 'clear-writing' ? '글 다듬는 중' : '지침 확인하는 중', log }]
        }
        if (['Read', 'Glob', 'Grep'].includes(name)) return [{ activity: '자료 읽는 중', log }]
        if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)) return [{ activity: '파일을 수정하는 중', log }]
        const partrigPrefix = 'mcp__partrig__'
        if (name.startsWith(partrigPrefix)) return [mcpActivity('partrig', name.slice(partrigPrefix.length), log)]
        return [{ activity: log }]
      })
    }
    if (e.type === 'user') {
      return content.flatMap((block) => {
        if (block.type !== 'tool_result') return []
        // A call is described until its result arrives; the map holds only calls still in flight.
        const id = text(block.tool_use_id)
        const tool = tools.get(id)
        tools.delete(id)
        const failed = block.is_error === true
        const collect = tool?.collect
        if (!failed && collect !== 'single') return []
        const output = Array.isArray(block.content) ? block.content.filter(isObject).map((part) => text(part.text)).join('\n') : text(block.content)
        if (!failed) return designCollectResult(output)
        const description = tool?.description ?? '도구'
        if (/^Permission to use \S+ has been denied|haven't granted/.test(output)) {
          const refusals = deny(id, description)
          return collect === 'single' && refusals.length ? designCollectResult('', refusals[0]) : refusals
        }
        if (description.startsWith('mcp__')) return [{ ...mcpWarning(description, output), log: `주의: ${output || description}` }]
        const body = withoutExitCode(output)
        const blocker = collect === 'compound' ? undefined : toolBlock(body, description)
        const warning = collect === 'compound' ? COMMAND_FAILED
          : isJsonOutput(body) ? '검사 결과에 실패가 있습니다'
          : description.startsWith('Bash: ') ? COMMAND_FAILED : oneLine(body) || `${description} 호출 실패`
        const failure = { ...toolWarning(blocker ?? warning, blocker), log: `주의: ${output || warning}` }
        return collect === 'single' ? designCollectResult(body, failure) : [failure]
      })
    }
    if (e.type !== 'result') return []
    const refusals = (Array.isArray(e.permission_denials) ? e.permission_denials.filter(isObject) : [])
      .flatMap((d) => deny(text(d.tool_use_id), deniedTool(text(d.tool_name), d.tool_input)))
    const blocked = blockedEnding(text(e.result))
    if (blocked) return [...refusals, blocked]
    const ok = e.subtype === 'success' && e.is_error !== true
    const message = plainText(text(e.result)).trim() || (e.subtype === 'error_max_turns' ? '최대 턴 수에 도달해 멈췄습니다.' : ok ? '' : '실행 중 오류로 멈췄습니다.')
    return [...refusals, { activity: `${ok ? '끝' : '실패'}: ${oneLine(message) || '완료'}`, end: { ok, message: message || null, report: text(e.result) } }]
  }

  const codex = (e: Json): LineEvent[] => {
    if (e.type === 'thread.started') return [{ activity: '시작했습니다' }]
    if (e.type === 'error') return [{ activity: `오류: ${oneLine(text(e.message))}`, error: text(e.message) }]
    if (e.type === 'turn.failed') {
      const message = isObject(e.error) ? text(e.error.message) : ''
      return [{ activity: `실패: ${oneLine(message) || '작업이 실패했습니다.'}`, end: { ok: false, message: message || null, report: message } }]
    }
    if (e.type === 'turn.completed') {
      const blocked = blockedEnding(lastMessage ?? '')
      if (blocked) return [blocked]
      const message = lastMessage === null ? null : plainText(lastMessage).trim()
      return [{ activity: `끝: ${message ? oneLine(message) : '완료'}`, end: { ok: true, message, report: lastMessage ?? undefined } }]
    }
    const item = isObject(e.item) ? e.item : null
    if (item === null) return []
    if (e.type === 'item.started' && item.type === 'command_execution') return [commandEvent(text(item.command))]
    if (e.type === 'item.started' && item.type === 'file_change') {
      const paths = Array.isArray(item.changes) ? item.changes.filter(isObject).map((c) => text(c.path)) : []
      return [{ activity: '파일을 수정하는 중', log: `파일 고치는 중: ${paths.join(', ')}` }]
    }
    if (e.type === 'item.started' && item.type === 'mcp_tool_call') {
      const server = text(item.server)
      const tool = text(item.tool)
      return [mcpActivity(server, tool, `도구 사용: ${server}.${tool}`)]
    }
    if (e.type !== 'item.completed') return []
    if (item.type === 'agent_message' && text(item.text).trim()) {
      lastMessage = text(item.text).trim()
      return [{ activity: `에이전트: ${oneLine(plainText(lastMessage))}` }]
    }
    if (item.type === 'mcp_tool_call') {
      const result = isObject(item.result) ? item.result : null
      const content = Array.isArray(result?.content) ? result.content.filter(isObject).map((part) => text(part.text)).join('\n') : ''
      const tool = `${text(item.server)}.${text(item.tool)}`
      if (item.status === 'failed') {
        const message = isObject(item.error) ? text(item.error.message) : text(item.error)
        return [mcpWarning(tool, message || content)]
      }
      if (result?.isError === true) return [mcpWarning(tool, content)]
    }
    if (item.type === 'command_execution' && typeof item.exit_code === 'number') {
      const command = unwrapShell(text(item.command))
      const output = text(item.aggregated_output)
      const collect = designCollectCommand(command)
      if (item.exit_code === 0) return collect === 'single' ? designCollectResult(output) : []
      const blocker = collect === 'compound' ? undefined : toolBlock(output, command) ??
        (item.exit_code === 126 || item.exit_code === 127 ? `명령을 실행할 수 없습니다(${item.exit_code}).` : undefined)
      const failure = { ...toolWarning(blocker ?? COMMAND_FAILED, blocker), log: `명령 실패(${item.exit_code}): ${command}` }
      return collect === 'single' ? designCollectResult(output, failure) : [failure]
    }
    if (item.type === 'web_search') return [{ activity: `웹 검색: ${oneLine(text(item.query))}` }]
    return []
  }

  const agy = (e: Json): LineEvent[] => {
    if (agyState === 'ended' || typeof e.event !== 'string') return []
    if (agyState === 'starting') {
      const init = e.event === 'init' && isObject(e.init) ? e.init : null
      if (init?.permission_mode !== AGY_PERMISSION_MODE) {
        agyState = 'ended'
        return [{ fatal: 'agy 실행의 권한 모드가 request-review인지 확인할 수 없어 멈췄습니다.' }]
      }
      agyState = 'running'
      return [{ activity: `시작했습니다${text(init.model) ? ` · ${text(init.model)}` : ''}` }]
    }
    if (e.event === 'step_update' && isObject(e.step_update)) return agyStep(e.step_update)
    if (e.event !== 'result' || !isObject(e.result)) return []
    agyState = 'ended'
    return agyResult(e.result)
  }

  return (line) => {
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      return []
    }
    if (!isObject(event)) return []
    return { claude, codex, agy }[format](event)
  }
}
