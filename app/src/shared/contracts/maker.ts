import type { HumanCheckView } from '../humanCheck'
import type { AssetRole } from './assets'
import type { AgentCommands, AutoRun } from '../agents'
import type { ArtStyleId } from '../maker/artStyles'
import type { CandidatePreview, CharacterSpecFile, Criteria, Outline, SpecByKind, SpecFile, StepCheck } from '../maker/files'
import type { MakeJob } from '../maker/job'
import type { AssetIds, CameraView, ReadyAssetKind } from '../maker/kinds'
import type { Point, SideSkeleton } from '../maker/projection'
import type { RequestSet } from '../maker/mapRequests'
import type { MapMaterialBlocker, RoomMaterialChange, RoomSnapshot } from '../maker/room'
import type { RoomDoodleAttachment, RoomDoodleSummary } from '../maker/roomDoodle'
import type { Problem } from '../maker/result'
import type { StepId } from '../maker/steps'

// ───────────────────────── View models: asset maker (새 에셋, art/make/<char>/) ─────────────────────────
// Domain types (spec, skeleton, job, requests) come from shared/maker; the renderer also calls the skeleton3d edits,
// File access goes through IPC.

/** A maker action: ok, or problems with the field to mark and a Korean sentence to show. */
/**
 * `autoRun`: what happened after the decision (자동 이어서 실행); `register`: the last confirm also put the asset in the
 * game (확정하고 게임에 넣기), or why it could not.
 */
export type MakerActionResult = { ok: true; autoRun?: AutoRun; register?: MakerRegistrationResult; notice?: string } | { ok: false; problems: Problem[] }


export type MakerRegistrationBackup = { path: string; backup: string }

export type MakerRegistrationResult = { ok: true; backups?: MakerRegistrationBackup[]; notice?: string }
  | { ok: false; message: string; nextAction?: 'migrate-registration' | 'restore-character-basis'; addonOutdated?: true }

export interface RegistrationChoiceImages {
  game: string
  maker: string
  /** Absent when a PNG cannot be decoded, null when the dimensions differ. */
  changedPixels?: number | null
}

export type RoomPublishApproval = { token: string; phase: 'existing' | 'prepared' }
export type RoomPublishResult =
  | { ok: true; room: RoomSnapshot; backups?: MakerRegistrationBackup[]
    /** The game now starts in this room (its main scene became the room's published scene). */
    startRoomSet?: true
    /** The start room could not be moved to this room (an open Godot editor). */
    startRoomProblem?: string }
  | { ok: true; reopenProblem: string }
  | { ok: false; message: string; revision?: string; registration?: MaterialRegistrationPreview; approval?: RoomPublishApproval
    conflict?: true; materialBlockers?: MapMaterialBlocker[]
    /** The game's add-on cannot draw this room (lights or brightness): the editor offers to replace it with the app's. */
    addonOutdated?: true }

/** A room 「해 보기」 waits for: its question is answered in the room itself. */
export interface RoomStop { room: string; title: string; message: string; addonOutdated?: true }
/** 「해 보기」 (K1): the scene to open and the rooms put into the game for it. */
export type RoomsPlay = { ok: true; scene: string; rooms: { room: string; version: number }[]; notes: string[]
    /** `from.room` as it is in the game now, when this play put it in. */
    opened?: Extract<RoomPublishResult, { ok: true }> }
  | { ok: false; message: string; stopped: RoomStop[]; rooms: { room: string; version: number }[] }

const roomMaterialKindLabel = (kind: RoomMaterialChange['kind']) => ({ wall: '벽 세트', tileset: '타일셋', material: '재질', prop: '소품' })[kind]

export function roomMaterialNotice(changes: RoomMaterialChange[]): string {
  const title = changes.some(({ needsCheck }) => needsCheck) ? '재료 확인 필요' : '재료가 바뀜'
  return `${title} · ${changes.map(({ kind, name, displayName }) => displayName ?? `${roomMaterialKindLabel(kind)} ${name}`).join(', ')}`
}

export const roomMaterialSummary = (changes: RoomMaterialChange[]): string =>
  changes.map(({ kind, name, displayName }) => `${displayName ?? name}(${roomMaterialKindLabel(kind)})`).join(', ')

/** W96 clip: the next step at the end of each room notice, which asset cards show first (TodoItem.next). */
export const ROOM_UPDATE_NEXT = '게임에 다시 넣으세요'
/** Starts every reason that only says the room's output is older than the room; putting the room in makes it again. */
export const ROOM_OUTPUT_OLD = '제작 화면에서 05를 다시 실행해'
export const ROOM_FIRST_PUBLISH_NEXT = '방 편집에서 게임에 넣으세요'
export const ROOM_MATERIAL_NEXT = '방 편집에서 게임에 다시 넣으세요'
export const ROOM_UPDATE_NOTICE = `제작본이 게임보다 새로움 · ${ROOM_UPDATE_NEXT}`
export const ROOM_FIRST_PUBLISH_NOTICE = `아직 게임에 넣지 않음 · ${ROOM_FIRST_PUBLISH_NEXT}`
export const CHARACTER_BASIS_NEXT_STEP = '제작의 기준 그림을 등록할 때로 되돌리거나, 바뀐 그림은 새 이름으로 만드세요'
export const registrationChoiceNotice = (paths: readonly string[]) => paths.every(path => path.endsWith('.aseprite'))
  ? '게임 편집본 처리를 고르세요' : '게임 파일 처리를 고르세요'

export type MakeListState = 'draft' | 'active' | 'review' | 'attention' | 'ready'

export type MakerViewOf<K extends ReadyAssetKind> = Omit<MakerView, 'spec'> & { spec: SpecByKind[K] }

export interface MaterialRecoveryConflict {
  token: string
  target: string
  current: string
  original?: string
  cancelRegistration?: true
}

export interface MaterialRecoveryChoice {
  token: string
  use: 'current' | 'original' | 'archive'
}

export interface RegistrationFileChoices {
  token: string
  files: { path: string; keep: boolean; replace: boolean; removes?: true }[]
}

export interface MaterialRegistrationPreview {
  characterMotions?: string[]
  partMotionNotice?: string
  directionMotionNotice?: string
  state: 'new' | 'reinstall' | 'migrate' | 'update' | 'repair' | 'current' | 'blocked' | 'recovery-needed'
  dir: string
  files: { path: string; detail: string }[]
  reason?: string
  guidance?: string
  approval?: string
  /** File revision for an update that needs no separate approval. */
  revision?: string
  replacesPreserved?: true
  replacesEditedRoomMap?: true
  replacesReferencedPose?: true
  backups?: MakerRegistrationBackup[]
  fileChoices?: RegistrationFileChoices
  choicePaths?: string[]
  keepApproval?: string
  keepProblem?: string
  replaceProblem?: string
  registrationSearchPath?: string
  nextAction?: 'find-registration' | 'new-asset-name' | 'recover-room-placement' | 'review-room-passage' | 'restore-character-basis' | 'update-workbench' | 'preview-height-room' | 'publish-room-in-editor'
  journal?: string
  conflict?: MaterialRecoveryConflict
}

export const poseAsepriteUnexportedMessage = 'Aseprite에서 저장한 무기 자세가 반영되지 않았습니다.'

export interface PartMoveBasis { attempt: number; fingerprint: string }
export type PartMoveMode = 'preview' | 'selected' | 'together'
export interface PartMoveChange {
  cell: Point
  from: string | null
  to: string
  cleared: string[]
  overwritten: { before: string; after: string } | null
}
export type PartMoveResult = MakerActionResult & { changes?: PartMoveChange[] }

export interface PartReviewSnapshot {
  basis: PartMoveBasis
  rig: unknown
  parts: Record<string, unknown>
  checks: unknown
  problem: string | null
  canPrepare: boolean
}

/** The detail pane for an asset being made: 종류별 설정 → 기준 → 요청 → 제작. Re-read on a `maker` change event. */
export interface MakerView {
  humanCheck?: Partial<Record<StepId, HumanCheckView>>
  /** Made by 새 이름으로 복사 from `name` (shown as title); role: the source's role it moves at its first registration. */
  copiedFrom?: { name: string; title: string; role?: AssetRole }
  canOpenAseprite?: boolean
  touchAsepriteUnexported?: boolean
  asepriteUnexported?: { step: '07-directions' | '06-poses'; files: string[] }
  propRooms?: { name: string; count: number; version: 1 | 2 | 3 }[]
  mapMaterialBlockers?: MapMaterialBlocker[]
  /** Saved draft reference and whether current settings allow at least one painted cell to be sent. */
  roomDoodle?: RoomDoodleSummary
  roomDoodleEditable?: boolean
  mapCompatibilityWarning?: string
  /** Why workbench-map.json could not be read (broken JSON, wrong shape), shown beside the handoff. */
  mapCompatibilityProblem?: string
  mapRegistrationProblem?: string
  changedRoomMaterials?: RoomMaterialChange[]
  registration?: MaterialRegistrationPreview
  char: string
  displayName?: string
  /** Relative to the game folder, e.g. `art/make/goblin_sword` (for 파일 위치 열기). */
  dir: string
  /** The 3D skeleton is spec.skeleton. */
  spec: SpecFile
  camera?: CameraView
  /** Side view of the saved skeleton (projectSide) with the joints added or removed on the 관절 stage; null when it cannot be projected (the reason is in sendProblems). */
  skeleton: SideSkeleton | null
  /** status.json exists: the agent started, so skeleton and criteria can no longer change (only the 관절 stage adds or removes joints, in skeleton.json). */
  locked: boolean
  /** Saved, and spec.json changed since (its sha256 is not the manifest's): save requests again. */
  stale: boolean
  /** What blocks 요청 저장 (sendProblems); empty = can save. */
  sendProblems: Problem[]
  /** `/make goblin_sword`. */
  command: string
  /** Commands to run manually after saving a request or a decision. Saving never launches an agent. */
  runCommands: AgentCommands & { prompt?: string }
  /** status.json + decisions.json merged: step states, outputs, checks, waiting decisions, can* flags, hint. */
  job: MakeJob
  /** A file the app could not read, e.g. `status.json: 이 앱보다 새 형식입니다. …`; null when all read. Buttons are off when set. */
  fileProblem: string | null
  /**
   * 디자인 후보's dry runs of 02 (`<candidate>.preview.json`, written by the agent before it stops for the pick), by
   * candidate path as in job.steps[…].candidates; null when the file is missing or unreadable.
   */
  previews: Record<string, CandidatePreview | null>
  /** Current designs kept off the candidate list, including excluded character crops. Their dry runs are in `previews`. */
  rejected?: string[]
  /** Reasons in 01-design/checks.json, keyed by rejected candidate path. */
  rejectedChecks?: Record<string, StepCheck[]>
  /** Exclusions the user can accept after seeing the recorded reason. */
  rejectedPickReasons?: Record<string, string>
  /** A failed 06's parts screen on this attempt, read in main for the header and 할 일 alike (W30-2 review): 'edit' moves
   *  cells, 'prepare' readies an older attempt first, null neither. Absent when 06 has not failed. */
  partEdit?: 'edit' | 'prepare' | null
  /** Read-only fallback while a character's current sheet has no cropped candidates. */
  designSheet?: string
  agyDesignSheet?: string
  designSources?: Record<string, 'codex' | 'agy'>
  /** Current material or tileset designs in file order, including designs the check did not promote: what
   *  「현재 후보 다시 검사」 checks again. A material also lists them all as its candidates. */
  designFiles?: string[]
  /**
   * The diagnosis text of each step whose status names one (status.json `diagnosis`, normally a failed 02), by step id.
   * The step's `cause` is on job.steps; stages.ts failureRoute gives the redo target and the words for it.
   */
  diagnoses: Partial<Record<StepId, MakerDiagnosis>>
  /** Picked design for the 02 conversion review, relative to the asset folder. */
  pixelDesign?: string | null
  /** 픽셀 그림 확정 (04-touch): what to put side by side and check; null before 04 has a result or for kinds without 04. */
  touchReview: TouchReview | null
  /** Picture to keep on stage while the agent works, with its source and the reason sent for a direct redo. */
  workingStage?: {
    step: StepId
    progress?: string
    picture: { file: string; caption: string } | null
    redo: { label: string; reason: string | null } | null
  } | null
}

/** A diagnosis .md as the agent wrote it, cut to MakerDiagnosis text limits. */
export interface MakerDiagnosis {
  /** Relative to the asset folder. */
  file: string
  /** null when the file cannot be read. */
  text: string | null
  /** The file was longer than the app shows; open the file for the rest. */
  truncated: boolean
}

export interface TouchPatchRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 픽셀 그림 확정's comparison: pictures as paths relative to the asset folder (read with makerImage), each null when the
 * file is not there.
 */
export interface TouchReview {
  /** The picked design: its `.main.png` body when the sheet has one, else the picked file. */
  design: string | null
  /** The verified copy sent with the saved design request, as a PNG data URL. */
  sketchImage?: string
  /** 02's conversion, `02-pixel/pixel.png`. */
  pixel: string | null
  pixelHeight?: number
  /** The touched picture, `04-touch/base.png`. */
  base: string | null
  room?: string
  /** `04-touch/review/base-*.png` (1×/4×, light/dark backgrounds), sorted. */
  comparisons: string[]
  /** Cells changed by hand (`04-touch/patches.json`): how many, and each reason with its count, in first-seen order. */
  patches: { count: number; reasons: { reason: string; count: number; regions: TouchPatchRect[] }[] }
  /** Details that must survive: 02's `resample.json` mustReview, else the request's mustKeep (`yellow eyes (#e8c45a)`). */
  mustKeep: string[]
}

/** 그림체 참고 choices: registered assets of this game with a confirmed picture to copy to style-ref.png. */
export interface StyleRefOption {
  /** The registered folder name, what spec.styleRef stores. */
  name: string
  /** asset.json displayName, else the name. */
  title: string
  kind: ReadyAssetKind
}

export type CharacterMakerView = MakerView & { spec: CharacterSpecFile }

export interface MakerRequestsView {
  requests: RequestSet
  referenceImage?: string
  sketchImage?: string
  roomDoodle?: { attachment: RoomDoodleAttachment; layoutImage: string }
  /** Same as MakerView.sendProblems. */
  problems: Problem[]
}

/** 기준 › 팔레트 파일: the colours read from it (lowercase `#rrggbb`), or why they could not be read. */
export type PaletteReadResult = { ok: true; colors: string[] } | { ok: false; message: string }
/**
 * 새 에셋's starting 그림체와 색 (NewAsset.dc.html): the latest made asset's choices in this game, else the game palette.
 * `from` says where they came from, shown under the fields.
 */
export interface NewAssetDefaults {
  palette: Criteria['palette'] | null
  artStyle: ArtStyleId | null
  outline: Outline
  /** `game-unreadable` (W99 g1 review 10): the game settings name a palette file that does not read. */
  from: { kind: 'make'; title: string | null } | { kind: 'game' } | { kind: 'game-unreadable'; file: string } | null
  view: CameraView
  tileSize: number
  characterHeightRatio?: number
  floorThickness?: number
  assetIds?: AssetIds
  characterFacing?: 'front'
  registeredCharacters?: CharacterSizeReference[]
  /** W60d: the game screen in cells, the new room's starting size. */
  roomSize?: [number, number]
}
export interface CharacterScalePreview {
  character: CharacterSizeReference
  gameScale: number
  player: (CharacterSizeReference & { gameScale: number }) | null
  floors: { name: string; title: string; image: string; width: number; height: number; footY: number }[]
}
export interface CharacterSizeReference {
  name: string
  title: string
  image: string
  width: number
  height: number
}
/** 주인공 바꾸기: `room` is the open one, which its editor changes itself. */
export interface PlayerChangeRequest { room: string; from: string[]; to: string; everyRoom: boolean }
export interface PlayerChange {
  /** For taking it back and doing it again. */
  id: string
  /** How many other rooms changed, and those that could not. */
  rooms: number
  skipped: { title: string; why: string }[]
  /** Skills on the old hero's keys and weapons that the new one cannot use, and those copied for it. */
  lost: { name: string; why: string }[]
  copied: string[]
}
export type PlayerChangeResult = ({ ok: true } & PlayerChange) | { ok: false; message: string }
/** 「여기서 게임 끝」 in the room editor (W183): the ways back to the door, taken off doors of other rooms. `skipped`: titles. */
export interface DoorReturns { id: string; rooms: number; skipped: string[] }
export type DoorReturnsResult = ({ ok: true } & DoorReturns) | { ok: false; message: string }
/** 파일 고르기: the file the spec will name (relative to the game folder), its colours, and whether it was copied in. */
export type PalettePickResult = { ok: true; file: string; colors: string[]; copied: boolean } | { ok: false; message: string }

export type RegistrationSearchAction = 'start' | 'continue' | 'cancel'
export interface RegistrationSearchResult {
  state: 'more' | 'cancelled' | 'blocked' | 'link' | 'reinstall'
  message: string
  found?: string[]
  expected?: string
  remaining?: string[]
  pending?: number
  approval?: string
  changedPaths?: string[]
}
