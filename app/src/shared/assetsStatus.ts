import type { CharacterView, CheckStatus } from './contracts/assets'
import type { BadgeTier, BadgeView, Verdict } from './contracts/shell'
import { badge, unchecked } from './statusBadge'

// ───────────────────────── Asset statuses (spec §3) ─────────────────────────

export const AIXEL_ASEPRITE_BLOCK = 'aixel에서 관리하는 그림은 aixel에서 고칩니다.'
/** aixel owns the sheet of an imported effect's `aixel` layer (contract 6-4); the next version replaces it. */
export const AIXEL_EFFECT_SHEET_BLOCK = 'aixel에서 관리하는 시트입니다. 프레임 크기, 프레임 수, 프레임 시간, 반복, 기준점은 aixel에서 고칩니다. 다음 판을 가져오면 aixel 값으로 바뀝니다.'

export function partRigLabel({ body, hasPartRig }: Pick<CharacterView, 'body' | 'hasPartRig'>): string {
  if (!hasPartRig) return '부위 리그 없음'
  if (!body) return '부위 리그'
  const bodyLabels = { biped: '두발', quadruped: '네발', custom: '맞춤' }
  return `부위 리그 · ${bodyLabels[body]}`
}

const CHECK_BADGES: Record<CheckStatus, BadgeView> = {
  pass: { text: '통과', tier: 'done' },
  fail: { text: '실패', tier: 'attention' },
  warn: { text: '다시 확인', tier: 'review' },
  no_baseline: { text: '기준 없음', tier: 'review' }
}

/** Check badge: pass → 통과 (done), fail → 실패 (attention), warn → 다시 확인 (review), no_baseline → 기준 없음 (review). */
export function checkBadge(status: CheckStatus): BadgeView {
  return { ...CHECK_BADGES[status] }
}

/**
 * 자동 검사 cell: `실패 n` (attention, n = failed checks) if any fail; else 다시 확인 (review) if any warn;
 * else 통과 (done) if any pass; else 기준 없음 (review). warn and no_baseline checks never count as failures.
 */
export function assetAutoBadge(checks: CheckStatus[]): BadgeView {
  const failed = checks.filter((c) => c === 'fail').length
  if (failed > 0) return badge(`실패 ${failed}`, 'attention')
  if (checks.includes('warn')) return badge('다시 확인', 'review')
  if (checks.includes('pass')) return badge('통과', 'done')
  return badge('기준 없음', 'review')
}

/** 판단 cell: changed → 바뀜 (review); good → 좋음 (done); fix → 수정 필요 (attention); none → 미확인 (notyet). */
export function assetJudgmentBadge(verdict: Verdict | null, changed: boolean): BadgeView {
  if (changed) return badge('바뀜', 'review')
  if (verdict === 'good') return badge('좋음', 'done')
  if (verdict === 'fix') return badge('수정 필요', 'attention')
  return unchecked()
}

const TIER_ORDER: BadgeTier[] = ['attention', 'stopped', 'review', 'notyet', 'done']

/** The first badge of the brightest tier. */
function worstBadge(badges: BadgeView[]): BadgeView {
  return badges.reduce((worst, b) => (TIER_ORDER.indexOf(b.tier) < TIER_ORDER.indexOf(worst.tier) ? b : worst))
}

export function characterBadge(badges: BadgeView[]): BadgeView {
  return badges.length ? worstBadge(badges) : unchecked()
}

/** What the 노멀맵 check found (main/assets/checks.ts analyzeNormal); frames are 1-based and ascending. */
export interface NormalFacts {
  /** Sheet sizes when they differ (nothing else is checked then); null when equal. */
  sizes: { color: [number, number]; normal: [number, number] } | null
  /** Pixels where (color alpha = 255) ≠ (normal alpha = 255). */
  silhouette: { pixels: number; frames: number[] }
  /** Opaque pixels with x² + y² > 1.02. */
  direction: { pixels: number; frames: number[] }
  /** Frames whose top-rim pixels average y ≤ 0 (green down). */
  greenDownFrames: number[]
  /** Lowest outward rim share and highest inward rim share over the frames (0–1). */
  rimOutward: number
  rimInward: number
  /** Frames with fewer than 90% outward or more than 5% inward rim pixels. */
  rimFrames: number[]
}

/** `1–8`, `3, 7`: runs of three or more frames as a range. */
function frameRange(frames: number[]): string {
  const parts: string[] = []
  for (let i = 0; i < frames.length; ) {
    let j = i
    while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++
    if (j - i >= 2) parts.push(`${frames[i]}–${frames[j]}`)
    else parts.push(...frames.slice(i, j + 1).map(String))
    i = j + 1
  }
  return `프레임 ${parts.join(', ')}`
}

function percent(share: number): number {
  return Math.floor(share * 100)
}

/**
 * 노멀맵 row: the worst of size / silhouette / direction / green up (fail) and rim direction (warn).
 * Pass: `크기·실루엣 같음 · 초록 위 · 가장자리 바깥 99%` (worst frame, floored); otherwise every problem, joined by ` · `.
 */
export function normalCheck(facts: NormalFacts): { status: CheckStatus; detail: string } {
  if (facts.sizes) {
    const [color, normal] = [facts.sizes.color.join('×'), facts.sizes.normal.join('×')]
    return { status: 'fail', detail: `크기 다름 · 그림 ${color}, 노멀맵 ${normal}` }
  }
  const fails: string[] = []
  const { silhouette, direction, greenDownFrames, rimFrames } = facts
  if (silhouette.pixels > 0) fails.push(`실루엣 다름 ${silhouette.pixels}픽셀 (${frameRange(silhouette.frames)})`)
  if (direction.pixels > 0) fails.push(`방향 이상 ${direction.pixels}픽셀 (${frameRange(direction.frames)})`)
  if (greenDownFrames.length > 0) fails.push(`초록이 아래 (${frameRange(greenDownFrames)}). DirectX식 노멀맵`)
  const warns: string[] = []
  if (rimFrames.length > 0) {
    const share = facts.rimInward > 0.05 ? `안쪽 ${percent(facts.rimInward)}%` : `바깥 ${percent(facts.rimOutward)}%`
    warns.push(`가장자리 ${share} (${frameRange(rimFrames)})`)
  }
  if (fails.length > 0) return { status: 'fail', detail: [...fails, ...warns].join(' · ') }
  if (warns.length > 0) return { status: 'warn', detail: warns[0] }
  return { status: 'pass', detail: `크기·실루엣 같음 · 초록 위 · 가장자리 바깥 ${percent(facts.rimOutward)}%` }
}

/** Light card line for a motion without a normal map while the game has some: `attack_n.png가 없습니다.` */
export function noNormalNote(motion: string): string {
  return `${motion}_n.png가 없습니다.`
}

/** Playback speed accepted by both the motion editor and the main process. */
export const isAssetFps = (fps: unknown): fps is number => typeof fps === 'number' && Number.isInteger(fps) && fps >= 1 && fps <= 60
