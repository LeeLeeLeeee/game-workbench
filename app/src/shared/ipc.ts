import type { AgentRunView } from './agents'
import type { AppControlRequest, ChangedEvent, GymPlayEndedEvent, GymProgressEvent, WorkbenchApi } from './types'

/** Event methods of WorkbenchApi; every other method is an invoke channel. */
type EventMethod = 'onChanged' | 'onGymProgress' | 'onGymPlayEnded' | 'onAppControl' | 'onAgentRun'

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
  openAssetInAseprite: 'wb:open-asset-in-aseprite',
  revealAddon: 'wb:reveal-addon',
  listCharacters: 'wb:list-characters',
  getCharacter: 'wb:get-character',
  setFps: 'wb:set-fps',
  animationList: 'wb:animation-list',
  assetOverview: 'wb:asset-overview',
  assetThumb: 'wb:asset-thumb',
  animationGet: 'wb:animation-get',
  animationCreate: 'wb:animation-create',
  animationRetry: 'wb:animation-retry',
  animationPublish: 'wb:animation-publish',
  animationOpen: 'wb:animation-open',
  animationDelete: 'wb:animation-delete',
  cleanupList: 'wb:cleanup-list',
  cleanupTrash: 'wb:cleanup-trash',
  listGymItems: 'wb:list-gym-items',
  getGymItem: 'wb:get-gym-item',
  gymPlay: 'wb:gym-play',
  gymSaveAttempt: 'wb:gym-save-attempt',
  gymCombatRun: 'wb:gym-combat-run',
  gymArenaPlay: 'wb:gym-arena-play',
  gymRun: 'wb:gym-run',
  gymRunAll: 'wb:gym-run-all',
  gymBugList: 'wb:gym-bug-list',
  gymBugSave: 'wb:gym-bug-save',
  gymBugRequestFix: 'wb:gym-bug-request-fix',
  gymRunFixedBugs: 'wb:gym-run-fixed-bugs',
  gymCancelRunAll: 'wb:gym-cancel-run-all',
  gymReplay: 'wb:gym-replay',
  gymDeleteInput: 'wb:gym-delete-input',
  setGymJudgment: 'wb:set-gym-judgment',
  gymNewItem: 'wb:gym-new-item',
  gymLog: 'wb:gym-log',
  makerMaterials: 'wb:maker-materials',
  makerMapAssets: 'wb:maker-map-assets',
  makerDefaults: 'wb:maker-defaults',
  makerGet: 'wb:maker-get',
  makerCreate: 'wb:maker-create',
  makerRename: 'wb:maker-rename',
  makerDelete: 'wb:maker-delete',
  makerRegister: 'wb:maker-register',
  makerFinish: 'wb:maker-finish',
  makerSaveSetup: 'wb:maker-save-setup',
  makerSaveSkeleton: 'wb:maker-save-skeleton',
  makerChangeSkeleton: 'wb:maker-change-skeleton',
  makerSaveItem: 'wb:maker-save-item',
  makerSaveCriteria: 'wb:maker-save-criteria',
  makerSaveOptions: 'wb:maker-save-options',
  makerStyleRefs: 'wb:maker-style-refs',
  makerPreviewRequests: 'wb:maker-preview-requests',
  makerSend: 'wb:maker-send',
  makerConfirm: 'wb:maker-confirm',
  makerRedo: 'wb:maker-redo',
  makerFix: 'wb:maker-fix',
  makerApplyPartMoves: 'wb:maker-apply-part-moves',
  makerPick: 'wb:maker-pick',
  makerPresets: 'wb:maker-presets',
  makerSavePreset: 'wb:maker-save-preset',
  makerGameSettings: 'wb:maker-game-settings',
  makerSaveGameSettings: 'wb:maker-save-game-settings',
  makerPoses: 'wb:maker-poses',
  makerSavePose: 'wb:maker-save-pose',
  makerImage: 'wb:maker-image',
  makerJson: 'wb:maker-json',
  makerReadPalette: 'wb:maker-read-palette',
  makerPickPalette: 'wb:maker-pick-palette',
  listPlayAssets: 'wb:list-play-assets',
  importSound: 'wb:import-sound',
  getSound: 'wb:get-sound',
  saveSound: 'wb:save-sound',
  createEffect: 'wb:create-effect',
  saveEffect: 'wb:save-effect',
  importEffectSheet: 'wb:import-effect-sheet',
  duplicateEffect: 'wb:duplicate-effect',
  deleteEffect: 'wb:delete-effect',
  openEffectAseprite: 'wb:open-effect-aseprite',
  createSkill: 'wb:create-skill',
  saveSkill: 'wb:save-skill',
  deleteSkill: 'wb:delete-skill',
  listExperiments: 'wb:list-experiments',
  getExperiment: 'wb:get-experiment',
  createExperiment: 'wb:create-experiment',
  saveExperimentRequest: 'wb:save-experiment-request',
  addExperimentFeedback: 'wb:add-experiment-feedback',
  setExperimentVerdict: 'wb:set-experiment-verdict',
  updateExperiment: 'wb:update-experiment',
  duplicateExperiment: 'wb:duplicate-experiment',
  applyExperimentAttempt: 'wb:apply-experiment-attempt',
  agentRunStart: 'wb:agent-run-start',
  agentRunStop: 'wb:agent-run-stop',
  agentRunGet: 'wb:agent-run-get',
  agentRunLog: 'wb:agent-run-log',
  agentWaiting: 'wb:agent-waiting',
  todoList: 'wb:todo-list',
  getTeamRoster: 'wb:get-team-roster',
  sendToTeam: 'wb:send-to-team',
  getAgentUsage: 'wb:get-agent-usage',
  getAgentSettings: 'wb:get-agent-settings',
  saveAgentSettings: 'wb:save-agent-settings',
  agentModels: 'wb:agent-models',
  agentModelsRefresh: 'wb:agent-models-refresh',
  getMcpInfo: 'wb:get-mcp-info',
  appControlReply: 'wb:app-control-reply'
} as const satisfies Record<InvokeMethod, string>

/** webContents.send / ipcRenderer.on channels (main → renderer). */
export const EVENTS = {
  changed: 'wb:changed',
  gymProgress: 'wb:gym-progress',
  gymPlayEnded: 'wb:gym-play-ended',
  appControl: 'wb:app-control',
  agentRun: 'wb:agent-run'
} as const

export interface EventPayloads {
  [EVENTS.changed]: ChangedEvent
  [EVENTS.gymProgress]: GymProgressEvent
  [EVENTS.gymPlayEnded]: GymPlayEndedEvent
  [EVENTS.appControl]: AppControlRequest
  [EVENTS.agentRun]: AgentRunView
}

export type EventChannel = keyof EventPayloads

/** Parameters / resolved return type of an invoke method, for typed ipcMain.handle wrappers. */
export type InvokeArgs<M extends InvokeMethod> = Parameters<WorkbenchApi[M]>
export type InvokeResult<M extends InvokeMethod> = Awaited<ReturnType<WorkbenchApi[M]>>
