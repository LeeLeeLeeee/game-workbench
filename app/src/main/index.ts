import { app, BrowserWindow } from 'electron'
import { dirname, join } from 'node:path'
import { registerAgentIpc } from './agents/ipc'
import { createAgentOrchestrator } from './agents/orchestrator'
import { assetOverview } from './assets/overview'
import { syncRegistrationGitignores } from './assets/registrationTransaction'
import { recoverAssetRegistrations } from './assets/transfer'
import { recoverCharacterEdits } from './maker/characterEditTransaction'
import { defaultTargets } from './targets'
import { registerAssetsIpc } from './assets/ipc'
import { loadConfig, registerConfigIpc } from './config'
import { createContext } from './context'
import { registerGymIpc } from './gym/ipc'
import { registerMakerIpc } from './maker/ipc'
import { registerRoomIpc } from './maker/roomIpc'
import { configureAsepriteBridge, syncAsepriteHosts } from './maker/asepriteBridge'
import { runReview } from './agents/review'
import { startWatchers, syncWatchers } from './watch'
import { startWorkbenchMcp } from './mcp'

// Tests point userData at a temp folder so they never touch the real config.
if (process.env.WB_USER_DATA) app.setPath('userData', process.env.WB_USER_DATA)

let mainWindow: BrowserWindow | null = null
const ctx = createContext(() => mainWindow)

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

// Quitting (the menu, Cmd+Q, app.quit()) waits for the window's saves first; closing the window does too.
app.on('before-quit', (event) => {
  const win = mainWindow
  if (savesFlushed || win === null || win.isDestroyed()) return
  event.preventDefault()
  void flushThen(win, () => app.quit())
})

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#000000',
    title: 'Workbench',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  savesFlushed = false
  const win = mainWindow
  win.on('close', (event) => {
    if (savesFlushed) return
    event.preventDefault()
    void flushThen(win, () => { if (!win.isDestroyed()) win.close() })
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
    return
  }
  void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  configureAsepriteBridge(join(app.getAppPath(), '..'), runReview)
  const games = loadConfig().games
  syncRegistrationGitignores(games)
  recoverAssetRegistrations(games)
  recoverCharacterEdits(games)
  // One orchestrator for every agent run; the IPC modules get it here and never import each other.
  const agents = createAgentOrchestrator({ ctx, repoDir: dirname(app.getAppPath()), userDataDir: app.getPath('userData'), targets: defaultTargets(), assetOverview })
  // The game list at start and after each change: the Aseprite bridge hosts, then the file watchers.
  registerConfigIpc(ctx, agents.reviewCount, (games) => { syncAsepriteHosts(games); syncWatchers(games) })
  registerAssetsIpc(agents)
  registerGymIpc(ctx, agents)
  registerMakerIpc(agents, ctx)
  registerRoomIpc(ctx)
  registerAgentIpc(agents)
  startWatchers(ctx)
  startWorkbenchMcp(ctx)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
