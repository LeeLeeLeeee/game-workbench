import type { GameGenre } from '../gameGenre'
import type { AssetRegistrationMetadata, AssetRole } from './assets'
import type { Result } from '../maker/result'
import type { MarkupBase, DesignMarkupComparison, DesignMarkupView, MarkupMark, MarkupRef } from '../markup'
import type { PosePoint, PoseRenderRequest, PoseRenderResult, PoseSession, WeaponTips } from '../animationPose'
import type { PathDraft, PathListing, PathPlacement, PathRef, PathResult, PathSnapshot, SkillPathLinkEdit, SkillPathLinkEntry } from '../paths'
import type { AgentEnqueueResult, AgentId, AgentModelsView, AgentRunLog, AgentRunView, AgentSettings, AgentSettingsView, AgentStartResult, AgentTarget, StrongerRetry } from '../agents'
import type { AnimationCreateRequest, AnimationLiveFrames, AnimationMarkupRef, AnimationResult, AnimationRetryOptions, AnimationReviewReference, AnimationView } from '../animation'
import type { AssetEffect, AssetEffectsRead, EffectMaterialMakeResult, EffectMaterialView, EffectSaveResult } from '../assetEffects'
import type { BugMemoDraft, BugMemoEntry } from '../bugMemos'
import type { CleanupPick, CleanupResult, CleanupView } from '../cleanup'
import type { FrameBox, SkillChecksAdoptCommand, SkillChecksFile } from '../combat'
import type { ExportExclusions } from '../exportExclusions'
import type { EffectBakeInput, EffectBakeResult, EffectBakeStatus } from '../effectBake'
import type { ExperimentNote, ExperimentRequest } from '../experiments'
import type { LabDraft } from '../lab'
import type { CriteriaPatch, FixEdits, PartMove, PoseFile, PresetFile, SpecOptions } from '../maker/files'
import type { CameraView, GameMakeFile } from '../maker/kinds'
import type { MapAssets } from '../maker/map'
import type { MapCompatibility } from '../maker/mapCompatibility'
import type { Point } from '../maker/projection'
import type { RoomCheckMark, RoomVersions, RoomVersionSave, RoomVersionTry } from '../maker/roomVersions'
import type { RoomSceneResult, RoomDraftResult, RoomLayoutChoice, RoomPictureImport, RoomPlacement, RoomRecoveryChoice, RoomSave, RoomOpen } from '../maker/room'
import type { RoomDoodleDraft, RoomDoodleRef, RoomDoodleSnapshot, RoomDoodleSource } from '../maker/roomDoodle'
import type { RoomResizeReceipt } from '../maker/roomResize'
import type { Skeleton } from '../maker/skeleton3d'
import type { AssetSetup, SpecStart } from '../maker/spec'
import type { StepId } from '../maker/steps'
import type { FinishedMaterial, TilesetFix, TilesetInspection } from '../maker/tileset'
import type { AssetOverview } from '../overview'
import type { EffectFile, SkillFile } from '../playAssets'
import type { SkillNamesImportPreview, SkillNamesImportResult, SkillNamesRead } from '../skillNames'
import type { SoundDetail, SoundFile, SoundImport } from '../sounds'
import type { TodoView } from '../todo'
import type { Equipment, ItemCombat, MotionHand } from '../weapon'
import type { CharacterListView, CharacterReactions, CharacterView, PlayAssetList, PlaySaveResult, SheetImport, SpriteSheet, WeaponItem } from './assets'
import type { ExperimentRow, ExperimentVerdict, ExperimentView, GymEnableResult, GymItemView, GymListView, GymPlayEndedEvent, GymProgressEvent, InputPress, LabList, NewExperiment, NewItemResult, WiringCheck, WiringRequest } from './gym'
import type { MaterialRecoveryChoice, MakerActionResult, MakerRegistrationResult, MakerRequestsView, MakerView, DesignRecheckResult, NewAssetDefaults, PalettePickResult, PartMoveBasis, PartMoveMode, PartMoveResult, PartReviewSnapshot, PresetView, RegistrationChoiceImages, RoomPublishApproval, RoomPublishResult, StyleRefOption } from './maker'
import type { AppControlReply, AppControlRequest, McpInfo } from './mcp'
import type { ActionResult, AddGameResult, AppStateView, ChangedEvent, GameSettings, GameView, LastLocation, SettingsView, Verdict } from './shell'

export interface ConfigApi {
  // App shell
  getState(): Promise<AppStateView>
  /** Add an existing Godot project or create one in an empty folder. Null when cancelled. */
  addGame(): Promise<AddGameResult>
  renameGame(gameId: string, name: string): Promise<void>
  removeGame(gameId: string): Promise<void>
  setLast(last: LastLocation): Promise<void>
  setOpenGame(gameId: string | null): Promise<void>
  /** File dialog for the Godot executable. gameId null → global path; else per-game override. Returns the chosen path or null. */
  pickGodotPath(gameId: string | null): Promise<string | null>
  /** Typed path from the settings dialog; null clears (per-game) or unsets (global). */
  setGodotPath(gameId: string | null, path: string | null): Promise<void>
  /** Folder dialog to point an existing game at another folder (설정 › 폴더 고르기). */
  pickGamePath(gameId: string): Promise<GameView | null>

  // Settings
  getSettings(gameId: string): Promise<SettingsView>
  setGameGenre(gameId: string, genre: GameGenre | null): Promise<void>
  saveSettings(gameId: string, settings: Partial<GameSettings>, acceptFirstPalette?: true): Promise<void>

  // Leaving the app
  /** `godot --path <game> -e [resPath]`. */
  openGodotEditor(gameId: string, resPath?: string): Promise<ActionResult>
  /** Reveal a path relative to the game folder in Finder. */
  revealInFinder(gameId: string, relPath: string): Promise<void>
  /** Reveal the add-on folder bundled with the app (gym 애드온이 없는 게임). */
  revealAddon(): Promise<void>

  getMcpInfo(): Promise<McpInfo>
  /** The renderer's answer to one app-control request (matched by id; late answers are dropped). */
  appControlReply(id: string, reply: AppControlReply): Promise<void>
}

export interface AssetsApi {
  openAssetInAseprite(gameId: string, name: string, source: 'maker' | 'registered', motion?: string): Promise<ActionResult>
  listCharacters(gameId: string): Promise<CharacterListView>
  assetSetRole(gameId: string, name: string, role: AssetRole): Promise<ActionResult>
  /** Shown name of a registered asset (asset.json displayName), and of the make that put it there. */
  assetRename(gameId: string, name: string, displayName: string): Promise<MakerActionResult>
  /** Whether a make and the registered asset it put in the game carry one name, seen from that screen. */
  assetSharesName(gameId: string, name: string, source: 'make' | 'registered'): Promise<boolean>
  assetSetGameScale(gameId: string, name: string, scale: number): Promise<ActionResult>
  gameCodeHandoff(gameId: string, room?: string, draft?: import('../maker/map').MapOutput): Promise<string>
  getCharacter(gameId: string, character: string): Promise<CharacterView | null>
  setFps(gameId: string, character: string, motion: string, fps: number): Promise<void>
  /** 에셋 효과: the registered asset's asset-effects.json (an empty list when it has none). */
  assetEffectsGet(gameId: string, asset: string): Promise<AssetEffectsRead>
  /** Replaces one target's effects in asset-effects.json (the only file it writes); an empty list removes the target. */
  assetEffectsSave(gameId: string, asset: string, target: string, effects: AssetEffect[], folder: string): Promise<EffectSaveResult>
  /** The target's Godot material: not made, the same as the effects now, or made before a change. */
  effectMaterialGet(gameId: string, asset: string, target: string): Promise<EffectMaterialView>
  /** Makes effect.gdshader and effect.tres from the saved effects; a failure leaves the files made before. */
  effectMaterialMake(gameId: string, asset: string, target: string): Promise<EffectMaterialMakeResult>
  /** Opens the material's folder (made already) in the file manager. */
  effectMaterialOpen(gameId: string, asset: string, target: string): Promise<ActionResult>
  animationPoseOpen(id: string, gameId: string, asset: string, canvas: PosePoint): Promise<PoseSession | null>
  animationPoseClose(id: string): Promise<void>
  animationPoseRender(id: string, request: PoseRenderRequest): Promise<PoseRenderResult | null>
  animationPoseCheck(id: string): Promise<void>
  animationPoseSaveTip(id: string, slot: string, at: PosePoint): Promise<WeaponTips>
  animationList(gameId: string, asset: string): Promise<AnimationView[]>
  /** 에셋 목록: made assets by 할 일's rules and the assets in the game; no pictures. */
  assetOverview(gameId: string): Promise<AssetOverview>
  /** One card picture (64 px at most), or null. */
  assetThumb(gameId: string, source: 'make' | 'registered', name: string): Promise<SpriteSheet | null>
  /** One request (할 일): another request's unreadable files do not hide it. */
  animationGet(gameId: string, asset: string, id: string): Promise<AnimationView>
  animationScopeBaseline(gameId: string, asset: string, id: string): Promise<SpriteSheet | null>
  /** The preserved draft before a partial request, for a redrawn cut of the checked sheet `sheetSha256`. Rejects otherwise. */
  animationRevisionBaseline(gameId: string, asset: string, id: string, sheetSha256: string): Promise<SpriteSheet>
  animationReviewReference(gameId: string, asset: string, id: string, frame: number): Promise<AnimationReviewReference>
  animationCreate(gameId: string, asset: string, request: AnimationCreateRequest): Promise<AnimationResult>
  animationRetry(gameId: string, asset: string, id: string, reason: string, options?: AnimationRetryOptions | number[]): Promise<AnimationResult>
  animationMarkupOpen(gameId: string, asset: string, id: string, frame: number, expectedSheet?: string): Promise<DesignMarkupView>
  animationMarkupSave(gameId: string, asset: string, id: string, frame: number, source: MarkupBase, marks: MarkupMark[]): Promise<AnimationMarkupRef>
  animationMarkupList(gameId: string, asset: string, id: string, reviewedSheet: string): Promise<AnimationMarkupRef[]>
  animationMarkupCompare(gameId: string, asset: string, id: string, frame: number, sheetSha256: string): Promise<DesignMarkupComparison>
  animationPublish(gameId: string, asset: string, id: string): Promise<AnimationResult>
  animationOpen(gameId: string, asset: string, id: string): Promise<ActionResult>
  animationRecheck(gameId: string, asset: string, id: string): Promise<ActionResult>
  /** One request's folder to the trash (2026-11-18); refused while an agent works on it or waits to. */
  animationDelete(gameId: string, asset: string, id: string): Promise<ActionResult>
  /** 정리 (2026-11-24): folders the agents' work left that nothing reads again. */
  cleanupList(gameId: string): Promise<CleanupView>
  /** The chosen 정리 items to the trash; only ones a fresh scan still lists. */
  cleanupTrash(gameId: string, picks: CleanupPick[]): Promise<CleanupResult>
  /** S2: replaces motions.<motion>.hurtboxes in a registered character's asset.json (main/assets/hurtboxes.ts). */
  saveHurtboxes(gameId: string, character: string, motion: string, hurtboxes: FrameBox[]): Promise<ActionResult>
  saveReactions(gameId: string, character: string, reactions: CharacterReactions): Promise<ActionResult>

  saveHand(gameId: string, character: string, motion: string, hand: MotionHand): Promise<ActionResult>
  equipment(gameId: string): Promise<Equipment>
  saveEquipment(gameId: string, character: string, item: string | null): Promise<ActionResult>
  weaponItems(gameId: string): Promise<WeaponItem[]>
  saveItemCombat(gameId: string, item: string, combat: ItemCombat): Promise<ActionResult>

  listPlayAssets(gameId: string): Promise<PlayAssetList>
  skillNames(gameId: string, includeImports?: boolean): Promise<SkillNamesRead>
  setSkillNames(gameId: string, skillId: string, names: string[], sha256: string | null): Promise<ActionResult>
  /** An empty source opens a file picker; otherwise source is a game-relative JSON path. */
  skillNamesImportPreview(gameId: string, source: string): Promise<SkillNamesImportPreview>
  importSkillNames(gameId: string, source: string, sha256: string | null): Promise<SkillNamesImportResult>
  importSound(gameId: string): Promise<SoundImport>
  getSound(gameId: string, id: string): Promise<SoundDetail>
  saveSound(gameId: string, sound: SoundFile): Promise<PlaySaveResult>
  /** New ID from the style; the draft's id is ignored. */
  createEffect(gameId: string, draft: EffectFile): Promise<PlaySaveResult>
  /** `useImported` moves the sheet picked by importEffectSheet into place (checked against the frame fields first). */
  saveEffect(gameId: string, effect: EffectFile, useImported: boolean): Promise<PlaySaveResult>
  effectBakeStatus(gameId: string, input: EffectBakeInput): Promise<EffectBakeStatus>
  bakeEffect(gameId: string, input: EffectBakeInput): Promise<EffectBakeResult>
  /** PNG open dialog; copies the file as the effect's pending sheet. null when cancelled. */
  importEffectSheet(gameId: string, id: string): Promise<SheetImport | null>
  duplicateEffect(gameId: string, id: string): Promise<PlaySaveResult>
  /** Refused while a skill references it. */
  deleteEffect(gameId: string, id: string): Promise<PlaySaveResult>
  openEffectAseprite(gameId: string, id: string): Promise<ActionResult>
  createSkill(gameId: string, draft: SkillFile): Promise<PlaySaveResult>
  saveSkill(gameId: string, skill: SkillFile): Promise<PlaySaveResult>
  /** With checkOnly, return whether the skill can be deleted without changing files. */
  deleteSkill(gameId: string, id: string, checkOnly?: boolean): Promise<PlaySaveResult>
  diagnoseExportExclusions(gameId: string): Promise<ExportExclusions>
}

export interface MakerApi extends RoomDoodleApi {
  /** The 만드는 중 group, sorted by name. */
  makerMapAssets(gameId: string): Promise<MapAssets>
  makerMapCompatibility(gameId: string): Promise<MapCompatibility>
  makerRoomOpen(gameId: string, room: string, draft?: string, choice?: RoomRecoveryChoice, layout?: RoomLayoutChoice, edit?: boolean): Promise<RoomOpen>
  makerRoomCreate(gameId: string, source: string, room: string, size: Point, displayName?: string, copyPerimeter?: boolean): Promise<ActionResult>
  makerRoomSave(gameId: string, room: string, session: string, revision: string, placement: RoomPlacement,
    confirm: boolean, restorePass?: RoomPlacement['passEdits']): Promise<RoomSave>
  makerRoomImportPicture(gameId: string, room: string, from?: 'design'): Promise<RoomPictureImport | null>
  makerRoomDraft(gameId: string, room: string, session: string, placement: RoomPlacement | null, base: RoomPlacement): RoomDraftResult
  makerRoomScene(gameId: string, room: string, revision: string): Promise<RoomSceneResult>
  makerRoomAcknowledgeResize(gameId: string, room: string, id: string): Promise<RoomResizeReceipt[]>
  /** `afterAddonUpdate`: the editor puts the room in right after replacing the add-on; the whole add-on is checked first. */
  /** `version`: the saved version that goes in. The working room must still be that version; it is then marked as the one in the game. */
  makerRoomPublish(gameId: string, room: string, revision: string, approval?: RoomPublishApproval, afterAddonUpdate?: boolean, version?: number): Promise<RoomPublishResult>
  /** 「판으로 저장」: keeps the working room as the next numbered version. */
  makerRoomVersionSave(gameId: string, room: string, revision: string): Promise<RoomVersionSave>
  /** 「Godot에서 해 보기」: saves a version when the working room is not one yet, and makes that version's scene. */
  makerRoomVersionTry(gameId: string, room: string, revision: string): Promise<RoomVersionTry>
  makerRoomVersionRead(gameId: string, room: string, version: number): Promise<RoomPlacement | null>
  /** Writes 「장면 열었음」 or 「직접 해 봄」 for one version into room-checks.json. */
  makerRoomCheck(gameId: string, room: string, version: number, mark: RoomCheckMark): Promise<RoomVersions>
  makerMaterials(gameId: string): Promise<FinishedMaterial[]>
  /** readProgress included (mergeJob); null when the character folder has no readable spec.json. */
  makerGet(gameId: string, char: string): Promise<MakerView | null>
  /**
   * newSpec → spec.json. Fails with `이미 있는 이름입니다.` or a name / template / preset problem. `options`: 부위로 움직일
   * 캐릭터 (characters; the new-asset default is false) and 그림체 참고, as makerSaveOptions checks them.
   */
  makerCreate(gameId: string, char: string, start: SpecStart, options?: SpecOptions): Promise<MakerActionResult>
  /** Display name only; production identifiers and saved request fingerprints stay stable. */
  makerRename(gameId: string, char: string, name: string): Promise<MakerActionResult>
  /** Moves art/make/<char>, including its requests and generated images, to the OS trash. */
  makerDelete(gameId: string, char: string): Promise<MakerActionResult>
  makerRegister(gameId: string, char: string, approval?: string, metadata?: AssetRegistrationMetadata): Promise<MakerRegistrationResult>
  makerRegistrationImages(gameId: string, char: string, path: string, approval: string): Promise<RegistrationChoiceImages | null>
  makerRestoreCharacterBasis(gameId: string, char: string): Promise<MakerActionResult>
  makerCopyCharacter(gameId: string, char: string, name: string, moveRole?: boolean): Promise<MakerActionResult>
  makerRestoreRegistration(gameId: string, char: string, choice?: MaterialRecoveryChoice): Promise<ActionResult & { message?: string }>
  /** 게임에 넣기 again after a last confirm that was recorded but not put in the game (status.py prepare, then register). */
  makerFinish(gameId: string, char: string, metadata?: AssetRegistrationMetadata): Promise<MakerActionResult>
  /** Kind-specific setup through one channel. Refused once the agent started. */
  makerSaveSetup(gameId: string, char: string, setup: AssetSetup): Promise<MakerActionResult>
  /** The whole 3D skeleton: parse + validateSkeleton (broken) again, replaceSkeleton → spec.json. Refused once the agent started. */
  makerSaveSkeleton(gameId: string, char: string, skeleton: Skeleton): Promise<MakerActionResult>
  /**
   * 뼈대 고치기 after the start: the new skeleton → spec.json, skeleton.json, skeleton-ref.png and requests again, then a
   * redo of the design that carries the new spec.json's hash. Refused while an agent works on the asset or a decision waits.
   */
  makerChangeSkeleton(gameId: string, char: string, skeleton: Skeleton, reason: string): Promise<MakerActionResult>
  /** The changed 기준 fields over the spec.json read in the same call, then setCriteria. Refused once the agent started. */
  makerSaveCriteria(gameId: string, char: string, patch: CriteriaPatch): Promise<MakerActionResult>
  /**
   * spec.json's parts (characters only) and styleRef; a field left out keeps its value, styleRef null clears it. styleRef
   * must be one of makerStyleRefs. Refused once the agent started; a change makes a saved request stale like 기준 does.
   */
  makerSaveOptions(gameId: string, char: string, options: SpecOptions): Promise<MakerActionResult>
  /** 그림체 참고 choices: this game's registered assets with a confirmed picture, sorted by name. */
  makerStyleRefs(gameId: string): Promise<StyleRefOption[]>
  /** Request markdown from the saved spec, nothing written; null when the character does not exist. */
  makerPreviewRequests(gameId: string, char: string): Promise<MakerRequestsView | null>
  /**
   * 요청 저장: skeleton.json, skeleton-ref.png, style-ref.png (removed when there is no styleRef), requests/*.md,
   * requests/manifest.json. Refused while sendProblems is not empty.
   */
  makerSend(gameId: string, char: string): Promise<MakerActionResult>
  /** confirmGate → decisions.json. */
  makerConfirm(gameId: string, char: string, step: StepId, reason?: string, terrainReview?: {
    revision: string; cells: import('../maker/map').MapFix['terrain']; designBackground?: boolean; settings?: import('../maker/map').TerrainReviewSettings
    reclassification?: import('../maker/map').TerrainClassification
  }, metadata?: AssetRegistrationMetadata): Promise<MakerActionResult>
  makerMapTerrain(gameId: string, char: string, draft?: {
    revision: string; cells: import('../maker/map').MapFix['terrain']; tileset: string; token?: string
    settings?: import('../maker/map').TerrainReviewSettings
  }): Promise<unknown>
  /** requestRedo → decisions.json. */
  makerRedo(gameId: string, char: string, step: StepId, reason: string, discardPlacement?: boolean, retry?: StrongerRetry): Promise<MakerActionResult>
  /** Joint moves or painted cells → append-only decisions.json. */
  makerSaveTilesetWeights(gameId: string, char: string, edit: {
    attempt: number
    expected: import('../maker/tileset').TilesetVariants['weights']
    weights: import('../maker/tileset').TilesetVariants['weights']
  }): Promise<MakerActionResult>
  makerInspectTileset(gameId: string, char: string, tile?: number): Promise<TilesetInspection>
  makerApplyTileTransform(gameId: string, char: string, attempt: number, edits: TilesetFix): Promise<MakerActionResult>
  makerFix(gameId: string, char: string, step: StepId, edits: FixEdits, reason: string): Promise<MakerActionResult>
  makerPartReview(gameId: string, char: string): Promise<PartReviewSnapshot | null>
  makerPreparePartReview(gameId: string, char: string, basis: PartMoveBasis): Promise<MakerActionResult>
  /** 부위 고치기: checks the scratch cut before recording the fix. */
  makerApplyPartMoves(gameId: string, char: string, moves: PartMove[], basis: PartMoveBasis, mode?: PartMoveMode): Promise<PartMoveResult>
  /** pickCandidate → decisions.json. choice is a candidate path relative to the character folder. */
  makerPick(gameId: string, char: string, step: StepId, choice: string, fromRejected?: true): Promise<MakerActionResult>
  makerTouchWallOutline(gameId: string, char: string, attempt: number): Promise<MakerActionResult>
  makerRecheckDesign(gameId: string, char: string, attempt: number): Promise<DesignRecheckResult>
  /** art/make/_presets/*.json, sorted by name. */
  makerPresets(gameId: string): Promise<PresetView[]>
  /** 뼈대로 저장 (the whole 3D skeleton) → art/make/_presets/<name>.json. */
  makerSavePreset(gameId: string, preset: Omit<PresetFile, 'version'>): Promise<MakerActionResult>
  /** art/make/_game.json: the game's view (side when missing). */
  makerGameSettings(gameId: string): Promise<GameMakeFile>
  /** 새 에셋's starting 그림체와 색 and the game's view and tile size. */
  makerDefaults(gameId: string): Promise<NewAssetDefaults>
  makerScalePreview(gameId: string, char: string): Promise<import('./maker').CharacterScalePreview | null>
  /** 이 게임의 시점 → art/make/_game.json. */
  makerSaveGameSettings(gameId: string, view: CameraView, tileSize?: number, characterHeightRatio?: number | null): Promise<MakerActionResult>
  /** art/make/_presets/poses/*.json (내 자세), sorted by label. */
  makerPoses(gameId: string): Promise<PoseFile[]>
  /** 내 자세로 저장 → art/make/_presets/poses/pose_<hash of the label>.json (the same label replaces it). */
  makerSavePose(gameId: string, pose: Omit<PoseFile, 'version' | 'name'>): Promise<MakerActionResult>
  /** A maker image, or a registered prop's own PNG when requested, as a data URL. */
  makerImage(gameId: string, char: string, relPath: string, source?: 'registered-prop'): Promise<string | null>
  /** Path-checked maker JSON or a registered prop's prop.json. The caller validates its shape. */
  makerJson(gameId: string, char: string, relPath: string, source?: 'registered-prop'): Promise<unknown>
  /** 팔레트 파일 고르기: an open dialog (.gpl, .hex, .txt) from <game>/palettes/; null when cancelled (importPaletteFile). */
  makerPickPalette(gameId: string, forGame?: boolean): Promise<PalettePickResult | null>
  makerCreateDefaultPalette(gameId: string): Promise<PalettePickResult>
}

export interface GymApi {
  listGymItems(gameId: string): Promise<GymListView>
  gymCaptureSnapshot(gameId: string, item: string, runId: string): Promise<import('./gym').GymSnapshotResult>
  gymReadSnapshot(gameId: string, item: string, runId: string, reveal?: boolean): Promise<string | null>
  /** Show a specific run or the latest run for an input (null for no-input scenes). Omit both to use the scene default. */
  getGymItem(gameId: string, item: string, runId?: string | null, input?: string | null): Promise<GymItemView | null>
  /** Opens the windowed play session; resolves once Godot started. onGymPlayEnded fires when it closes. */
  gymPlay(gameId: string, item: string): Promise<ActionResult>
  /** Saves an attempt as gym/inputs/<item>-<n>.json, then runs it headless twice (저장할 때 확인). Resolves when both runs finished. */
  gymSaveAttempt(gameId: string, item: string, session: string, attempt: number): Promise<ActionResult & { failureRunId?: string }>
  /** R: runs every saved input (or one no-input run). Resolves when finished. */
  gymArenaPlay(gameId: string, input: import('../combat').CombatRunInput): Promise<import('../arena').ArenaPlayResult>
  gymCombatRun(gameId: string, input: import('../combat').CombatRunInput): Promise<import('../combat').CombatRunResult>
  /** G1: writes assets/skills/<skillId>/checks.json (main/gym/checks.ts). A command can also adopt a case from the current agent report. */
  saveSkillChecks(gameId: string, skillId: string, checks: SkillChecksFile | SkillChecksAdoptCommand): Promise<ActionResult>
  /** G1: reads the cases a run would use (saved checks.json or the default placement) without running Godot. */
  gymCombatPrepare(gameId: string, input: import('../combat').CombatRunInput): Promise<import('../combat').CombatPrepareResult>
  /** G1: cancels the running gymCombatRun with this request id. */
  gymCombatCancel(gameId: string, requestId: string): Promise<ActionResult>
  gymRun(gameId: string, item: string): Promise<ActionResult>
  /** Shift+R: every item with R enabled, sequentially. Resolves when finished or cancelled. */
  gymRunAll(gameId: string): Promise<ActionResult>
  gymBugList(gameId: string): Promise<BugMemoEntry[]>
  gymBugSave(gameId: string, memo: BugMemoDraft): Promise<PlaySaveResult>
  gymBugRequestFix(gameId: string, id: string, request: ExperimentRequest, evidence?: import('./gym').GymRunSelection): Promise<PlaySaveResult & { experiment?: string }>
  gymRunFixedBugs(gameId: string): Promise<ActionResult>
  gymCancelRunAll(gameId: string): Promise<ActionResult>
  /** Windowed replay of a saved input with the current code. */
  gymReplay(gameId: string, item: string, inputName: string): Promise<ActionResult>
  /** G3: one input record of a gym item as a frame × button table. Result types live in shared/gymInput.ts. */
  getGymInput(gameId: string, item: string, name: string): Promise<import('../gymInput').GymInputResult>
  /** G3: saves presses up to `frame` as a new record; the source record stays. `sourceHash` guards against a changed source. */
  gymForkInput(gameId: string, item: string, name: string, frame: number, presses: InputPress[], sourceHash: string): Promise<import('../gymInput').GymForkResult>
  /** G3: runs the edited presses headless in Godot and returns the judgment and graphs. */
  gymRunInput(gameId: string, item: string, name: string, presses: InputPress[], sourceHash: string): Promise<import('../gymInput').GymInputRunResult>
  /** G3: opens Godot after fast-forwarding the edited presses to `frame`. */
  gymReplayInput(gameId: string, item: string, name: string, frame: number, presses: InputPress[], sourceHash: string): Promise<ActionResult>
  /** G5: the 4-step 게임과 연결 state of a game (types in shared/gymPlayConnection.ts). */
  gymPlayConnection(gameId: string): Promise<import('../gymPlayConnection').GymPlayConnection>
  /** G5: runs one 게임과 연결 step (install addon, pick the game's combat scene, ...). */
  gymPlayConnect(gameId: string, action: import('../gymPlayConnection').GymPlayConnectionAction): Promise<import('../gymPlayConnection').GymPlayConnectionResult>
  /** The game's addons/workbench_play against the app's, and replacing it with the app's (old files kept in the game). */
  playAddon(gameId: string): Promise<import('../gymPlayConnection').PlayAddonState>
  playAddonUpdate(gameId: string, token: string): Promise<import('../gymPlayConnection').PlayAddonUpdateResult>
  /** Puts back an add-on whose update stopped halfway. Defaults to workbench_play. */
  playAddonRestore(gameId: string, addon?: 'gym' | 'workbench_play'): Promise<import('../gymPlayConnection').PlayAddonUpdateResult>
  gymAddon(gameId: string): Promise<import('../gymPlayConnection').PlayAddonState>
  /** A token confirms replacement of edited add-on files from the last check. */
  gymEnable(gameId: string, token?: string): Promise<GymEnableResult>
  gymWiringRequest(gameId: string, request: WiringRequest): Promise<PlaySaveResult & { experiment?: string }>
  gymWiringCheck(gameId: string, experiment: string, attempt: string): Promise<WiringCheck>
  /** A3: the latest agent case report for a skill (에이전트가 찾은 배치). Types in shared/gymAgent.ts. */
  gymSkillAgentReport(gameId: string, skillId: string): Promise<import('../gymAgent').SkillAgentReport | null>
  /** A4: the latest agent play report for a logic-check item (에이전트 보고). */
  gymLogicAgentReport(gameId: string, item: string): Promise<import('../gymAgent').LogicAgentReport | null>
  /** A4: saves a 말로 조건 쓰기 request file only; unlike saveExperimentRequest it starts no agent run. */
  gymSaveConditionRequest(gameId: string, item: string, want: string): Promise<ActionResult>
  /** A1: the rig parts a skill's attack boxes can be proposed from (types in shared/skillAgentTools.ts). */
  gymSkillBoxParts(gameId: string, skill: import('../playAssets').SkillFile): Promise<import('../skillAgentTools').SkillBoxPartsResult>
  /** A1: per-frame attack/hurt box proposal from the part rig; never writes the skill file. */
  gymProposeSkillBoxes(gameId: string, input: import('../skillAgentTools').SkillBoxProposalInput): Promise<import('../skillAgentTools').SkillBoxProposalResult>
  /** A2: the latest 그림으로 읽은 공격 report of a skill. */
  gymSkillLook(gameId: string, skillId: string): Promise<import('../skillAgentTools').SkillLookReport | null>
  /** A2: asks a model that does not know the plan to read captures of the skill. */
  gymReadSkillLook(gameId: string, input: import('../skillAgentTools').SkillLookInput): Promise<import('../skillAgentTools').SkillLookResult>
  /** Moves gym/inputs/<inputName>.json to the OS trash. */
  gymDeleteInput(gameId: string, item: string, inputName: string): Promise<ActionResult>
  setGymJudgment(gameId: string, item: string, session: string, verdict: Verdict | null, memo: string): Promise<ActionResult>
  /** Creates gym/<name>.tscn + .gd from templates and opens the scene in the Godot editor. Fails with `이미 있는 이름입니다.` */
  gymNewItem(gameId: string, name: string): Promise<NewItemResult>
  /** Last 20 stderr lines of a run (로그 보기). */
  gymLog(gameId: string, item: string, runId: string): Promise<string[]>

  labList(gameId: string): Promise<LabList>
  labSave(gameId: string, entry: LabDraft): Promise<PlaySaveResult>
  labDelete(gameId: string, id: string): Promise<ActionResult>

  listExperiments(gameId: string): Promise<ExperimentRow[]>
  getExperiment(gameId: string, id: string): Promise<ExperimentView>
  deleteExperimentAttempt(gameId: string, experiment: string, attempt: string): Promise<ActionResult>
  createExperiment(gameId: string, draft: NewExperiment): Promise<PlaySaveResult>
  /** Saves a request as a new attempt; never runs an agent or Godot. `from` revises that attempt. */
  saveExperimentRequest(gameId: string, id: string, request: ExperimentRequest, from: string | null, evidence?: import('./gym').GymRunSelection): Promise<PlaySaveResult>
  addExperimentFeedback(gameId: string, id: string, attempt: string, item: Omit<ExperimentNote, 'id' | 'at'>): Promise<PlaySaveResult>
  setExperimentVerdict(gameId: string, id: string, attempt: string, verdict: ExperimentVerdict): Promise<PlaySaveResult>
  updateExperiment(gameId: string, id: string, patch: { name?: string; archived?: boolean }): Promise<PlaySaveResult>
  duplicateExperiment(gameId: string, id: string): Promise<PlaySaveResult>
  /** Writes the attempt's proposed skill to the target skill or a new skill (`name`); never changes shared effects. */
  applyExperimentAttempt(gameId: string, id: string, attempt: string, mode: 'skill' | 'new', name: string): Promise<PlaySaveResult>
  /** 확정: the skill file first when `apply`, then the adoption (V3 review P1). */
  adoptExperimentAttempt(gameId: string, id: string, attempt: string, apply: boolean): Promise<PlaySaveResult>
}

export interface AgentsApi {
  /** Starts the agent on one target; refused while that target already runs, or with why the CLI cannot start. */
  agentRunStart(target: AgentTarget, agent: AgentId): Promise<AgentStartResult>
  /** SIGTERM to the agent's process group, SIGKILL after 5 s; resolves once it is gone. */
  agentRunStop(target: AgentTarget): Promise<ActionResult>
  /** The running or the last run of the target, also from before a restart; null when it never ran. */
  agentRunGet(target: AgentTarget): Promise<AgentRunView | null>
  /** Activity lines of that run (작업 기록 보기) and its raw output file. */
  agentRunLog(target: AgentTarget): Promise<AgentRunLog | null>
  /** Being started (no process yet) or in the 대기 line; null otherwise. 삭제 is refused in both, as while running. */
  agentWaiting(target: AgentTarget): Promise<'starting' | 'queued' | null>
  /** 할 일 of one game: decisions waiting, agents working, things that stopped. */
  todoList(gameId: string): Promise<TodoView>
  /** Default agent, CLI paths, and where each CLI was found (or why not). */
  getTeamRoster(): Promise<import('../agents').TeamRoster | null>
  sendToTeam(team: string, member: string, prompt: string): Promise<ActionResult>
  getAgentUsage(): Promise<import('../agents').AgentUsage | null>
  getAgentSettings(): Promise<AgentSettingsView>
  saveAgentSettings(settings: AgentSettings): Promise<AgentSettingsView>
  /** 설정's model lists as last read (agent-models.json); runs nothing. */
  agentModels(): Promise<AgentModelsView>
  /** 최신화: asks both CLIs again (`claude --help`, `codex debug models`) and keeps the result. */
  agentModelsRefresh(): Promise<AgentModelsView>
  /** Adds eligible first runs for animations, asset production and experiments to the shared queue. */
  agentRunEnqueue(gameId: string, targets: AgentTarget[]): Promise<AgentEnqueueResult>
}

export interface EventsApi {
  onChanged(listener: (event: ChangedEvent) => void): () => void
  onGymProgress(listener: (event: GymProgressEvent) => void): () => void
  /** G1: per-case progress of gymCombatRun. Separate from onGymProgress, which the general gym detail consumes. */
  onGymCombatProgress(listener: (event: import('../combat').CombatProgressEvent) => void): () => void
  onGymPlayEnded(listener: (event: GymPlayEndedEvent) => void): () => void
  onAppControl(listener: (request: AppControlRequest) => void): () => void
  /** Every change of a run: start, activity, stop, end. */
  onAgentRun(listener: (run: AgentRunView) => void): () => void
}

/** Flat methods retained while callers migrate to domain namespaces. */
/** aixel library: import screen, new-version notices, game profile, migration lock (M3, import-contract.md). */
export interface AixelApi {
  aixelSettings(gameId: string): Promise<{ library: string | null; profileAuto: boolean }>
  /** Folder dialog; null when cancelled. A folder without library.json is refused with a sentence. */
  aixelPickLibrary(gameId: string): Promise<{ library: string } | { problem: string } | null>
  aixelSetProfileAuto(gameId: string, on: boolean): Promise<void>
  /** recover: finish or roll back interrupted aixel imports first (the import screen asks; counters do not). */
  aixelLibrary(gameId: string, recover?: boolean): Promise<import('../aixelScreen').AixelLibraryScreen>
  /** A picture inside the game or its library folder, as a sheet; null when unreadable or outside both. */
  aixelImage(gameId: string, ref: import('../aixelImport').AixelImageRef, thumb?: boolean): Promise<SpriteSheet | null>
  aixelPlan(gameId: string, bundle: string): Promise<import('../aixelImport').AixelImportPlan>
  aixelApply(gameId: string, request: import('../aixelImport').AixelImportApply): Promise<import('../aixelImport').AixelImportResult>
  aixelNotices(gameId: string, dismissRecovery?: boolean): Promise<import('../aixelImport').AixelNotices>
  aixelWriteProfile(gameId: string): Promise<import('../aixelImport').AixelProfileWrite>
  aixelManagedLock(gameId: string, char: string): Promise<import('../migration').MigrationMakerLock | null>
  migrationList(gameId: string): Promise<import('../migration').MigrationScreenData>
  migrationPickCopy(gameId: string, rehearsal: boolean): Promise<string | null>
  migrationConfirmOriginal(gameId: string): Promise<string | null>
  migrationPickLibrary(gameId: string, root: string): Promise<void>
  migrationBatch(gameId: string, command: import('../migration').MigrationBatchCommand): Promise<import('../migration').MigrationBatchResult>
  /** Base picture and motions of an installed asset's registered folder (game-relative `dir`). */
  aixelInstalledSummary(gameId: string, dir: string): Promise<import('../aixelScreen').AixelFolderSummary | null>
}

export type WorkbenchMethods = ConfigApi & AssetsApi & MakerApi & GymApi & AgentsApi & EventsApi & AixelApi

export interface WorkbenchApi extends WorkbenchMethods {
  config: ConfigApi
  assets: AssetsApi
  maker: MakerApi
  gym: GymApi
  agents: AgentsApi
  events: EventsApi
  aixel: AixelApi
}

export interface RoomDoodleApi {
  /** Reads the saved draft by default, or the fixed copy sent with the current request. */
  makerReadRoomDoodle(gameId: string, char: string, source?: RoomDoodleSource): Promise<Result<RoomDoodleSnapshot | null>>
  /** Saves a new draft revision. Null clears the saved draft reference. */
  makerSaveRoomDoodle(gameId: string, char: string, draft: RoomDoodleDraft | null): Promise<Result<RoomDoodleRef | null>>
}

export interface MakerApi {
  makerSearchRegistration(gameId: string, char: string, action: import('./maker').RegistrationSearchAction): Promise<import('./maker').RegistrationSearchResult>
  makerLinkRegistration(gameId: string, char: string, approval: string): Promise<ActionResult>
  makerCreateAlternative(gameId: string, source: string, char: string, start: SpecStart, options?: SpecOptions): Promise<MakerActionResult>
  makerOpenDesignMarkup(gameId: string, char: string, file: string): Promise<Result<DesignMarkupView>>
  makerSaveDesignMarkup(gameId: string, char: string, file: string, base: MarkupBase, marks: MarkupMark[]): Promise<Result<MarkupRef>>
  makerRedoDesignMarkup(gameId: string, char: string, file: string, ref: MarkupRef): Promise<MakerActionResult>
  makerCompareDesignMarkup(gameId: string, char: string, file: string): Promise<Result<DesignMarkupComparison>>
  makerOpenTouchMarkup(gameId: string, char: string): Promise<Result<DesignMarkupView>>
  makerSaveTouchMarkup(gameId: string, char: string, base: MarkupBase, marks: MarkupMark[]): Promise<Result<MarkupRef>>
  makerRedoTouchMarkup(gameId: string, char: string, ref: MarkupRef): Promise<MakerActionResult>
  makerCompareTouchMarkup(gameId: string, char: string): Promise<Result<DesignMarkupComparison>>
  makerReflectTouchAseprite(gameId: string, char: string, attempt: number): Promise<MakerActionResult>
  makerAttachment(gameId: string, char: string): Promise<import('./maker').MakerAttachment | null>
  makerAttach(gameId: string, char: string, madeFor?: string): Promise<MakerActionResult>
  makerReflectAseprite(gameId: string, char: string, step: StepId, attempt: number): Promise<MakerActionResult>
}

export interface AssetsApi {
  listPaths(gameId: string): Promise<PathResult<PathListing>>
  getPath(gameId: string, ref: PathRef): Promise<PathResult<PathSnapshot>>
  savePath(gameId: string, base: import('../paths').PathSaveBase | null, draft: PathDraft): Promise<PathResult<PathSnapshot>>
  getSkillPathLink(gameId: string, skillId: string): Promise<PathResult<SkillPathLinkEntry | null>>
  saveSkillPathLink(gameId: string, skillId: string, edit: SkillPathLinkEdit): Promise<PathResult<SkillPathLinkEntry>>
  exportPathEffect(gameId: string, ref: PathRef, sha256: string, placement: PathPlacement): Promise<PlaySaveResult>
  animationLiveFrames(gameId: string, asset: string, id: string): Promise<AnimationLiveFrames>
  animationRevert(gameId: string, asset: string, id: string): Promise<ActionResult>
  /** Puts one redrawn cut of a partial request back to its preserved draft and checks it, or undoes the last such
   * restore with the files kept from before it (clip.py restore-cut). */
  animationRestoreCut(gameId: string, asset: string, id: string, change: { frame: number } | { undo: true }): Promise<ActionResult>
}
