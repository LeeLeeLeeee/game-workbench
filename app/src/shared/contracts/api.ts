import type { GameScreen } from '../gameScreen'
import type { GameScreenLook } from '../screenUi'
import type { GameMap, GameMapEdit, GameMapResult } from '../maker/gameMap'
import type { GameGenre } from '../gameGenre'
import type { AssetRegistrationMetadata, AssetRole } from './assets'
import type { Result } from '../maker/result'
import type { MarkupBase, DesignMarkupComparison, DesignMarkupView, MarkupMark, MarkupRef } from '../markup'
import type { PathListing, PathRef, PathResult, PathSnapshot, SkillPathLinkEdit, SkillPathLinkEntry } from '../paths'
import type { AgentEnqueueResult, AgentId, AgentModelsView, AgentRunLog, AgentRunView, AgentSettings, AgentSettingsView, AgentStartResult, AgentTarget, StrongerRetry } from '../agents'
import type { AssetEffect, AssetEffectsRead, EffectMaterialMakeResult, EffectMaterialView, EffectSaveResult } from '../assetEffects'
import type { BugMemoDraft, BugMemoEntry } from '../bugMemos'
import type { CharacterGame, CharacterRoom, CharacterSettings, PickupEffects } from '../characterSettings'
import type { NamedStatus, StatusesView } from '../status/status'
import type { WeaponArms, WeaponArmsView } from '../weapons'
import type { CleanupPick, CleanupResult, CleanupView } from '../cleanup'
import type { RemovalPlan, RemovalResult, RemovalTarget, RemovedAssets } from '../assetRemoval'
import type { FrameBox, SkillChecksAdoptCommand, SkillChecksFile } from '../combat'
import type { ExportExclusions } from '../exportExclusions'
import type { GameExportApproval, GameExportResult, GameExportState, GameExportUpdate } from '../gameExport'
import type { EffectBakeInput, EffectBakeStatus } from '../effectBake'
import type { ExperimentNote, ExperimentRequest } from '../experiments'
import type { LabDraft } from '../lab'
import type { CriteriaPatch, FixEdits, SpecOptions } from '../maker/files'
import type { CameraView, GameMakeFile } from '../maker/kinds'
import type { MapAssets } from '../maker/map'
import type { MapCompatibility } from '../maker/mapCompatibility'
import type { Point } from '../maker/projection'
import type { RoomCheckMark, RoomStartSet, RoomStartState, RoomVersions, RoomVersionSave, RoomVersionTry } from '../maker/roomVersions'
import type { RoomSnapshot, RoomDraftResult, RoomLayoutChoice, RoomBackground, RoomPictureFrom, RoomPictureImport, RoomPlacement, RoomRecoveryChoice, RoomSave, RoomOpen, RoomExitRename, RoomCreated } from '../maker/room'
import type { RoomDoodleDraft, RoomDoodleRef, RoomDoodleSnapshot, RoomDoodleSource } from '../maker/roomDoodle'
import type { RoomResizeReceipt } from '../maker/roomResize'
import type { AssetSetup, SpecStart } from '../maker/spec'
import type { StepId } from '../maker/steps'
import type { AssetOverview } from '../overview'
import type { MotionTiming, RoomPlayerAttackStatus, SkillFile } from '../playAssets'
import type { MotionNameRulesResult } from '../motionUse'
import type { CombatView } from '../play/types'
import type { SkillNamesImportPreview, SkillNamesImportResult, SkillNamesRead } from '../skillNames'
import type { MotionSound } from '../motionSounds'
import type { DroppedSound, SoundGenerationRequest, SoundGenerationResult, SoundDetail, SoundFile, SoundImport } from '../sounds'
import type { TodoView } from '../todo'
import type { HeldWeapons, ItemCombat, MotionHand } from '../weapon'
import type { LiveGameOf, LiveGameView } from '../liveGameView'
import type { CharacterListView, CharacterReactions, CharacterView, PlayAssetList, PlaySaveResult, SpriteSheet, WeaponItem } from './assets'
import type { ExperimentRow, ExperimentVerdict, ExperimentView, GymEnableResult, GymItemView, GymListView, GymPlayEndedEvent, GymProgressEvent, InputPress, LabList, NewExperiment, NewItemResult, WiringCheck, WiringRequest } from './gym'
import type { MaterialRecoveryChoice, MakerActionResult, MakerRegistrationResult, MakerRequestsView, MakerView, NewAssetDefaults, PalettePickResult, RegistrationChoiceImages, RoomPublishApproval, RoomPublishResult, RoomsPlay, StyleRefOption, PlayerChangeRequest, PlayerChangeResult } from './maker'
import type { AppControlReply, AppControlRequest, McpInfo } from './mcp'
import type { ActionResult, AddGameResult, AppStateView, ChangedEvent, GameSettings, GameView, LastLocation, SettingsView, Verdict } from './shell'

export interface ConfigApi {
  // App shell
  getState(): Promise<AppStateView>
  attentionCount(gameId: string): Promise<number>
  /** Add an existing Godot project or create one in an empty folder. Null when cancelled. */
  addGame(): Promise<AddGameResult>
  /** 기획판의 요청을 사람이 확인한 뒤: makes the folder and the game in it. `heroRatio`: the hero's height picked for the plan's, in cells. */
  makePlannedGame(request: import('../openRequest').NewGameRequest, heroRatio?: number, smooth?: boolean): Promise<Exclude<AddGameResult, null>>
  renameGame(gameId: string, name: string): Promise<void>
  /** listOnly confirms in the app and removes only the list entry. False when cancelled. */
  removeGame(gameId: string, listOnly?: true): Promise<void | false>
  takeOpenRequest(): Promise<import('../openRequest').OpenDelivery | null>
  setLast(last: LastLocation): Promise<void>
  setOpenGame(gameId: string | null): Promise<void>
  /** File dialog for the Godot executable. gameId null → global path; else per-game override. Returns the chosen path or null. */
  pickGodotPath(gameId: string | null): Promise<string | null>
  /** Typed path from the settings dialog; null clears (per-game) or unsets (global). */
  setGodotPath(gameId: string | null, path: string | null): Promise<void>
  /** Folder dialog to point an existing game at another folder (설정 › 폴더 고르기). */
  pickGamePath(gameId: string): Promise<GameView | { problem: string } | null>

  // Settings
  getSettings(gameId: string): Promise<SettingsView>
  setQuarterWalk(gameId: string, expectedPath: string, enabled: boolean): Promise<void>
  setSmoothScreen(gameId: string, expectedPath: string, smooth: boolean): Promise<void>
  setHudSize(gameId: string, expectedPath: string, size: 1 | 2 | 3): Promise<void>
  setHideControls(gameId: string, expectedPath: string, hide: boolean): Promise<void>
  alignPixelScreen(gameId: string, expectedPath: string): Promise<void>
  /** What the game shows at once, in project.godot. A game without screen settings asks first. */
  setGameScreen(gameId: string, size: [number, number]): Promise<{ changed: boolean; note?: string }>
  setGameGenre(gameId: string, genre: GameGenre | null): Promise<void>
  saveSettings(gameId: string, settings: Partial<GameSettings>, acceptFirstPalette?: true): Promise<void>
  exportGame(gameId: string, approval?: GameExportApproval): Promise<GameExportResult>
  getGameExportState(gameId: string): Promise<GameExportState>
  cancelGameExport(gameId: string): Promise<void>

  // Leaving the app
  /** `godot --path <game> -e [resPath]`. */
  openGodotEditor(gameId: string, resPath?: string): Promise<ActionResult>
  playGodotScene(gameId: string, scene: string, start?: boolean): Promise<ActionResult>
  /** What the game window playGodotScene opened plays with; null while none is open. Changes come as scope `liveGame`. */
  liveGame(gameId: string, of: LiveGameOf): Promise<LiveGameView | null>
  /** Reveal an absolute path, or a path relative to the game folder, in Finder. */
  revealInFinder(gameId: string, relPath: string): Promise<void>
  /** Asks where to save it. False when nothing was picked. */
  saveGif(name: string, bytes: Uint8Array): Promise<boolean>
  /** Reveal the add-on folder bundled with the app (gym 애드온이 없는 게임). */
  revealAddon(): Promise<void>

  getMcpInfo(): Promise<McpInfo>
  /** The renderer's answer to one app-control request (matched by id; late answers are dropped). */
  appControlReply(id: string, reply: AppControlReply): Promise<void>
}

export interface AssetsApi {
  listCharacters(gameId: string): Promise<CharacterListView>
  assetSetRole(gameId: string, name: string, role: AssetRole): Promise<ActionResult>
  /** Shown name of a registered asset (asset.json displayName), and of the make that put it there. */
  assetRename(gameId: string, name: string, displayName: string): Promise<MakerActionResult>
  /** Whether a make and the registered asset it put in the game carry one name, seen from that screen. */
  assetSharesName(gameId: string, name: string, source: 'make' | 'registered'): Promise<boolean>
  assetSetGameScale(gameId: string, name: string, scale: number): Promise<ActionResult>
  /** What one registered character plays with in the game (workbench-characters.json). */
  getCharacterGame(gameId: string, character: string): Promise<CharacterGame>
  /** The room to stand the character in, for the look of it; null when the game has none. */
  characterIsEnemyInRoom(gameId: string, character: string): Promise<boolean>
  getCharacterRoom(gameId: string, character: string): Promise<CharacterRoom | null>
  /** Replaces one character's settings; a value left out goes back to what the game uses without it. */
  pickupEffects(gameId: string): Promise<PickupEffects>
  savePickupEffect(gameId: string, item: string, id: string | null | undefined): Promise<PickupEffects>
  saveCharacterSettings(gameId: string, character: string, settings: CharacterSettings): Promise<ActionResult>
  gameCodeHandoff(gameId: string, room?: string, draft?: import('../maker/map').MapOutput): Promise<string>
  getCharacter(gameId: string, character: string, purpose?: 'gameCheck'): Promise<CharacterView | null>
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
  /** 에셋 목록: made assets by 할 일's rules and the assets in the game; no pictures. */
  assetOverview(gameId: string): Promise<AssetOverview>
  /** One card picture (64 px at most), or null. */
  assetThumb(gameId: string, source: 'make' | 'registered', name: string): Promise<SpriteSheet | null>
  /** 게임 검사: the room cells nobody can walk to, and what 「그대로 둠」 was said of. */
  gameCheckBase(gameId: string): Promise<import('../gameCheck').GameCheckBase>
  /** `mark` null takes 「그대로 둠」 back. */
  setGameCheckKept(gameId: string, id: string, mark: string | null): Promise<void>
  /** 정리 (2026-11-24): folders the agents' work left that nothing reads again. */
  cleanupList(gameId: string): Promise<CleanupView>
  /** The chosen 정리 items to the trash; only ones a fresh scan still lists. */
  cleanupTrash(gameId: string, picks: CleanupPick[]): Promise<CleanupResult>
  /** 게임에서 빼기: where the game uses the asset. Rejects when it is not in the game. */
  assetRemovalPlan(gameId: string, target: RemovalTarget): Promise<RemovalPlan>
  /** Takes it out if nothing uses it, looked up again; `withSkills`: the character's own skills go too. */
  assetRemove(gameId: string, target: RemovalTarget, withSkills: boolean): Promise<RemovalResult>
  removedAssets(gameId: string): Promise<RemovedAssets>
  assetRestore(gameId: string, id: string): Promise<ActionResult>
  /** S2: replaces motions.<motion>.hurtboxes in a registered character's asset.json (main/assets/hurtboxes.ts). */
  saveHurtboxes(gameId: string, character: string, motion: string, hurtboxes: FrameBox[]): Promise<ActionResult>
  saveReactions(gameId: string, character: string, reactions: CharacterReactions): Promise<ActionResult>

  saveHand(gameId: string, character: string, motion: string, hand: MotionHand | null): Promise<ActionResult>
  /** null or none: the motion has no sounds of its own. */
  saveMotionSounds(gameId: string, character: string, motion: string, sounds: MotionSound[] | null): Promise<ActionResult>
  equipment(gameId: string): Promise<HeldWeapons>
  saveEquipment(gameId: string, character: string, item: string | null): Promise<ActionResult>
  weaponItems(gameId: string): Promise<WeaponItem[]>
  saveItemCombat(gameId: string, item: string, combat: ItemCombat): Promise<ActionResult>
  /** The skill and shots of each weapon (workbench-weapons.json). */
  weaponArms(gameId: string): Promise<WeaponArmsView>
  /** null: a plain item again. */
  saveWeaponArms(gameId: string, item: string, arms: WeaponArms | null): Promise<ActionResult>

  listPlayAssets(gameId: string): Promise<PlayAssetList>
  repairSkillMotion(gameId: string, id: string, character: string, motion: string, action: 'restore' | 'unbind' | 'rebind', expected?: import('../characterSettings').SkillKey[]): Promise<ActionResult>
  skillNames(gameId: string, includeImports?: boolean): Promise<SkillNamesRead>
  setSkillNames(gameId: string, skillId: string, names: string[], sha256: string | null): Promise<ActionResult>
  /** An empty source opens a file picker; otherwise source is a game-relative JSON path. */
  skillNamesImportPreview(gameId: string, source: string): Promise<SkillNamesImportPreview>
  importSkillNames(gameId: string, source: string, sha256: string | null): Promise<SkillNamesImportResult>
  generateSound(gameId: string, request: SoundGenerationRequest): Promise<SoundGenerationResult>
  /** Asks for the files; several become one sound. */
  importSound(gameId: string): Promise<SoundImport>
  importSoundFiles(gameId: string, files: DroppedSound[]): Promise<SoundImport>
  /** `files` null: asks for them. */
  addSoundFiles(gameId: string, id: string, files: DroppedSound[] | null, replace?: string): Promise<SoundImport>
  getSound(gameId: string, id: string): Promise<SoundDetail>
  /** Also takes files out (withSources). They stay in the folder, so saving the sound as it was puts them back. */
  saveSound(gameId: string, sound: SoundFile): Promise<PlaySaveResult>
  effectBakeStatus(gameId: string, input: EffectBakeInput): Promise<EffectBakeStatus>
  /** Refused while a skill references it. */
  createSkill(gameId: string, draft: SkillFile): Promise<PlaySaveResult>
  roomPlayerAttack(gameId: string, character: string): Promise<RoomPlayerAttackStatus>
  motionNameRules(): MotionNameRulesResult
  createRoomPlayerAttack(gameId: string, character: string, view: CombatView): Promise<PlaySaveResult>
  /** `statuses`: the shared statuses that change with it, null for one to take out. All of it is saved, or none. */
  saveSkill(gameId: string, skill: SkillFile, statuses?: Record<string, NamedStatus | null>, timing?: MotionTiming): Promise<PlaySaveResult>
  /** The statuses skills share (workbench-statuses.json), and which skills use each. */
  listStatuses(gameId: string): Promise<StatusesView>
  /** With checkOnly, return whether the skill can be deleted without changing files. */
  deleteSkill(gameId: string, id: string, checkOnly?: boolean): Promise<PlaySaveResult>
  diagnoseExportExclusions(gameId: string): Promise<ExportExclusions>
}

export interface MakerApi extends RoomDoodleApi {
  /** The 만드는 중 group, sorted by name. */
  makerMapAssets(gameId: string): Promise<MapAssets>
  makerRoomWalls(gameId: string, room: string, revision?: RoomSnapshot['wallRevision']): Promise<Pick<RoomSnapshot, 'wallSets' | 'wallRevision' | 'wallSetProblems'> | null>
  makerMapCompatibility(gameId: string): Promise<MapCompatibility>
  makerRoomOpen(gameId: string, room: string, draft?: string, choice?: RoomRecoveryChoice, layout?: RoomLayoutChoice, edit?: boolean): Promise<RoomOpen>
  /** 게임 지도 「빈 방」 and 「복사」 (E1). `door`: the side a blank room's first exit is on. */
  makerRoomNew(gameId: string, from: { copy: string } | { door: 'left' | 'right' }): Promise<RoomCreated>
  /** 기획판의 요청을 사람이 확인한 뒤: every missing room at once, then the doors between them. */
  makePlannedRooms(request: import('../openRequest').NewRoomsRequest): Promise<import('../openRequest').PlannedRoomsResult>
  /** 기획판에서 받은 이 방의 목표, 방 그림, 문 조건. null: none. */
  roomPlan(gameId: string, room: string): Promise<import('../maker/roomPlan').RoomPlan | null>
  editRoomPlan(gameId: string, room: string, edit: import('../maker/roomPlan').RoomPlanEdit): Promise<import('../maker/roomPlan').RoomPlan | null>
  makerRoomCreate(gameId: string, source: string, room: string, size: Point, displayName?: string, copyPerimeter?: boolean, description?: string): Promise<ActionResult>
  makerRoomSave(gameId: string, room: string, session: string, revision: string, placement: RoomPlacement,
    confirm: boolean, restorePass?: RoomPlacement['passEdits'], renames?: RoomExitRename[], claims?: string[], wallRevision?: RoomSnapshot['wallRevision']): Promise<RoomSave>
  makerRoomRepaint(gameId: string, room: string, request: import('../maker/roomRepaint').RepaintRequest): Promise<import('../maker/roomRepaint').RepaintState>
  makerRoomRepaintHero(gameId: string, room: string): Promise<import('../maker/room').RoomPictureImage | null>
  makerRoomImportPicture(gameId: string, room: string, from?: RoomPictureFrom): Promise<RoomPictureImport | null>
  makerRoomBackgrounds(gameId: string): Promise<RoomBackground[]>
  makerRoomLinkedIds(gameId: string, room: string): Promise<{ ok: true; ids: string[] } | { ok: false; message: string }>
  makerRoomDraft(gameId: string, room: string, session: string, placement: RoomPlacement | null, base: RoomPlacement, motionNames?: string): RoomDraftResult
  makerRoomAcknowledgeResize(gameId: string, room: string, id: string): Promise<RoomResizeReceipt[]>
  /** `afterAddonUpdate`: the editor puts the room in right after replacing the add-on; the whole add-on is checked first. */
  /** `version`: the saved version that goes in. The working room must still be that version; it is then marked as the one in the game. */
  makerRoomPublish(gameId: string, room: string, revision: string, approval?: RoomPublishApproval, afterAddonUpdate?: boolean, version?: number, history?: string[]): Promise<RoomPublishResult>
  /** 「판으로 저장」: keeps the working room as the next numbered version. */
  makerRoomFilm(gameId: string, room: string, send?: { first: [number, number]; revision: string }): Promise<import('../maker/filmRoom').FilmPreview>
  makerRoomVersionSave(gameId: string, room: string, revision: string): Promise<RoomVersionSave>
  gameScreenLayout(gameId: string): Promise<GameScreen>
  gameScreenSave(gameId: string, layout: GameScreen, backgroundHash?: string): Promise<void>
  gameScreenIcons(gameId: string): Promise<{ path: string; title: string }[]>
  gameScreenIcon(gameId: string, path: string): Promise<string | null>
  /** The UI sets the game screen can use, in the game or not yet. */
  gameScreenLook(gameId: string): Promise<GameScreenLook>
  /** Copies a set into the game when it is not there yet and says its folder under assets/ui. */
  gameScreenUiInstall(gameId: string, key: string): Promise<string>
  /** Copies a pixel font of the app and its licence into the game. */
  gameScreenFontInstall(gameId: string, id: string): Promise<void>
  /** 「Godot에서 해 보기」: saves a version when the working room is not one yet, and makes that version's scene. */
  /** 「해 보기」 (K1): puts every changed room in, then `scene` is what to open. `skip`: rooms the user left out. */
  /** 게임 지도: reading writes no file. */
  makerMap(gameId: string): Promise<GameMap>
  /** Items some room of the game uses as a key: placed, in a chest or behind a door. */
  roomKeyItems(gameId: string): Promise<string[]>
  makerMapEdit(gameId: string, edit: GameMapEdit): Promise<GameMapResult>
  /** Another hero with the old one's values, in every other room too. The open room's own placement is not written. */
  makerPlayerChange(gameId: string, request: PlayerChangeRequest): Promise<PlayerChangeResult>
  makerPlayerChangeStep(gameId: string, id: string, direction: 'undo' | 'redo'): Promise<PlayerChangeResult>
  makerDoorReturns(gameId: string, from: { room: string; exit: string }, links: import('../maker/map').RoomExitLink[]): Promise<import('./maker').DoorReturnsResult>
  makerDoorReturnsStep(gameId: string, id: string, direction: 'undo' | 'redo'): Promise<import('./maker').DoorReturnsResult>
  /** The room's saved map-preview.png as a data URL. */
  makerMapPicture(gameId: string, room: string): Promise<string | null>
  makerOtherRoomsToPlay(gameId: string, open: string): Promise<string[]>
  makerRoomsPlay(gameId: string, open?: { room: string; scene?: string }, skip?: string[]): Promise<RoomsPlay>
  makerRoomVersionTry(gameId: string, room: string, revision: string): Promise<RoomVersionTry>
  makerRoomVersionRead(gameId: string, room: string, version: number): Promise<RoomPlacement | null>
  /** Writes 「장면 열었음」 or 「직접 해 봄」 for one version into room-checks.json. */
  makerRoomCheck(gameId: string, room: string, version: number, mark: RoomCheckMark): Promise<RoomVersions>
  /** Whether the game starts in this room (its main scene), and why 「게임 시작 방으로 정하기」 cannot be used. */
  makerRoomStart(gameId: string, room: string): Promise<RoomStartState>
  /** 「게임 시작 방으로 정하기」: a main scene the user chose is replaced only with `replaceChosen`. */
  makerRoomSetStart(gameId: string, room: string, replaceChosen?: boolean): Promise<RoomStartSet>
  /** readProgress included (mergeJob); null when the character folder has no readable spec.json. */
  makerGet(gameId: string, char: string): Promise<MakerView | null>
  makerReadDiagnosis(gameId: string, char: string, step: StepId, file: string): Promise<string | null>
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
  makerRestoreRegistration(gameId: string, char: string, choice?: MaterialRecoveryChoice): Promise<ActionResult & { message?: string }>
  /** 게임에 넣기 again after a last confirm that was recorded but not put in the game (status.py prepare, then register). */
  makerFinish(gameId: string, char: string, metadata?: AssetRegistrationMetadata): Promise<MakerActionResult>
  /** Kind-specific setup through one channel. Refused once the agent started. */
  makerSaveSetup(gameId: string, char: string, setup: AssetSetup): Promise<MakerActionResult>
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
    sideChoice?: 'first' | 'reverse'
    reclassification?: import('../maker/map').TerrainClassification
  }, metadata?: AssetRegistrationMetadata): Promise<MakerActionResult>
  makerRoomProjection(gameId: string, char: string): Promise<Point[]>
  makerRoomBoundary(gameId: string, char: string, file: string, sha256: string, box: [number, number, number, number], retry: boolean): Promise<MakerActionResult>
  makerMapTerrain(gameId: string, char: string, draft?: {
    sideChoice?: 'first' | 'reverse'
    revision: string; cells: import('../maker/map').MapFix['terrain']; tileset: string; token?: string
    settings?: import('../maker/map').TerrainReviewSettings
  }): Promise<unknown>
  /** requestRedo → decisions.json. */
  makerRedo(gameId: string, char: string, step: StepId, reason: string, discardPlacement?: boolean, retry?: StrongerRetry): Promise<MakerActionResult>
  /** Joint moves or painted cells → append-only decisions.json. */
  makerFix(gameId: string, char: string, step: StepId, edits: FixEdits, reason: string): Promise<MakerActionResult>
  /** pickCandidate → decisions.json. choice is a candidate path relative to the character folder. */
  makerPick(gameId: string, char: string, step: StepId, choice: string, fromRejected?: true): Promise<MakerActionResult>
  /** art/make/_game.json: the game's view (side when missing). */
  makerGameSettings(gameId: string): Promise<GameMakeFile>
  /** 새 에셋's starting 그림체와 색 and the game's view and tile size. */
  makerDefaults(gameId: string): Promise<NewAssetDefaults>
  /** 이 게임의 시점 → art/make/_game.json. */
  makerSaveGameSettings(gameId: string, view: CameraView, tileSize?: number, characterHeightRatio?: number | null, floorThickness?: number, smoothHeight?: number | null): Promise<MakerActionResult>
  /** A maker image, or a registered prop's own PNG when requested, as a data URL. */
  makerImage(gameId: string, char: string, relPath: string, source?: 'registered-prop'): Promise<string | null>
  /** Path-checked maker JSON or a registered prop's prop.json. The caller validates its shape. */
  makerOpenPlacementFile(gameId: string, char: string): Promise<ActionResult>
  makerJson(gameId: string, char: string, relPath: string, source?: 'registered-prop'): Promise<unknown>
  /** 팔레트 파일 고르기: an open dialog (.gpl, .hex, .txt) from <game>/palettes/; null when cancelled (importPaletteFile). */
  makerPickPalette(gameId: string, forGame?: boolean): Promise<PalettePickResult | null>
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
  /** 맵에서 싸워 보기: the recorded fights in gym/fights, each with the values it was played with. */
  gymFights(gameId: string): Promise<import('../fightRecord').FightList>
  /** Writes gym/fights/<name>.json, under another name when it is taken. The answer's `id` is the record's. */
  gymSaveFight(gameId: string, fight: import('../fightRecord').FightDraft): Promise<PlaySaveResult>
  /** Moves the fight's file to the Mac 휴지통; put back from there, it is listed again. */
  gymDeleteFight(gameId: string, id: string): Promise<ActionResult>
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
  gymNewItem(gameId: string, name: string, displayName: string): Promise<NewItemResult>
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
  /** Writes the attempt's proposed skill to the target skill or a new skill (`name`); never changes shared effects. */
  applyExperimentAttempt(gameId: string, id: string, attempt: string, mode: 'skill' | 'new', name: string): Promise<PlaySaveResult>
  /** 확정: the skill file first when `apply`, then the adoption. */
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
  onOpenRequest(listener: () => void): () => void
  onChanged(listener: (event: ChangedEvent) => void): () => void
  onAixelGodotImportFailed(listener: (event: { gameId: string; message: string }) => void): () => void
  onGodotImportWait(listener: (event: { gameId: string; waiting: boolean }) => void): () => void
  onGameExportChanged(listener: (event: GameExportUpdate) => void): () => void
  onGymProgress(listener: (event: GymProgressEvent) => void): () => void
  /** G1: per-case progress of gymCombatRun. Separate from onGymProgress, which the general gym detail consumes. */
  onGymCombatProgress(listener: (event: import('../combat').CombatProgressEvent) => void): () => void
  onGymPlayEnded(listener: (event: GymPlayEndedEvent) => void): () => void
  onAppControl(listener: (request: AppControlRequest) => void): () => void
  /** Every change of a run: start, activity, stop, end. */
  onAgentRun(listener: (run: AgentRunView) => void): () => void
}

/** aixel library: import screen, new-version notices, game profile, migration lock (M3, import-contract.md). */
export interface AixelApi {
  /** `app`: the aixel app folder 「aixel에서 열기」 starts (설정, else found beside this repository), null when none. */
  /** `profile`: the version this game last wrote to the library's profiles folder, null when none. */
  aixelSettings(gameId: string): Promise<{ links?: import('../aixelScreen').AixelLibraryLink[]; library: string | null; profileAuto: boolean; app: string | null; profile?: { version: number; writtenAt: string | null } | null }>
  /** Folder dialog; null when cancelled. A folder without library.json is refused with a sentence. */
  /** `profile` is the automatic profile write right after the pick; absent when this game writes it only by hand. */
  /** `palette`: the game's palette reference does not fit the picked library (`paletteRefProblem`). */
  aixelFirstLibrary(gameId: string, path: string): Promise<boolean>
  aixelUnlinkLibrary(gameId: string, path: string): Promise<{ palette?: string }>
  aixelPickLibrary(gameId: string, mode?: 'add' | 'replace', previous?: string): Promise<{ library: string; profile?: import('../aixelImport').AixelProfileWrite; palette?: string } | { problem: string } | null>
  /** Folder dialog for the aixel app folder (app-wide); null when cancelled, a sentence when it is not aixel. */
  aixelPickApp(): Promise<{ app: string } | { problem: string } | null>
  /** M36a 「aixel에서 열기」: aixel opens the target's screen (started first when it is not running). */
  aixelOpen(gameId: string, target: import('../aixelOpen').AixelOpenTarget): Promise<import('../aixelOpen').AixelOpenResult>
  aixelSetProfileAuto(gameId: string, on: boolean): Promise<void>
  /** recover: finish or roll back interrupted aixel imports first (the import screen asks; counters do not). */
  aixelLibrary(gameId: string, recover?: boolean, library?: string, focus?: string): Promise<import('../aixelScreen').AixelLibraryScreen>
  /** A picture inside the game or its library folder, as a sheet; null when unreadable or outside both. */
  aixelImage(gameId: string, ref: import('../aixelImport').AixelImageRef, thumb?: boolean): Promise<SpriteSheet | null>
  aixelPlan(gameId: string, bundle: string, rejoins?: import('../aixelImport').RejoinAnswers): Promise<import('../aixelImport').AixelImportPlan>
  aixelApply(gameId: string, request: import('../aixelImport').AixelImportApply): Promise<import('../aixelImport').AixelImportResult>
  aixelAffectedRooms(gameId: string, materials: import('../aixelImport').AixelRoomMaterial[]): Promise<import('../aixelImport').AixelRoomTarget[]>
  aixelRepublishRooms(gameId: string, targets: import('../aixelImport').AixelRoomTarget[], confirmed: boolean): Promise<import('../aixelImport').AixelRoomBatchResult>
  aixelPlacedActors(gameId: string, asset: string): Promise<import('../aixelImport').AixelRoomTarget[]>
  aixelScalePlacedActors(gameId: string, asset: string, scale: number, targets: import('../aixelImport').AixelRoomTarget[]): Promise<import('../aixelImport').AixelRoomBatchResult>
  aixelNotices(gameId: string, dismissRecovery?: boolean): Promise<import('../aixelImport').AixelNotices>
  aixelWriteProfile(gameId: string, library?: string): Promise<import('../aixelImport').AixelProfileWrite>
  /** 게임 설정 › 게임 팔레트: the library's palettes and the linked one's state (palettes.md 6절). */
  aixelPalettes(gameId: string): Promise<import('../aixelImport').AixelPaletteChoices>
  /** Copies the library's current version of a palette into the game and links it; also 「게임 팔레트 갱신」. */
  aixelUsePalette(gameId: string, paletteId: string): Promise<import('../aixelImport').AixelPaletteUse>
  /** B01 「참조 해제 (GPL 유지)」: the game stops naming an aixel palette; its .gpl copy stays. */
  aixelUnlinkPalette(gameId: string): Promise<void>
  /** 게임 설정 › 게임 화풍: the library's styles and the saved version this game names (W79 plan 1절). */
  aixelStyles(gameId: string): Promise<import('../aixelImport').AixelStyleChoices>
  /** Names the library's current version of a style as the game style (also 「N판으로 갱신」); null: 「고르지 않음」. */
  aixelUseStyle(gameId: string, styleId: string | null): Promise<import('../aixelImport').AixelStyleUse>
  aixelManagedLock(gameId: string, char: string): Promise<import('../migration').MigrationMakerLock | null>
  migrationList(gameId: string): Promise<import('../migration').MigrationScreenData>
  migrationPickCopy(gameId: string, rehearsal: boolean): Promise<string | null>
  migrationConfirmOriginal(gameId: string): Promise<string | null>
  migrationPickLibrary(gameId: string, root: string): Promise<void>
  migrationBatch(gameId: string, command: import('../migration').MigrationBatchCommand): Promise<import('../migration').MigrationBatchResult>
  /** Base picture and motions of an installed asset's registered folder (game-relative `dir`). */
  aixelInstalledSummary(gameId: string, dir: string): Promise<import('../aixelScreen').AixelFolderSummary | null>
}

/** `window.wb`: every method by its own name. */
export interface WorkbenchApi extends ConfigApi, AssetsApi, MakerApi, GymApi, AgentsApi, EventsApi, AixelApi {}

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
}

export interface AssetsApi {
  listPaths(gameId: string): Promise<PathResult<PathListing>>
  getPath(gameId: string, ref: PathRef): Promise<PathResult<PathSnapshot>>
  getSkillPathLink(gameId: string, skillId: string): Promise<PathResult<SkillPathLinkEntry | null>>
  saveSkillPathLink(gameId: string, skillId: string, edit: SkillPathLinkEdit): Promise<PathResult<SkillPathLinkEntry>>
  /** Puts one redrawn cut of a partial request back to its preserved draft and checks it, or undoes the last such
   * restore with the files kept from before it (clip.py restore-cut). */
}
