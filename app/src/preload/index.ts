import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENTS, IPC, type EventChannel, type EventPayloads, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../shared/ipc'
import type { EventsApi, WorkbenchApi } from '../shared/contracts/api'

function invoke<M extends InvokeMethod>(method: M) {
  return (...args: InvokeArgs<M>): Promise<InvokeResult<M>> => ipcRenderer.invoke(IPC[method], ...args)
}

function subscribe<C extends EventChannel>(channel: C) {
  return (listener: (event: EventPayloads[C]) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: EventPayloads[C]): void => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
}

/** Methods whose answer the caller uses at once. */
const sync: Pick<WorkbenchApi, 'motionNameRules' | 'makerRoomDraft'> = {
  motionNameRules: () => ipcRenderer.sendSync(IPC.motionNameRules) as InvokeResult<'motionNameRules'>,
  makerRoomDraft: (...args) => ipcRenderer.sendSync(IPC.makerRoomDraft, ...args) as InvokeResult<'makerRoomDraft'>
}

const events: EventsApi = {
  onOpenRequest: subscribe(EVENTS.openRequest),
  onChanged: subscribe(EVENTS.changed),
  onAixelGodotImportFailed: subscribe(EVENTS.aixelGodotImportFailed),
  onGodotImportWait: subscribe(EVENTS.godotImportWait),
  onGameExportChanged: subscribe(EVENTS.gameExportChanged),
  onGymProgress: subscribe(EVENTS.gymProgress),
  onGymCombatProgress: subscribe(EVENTS.gymCombatProgress),
  onGymPlayEnded: subscribe(EVENTS.gymPlayEnded),
  onAppControl: subscribe(EVENTS.appControl),
  onAgentRun: subscribe(EVENTS.agentRun)
}

// One method per name in IPC: a new one needs its name there, its type in contracts/api.ts and its handler in main.
const methods = Object.fromEntries((Object.keys(IPC) as InvokeMethod[]).map((method) => [method, invoke(method)])) as unknown as Omit<WorkbenchApi, keyof EventsApi>

const api: WorkbenchApi = { ...methods, ...sync, ...events }

contextBridge.exposeInMainWorld('wb', api)
