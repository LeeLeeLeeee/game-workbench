import { ipcMain, type BrowserWindow } from 'electron'
import { IPC, type EventChannel, type EventPayloads, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../shared/ipc'

/** Shared by every register*Ipc / startWatchers call. */
export interface MainContext {
  /** The single app window; null before creation or after close. */
  getWindow(): BrowserWindow | null
  /** Sends a typed event to the renderer; no-op without a window. */
  emit<C extends EventChannel>(channel: C, payload: EventPayloads[C]): void
}

export function createContext(getWindow: () => BrowserWindow | null): MainContext {
  return {
    getWindow,
    emit(channel, payload) {
      const win = getWindow()
      if (!win || win.isDestroyed()) return
      win.webContents.send(channel, payload)
    }
  }
}

/** Typed ipcMain.handle for one WorkbenchApi method. */
export function handle<M extends InvokeMethod>(
  method: M,
  fn: (...args: InvokeArgs<M>) => InvokeResult<M> | Promise<InvokeResult<M>>
): void {
  ipcMain.handle(IPC[method], (_event, ...args: unknown[]) => fn(...(args as InvokeArgs<M>)))
}
