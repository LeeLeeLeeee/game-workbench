// Contract between the aixel import screen (M3-import-ui) and the merge core (M3-merge).
// Explained in docs/design/ai-asset-tool/import-contract.md.

import type { AixelRolledBack } from './aixelScreen'
import type { AssetRole, DirectionId, PortraitInfo } from './contracts/assets'
import type { CombatBox, Delivery, FrameBox } from './play/types'
import type { EffectFile } from './playAssets'

// ───────────────────────── Shared pieces ─────────────────────────

/** `export.json` origin of a bundle; also what `.workbench-registration.source` records. */
export interface AixelSource {
  type: 'asset-tool'
  libraryId: string
  /** Lower-case UUID; never changes for the asset. */
  assetId: string
  /** 1, 2, 3 … per asset. */
  exportVersion: number
}

export const aixelBundleLabel = (version: number): string => `${version}번째 묶음`

export type AixelAssetKind = 'character' | 'item' | 'prop' | 'material' | 'tileset' | 'wall' | 'effect' | 'effect-set' | 'background' | 'ui'

export function usesAixelRoomFormat(kind: AixelAssetKind): boolean {
  return kind === 'prop' || kind === 'material' || kind === 'tileset' || kind === 'wall'
}

export interface AixelRoomFormatConflict {
  name: string
  title: string
  differences: string[]
}

export const AIXEL_SET_PHASES = ['cast', 'travel', 'hit', 'end'] as const
export interface AixelRoomMaterial {
  asset: string
  kind: AixelAssetKind
}
export interface AixelRoomTarget {
  renamedMotions?: boolean
  name: string
  title: string
  revision: string
  unchecked: boolean
  count: number
}
export interface AixelRoomBatchResult {
  updated: number
  problems: { name: string; message: string }[]
}

export type AixelSetPhase = typeof AIXEL_SET_PHASES[number]
export type AixelSetPhases = Record<AixelSetPhase, string | null>

export interface InstalledAixelEffectSet {
  id: string
  name: string
  phases: AixelSetPhases
}

/** A picture the main process can serve. `path` is absolute; the screen loads it through the existing image IPC. */
export interface AixelImageRef {
  smooth?: boolean
  path: string
  /** Frame size when the PNG is a horizontal strip; 0 = the whole PNG. */
  frameWidth: number
  frameHeight: number
  frameCount: number
}

/** The pictures of an enemy that moves by its parts: trail-head.png, trail-body.png, trail-tail.png. */
export type TrailPart = 'head' | 'body' | 'tail'
export const TRAIL_PARTS: readonly TrailPart[] = ['head', 'body', 'tail']
export const TRAIL_PART_LABEL: Record<TrailPart, string> = { head: '머리', body: '몸통', tail: '꼬리' }
/** A walker sends its legs in the same three files. */
export const WALK_PART_LABEL: Record<TrailPart, string> = { head: '윗다리', body: '몸통', tail: '아랫다리' }
export type TrailKind = 'snake' | 'walk'
export const TRAIL_KIND_LABEL: Record<TrailKind, string> = { snake: '뱀', walk: '보행' }
/** 「뱀의 머리」 or 「보행 윗다리」: a body alone does not say whose it is. */
export const trailPartName = (kind: TrailKind, part: TrailPart) =>
  kind === 'walk' ? '보행 ' + WALK_PART_LABEL[part] : '뱀의 ' + TRAIL_PART_LABEL[part]
export const trailPath = (part: TrailPart) => 'trail-' + part + '.png'

/** Pixel counts of a three-way picture compare. All counts are cells (opaque or not) that differ. */
export interface AixelPixelCounts {
  /** Last install → game now. */
  game: number
  /** Last install → new bundle. */
  bundle: number
  /** Cells both sides changed. */
  overlap: number
}

/** Where the comparison base (last install) came from. */
export type AixelBase =
  /** Completed journal of the last aixel import (`files[].after`), bytes kept for pictures. */
  | 'import'
  /** `art/make/<name>/aixel-managed.json.gameFiles` written by `aixel migrate`. */
  | 'migrate'

// ───────────────────────── Library list (left column, 4-*) ─────────────────────────

/** What one library entry means for this game. UI: new → 새로, newer → 새 묶음, same → 같은 묶음. */
export type AixelEntryStatus = 'new' | 'newer' | 'same' | 'older' | 'blocked'

export interface AixelLibraryEntry {
  source: AixelSource
  name: string
  kind: AixelAssetKind
  /** Absolute bundle folder `exports/<assetId>/`. */
  bundle: string
  exportedAt: string | null
  thumbnail: AixelImageRef | null
  /**
   * A value or layer effect with no sheet picture, or a 스킬 그림 묶음's effect, drawn in the list the way the
   * asset list draws effects. `sheets` maps the effect's sheet file names to absolute paths in the bundle.
   */
  effect?: { file: EffectFile; sheets: Record<string, string> }
  formatWarning?: string
  /** A wall set's 「높이 옆면 가능 · 한 단 Npx」 or 「높이 옆면 못 씀 · …」 (none for top-down sets). */
  heightFaces?: string
  /** A wall set whose format differs from the make settings (`formatWarning`) but fits an existing room. */
  fitsRoom?: true
  status: AixelEntryStatus
  /** Korean sentence when status is older or blocked, e.g. 다른 라이브러리에서 들인 같은 ID. */
  blockedWhy: string | null
  /** Present when the game already has this asset. */
  installed: {
    asset: string
    /** Game-relative registered folder. */
    dir: string
    exportVersion: number
    importedAt: string
    displayName: string
    base: AixelBase
    pendingHandEdit?: true
  } | null
  /** Rooms using the installed asset; 0 when not installed. */
  rooms: { rooms: number; placements: number }
  /** `export.json.profile`; null = made without a profile. */
  profile: { gameId: string; version: number } | null
  /** 1-6: an effect that a listed 스킬 그림 묶음 carries; importing that set installs it too. */
  partOf?: { assetId: string; name: string }
  /**
   * A cell of an aixel 문틀 벌, which aixel sends one prop bundle per cell (`export.json.doorSet.assetId`). `name`
   * is the set's name, the bundle name before 「 · 」.
   */
  doorSet?: { assetId: string; name: string }
}

export type AixelLibraryView =
  /** 4-3: no library in settings. */
  | { state: 'no-library' }
  /** Folder set but `library.json` or `exports/` unreadable. `why` is shown as is. */
  | { state: 'unreadable'; library: string; why: string }
  | {
      state: 'ready'
      library: string
      libraryName: string
      app?: string
      libraryId: string
      readAt: string
      /** This game's profile as last written; null if never written. */
      profile: { gameId: string; version: number; summary: string } | null
      /** Entries made with this game's profile or with no profile, newest export first. */
      entries: AixelLibraryEntry[]
      /** Bundles made with another game's profile; not listed with the others, named in the foot (1-2). `sendable`: aixel can send it to this game too. */
      otherProfiles: { assetId: string; name: string; kind: AixelAssetKind; profile: string; sendable?: true }[]
      /** Registered assets with no aixel source (left column foot). */
      gameOnly: { count: number; names: string[] }
      /** Imports finished by recovery when this view was read (설치 중 끊긴 것을 이어서 끝냄). */
      recovered: { assetId: string; displayName: string; exportVersion: number }[]
    }

// ───────────────────────── Import plan ─────────────────────────

/**
 * Per file of the registered folder. Three hashes, null = absent.
 * unchanged: game = base and bundle = base.  game-changed: only the game moved (kept).
 * bundle-changed: only the bundle moved (taken).  both-changed: both moved to different bytes (a choice).
 * bundle-added: new in the bundle, absent in base and game.  bundle-removed: in base, gone from the bundle.
 * game-owned: companions, references/ outside bundle key poses, and other game files; never touched.
 */
export type AixelFileState =
  | 'unchanged' | 'game-changed' | 'bundle-changed' | 'both-changed'
  | 'bundle-added' | 'bundle-removed' | 'game-owned'

export interface AixelFileCompare {
  /** Relative to the registered folder, `/` separated, NFC. */
  path: string
  state: AixelFileState
  base: string | null
  game: string | null
  bundle: string | null
  /** Motion this PNG belongs to (game name), or null for asset.json, markers and others. */
  motion: string | null
  /** PNG only, when base bytes exist. */
  pixels: AixelPixelCounts | null
  images: { base: AixelImageRef | null; game: AixelImageRef | null; bundle: AixelImageRef | null } | null
}

/**
 * Bundle motion ↔ game motion, matched by motionId (the game side's motionId comes from the
 * registration marker or the lock file). Game motions without a motionId are game-only.
 * same: same name and sheet.  changed: same name, new sheet or timing.  renamed: same id, new name (only the name moves).
 * new: only in the bundle.  removed: installed before, gone from the bundle (a choice).  game-only: made in the game; kept.
 */
export type AixelMotionState = 'same' | 'changed' | 'renamed' | 'new' | 'removed' | 'game-only'

export const STRIKE_ACTION = { melee: '타격', dash: '타격', projectile: '발사', area: '장판 생성' }

export interface AixelStrike {
  id: string
  name: string
  kind: Delivery['kind']
  departure?: { before: number; after: number }
  warning?: { start: number; before: number; after: number }
  delay?: { before: number; after: number }
  /** Times of its own that began with the skill; the import leaves them. */
  windows?: { label: string; fromMs: number }[]
  before: { frame: number; feet: number; height?: number; ms?: number }
  after: { frame: number; feet: number; height?: number; ms?: number }
  /** The skill's cut once its cuts have followed their pictures; `follows` when that already moves it. */
  skillFrame: number
  follows?: true
  scale: number
  boxes: CombatBox[]
  range?: { before: number; after: number; custom: boolean; boxes: CombatBox[] }
}

export type AixelStrikePicks = Record<string, { timing?: boolean; range?: boolean; warning?: boolean }>

export interface AixelMotionPair {
  strikes?: AixelStrike[]
  keepsStrikePicture?: boolean
  motionId: string | null
  state: AixelMotionState
  gameName: string | null
  bundleName: string | null
  gameFrames: number | null
  /** The game sheet's own cut times (asset.json durations), when it has one for each cut. */
  gameDurations?: number[]
  bundleFrames: number | null
  /**
   * Old (game) frame index → new (bundle) frame index or null when the frame is gone. 0-based.
   * Same index = same frame (bundle v1 has no frame ids; they come in M4). null when the core cannot tell.
   */
  frameMap: (number | null)[] | null
  /** The game's sheet is a 모형 (W201). */
  gameModel?: true
  /** The bundle's sheet is a 모형. */
  bundleModel?: true
  /** gameModel only: skill values whose cuts stay but start or end at another time in the new sheet, in ms from the start. */
  times?: { label: string; game: [number, number]; bundle: [number, number] }[]
  /** gameModel only: the frame or foot row changed under a hand or a skill set in the game. */
  reshaped?: { game: AixelSheetShape; bundle: AixelSheetShape }
}

export interface AixelSheetShape { width: number; height: number; groundY: number | null }

/** A game-owned value that points at frames of a motion. Frames are 0-based, inclusive. */
export interface AixelFrameValue {
  /** Stable within one plan, e.g. `hurtbox:attack:body` or `skill:fire_punch:hitbox:attack`. */
  id: string
  where: 'hurtbox' | 'skill-active' | 'skill-hitbox' | 'skill-sound' | 'skill-effect' | 'reaction' | 'hand' | 'motion-sound'
  /** Game-relative file that holds it. */
  file: string
  /** Korean label, e.g. 공격이 닿는 범위 · 불꽃 주먹. */
  label: string
  from: number
  to: number
}

/** A game value that refers to a motion by name (skills, reactions). Used to warn before deleting or renaming. */
export interface AixelMotionUse {
  lostKeys?: string[]
  file: string
  label: string
}

/** Things the user must decide before install. `id` is stable for the same plan hash. */
export type AixelImportChoice =
  /** 4-1 ① a file both sides changed. Not raised for a motion sheet that already has a lost-frames choice. */
  | {
      kind: 'file'
      id: string
      path: string
      motion: string | null
      pixels: AixelPixelCounts | null
      related?: string[]
      wallSet?: true
      /** A moving part: its picture and points go together. `pointsDiffer`: the game's points are not the bundle's. */
      trail?: { part: TrailPart; pointsDiffer: boolean; kind: TrailKind }
      /** The bundle moves another way than the game: the three pictures and points come from one side. */
      trailKinds?: { game: TrailKind; bundle: TrailKind }
      propLayers?: { firstCutEdited: boolean; metadataChanged: boolean; deletedLayers: number; /** It comes or came with state pictures. */ states?: true
        /** Its 성공 연출 goes with the group and is not the game's. */ animation?: 'changed' | 'removed' }
      effectLayers?: true
      /** An item's or a prop's cut times and their sheet, as one. `pixels` is null when the bundle has none or only the times differ. */
      itemAnimation?: true
      /** A moving tileset is chosen as one group. `bundleMoves` = the arriving version has water cuts. */
      tileMotion?: { picturesEdited: boolean; bundleMoves: boolean; metadataChanged: boolean; deletedMotionFiles: number; deletesVariants: boolean }
      keepGameDisabledReason?: string
    }
  /** 4-1 ② the new sheet loses frames that game values point at. */
  | {
      kind: 'lost-frames'
      id: string
      motionId: string
      gameName: string
      gameFrames: number
      bundleFrames: number
      /** Game frames with no counterpart in the bundle (0-based). */
      lostFrames: number[]
      values: AixelFrameValue[]
      /** The game also edited this sheet; keep-game then keeps those edits. */
      gameEditedSheet: boolean
      keepGameDisabledReason?: string
    }
  /** 4-1 ③ a motion installed before is gone from the bundle. */
  | {
      kind: 'removed-motion'
      id: string
      motionId: string
      gameName: string
      uses: AixelMotionUse[]
      /** The directions that go or stay with this one answer. None for a motion with a single picture. */
      directions?: { motionId: string; dir: DirectionId }[]
      /** A 모형: aixel's ordinary bundles carry drawn pictures only, so it stays unless deleting is picked. */
      model?: true
    }
  /** A separate direction picture installed before is gone from the bundle. */
  | { kind: 'removed-direction'; id: string; gameName: string; direction: DirectionId; path: string }
  /** The moving parts installed before are gone from the bundle. */
  | { kind: 'removed-trail'; id: string; uses: AixelMotionUse[]; /** They were a walker's. */ walk?: true }
  /** 4-1 ③ A game `hand` edit conflicts with the bundle's `hand` or frame layout. */
  | {
      kind: 'hand'
      id: string
      motionId: string
      gameName: string
      /** Korean summary of the game edit, e.g. 오른손을 2px 내림. Null when not describable. */
      gameChange: string | null
      /** Korean reason why this hand cannot be kept with the new motion layout. */
      keepGameDisabledReason?: string
    }
  | { kind: 'item-made-for'; id: string; gameAsset: string; bundleAsset: string; gameName: string; bundleName: string }
  | { kind: 'item-poses'; id: string; path: string; keepGameDisabledReason?: string }
  | { kind: 'effect-sheet'; id: string; layers: string[]; withBundleOnly: string[] | null; disabledReason?: string }

export type AixelImportAnswer =
  | { kind: 'file'; pick: 'keep-game' | 'take-bundle' }
  /** move: every value id of the choice → new 0-based frame. drop: take the bundle, delete those values. */
  | { kind: 'lost-frames'; pick: 'keep-game' }
  | { kind: 'lost-frames'; pick: 'move'; moves: Record<string, number> }
  | { kind: 'lost-frames'; pick: 'drop' }
  | { kind: 'removed-motion'; pick: 'keep' | 'delete' }
  | { kind: 'removed-direction'; pick: 'keep' | 'delete' }
  | { kind: 'removed-trail'; pick: 'keep' | 'delete' }
  | { kind: 'hand'; pick: 'keep-game' | 'take-bundle' }
  | { kind: 'item-made-for'; pick: 'keep-game' | 'take-bundle' }
  | { kind: 'item-poses'; pick: 'keep' | 'delete' }
  | { kind: 'effect-sheet'; pick: 'update' }

/** Game-owned values written on a first install (4-2). Later edits go through the existing asset IPC. */
export interface AixelGameValues {
  displayName: string
  role: AssetRole | null
  gameScale: number
}

export type AixelPlanStatus =
  /** Not in the game yet (4-2). */
  | 'first-install'
  /** Same version and content (4-1d). Nothing to install. */
  | 'same'
  /** Higher version over an import or a migration (4-1). */
  | 'update'
  /** Cannot import; `why` says why (older version, same version with other content, other library, unreadable bundle). */
  | 'blocked'

export interface AixelImportComparison {
  bundleHash: string
  manifestHash: string | null
  files: { path: string; hash: string | null }[]
}

export type RejoinAnswers = Record<string, { pick: 'link' | 'skip' } | { pick: 'rename'; name: string }>
export interface RejoinMotion {
  id: string
  name: string
  gameName: string
  suggested: string
  suffixes: string[]
  skipped: boolean
  /** Why the game's motion cannot take this one; only the other two answers are left. */
  linkProblem?: string
  /** The two pictures that share a name: the motion itself, or the direction of it that does. */
  game: { name: string; image: AixelImageRef | null; times: number[]; smooth: boolean }
  incoming: { name: string; image: AixelImageRef | null; times: number[]; smooth: boolean }
}

export interface RejoinPrompt {
  motions: RejoinMotion[]
  occupied: string[]
}

export interface AixelImportPlan {
  rejoin?: RejoinPrompt
  rejoins?: RejoinAnswers
  refreshDoorSet?: boolean
  /**
   * Hash over the bundle hash, every game file the plan read (registered folder, registration record,
   * lock file, skill files, settings) and the choice list. applyAixelImport rebuilds the plan and refuses on a mismatch.
   */
  planHash: string
  comparison?: AixelImportComparison
  unreadableBundle?: true
  status: AixelPlanStatus
  /** Korean sentence; set when status is blocked. */
  why: string | null
  source: AixelSource
  name: string
  kind: AixelAssetKind
  bundle: string
  exportedAt: string | null
  installed: AixelLibraryEntry['installed']
  /** What the bundle brings (4-2 line under the picture). */
  bundleSummary: {
    effectDurations?: number[]
    itemPictureChanged?: boolean
    portrait?: PortraitInfo
    base: AixelImageRef | null
    /** A character bundle's motions carry their sheet and play times (M53 재생 before install). */
    motions: { name: string; frames: number; of?: string; sheet?: AixelImageRef; hold?: number; durations?: number[]; model?: true
      /** Stops on its last cut. */
      once?: true }[]
    colors: number
    detail?: string
    gameConnection?: string
    bodyHeight?: number
    /** W75real2-11: a body aixel sized by its length (물개); 방에서의 크기 measures and names its long side. */
    measure?: 'length'
    /** v4: the pictures, with a snake's default body count or a walker's legs. `stride` is a walker's, in source pixels. */
    trail?: { kind: TrailKind; count: number; stride?: number; parts: { part: TrailPart; picture: AixelImageRef }[] }
  }
  shadowChange?: string
  notes?: string[]
  files: AixelFileCompare[]
  motions: AixelMotionPair[]
  choices: AixelImportChoice[]
  /** Values the game keeps whatever is picked (4-1 foot). Null on a first install. */
  hasHurtboxes?: boolean
  gameKeeps: (AixelGameValues & { rooms: { rooms: number; placements: number } }) | null
  roleWhy?: string
  /** First install only: why the suggested scale is not 1. */
  scaleWhy?: string
  /** First install only: the scale suggested for a hero of this game, and for anyone else (who keeps the proportion to a person). */
  roleScales?: Record<'player' | 'other', { gameScale: number; why?: string }>
  /** First install (later for a motion that is new): where each motion can be hit, in px of the picture (bodyBox.ts). */
  bodyBoxes?: Record<string, FrameBox[]>
  /** How the game judges hits: 'top' for a quarter view too. */
  bodyView?: 'side' | 'top'
  /** First install only: suggested name, role, and scale. */
  suggested: AixelGameValues | null
}

// ───────────────────────── Apply ─────────────────────────

export interface AixelImportApply {
  rejoins?: RejoinAnswers
  bundle: string
  planHash: string
  comparison?: AixelImportComparison
  /** One answer per choice id of the plan. */
  answers: Record<string, AixelImportAnswer>
  strikes?: AixelStrikePicks
  /** Returned when the selected replacement does not fit rooms that use it. */
  roomApproval?: string
  /** Required on a first character install. */
  gameValues?: AixelGameValues
}

export const propLayerKeepNotice = (firstCutEdited: boolean, states = false) => states
  ? '게임에서 고친 소품 그림이나 정보가 있어 게임 쪽을 유지했습니다'
  : firstCutEdited
  ? '게임에서 고친 첫 컷이 있어 새 레이어를 받지 않았습니다'
  : '게임에서 고친 소품 정보나 레이어가 있어 게임 쪽을 유지했습니다'

export const tileMotionKeepNotice = (picturesEdited: boolean, bundleMoves: boolean) => picturesEdited
  ? `게임에서 고친 타일 그림이 있어 ${bundleMoves ? '움직임' : '새 묶음'}을 받지 않았습니다`
  : '게임에서 고친 타일 정보나 물결 그림이 있어 게임 쪽을 유지했습니다'

export type AixelImportResult =
  | {
      status: 'installed' | 'updated' | 'already-installed' | 'kept-installed'
      asset: string
      /** Game-relative registered folder. */
      dir: string
      from: number | null
      to: number
      /** 4-1c two columns, Korean lines. */
      received: string[]
      kept: string[]
      /** Effects actually installed or updated while importing a set. */
      installedEffects?: string[]
      gameConnection?: string
    }
  /** Game or bundle changed after the plan was read. Nothing written; read the plan again. */
  | { status: 'stale'; why: string; gameChanged?: boolean }
  /** Answers missing or not matching a choice. Nothing written. */
  | { status: 'needs-choices'; missing: string[]; why: string }
  /** The selected replacement does not fit rooms that use it. Nothing written. */
  | { status: 'needs-room-approval'; why: string; roomApproval: string; rooms: AixelRoomFormatConflict[] }
  /** Install refused or rolled back; the game keeps the old version (4-4). Answers stay valid for a retry. */
  | { status: 'failed'; why: string; unchanged: boolean }

/** Core functions M3-merge exports from `app/src/main/assets/aixelImport.ts`. The CLI uses the same two. */
export type PlanAixelImport = (bundle: string, game: string) => AixelImportPlan
export type ApplyAixelImport = (game: string, request: AixelImportApply) => AixelImportResult

// ───────────────────────── New-version notice ─────────────────────────

/** An installed asset whose library has a higher exportVersion. Asset list and registration screen show it as text. */
export interface AixelNewVersion {
  libraryLabel?: string
  asset: string
  dir: string
  displayName: string
  assetId: string
  installedVersion: number
  latestVersion: number
  exportedAt: string | null
  /** 모형 motions of the game whose drawn picture is in that bundle; directions count as their motion. */
  pictures?: string[]
}

export interface AixelNotices {
  /** null when no library is set or it cannot be read; then there are no notices. */
  library: string | null
  newVersions: AixelNewVersion[]
  fresh?: number
  recovered?: Extract<AixelLibraryView, { state: 'ready' }>['recovered']
  rolledBack?: AixelRolledBack[]
  /** The game's aixel palette has a newer version in the library (not updated by itself). */
  palette?: AixelPaletteUpdate
}

/** One aixel library palette, as the game settings list it. */
export interface AixelPaletteItem {
  paletteId: string
  name: string
  version: number
  colors: string[]
}

/** The game copy is `version`; the library has moved on to `latest`. */
export interface AixelPaletteUpdate {
  paletteId: string
  name: string
  version: number
  latest: number
  /** Places where the colour list differs, as aixel counts it when saving. */
  changedColors: number
}

/** 게임 설정 › 게임 팔레트 › aixel 팔레트. */
export interface AixelPaletteChoices {
  /** null: no library is linked, or it cannot be read (`why`). */
  library: string | null
  why?: string
  palettes: AixelPaletteItem[]
  /** Palette files the library has but that could not be read. */
  unreadable: string[]
  /** The linked palette's state; null when the game palette is not an aixel copy. */
  linked: null | { paletteId: string; name: string | null; version: number; latest: number | null; changedColors: number }
  /** The profile, not written by itself, still names another palette reference than the settings. */
  unwritten: boolean
}

/**
 * What is wrong with the game's aixel palette reference in the linked library: the palette is not there,
 * or only older versions are (the game copy is of a later one). null when it fits: the same version, or a newer one
 * (「게임 팔레트 갱신」).
 */
export function paletteRefProblem(linked: Pick<NonNullable<AixelPaletteChoices['linked']>, 'paletteId' | 'version' | 'latest'>): string | null {
  if (linked.latest === null) return `게임 팔레트 「${linked.paletteId}」 ${linked.version}판 · 이 보관함에 없음`
  return linked.latest < linked.version ? `게임 ${linked.version}판 · 여기엔 ${linked.latest}판까지` : null
}

export type AixelPaletteUse =
  | { ok: true; paletteId: string; version: number; file: string; colors: string[]; offPaletteAssets: string[] }
  | { ok: false; message: string }

/** One aixel library style in the 게임 화풍 list: its current version. */
export interface AixelStyleItem {
  styleId: string
  name: string
  version: number
  /** Saved test drawings of the current version. */
  tests: number
}

/** The game's chosen style version as the library holds it now. Pictures are absolute paths inside the library. */
export interface AixelStyleChosen {
  styleId: string
  /** The name at the saved version, else the name the settings kept. */
  name: string
  version: number
  /** The library's current version; null when the style is gone. */
  latest: number | null
  /** The saved version itself can be read (its picture paths and values below come from it). */
  found: boolean
  /** Values that differ between the saved and the current version. */
  changedValues: number
  /** The newest test drawing made with the saved version; null when there is none. */
  test: string | null
  examples: string[]
  /** The palette the saved version recommends (name null: that palette version is gone); `same`: it is the game palette (any version). */
  palette: { name: string | null; same: boolean } | null
}

/** 게임 설정 › 게임 화풍. */
export interface AixelStyleChoices {
  /** null: no library is linked, or it cannot be read (`why`). */
  library: string | null
  why?: string
  styles: AixelStyleItem[]
  /** Style files the library has but that could not be read, by the name they carry. */
  unreadable: string[]
  /** The styles folder exists but cannot be listed: not the same as having no style. */
  failed?: string
  /** null: no style (「고르지 않음」 or never set). */
  chosen: AixelStyleChosen | null
  /** The library's game profile does not name the setting yet (automatic writing is off, or the write failed). */
  unwritten: boolean
}

export type AixelStyleUse =
  | { ok: true; style: import('./types').AixelStyleRef | null; profile: AixelProfileWrite | null }
  | { ok: false; message: string }

// ───────────────────────── Game profile (5-5) ─────────────────────────

/** `<library>/profiles/<gameId>.json`, as in export-bundle-spec.md 「게임 프로필」. */
export interface AixelGameProfile {
  schemaVersion: 1
  gameId: string
  /** The game's name as the app shows it (선택 칸). */
  name?: string
  /** The game folder's leaf name, used for display when name is absent. */
  folderName?: string
  version: number
  view: 'side' | 'top'
  tileSize: { width: number; height: number } | null
  floorThickness?: number
  palette: string[] | null
  /** The aixel palette `palette` was copied from (palettes.md 6절); absent when the game palette is a plain file. */
  paletteRef?: import('./types').AixelPaletteRef | null
  /** Older free-text style; workbench writes null. */
  style: string | null
  /** 게임 화풍: the saved style version new assets start from; null when 「고르지 않음」, absent when never set. */
  styleRef?: { styleId: string; version: number } | null
  referenceHeight: number | null
  /** The game screen's height in pixels from project.godot; absent when the game does not set it. */
  screenHeight?: number
  uiExtras?: true
  /** PNG paths relative to the profile file's folder. */
  characters: { name: string; file: string; player?: boolean; gameScale?: number }[]
  items: { name: string; file: string; grip: { x: number; y: number } }[]
}

export type AixelProfileWrite =
  /** `paletteProblem`: the profile names a palette the library lacks (`paletteRefProblem`). */
  | { status: 'written'; path: string; version: number; paletteProblem?: string }
  /** Same content and display metadata as the file already there. */
  | { status: 'unchanged'; path: string; version: number; paletteProblem?: string }
  | { status: 'no-library' }
  | { status: 'failed'; why: string }

// ───────────────────────── Migration lock (registered source) ─────────────────────────

/** `art/make/<name>/aixel-managed.json`: standalone `aixel migrate` writes it before first import.
 * Batch migration in game-workbench writes it after adopting the existing game registration.
 * Draft-only batch migrations use MigrationDraftOwnership in the separate `aixel-draft.json`.
 */
export interface AixelManagedLock {
  version: 1
  managedBy: 'aixel'
  libraryId: string
  assetId: string
  name: string
  registeredDir: string
  migratedAt: string
  exportVersion: number
  /** Game motion name → motionId. */
  motions: Record<string, string>
  /** Registered folder file → SHA-256 at migration; the import base when `base` is 'migrate'. */
  gameFiles: Record<string, string>
  /** Exported bundle file → SHA-256 at migration, if recorded by migration. */
  bundleFiles?: Record<string, string>
}
