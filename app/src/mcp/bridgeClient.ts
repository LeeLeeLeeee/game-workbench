import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DISCOVERY_FILE } from '../shared/mcpCatalog'

// The stdio server's side of the local bridge: find the running app through <userData>/workbench-mcp.json (read again
// on every call, so an app restart with a new port and token just works) and post one tool call to 127.0.0.1.

export type AppOutcome =
  | { ok: true; result: unknown; image?: { data: string; mimeType: 'image/png' } }
  | { ok: false; code: string; message: string; hint?: string }

interface Discovery { pid: number; port: number; token: string }

/** Electron's userData for this app when --user-data / WB_USER_DATA are not given. */
export function defaultUserData(appName: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', appName)
  if (platform === 'win32') return join(env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), appName)
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), appName)
}

function readDiscovery(file: string): Discovery | null {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof value !== 'object' || value === null) return null
    const pid = Reflect.get(value, 'pid')
    const port = Reflect.get(value, 'port')
    const token = Reflect.get(value, 'token')
    if (typeof pid !== 'number' || typeof port !== 'number' || typeof token !== 'string') return null
    return { pid, port, token }
  } catch {
    return null
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return error instanceof Error && Reflect.get(error, 'code') === 'EPERM'
  }
}

export interface ClientOptions {
  userData: string
  /** For the recovery hint (`cd <appDir> && npm run start`). */
  appDir: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

const shell = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

export async function callApp(options: ClientOptions, tool: string, args: unknown): Promise<AppOutcome> {
  const file = join(options.userData, DISCOVERY_FILE)
  const start = `cd ${shell(options.appDir)} && npm run start`
  const notRunning = (why: string): AppOutcome => ({ ok: false, code: 'app-not-running', message: `Workbench 앱에 연결할 수 없습니다: ${why}`,
    hint: `앱을 실행한 뒤 다시 호출하세요. 터미널: ${start} (빌드가 없으면 먼저 npm run build). 다른 userData로 실행했다면 MCP 설정의 --user-data를 그 폴더로 맞추세요.` })
  if (!existsSync(file)) return notRunning(`연결 정보 파일이 없습니다(${file}). 앱이 실행 중이 아닙니다.`)
  const discovery = readDiscovery(file)
  if (!discovery) return notRunning('연결 정보 파일을 읽을 수 없습니다.')
  if (!alive(discovery.pid)) return notRunning('앱이 종료되었습니다(남아 있는 연결 정보가 오래되었습니다).')
  const fetchImpl = options.fetchImpl ?? fetch
  let response: Response
  try {
    response = await fetchImpl(`http://127.0.0.1:${discovery.port}/v1/call`, {
      method: 'POST',
      headers: { authorization: `Bearer ${discovery.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tool, args: args ?? {} }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000)
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    if (timedOut) return { ok: false, code: 'timeout', message: '앱이 제때 응답하지 않았습니다.', hint: '앱 창이 멈추지 않았는지 확인하고 다시 시도하세요. 호출이 앱에서 끝났을 수 있으니 조회 도구로 상태를 먼저 확인하세요.' }
    return notRunning('앱의 로컬 연결이 닫혀 있습니다.')
  }
  if (response.status === 401) return { ok: false, code: 'unauthorized', message: '앱이 이 연결을 받지 않았습니다(연결 정보가 바뀜).', hint: '앱을 다시 시작했다면 한 번 더 호출하세요.' }
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && typeof Reflect.get(body, 'ok') === 'boolean') return body as AppOutcome // the bridge only sends ToolOutcome
  } catch { /* fall through */ }
  return { ok: false, code: 'bad-response', message: `앱 응답을 읽을 수 없습니다(HTTP ${response.status}).` }
}
