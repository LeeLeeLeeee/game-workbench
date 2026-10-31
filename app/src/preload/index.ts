import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENTS, IPC, type EventChannel, type EventPayloads, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../shared/ipc'
import type { WorkbenchApi } from '../shared/types'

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

const api: WorkbenchApi = {
  getState: invoke('getState'),
  addGame: invoke('addGame'),
  removeGame: invoke('removeGame'),
  setLast: invoke('setLast'),
  pickGodotPath: invoke('pickGodotPath'),
  setGodotPath: invoke('setGodotPath'),
  pickGamePath: invoke('pickGamePath'),
  getSettings: invoke('getSettings'),
  saveSettings: invoke('saveSettings'),
  openGodotEditor: invoke('openGodotEditor'),
  revealInFinder: invoke('revealInFinder'),
  revealAddon: invoke('revealAddon'),
  listCharacters: invoke('listCharacters'),
  getCharacter: invoke('getCharacter'),
  setAssetJudgment: invoke('setAssetJudgment'),
  setAssetMemo: invoke('setAssetMemo'),
  setFps: invoke('setFps'),
  listGymItems: invoke('listGymItems'),
  getGymItem: invoke('getGymItem'),
  gymPlay: invoke('gymPlay'),
  gymSaveAttempt: invoke('gymSaveAttempt'),
  gymRun: invoke('gymRun'),
  gymRunAll: invoke('gymRunAll'),
  gymCancelRunAll: invoke('gymCancelRunAll'),
  gymReplay: invoke('gymReplay'),
  gymDeleteInput: invoke('gymDeleteInput'),
  setGymJudgment: invoke('setGymJudgment'),
  gymNewItem: invoke('gymNewItem'),
  gymLog: invoke('gymLog'),
  onChanged: subscribe(EVENTS.changed),
  onGymProgress: subscribe(EVENTS.gymProgress),
  onGymPlayEnded: subscribe(EVENTS.gymPlayEnded)
}

contextBridge.exposeInMainWorld('wb', api)
