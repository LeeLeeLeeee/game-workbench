import type { AgentCommands } from '../agents'
import type { AgentStatus, AttemptInput, AttemptResult, AttemptState, ExperimentFile, ExperimentKind, ExperimentState, FileRef, StagingConditions } from '../experiments'
import type { GymPlayConnection } from '../gymPlayConnection'
import type { LabEntry } from '../lab'
import type { PlayBundle } from '../playAssets'
import type { SkillNameTable } from '../skillNames'
import type { BadgeView, RichText, Verdict } from './shell'

/** One judgment of a gym play session (판단 (선택)), appended to `Judgments.gym[item]`. */
export interface GymJudgment {
  at: string
  session: string
  verdict: Verdict | null
  memo: string
}

/** `[action, startFrame, endFrame)` — the action is held from startFrame up to (not including) endFrame. */
export type InputPress = [action: string, start: number, end: number]

/** Input track shared by Attempt and SavedInput (spec §4). */
export interface InputTrack {
  version: 1
  item: string
  fps: number
  seed: number
  frames: number
  actions: string[]
  presses: InputPress[]
}

/** Verdict produced by the add-on judge. */
export type RunVerdict = 'pass' | 'fail' | 'not_triggered' | 'no_judge'

/** A gym value sampled from `gym_state()`. */
export type GymValue = number | boolean

/** Facts recorded by `expect_within` (spec §4). */
export interface Reason {
  whenFrame: number
  within: number
  judgeFrame: number
  /** Values read inside `then` on judgeFrame (fail: on the last window frame), in read order. */
  values: Record<string, GymValue>
}

/** `<game>/.workbench/attempts/<item>/<session>/attempt-<n>.json`, written by the add-on in play mode. */
export interface Attempt extends InputTrack {
  attempt: number
  session: string
  lengthSec: number
  verdict: RunVerdict
  judgeFrame: number | null
  reason: Reason | null
}

/** `<game>/gym/inputs/<item>-<n>.json`, written by the app when the user presses 저장. */
export interface SavedInput extends InputTrack {
  name: string
  savedFrom: { session: string; attempt: number }
  /** sha1 over item .tscn text + map .tscn text at save time. */
  fingerprint: string
  savedAt: string
}

export type GymExpectation = { op: '<' | '<=' | '>' | '>=' | '==' | '!='; value: GymValue } | { min?: number; max?: number }
export type GymExpected = Record<string, GymExpectation>
export type GymActual = Record<string, GymValue | null>

export type GymSnapshotResult = { ok: true } | { ok: false; message: string; next?: 'check' | 'addon' }

export interface GymRunSelection { item: string; runId: string }

export interface GymFailure extends GymRunSelection {
  game: string
  inputPath: string | null
  resultPath: string
  failedFrame: number | null
  expected: GymExpected | null
  actual: GymActual | null
  snapshotPath: string | null
}

export interface RunSeries {
  /** One entry per physics frame, starting at frame 0. */
  values: Record<string, (GymValue | null)[]>
  presses: InputPress[]
}

/** `<game>/.workbench/runs/<item>/<runId>.json`, written by the add-on in run mode. */
export interface RunResult {
  version: 1
  item: string
  input: string | null
  seed: number
  frames: number
  verdict: RunVerdict
  judgeFrame: number | null
  reason: Reason | null
  series: RunSeries
  failedFrame?: number | null
  expected?: GymExpected | null
  actual?: GymActual | null
  snapshotPath?: string | null
}

/** Why the app started a headless run. UI: auto → 자동 확인, save_check → 저장할 때 확인. */
export type RunKind = 'auto' | 'save_check'

/** App outcome, including execution failures and passes with Godot diagnostics. */
export type RunOutcome = RunVerdict | 'error' | 'pass_with_warnings'

export interface RunLogCounts {
  errors: number
  warnings: number
}

export interface RunError {
  /** First offending stderr line, trimmed, e.g. `res://actors/hero.gd:42 · Invalid get index`. */
  line: string
  /** Last frame reached before the stop, when known. */
  frame: number | null
}

/**
 * App-written sidecar for every headless run: `<game>/.workbench/runs/<item>/<runId>.meta.json`.
 * Exists even when the add-on wrote no RunResult (error). Not in git (runs/ is ignored).
 */
export interface RunMeta {
  version: 1
  runId: string
  item: string
  input: string | null
  kind: RunKind
  /** ISO start time. */
  at: string
  outcome: RunOutcome
  judgeFrame: number | null
  error: RunError | null
  /** Last 20 stderr lines, for 로그 보기. */
  log: string[]
  /** Absent from runs recorded before diagnostic counting. */
  logCounts?: RunLogCounts
  /** Runs made as a reproduction pair (save check, or R on a 재현 안 됨 input) share this id; otherwise null. */
  pairId: string | null
  /** Item fingerprint at run time. */
  fingerprint: string
  inputSha256?: string
  durationMs?: number
  codeSha256?: string
}

/** 새 항목: `created` once the scene files exist; `message` also when they exist but the editor did not open. */
export type NewItemResult = { ok: true; message: string | null } | { ok: false; message: string }

/** Why a gym action could not start Godot; the new-scene form offers 「Godot 실행 파일 고르기」 next to it (1-3). */
export const NO_GODOT = 'Godot 실행 파일을 찾을 수 없습니다. 설정에서 고릅니다.'

// ───────────────────────── View models: gym tab ─────────────────────────

/** Machine kind of a gym list status (for counts); the badge text is in GymListRow.badge. */
export type GymStatusKind =
  | 'map_changed'
  | 'not_reproduced'
  | 'error'
  | 'fail'
  | 'not_triggered'
  | 'pass'
  | 'pass_with_warnings'
  | 'good'
  | 'fix'
  | 'unchecked'

export interface GymListRow {
  name: string
  displayName: string
  kind: GymStatusKind
  badge: BadgeView
  /** One-line 12px reason under the name, e.g. `프레임 101 · velocity_y +160`, `저장한 입력 없음`. */
  sub: RichText
  inputs: { name: string; runId: string | null; badge: BadgeView | null; durationMs: number | null }[]
  /** The scene has judge code (자동 판정), whether or not it can run yet. */
  judged: boolean
  /** 모두 자동 확인 runs this scene: it has a judge and something to run (W66 A4-8, same rule as its own 자동 확인). */
  autoCheck: boolean
}

/** Shift+R state under the list header. */
export interface RunAllView {
  running: boolean
  done: number
  total: number
  /** Running: `모두 자동 확인 중 · 2 / 4`. Finished: `14:20 · 통과 2 · 실패 1 · 건너뜀 1`. */
  label: string
}

export interface GymListView {
  addonPresent: boolean
  items: GymListRow[]
  /** null until Shift+R ran in this app session. */
  runAll: RunAllView | null
}

/** Which single action is the white button right now. `save` = the first failing attempt row's 저장. */
export type GymPrimary = 'play' | 'run' | 'save' | 'open_editor' | null

/** Item page status line (one sentence + one primary action), sentences from gym-redesign new_flow/edge_states. */
export interface GymStatusLineView {
  badge: BadgeView | null
  /** e.g. `직접 해 보고, 실패한 시도를 저장합니다.` */
  sentence: string
  /** 13px gray second line, e.g. mono `coyote_time-1` + `을 창 없이 2번 돌려 2번 모두 실패했습니다.` */
  sub: RichText | null
  primary: GymPrimary
  /** Set when 직접 해 보기 is disabled: `창이 열려 있습니다`, `맵과 배치를 채우면 켜집니다`. */
  playDisabledReason: string | null
  /** Set when 자동 확인 R is disabled: `시도를 저장하면 켜집니다`, `판정 코드(judge)를 쓰면 켜집니다`, `확인하는 중입니다`. */
  runDisabledReason: string | null
}

/** Reproduction state of a saved input. UI: reproduced → 12px text 재현됨; checking → notyet badge 재현 확인 중; not_reproduced → attention badge 재현 안 됨. */
export type ReproState = 'unknown' | 'checking' | 'reproduced' | 'not_reproduced'

export interface SavedInputRow {
  name: string
  /** `14:02 시도 2 · 1.8초`. */
  meta: string
  repro: ReproState
  /** Badge for checking / not_reproduced; null otherwise. */
  reproBadge: BadgeView | null
  /** Latest result badge (통과/실패/조건 미발생/오류); null before any run. */
  result: BadgeView | null
  /** `프레임 101`; null when no judge frame. */
  resultDetail: string | null
  /** REVIEW `맵 바뀜` when the map changed after saving; null otherwise. */
  mapBadge: BadgeView | null
  /** Line under the row: `두 번 돌린 결과가 달랐습니다: 실패(프레임 101) / 통과(프레임 99)` or `저장한 뒤 맵이나 배치가 바뀌었습니다.` */
  note: string | null
  /** Run shown in the result card when this row is clicked. */
  latestRunId: string | null
}

export interface AttemptRow {
  n: number
  /** `1.8초`. */
  length: string
  /** Badge for failing attempts (`실패 1`); null otherwise. */
  judgeBadge: BadgeView | null
  /** Plain 12px text for the others (`통과 1`, `판정 없음`); null when judgeBadge is set. */
  judgeText: string | null
  /** Saved input name when already saved (`저장함 → coyote_time-1`). */
  savedAs: string | null
  /** This row's 저장 is the white button. */
  primary: boolean
}

export interface PlaySessionView {
  session: string
  /** `직접 해 본 시도 · 14:02 · 3개`. */
  title: string
  /** false → no 판정 column (item without judge code). */
  hasJudge: boolean
  attempts: AttemptRow[]
  judgment: { verdict: Verdict | null; memo: string }
}

export interface GraphValueRow {
  name: string
  /** One entry per frame, starting at frame 0. */
  points: (GymValue | null)[]
}

/** Everything the value graph needs. The renderer picks the visible frame window. */
export interface GraphView {
  frames: number
  values: GraphValueRow[]
  presses: InputPress[]
  /** Expectation window [whenFrame, whenFrame + within]; null → no band (not_triggered, no judge). */
  whenFrame: number | null
  within: number | null
  judgeFrame: number | null
  /** Error runs: draw up to this frame and write 멈춤. */
  stoppedAt: number | null
}

export interface GymResultView {
  runId: string
  badge: BadgeView
  /** Extra badges after the result badge, e.g. REVIEW `맵 바뀜`. */
  extraBadges: BadgeView[]
  /** `판정 프레임 101 (0부터)`; null when none. */
  judgeLabel: string | null
  /** Reason sentence (reasonSentence); for errors the mono error line. */
  reason: RichText
  /** Error only: `프레임 12에서 멈췄습니다.` */
  stoppedNote: string | null
  /** Header right side: mono `coyote_time-1` + ` · 14:05 저장할 때 확인`. */
  source: RichText
  /** `14:05 저장할 때 확인` (graph label). */
  runLabel: string
  /** Value names the reason sentence cites (graph lanes drawn tall). */
  cited: string[]
  /** 로그 보기 available for execution errors or logged diagnostics. */
  hasLog: boolean
  logCounts?: RunLogCounts
  graph: GraphView | null
  failure: GymFailure | null
  captureDisabled: string | null
}

export type GymHistoryKind = 'auto' | 'save_check' | 'play'

export interface GymHistoryRow {
  /** Stable key (runId or `play:<session>`). */
  id: string
  /** `14:20`. */
  time: string
  kind: GymHistoryKind
  /** 자동 확인 / 저장할 때 확인 / 직접 해 보기. */
  kindLabel: string
  /** e.g. mono `coyote_time-1`, or `시도 3개 · 1개 저장 · 떨어지고 5프레임 뒤…`. */
  detail: RichText
  badge: BadgeView | null
  /** Clickable rows (runs) show that run in the result card; play rows are null. */
  runId: string | null
}

export type GymConfigRowId = 'map' | 'placement' | 'input' | 'expect' | 'values' | 'judge'

/** One row of the 항목 구성 table (구성 / 내용 / 상태). */
export interface GymConfigRow {
  id: GymConfigRowId
  /** 맵 / 배치 / 입력 / 기대 결과 / 확인 값 / 판정 코드 (선택). */
  label: string
  content: RichText
  /** Value-name chips (확인 값 row). */
  chips: string[]
  /** 12px gray line under the content (value names mono). */
  note: RichText | null
  /** 있음 (done) / 비어 있음 (notyet); null → statusText. */
  status: BadgeView | null
  /** Plain 12px status such as `기본값`. */
  statusText: string | null
}

export interface GymConfigView {
  /** Expanded by default while the item has no history. */
  expanded: boolean
  /** Collapsed one-liner: `맵 ledge_small · 배치 hero.tscn → hero_start · 확인 값 3 · 판정 코드 있음`. */
  summary: RichText
  rows: GymConfigRow[]
}

export type GymActivity = 'play' | 'replay' | 'save_check' | 'auto' | 'run_all'

export interface GymRunningView {
  activity: GymActivity
  done: number
  total: number
  /** Result card header while running, e.g. `입력 1/1`. */
  label: string
}

/** Item page (Gym / Attempts / Result artboards are three states of this). */
export interface GymItemView {
  name: string
  displayName: string
  gameName: string
  /** Scene root `expect`; null when empty. */
  expect: string | null
  /** `gym/coyote_time.tscn` (for 파일 위치 열기 / Godot 에디터에서 장면 열기). */
  scenePath: string
  /** mono `gym/coyote_time.tscn` · 맵 mono `ledge_small` · 입력 직접 해 본 시도 / 입력 없음. */
  headerLine: RichText
  usesInput: boolean
  hasJudge: boolean
  statusLine: GymStatusLineView
  /** false for a new item whose map/placement is empty: input and result cards are hidden. */
  showCards: boolean
  savedInputs: SavedInputRow[]
  /** Latest play session; null when never played. */
  session: PlaySessionView | null
  /** The run in the result card: the requested runId, else the first saved input that does not pass, else the latest. */
  result: GymResultView | null
  history: GymHistoryRow[]
  config: GymConfigView
  running: GymRunningView | null
}

export interface RunAfter { runId: string; at: string; outcome: string; input: string | null }

export interface AttemptView {
  record: ExperimentFile['attempts'][number]
  input: AttemptInput | null
  agent: AgentStatus | null
  result: AttemptResult | null
  resultProblem: string | null
  /** Images the result draws that changed since (staging): the replay would not be the reviewed one. */
  changedFiles: string[]
  /** Real Godot runs of the target scene after the result (logic). */
  runsAfter: RunAfter[]
  wiringCheck?: WiringCheck | null
  wiringFiles?: { path: string; change: 'added' | 'changed' | 'deleted' }[]
  state: AttemptState
  /** Why 채택 is refused; null when allowed. */
  adoptBlock: string | null
  /**
   * Staging with a target skill: what 확정 merges the proposal against (values edited in the skill since stay); null
   * writes the proposal as it is (the skill file is untouched since the experiment was made, e.g. one set up in a lab).
   * Left out by views made elsewhere: the renderer then merges against proposalBase.
   */
  mergeBase?: PlayBundle | null
  dir: string
  commands: AgentCommands & { prompt: string }
}

export type GymEnableResult =
  | { ok: true; connection: GymPlayConnection; warning?: string }
  | { ok: false; stage: 'check' | 'files' | 'enable' | 'import'; problem: string; log?: string; edited?: never }
  | { ok: false; stage: 'files'; edited: string[]; token: string }

/** The first request's choice in experiment.json (start.wiring). */
export interface WiringStart {
  skill: string
  scene: string | null
}

export interface WiringRequest extends WiringStart {
  want: string
  /** Pick a default registered character when omitted. */
  target?: string | null
}

/** The frozen choices and file hashes for one attempt (input.json's wiring). */
export interface WiringInput extends WiringStart {
  target: string
  names: SkillNameTable['skills']
  files: FileRef[]
}

export interface WiringCheck {
  version: 1
  at: string
  scene: string | null
  sceneProblem: string | null
  runId: string | null
  passed: boolean
  detail: string
}

export interface LabList {
  entries: LabEntry[]
  problems: string[]
}

export interface ExperimentView { experiment: ExperimentFile; attempts: AttemptView[]; sceneDisplayName?: string | null }

export interface ExperimentRow {
  id: string
  name: string
  displayName?: string
  kind: ExperimentKind
  target: string
  archived: boolean
  state: ExperimentState
  attempts: number
  /** Attempt number of the adopted attempt. */
  adopted: number | null
  updatedAt: string
  problem: string | null
  /** The skill a staging experiment is about (스킬 한 장 finds its own); null for logic or when unreadable. */
  skill?: string | null
}

export interface NewExperiment {
  name: string
  kind: ExperimentKind
  targetLabel: string
  /** Logic: gym scene name. */
  scene: string | null
  staging: { bundle: PlayBundle; conditions: StagingConditions } | null
  importedFrom: { local: string; savedAt: string } | null
  bug?: { id: string; input: string | null }
  wiring?: WiringStart
}

export type ExperimentVerdict = { kind: 'adopt' } | { kind: 'reject'; reason: string } | { kind: 'clear' }

export interface GymProgressEvent {
  gameId: string
  addonStage?: 'files' | 'enable' | 'import'
  /** null for Shift+R as a whole. */
  item: string | null
  activity: GymActivity
  done: number
  total: number
  finished: boolean
}

export interface GymPlayEndedEvent {
  gameId: string
  item: string
  session: string
  attempts: number
}
