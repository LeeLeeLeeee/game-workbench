import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENTS, IPC, type EventChannel, type EventPayloads, type InvokeArgs, type InvokeMethod, type InvokeResult } from '../shared/ipc'
import type { ConfigApi, AssetsApi, MakerApi, GymApi, AgentsApi, EventsApi, WorkbenchApi } from '../shared/contracts/api'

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
  pickGodotPath: invoke('pickGodotPath'),
  setGodotPath: invoke('setGodotPath'),
  pickGamePath: invoke('pickGamePath'),
  getSettings: invoke('getSettings'),
  saveSettings: invoke('saveSettings'),
  openGodotEditor: invoke('openGodotEditor'),
  revealInFinder: invoke('revealInFinder'),
  revealAddon: invoke('revealAddon'),
  getMcpInfo: invoke('getMcpInfo'),
  appControlReply: invoke('appControlReply')
}

const assets: AssetsApi = {
  openAssetInAseprite: invoke('openAssetInAseprite'),
  listCharacters: invoke('listCharacters'),
  getCharacter: invoke('getCharacter'),
  setFps: invoke('setFps'),
  assetEffectsGet: invoke('assetEffectsGet'),
  assetEffectsSave: invoke('assetEffectsSave'),
  effectMaterialGet: invoke('effectMaterialGet'),
  effectMaterialMake: invoke('effectMaterialMake'),
  effectMaterialOpen: invoke('effectMaterialOpen'),
  animationPoseOpen: invoke('animationPoseOpen'),
  animationPoseClose: invoke('animationPoseClose'),
  animationPoseRender: invoke('animationPoseRender'),
  animationPoseCheck: invoke('animationPoseCheck'),
  animationPoseSaveTip: invoke('animationPoseSaveTip'),
  animationList: invoke('animationList'),
  assetOverview: invoke('assetOverview'),
  assetThumb: invoke('assetThumb'),
  animationGet: invoke('animationGet'),
  animationReviewReference: invoke('animationReviewReference'),
  animationScopeBaseline: invoke('animationScopeBaseline'),
  animationCreate: invoke('animationCreate'),
  animationRetry: invoke('animationRetry'),
  animationPublish: invoke('animationPublish'),
  animationOpen: invoke('animationOpen'),
  animationDelete: invoke('animationDelete'),
  cleanupList: invoke('cleanupList'),
  cleanupTrash: invoke('cleanupTrash'),
  saveHurtboxes: invoke('saveHurtboxes'),
  listPlayAssets: invoke('listPlayAssets'),
  importSound: invoke('importSound'),
  getSound: invoke('getSound'),
  saveSound: invoke('saveSound'),
  createEffect: invoke('createEffect'),
  saveEffect: invoke('saveEffect'),
  effectBakeStatus: invoke('effectBakeStatus'),
  bakeEffect: invoke('bakeEffect'),
  importEffectSheet: invoke('importEffectSheet'),
  duplicateEffect: invoke('duplicateEffect'),
  deleteEffect: invoke('deleteEffect'),
  openEffectAseprite: invoke('openEffectAseprite'),
  createSkill: invoke('createSkill'),
  saveSkill: invoke('saveSkill'),
  deleteSkill: invoke('deleteSkill'),
  diagnoseExportExclusions: invoke('diagnoseExportExclusions'),
  listPaths: invoke('listPaths'),
  getPath: invoke('getPath'),
  savePath: invoke('savePath'),
  getSkillPathLink: invoke('getSkillPathLink'),
  saveSkillPathLink: invoke('saveSkillPathLink'),
  exportPathEffect: invoke('exportPathEffect')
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
  makerMaterials: invoke('makerMaterials'),
  makerGet: invoke('makerGet'),
  makerCreate: invoke('makerCreate'),
  makerRename: invoke('makerRename'),
  makerDelete: invoke('makerDelete'),
  makerRegister: invoke('makerRegister'),
  makerRegistrationImages: invoke('makerRegistrationImages'),
  makerRestoreCharacterBasis: invoke('makerRestoreCharacterBasis'),
  makerCopyCharacter: invoke('makerCopyCharacter'),
  makerRestoreRegistration: invoke('makerRestoreRegistration'),
  makerFinish: invoke('makerFinish'),
  makerSaveSetup: invoke('makerSaveSetup'),
  makerSaveSkeleton: invoke('makerSaveSkeleton'),
  makerChangeSkeleton: invoke('makerChangeSkeleton'),
  makerSaveCriteria: invoke('makerSaveCriteria'),
  makerSaveOptions: invoke('makerSaveOptions'),
  makerStyleRefs: invoke('makerStyleRefs'),
  makerPreviewRequests: invoke('makerPreviewRequests'),
  makerSend: invoke('makerSend'),
  makerConfirm: invoke('makerConfirm'),
  makerMapTerrain: invoke('makerMapTerrain'),
  makerRedo: invoke('makerRedo'),
  makerInspectTileset: invoke('makerInspectTileset'),
  makerApplyTileTransform: invoke('makerApplyTileTransform'),
  makerFix: invoke('makerFix'),
  makerSaveTilesetWeights: invoke('makerSaveTilesetWeights'),
  makerApplyPartMoves: invoke('makerApplyPartMoves'),
  makerPick: invoke('makerPick'),
  makerTouchWallOutline: invoke('makerTouchWallOutline'),
  makerPresets: invoke('makerPresets'),
  makerSavePreset: invoke('makerSavePreset'),
  makerGameSettings: invoke('makerGameSettings'),
  makerDefaults: invoke('makerDefaults'),
  makerSaveGameSettings: invoke('makerSaveGameSettings'),
  makerPoses: invoke('makerPoses'),
  makerSavePose: invoke('makerSavePose'),
  makerImage: invoke('makerImage'),
  makerJson: invoke('makerJson'),
  makerReadPalette: invoke('makerReadPalette'),
  makerPickPalette: invoke('makerPickPalette'),
  makerSearchRegistration: invoke('makerSearchRegistration'),
  makerLinkRegistration: invoke('makerLinkRegistration'),
  makerCreateAlternative: invoke('makerCreateAlternative'),
  makerCreateDefaultPalette: invoke('makerCreateDefaultPalette'),
  makerOpenDesignMarkup: invoke('makerOpenDesignMarkup'),
  makerSaveDesignMarkup: invoke('makerSaveDesignMarkup'),
  makerRedoDesignMarkup: invoke('makerRedoDesignMarkup'),
  makerCompareDesignMarkup: invoke('makerCompareDesignMarkup'),
  makerOpenTouchMarkup: invoke('makerOpenTouchMarkup'),
  makerSaveTouchMarkup: invoke('makerSaveTouchMarkup'),
  makerRedoTouchMarkup: invoke('makerRedoTouchMarkup'),
  makerCompareTouchMarkup: invoke('makerCompareTouchMarkup'),
  makerReflectTouchAseprite: invoke('makerReflectTouchAseprite')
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
  listExperiments: invoke('listExperiments'),
  getExperiment: invoke('getExperiment'),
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
  agentModelsRefresh: invoke('agentModelsRefresh')
}

const events: EventsApi = {
  onChanged: subscribe(EVENTS.changed),
  onGymProgress: subscribe(EVENTS.gymProgress),
  onGymCombatProgress: subscribe(EVENTS.gymCombatProgress),
  onGymPlayEnded: subscribe(EVENTS.gymPlayEnded),
  onAppControl: subscribe(EVENTS.appControl),
  onAgentRun: subscribe(EVENTS.agentRun)
}

const api: WorkbenchApi = {
  config, assets, maker, gym, agents, events,
  ...config, ...assets, ...maker, ...gym, ...agents, ...events
}

contextBridge.exposeInMainWorld('wb', api)
