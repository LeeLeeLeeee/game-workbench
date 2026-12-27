import { app, BrowserWindow, dialog, screen, type MessageBoxOptions, type MessageBoxSyncOptions } from 'electron'
import { dirname, join } from 'node:path'
import { createTodoReader } from './maker/todoReader'
import { registerAgentIpc } from './agents/ipc'
import { createAgentOrchestrator } from './agents/orchestrator'
import { assetOverview, productionProgress } from './assets/overview'
import { syncRegistrationGitignores } from './assets/registrationTransaction'
import { recoverAssetRegistrations } from './assets/transfer'
import { recoverRemovedAssets } from './assets/assetRemoval'
import { defaultTargets } from './targets'
import { registerAssetsIpc } from './assets/ipc'
import { configLoadWarning, loadConfig, registerConfigIpc } from './config'
import { setWorkArea } from './infra/gameWindow'
import { createContext, handle, onWritten } from './context'
import { parseOpenRequest, readOpenValue, resolveOpenRequest } from './openRequest'
import { EVENTS } from '../shared/ipc'
import { FLUSH_SAVES_MS } from '../shared/openRequest'
import { registerGymIpc } from './gym/ipc'
import { enableGym } from './gym/playConnection'
import { registerMakerIpc } from './maker/ipc'
import { registerPlannedIpc } from './maker/plannedIpc'
import { registerRoomIpc } from './maker/roomIpc'
import { onRoomRuntimeBackup, roomRuntimeBackupDetail } from './maker/roomRuntime'
import { lookNow, startWatchers, watchGame } from './watch'
import { startWorkbenchMcp } from './mcp'
import { registerAixelIpc } from './aixel/ipc'
import { quietWindow } from './quietWindow'
import { quietGodotEnv } from './infra/quietGodot'
import { killHeadlessGodot } from './infra/godotRunner'
import { runningGameExports, stopGameExports } from './gameExport'

// Tests point userData at a temp folder so they never touch the real config.
if (process.env.WB_USER_DATA) app.setPath('userData', process.env.WB_USER_DATA)
const openValue = readOpenValue(process.env.GW_OPEN)
let pendingOpen = parseOpenRequest(openValue)
const handoff = process.env.GW_OPEN_HANDOFF === '1'
delete process.env.GW_OPEN
delete process.env.GW_OPEN_HANDOFF
const ownsWindow = app.requestSingleInstanceLock(pendingOpen ? { open: openValue } : {})
if (handoff) process.exit(ownsWindow ? 3 : 0)
if (!ownsWindow) process.exit(0)

// A quiet start (window checks) stays out of the Dock and never comes to the front.
const quiet = quietWindow(process.env)
if (quiet.activationPolicy && process.platform === 'darwin') app.setActivationPolicy(quiet.activationPolicy)
// W57a2: and every Godot it starts stays behind too.
Object.assign(process.env, quietGodotEnv(process.env))

let mainWindow: BrowserWindow | null = null
const ctx = createContext(() => mainWindow)
let openGameId: string | null = null

app.on('second-instance', (_event, _args, _cwd, data) => {
  const request = parseOpenRequest(data && typeof data === 'object' && 'open' in data ? data.open : null)
  if (!request) return
  pendingOpen = request
  if (!app.isReady()) return
  const win = mainWindow ?? createWindow()
  if (quiet.quiet) win.showInactive()
  else {
    if (win.isMinimized()) win.restore()
    if (process.platform === 'darwin') app.focus({ steal: true })
    win.show()
    win.focus()
  }
  ctx.emit(EVENTS.openRequest, undefined)
})

function setOpenGame(gameId: string | null): void {
  openGameId = gameId
  watchGame(gameId === null ? null : loadConfig().games.find((game) => game.id === gameId) ?? null)
}

/** The window's waiting saves were sent (or the wait ran out): closing and quitting go on. */
let savesFlushed = false

/** Asks the page to send the saves it still has and waits for them, then `next` (close or quit again). */
async function flushThen(win: BrowserWindow, next: () => void): Promise<void> {
  try {
    await Promise.race([
      win.webContents.executeJavaScript('window.wbFlushSaves?.()'),
      new Promise((resolve) => setTimeout(resolve, FLUSH_SAVES_MS))
    ])
  } catch { /* A page that cannot answer has nothing to wait for. */ }
  savesFlushed = true
  next()
}

// App icon for the dev run (no packaging config yet): window icon and macOS Dock.
const appIcon = join(app.getAppPath(), 'resources', 'icon.png')

function createWindow(): BrowserWindow {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#000000',
    title: 'Workbench',
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    ...quiet.windowOptions
  })
  if (quiet.quiet) {
    // Transparent, so it must not catch the person's clicks either; Playwright's input goes in through CDP.
    mainWindow.setIgnoreMouseEvents(true)
    mainWindow.showInactive()
  }
  savesFlushed = false
  const win = mainWindow
  win.on('close', (event) => {
    if (savesFlushed) return
    event.preventDefault()
    void flushThen(win, () => { if (!win.isDestroyed()) win.close() })
  })
  win.on('closed', () => {
    mainWindow = null
    setOpenGame(null)
  })
  win.webContents.on('render-process-gone', () => setOpenGame(null))

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.setIcon(appIcon)
  const games = loadConfig().games
  syncRegistrationGitignores(games)
  recoverAssetRegistrations(games)
  recoverRemovedAssets(games)
  // One orchestrator for every agent run; the IPC modules get it here and never import each other.
  const agents = createAgentOrchestrator({ ctx, repoDir: dirname(app.getAppPath()), userDataDir: app.getPath('userData'), targets: defaultTargets(), assetOverview, productionProgress })
  let quitState: 'open' | 'flushing' | 'ready' = 'open'
  app.on('before-quit', (event) => {
    if (quitState === 'ready') return
    event.preventDefault()
    if (quitState === 'flushing') return
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
    const running = agents.running()
    const exporting = runningGameExports()
    if (running + exporting > 0) {
      const work = [running > 0 && `에이전트 작업 ${running}건`, exporting > 0 && `게임 내보내기 ${exporting}건`].filter(Boolean).join('과 ')
      const options: MessageBoxSyncOptions = {
        type: 'warning', title: '앱 닫기', message: `앱을 닫으면 ${work}이 멈춥니다.`,
        buttons: ['계속 작업', '앱 닫기'], defaultId: 0, cancelId: 0, noLink: true
      }
      const response = win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
      if (response !== 1) return
    }
    quitState = 'flushing'
    const stop = async (): Promise<void> => {
      try { await Promise.all([agents.shutdown(), stopGameExports()]) } finally {
        quitState = 'ready'
        app.quit()
      }
    }
    if (win && !savesFlushed) void flushThen(win, () => void stop())
    else void stop()
  })
  process.on('exit', () => { agents.killAll(); killHeadlessGodot() })
  onRoomRuntimeBackup((directory, files, game) => {
    const options: MessageBoxOptions = {
      type: 'info',
      title: '방 실행 파일 보관',
      message: '직접 고친 원본 보관됨',
      detail: roomRuntimeBackupDetail(directory, files, game)
    }
    const win = ctx.getWindow()
    const notice = win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
    void notice.catch((error: unknown) => console.warn('방 실행 파일 보관 안내를 열지 못했습니다.', error))
  })
  handle('takeOpenRequest', () => {
    if (!pendingOpen) return null
    const request = pendingOpen
    pendingOpen = null
    const config = loadConfig()
    return resolveOpenRequest(request, config.games, openGameId ?? config.last.gameId)
  })
  startWatchers(ctx)
  onWritten(lookNow)
  setWorkArea(() => {
    const { workAreaSize: { width, height }, scaleFactor } = screen.getPrimaryDisplay()
    return { width: width * scaleFactor, height: height * scaleFactor }
  })
  registerConfigIpc(ctx, agents, (games) => {
    watchGame(games.find((game) => game.id === openGameId) ?? null)
  }, enableGym, setOpenGame)
  registerAssetsIpc(agents)
  registerGymIpc(ctx, agents)
  registerMakerIpc(agents, ctx)
  registerRoomIpc(ctx)
  registerPlannedIpc()
  registerAgentIpc(agents, createTodoReader(agents))
  registerAixelIpc(ctx)
  startWorkbenchMcp(ctx)
  const win = mainWindow ?? createWindow()
  const warning = configLoadWarning()
  if (warning) win.webContents.once('did-finish-load', () => {
    void dialog.showMessageBox(win, {
      type: 'warning', title: '게임 설정', message: '저장된 설정 확인 필요', detail: warning
    }).catch((error: unknown) => console.warn('Workbench 설정 경고를 열지 못했습니다.', error))
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
