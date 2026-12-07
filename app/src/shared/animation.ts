import type { HumanCheckView } from './humanCheck'
import type { AnimationPose, PoseEditorDraft, PosePoint, WeaponTips } from './animationPose'
import type { PathPlacement, PathPoint, PathRef, TimedPath } from './paths'
import type { AgentCommands, AgentRunState, AutoRun, QueuePosition } from './agents'
import type { CharacterDirections, DirectionId, MotionView, SpriteSheet, WeaponItem } from './contracts/assets'
import type { BodyKind } from './maker/skeleton3d'
import type { MotionHand } from './weapon'

export const AIXEL_MOTION_BLOCK = 'aixel에서 관리 · 동작은 aixel에서 만듭니다'

/**
 * How a character moves (2026-11-18): a motion's styles are written per movement, so a bat's 걷기 is flying and a
 * slime's is hopping. A registered asset's part rig gives two of them (biped → legs2, quadruped → legs4); for the
 * others the user picks a style, or leaves it to the agent.
 */
export type Movement = 'legs2' | 'legs4' | 'flying' | 'blob' | 'crawl'
export const MOVEMENT_LABELS: Record<Movement, string> = { legs2: '두 발', legs4: '네 발', flying: '날개', blob: '말랑한 몸', crawl: '기어 다님' }
export const BODY_MOVEMENT: Record<BodyKind, Movement | null> = { biped: 'legs2', quadruped: 'legs4', custom: null }

/** One way to play a motion: a title and its flow (shown as cards, sent in the request; the agent follows the flow). */
export interface MotionStyle { id: string; movement: Movement; title: string; flow: readonly string[] }
export interface MotionPreset { id: string; label: string; frames: number; ms: number; loop: boolean; purpose: string; styles: readonly MotionStyle[] }

const style = (motion: string, movement: Movement, title: string, flow: string[]): MotionStyle => ({ id: `${motion}-${movement}`, movement, title, flow })

export const ANIMATION_PRESETS: readonly MotionPreset[] = [
  { id: 'idle', label: '대기', frames: 6, ms: 160, loop: true, purpose: '제자리에서 쉬는 반복 동작. 마지막에서 처음으로 자연스럽게 이어진다.', styles: [
    style('idle', 'legs2', '서서 숨쉬기', ['들이쉼: 몸통이 살짝 올라감', '멈춤', '내쉼: 몸통이 내려감', '장비·털이 한 박자 늦게 따라옴']),
    style('idle', 'legs4', '네 발로 서서 숨쉬기', ['들이쉼: 등이 살짝 올라감', '꼬리·귀가 흔들림', '내쉼: 등이 내려감', '발은 제자리']),
    style('idle', 'flying', '제자리 날갯짓', ['날개 위로', '아래로 침: 몸이 살짝 떠오름', '날개 접힘: 몸이 살짝 내려감', '다시 위로']),
    style('idle', 'blob', '출렁이기', ['눌림: 넓고 낮게', '늘어남: 좁고 높게', '원래 모양', '표면이 잔잔히 흔들림']),
    style('idle', 'crawl', '몸 물결', ['몸 뒤쪽이 살짝 들림', '물결이 앞으로 전해짐', '머리가 살짝 흔들림', '원래 자세'])
  ] },
  { id: 'walk', label: '걷기', frames: 8, ms: 100, loop: true, purpose: '제자리에서 이동하는 반복 동작. 게임 속 이동 거리는 코드가 맡는다.', styles: [
    style('walk', 'legs2', '두 발 걷기', ['앞발 접지', '몸이 내려가며 체중을 받음', '다리 교차', '몸이 올라감', '반대 발로 반복']),
    style('walk', 'legs4', '네 발 걷기', ['대각선 두 다리(앞 오른·뒤 왼)가 앞으로', '몸은 거의 수평', '반대 대각선 두 다리가 앞으로', '꼬리·머리가 가볍게 흔들림']),
    style('walk', 'flying', '날아서 이동', ['날개 위로', '아래로 힘껏 침: 몸이 앞으로 기울며 떠오름', '날개 접힘: 살짝 내려감', '다시 위로']),
    style('walk', 'blob', '통통 튀어 이동', ['눌림', '도약: 위로 늘어남', '체공', '착지: 다시 눌림']),
    style('walk', 'crawl', '기어가기', ['몸 뒤쪽부터 물결이 생김', '물결이 앞으로 전해짐', '머리가 앞으로 나감', '꼬리가 따라옴'])
  ] },
  { id: 'run', label: '달리기', frames: 8, ms: 80, loop: true, purpose: '제자리에서 빠르게 이동하는 반복 동작. 걷기보다 힘이 크고 빠르다.', styles: [
    style('run', 'legs2', '두 발 달리기', ['접지: 무릎을 굽혀 받음', '밀어냄', '공중: 두 발이 모두 떠 있음', '반대 발 접지']),
    style('run', 'legs4', '네 발 질주', ['앞발 모음', '뒷발로 차며 몸을 뻗음', '공중', '앞발 착지']),
    style('run', 'flying', '빠른 비행', ['짧고 빠른 날갯짓', '몸을 앞으로 크게 기울임', '날개를 붙여 미끄러짐', '다시 날갯짓']),
    style('run', 'blob', '연속 튀기', ['낮게 눌림', '앞으로 낮고 빠르게 도약', '짧은 체공', '착지하며 바로 다시 눌림']),
    style('run', 'crawl', '빠르게 기기', ['큰 물결이 빠르게 전해짐', '머리가 낮게 앞으로', '꼬리가 크게 흔들림', '반복'])
  ] },
  { id: 'jump', label: '점프', frames: 6, ms: 100, loop: false, purpose: '한 번 뛰어올랐다가 내려와 착지하는 동작. 한 번만 재생하고 마지막 착지 자세를 유지한다. 높이와 이동은 게임 코드가 맡는다.', styles: [
    style('jump', 'legs2', '두 발 점프', ['준비: 무릎을 굽혀 웅크림', '도약: 다리를 펴며 박차고 오름', '정점: 무릎을 접고 몸이 가장 높음', '하강: 다리를 내려 착지 준비', '착지: 무릎을 굽혀 받음']),
    style('jump', 'legs4', '네 발 도약', ['웅크림: 뒷다리를 모음', '뒷다리로 박차며 몸을 뻗음', '정점: 다리를 모음', '앞발부터 내려 착지']),
    style('jump', 'flying', '솟아오르기', ['날개를 크게 위로', '아래로 힘껏 쳐 솟아오름', '정점: 날개를 편 채 멈춤', '날개를 펴고 내려앉음']),
    style('jump', 'blob', '높이 튀기', ['납작하게 눌림', '위로 늘어나며 튀어오름', '정점: 둥근 모양', '착지: 다시 납작하게']),
    style('jump', 'crawl', '튀어오르기', ['몸을 S자로 감음', '몸을 펴며 튀어오름', '공중에서 곧게 뻗음', '착지하며 다시 굽힘'])
  ] },
  { id: 'attack', label: '공격', frames: 8, ms: 90, loop: false, purpose: '한 번 공격하고 시작 자세로 돌아오는 동작. 공격 순간이 읽혀야 한다.', styles: [
    style('attack', 'legs2', '팔·무기 휘두르기', ['예비: 뒤로 당김', '가속', '타격: 자세를 잠깐 유지', '회수: 시작 자세로']),
    style('attack', 'legs4', '뛰어들어 물기', ['웅크림', '앞으로 뛰어듦', '물기: 입을 크게', '물러남']),
    style('attack', 'flying', '급강하 박치기', ['날개 펴고 위로', '날개 접고 돌진', '타격', '날개 펴며 회복']),
    style('attack', 'blob', '몸통 덮치기', ['뒤로 눌림', '앞으로 늘어나며 덮침', '타격: 납작하게 퍼짐', '모양 회복']),
    style('attack', 'crawl', '튀어나가 물기', ['몸을 S자로 감음', '머리가 앞으로 튀어나감', '물기', '감아 돌아옴']),
    style('shoot', 'legs2', '쏘기', ['무기를 들어 겨눔', '발사: 방아쇠를 당기거나 시위를 놓음', '반동을 받음', '무기를 내림']),
    style('throw', 'legs2', '던지기', ['물건을 든 팔을 뒤로 뺌', '몸과 팔을 앞으로 돌림', '손을 펴서 물건을 놓음', '균형을 잡고 돌아옴'])
  ] },
  { id: 'dash', label: '돌진', frames: 6, ms: 70, loop: false, purpose: '짧고 빠르게 앞으로 나가는 동작. 이동은 게임 코드가 맡는다.', styles: [
    style('dash', 'legs2', '박차고 돌진', ['준비: 낮게 웅크림', '강하게 밀기', '돌진: 앞으로 크게 기울임', '제동']),
    style('dash', 'legs4', '네 발 도약', ['뒷발 모음', '도약', '몸을 길게 뻗음', '착지 제동']),
    style('dash', 'flying', '날개 펴고 활강', ['날개를 크게 침', '날개 편 채 미끄러짐', '감속하며 날개 접음']),
    style('dash', 'blob', '미끄러지듯 돌진', ['낮게 깔림', '앞으로 길게 늘어나 미끄러짐', '모양이 모임']),
    style('dash', 'crawl', '빠르게 미끄러지기', ['몸을 곧게 폄', '앞으로 미끄러짐', '다시 굽힘'])
  ] },
  { id: 'hurt', label: '피격', frames: 4, ms: 100, loop: false, purpose: '맞고 움찔했다가 돌아오는 짧은 동작.', styles: [
    style('hurt', 'legs2', '뒤로 젖혀짐', ['충격: 뒤로 젖혀짐', '움츠림', '회복']),
    style('hurt', 'legs4', '움찔 물러남', ['충격: 몸이 뒤로 밀림', '머리를 숙임', '회복']),
    style('hurt', 'flying', '공중에서 밀려남', ['충격: 날개가 흐트러짐', '뒤로 밀려 내려감', '날개를 다시 폄']),
    style('hurt', 'blob', '찌그러짐', ['충격: 한쪽이 납작하게', '출렁임', '모양 회복']),
    style('hurt', 'crawl', '몸 비틀기', ['충격: 몸이 꺾임', '움츠림', '원래 자세'])
  ] },
  { id: 'die', label: '쓰러짐', frames: 8, ms: 130, loop: false, purpose: '쓰러져 멈추는 동작. 마지막 자세를 유지하고 처음으로 돌아가지 않는다.', styles: [
    style('die', 'legs2', '쓰러짐', ['충격', '균형을 잃음', '무릎 꺾임', '바닥에 쓰러짐', '정지']),
    style('die', 'legs4', '옆으로 쓰러짐', ['충격', '다리가 풀림', '옆으로 쓰러짐', '정지']),
    style('die', 'flying', '추락', ['날갯짓이 멈춤', '떨어짐', '바닥에 부딪힘', '날개를 펼친 채 정지']),
    style('die', 'blob', '녹아내림', ['흔들림', '무너짐', '바닥에 퍼진 웅덩이', '정지']),
    style('die', 'crawl', '뒤집혀 멈춤', ['경련', '몸이 뒤집힘', '정지'])
  ] }
]

/** A request title keeps the game's motion name alongside its preset label. */
export function animationMotionTitle(motion: string, baseMotion = motion): string {
  const preset = ANIMATION_PRESETS.find(({ id }) => id === baseMotion)
  return preset ? `${preset.label} (${motion})` : motion
}

/** The style of a preset that fits this movement, if any. */
export const fittingStyle = (preset: MotionPreset, movement: Movement | null): MotionStyle | null =>
  movement === null ? null : preset.styles.find((s) => s.movement === movement) ?? null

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

export function fixedDirectionReference(motions: readonly MotionView[], directions: CharacterDirections, direction: DirectionId): MotionView | undefined {
  const reference = directionReference(motions, directions, direction)
  // A top-down character drawn in three-quarter view has a separate east picture even for its base direction.
  if (direction !== directions.base || (direction === 'e' && reference?.name === '기준그림-e')) return reference
  return undefined
}

export function motionDurations(motion: MotionView): number[] {
  const count = motion.sheet.frameCount
  return motion.durations?.length === count ? motion.durations : Array<number>(count).fill(Math.max(20, Math.round(1000 / motion.fps)))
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
