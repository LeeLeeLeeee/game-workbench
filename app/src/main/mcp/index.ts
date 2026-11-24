import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { EVENTS } from '../../shared/ipc'
import { MCP_SCRIPT, MCP_SERVER_NAME } from '../../shared/mcpCatalog'
import type { AppControlCommand, AppControlReply, McpInfo } from '../../shared/types'
import { godotPathFor, loadConfig } from '../config'
import { handle, type MainContext } from '../context'
import { gymServiceFor } from '../gym/service'
import { discoveryPath, startBridge, type Bridge } from './bridge'
import { createToolHandler } from './ops'

// Starts the Workbench MCP bridge with the app and answers the guide's getMcpInfo. Renderer requests are sent one at a
// time and matched by id; an answer that arrives after its timeout is dropped, so two captures never swap results.

const quote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

export function startWorkbenchMcp(ctx: MainContext): void {
  const pending = new Map<string, (reply: AppControlReply) => void>()
  let queue: Promise<unknown> = Promise.resolve()
  let bridge: Bridge | null = null
  let state: McpInfo['bridge'] = { state: 'starting', startedAt: null, problem: null }
  let lastCall: McpInfo['lastCall'] = null
  let calls = 0

  handle('appControlReply', (id, reply) => {
    pending.get(id)?.(reply)
    pending.delete(id)
  })

  const renderer = (command: AppControlCommand, timeoutMs = 20_000): Promise<AppControlReply> => {
    const run = async (): Promise<AppControlReply> => {
      const win = ctx.getWindow()
      if (!win || win.isDestroyed()) return { ok: false, code: 'no-window', message: '앱 창이 열려 있지 않습니다.', hint: '앱 창을 다시 열고 시도하세요.' }
      const id = randomUUID()
      // Hidden or minimized windows throttle timers; requests should not wait on that.
      win.webContents.setBackgroundThrottling(false)
      try {
        return await new Promise<AppControlReply>((resolve) => {
          const timer = setTimeout(() => {
            pending.delete(id)
            resolve({ ok: false, code: 'timeout', message: '앱 화면이 제때 응답하지 않았습니다.', hint: '앱 창이 열려 있는지 확인하고 다시 시도하세요.' })
          }, timeoutMs)
          pending.set(id, (reply) => {
            clearTimeout(timer)
            resolve(reply)
          })
          ctx.emit(EVENTS.appControl, { id, command })
        })
      } finally {
        if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(true)
      }
    }
    const result = queue.then(run, run)
    queue = result.catch(() => undefined)
    return result
  }

  const userData = app.getPath('userData')
  const appDir = app.getAppPath()
  const repo = dirname(appDir)
  const handler = createToolHandler({
    games: () => loadConfig().games,
    repo,
    python: 'python3',
    appVersion: app.getVersion(),
    renderer,
    gym: gymServiceFor(ctx), gymGodot: godotPathFor,
    reveal: () => {
      const win = ctx.getWindow()
      if (!win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      if (!win.isVisible()) win.showInactive()
    },
    captureWindow: async () => {
      const win = ctx.getWindow()
      if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return null
      // Bounded like every other wait inside a tool call, so the one-call-at-a-time queue always moves on.
      const image = await Promise.race([win.webContents.capturePage(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000))])
      return image && !image.isEmpty() ? image.toPNG().toString('base64') : null
    }
  })

  startBridge({
    userData,
    appVersion: app.getVersion(),
    handle: handler,
    onCall: (tool, ok) => {
      calls += 1
      lastCall = { at: new Date().toISOString(), tool, ok }
    }
  }).then((started) => {
    bridge = started
    state = { state: 'listening', startedAt: started.startedAt, problem: null }
  }, (error: unknown) => {
    state = { state: 'failed', startedAt: null, problem: error instanceof Error ? error.message : String(error) }
  })

  app.on('will-quit', () => {
    void bridge?.close()
    bridge = null
  })

  handle('getMcpInfo', (): McpInfo => {
    const script = join(appDir, MCP_SCRIPT)
    const server = `node ${quote(script)} --user-data ${quote(userData)}`
    return {
      bridge: state,
      discoveryFile: discoveryPath(userData),
      userData,
      appDir,
      server: { script, built: existsSync(script) },
      lastCall,
      calls,
      commands: {
        claude: `claude mcp add --scope user ${MCP_SERVER_NAME} -- ${server}`,
        codex: `codex mcp add ${MCP_SERVER_NAME} -- ${server}`,
        claudeCheck: `claude mcp get ${MCP_SERVER_NAME}`,
        codexCheck: `codex mcp get ${MCP_SERVER_NAME}`,
        build: `cd ${quote(appDir)} && npm run build`,
        start: `cd ${quote(appDir)} && npm run start`
      }
    }
  })
}
