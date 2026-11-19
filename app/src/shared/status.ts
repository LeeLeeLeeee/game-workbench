// Pure status / badge / sentence logic (spec §3, §6 + gym-redesign new_flow / edge_states).
// No I/O, no Date.now(): everything comes in through the *Facts inputs. Unit tested in tests/unit.
// Copy is Korean 합니다체 exactly as in gym-redesign.json and the artboards.
import type {
  BadgeTier,
  BadgeView,
  CheckStatus,
  GymActivity,
  GymJudgment,
  GymPrimary,
  GymStatusKind,
  GymStatusLineView,
  GymValue,
  Reason,
  ReproState,
  RichText,
  RunError,
  RunKind,
  RunOutcome,
  RunVerdict,
  Verdict
} from './types'

// ───────────────────────── Inputs ─────────────────────────

/** What the asset rules need about one motion. */
export interface MotionFacts {
  /** Statuses of the checks (size, frameCount, palette, transparency, and normal with a `_n.png`). */
  checks: CheckStatus[]
  verdict: Verdict | null
  /** A judgment exists and its fileHash differs from the current PNG. */
  changed: boolean
}

/** What the gym rules need about one headless run (RunMeta + RunResult merged). */
export interface RunFacts {
  runId: string
  /** ISO start time. */
  at: string
  kind: RunKind
  input: string | null
  outcome: RunOutcome
  judgeFrame: number | null
  reason: Reason | null
  /** Frames the run covered (input length for not_triggered). */
  frames: number
  error: RunError | null
  /** Series values by name, used by formatValue to decide on a sign; may be empty. */
  values: Record<string, (GymValue | null)[]>
}

export interface SavedInputFacts {
  name: string
  savedAt: string
  savedFrom: { session: string; attempt: number }
  lengthSec: number
  mapChanged: boolean
  repro: ReproState
  /** Latest run of this input (any kind); null before the first run finished. */
  latest: RunFacts | null
  /** The two runs of the latest reproduction pair, oldest first (for the 재현 안 됨 note); empty when none. */
  lastPair: RunFacts[]
}

export interface AttemptFacts {
  n: number
  verdict: RunVerdict
  judgeFrame: number | null
  lengthSec: number
  /** Saved input name when this attempt was saved. */
  savedAs: string | null
}

export interface PlaySessionFacts {
  session: string
  /** ISO time the play window closed. */
  at: string
  attempts: AttemptFacts[]
  judgment: GymJudgment | null
}

/** Everything gymListStatus / gymStatusLine look at for one item. */
export interface GymItemFacts {
  name: string
  /** The item script overrides `judge(` . */
  hasJudge: boolean
  /** Scene root `uses_input` (default true). */
  usesInput: boolean
  /** Map and placement are filled (a fresh template item is not). */
  configured: boolean
  savedInputs: SavedInputFacts[]
  /** Latest run without input (uses_input = false items); null when never run. */
  noInputRun: RunFacts | null
  /** Latest play session (may have zero attempts only when lastPlayEmpty). */
  latestSession: PlaySessionFacts | null
  /** Latest human verdict across all sessions (verdict may be null when only a memo was written). */
  latestJudgment: GymJudgment | null
  /** The last play window closed without any attempt (transient, not recorded). */
  lastPlayEmpty: boolean
  /** What is running for this item right now. */
  running: { activity: GymActivity; done: number; total: number } | null
}

export interface GymListStatus {
  kind: GymStatusKind
  badge: BadgeView
  sub: RichText
}

// ───────────────────────── Small helpers ─────────────────────────

const MINUS = '−'

/** At most 2 decimals, trailing zeros removed. */
function plainNumber(n: number): string {
  return String(Math.round(n * 100) / 100)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function badge(text: string, tier: BadgeTier, note?: string): BadgeView {
  if (note === undefined) return { text, tier }
  return { text, tier, note }
}

function unchecked(): BadgeView {
  return badge('미확인', 'notyet')
}

/**
 * Korean object/subject particle after a trailing number read in Sino-Korean
 * (일, 삼, 육, 칠, 팔, 십/백 end in a consonant): `시도 1을` / `시도 2를`, `시도 1이` / `시도 2가`.
 */
function josa(word: string | number, consonant: string, vowel: string): string {
  const last = /(\d)$/.exec(String(word))?.[1]
  if (last === undefined || '013678'.includes(last)) return consonant
  return vowel
}

// ───────────────────────── Formatting ─────────────────────────

/**
 * Signed number like the design: `+160`, `−280` (U+2212 MINUS SIGN, not hyphen), `0` for zero.
 * Non-integers keep at most 2 decimals with trailing zeros removed (`+1.5`).
 */
export function formatSigned(n: number): string {
  const rounded = Math.round(n * 100) / 100
  if (rounded === 0) return '0'
  if (rounded > 0) return `+${plainNumber(rounded)}`
  return `${MINUS}${plainNumber(-rounded)}`
}

/** Local `HH:mm` from an ISO timestamp, e.g. `14:02`. */
export function formatTime(iso: string): string {
  const date = new Date(iso)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** `1.8초` (one decimal). */
export function formatSeconds(sec: number): string {
  return `${sec.toFixed(1)}초`
}

/**
 * A gym value as written in reasons and sub-lines. Booleans → `true` / `false`.
 * Numbers → formatSigned, except when the value and every non-null number in `series` (at least one) are > 0
 * (a strictly positive quantity such as a distance) → plain (`30`). So `velocity_y = +160`, `distance_to_hero = 30`.
 */
export function formatValue(value: GymValue, series: (GymValue | null)[]): string {
  if (typeof value === 'boolean') return String(value)
  const numbers = series.filter((v): v is number => typeof v === 'number')
  const positive = value > 0 && numbers.length > 0 && numbers.every((v) => v > 0)
  if (positive) return plainNumber(value)
  return formatSigned(value)
}

// ───────────────────────── Gym results ─────────────────────────

const RUN_BADGES: Record<RunOutcome, BadgeView> = {
  pass: { text: '통과', tier: 'done' },
  fail: { text: '실패', tier: 'attention' },
  not_triggered: { text: '조건 미발생', tier: 'review' },
  error: { text: '오류', tier: 'attention' },
  no_judge: { text: '미확인', tier: 'notyet' }
}

/**
 * Result badge: pass → 통과 (done), fail → 실패 (attention), not_triggered → 조건 미발생 (review),
 * error → 오류 (attention), no_judge → 미확인 (notyet).
 */
export function runBadge(outcome: RunOutcome): BadgeView {
  return { ...RUN_BADGES[outcome] }
}

/** `{k} = {v}` parts (mono) joined by `, ` in reason.values order. */
function valueParts(run: RunFacts, reason: Reason): RichText {
  return Object.entries(reason.values).flatMap(([name, value], i) => [
    ...(i > 0 ? [{ text: ', ' }] : []),
    { text: `${name} = ${formatValue(value, run.values[name] ?? [])}`, mono: true }
  ])
}

/**
 * Reason sentence for the result card (spec §6), value parts mono. Values are `{k} = {v}` joined by `, `
 * in reason.values order, formatted with formatValue(v, run.values[k] ?? []).
 * - pass: `프레임 {when}부터 {judge-when}프레임 만에 기대 결과가 나왔습니다. 프레임 {judge}: ` + mono `{k} = {v}`
 *   e.g. `프레임 98부터 1프레임 만에 기대 결과가 나왔습니다. 프레임 99: velocity_y = −280`
 * - fail: `프레임 {when}부터 {within}프레임 안에 기대 결과가 나오지 않았습니다. 프레임 {judge}: ` + mono `{k} = {v}`
 * - not_triggered: `입력이 끝날 때까지(프레임 {frames}) "언제"가 한 번도 참이 되지 않았습니다.`
 * - error: mono error.line (e.g. `res://actors/hero.gd:42 · Invalid get index`)
 * - no_judge: empty. pass/fail without recorded values end after the first sentence.
 */
export function reasonSentence(run: RunFacts): RichText {
  if (run.outcome === 'error') return run.error ? [{ text: run.error.line, mono: true }] : []
  if (run.outcome === 'not_triggered') {
    return [{ text: `입력이 끝날 때까지(프레임 ${run.frames}) "언제"가 한 번도 참이 되지 않았습니다.` }]
  }
  const reason = run.reason
  if (run.outcome === 'no_judge' || !reason) return []
  const head =
    run.outcome === 'pass'
      ? `프레임 ${reason.whenFrame}부터 ${reason.judgeFrame - reason.whenFrame}프레임 만에 기대 결과가 나왔습니다.`
      : `프레임 ${reason.whenFrame}부터 ${reason.within}프레임 안에 기대 결과가 나오지 않았습니다.`
  const values = valueParts(run, reason)
  if (values.length === 0) return [{ text: head }]
  return [{ text: `${head} 프레임 ${reason.judgeFrame}: ` }, ...values]
}

/**
 * Shortened reason for the list sub-line: `프레임 {judge} · ` + mono `{k} {v}` (first value) for pass/fail
 * (e.g. `프레임 101 · velocity_y +160`, `프레임 41 · is_dashing true`), `조건 미발생 · 프레임 {frames}` for
 * not_triggered, the error line (mono) for error, empty for no_judge.
 */
export function reasonShort(run: RunFacts): RichText {
  if (run.outcome === 'error') return run.error ? [{ text: run.error.line, mono: true }] : []
  if (run.outcome === 'not_triggered') return [{ text: `조건 미발생 · 프레임 ${run.frames}` }]
  const judgeFrame = run.judgeFrame ?? run.reason?.judgeFrame ?? null
  if (run.outcome === 'no_judge' || judgeFrame === null) return []
  const first = run.reason ? Object.entries(run.reason.values)[0] : undefined
  if (!first) return [{ text: `프레임 ${judgeFrame}` }]
  const [name, value] = first
  return [
    { text: `프레임 ${judgeFrame} · ` },
    { text: `${name} ${formatValue(value, run.values[name] ?? [])}`, mono: true }
  ]
}

// ───────────────────────── Asset statuses (spec §3) ─────────────────────────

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

/**
 * One motion's list status, plan-v1 order: changed → 바뀜 (review) ▸ human verdict (좋음 / 수정 필요) —
 * when the verdict disagrees with auto (좋음 vs 실패 n, or 수정 필요 vs 통과) add note `(자동: 실패)` / `(자동: 통과)` ▸
 * auto result (assetAutoBadge; only when some check has a baseline or says 다시 확인) ▸ 미확인.
 * A warn check keeps the auto result from counting as 통과.
 */
export function assetMotionBadge(motion: MotionFacts): BadgeView {
  if (motion.changed) return badge('바뀜', 'review')
  const autoFailed = motion.checks.includes('fail')
  const autoWarned = !autoFailed && motion.checks.includes('warn')
  const autoPassed = !autoFailed && !autoWarned && motion.checks.includes('pass')
  if (motion.verdict === 'good') return badge('좋음', 'done', autoFailed ? '(자동: 실패)' : undefined)
  if (motion.verdict === 'fix') return badge('수정 필요', 'attention', autoPassed ? '(자동: 통과)' : undefined)
  if (autoFailed || autoWarned || autoPassed) return assetAutoBadge(motion.checks)
  return unchecked()
}

const TIER_ORDER: BadgeTier[] = ['attention', 'stopped', 'review', 'notyet', 'done']

/** The first badge of the brightest tier. */
function worstBadge(badges: BadgeView[]): BadgeView {
  return badges.reduce((worst, b) => (TIER_ORDER.indexOf(b.tier) < TIER_ORDER.indexOf(worst.tier) ? b : worst))
}

/**
 * Character row badge: no motions → 미확인; every motion unjudged and unchanged → 미확인 (notyet);
 * n = motions needing a look (unjudged, 수정 필요 or changed; plan-v1 그림 1 `knight 확인 2`), n > 0 → `확인 n` (review);
 * else all motions share one assetMotionBadge text → that badge; else the worst one
 * (tier order attention > review > notyet > done).
 */
export function characterBadge(motions: MotionFacts[]): BadgeView {
  if (motions.every((m) => m.verdict === null && !m.changed)) return unchecked()
  const toCheck = motions.filter((m) => m.verdict !== 'good' || m.changed).length
  if (toCheck > 0) return badge(`확인 ${toCheck}`, 'review')
  return worstBadge(motions.map(assetMotionBadge))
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

// ───────────────────────── Gym statuses (spec §6, redesign) ─────────────────────────

const OUTCOME_RANK: Record<RunOutcome, number> = { error: 4, fail: 3, not_triggered: 2, pass: 1, no_judge: 0 }

const KIND_LABEL: Record<RunKind, string> = { auto: '자동 확인', save_check: '저장할 때 확인' }

/** auto → 자동 확인, save_check → 저장할 때 확인. */
export function kindLabel(kind: RunKind): string {
  return KIND_LABEL[kind]
}

/** error > fail > not_triggered > pass > no_judge; pass when there is none. */
export function worstOutcome(outcomes: RunOutcome[]): RunOutcome {
  return outcomes.reduce((worst, o) => (OUTCOME_RANK[o] > OUTCOME_RANK[worst] ? o : worst), outcomes[0] ?? 'pass')
}

/** What the Shift+R label needs. */
export interface RunAllFacts {
  running: boolean
  done: number
  total: number
  /** Items by their worst outcome. */
  counts: Record<RunOutcome, number>
  skipped: number
  cancelled: boolean
  /** ISO; null while running. */
  finishedAt: string | null
}

/**
 * Shift+R label: running → `모두 자동 확인 중 · {done} / {total}`; finished →
 * `{HH:mm} · 통과 n · 실패 n[ · 오류 n · 조건 미발생 n · 미확인 n (when > 0)] · 건너뜀 n[ · 취소함]`.
 */
export function runAllLabel(s: RunAllFacts): string {
  if (s.running || s.finishedAt === null) return `모두 자동 확인 중 · ${s.done} / ${s.total}`
  const parts = [`통과 ${s.counts.pass}`, `실패 ${s.counts.fail}`]
  for (const o of ['error', 'not_triggered', 'no_judge'] as const) {
    if (s.counts[o]) parts.push(`${runBadge(o).text} ${s.counts[o]}`)
  }
  parts.push(`건너뜀 ${s.skipped}`)
  if (s.cancelled) parts.push('취소함')
  return `${formatTime(s.finishedAt)} · ${parts.join(' · ')}`
}

/** REVIEW `맵 바뀜`: the map or placement changed after an input was saved. */
export function mapChangedBadge(): BadgeView {
  return badge('맵 바뀜', 'review')
}

function notReproduced(): BadgeView {
  return badge('재현 안 됨', 'attention')
}

/** Saved input reproduction badge: checking → 재현 확인 중 (notyet), not_reproduced → 재현 안 됨 (attention), else none. */
export function reproBadge(repro: ReproState): BadgeView | null {
  if (repro === 'checking') return badge('재현 확인 중', 'notyet')
  if (repro === 'not_reproduced') return notReproduced()
  return null
}

/** Runs that make the automatic result: each saved input's latest run, or the no-input run. */
function autoRuns(item: GymItemFacts): RunFacts[] {
  if (!item.usesInput) return item.noInputRun ? [item.noInputRun] : []
  return item.savedInputs.flatMap((s) => (s.latest ? [s.latest] : []))
}

/** error > fail > not_triggered > pass > no_judge; the first one wins a tie. */
function worstRun(runs: RunFacts[]): RunFacts | null {
  if (runs.length === 0) return null
  return runs.reduce((worst, r) => (OUTCOME_RANK[r.outcome] > OUTCOME_RANK[worst.outcome] ? r : worst))
}

function newestRun(runs: RunFacts[]): RunFacts {
  return runs.reduce((newest, r) => (Date.parse(r.at) > Date.parse(newest.at) ? r : newest))
}

function verdictStatus(judgment: GymJudgment, verdict: Verdict, auto: RunFacts | null): GymListStatus {
  const differs = auto !== null && auto.outcome !== 'no_judge' && (verdict === 'good') !== (auto.outcome === 'pass')
  const note = differs ? `(자동: ${runBadge(auto.outcome).text})` : undefined
  const shown = verdict === 'good' ? badge('좋음', 'done', note) : badge('수정 필요', 'attention', note)
  return { kind: verdict, badge: shown, sub: [{ text: `${formatTime(judgment.at)} 직접 해 보기` }] }
}

function autoSub(item: GymItemFacts, runs: RunFacts[], worst: RunFacts): RichText {
  const newest = newestRun(runs)
  const when = `${formatTime(newest.at)} ${KIND_LABEL[newest.kind]}`
  if (worst.outcome === 'pass') return [{ text: item.usesInput ? when : `입력 없음 · ${when}` }]
  if (worst.outcome === 'fail' && runs.length > 1) {
    const failed = runs.filter((r) => r.outcome === 'fail').length
    return [{ text: `입력 ${runs.length}개 중 ${failed}개 실패` }]
  }
  return reasonShort(worst)
}

function uncheckedSub(item: GymItemFacts): RichText {
  if (!item.configured) return [{ text: '맵이 비어 있습니다' }]
  if (!item.usesInput) return [{ text: '입력 없음' }]
  if (item.savedInputs.length === 0) return [{ text: '저장한 입력 없음' }]
  return []
}

/**
 * Gym list status (badge + sub-line):
 * ① any saved input mapChanged → 맵 바뀜 (review), sub `저장한 뒤 맵이 바뀌었습니다`;
 *    any not_reproduced → 재현 안 됨 (attention), sub from its latest run (reasonShort).
 * ② the most recent of {latest automatic result, latest human verdict}:
 *    automatic = worst over saved inputs' latest runs (error > fail > not_triggered > pass), or noInputRun;
 *    if the human verdict is newer and differs from automatic → verdict badge with note `(자동: 통과)`;
 *    items without judge code use the human verdict only (좋음 done / 수정 필요 attention).
 *    Sub: reasonShort of the shown run; several inputs with failures → `입력 2개 중 1개 실패`;
 *    no-input pass → `입력 없음 · 14:10 자동 확인`; all pass with input → `14:20 자동 확인`
 *    (`저장할 때 확인` when the newest run was a save check); human verdict → `14:02 직접 해 보기`.
 * ③ 미확인 (notyet), sub `저장한 입력 없음`; for an unconfigured item `맵이 비어 있습니다`; no-input item `입력 없음`.
 */
export function gymListStatus(item: GymItemFacts): GymListStatus {
  if (item.savedInputs.some((s) => s.mapChanged)) {
    return { kind: 'map_changed', badge: mapChangedBadge(), sub: [{ text: '저장한 뒤 맵이 바뀌었습니다' }] }
  }
  const unreproduced = item.savedInputs.find((s) => s.repro === 'not_reproduced')
  if (unreproduced) {
    const sub = unreproduced.latest ? reasonShort(unreproduced.latest) : []
    return { kind: 'not_reproduced', badge: notReproduced(), sub }
  }
  const runs = item.hasJudge ? autoRuns(item) : []
  const worst = worstRun(runs)
  const autoAt = runs.length > 0 ? Date.parse(newestRun(runs).at) : -Infinity
  const judgment = item.latestJudgment
  if (judgment?.verdict && Date.parse(judgment.at) > autoAt) return verdictStatus(judgment, judgment.verdict, worst)
  if (worst && worst.outcome !== 'no_judge') {
    return { kind: worst.outcome, badge: runBadge(worst.outcome), sub: autoSub(item, runs, worst) }
  }
  return { kind: 'unchecked', badge: unchecked(), sub: uncheckedSub(item) }
}

interface LineState {
  badge: BadgeView
  sentence: string
  primary: GymPrimary
  sub?: RichText
}

const RECHECK_SUB: RichText = [{ text: '코드를 바꾼 뒤에는 R로 다시 확인합니다.' }]

function isWindowOpen(item: GymItemFacts): boolean {
  return item.running?.activity === 'play' || item.running?.activity === 'replay'
}

function isChecking(item: GymItemFacts): boolean {
  const activity = item.running?.activity
  return activity === 'save_check' || activity === 'auto' || activity === 'run_all'
}

function playDisabledReason(item: GymItemFacts): string | null {
  if (isWindowOpen(item)) return '창이 열려 있습니다'
  if (!item.configured) return '맵과 배치를 채우면 켜집니다'
  return null
}

function runDisabledReason(item: GymItemFacts): string | null {
  if (!item.hasJudge) return '판정 코드(judge)를 쓰면 켜집니다'
  if (isChecking(item)) return '확인하는 중입니다'
  if (item.usesInput && item.savedInputs.length === 0) return '시도를 저장하면 켜집니다'
  return null
}

/** The latest play session when it is newer than every saved input and run (and has attempts to show). */
function newestSession(item: GymItemFacts): PlaySessionFacts | null {
  const session = item.latestSession
  if (!session || session.attempts.length === 0) return null
  if (item.hasJudge && !item.usesInput) return null
  const others = [
    ...item.savedInputs.flatMap((s) => [s.savedAt, ...(s.latest ? [s.latest.at] : []), ...s.lastPair.map((r) => r.at)]),
    ...(item.noInputRun ? [item.noInputRun.at] : [])
  ]
  const at = Date.parse(session.at)
  return others.every((other) => Date.parse(other) < at) ? session : null
}

function sessionState(item: GymItemFacts, session: PlaySessionFacts, listBadge: BadgeView): LineState {
  if (!item.hasJudge) return { badge: listBadge, sentence: '눈으로 본 결과를 남깁니다. G 좋음, F 수정 필요.', primary: null }
  const failing = session.attempts.filter((a) => a.verdict === 'fail' && a.savedAs === null)
  if (failing.length === 1) {
    const n = failing[0].n
    return {
      badge: listBadge,
      sentence: `시도 ${n}${josa(n, '이', '가')} 실패했습니다. 저장하면 이 입력으로 자동 확인합니다.`,
      primary: 'save'
    }
  }
  if (failing.length > 1) {
    return {
      badge: listBadge,
      sentence: `실패한 시도가 ${failing.length}개 있습니다. 하나를 저장하면 그 입력으로 자동 확인합니다.`,
      primary: 'save'
    }
  }
  return {
    badge: listBadge,
    sentence: '실패한 시도가 없습니다. 통과한 시도도 저장해 두면 나중에 깨지는 것을 잡습니다.',
    primary: null
  }
}

function noInputResultState(worst: RunFacts, listBadge: BadgeView): LineState {
  if (worst.outcome === 'pass') {
    return { badge: runBadge('pass'), sentence: '입력 없이 돌려 통과했습니다.', sub: RECHECK_SUB, primary: null }
  }
  if (worst.outcome === 'not_triggered') {
    return { badge: listBadge, sentence: '입력 없이 돌려 확인할 상황이 생기지 않았습니다.', primary: null }
  }
  return { badge: listBadge, sentence: '입력 없이 돌려 실패했습니다. 코드를 고친 뒤 R을 누릅니다.', primary: 'run' }
}

function resultState(item: GymItemFacts, runs: RunFacts[], worst: RunFacts, listBadge: BadgeView): LineState {
  if (worst.outcome === 'error') {
    return { badge: listBadge, sentence: '판정 전에 멈췄습니다. 코드를 고친 뒤 R을 누릅니다.', primary: 'run' }
  }
  if (!item.usesInput) return noInputResultState(worst, listBadge)
  if (worst.outcome === 'not_triggered') {
    return {
      badge: listBadge,
      sentence: '저장한 입력이 확인할 상황을 만들지 못했습니다. 다시 해 보고 새 시도를 저장합니다.',
      primary: 'play'
    }
  }
  if (worst.outcome === 'pass') {
    return {
      badge: runBadge('pass'),
      sentence: `저장한 입력 ${runs.length}개가 모두 통과합니다.`,
      sub: RECHECK_SUB,
      primary: null
    }
  }
  const only = item.savedInputs.length === 1 ? item.savedInputs[0] : null
  if (only?.latest?.kind === 'save_check') {
    return {
      badge: runBadge('fail'),
      sentence: '실패를 재현했습니다. 코드를 고친 뒤 R을 누릅니다.',
      sub: [{ text: only.name, mono: true }, { text: `${josa(only.name, '을', '를')} 창 없이 2번 돌려 2번 모두 실패했습니다.` }],
      primary: 'run'
    }
  }
  const failed = runs.filter((r) => r.outcome === 'fail').length
  return {
    badge: listBadge,
    sentence: `저장한 입력 ${runs.length}개 중 ${failed}개가 실패합니다. 코드를 고친 뒤 R을 누릅니다.`,
    primary: 'run'
  }
}

/** Attempt number being save-checked: the input marked `checking`, else the newest saved input. */
function savingAttempt(item: GymItemFacts): number | null {
  const checking = item.savedInputs.find((s) => s.repro === 'checking')
  if (checking) return checking.savedFrom.attempt
  const newest = item.savedInputs.reduce<SavedInputFacts | null>(
    (acc, s) => (acc === null || Date.parse(s.savedAt) > Date.parse(acc.savedAt) ? s : acc),
    null
  )
  return newest?.savedFrom.attempt ?? null
}

function lineState(item: GymItemFacts, listBadge: BadgeView): LineState {
  if (item.running?.activity === 'replay') {
    return { badge: listBadge, sentence: 'Godot 창에서 저장한 입력을 지금 코드로 다시 보는 중입니다.', primary: null }
  }
  if (isWindowOpen(item)) {
    return {
      badge: listBadge,
      sentence: 'Godot 창에서 해 보는 중입니다. 창을 닫으면 시도가 아래 입력 칸에 나옵니다.',
      primary: null
    }
  }
  if (item.running?.activity === 'save_check') {
    const n = savingAttempt(item)
    const subject = n === null ? '시도를' : `시도 ${n}${josa(n, '을', '를')}`
    return {
      badge: listBadge,
      sentence: `${subject} 저장했습니다. 창 없이 2번 돌려 같은 결과가 나오는지 보는 중입니다.`,
      primary: null
    }
  }
  if (!item.configured) {
    return {
      badge: unchecked(),
      sentence: 'Godot 에디터에서 맵과 배치를 채웁니다. 저장하면 여기에 바로 반영됩니다.',
      primary: 'open_editor'
    }
  }
  if (item.lastPlayEmpty) return { badge: listBadge, sentence: '시도가 없습니다. 직접 해 보기를 다시 누릅니다.', primary: 'play' }
  const session = newestSession(item)
  if (session) return sessionState(item, session, listBadge)
  if (item.savedInputs.some((s) => s.mapChanged)) {
    return {
      badge: listBadge,
      sentence: '저장한 뒤 맵이 바뀌었습니다. 다시 해 보고 새로 저장한 뒤 예전 입력을 지웁니다.',
      primary: 'play'
    }
  }
  if (item.savedInputs.some((s) => s.repro === 'not_reproduced')) {
    return {
      badge: listBadge,
      sentence: '같은 입력인데 결과가 달랐습니다. 게임 코드가 시스템 시간이나 시드 없는 난수를 쓰는지 확인합니다.',
      primary: 'run'
    }
  }
  const runs = item.hasJudge ? autoRuns(item) : []
  const worst = worstRun(runs)
  if (worst && worst.outcome !== 'no_judge') return resultState(item, runs, worst, listBadge)
  if (!item.hasJudge) return { badge: listBadge, sentence: '직접 해 보고 눈으로 판단합니다.', primary: 'play' }
  if (!item.usesInput) {
    return { badge: listBadge, sentence: 'R을 누르면 입력 없이 시작 배치에서 그대로 돌립니다.', primary: 'run' }
  }
  return {
    badge: unchecked(),
    sentence: '직접 해 보고, 실패한 시도를 저장합니다.',
    sub: [{ text: '저장한 입력은 코드를 고친 뒤 R로 같은 상황을 다시 돌립니다.' }],
    primary: 'play'
  }
}

/**
 * Item page status line — exact sentences (first match wins):
 * - running replay (records nothing, no exact sentence in the redesign): `Godot 창에서 저장한 입력을 지금 코드로 다시 보는 중입니다.`,
 *   primary null, playDisabledReason `창이 열려 있습니다`.
 * - running play: `Godot 창에서 해 보는 중입니다. 창을 닫으면 시도가 아래 입력 칸에 나옵니다.`,
 *   primary null, playDisabledReason `창이 열려 있습니다`.
 * - running save_check: `시도 {n}를 저장했습니다. 창 없이 2번 돌려 같은 결과가 나오는지 보는 중입니다.`, primary null
 *   (n = the `checking` input's attempt; the particle follows the number: `시도 1을`, `시도 2를`).
 * - !configured: badge 미확인, `Godot 에디터에서 맵과 배치를 채웁니다. 저장하면 여기에 바로 반영됩니다.`,
 *   primary open_editor, playDisabledReason `맵과 배치를 채우면 켜집니다`, runDisabledReason `판정 코드(judge)를 쓰면 켜집니다`.
 * - lastPlayEmpty: `시도가 없습니다. 직접 해 보기를 다시 누릅니다.`, primary play.
 * - latest session newer than every saved input and run (not for judged no-input items):
 *   no judge → `눈으로 본 결과를 남깁니다. G 좋음, F 수정 필요.`, primary null;
 *   one unsaved failing attempt → `시도 {n}가 실패했습니다. 저장하면 이 입력으로 자동 확인합니다.`, primary save;
 *   several → `실패한 시도가 {k}개 있습니다. 하나를 저장하면 그 입력으로 자동 확인합니다.`, primary save;
 *   none → `실패한 시도가 없습니다. 통과한 시도도 저장해 두면 나중에 깨지는 것을 잡습니다.`, primary null.
 * - map_changed: `저장한 뒤 맵이 바뀌었습니다. 다시 해 보고 새로 저장한 뒤 예전 입력을 지웁니다.`, primary play.
 * - not_reproduced: `같은 입력인데 결과가 달랐습니다. 게임 코드가 시스템 시간이나 시드 없는 난수를 쓰는지 확인합니다.`, primary run.
 * - error: `판정 전에 멈췄습니다. 코드를 고친 뒤 R을 누릅니다.`, primary run.
 * - not_triggered: `저장한 입력이 확인할 상황을 만들지 못했습니다. 다시 해 보고 새 시도를 저장합니다.`, primary play.
 * - fail, latest runs are the save check of a single input: badge 실패, `실패를 재현했습니다. 코드를 고친 뒤 R을 누릅니다.`,
 *   sub mono `{input}` + `을 창 없이 2번 돌려 2번 모두 실패했습니다.`, primary run.
 * - fail otherwise: `저장한 입력 {n}개 중 {k}개가 실패합니다. 코드를 고친 뒤 R을 누릅니다.`, primary run.
 * - all pass: badge 통과, `저장한 입력 {n}개가 모두 통과합니다.`, sub `코드를 바꾼 뒤에는 R로 다시 확인합니다.`, primary null.
 * - uses_input = false (no exact sentence in the redesign): pass → badge 통과 `입력 없이 돌려 통과했습니다.` + the
 *   R sub; fail → `입력 없이 돌려 실패했습니다. 코드를 고친 뒤 R을 누릅니다.` (run); not_triggered →
 *   `입력 없이 돌려 확인할 상황이 생기지 않았습니다.`; never run → `R을 누르면 입력 없이 시작 배치에서 그대로 돌립니다.` (run).
 * - no judge code, nothing newer: `직접 해 보고 눈으로 판단합니다.`, primary play.
 * - nothing yet: badge 미확인, `직접 해 보고, 실패한 시도를 저장합니다.`,
 *   sub `저장한 입력은 코드를 고친 뒤 R로 같은 상황을 다시 돌립니다.`, primary play.
 * Disabled reasons (any state): runDisabledReason = `판정 코드(judge)를 쓰면 켜집니다` without judge code;
 * `확인하는 중입니다` while save_check/auto/run_all runs; `시도를 저장하면 켜집니다` when usesInput and no saved input.
 * playDisabledReason = `창이 열려 있습니다` while a play/replay window is open. The badge is the gymListStatus badge
 * unless stated. A primary play/run whose button is disabled becomes null.
 */
export function gymStatusLine(item: GymItemFacts): GymStatusLineView {
  const state = lineState(item, gymListStatus(item).badge)
  const playReason = playDisabledReason(item)
  const runReason = runDisabledReason(item)
  const blocked = (state.primary === 'play' && playReason !== null) || (state.primary === 'run' && runReason !== null)
  return {
    badge: state.badge,
    sentence: state.sentence,
    sub: state.sub ?? null,
    primary: blocked ? null : state.primary,
    playDisabledReason: playReason,
    runDisabledReason: runReason
  }
}

/**
 * Sidebar count (남은 일): asset motions needing a look (unjudged + changed + 수정 필요)
 * + gym items whose list kind is fail / error / not_reproduced.
 */
export function gameAttentionCount(motions: MotionFacts[], gymKinds: GymStatusKind[]): number {
  const assets = motions.filter((m) => m.verdict !== 'good' || m.changed).length
  const gym = gymKinds.filter((k) => k === 'fail' || k === 'error' || k === 'not_reproduced').length
  return assets + gym
}
