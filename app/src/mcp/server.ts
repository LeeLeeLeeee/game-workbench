/**
 * Workbench MCP stdio server: `node <app>/out/main/mcp.js [--user-data <dir>]` (built by `npm run build`).
 * stdout carries only MCP messages; nothing else is printed there. Every tool forwards to the running app's local bridge,
 * which validates the arguments again and uses the app's own file functions and Gym stage.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { MCP_SERVER_NAME, MCP_TOOLS, type McpToolName } from '../shared/mcpCatalog'
import { TOOL_ARGS, TOOL_TEXT } from '../shared/mcpSchemas'
import { callApp, defaultUserData, type AppOutcome, type ClientOptions } from './bridgeClient'

const INSTRUCTIONS = [
  '실행 중인 Workbench 데스크톱 앱(에셋·이펙트·스킬·Gym 실험)을 제어합니다. 이 서버는 앱이 켜져 있어야 동작합니다.',
  '1) workbench_status로 게임 ID를 확인하고, list_characters·list_effects_skills·list_experiments로 조회한 뒤 작업합니다. ID를 추측하지 않습니다.',
  '2) 연출 개선: create_experiment(또는 request_attempt) → get_attempt → mark_attempt(working) → save_attempt_result(그림·모션·이펙트 정의는 유지, 스킬 값만 수정) → capture_attempt로 시작·맞기 직전·맞는 순간·정지 직후·끝을 실제 이미지로 확인 → open_attempt로 사용자에게 표시 → 필요하면 add_feedback, request_attempt(fromAttempt).',
  '3) 채택·스킬 반영·에셋 등록은 사용자가 앱에서 합니다. 이펙트와 경로는 aixel에서 만들고 고칩니다. 이 서버에는 그런 도구가 없습니다. 결과가 저장된 시도는 덮어쓰지 않고 새 시도를 만듭니다.',
  '4) 프레임 번호: 스킬·묶음 파일 필드(hitFrame, activeStart, frame)는 0부터, 화면·캡처·피드백의 animFrame은 앱의 "애니 n"처럼 1부터입니다.',
  '5) 캡처는 앱 미리보기를 다시 그린 것이며 Godot 게임의 판정·물리 결과가 아닙니다. 도구 성공이나 JSON 검사를 시각 검수로 대신하지 않습니다.'
].join('\n')

function options(argv: string[]): ClientOptions & { version: string } {
  // out/main/mcp.js → the app folder two levels up, wherever the client starts the process from.
  const appDir = resolve(dirname(process.argv[1] ?? '.'), '..', '..')
  let pkg: { name?: unknown; productName?: unknown; version?: unknown } = {}
  try {
    pkg = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')) as typeof pkg
  } catch { /* defaults below */ }
  const appName = typeof pkg.productName === 'string' ? pkg.productName : typeof pkg.name === 'string' ? pkg.name : 'game-workbench'
  const flag = argv.indexOf('--user-data')
  const given = flag >= 0 ? argv[flag + 1] : undefined
  return {
    userData: given ?? process.env.WB_USER_DATA ?? defaultUserData(appName),
    appDir,
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  }
}

function toResult(outcome: AppOutcome): CallToolResult {
  if (!outcome.ok) {
    return { isError: true, content: [{ type: 'text', text: `${outcome.message}${outcome.hint ? `\n다음: ${outcome.hint}` : ''}\n(code: ${outcome.code})` }] }
  }
  const text = { type: 'text' as const, text: JSON.stringify(outcome.result, null, 2) }
  return { content: outcome.image ? [text, { type: 'image', data: outcome.image.data, mimeType: outcome.image.mimeType }] : [text] }
}

async function main(): Promise<void> {
  const opts = options(process.argv.slice(2))
  const server = new McpServer({ name: MCP_SERVER_NAME, version: opts.version }, { instructions: INSTRUCTIONS })
  const register = (name: McpToolName, title: string, readOnly: boolean): void => {
    server.registerTool(name, {
      title,
      description: TOOL_TEXT[name].description,
      inputSchema: TOOL_ARGS[name],
      annotations: { readOnlyHint: readOnly, destructiveHint: TOOL_TEXT[name].destructive, openWorldHint: false }
    }, async (args: unknown) => toResult(await callApp(opts, name, args)))
  }
  for (const tool of MCP_TOOLS) register(tool.name, tool.title, tool.readOnly)
  await server.connect(new StdioServerTransport())
}

main().catch((error: unknown) => {
  process.stderr.write(`workbench MCP 서버를 시작하지 못했습니다: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
