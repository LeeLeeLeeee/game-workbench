import { app, BrowserWindow, dialog, type MessageBoxOptions, type MessageBoxSyncOptions } from 'electron'
import { dirname, join } from 'node:path'
import { registerAgentIpc } from './agents/ipc'
import { createAgentOrchestrator } from './agents/orchestrator'
import { assetOverview, productionProgress } from './assets/overview'
import { syncRegistrationGitignores } from './assets/registrationTransaction'
import { recoverAssetRegistrations } from './assets/transfer'
import { defaultTargets } from './targets'
import { registerAssetsIpc } from './assets/ipc'
import { configLoadWarning, loadConfig, registerConfigIpc } from './config'
import { createContext } from './context'
import { registerGymIpc } from './gym/ipc'
import { enableGym } from './gym/playConnection'
import { registerMakerIpc } from './maker/ipc'
import { registerRoomIpc } from './maker/roomIpc'
import { onRoomRuntimeBackup } from './maker/roomRuntime'
import { startWatchers, watchGame } from './watch'
import { startWorkbenchMcp } from './mcp'
import { registerAixelIpc } from './aixel/ipc'
import { quietWindow } from './quietWindow'
import { quietGodotEnv } from './infra/quietGodot'

// Tests point userData at a temp folder so they never touch the real config.
if (process.env.WB_USER_DATA) app.setPath('userData', process.env.WB_USER_DATA)
// W57a: a quiet start (window checks) stays out of the Dock and never comes to the front.
const quiet = quietWindow(process.env)
if (quiet.activationPolicy && process.platform === 'darwin') app.setActivationPolicy(quiet.activationPolicy)
// W57a2: and every Godot it starts stays behind too.
Object.assign(process.env, quietGodotEnv(process.env))

let mainWindow: BrowserWindow | null = null
const ctx = createContext(() => mainWindow)
let openGameId: string | null = null

function setOpenGame(gameId: string | null): void {
  openGameId = gameId
  watchGame(gameId === null ? null : loadConfig().games.find((game) => game.id === gameId) ?? null)
}

/** How long closing waits for the saves the screen still has. */
const FLUSH_BEFORE_CLOSE_MS = 3000
/** The window's waiting saves were sent (or the wait ran out): closing and quitting go on. */
let savesFlushed = false

/** Asks the page to send the saves it still has and waits for them, then `next` (close or quit again). */
async function flushThen(win: BrowserWindow, next: () => void): Promise<void> {
  try {
    await Promise.race([
      win.webContents.executeJavaScript('Promise.allSettled([window.wbFlushEffectSaves?.(), window.wbFlushRoomSaves?.()])'),
      new Promise((resolve) => setTimeout(resolve, FLUSH_BEFORE_CLOSE_MS))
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
  // One orchestrator for every agent run; the IPC modules get it here and never import each other.
  const agents = createAgentOrchestrator({ ctx, repoDir: dirname(app.getAppPath()), userDataDir: app.getPath('userData'), targets: defaultTargets(), assetOverview, productionProgress })
  let quitState: 'open' | 'flushing' | 'ready' = 'open'
  app.on('before-quit', (event) => {
    if (quitState === 'ready') return
    event.preventDefault()
    if (quitState === 'flushing') return
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
    const running = agents.running()
    if (running > 0) {
      const options: MessageBoxSyncOptions = {
        type: 'warning', title: 'Workbench 종료', message: '에이전트가 작업 중입니다.',
        detail: `앱을 종료하면 진행 중인 에이전트 작업 ${running}건이 멈춥니다.`,
        buttons: ['계속 작업', '앱 종료'], defaultId: 0, cancelId: 0, noLink: true
      }
      const response = win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
      if (response !== 1) return
    }
    quitState = 'flushing'
    const stop = async (): Promise<void> => {
      try { await agents.shutdown() } finally {
        quitState = 'ready'
        app.quit()
      }
    }
    if (win && !savesFlushed) void flushThen(win, () => void stop())
    else void stop()
  })
  process.on('exit', () => agents.killAll())
  onRoomRuntimeBackup((directory, files) => {
    const options: MessageBoxOptions = {
      type: 'info',
      title: '직접 고친 방 실행 파일',
      message: '직접 고친 방 실행 파일의 원본을 보관했습니다.',
      detail: `${files.join(', ')}\n\n보관 폴더\n${directory}`
    }
    const win = ctx.getWindow()
    const notice = win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
    void notice.catch((error: unknown) => console.warn('방 실행 파일 보관 안내를 열지 못했습니다.', error))
  })
  startWatchers(ctx)
  registerConfigIpc(ctx, agents, (games) => {
    watchGame(games.find((game) => game.id === openGameId) ?? null)
  }, enableGym, setOpenGame)
  registerAssetsIpc(agents)
  registerGymIpc(ctx, agents)
  registerMakerIpc(agents, ctx)
  registerRoomIpc(ctx)
  registerAgentIpc(agents)
  registerAixelIpc(ctx)
  startWorkbenchMcp(ctx)
  const win = createWindow()
  const warning = configLoadWarning()
  if (warning) win.webContents.once('did-finish-load', () => {
    void dialog.showMessageBox(win, {
      type: 'warning', title: 'Workbench 설정', message: '저장된 설정을 확인하세요.', detail: warning
    }).catch((error: unknown) => console.warn('Workbench 설정 경고를 열지 못했습니다.', error))
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
