import type { ChangedEvent, GymPlayEndedEvent, GymProgressEvent, WorkbenchApi } from './types'

/** Event methods of WorkbenchApi; every other method is an invoke channel. */
type EventMethod = 'onChanged' | 'onGymProgress' | 'onGymPlayEnded'

export type InvokeMethod = Exclude<keyof WorkbenchApi, EventMethod>

/** ipcMain.handle / ipcRenderer.invoke channel per WorkbenchApi method. Arguments are passed through in order. */
export const IPC = {
  getState: 'wb:get-state',
  addGame: 'wb:add-game',
  removeGame: 'wb:remove-game',
  setLast: 'wb:set-last',
  pickGodotPath: 'wb:pick-godot-path',
  setGodotPath: 'wb:set-godot-path',
  pickGamePath: 'wb:pick-game-path',
  getSettings: 'wb:get-settings',
  saveSettings: 'wb:save-settings',
  openGodotEditor: 'wb:open-godot-editor',
  revealInFinder: 'wb:reveal-in-finder',
  revealAddon: 'wb:reveal-addon',
  listCharacters: 'wb:list-characters',
  getCharacter: 'wb:get-character',
  setAssetJudgment: 'wb:set-asset-judgment',
  setAssetMemo: 'wb:set-asset-memo',
  setFps: 'wb:set-fps',
  listGymItems: 'wb:list-gym-items',
  getGymItem: 'wb:get-gym-item',
  gymPlay: 'wb:gym-play',
  gymSaveAttempt: 'wb:gym-save-attempt',
  gymRun: 'wb:gym-run',
  gymRunAll: 'wb:gym-run-all',
  gymCancelRunAll: 'wb:gym-cancel-run-all',
  gymReplay: 'wb:gym-replay',
  gymDeleteInput: 'wb:gym-delete-input',
  setGymJudgment: 'wb:set-gym-judgment',
  gymNewItem: 'wb:gym-new-item',
  gymLog: 'wb:gym-log'
} as const satisfies Record<InvokeMethod, string>

/** webContents.send / ipcRenderer.on channels (main → renderer). */
export const EVENTS = {
  changed: 'wb:changed',
  gymProgress: 'wb:gym-progress',
  gymPlayEnded: 'wb:gym-play-ended'
} as const

export interface EventPayloads {
  [EVENTS.changed]: ChangedEvent
  [EVENTS.gymProgress]: GymProgressEvent
  [EVENTS.gymPlayEnded]: GymPlayEndedEvent
}

export type EventChannel = keyof EventPayloads

/** Parameters / resolved return type of an invoke method, for typed ipcMain.handle wrappers. */
export type InvokeArgs<M extends InvokeMethod> = Parameters<WorkbenchApi[M]>
export type InvokeResult<M extends InvokeMethod> = Awaited<ReturnType<WorkbenchApi[M]>>
