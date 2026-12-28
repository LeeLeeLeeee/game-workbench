import type { AutoRun } from '../agents'
import type { CombatBox, FrameBox } from '../combat'
import type { ReadyAssetKind } from '../maker/kinds'
import type { MapOutput } from '../maker/map'
import type { MaterialOutput } from '../maker/material'
import type { MotionSound } from '../motionSounds'
import type { PropPlacement } from '../maker/prop'
import type { TilesetOutput } from '../maker/tileset'
import type { EffectFile, SkillFile } from '../playAssets'
import type { MovementTrail } from '../snakeTrail'
import type { ReactionKey } from '../play/types'
import type { ItemCombat, ItemHold, MotionHand, WeaponPoint, WeaponPoseSet } from '../weapon'
import type { BadgeView, Verdict } from './shell'

/** Motion names from the same character. Missing keys and null both mean no default motion. */
export type CharacterReactions = Partial<Record<ReactionKey, string | null>>

export type DirectionSet = 'top-down' | 'quarter'
export type DirectionId = 'e' | 's' | 'n' | 'w' | 'se' | 'ne' | 'sw' | 'nw'

export interface CharacterDirections {
  set: DirectionSet
  base: 'e' | 's' | 'se'
  drawn: DirectionId[]
  flip: Partial<Record<DirectionId, DirectionId>>
}

/** What this frame should show and how it should lead into the next pose. */
export interface FrameIntent {
  intent: string
  next: string
}

/** Generated poses in reading order; frames maps each cell to a 1-based animation frame. */
export interface KeyPoseLayout {
  file: string
  columns: number
  frames: number[]
}

export interface MotionPartRig {
  version: 1
  groundY?: number
  weapon?: { partId: string; tipId: string }
  frames: { parts: {
    id: string
    name: string
    box: CombatBox
    pivot?: WeaponPoint
    tips?: Record<string, WeaponPoint>
    tipBox?: CombatBox
  }[] }[]
}

/** One horizontal animation strip's own frame layout, never inherited from game settings. */
export interface WeaponlessSheets { body: string; hand: string; sheetSha256: string }

export interface SheetLayout {
  frameWidth: number | null
  frameHeight: number | null
  frameCount: number | null
  durations?: number[]
  hold?: number
  hand?: MotionHand
  directionGroundY?: number
  /** How far the body goes while each cut is on show, in px of the picture (stride.ts). */
  strides?: number[]
  /** Which cuts of a jump stand on the floor (stride.ts). */
  grounded?: boolean[]
  lifts?: number[]
  /** The game's own sounds on its cuts (motionSounds.ts). */
  sounds?: MotionSound[]
  partRig?: MotionPartRig
  weaponless?: WeaponlessSheets
  partRigSheetSha256?: string
  hurtboxes?: FrameBox[]
  hurtboxProblem?: string
  loop?: boolean
  frameIntents?: FrameIntent[]
  keyPoses?: KeyPoseLayout
  of?: string
  dir?: DirectionId
  /** 'model': aixel sent its 모형 (W201), not a drawn picture yet. Absent for a picture. */
  pictureSource?: 'model'
}

export interface PortraitInfo {
  face: [number, number, number, number]
  bottom: number
  facing: 'left' | 'right' | 'front'
}

export const ASSET_ROLES = {
  player: '주인공', enemy: '적', boss: '보스', portrait: '대화 초상화', prop: '소품', item: '아이템',
} as const

export type AssetRole = keyof typeof ASSET_ROLES

export function isAssetRole(value: unknown): value is AssetRole {
  return typeof value === 'string' && Object.hasOwn(ASSET_ROLES, value)
}

export function isGameScale(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export type AssetRegistrationMetadata = Pick<AssetManifest, 'role' | 'gameScale'>

/** `<characterDir>/<asset>/asset.json`; each motion can have a different canvas and frame count. */
export interface AssetManifest {
  display?: 'smooth'
  version: 1
  kind?: ReadyAssetKind
  displayName?: string
  role?: AssetRole
  gameScale?: number
  /** Snapshot of the palette actually used in production, independent of game settings. */
  palette?: { file: string | null; colors: string[] }
  motions: Record<string, SheetLayout>
  reactions?: CharacterReactions
  swapWeapon?: true
  directions?: CharacterDirections
  /** Movement rig. For walking, the head and tail slots hold the upper and lower leg. */
  trail?: MovementTrail
}

export interface WeaponItem {
  name: string
  displayName?: string
  /** Registered item folder relative to the game root. */
  dir: string
  display?: 'smooth'
  size: number
  poseSet: WeaponPoseSet
  hold?: ItemHold
  combat?: ItemCombat
}

export type AssetPresentation =
  | { kind: 'material'; data: MaterialOutput }
  | { kind: 'tileset'; data: TilesetOutput }
  | { kind: 'map'; data: MapOutput }
  | { kind: 'prop'; data: PropPlacement }

/** One asset judgment, keyed by `<char>/<motion>` in `Judgments.assets`. */
export interface AssetJudgment {
  verdict: Verdict | null
  memo: string
  /**
   * sha1 of the PNG bytes at judgment time when there is no `<motion>_n.png`; with one, sha1 of the PNG bytes
   * followed by the `_n.png` bytes. Differs from the current file(s) → changed (바뀜).
   */
  fileHash: string
  /** ISO timestamp. */
  at: string
}

// ───────────────────────── View models: assets tab ─────────────────────────

export type CheckId = 'size' | 'frameCount' | 'palette' | 'transparency' | 'normal'
/** warn → 다시 확인 (REVIEW). Not counted in 실패 n. */
export type CheckStatus = 'pass' | 'fail' | 'warn' | 'no_baseline'

/** One automatic check row: label 크기 / 프레임 수 / 팔레트 / 투명 배경 / 노멀맵 (only with a `_n.png`). */
export interface AutoCheck {
  id: CheckId
  label: string
  status: CheckStatus
  badge: BadgeView
  /** e.g. `프레임 32×32 · 시트 256×32`, `8개 · 기대 8개`, `팔레트 밖 2색 · 3픽셀 (프레임 5, 6)`, `반투명 픽셀 0개`. */
  detail: string
}

/** Pixel position inside a frame; frame is 1-based, x/y are 0-based within the frame. */
export interface PixelPos {
  frame: number
  x: number
  y: number
}

export interface ColorUse {
  /** Lowercase `#rrggbb`. */
  hex: string
  count: number
}

export interface OffPaletteColor {
  hex: string
  pixels: number
  /** 1-based frame indices, ascending. */
  frames: number[]
  /** `2픽셀 · 프레임 5, 6`. */
  detail: string
  positions: PixelPos[]
}

export interface SpriteSheet {
  display?: 'smooth'
  /** `data:image/png;base64,...` of the whole sheet (frames laid out horizontally). */
  image: string
  sheetWidth: number
  sheetHeight: number
  frameWidth: number
  frameHeight: number
  frameCount: number
  /** A registered asset's thumbnail only: the height of the drawing in the game's own picture, before it was shrunk. */
  drawnHeight?: number
}

export interface CharacterRow {
  displayName?: string
  role?: AssetRole
  name: string
  kind: ReadyAssetKind
  badge: BadgeView
  /** First motion's sheet for the 40×40 thumbnail (renderer shows frame 1); null when no readable PNG. */
  thumb: SpriteSheet | null
}

export interface CharacterListView {
  /** From settings; null when unset. */
  characterDir: string | null
  dirExists: boolean
  characters: CharacterRow[]
}

export interface MotionView {
  name: string
  /** A loose PNG shown for inspection, outside the registered motion list. */
  unregistered?: boolean
  /** Relative to the game folder, e.g. `assets/characters/knight/walk.png`. */
  file: string
  sheet: SpriteSheet
  expectedFrames: number | null
  /** True when a playable frame contains a pixel with nonzero alpha. */
  hasVisibleFrames: boolean
  paintedTop?: number
  /** Motion table 프레임 cell: `8 / 8`, `5 / 6`, or `8` without an expected count. */
  framesLabel: string
  /** Remembered FPS, else 12. */
  fps: number
  durations?: number[]
  hold?: number
  hand?: MotionHand
  partRig?: MotionPartRig
  weaponless?: WeaponlessSheets
  hasOriginalWeapon?: boolean
  /** Unscaled image row aligned to the feet in a side view. */
  pictureSource?: 'model'
  groundY?: number
  hurtboxes?: FrameBox[]
  hurtboxProblem?: string
  loop?: boolean
  strides?: number[]
  grounded?: boolean[]
  lifts?: number[]
  sounds?: MotionSound[]
  frameIntents?: FrameIntent[]
  keyPoses?: KeyPoseLayout & { image: string }
  of?: string
  dir?: DirectionId
  checks: AutoCheck[]
  /** 자동 검사 cell: 통과 / 실패 n / 기준 없음. */
  autoBadge: BadgeView
  /** Large illustrations send just the most-used swatches. Totals include all opaque pixels. */
  colorStats?: { colors: number; pixels: number; offColors: number; offPixels: number; offFrames: number[] }
  /** Only for game inspection. Fixed-width #rrggbb strings preserve all colours without a record per colour. */
  checkColors?: { off: string; game?: string }
  /** Colors used, sorted by count desc. */
  colors: ColorUse[]
  offPalette: OffPaletteColor[]
  /** Union of offPalette[].positions. For maps and smooth props both arrays stay empty until the viewer scans the bitmap. */
  offPixels: PixelPos[]
  /** `팔레트 밖 2색 · 3픽셀`, or null when none / no palette. */
  offSummary: string | null
  /** Comparison only. Null skips the game palette for a smooth prop. */
  gamePaletteDifference?: { colors: number; pixels: number } | null
  /** null without a `<motion>_n.png`. `normal` is its data URL, filled by getCharacter only (empty elsewhere). */
  light: { normal: string; normalFile: string } | null
  /** Pixels to outline when the 노멀맵 row fails or says 다시 확인 (like offPixels). */
  normalIssuePixels: PixelPos[]
}

export interface CharacterView {
  portrait?: PortraitInfo
  trail?: MovementTrail & { images: { head: string; body: string; tail: string } }
  trailIssue?: string
  role?: AssetRole
  /** asset.json `gameScale`: how big the game draws the character (rooms place it at this scale); absent means 1. */
  gameScale?: number
  hasRoomWork?: boolean
  aixelManaged?: true
  aixelAssetId?: string
  kind?: ReadyAssetKind
  presentation?: AssetPresentation
  displayName?: string
  name: string
  /** Relative folder, e.g. `assets/characters/knight` (for 파일 위치 열기). */
  dir: string
  /** `32×32 · 동작 3개 · 기준 팔레트 pixel-knights-24.gpl`. */
  summary: string
  /** Palette file name, e.g. `pixel-knights-24.gpl`; null when unset. */
  paletteName: string | null
  /** Why a set palette is not used: `파일을 찾을 수 없음`, `파일을 읽을 수 없음`, `색이 없음`; null otherwise. */
  paletteIssue: string | null
  /** Palette colors as lowercase `#rrggbb`. */
  paletteSwatches: string[]
  paletteSource?: 'production' | 'game'
  paletteOrigin?: string
  gamePalette?: { name: string | null; issue: string | null; swatches: string[] }
  motions: MotionView[]
  reactions?: CharacterReactions
  swapWeapon?: true
  reactionWarnings?: string[]
  directions?: CharacterDirections
  badge: BadgeView
  /** The body of its part rig (06-parts/rig.json), which picks 애니메이션 만들기's fitting motion style; null without one. */
  body?: 'biped' | 'quadruped' | 'custom' | null
  weaponPart: boolean
  hasPartRig?: boolean
}

export interface EffectEntry {
  id: string
  /** `assets/effects/<id>`. */
  dir: string
  effect: EffectFile | null
  /** Why the file cannot be used (unreadable JSON, out-of-range value, sheet size); shown, never auto-fixed. */
  problem: string | null
  sheetImage: string | null
  layerImages?: Record<string, string>
  layerImageHashes?: Record<string, string>
  /** `assets/effects/<id>/sheet.aseprite` when such a source exists. */
  aseprite: string | null
  baked?: boolean
  aixelManaged?: true
  usedBy: { id: string; name: string }[]
}

export interface SkillEntry {
  id: string
  dir: string
  skill: SkillFile | null
  problem: string | null
  /** Referenced effect ids without an effect asset. */
  missing: string[]
  missingSounds?: string[]
  removedMotion?: boolean
  /** Skip for implicit controls, even when an unused draft needs no warning. */
  unavailableMotion?: true
  motionIssue?: 'motion' | 'png'
  enemyUse?: true
  /** Names from workbench-skills.json. Optional until the list reader supplies them. */
  gameNames?: string[]
  playerKeys?: import('../characterSettings').SkillKey[]
  /** Used without a key of its own: it goes off by itself, or a weapon brings it. */
  playerUse?: ('auto' | 'weapon')[]
}

export interface MissingSkillKeys { character: string; id: string; keys: import('../characterSettings').SkillKey[] }
export interface PlayAssetList { missingSkillKeys?: MissingSkillKeys[]; effects: EffectEntry[]; skills: SkillEntry[]; sounds?: import('../sounds').SoundEntry[]; effectSets?: import('../aixelImport').InstalledAixelEffectSet[] }
export type PlaySaveResult = { ok: true; id: string; message?: string; autoRun?: AutoRun } | { ok: false; message: string }
