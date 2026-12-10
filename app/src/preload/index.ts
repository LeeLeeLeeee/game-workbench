import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENTS, IPC, type EventChannel, type EventPayloads, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../shared/ipc'
import type { ConfigApi, AssetsApi, MakerApi, GymApi, AgentsApi, EventsApi, WorkbenchApi, AixelApi } from '../shared/contracts/api'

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

const config: ConfigApi = {
  getState: invoke('getState'),
  addGame: invoke('addGame'),
  renameGame: invoke('renameGame'),
  removeGame: invoke('removeGame'),
  setLast: invoke('setLast'),
  setOpenGame: invoke('setOpenGame'),
  pickGodotPath: invoke('pickGodotPath'),
  setGodotPath: invoke('setGodotPath'),
  pickGamePath: invoke('pickGamePath'),
  getSettings: invoke('getSettings'),
  saveSettings: invoke('saveSettings'),
  setGameGenre: invoke('setGameGenre'),
  openGodotEditor: invoke('openGodotEditor'),
  revealInFinder: invoke('revealInFinder'),
  revealAddon: invoke('revealAddon'),
  getMcpInfo: invoke('getMcpInfo'),
  appControlReply: invoke('appControlReply')
}

const assets: AssetsApi = {
  listCharacters: invoke('listCharacters'),
  assetSetRole: invoke('assetSetRole'),
  assetRename: invoke('assetRename'),
  assetSharesName: invoke('assetSharesName'),
  assetSetGameScale: invoke('assetSetGameScale'),
  gameCodeHandoff: invoke('gameCodeHandoff'),
  getCharacter: invoke('getCharacter'),
  setFps: invoke('setFps'),
  assetEffectsGet: invoke('assetEffectsGet'),
  assetEffectsSave: invoke('assetEffectsSave'),
  effectMaterialGet: invoke('effectMaterialGet'),
  effectMaterialMake: invoke('effectMaterialMake'),
  effectMaterialOpen: invoke('effectMaterialOpen'),
  assetOverview: invoke('assetOverview'),
  assetThumb: invoke('assetThumb'),
  cleanupList: invoke('cleanupList'),
  cleanupTrash: invoke('cleanupTrash'),
  saveHand: invoke('saveHand'),
  equipment: invoke('equipment'),
  saveEquipment: invoke('saveEquipment'),
  weaponItems: invoke('weaponItems'),
  saveItemCombat: invoke('saveItemCombat'),
  saveHurtboxes: invoke('saveHurtboxes'),
  saveReactions: invoke('saveReactions'),
  listPlayAssets: invoke('listPlayAssets'),
  skillNames: invoke('skillNames'),
  setSkillNames: invoke('setSkillNames'),
  skillNamesImportPreview: invoke('skillNamesImportPreview'),
  importSkillNames: invoke('importSkillNames'),
  importSound: invoke('importSound'),
  getSound: invoke('getSound'),
  saveSound: invoke('saveSound'),
  effectBakeStatus: invoke('effectBakeStatus'),
  bakeEffect: invoke('bakeEffect'),
  deleteEffect: invoke('deleteEffect'),
  createSkill: invoke('createSkill'),
  saveSkill: invoke('saveSkill'),
  deleteSkill: invoke('deleteSkill'),
  diagnoseExportExclusions: invoke('diagnoseExportExclusions'),
  listPaths: invoke('listPaths'),
  getPath: invoke('getPath'),
  getSkillPathLink: invoke('getSkillPathLink'),
  saveSkillPathLink: invoke('saveSkillPathLink'),
}

const maker: MakerApi = {
  makerMapAssets: invoke('makerMapAssets'),
  makerMapCompatibility: invoke('makerMapCompatibility'),
  makerRoomOpen: invoke('makerRoomOpen'),
  makerRoomCreate: invoke('makerRoomCreate'),
  makerRoomSave: invoke('makerRoomSave'),
  makerRoomImportPicture: invoke('makerRoomImportPicture'),
  makerRoomDraft: (...args) => ipcRenderer.sendSync(IPC.makerRoomDraft, ...args) as InvokeResult<'makerRoomDraft'>,
  makerRoomScene: invoke('makerRoomScene'),
  makerRoomAcknowledgeResize: invoke('makerRoomAcknowledgeResize'),
  makerRoomPublish: invoke('makerRoomPublish'),
  makerRoomVersionSave: invoke('makerRoomVersionSave'),
  makerRoomVersionTry: invoke('makerRoomVersionTry'),
  makerRoomVersionRead: invoke('makerRoomVersionRead'),
  makerRoomCheck: invoke('makerRoomCheck'),
  makerGet: invoke('makerGet'),
  makerCreate: invoke('makerCreate'),
  makerRename: invoke('makerRename'),
  makerDelete: invoke('makerDelete'),
  makerRegister: invoke('makerRegister'),
  makerRegistrationImages: invoke('makerRegistrationImages'),
  makerRestoreRegistration: invoke('makerRestoreRegistration'),
  makerFinish: invoke('makerFinish'),
  makerSaveSetup: invoke('makerSaveSetup'),
  makerReadRoomDoodle: invoke('makerReadRoomDoodle'),
  makerSaveRoomDoodle: invoke('makerSaveRoomDoodle'),
  makerSaveCriteria: invoke('makerSaveCriteria'),
  makerSaveOptions: invoke('makerSaveOptions'),
  makerStyleRefs: invoke('makerStyleRefs'),
  makerPreviewRequests: invoke('makerPreviewRequests'),
  makerSend: invoke('makerSend'),
  makerConfirm: invoke('makerConfirm'),
  makerMapTerrain: invoke('makerMapTerrain'),
  makerRedo: invoke('makerRedo'),
  makerFix: invoke('makerFix'),
  makerPick: invoke('makerPick'),
  makerGameSettings: invoke('makerGameSettings'),
  makerDefaults: invoke('makerDefaults'),
  makerSaveGameSettings: invoke('makerSaveGameSettings'),
  makerImage: invoke('makerImage'),
  makerJson: invoke('makerJson'),
  makerPickPalette: invoke('makerPickPalette'),
  makerSearchRegistration: invoke('makerSearchRegistration'),
  makerLinkRegistration: invoke('makerLinkRegistration'),
  makerCreateAlternative: invoke('makerCreateAlternative'),
  makerOpenDesignMarkup: invoke('makerOpenDesignMarkup'),
  makerSaveDesignMarkup: invoke('makerSaveDesignMarkup'),
  makerRedoDesignMarkup: invoke('makerRedoDesignMarkup'),
  makerCompareDesignMarkup: invoke('makerCompareDesignMarkup'),
}

const gym: GymApi = {
  listGymItems: invoke('listGymItems'),
  gymCaptureSnapshot: invoke('gymCaptureSnapshot'),
  gymReadSnapshot: invoke('gymReadSnapshot'),
  getGymItem: invoke('getGymItem'),
  gymPlay: invoke('gymPlay'),
  gymSaveAttempt: invoke('gymSaveAttempt'),
  gymArenaPlay: invoke('gymArenaPlay'),
  gymCombatRun: invoke('gymCombatRun'),
  saveSkillChecks: invoke('saveSkillChecks'),
  gymCombatPrepare: invoke('gymCombatPrepare'),
  gymCombatCancel: invoke('gymCombatCancel'),
  gymRun: invoke('gymRun'),
  gymRunAll: invoke('gymRunAll'),
  gymBugList: invoke('gymBugList'),
  gymBugSave: invoke('gymBugSave'),
  gymBugRequestFix: invoke('gymBugRequestFix'),
  gymRunFixedBugs: invoke('gymRunFixedBugs'),
  gymCancelRunAll: invoke('gymCancelRunAll'),
  gymReplay: invoke('gymReplay'),
  getGymInput: invoke('getGymInput'),
  gymForkInput: invoke('gymForkInput'),
  gymRunInput: invoke('gymRunInput'),
  gymReplayInput: invoke('gymReplayInput'),
  gymPlayConnection: invoke('gymPlayConnection'),
  gymPlayConnect: invoke('gymPlayConnect'),
  playAddon: invoke('playAddon'),
  playAddonUpdate: invoke('playAddonUpdate'),
  playAddonRestore: invoke('playAddonRestore'),
  gymAddon: invoke('gymAddon'),
  gymEnable: invoke('gymEnable'),
  gymWiringRequest: invoke('gymWiringRequest'),
  gymWiringCheck: invoke('gymWiringCheck'),
  gymSkillAgentReport: invoke('gymSkillAgentReport'),
  gymLogicAgentReport: invoke('gymLogicAgentReport'),
  gymSaveConditionRequest: invoke('gymSaveConditionRequest'),
  gymSkillBoxParts: invoke('gymSkillBoxParts'),
  gymProposeSkillBoxes: invoke('gymProposeSkillBoxes'),
  gymSkillLook: invoke('gymSkillLook'),
  gymReadSkillLook: invoke('gymReadSkillLook'),
  gymDeleteInput: invoke('gymDeleteInput'),
  setGymJudgment: invoke('setGymJudgment'),
  gymNewItem: invoke('gymNewItem'),
  gymLog: invoke('gymLog'),
  labList: invoke('labList'),
  labSave: invoke('labSave'),
  labDelete: invoke('labDelete'),
  listExperiments: invoke('listExperiments'),
  getExperiment: invoke('getExperiment'),
  deleteExperimentAttempt: invoke('deleteExperimentAttempt'),
  createExperiment: invoke('createExperiment'),
  saveExperimentRequest: invoke('saveExperimentRequest'),
  addExperimentFeedback: invoke('addExperimentFeedback'),
  setExperimentVerdict: invoke('setExperimentVerdict'),
  updateExperiment: invoke('updateExperiment'),
  duplicateExperiment: invoke('duplicateExperiment'),
  applyExperimentAttempt: invoke('applyExperimentAttempt'),
  adoptExperimentAttempt: invoke('adoptExperimentAttempt')
}

const agents: AgentsApi = {
  agentRunStart: invoke('agentRunStart'),
  agentRunStop: invoke('agentRunStop'),
  agentRunGet: invoke('agentRunGet'),
  agentRunLog: invoke('agentRunLog'),
  agentWaiting: invoke('agentWaiting'),
  todoList: invoke('todoList'),
  getTeamRoster: invoke('getTeamRoster'),
  sendToTeam: invoke('sendToTeam'),
  getAgentUsage: invoke('getAgentUsage'),
  getAgentSettings: invoke('getAgentSettings'),
  saveAgentSettings: invoke('saveAgentSettings'),
  agentModels: invoke('agentModels'),
  agentModelsRefresh: invoke('agentModelsRefresh'),
  agentRunEnqueue: invoke('agentRunEnqueue')
}

const events: EventsApi = {
  onChanged: subscribe(EVENTS.changed),
  onGymProgress: subscribe(EVENTS.gymProgress),
  onGymCombatProgress: subscribe(EVENTS.gymCombatProgress),
  onGymPlayEnded: subscribe(EVENTS.gymPlayEnded),
  onAppControl: subscribe(EVENTS.appControl),
  onAgentRun: subscribe(EVENTS.agentRun)
}

const aixel: AixelApi = {
  aixelSettings: invoke('aixelSettings'),
  aixelPickLibrary: invoke('aixelPickLibrary'),
  aixelSetProfileAuto: invoke('aixelSetProfileAuto'),
  aixelLibrary: invoke('aixelLibrary'),
  aixelImage: invoke('aixelImage'),
  aixelPlan: invoke('aixelPlan'),
  aixelApply: invoke('aixelApply'),
  aixelNotices: invoke('aixelNotices'),
  aixelWriteProfile: invoke('aixelWriteProfile'),
  aixelPalettes: invoke('aixelPalettes'),
  aixelUsePalette: invoke('aixelUsePalette'),
  aixelManagedLock: invoke('aixelManagedLock'),
  migrationList: invoke('migrationList'),
  migrationPickCopy: invoke('migrationPickCopy'),
  migrationConfirmOriginal: invoke('migrationConfirmOriginal'),
  migrationPickLibrary: invoke('migrationPickLibrary'),
  migrationBatch: invoke('migrationBatch'),
  aixelInstalledSummary: invoke('aixelInstalledSummary')
}

const api: WorkbenchApi = {
  config, assets, maker, gym, agents, events, aixel,
  ...config, ...assets, ...maker, ...gym, ...agents, ...events, ...aixel
}

contextBridge.exposeInMainWorld('wb', api)
