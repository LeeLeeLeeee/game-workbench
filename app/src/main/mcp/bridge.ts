import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { DISCOVERY_FILE, isMcpToolName, type McpToolName } from '../../shared/mcpCatalog'

// The app's local end of Workbench MCP: an HTTP server on 127.0.0.1 only, one random token per app start, and a
// discovery file (<userData>/workbench-mcp.json, mode 0600) that the stdio server reads. No Electron imports, so the
// unit tests run it directly. The token is never logged or returned.

export type ToolOutcome =
  | { ok: true; result: unknown; image?: { data: string; mimeType: 'image/png' } }
  | { ok: false; code: string; message: string; hint?: string }

export interface BridgeOptions {
  userData: string
  /** Runs one allowlisted tool with its raw arguments (the handler validates them). */
  handle: (tool: McpToolName, args: unknown) => Promise<ToolOutcome>
  /** Called after every authenticated call, for the guide's "최근 도구 호출". */
  onCall?: (tool: McpToolName, ok: boolean) => void
  appVersion: string
}

export interface Discovery {
  version: 1
  pid: number
  port: number
  token: string
  startedAt: string
  appVersion: string
}

export interface Bridge {
  port: number
  startedAt: string
  discoveryFile: string
  close: () => Promise<void>
}

const MAX_BODY = 4 * 1024 * 1024

export function discoveryPath(userData: string): string {
  return join(userData, DISCOVERY_FILE)
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(text)
}

const refuse = (code: string, message: string, hint?: string): ToolOutcome => ({ ok: false, code, message, hint })

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('too-large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function sameToken(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '', 'utf8')
  const expected = Buffer.from(token, 'utf8')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** Atomic write; the temp file already has mode 0600. */
function writeDiscovery(file: string, discovery: Discovery): void {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(discovery, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}

export async function startBridge(options: BridgeOptions): Promise<Bridge> {
  const token = randomBytes(32).toString('hex')
  const startedAt = new Date().toISOString()
  let port = 0

  const server: Server = createServer((request, response) => {
    void (async () => {
      // A web page could reach 127.0.0.1; it always sends Origin and cannot fake Host.
      if (request.headers.origin !== undefined) return send(response, 403, refuse('forbidden', '브라우저 요청은 받지 않습니다.'))
      if (request.headers.host !== `127.0.0.1:${port}` && request.headers.host !== `localhost:${port}`) return send(response, 403, refuse('forbidden', '로컬 주소로만 받습니다.'))
      if (request.method !== 'POST' || request.url !== '/v1/call') return send(response, 404, refuse('not-found', '없는 경로입니다.'))
      if (!sameToken(request.headers.authorization, token)) {
        return send(response, 401, refuse('unauthorized', '연결 정보가 맞지 않습니다.', '앱을 다시 시작했다면 Workbench MCP가 새 연결 정보를 읽도록 다시 호출하세요.'))
      }
      let body: unknown
      try {
        body = JSON.parse(await readBody(request))
      } catch (error) {
        const tooLarge = error instanceof Error && error.message === 'too-large'
        return send(response, tooLarge ? 413 : 400, refuse('bad-request', tooLarge ? '요청이 너무 큽니다.' : 'JSON 요청이 아닙니다.'))
      }
      const tool = typeof body === 'object' && body !== null ? Reflect.get(body, 'tool') : undefined
      const args = typeof body === 'object' && body !== null ? Reflect.get(body, 'args') : undefined
      if (!isMcpToolName(tool)) return send(response, 404, refuse('unknown-tool', `허용된 도구가 아닙니다: ${String(tool)}`))
      let outcome: ToolOutcome
      try {
        outcome = await options.handle(tool, args)
      } catch (error) {
        outcome = refuse('internal', `앱에서 처리하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`)
      }
      try { options.onCall?.(tool, outcome.ok) } catch (error) {
        console.warn('Workbench MCP 호출 상태를 기록하지 못했습니다.', tool, error)
      }
      send(response, 200, outcome)
    })().catch((error: unknown) => {
      console.warn('Workbench MCP 응답을 보내지 못했습니다.', error)
      if (!response.headersSent) send(response, 500, refuse('internal', '앱에서 처리하지 못했습니다.'))
      else response.destroy()
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('브리지 주소를 얻지 못했습니다.')
  port = address.port

  mkdirSync(options.userData, { recursive: true })
  const file = discoveryPath(options.userData)
  writeDiscovery(file, { version: 1, pid: process.pid, port, token, startedAt, appVersion: options.appVersion })

  return {
    port,
    startedAt,
    discoveryFile: file,
    close: async () => {
      // Remove the file only while it still describes this server (a newer app may have replaced it).
      try {
        if (existsSync(file)) {
          const current: unknown = JSON.parse(readFileSync(file, 'utf8'))
          if (typeof current === 'object' && current !== null && Reflect.get(current, 'token') === token) rmSync(file, { force: true })
        }
      } catch { /* unreadable: leave it; the server treats it as stale */ }
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}
