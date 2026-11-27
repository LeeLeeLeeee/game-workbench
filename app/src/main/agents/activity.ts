// Turns the line-delimited JSON of `claude -p --output-format stream-json --verbose` and `codex exec --json` into
// short Korean activity lines. Formats were checked against Claude Code 2.1.325 and codex-cli 0.168.0; lines that are
// not JSON and events this reader does not know are ignored.

export interface LineEvent {
  /** One readable line for the screen. */
  activity?: string
  /** A tool call refused for lack of permission, described once. */
  denied?: string
  /** A tool call that failed while the process can still continue. */
  warning?: string
  /** A refusal or unavailable tool that can explain an exit without stage progress. */
  blockCandidate?: string
  /** An error the agent reported; used as the failure reason when nothing better ends the run. */
  error?: string
  /** The agent's own end of the session. */
  end?: { ok: boolean; message: string | null; blocked?: true }
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Whitespace collapsed, cut at `max` characters. */
export function oneLine(value: string, max = 160): string {
  const flat = value.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** Agent prose without Markdown marks (**굵게**, > 인용, # 제목, `코드`, [글](주소)): the app shows plain text. */
export function plainText(value: string): string {
  return value
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replaceAll('**', '')
}

/** Long absolute paths keep their last three parts: `…/goblin/04-touch/base.png`. */
function shortPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : path
}

function claudeTool(name: string, input: Json): string {
  const path = shortPath(text(input.file_path) || text(input.notebook_path) || text(input.path))
  switch (name) {
    case 'Read': return `파일 읽는 중: ${path}`
    case 'Write': return `파일 쓰는 중: ${path}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': return `파일 고치는 중: ${path}`
    case 'Bash': return `명령 실행: ${oneLine(text(input.command))}`
    case 'Glob': return `파일 찾는 중: ${oneLine(text(input.pattern))}`
    case 'Grep': return `내용 찾는 중: ${oneLine(text(input.pattern))}`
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

function toolWarning(message: string, blockCandidate?: string, activity?: string): LineEvent {
  return { activity: activity ?? `주의: ${message}`, warning: message, blockCandidate }
}

function mcpWarning(tool: string, output: string): LineEvent {
  const warning = `${tool}: ${oneLine(output) || '도구 호출 실패'}`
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
    if (reason) return { ...toolWarning(reason, reason), end: { ok: false, message: reason, blocked: true } }
  } catch { /* ordinary response text */ }
  return undefined
}

/** The two stream formats; a provider picks its own (agents/providers). */
export type StreamFormat = 'claude' | 'codex'

/** One reader per run: Claude refusals refer back to the tool call by id. */
export function createLineReader(format: StreamFormat): (line: string) => LineEvent[] {
  const tools = new Map<string, string>()
  const denied = new Set<string>()
  let lastMessage: string | null = null

  const deny = (id: string, description: string): LineEvent[] => {
    if (denied.has(id)) return []
    denied.add(id)
    const reason = `허용되지 않은 도구입니다. ${description}`
    return [{ ...toolWarning(reason, reason, `권한 없음: ${description}`), denied: description }]
  }

  const claude = (e: Json): LineEvent[] => {
    if (e.type === 'system' && e.subtype === 'init') return [{ activity: `시작했습니다${text(e.model) ? ` · ${text(e.model)}` : ''}` }]
    const content = isObject(e.message) && Array.isArray(e.message.content) ? e.message.content.filter(isObject) : []
    if (e.type === 'assistant') {
      return content.flatMap((block): LineEvent[] => {
        if (block.type === 'text' && text(block.text).trim()) return [{ activity: `에이전트: ${oneLine(plainText(text(block.text)))}` }]
        if (block.type !== 'tool_use') return []
        const name = text(block.name)
        const input = isObject(block.input) ? block.input : {}
        tools.set(text(block.id), deniedTool(name, input))
        return [{ activity: claudeTool(name, input) }]
      })
    }
    if (e.type === 'user') {
      return content.flatMap((block) => {
        if (block.type !== 'tool_result') return []
        // A call is described until its result arrives; the map holds only calls still in flight.
        const id = text(block.tool_use_id)
        const description = tools.get(id) ?? '도구'
        tools.delete(id)
        if (block.is_error !== true) return []
        const output = Array.isArray(block.content) ? block.content.filter(isObject).map((part) => text(part.text)).join('\n') : text(block.content)
        if (/^Permission to use \S+ has been denied|haven't granted/.test(output)) return deny(id, description)
        if (description.startsWith('mcp__')) return [mcpWarning(description, output)]
        const blocker = toolBlock(output, description)
        return [toolWarning(blocker ?? (oneLine(output) || `${description} 호출 실패`), blocker)]
      })
    }
    if (e.type !== 'result') return []
    const refusals = (Array.isArray(e.permission_denials) ? e.permission_denials.filter(isObject) : [])
      .flatMap((d) => deny(text(d.tool_use_id), deniedTool(text(d.tool_name), d.tool_input)))
    const blocked = blockedEnding(text(e.result))
    if (blocked) return [...refusals, blocked]
    const ok = e.subtype === 'success' && e.is_error !== true
    const message = plainText(text(e.result)).trim() || (e.subtype === 'error_max_turns' ? '최대 턴 수에 도달해 멈췄습니다.' : ok ? '' : '실행 중 오류로 멈췄습니다.')
    return [...refusals, { activity: `${ok ? '끝' : '실패'}: ${oneLine(message) || '완료'}`, end: { ok, message: message || null } }]
  }

  const codex = (e: Json): LineEvent[] => {
    if (e.type === 'thread.started') return [{ activity: '시작했습니다' }]
    if (e.type === 'error') return [{ activity: `오류: ${oneLine(text(e.message))}`, error: text(e.message) }]
    if (e.type === 'turn.failed') {
      const message = isObject(e.error) ? text(e.error.message) : ''
      return [{ activity: `실패: ${oneLine(message) || '작업이 실패했습니다.'}`, end: { ok: false, message: message || null } }]
    }
    if (e.type === 'turn.completed') {
      const blocked = blockedEnding(lastMessage ?? '')
      if (blocked) return [blocked]
      const message = lastMessage === null ? null : plainText(lastMessage).trim()
      return [{ activity: `끝: ${message ? oneLine(message) : '완료'}`, end: { ok: true, message } }]
    }
    const item = isObject(e.item) ? e.item : null
    if (item === null) return []
    if (e.type === 'item.started' && item.type === 'command_execution') return [{ activity: `명령 실행: ${oneLine(unwrapShell(text(item.command)))}` }]
    if (e.type === 'item.started' && item.type === 'file_change') {
      const paths = Array.isArray(item.changes) ? item.changes.filter(isObject).map((c) => shortPath(text(c.path))) : []
      return [{ activity: `파일 고치는 중: ${paths.join(', ')}` }]
    }
    if (e.type === 'item.started' && item.type === 'mcp_tool_call') return [{ activity: `도구 사용: ${text(item.server)}.${text(item.tool)}` }]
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
    if (item.type === 'command_execution' && typeof item.exit_code === 'number' && item.exit_code !== 0) {
      const command = oneLine(unwrapShell(text(item.command)))
      const blocker = toolBlock(text(item.aggregated_output), command) ??
        (item.exit_code === 126 || item.exit_code === 127 ? `명령을 실행할 수 없습니다(${item.exit_code}). ${command}` : undefined)
      const activity = `명령 실패(${item.exit_code}): ${command}`
      return [toolWarning(blocker ?? activity, blocker, blocker ? undefined : activity)]
    }
    if (item.type === 'web_search') return [{ activity: `웹 검색: ${oneLine(text(item.query))}` }]
    return []
  }

  return (line) => {
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      return []
    }
    if (!isObject(event)) return []
    return { claude, codex }[format](event)
  }
}
