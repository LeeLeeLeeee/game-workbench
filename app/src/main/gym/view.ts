// Gym view models (Gym / Attempts / Result artboards = states of one item page) built from disk + live state.
import { assetJudgmentBadge } from '../../shared/assetsStatus'
import {
  didRunPass,
  formatSeconds,
  formatTime,
  gymListStatus,
  gymStatusLine,
  kindLabel,
  mapChangedBadge,
  reasonSentence,
  reproBadge,
  runBadge,
  RUN_ERROR_CAPTURE_REASON,
  type AttemptFacts,
  type GymItemFacts,
  type PlaySessionFacts,
  type RunFacts,
  type SavedInputFacts
} from '../../shared/gymStatus'
import type { GymInput } from '../../shared/gymInput'
import type {
  AttemptRow,
  BadgeView,
  GymActivity,
  GymConfigRow,
  GymConfigView,
  GymHistoryRow,
  GymItemView,
  GymJudgment,
  GymListRow,
  GymResultView,
  GymRunningView,
  GymStatusKind,
  GymStatusLineView,
  PlaySessionView,
  ReproState,
  RichText,
  RunMeta,
  RunResult,
  SavedInput,
  SavedInputRow
} from '../../shared/types'
import { loadItem, placementValueNames, projectHasGymState, type ItemDef } from './item'
import {
  listItemNames,
  listRunMetas,
  listSavedInputs,
  failedRunFacts,
  listSessions,
  readGymJudgments,
  readRunResult,
  type SessionOnDisk
} from './store'
import { baseName, sceneName } from './tscn'

/** In-memory state of an item that is not on disk (service.ts). */
export interface ItemLive {
  running: { activity: GymActivity; done: number; total: number; checkingInput: string | null } | null
  /** The last play window closed without any attempt. */
  lastPlayEmpty: boolean
  /** A play/replay window is open for another item (one window per app). */
  otherWindowOpen: boolean
}

export const IDLE: ItemLive = { running: null, lastPlayEmpty: false, otherWindowOpen: false }

export interface ItemData {
  def: ItemDef
  inputs: GymInput[]
  /** Newest first. */
  metas: RunMeta[]
  /** Newest first; only sessions with attempts. */
  sessions: SessionOnDisk[]
  judgments: GymJudgment[]
}

export type ResultLoader = (runId: string) => Promise<RunResult | null>

export async function loadItemData(gamePath: string, name: string): Promise<ItemData | null> {
  const def = await loadItem(gamePath, name)
  if (!def) return null
  return {
    def,
    inputs: await listSavedInputs(gamePath, name),
    metas: await listRunMetas(gamePath, name),
    sessions: await listSessions(gamePath, name),
    judgments: await readGymJudgments(gamePath, name)
  }
}

/** Memoized RunResult reads for one item. */
export function resultLoader(gamePath: string, item: string): ResultLoader {
  const cache = new Map<string, Promise<RunResult | null>>()
  return (runId) => {
    const hit = cache.get(runId)
    if (hit) return hit
    const p = readRunResult(gamePath, item, runId)
    cache.set(runId, p)
    return p
  }
}

// ───────────── Facts (status.ts inputs) ─────────────

export async function runFacts(meta: RunMeta, load: ResultLoader): Promise<RunFacts> {
  const result = await load(meta.runId)
  return {
    runId: meta.runId,
    at: meta.at,
    kind: meta.kind,
    input: meta.input,
    outcome: meta.outcome,
    judgeFrame: meta.judgeFrame,
    reason: result?.reason ?? null,
    frames: result?.frames ?? 0,
    error: meta.error,
    values: result?.series.values ?? {}
  }
}

/** Runs of the newest reproduction pair among `metas` (newest first in), oldest first out. */
export function latestPair(metas: RunMeta[]): RunMeta[] {
  const newest = metas.find((m) => m.pairId !== null)
  if (!newest) return []
  return metas.filter((m) => m.pairId === newest.pairId).reverse()
}

/** Same judge outcome and same judgeFrame → reproduced. Fewer than two runs → unknown. */
export function pairRepro(pair: Pick<RunMeta, 'outcome' | 'judgeFrame'>[]): ReproState {
  if (pair.length < 2) return 'unknown'
  const [a, b] = pair
  const sameOutcome = a.outcome === b.outcome || (didRunPass(a.outcome) && didRunPass(b.outcome))
  return sameOutcome && a.judgeFrame === b.judgeFrame ? 'reproduced' : 'not_reproduced'
}

/** The saved input an attempt became, if any. */
export function savedAsOf(inputs: GymInput[], session: string, attempt: number): string | null {
  return inputs.find((i) => !i.baseInput && i.savedFrom.session === session && i.savedFrom.attempt === attempt)?.name ?? null
}

export interface ItemFactsBundle {
  facts: GymItemFacts
  /** Same order as data.inputs. */
  inputs: { input: GymInput; facts: SavedInputFacts }[]
}

export async function itemFacts(data: ItemData, live: ItemLive, load: ResultLoader): Promise<ItemFactsBundle> {
  const { def } = data
  const inputs: ItemFactsBundle['inputs'] = []
  for (const input of data.inputs) {
    const own = data.metas.filter((m) => m.input === input.name)
    const pairMetas = latestPair(own)
    const lastPair = await Promise.all(pairMetas.map((m) => runFacts(m, load)))
    const checking = live.running?.checkingInput === input.name
    inputs.push({
      input,
      facts: {
        name: input.name,
        savedAt: input.savedAt,
        savedFrom: input.savedFrom,
        lengthSec: input.frames / (input.fps || 60),
        mapChanged: input.fingerprint !== def.fingerprint,
        repro: checking ? 'checking' : pairRepro(pairMetas),
        latest: own[0] ? await runFacts(own[0], load) : null,
        lastPair
      }
    })
  }
  const noInputMeta = data.metas.find((m) => m.input === null)
  const latestJudgment = [...data.judgments].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
  const session = data.sessions[0]
  const latestSession: PlaySessionFacts | null = session
    ? {
        session: session.session,
        at: session.at,
        attempts: session.attempts.map(
          (a): AttemptFacts => ({
            n: a.attempt,
            verdict: a.verdict,
            judgeFrame: a.judgeFrame,
            lengthSec: a.lengthSec,
            savedAs: savedAsOf(data.inputs, session.session, a.attempt)
          })
        ),
        judgment: data.judgments.find((j) => j.session === session.session) ?? null
      }
    : null
  const running = live.running ? { activity: live.running.activity, done: live.running.done, total: live.running.total } : null
  return {
    inputs,
    facts: {
      name: def.name,
      hasJudge: def.hasJudge,
      usesInput: def.usesInput,
      configured: def.configured,
      savedInputs: inputs.map((i) => i.facts),
      noInputRun: noInputMeta ? await runFacts(noInputMeta, load) : null,
      latestSession,
      latestJudgment,
      lastPlayEmpty: live.lastPlayEmpty,
      running
    }
  }
}

/** R is enabled: judge code AND (≥ 1 saved input OR uses_input = false). */
export function runEnabled(def: ItemDef, inputCount: number): boolean {
  return def.hasJudge && (inputCount > 0 || !def.usesInput)
}

// ───────────── List ─────────────

export async function gymListRow(gamePath: string, name: string, live: ItemLive): Promise<GymListRow | null> {
  const data = await loadItemData(gamePath, name)
  if (!data) return null
  const { facts } = await itemFacts(data, live, resultLoader(gamePath, name))
  const status = gymListStatus(facts)
  const names = data.def.usesInput ? data.inputs.map((input) => input.name) : [null]
  const latest = new Map<string | null, RunMeta>()
  for (const meta of data.metas) if (!latest.has(meta.input)) latest.set(meta.input, meta)
  const inputs = names.map((input) => {
    const run = latest.get(input)
    return { name: input ?? '입력 없음', runId: run?.runId ?? null, badge: run ? runBadge(run.outcome) : null, durationMs: run?.durationMs ?? null }
  })
  return { name, displayName: data.def.displayName ?? name, kind: status.kind, badge: status.badge, sub: status.sub, inputs, judged: data.def.hasJudge, autoCheck: runEnabled(data.def, data.inputs.length) }
}

/** List kinds of every gym item of a game (for the sidebar count, gameAttentionCount). */
export async function gymListKinds(gamePath: string): Promise<GymStatusKind[]> {
  const kinds: GymStatusKind[] = []
  for (const name of await listItemNames(gamePath)) {
    const row = await gymListRow(gamePath, name, IDLE)
    if (row) kinds.push(row.kind)
  }
  return kinds
}

// ───────────── Item page ─────────────

const PRESENT: BadgeView = { text: '있음', tier: 'done' }
const EMPTY: BadgeView = { text: '비어 있음', tier: 'notyet' }
const GYM_STATE_EXAMPLE = "func gym_state(): return {'velocity_y': velocity.y}"

function mono(text: string): { text: string; mono: true } {
  return { text, mono: true }
}

/** `떨어지고 5프레임 뒤 점프하면 뜨지 않음` → `떨어지고 5프레임 뒤…`. */
export function shortMemo(memo: string): string {
  const m = memo.trim()
  return m.length > 11 ? m.slice(0, 11).trimEnd() + '…' : m
}

/** `통과 1`, `실패 1` count each verdict within the session, like the overlay's `지금까지 통과 1 · 실패 1`. */
export function attemptRows(session: SessionOnDisk, inputs: SavedInput[], primary: boolean): AttemptRow[] {
  let pass = 0
  let fail = 0
  let primaryGiven = !primary
  return session.attempts.map((a) => {
    const savedAs = savedAsOf(inputs, session.session, a.attempt)
    const row: AttemptRow = {
      n: a.attempt,
      length: formatSeconds(a.lengthSec),
      judgeBadge: null,
      judgeText: '판정 없음',
      savedAs,
      primary: false
    }
    if (a.verdict === 'pass') {
      pass++
      row.judgeText = `통과 ${pass}`
    }
    if (a.verdict !== 'fail') return row
    fail++
    row.judgeBadge = { text: `실패 ${fail}`, tier: 'attention' }
    row.judgeText = null
    if (savedAs || primaryGiven) return row
    row.primary = true
    primaryGiven = true
    return row
  })
}

function sessionView(data: ItemData, primarySave: boolean): PlaySessionView | null {
  const session = data.sessions[0]
  if (!session) return null
  const judgment = data.judgments.find((j) => j.session === session.session)
  return {
    session: session.session,
    title: `직접 해 본 시도 · ${formatTime(session.startedAt)} · ${session.attempts.length}개`,
    hasJudge: data.def.hasJudge,
    attempts: attemptRows(session, data.inputs, primarySave),
    judgment: { verdict: judgment?.verdict ?? null, memo: judgment?.memo ?? '' }
  }
}

function savedInputRow(input: GymInput, f: SavedInputFacts, sessions: SessionOnDisk[]): SavedInputRow {
  const sessionStart = sessions.find((s) => s.session === input.savedFrom.session)?.startedAt
  const time = formatTime(sessionStart ?? input.savedAt)
  const latest = f.latest
  let note: string | null = null
  if (f.mapChanged) note = '저장한 뒤 맵이나 배치가 바뀌었습니다.'
  if (f.repro === 'not_reproduced') {
    const parts = f.lastPair.map((r) => runBadge(r.outcome).text + (r.judgeFrame !== null ? `(프레임 ${r.judgeFrame})` : ''))
    note = `두 번 돌린 결과가 달랐습니다: ${parts.join(' / ')}`
  }
  const length = formatSeconds(f.lengthSec)
  const source = input.baseInput
    ? `${input.baseInput.name}의 게임 프레임 ${input.baseInput.frame}에서 · ${length}`
    : input.savedFrom.session === 'agent' ? length : `${time} 시도 ${input.savedFrom.attempt} · ${length}`
  return {
    name: input.name,
    meta: input.savedFrom.session === 'agent' ? `에이전트 · ${source}` : source,
    repro: f.repro,
    reproBadge: reproBadge(f.repro),
    result: latest ? runBadge(latest.outcome) : null,
    resultDetail: latest && latest.judgeFrame !== null ? `프레임 ${latest.judgeFrame}` : null,
    mapBadge: f.mapChanged ? mapChangedBadge() : null,
    note,
    latestRunId: latest?.runId ?? null
  }
}

/**
 * Requested run or input, else the latest run of the first saved input that does not pass, else the newest latest run of a
 * current input (no-input items: the newest no-input run), else the newest run. Deleted inputs' runs stay on disk.
 */
function pickShownRun(data: ItemData, bundle: ItemFactsBundle, runId: string | null, input?: string | null): RunMeta | null {
  if (runId !== null) return data.metas.find((m) => m.runId === runId) ?? null
  if (input !== undefined) return data.metas.find((m) => m.input === input) ?? null
  if (!data.def.usesInput) return data.metas.find((m) => m.input === null) ?? data.metas[0] ?? null
  const latest = bundle.inputs.flatMap((i) => (i.facts.latest ? [i.facts.latest.runId] : []))
  const failing = bundle.inputs.find((i) => i.facts.latest && !didRunPass(i.facts.latest.outcome))?.facts.latest?.runId
  const shown = failing ? data.metas.find((m) => m.runId === failing) : data.metas.find((m) => latest.includes(m.runId))
  return shown ?? data.metas[0] ?? null
}

async function resultView(gamePath: string, gameName: string, data: ItemData, meta: RunMeta, load: ResultLoader): Promise<GymResultView> {
  const facts = await runFacts(meta, load)
  const result = await load(meta.runId)
  const input = meta.input ? data.inputs.find((i) => i.name === meta.input) : undefined
  const judgeFrame = meta.judgeFrame ?? (meta.outcome === 'error' && result?.item === meta.item ? result.judgeFrame : null)
  const stoppedAt = meta.error?.frame ?? null
  const runLabel = `${formatTime(meta.at)} ${kindLabel(meta.kind)}`
  // reasonSentence cites reason.values for pass / fail only.
  const hasJudgeReason = didRunPass(meta.outcome) || meta.outcome === 'fail'
  const cited = hasJudgeReason ? Object.keys(result?.reason?.values ?? {}) : []
  return {
    runId: meta.runId,
    failure: result?.item === meta.item ? await failedRunFacts(gamePath, gameName, meta, result) : null,
    badge: runBadge(meta.outcome),
    extraBadges: input && input.fingerprint !== meta.fingerprint ? [mapChangedBadge()] : [],
    judgeLabel: judgeFrame !== null ? `판정 프레임 ${judgeFrame} (0부터)` : null,
    captureDisabled: meta.outcome === 'error' ? RUN_ERROR_CAPTURE_REASON : null,
    reason: reasonSentence(facts),
    stoppedNote: stoppedAt !== null ? `프레임 ${stoppedAt}에서 멈췄습니다.` : null,
    source: [meta.input ? mono(meta.input) : { text: '입력 없음' }, { text: ` · ${runLabel}` }],
    runLabel,
    cited,
    hasLog: meta.outcome === 'error' || (meta.logCounts?.errors ?? 0) > 0 || (meta.logCounts?.warnings ?? 0) > 0,
    logCounts: meta.logCounts,
    graph: result
      ? {
          frames: result.frames,
          values: Object.entries(result.series.values).map(([name, points]) => ({ name, points })),
          presses: result.series.presses,
          whenFrame: result.reason?.whenFrame ?? null,
          within: result.reason?.within ?? null,
          judgeFrame: result.judgeFrame,
          stoppedAt
        }
      : null
  }
}

/** A reproduction pair is one row (Attempts / Result artboards: one `저장할 때 확인` row per save), shown by its newest run. */
function historyRows(data: ItemData): GymHistoryRow[] {
  const pairs = new Set<string>()
  const runs = data.metas.filter((m) => {
    if (m.pairId === null) return true
    if (pairs.has(m.pairId)) return false
    pairs.add(m.pairId)
    return true
  })
  const rows: (GymHistoryRow & { sort: string })[] = runs.map((m) => ({
    id: m.runId,
    sort: m.at,
    time: formatTime(m.at),
    kind: m.kind,
    kindLabel: kindLabel(m.kind),
    detail: [m.input ? mono(m.input) : { text: '입력 없음' }],
    badge: runBadge(m.outcome),
    runId: m.runId
  }))
  for (const s of data.sessions) {
    const judgment = data.judgments.find((j) => j.session === s.session)
    const saved = s.attempts.filter((a) => savedAsOf(data.inputs, s.session, a.attempt)).length
    const parts = [`시도 ${s.attempts.length}개`]
    if (saved) parts.push(`${saved}개 저장`)
    if (judgment?.memo.trim()) parts.push(shortMemo(judgment.memo))
    rows.push({
      id: `play:${s.session}`,
      sort: s.startedAt,
      time: formatTime(s.startedAt),
      kind: 'play',
      kindLabel: '직접 해 보기',
      detail: [{ text: parts.join(' · ') }],
      badge: judgment?.verdict ? assetJudgmentBadge(judgment.verdict, false) : null,
      runId: null
    })
  }
  return rows.sort((a, b) => b.sort.localeCompare(a.sort)).map(({ sort: _sort, ...row }) => row)
}

/** 확인 값 names from the newest run that has series, else from the placed actors' gym_state(), else whether any project script has gym_state(). */
async function valueNames(gamePath: string, data: ItemData, load: ResultLoader): Promise<{ names: string[]; present: boolean }> {
  for (const m of data.metas) {
    const result = await load(m.runId)
    if (!result) continue
    const names = Object.keys(result.series.values)
    if (names.length) return { names, present: true }
  }
  const names = await placementValueNames(gamePath, data.def.placement)
  if (names.length) return { names, present: true }
  return { names: [], present: await projectHasGymState(gamePath) }
}

function placementText(def: ItemDef, withMarkerWord: boolean): RichText {
  return def.placement.flatMap((a, i): RichText => [
    ...(i ? [{ text: ', ' }] : []),
    mono(baseName(a.scene)),
    ...(a.marker ? [{ text: withMarkerWord ? ' → 마커 ' : ' → ' }, mono(a.marker)] : [])
  ])
}

function configView(def: ItemData['def'], values: { names: string[]; present: boolean }, expanded: boolean): GymConfigView {
  const mapName = def.mapPath ? sceneName(def.mapPath) : null
  const hasPlacement = def.placement.length > 0
  const rows: GymConfigRow[] = [
    {
      id: 'map',
      label: '맵',
      content: mapName ? [mono(mapName), ...(def.mapDescription ? [{ text: ` · ${def.mapDescription}` }] : [])] : [],
      chips: [],
      note: null,
      status: mapName ? PRESENT : EMPTY,
      statusText: null
    },
    {
      id: 'placement',
      label: '배치',
      content: placementText(def, true),
      chips: [],
      note: null,
      status: hasPlacement ? PRESENT : EMPTY,
      statusText: null
    },
    def.usesInput
      ? {
          id: 'input',
          label: '입력',
          content: [{ text: '직접 해 본 시도를 저장해서 씁니다' }],
          chips: [],
          note: [{ text: '입력 없이 돌리려면 장면 루트의 ' }, mono('uses_input'), { text: '을 끕니다.' }],
          status: null,
          statusText: '기본값'
        }
      : {
          id: 'input',
          label: '입력',
          content: [{ text: '입력 없음 · 시작 배치 그대로' }],
          chips: [],
          note: null,
          status: null,
          statusText: '꺼짐'
        },
    {
      id: 'expect',
      label: '기대 결과',
      content: [{ text: '장면 루트의 ' }, mono('expect'), { text: ' 칸 · 머리에 보이는 문장입니다' }],
      chips: [],
      note: null,
      status: def.expect ? PRESENT : EMPTY,
      statusText: null
    },
    {
      id: 'values',
      label: '확인 값',
      content: values.present ? [] : [mono(GYM_STATE_EXAMPLE)],
      chips: values.names,
      note: values.present ? [{ text: '액터의 ' }, mono('gym_state()'), { text: '가 돌려줍니다.' }] : null,
      status: values.present ? PRESENT : EMPTY,
      statusText: null
    },
    {
      id: 'judge',
      label: '판정 코드 (선택)',
      content:
        def.hasJudge && def.scriptRel
          ? [mono(def.scriptRel), { text: ' · ' }, mono('judge()'), { text: '에서 ' }, mono('expect_within'), { text: '을 씁니다' }]
          : [{ text: '없음 (선택) · 없으면 직접 해 보고 눈으로 판단합니다.' }],
      chips: [],
      note: null,
      status: def.hasJudge ? PRESENT : EMPTY,
      statusText: null
    }
  ]
  const valuesSummary = values.names.length ? String(values.names.length) : values.present ? '있음' : '비어 있음'
  const summary: RichText = [
    ...(mapName ? [{ text: '맵 ' }, mono(mapName)] : [{ text: '맵 비어 있음' }]),
    ...(hasPlacement ? [{ text: ' · 배치 ' }, ...placementText(def, false)] : [{ text: ' · 배치 비어 있음' }]),
    { text: ` · 확인 값 ${valuesSummary} · 판정 코드 ${def.hasJudge ? '있음' : '없음'}` }
  ]
  return { expanded, summary, rows }
}

function runningView(live: ItemLive, usesInput: boolean): GymRunningView | null {
  const r = live.running
  if (!r) return null
  const step = Math.min(r.done + 1, r.total)
  let label = ''
  if (r.activity === 'save_check') label = `실행 ${step}/${r.total}`
  if (r.activity === 'auto' || r.activity === 'run_all') label = usesInput ? `입력 ${step}/${r.total}` : '입력 없음'
  return { activity: r.activity, done: r.done, total: r.total, label }
}

/** One window per app: another item's open window disables 직접 해 보기 here too. */
function withWindowRule(line: GymStatusLineView, live: ItemLive): GymStatusLineView {
  if (!live.otherWindowOpen) return line
  return {
    ...line,
    playDisabledReason: line.playDisabledReason ?? 'Godot 창 열림 · 닫으면 켜짐',
    primary: line.primary === 'play' ? null : line.primary
  }
}

export async function gymItemView(
  gamePath: string,
  gameName: string,
  data: ItemData,
  live: ItemLive,
  runId: string | null,
  input?: string | null
): Promise<GymItemView> {
  const { def } = data
  const load = resultLoader(gamePath, def.name)
  const bundle = await itemFacts(data, live, load)
  const statusLine = withWindowRule(gymStatusLine(bundle.facts), live)
  const shown = pickShownRun(data, bundle, runId, input)
  const history = historyRows(data)
  const mapName = def.mapPath ? sceneName(def.mapPath) : null
  return {
    name: def.name,
    displayName: def.displayName ?? def.name,
    gameName,
    expect: def.expect || null,
    scenePath: def.scenePath,
    headerLine: [
      mono(def.scenePath),
      ...(mapName ? [{ text: ' · 맵 ' }, mono(mapName)] : []),
      { text: def.usesInput ? ' · 입력 직접 해 본 시도' : ' · 입력 없음' }
    ],
    usesInput: def.usesInput,
    hasJudge: def.hasJudge,
    statusLine,
    showCards: def.configured,
    savedInputs: bundle.inputs.map((i) => savedInputRow(i.input, i.facts, data.sessions)),
    session: sessionView(data, statusLine.primary === 'save'),
    result: shown ? await resultView(gamePath, gameName, data, shown, load) : null,
    history,
    config: configView(def, await valueNames(gamePath, data, load), history.length === 0),
    running: runningView(live, def.usesInput)
  }
}
