// Pure helpers for the maker screens (tests/unit/maker-screens.test.ts). No DOM here: the unit tests run under node.
import type { CandidatePreview, StepCheck, StepOutput } from '../../../shared/maker/files'
import type { JobStep } from '../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { JointCheck } from '../../../shared/maker/partReview'
import type { Bone, BoneEnd, BoneSide } from '../../../shared/maker/skeleton3d'
import { ALL_STEPS, stepById, type FailureCause, type StepId } from '../../../shared/maker/steps'
import { stageLabel } from '../../../shared/maker/stages'
import { add, length, scale, sub, type Vec3 } from '../../../shared/maker/vec3'

/** Status heartbeats and check updates do not replace the result being edited. */
export const reviewEditKey = (step: JobStep | undefined): string => JSON.stringify([step?.id, step?.attempt, step?.endedAt, step?.outputs])

/** Scale for showing a w×h image inside a box: whole numbers when enlarging, a plain fit when it is bigger than the box. */
export function pixelScale(w: number, h: number, boxW: number, boxH: number = boxW): number {
  const fit = Math.min(boxW / w, boxH / h)
  return fit >= 1 ? Math.floor(fit) : fit
}

/** A colour as hue (0–360), saturation and value (0–1): what the in-app colour picker drags. */
export type Hsv = [number, number, number]

/** #rrggbb → HSV. A grey has no hue of its own: 0. */
export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, max === 0 ? 0 : d / max, max]
}

/** HSV → lowercase #rrggbb. */
export function hsvToHex([h, s, v]: Hsv): string {
  const f = (n: number): number => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`
}

const PART_WORDS: Readonly<Record<string, string>> = {
  root: '골반',
  torso: '몸통',
  neck: '목',
  head: '머리',
  weapon: '무기',
  spine: '등',
  chest: '가슴',
  arm_up: '위팔',
  arm_lo: '아래팔',
  leg_up: '허벅지',
  leg_lo: '정강이',
  foot: '발',
  hand: '손',
  muzzle: '주둥이',
  hock: '뒷발목',
  tail_base: '꼬리 밑동',
  tail_tip: '꼬리 끝',
  shoulder: '어깨',
  hip: '엉덩이',
  wrist: '손목',
  ankle: '발목',
  fl_up: '앞다리 위',
  fl_lo: '앞다리 아래',
  fl_foot: '앞발',
  hl_thigh: '뒷다리 허벅지',
  hl_shin: '뒷다리 정강이',
  hl_meta: '뒷다리 발목',
  hl_foot: '뒷발'
}

/** Korean name of a part / bone: `arm_far_up` → `먼 위팔`, `tail_2` → `꼬리 2`. Unknown names stay as they are. */
export function partLabel(name: string): string {
  const tail = /^tail_(\d+)$/.exec(name)
  if (tail) return `꼬리 ${tail[1]}`
  // A joint added on the 관절 stage is numbered after its parent: head_1 → 머리 1.
  const numbered = /^(.+)_(\d+)$/.exec(name)
  if (numbered && partLabel(numbered[1]) !== numbered[1]) return `${partLabel(numbered[1])} ${numbered[2]}`
  const side = /_(far|near)/.exec(name)
  if (!side) return PART_WORDS[name] ?? name
  const word = PART_WORDS[name.replace(side[0], '')]
  if (word === undefined) return name
  return `${side[1] === 'far' ? '먼' : '가까운'} ${word}`
}

/** A word with 로/으로: 으로 after a final consonant other than ㄹ (몸통으로, 발로, 머리로); (으)로 when it is not Hangul. */
export function withRo(word: string): string {
  const syllable = word.charCodeAt(word.length - 1) - 0xac00
  if (syllable < 0 || syllable > 11171) return `${word}(으)로`
  const final = syllable % 28
  return final === 0 || final === 8 ? `${word}로` : `${word}으로`
}

/** These are pixel counts around a joint, not the width of a gap or an animation quality score. */
export function jointFinding(joint: Pick<JointCheck, 'gap' | 'detached'>): string {
  const findings = [
    ...(joint.gap > 0 ? [`회전 후 관절 주변에서 비게 된 픽셀 최대 ${joint.gap}개`] : []),
    ...(joint.detached > 0 ? [`연결된 부위에서 떨어진 픽셀 최대 ${joint.detached}개`] : [])
  ]
  return findings.join(' · ') || '회전 방향과 부위의 연결 상태를 그림으로 확인하세요.'
}

/** Name the user's stage at each confirmation point. */
export function gateName(id: StepId, kind?: ReadyAssetKind): string | null {
  return stepById(id, kind).gate ? `${stageLabel(id, kind)} 확정` : null
}

const CHECK_LABELS: Readonly<Record<string, string>> = {
  size: '크기',
  palette: '팔레트',
  alpha: '반투명',
  outline2px: '2px 외곽선',
  orphans: '외톨이 점',
  outlineGaps: '외곽선 빈 곳',
  review: '검토',
  recompose: '합친 그림 = 기준 그림',
  hidden: '가려진 곳',
  height: '키',
  fits: '크기와 여백',
  grip: '잡는 점',
  anchor: '바닥 기준점',
  collision: '부딪히는 영역',
  masks: '경계 종류',
  neighbours: '이웃 경계',
  seams: '이음새',
  variants: '변형',
  edges: '변형 가장자리',
  grid: '격자',
  specks: '잡티',
  patches: '고친 칸',
  joints: '회전 시 연결',
  misassigned: '부위 배정 확인',
  fit: '관절 맞춤',
  aseprite: 'Aseprite 파일',
  crumbs: '부스러기',
  tinyParts: '작은 조각',
  boneOnPart: '뼈 위치',
  stand: '기본 자세 변환 점검',
  hints: '살펴볼 칸',
  inputs: '입력 확인',
  confirmedPicture: '확정한 그림',
  terrain: '지형',
  props: '프롭',
  resources: '선택한 에셋',
  preview: '미리보기',
  layout: '배치',
  density: '촘촘함',
  clusters: '색 덩어리',
  outlineMix: '외곽선 색 섞임',
  valueRange: '밝기 폭',
  thinParts: '1칸 돌출',
  outlineClumps: '외곽선 뭉침',
  strayPixels: '외톨이 칸',
  mustKeepColors: '꼭 남길 색',
  nearColours: '비슷한 색',
  emptyParts: '빈 부위'
}

export const checkLabel = (id: string, kind?: ReadyAssetKind): string => {
  if (kind === 'material' && id === 'alpha') return '빈 칸 없음'
  if (kind === 'tileset' && id === 'alpha') return '투명 칸'
  if ((kind === 'tileset' || kind === 'map') && id === 'fits') return '크기'
  return CHECK_LABELS[id] ?? id
}

/** A short summary stays beside the result; raw check details live behind 자세히. */
export function checkSummary(checks: readonly StepCheck[], kind?: ReadyAssetKind): string | null {
  const automatic = checks.filter((c) => c.id !== 'review')
  if (automatic.length === 0) return null
  const failed = automatic.filter((c) => !c.ok || c.severity === 'warning')
  if (failed.length === 0) return `자동 검사 ${automatic.length}개 모두 통과`
  const labels = [...new Set(failed.map((c) => CHECK_LABELS[c.id] ? checkLabel(c.id, kind) : '기타 검사'))]
  if (failed.every((c) => c.ok)) return `자동 검사 ${automatic.length}개 중 주의: ${labels.join(', ')}`
  return `자동 검사 ${automatic.length}개 중 ${failed.length}개 안 맞음: ${labels.join(', ')}`
}

/** Agent prose may contain old step names or paths; keep those in the full details only. */
export function userMessage(text: string, steps: readonly { id: StepId }[] = ALL_STEPS, kind?: ReadyAssetKind): string {
  let message = text.replace(/[^\s"'`()<>]+\.(?:png|json|aseprite|md|txt)\b/gi, '결과 파일')
  for (const s of ALL_STEPS) message = message.replaceAll(s.label, stageLabel(s.id, kind)).replaceAll(s.id, stageLabel(s.id, kind))
  return message.replace(/\b0[1-6]\b/g, (id) => {
    const step = steps.find((s) => s.id.startsWith(id))
    return step === undefined ? id : stageLabel(step.id, kind)
  })
}

export const isImage = (file: string): boolean => /\.png$/i.test(file)

/** An image on the result stage; `own` = made by the step shown (the others are the step before, to compare). */
export interface StageImage extends StepOutput {
  own: boolean
}

/** 02–04: the step before's main image, then this step's images. Nothing to compare when the step has no image yet. */
export function stageImages(steps: readonly JobStep[], id: StepId): StageImage[] {
  const i = steps.findIndex((s) => s.id === id)
  if (i < 0) return []
  const own = steps[i].outputs.filter((o) => isImage(o.file)).map((o) => ({ ...o, own: true }))
  const prev = i > 0 ? steps[i - 1].outputs.find((o) => isImage(o.file)) : undefined
  if (prev === undefined || own.length === 0) return own
  return [{ file: prev.file, label: `${steps[i - 1].label} · ${prev.label}`, own: false }, ...own]
}

/** 디자인 후보's dry run of 02 in plain words: `칸 7px · 키 44/44px · 들어감`, and its problems; null without one. */
export function previewSummary(preview: CandidatePreview | null): { line: string; problems: string[] } | null {
  if (preview === null) return null
  const px = (n: number): string => String(Math.round(n * 10) / 10)
  const [w, h] = preview.block ?? [0, 0]
  const parts = [
    ...(preview.block === null ? [] : [`칸 ${px(w) === px(h) ? px(w) : `${px(w)}×${px(h)}`}px`]),
    ...(preview.height === null ? [] : [`키 ${preview.height}${preview.targetHeight === null ? '' : `/${preview.targetHeight}`}px`]),
    preview.fits ? '들어감' : '안 들어감'
  ]
  return { line: parts.join(' · '), problems: preview.problems }
}

/**
 * 디자인 후보's density and colour clusters from its dry run in plain words (`기준보다 1.7배 촘촘하게 그림 · …`), each with
 * whether it is a warning; nothing for an old preview without them.
 */
export function previewQuality(preview: CandidatePreview | null): { text: string; warn: boolean }[] {
  if (preview === null) return []
  const lines: { text: string; warn: boolean }[] = []
  const { density, clusters } = preview
  if (density) {
    const ratio = density.ratio.toFixed(1)
    const text = !density.warning ? `촘촘함 ${ratio}배` : density.ratio >= 1 ? `기준보다 ${ratio}배 촘촘하게 그림 · 줄이면 탁해질 수 있음` : `기준보다 성기게 그림 (${ratio}배)`
    lines.push({ text, warn: density.warning })
  }
  if (clusters) lines.push({ text: `외톨이 칸 ${(clusters.isolated * 100).toFixed(1)}% · 덩어리당 ${clusters.mean.toFixed(1)}칸`, warn: clusters.warning })
  return lines
}

/** A failed step's recorded cause (status.json `cause`) in words. */
export const CAUSE_WORDS: Readonly<Record<FailureCause, string>> = { design: '디자인 문제', size: '크기·뼈대 문제', tool: '도구 문제' }

/** An agent's diagnosis .md as plain lines: `#` headings and `- ` items marked, `**` and backticks dropped. */
export function diagnosisLines(text: string): { kind: 'heading' | 'item' | 'text'; text: string }[] {
  return text.split('\n').map((raw) => raw.trim()).filter((raw) => raw !== '').map((raw) => {
    const plain = raw.replace(/\*\*|`/g, '')
    if (/^#+\s/.test(plain)) return { kind: 'heading' as const, text: plain.replace(/^#+\s+/, '') }
    if (/^[-*]\s/.test(plain)) return { kind: 'item' as const, text: plain.replace(/^[-*]\s+/, '') }
    return { kind: 'text' as const, text: plain }
  })
}

/** 04's review sheet `04-touch/review/base-4x-dark.png` → `4배 · 어두운 바탕`; another name stays as it is. */
export function comparisonLabel(file: string): string {
  const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.png$/i, '')
  const m = /^base-(\d+)x-(light|dark)$/.exec(name)
  return m ? `${m[1]}배 · ${m[2] === 'light' ? '밝은' : '어두운'} 바탕` : name
}

/**
 * 06 부위 나누기: the recomposed image (named `recompose`, else the first image), the review sheets (`06-parts/review/`:
 * joints, parts sheet, standing preview, shown big), part images, and the other files.
 */
export function splitOutputs(outputs: readonly StepOutput[]): {
  recompose: StepOutput | null
  review: StepOutput[]
  parts: StepOutput[]
  files: StepOutput[]
} {
  const images = outputs.filter((o) => isImage(o.file))
  const recompose = images.find((o) => /recompose/i.test(o.file)) ?? images[0] ?? null
  const review = images.filter((o) => o !== recompose && o.file.includes('/review/'))
  return {
    recompose,
    review,
    parts: images.filter((o) => o !== recompose && !review.includes(o)),
    files: outputs.filter((o) => !isImage(o.file))
  }
}

/** The 기준 그림: 04's first image. */
export function baseImage(steps: readonly JobStep[]): StepOutput | null {
  return steps.find((s) => s.id === '04-touch')?.outputs.find((o) => isImage(o.file)) ?? null
}

// ───────────────────────── 뼈대 편집 (SkeletonEditor) ─────────────────────────

/** 되돌리기/다시 inside the editor only (not saved): the states before `present`, and the ones undone after it. */
export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

export const HISTORY_LIMIT = 50

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] })

/** A new state: the old one goes on the past (at most HISTORY_LIMIT kept), the undone ones are dropped. */
export function pushHistory<T>(h: History<T>, next: T): History<T> {
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] }
}

export function undoHistory<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
}

/** 뼈 목록: each bone right under its parent (depth first), with how deep it sits. */
export function treeRows(bones: readonly Bone[]): { bone: Bone; depth: number }[] {
  const rows: { bone: Bone; depth: number }[] = []
  const walk = (parent: string | null, depth: number): void => {
    for (const b of bones) {
      if (b.parent !== parent) continue
      rows.push({ bone: b, depth })
      walk(b.name, depth + 1)
    }
  }
  walk(null, 0)
  return rows
}

// ───────────────────────── 3D 화면 (SkeletonViewport) ─────────────────────────

/** 구조 = move joints on the bones without the pose; 자세 = turn bones in the reference pose. */
export type EditMode = 'build' | 'pose'

export interface JointRef {
  bone: string
  end: BoneEnd
}

/** What dragging a joint does: move it (구조), turn its bone to point at the pointer, or reach with a two-bone limb; null = pick only. */
export type JointDrag = 'move' | 'aim' | 'reach' | null

export interface JointHandle extends JointRef {
  at: Vec3
  side: BoneSide
  drag: JointDrag
}

/** A shoulder or hip: a torso bone off the centre line. */
export const isGirdle = (b: Bone): boolean => b.group === 'torso' && b.side !== 'center'

/** The second bone of a two-bone arm or leg (projection's IK chains): its end is a hand or an ankle. */
export function isLimbEnd(bones: readonly Bone[], b: Bone): boolean {
  if ((b.group !== 'arm' && b.group !== 'leg') || !b.connected) return false
  const up = bones.find((x) => x.name === b.parent)
  if (up === undefined || up.group !== b.group) return false
  return !up.connected || bones.find((x) => x.name === up.parent)?.group !== b.group
}

const samePlace = (a: Vec3, b: Vec3): boolean => length(sub(a, b)) < 0.01

/**
 * The joints the 3D view shows and the pointer takes. 구조: every joint once (a connected child's head stands for its
 * parent's end), moved by a drag. 자세: every bone's end but a shoulder's or a hip's, turning the bone (a hand or an
 * ankle reaches with its limb), and the heads no end sits on (the pelvis, the top of a limb), picked only. The top bone's
 * end is picked only too: it sits in the middle of the body and turning it would tip the whole figure, legs and all.
 */
export function jointHandles(bones: readonly Bone[], mode: EditMode): JointHandle[] {
  if (mode === 'build') {
    const capped = new Set(bones.filter((b) => b.connected && b.parent !== null).map((b) => b.parent))
    // A connected head is its parent's tail (a weapon's head is the hand): it takes the parent's side and colour.
    const sideOf = (b: Bone): BoneSide => (b.connected ? (bones.find((p) => p.name === b.parent)?.side ?? b.side) : b.side)
    return bones.flatMap((b): JointHandle[] => [
      { bone: b.name, end: 'head', at: b.head, side: sideOf(b), drag: 'move' },
      ...(capped.has(b.name) ? [] : [{ bone: b.name, end: 'tail' as const, at: b.tail, side: b.side, drag: 'move' as const }])
    ])
  }
  const shown = bones.filter((b) => !isGirdle(b))
  const drag = (b: Bone): JointDrag => (b.parent === null ? null : isLimbEnd(bones, b) ? 'reach' : 'aim')
  const ends = shown.map((b): JointHandle => ({ bone: b.name, end: 'tail', at: b.tail, side: b.side, drag: drag(b) }))
  const heads = shown
    .filter((b) => !shown.some((o) => samePlace(o.tail, b.head)))
    .map((b): JointHandle => ({ bone: b.name, end: 'head', at: b.head, side: b.side, drag: null }))
  return [...heads, ...ends]
}

export interface PickCandidate<T> {
  item: T
  /** Screen px from the pointer. */
  distance: number
  /** Smaller = nearer the camera. */
  depth: number
  picked: boolean
  draggable: boolean
}

/** Joints closer than this to the nearest one count as the same spot (screen px). */
const SAME_SPOT = 2

/** The joint under the pointer: the nearest within reach; on one spot the picked one, then a draggable one, then the one in front. */
export function nearestPick<T>(candidates: readonly PickCandidate<T>[], reach: number): T | null {
  const inReach = candidates.filter((c) => c.distance <= reach)
  if (inReach.length === 0) return null
  const closest = Math.min(...inReach.map((c) => c.distance))
  const spot = inReach.filter((c) => c.distance <= closest + SAME_SPOT)
  spot.sort((a, b) => Number(b.picked) - Number(a.picked) || Number(b.draggable) - Number(a.draggable) || a.depth - b.depth)
  return spot[0].item
}

/** The world axis nearest to a screen direction, as a 1px step (arrow keys move joints along it). */
export function axisStep(v: Vec3): Vec3 {
  const i = [1, 2].reduce((best, k) => (Math.abs(v[k]) > Math.abs(v[best]) ? k : best), 0)
  const step: Vec3 = [0, 0, 0]
  step[i] = Math.sign(v[i])
  return step
}

/**
 * Each fleshy bone's capsule axis, as the reference picture draws it: the last head bone is pulled in by its radius at
 * both ends (to its middle when shorter), so the head ends at the crown.
 */
export function fleshSegments(bones: readonly Bone[]): { bone: Bone; from: Vec3; to: Vec3 }[] {
  const heads = new Set(bones.filter((b) => b.group === 'head' && !bones.some((c) => c.parent === b.name && c.group === 'head')).map((b) => b.name))
  return bones
    .filter((b) => b.radius > 0)
    .map((b) => {
      const d = sub(b.tail, b.head)
      const len = length(d)
      const k = !heads.has(b.name) ? 0 : len === 0 ? 0.5 : Math.min(0.5, b.radius / len)
      return { bone: b, from: add(b.head, scale(d, k)), to: sub(b.tail, scale(d, k)) }
    })
}
