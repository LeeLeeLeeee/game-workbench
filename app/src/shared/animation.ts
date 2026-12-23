import type { HumanCheckView } from './humanCheck'
import type { AnimationPose, PoseEditorDraft, PosePoint, WeaponTips } from './animationPose'
import type { PathPlacement, PathPoint, PathRef, TimedPath } from './paths'
import type { AgentCommands, AgentRunState, AutoRun, QueuePosition } from './agents'
import type { CharacterDirections, DirectionId, MotionView, SpriteSheet, WeaponItem } from './contracts/assets'
import type { BodyKind } from './maker/skeleton3d'
import type { MotionHand } from './weapon'

/** The motion sent to the agent: a style's title and flow, or null when the agent picks one for the character. */
export interface ChosenStyle { title: string; flow: string[] }

export const DIRECTION_LABELS: Record<DirectionId, string> = {
  e: '오른쪽', s: '아래', n: '위', w: '왼쪽', se: '오른쪽 아래', ne: '오른쪽 위', sw: '왼쪽 아래', nw: '왼쪽 위'
}

export function isDirectionId(value: unknown): value is DirectionId {
  return typeof value === 'string' && Object.hasOwn(DIRECTION_LABELS, value)
}

export function isBasePicture(name: string): boolean {
  return ['기준그림', 'base'].includes(name.toLowerCase())
}

export function directionPicture({ name, of, dir }: Pick<MotionView, 'name' | 'of' | 'dir'>): DirectionId | undefined {
  if (of === '기준그림' && dir) return dir
  const suffix = name.startsWith('기준그림-') ? name.slice('기준그림-'.length) : undefined
  return isDirectionId(suffix) ? suffix : undefined
}

export function characterMotionSummary(motions: readonly MotionView[]): string {
  let count = 0
  let directions = 0
  for (const motion of motions) {
    if (directionPicture(motion)) directions++
    else if (!isBasePicture(motion.name)) count++
  }
  return (count > 0 ? `동작 ${count}개` : '기준 그림') + (directions > 0 ? ` · 방향 그림 ${directions}개` : '')
}

export function missingMotionDirectionsNotice(
  motions: readonly (Pick<MotionView, 'name' | 'of' | 'dir'> & { frameCount: number | null })[],
  directions: CharacterDirections
): string | undefined {
  const missing = motions.filter(motion => !motion.of && !isBasePicture(motion.name) && !directionPicture(motion) &&
    (motion.frameCount ?? 0) >= 2 && directions.drawn.some(dir => dir !== directions.base &&
      !motions.some(variant => variant.of === motion.name && variant.dir === dir)))
  if (!missing.length) return undefined
  const guide = missing.some(motion => (motion.frameCount ?? 0) <= 16)
    ? '2–16프레임 동작은 동작 목록에서 빠진 방향을 요청할 수 있습니다.'
    : '방향을 요청하려면 기준 동작이 2–16프레임이어야 합니다.'
  return `기존 동작 ${missing.length}개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다. ${guide}`
}

export function directionReference(motions: readonly MotionView[], directions: CharacterDirections, direction: DirectionId): MotionView | undefined {
  const tagged = motions.find(m => m.of === '기준그림' && m.dir === direction && m.sheet.frameCount === 1)
  if (tagged || direction !== directions.base) return tagged
  return motions.find(m => isBasePicture(m.name) && m.sheet.frameCount === 1)
}

export interface AnimationRequest {
  motion: string
  sourceMotion: string
  sourceFrame: number
  /** The reference is a frame of another request still in review (its sheet.png), not of a registered motion (2026-11-18). */
  sourceJob?: string
  frameCount: number
  durationMs: number
  loop: boolean
  direction: string
  /** On the base request, prepare the other drawn directions after it is registered. */
  otherDirections?: boolean
  /** What the motion is for (the preset's purpose, or the user's words for another motion). */
  purpose?: string
  /** The chosen style; null = the agent picks one fitting the character (2026-11-18). Old requests have neither. */
  style?: ChosenStyle | null
  /** With style null: the user's hint for the agent's pick (e.g. 날개로 날아다니고 다리는 거의 안 씀). */
  styleHint?: string
  /** Anything else the user asks for (may be empty when purpose or style says enough). */
  brief: string
  hand?: boolean
  route: 'sheet' | 'gif' // Keep legacy GIF requests readable; new requests use sheet.
}

export interface AnimationMarkupRef { frame: number; id: string; revision: number; sha256?: string }

export interface AnimationAttachments {
  /** Saved revisions in the source request (create) or the request being retried. */
  markup?: AnimationMarkupRef[]
  userPoses?: PoseEditorDraft
  path?: AnimationPathEdit
}

export interface AnimationPathEdit {
  ref: PathRef
  sha256: string
  startFrame: number
  endFrame: number
  placement: PathPlacement
  rescale?: boolean
  times?: Record<number, number>
}

export interface AnimationPathAttachment {
  version: 1
  path: TimedPath
  sha256: string
  startFrame: number
  endFrame: number
  placement: PathPlacement
  left: boolean
  anchor: PathPoint
  durationMs: number
  intervals: number[]
  points: PathPoint[]
  samples: (PathPoint & { frame: number; tMs: number; dx: number; dy: number })[]
  weaponTips: WeaponTips
  rigSha256?: string
}

export interface AnimationPoseOverlay {
  joints: Record<number, [PosePoint, PosePoint][]>
  tips: Record<number, WeaponTips>
}

export interface AnimationCreateRequest extends AnimationRequest { attachments?: AnimationAttachments }
export interface AnimationRetryOptions { targetFrames?: number[]; attachments?: AnimationAttachments }

export interface AnimationAttachmentFiles {
  markup?: AnimationMarkupRef[]
  userPoses?: { sha256: string; rigSha256: string }
  path?: { sha256: string }
}

export interface AnimationSpec extends AnimationRequest {
  version: 1
  id: string
  asset: string
  createdAt: string
  parent: string | null
  source: { file: string; sha256: string; layout: string; palette: string[]; paletteSha256: string }
  frameWidth: number
  frameHeight: number
  /** The only frames to revise, numbered from 1. Omitted for a whole motion. */
  targetFrames?: number[]
  /** The registered motion this direction follows, and its timing at the time of the request. */
  of?: string
  durations?: number[]
  attachments?: AnimationAttachmentFiles
  /** This request has an app-owned attachment record beside its working directory. */
  attachmentsApproved?: true
  /** The registered asset's part rig was copied to rig/ (clip.py pose can pose it), and its body. */
  rig?: boolean
  body?: BodyKind | null
}

/** What clip.py review left in result.json beyond the checks (2026-11-18); null fields for older results. */
export interface AnimationReviewFacts {
  humanCheck?: HumanCheckView
  /** ready = finished as far as the agent can tell; draft = not touched up, or open problems remain. */
  verdict: 'ready' | 'draft' | null
  /** Problems the agent could not fix, with their frames. */
  open: string[]
  /** Numbers against the reference that look off, per frame (1-based; 0 = the whole motion). */
  warnings: { frame: number; text: string }[]
  /** One line: minutes, image generations, cells touched up. */
  metrics: string | null
  revision?: { redrawn: number[]; retimed: number[] }
  /** The style the agent followed (plan.md's 동작 방식 line), when the request left it to the agent. */
  styleLine: string | null
}

export interface AnimationView {
  spec: AnimationSpec
  dir: string
  state: 'requested' | 'working' | 'review' | 'edited' | 'failed' | 'published'
  toolFailure?: true
  /** A verified draft was stored when the edited motion last passed review. */
  revertable?: boolean
  /** The cut the last check put back to the preserved draft, while 「되돌리기 취소」 can still undo it. */
  restoredCut?: number
  scopeFailure?: { affectedFrames: number[]; suggestedTargetFrames: number[] }
  poseDraft?: PoseEditorDraft
  initialPoses?: Record<number, AnimationPose>
  poseDurations?: number[]
  poseConflict?: { frames: number[]; reason: string }
  path?: AnimationPathAttachment
  poseOverlay?: AnimationPoseOverlay
  sharedShapes?: number[][]
  /** An agent is making it now, by 할 일's rule: the app's run is going, or the agent's own working status is fresh. */
  running: boolean
  queued?: QueuePosition
  lastRun?: AgentRunState
  liveStamp?: string
  label: string
  message: string
  stale: boolean
  superseded?: true
  reference: SpriteSheet
  reviewedSheetSha256?: string
  heldWeapon?: { item: WeaponItem; hand: MotionHand }
  sheet: SpriteSheet | null
  durations: number[]
  checks: string[]
  review: string
  facts: AnimationReviewFacts
  /** 1 for a first request, 2 for its first 다시 요청, … */
  attempt: number
  canPublish: boolean
  commands: AgentCommands & { prompt: string }
}

export interface AnimationLiveFrames {
  sheet: SpriteSheet | null
  inherited: boolean
  changed?: number[]
}

export interface AnimationReviewReference {
  base: { kind: 'different'; image: string } | { kind: 'same' | 'missing' }
  cut: { kind: 'raw' | 'rig'; image: string } | null
}

/** `trashed`: on registering, how many of the asset's other requests for the motion went to the trash. */
export type AnimationResult = { ok: true; id: string; autoRun?: AutoRun; trashed?: number; directionMessage?: string } | { ok: false; message: string }
