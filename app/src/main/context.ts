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

/** Requests that write game files, by their names. */
export const WRITES = /^(?:add|adopt|apply|create|delete|import|save|set)|(?:Apply|Create|Delete|Edit|Make|New|Publish|Remove|Rename|Restore|Save|Set|Trash)(?=[A-Z]|$)/
let written = (): void => undefined
/** Called after each request that wrote game files. */
export function onWritten(listener: () => void): void {
  written = listener
}

/** Typed ipcMain.handle for one WorkbenchApi method. */
export function handle<M extends InvokeMethod>(
  method: M,
  fn: (...args: InvokeArgs<M>) => InvokeResult<M> | Promise<InvokeResult<M>>
): void {
  const call = (_event: unknown, ...args: unknown[]) => fn(...(args as InvokeArgs<M>))
  ipcMain.handle(IPC[method], !WRITES.test(method) ? call : (...args) => {
    let result: ReturnType<typeof call> | undefined
    try {
      result = call(...args)
    } finally {
      if (!(result instanceof Promise)) written()
    }
    return result instanceof Promise ? result.finally(written) : result
  })
}
