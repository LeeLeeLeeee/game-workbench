// Pure helpers for the maker screens (tests/unit/maker-screens.test.ts). No DOM here: the unit tests run under node.
import type { CandidatePreview, CheckIssue, StepCheck, StepOutput } from '../../../shared/maker/files'
import type { JobStep } from '../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import { directionView, type DrawDirection } from '../../../shared/maker/directions'
import { jointEndName } from '../../../shared/maker/review'
import type { JointCheck } from './progress/partReview'
import type { Bone, BoneEnd, BoneSide } from '../../../shared/maker/skeleton3d'
import { ALL_STEPS, stepById, type FailureCause, type StepId } from '../../../shared/maker/steps'
import { stageLabel } from '../../../shared/maker/stages'
import { add, length, scale, sub, type Vec3 } from '../../../shared/maker/vec3'
import type { WeaponPose } from '../../../shared/weapon'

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

const PART_WORDS = new Map(Object.entries({
  root: '골반',
  body: '몸',
  torso: '몸통',
  neck: '목',
  head: '머리',
  weapon: '무기',
  spine: '등',
  chest: '가슴',
  ear: '귀',
  wing: '날개',
  arm: '팔',
  f1: '손가락 1',
  f2: '손가락 2',
  arm_up: '위팔',
  arm_lo: '아래팔',
  leg_up: '허벅지',
  leg_lo: '정강이',
  foot: '발',
  hand: '손',
  muzzle: '주둥이',
  hock: '뒷발목',
  tail: '꼬리',
  tail_base: '꼬리 밑동',
  tail_tip: '꼬리 끝',
  shoulder: '어깨',
  hip: '엉덩이',
  wrist: '손목',
  ankle: '발목',
  fl_up: '앞다리 위',
  fl_lo: '앞다리 아래',
  fl_ankle: '앞다리 발목',
  fl_foot: '앞발',
  hl_thigh: '뒷다리 허벅지',
  hl_shin: '뒷다리 정강이',
  hl_meta: '뒷다리 발목',
  hl_ankle: '뒷다리 발목',
  hl_foot: '뒷발',
  abdomen: '배'
}))

function partWord(stem: string): string | null {
  const whole = PART_WORDS.get(stem)
  if (whole !== undefined) return whole
  // Spider legs are numbered from front to back, independently of added joint numbers.
  const leg = /^leg(\d+)_(up|lo)$/.exec(stem)
  if (leg) return `${leg[1]}번 다리 ${leg[2] === 'up' ? '위' : '아래'}`
  const hip = /^hip(\d+)$/.exec(stem)
  if (hip) return `${hip[1]}번 다리 뿌리`
  const words = stem.split('_').map((word) => PART_WORDS.get(word))
  return words.every((word) => word !== undefined) ? words.join(' ') : null
}

function translatedPartLabel(name: string): string | null {
  const tokens = name.split('_')
  const sideIndex = tokens.findIndex((word) => word === 'far' || word === 'near')
  const side = sideIndex < 0 ? '' : tokens.splice(sideIndex, 1)[0] === 'far' ? '먼 ' : '가까운 '
  const stem = tokens.join('_')
  const numbers = /(?:_\d+)+$/.exec(stem)?.[0] ?? ''
  const word = partWord(stem.slice(0, stem.length - numbers.length))
  return word === null ? null : `${side}${word}${numbers.replaceAll('_', ' ')}`
}

/** Names only affect display. If any word is unknown, keep the original order and spell out the entire id. */
export function partLabel(name: string): string {
  return translatedPartLabel(name) ?? name.replaceAll('_', ' ')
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
  orphans: '외톨이 칸',
  outlineGaps: '외곽선 빈 곳',
  points: '잡는 점과 끝점',
  length: '무기 길이',
  weaponScale: '캐릭터 기준 크기',
  angle: '무기 각도',
  review: '검토',
  recompose: '합친 그림 = 기준 그림',
  hidden: '가려진 곳',
  height: '키',
  canvas: '캔버스와 여백',
  ground: '발 줄',
  fits: '크기와 여백',
  grip: '잡는 점',
  anchor: '바닥 기준점',
  collision: '부딪히는 영역',
  glow: '빛 설정',
  masks: '타일 모서리·변 재질',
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
  tinyParts: '너무 작은 부위',
  boneOnPart: '뼈 위치',
  stand: '기본 자세로 돌려 보는 점검',
  whole: '부위 온전함',
  look: '다른 AI가 본 부위',
  directionLook: '다른 모델이 본 방향 그림',
  hints: '살펴볼 칸',
  inputs: '만든 뒤 바뀐 설정',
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
  emptyParts: '빈 부위',
  boneOnFill: '뼈 선이 그림 위',
  offPicture: '그림 밖 관절',
  sharedLine: '한 팔다리에 두 뼈',
  boneLength: '뼈 길이',
  sides: '가까운 쪽·먼 쪽 밝기',
  stub: '토막 난 팔다리',
  flex: '크게 꺾어 보기'
}

/**
 * What each 자동 검사 looks at and what to do when it does not pass, shown when the pointer rests on its name
 * (2026-11-22: the names alone do not say). Read from tools/make (quality.py, touch.py, split.py, tileset.py …).
 */
const CHECK_NOTES: Readonly<Record<string, string>> = {
  size: '그림이 정한 크기(칸 수)인지 봅니다. 안 맞으면 다시 요청하세요.',
  palette: '팔레트 밖 색이 있는지 봅니다. 손질에서 팔레트 색으로 바꾸거나 다시 요청하세요.',
  alpha: '반쯤 투명한 칸이 있는지 봅니다. 칸은 완전히 칠하거나 완전히 비워야 합니다.',
  outline2px: '외곽선이 두 칸 두께로 뭉친 곳이 있는지 봅니다. 손질에서 한 칸으로 줄이세요.',
  orphans: '주변 칸과 이어지지 않고 혼자 떨어진 칸이 있는지 봅니다. 지우거나 이어 주세요.',
  outlineGaps: '외곽선이 끊긴 곳이 있는지 봅니다. 손질에서 이어 주세요.',
  review: '에이전트가 그림을 직접 보고 남긴 의견입니다.',
  recompose: '나눈 부위를 다시 합친 그림이 기준 그림과 같은지 봅니다. 다르면 부위를 다시 요청하세요.',
  hidden: '다른 부위에 가려진 곳을 채웠는지 알려 줍니다(돌릴 때 빈 곳이 보이지 않게).',
  height: '그림의 키가 정한 키와 맞는지 봅니다.',
  fits: '그림이 캔버스 안에 여백을 두고 들어가는지 봅니다.',
  grip: '손이 쥐는 자리(잡는 점)를 정했는지 봅니다.',
  anchor: '게임에서 프롭을 놓는 자리(바닥 기준점)를 정했는지 봅니다.',
  collision: '부딪히는 영역을 정했는지 봅니다.',
  masks: '타일마다 모서리·변의 재질(위·아래)이 연결 값과 맞는지 봅니다. 틀린 타일을 골라 다시 요청하세요.',
  neighbours: '이웃한 타일끼리 경계가 이어지는지 봅니다. 붉게 표시한 경계의 타일을 골라 다시 요청하세요.',
  seams: '재질을 이어 붙였을 때 이음새가 보이는지 봅니다.',
  variants: '재질 변형끼리 충분히 다른지 봅니다(거의 같은 변형이 없게).',
  edges: '반복 방향의 가장자리가 모든 변형에서 같은지 봅니다(이어 붙일 때 끊기지 않게).',
  grid: '디자인 그림에서 칸(격자)을 찾을 수 있는지 봅니다. 못 찾으면 디자인을 다시 요청하세요.',
  specks: '작은 잡티를 지웠는지 알려 줍니다. 재질의 작은 무늬는 그대로 둡니다.',
  patches: '손질 단계에서 고친 칸 수를 알려 줍니다.',
  joints: '부위를 15°씩 돌려 볼 때 관절 주변이 벌어지거나 떨어지는지 봅니다.',
  misassigned: '다른 부위에 잘못 들어간 듯한 칸이 있는지 봅니다. 부위 화면에서 확인하세요.',
  fit: '관절을 그림에 맞춰 옮긴 수를 알려 줍니다.',
  aseprite: 'Aseprite 파일이 만들어졌는지 봅니다. 없으면 Aseprite가 설치돼 있는지 확인하세요.',
  crumbs: '부위를 나눌 때 어느 부위에도 들지 못하고 떨어져 나간 작은 칸이 있는지 봅니다.',
  tinyParts: '너무 작아 따로 움직이기 어려운 부위가 있는지 봅니다. 옆 부위에 합치는 것을 생각하세요.',
  boneOnPart: '뼈 선이 모두 제 부위 위에 있는지 봅니다.',
  stand: '부위를 기본 자세로 돌려 봤을 때 한 덩어리로 캔버스 안에 들어오는지 봅니다.',
  whole: '부위마다 모양이 온전한지(잘려 나간 곳이 없는지) 봅니다.',
  look: '부위 이름만 아는 다른 AI가 그림을 보고 이상한 부위를 짚었는지 알려 줍니다.',
  directionLook: '다른 모델이 같은 캐릭터인지, 방향과 무기 든 쪽이 맞는지 봅니다. 확정은 사람이 결정합니다.',
  hints: '손질할 때 살펴볼 곳의 수를 알려 줍니다.',
  inputs: '만든 뒤에 에셋 설정이 바뀌었는지 봅니다. 바뀌었으면 다시 요청하세요.',
  confirmedPicture: '앞 단계에서 확정한 그림을 그대로 썼는지 봅니다.',
  terrain: '칸 색상표를 지형으로 나눈 결과를 봅니다.',
  props: '프롭 배치를 봅니다.',
  resources: '맵에 쓰려고 고른 타일셋과 프롭을 봅니다.',
  preview: '배치 미리보기를 봅니다.',
  layout: '배치 초안을 저장할 수 있었는지 봅니다.',
  density: '디자인을 정한 칸 수보다 얼마나 촘촘하게 그렸는지 봅니다. 너무 촘촘하면 줄일 때 탁해집니다.',
  clusters: '같은 색 칸끼리 덩어리를 이루는지 봅니다. 외톨이 칸이 많으면 지저분해 보입니다.',
  outlineMix: '외곽선 색이 그림 안쪽에 섞여 들어갔는지 봅니다.',
  valueRange: '가장 어두운 곳과 밝은 곳의 차이(밝기 폭)를 봅니다. 좁으면 흐릿해 보입니다.',
  thinParts: '두께가 한 칸뿐인 튀어나온 곳이 얼마나 되는지 봅니다. 많으면 부서져 보입니다.',
  outlineClumps: '외곽선 색이 2×2로 뭉친 곳이 있는지 봅니다.',
  strayPixels: '주변 8칸이 모두 다른 색인 외톨이 칸이 있는지 봅니다.',
  mustKeepColors: '‘꼭 남길 디테일’에 정한 색이 그림에 남았는지 봅니다.',
  nearColours: '눈으로 거의 구별되지 않는 비슷한 색 쌍이 있는지 봅니다. 하나로 합치는 것을 생각하세요.',
  emptyParts: '칸이 하나도 없는 부위가 있는지 봅니다(옆 부위에 칸을 모두 빼앗긴 경우).',
  boneOnFill: '뼈 선이 모두 그림 위에 놓였는지 봅니다.',
  offPicture: '그림 밖으로 나간 관절이 있는지 봅니다.',
  sharedLine: '그림의 한 팔다리에 뼈 둘을 붙였는지 봅니다.',
  boneLength: '팔다리 뼈 길이가 뼈대의 0.5~2배 안인지 봅니다(그림 크기에 맞춰 견줌).',
  sides: '가까운 쪽·먼 쪽 팔다리의 밝기 방향이 모든 쌍에서 같은지 봅니다. 엇갈리면 앞뒤가 바뀌었는지 그림으로 보세요.',
  stub: '토막 나 짧게 남은 팔다리가 있는지 봅니다.',
  flex: '팔다리를 크게 꺾어 봤을 때 끊어지는지 봅니다.'
}

/** The hover text of a 자동 검사 name; undefined for a check without one. */
export const checkNote = (id: string): string | undefined => Object.hasOwn(CHECK_NOTES, id) ? CHECK_NOTES[id] : undefined

export const JOINT_LOCATION_CHECKS = new Set(['sides', 'boneOnFill', 'offPicture', 'sharedLine', 'boneLength'])
const PART_NAME_CHECKS = new Set(['crumbs', 'joints', 'misassigned', 'hidden', 'fit', 'emptyParts', 'tinyParts', 'boneOnPart', 'whole', 'stub', 'flex', ...JOINT_LOCATION_CHECKS])

export function translatePartNames(detail: string): string {
  return detail.replace(/(?<![\w./-])([a-z][a-z0-9_]*)(\.tip)?(?![\w./-])/gi, (token, name: string, tip: string | undefined) => {
    const label = translatedPartLabel(name)
    return label === null ? token : label + (tip ? ' 끝' : '')
  })
}

/** The older 04 checks explain their coordinate field in the saved detail. */
export function checkDetail({ id, detail }: StepCheck): string {
  if (id === 'outlineClumps') return detail.replace(/\s*\(cells\s*=.*\)$/, '').replace('외곽선 덩어리', '외곽선 뭉침')
  if (id === 'nearColours') return detail.replace(/\s*\(cells\s*=.*\)$/, '').replace('거의 같은 색', '비슷한 색')
  if (id === 'offPicture') return translatePartNames(detail.replace(/\b(?:arm|leg|fl|hl)_(?:near|far)(?= \(-?\d+, -?\d+\))/g, jointEndName))
  return PART_NAME_CHECKS.has(id) ? translatePartNames(detail) : detail
}

export const checkLabel = (id: string, kind?: ReadyAssetKind): string => {
  if (kind === 'material' && id === 'alpha') return '빈 칸 없음'
  if (kind === 'tileset' && id === 'alpha') return '투명 칸'
  if ((kind === 'tileset' || kind === 'map') && id === 'fits') return '크기'
  // Own names only: a check id is the agent's text, and `__proto__` must not reach the inherited object (U2 review P2-3).
  return Object.hasOwn(CHECK_LABELS, id) ? CHECK_LABELS[id] : id
}

/** A tile as the tileset screen names it: counted from 1, -1 is the 47-tile set's separate lower tile. */
export const tileName = (tile: number): string => tile === -1 ? '아래 재질' : `타일 ${tile + 1}`

const MATERIAL_WORDS = { upper: '위 재질', lower: '아래 재질' } as const

export interface IssueGroup {
  color: string | null
  material: CheckIssue['material'] | null
  tiles: string[]
  /** `#35302f · 아래 재질로 읽힘 · 타일 5, 8`; only the tiles when the check named no colour. */
  text: string
}

/**
 * Where a failed check points (U-format issues), one line per colour and the material it was read as, with the tiles it
 * was in: the colour is usually the cause (G-073: rock shadows read as the lower material), so it leads. Most tiles first.
 */
export function issueGroups(issues: readonly CheckIssue[]): IssueGroup[] {
  const groups = new Map<string, { color: string | null; material: CheckIssue['material'] | null; tiles: number[] }>()
  for (const issue of issues) {
    const color = issue.color?.toLowerCase() ?? null
    const material = issue.material ?? null
    const key = `${color}/${material}`
    const group = groups.get(key) ?? { color, material, tiles: [] }
    groups.set(key, group)
    if (!group.tiles.includes(issue.tile)) group.tiles.push(issue.tile)
  }
  return [...groups.values()].sort((a, b) => b.tiles.length - a.tiles.length).map((g) => {
    const sorted = [...g.tiles].sort((a, b) => (a === -1 ? Infinity : a) - (b === -1 ? Infinity : b))
    const tiles = sorted.map(tileName)
    const named = tiles.every((t) => t.startsWith('타일 ')) ? `타일 ${sorted.map((t) => t + 1).join(', ')}` : tiles.join(', ')
    const words = [g.color, g.material ? `${MATERIAL_WORDS[g.material]}로 읽힘` : null, named].filter((w) => w !== null)
    return { color: g.color, material: g.material, tiles, text: words.join(' · ') }
  })
}

const MODEL_LOOK_SKIPPED = '다른 모델 검사 안 함'
export const WEAPON_POSE_LABELS: Record<WeaponPose, string> = {
  held: '들기', raised: '치켜들기', swing_a: '휘두르기', swing_b: '내리치기'
}

const OUTLINE_REASONS: Readonly<Record<string, string>> = {
  outlineGaps: '외곽선 빠진 곳',
  outlineClumps: '외곽선 뭉침',
  outline2px: '두꺼운 외곽선',
  outlineMix: '외곽선 색 섞임'
}

function removeCheckPrefix(detail: string, prefix: string): string {
  return detail.startsWith(`${prefix} · `) ? detail.slice(prefix.length + 3) : detail
}

export function directionCheckDetail(check: StepCheck, direction: DrawDirection): string {
  if (!check.ok && check.id === `${direction}.aseprite`) return '편집 파일에서 그림을 확인하지 못했습니다'
  return removeCheckPrefix(check.detail, directionView(direction).label)
}

function pictureCheckReason(id: string, detail: string): string {
  if (id === 'palette') return detail.replace(/^팔레트 밖 색 (\d+)개/, '팔레트 밖 $1칸')
  if (Object.hasOwn(OUTLINE_REASONS, id)) return detail.replace(/^남은 흠 (\d+)칸$/, `${OUTLINE_REASONS[id]} $1칸`)
  return detail
}

export function directionVerdict(checks: readonly StepCheck[], direction: DrawDirection) {
  const review = checks.find(check => check.id === 'directionLook' && check.candidate === `07-directions/${direction}.png`)
  const skipped = !review || review.detail === MODEL_LOOK_SKIPPED
  const prefix = `${direction}.`
  const { failures, warnings } = automaticChecks(checks.filter(check => check.id.startsWith(prefix)))
  const failed = failures.length > 0
  const passed = skipped ? warnings.length === 0 : review.severity === 'pass'
  const reasons = failures.map(check => directionCheckDetail(check, direction))
  if (skipped) {
    reasons.push(...warnings.map(check => pictureCheckReason(check.id.slice(prefix.length), directionCheckDetail(check, direction))))
    reasons.push(MODEL_LOOK_SKIPPED)
  } else if (!failed) {
    reasons.push(review.detail)
  }
  return {
    text: failed ? '안 맞음' : passed ? '통과' : '주의',
    tier: failed ? 'stopped' : passed ? 'done' : 'attention',
    detail: reasons.filter(Boolean).join(' · ')
  } as const
}

function checkReason(check: StepCheck, kind?: ReadyAssetKind): string {
  const [prefix, name] = check.id.split('.', 2)
  const direction = /^(e|s|n|ne)$/.test(prefix) ? prefix as DrawDirection : null
  const pose = Object.hasOwn(WEAPON_POSE_LABELS, prefix) ? prefix as WeaponPose : null
  const scope = name && (direction ? directionView(direction).label : pose ? WEAPON_POSE_LABELS[pose] : null)
  const id = scope ? name : check.id
  const detail = checkDetail({ ...check, id, detail: direction ? directionCheckDetail(check, direction) : check.detail }).trim()
  const explanation = pictureCheckReason(id, scope ? removeCheckPrefix(removeCheckPrefix(detail, scope), prefix) : detail)
  const useful = explanation && explanation !== check.id && explanation !== id
    && !/[\r\n]|\S+\.(?:png|json|aseprite|md|txt)\b/i.test(explanation)
  const reason = useful ? explanation : Object.hasOwn(CHECK_LABELS, id) ? checkLabel(id, kind) : null
  if (!reason) return '자세히에서 이유를 확인하세요'
  if (!scope) return reason
  return direction && id === 'aseprite' ? `${scope} · ${reason}` : `${scope}에서 ${reason}`
}

export function automaticChecks(checks: readonly StepCheck[]) {
  const automatic = checks.filter(({ id, detail }) =>
    id !== 'review' && !(id === 'directionLook' && detail === MODEL_LOOK_SKIPPED))
  return {
    total: automatic.length,
    failures: automatic.filter(check => !check.ok && check.severity !== 'warning'),
    warnings: automatic.filter(check => check.severity === 'warning')
  }
}

/** A short summary stays beside the result; raw check details live behind 자세히. */
export function checkSummary(checks: readonly StepCheck[], kind?: ReadyAssetKind): string | null {
  const { total, failures, warnings } = automaticChecks(checks)
  if (total === 0) return null
  const first = failures[0] ?? warnings[0]
  if (!first) return `자동 검사 ${total}개 모두 통과`
  return `자동 검사 ${total}개 중 안 맞음 ${failures.length} · 주의 ${warnings.length} · ${checkReason(first, kind)}`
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
interface StageImage extends StepOutput {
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
    ...(preview.block === null ? [] : [`한 칸 ${px(w) === px(h) ? px(w) : `${px(w)}×${px(h)}`}px`]),
    ...(preview.height === null ? [] : [`키 ${preview.height}px${preview.targetHeight === null ? '' : `(목표 ${preview.targetHeight}px)`}`]),
    preview.fits ? '정한 크기에 들어감' : '정한 크기에 안 들어감'
  ]
  // Candidate reports also serve the production CLI. Adapt its hint at the display boundary.
  const problems = preview.problems.map((problem) => problem
    .replace('마름모를 채워 디자인을 다시 요청하거나 --box X Y W H로 원본의 마름모 영역을 지정하세요.',
      '바닥 마름모가 잘리지 않고 빈 곳 없이 보이도록 다시 요청하세요.')
    .replace('컨셉에 맵 영역이 없습니다.', '후보 그림에서 맵 바닥을 찾지 못했습니다.'))
  return { line: parts.join(' · '), problems }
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
    const text = !density.warning ? `촘촘함 ${ratio}배` : density.ratio >= 1 ? `정한 칸 수보다 ${ratio}배 촘촘하게 그림 · 줄이면 탁해질 수 있음` : `정한 칸 수보다 성기게 그림 (${ratio}배)`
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

// ───────────────────────── 뼈대 편집 (editor/) ─────────────────────────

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

/**
 * The editor's history when what is saved (`saved`) is not what it shows, or null to leave it: while it has edits of
 * its own on the way (a save sent, a drag, 뼈대 고치기), or when they are the same. Changed from outside after this
 * screen's last save went through (`lastSaved`, e.g. 새 에셋's 발을 바닥에 붙이기): one more step, so 되돌리기 takes it
 * back and the next edit starts from it. Else (a save refused, or nothing saved from here) it starts over from it.
 */
export function followSaved<T>(h: History<T>, saved: T, busy: boolean, lastSaved: T | null, same: (a: T, b: T) => boolean): History<T> | null {
  if (busy || same(saved, h.present)) return null
  return lastSaved !== null && same(lastSaved, h.present) ? pushHistory(h, saved) : startHistory(saved)
}

/** Edits of one joint this close together (화살표 키, one press each) are one 되돌리기 step. */
export const STEP_JOIN_MS = 1500

/** The next state as part of the last step: it replaces `present`, so one 되돌리기 goes back past them all. */
export function joinHistory<T>(h: History<T>, next: T): History<T> {
  if (h.past.length === 0) return pushHistory(h, next)
  return { past: h.past, present: next, future: [] }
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

// ───────────────────────── 3D 화면 (viewport/) ─────────────────────────

/** 구조 = move joints on the bones without the pose; 자세 = turn bones in the reference pose. */
export type EditMode = 'build' | 'pose'

export interface JointRef {
  bone: string
  end: BoneEnd
}

/** What dragging a joint does: move it (구조), turn its bone to point at the pointer, or reach with a two-bone limb; null = pick only. */
type JointDrag = 'move' | 'aim' | 'reach' | null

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
