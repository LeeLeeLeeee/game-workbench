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
  openAssetInAseprite: invoke('openAssetInAseprite'),
  revealAddon: invoke('revealAddon'),
  listCharacters: invoke('listCharacters'),
  getCharacter: invoke('getCharacter'),
  setAssetJudgment: invoke('setAssetJudgment'),
  setAssetMemo: invoke('setAssetMemo'),
  setFps: invoke('setFps'),
  animationList: invoke('animationList'),
  animationCreate: invoke('animationCreate'),
  animationRetry: invoke('animationRetry'),
  animationPublish: invoke('animationPublish'),
  animationOpen: invoke('animationOpen'),
  listGymItems: invoke('listGymItems'),
  getGymItem: invoke('getGymItem'),
  gymPlay: invoke('gymPlay'),
  gymSaveAttempt: invoke('gymSaveAttempt'),
  gymCombatRun: invoke('gymCombatRun'),
  gymArenaPlay: invoke('gymArenaPlay'),
  gymRun: invoke('gymRun'),
  gymRunAll: invoke('gymRunAll'),
  gymCancelRunAll: invoke('gymCancelRunAll'),
  gymReplay: invoke('gymReplay'),
  gymDeleteInput: invoke('gymDeleteInput'),
  setGymJudgment: invoke('setGymJudgment'),
  gymNewItem: invoke('gymNewItem'),
  gymLog: invoke('gymLog'),
  makerList: invoke('makerList'),
  makerMaterials: invoke('makerMaterials'),
  makerMapAssets: invoke('makerMapAssets'),
  makerGet: invoke('makerGet'),
  makerCreate: invoke('makerCreate'),
  makerRename: invoke('makerRename'),
  makerDelete: invoke('makerDelete'),
  makerRegister: invoke('makerRegister'),
  makerSaveSetup: invoke('makerSaveSetup'),
  makerSaveSkeleton: invoke('makerSaveSkeleton'),
  makerSaveItem: invoke('makerSaveItem'),
  makerSaveCriteria: invoke('makerSaveCriteria'),
  makerPreviewRequests: invoke('makerPreviewRequests'),
  makerSend: invoke('makerSend'),
  makerConfirm: invoke('makerConfirm'),
  makerRedo: invoke('makerRedo'),
  makerFix: invoke('makerFix'),
  makerPick: invoke('makerPick'),
  makerPresets: invoke('makerPresets'),
  makerSavePreset: invoke('makerSavePreset'),
  makerGameSettings: invoke('makerGameSettings'),
  makerSaveGameSettings: invoke('makerSaveGameSettings'),
  makerPoses: invoke('makerPoses'),
  makerSavePose: invoke('makerSavePose'),
  makerImage: invoke('makerImage'),
  makerJson: invoke('makerJson'),
  makerReadPalette: invoke('makerReadPalette'),
  makerPickPalette: invoke('makerPickPalette'),
  listPlayAssets: invoke('listPlayAssets'),
  createEffect: invoke('createEffect'),
  saveEffect: invoke('saveEffect'),
  importEffectSheet: invoke('importEffectSheet'),
  duplicateEffect: invoke('duplicateEffect'),
  deleteEffect: invoke('deleteEffect'),
  openEffectAseprite: invoke('openEffectAseprite'),
  createSkill: invoke('createSkill'),
  saveSkill: invoke('saveSkill'),
  deleteSkill: invoke('deleteSkill'),
  listExperiments: invoke('listExperiments'),
  getExperiment: invoke('getExperiment'),
  createExperiment: invoke('createExperiment'),
  saveExperimentRequest: invoke('saveExperimentRequest'),
  addExperimentFeedback: invoke('addExperimentFeedback'),
  setExperimentVerdict: invoke('setExperimentVerdict'),
  updateExperiment: invoke('updateExperiment'),
  duplicateExperiment: invoke('duplicateExperiment'),
  applyExperimentAttempt: invoke('applyExperimentAttempt'),
  getMcpInfo: invoke('getMcpInfo'),
  appControlReply: invoke('appControlReply'),
  onChanged: subscribe(EVENTS.changed),
  onGymProgress: subscribe(EVENTS.gymProgress),
  onGymPlayEnded: subscribe(EVENTS.gymPlayEnded),
  onAppControl: subscribe(EVENTS.appControl)
}

contextBridge.exposeInMainWorld('wb', api)
