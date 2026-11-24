import type { BugMemoDraft, BugMemoEntry } from './bugMemos'
import type { SoundDetail, SoundFile, SoundImport } from './sounds'
import type { MapAssets } from './maker/map'
import type { MapOutput } from './maker/map'
import type { MaterialOutput } from './maker/material'
import type { TilesetOutput } from './maker/tileset'
import type { PropPlacement } from './maker/prop'
import type { AnimationRequest, AnimationResult, AnimationView } from './animation'
import type { AgentId, AgentModelsView, AgentRunLog, AgentRunView, AgentSettings, AgentSettingsView, AgentStartResult, AgentTarget, AutoRun } from './agents'
import type { TodoView } from './todo'
import type { CleanupResult, CleanupView } from './cleanup'
import type { FinishedMaterial } from './maker/tileset'
// Single source of truth for every type that crosses a process boundary.
// Sections: game-folder files, app config, view models (what the renderer renders), WorkbenchApi.
// Rule: the main process computes every status, badge, sentence and sub-line (src/shared/status.ts)
// and sends ready-to-render view models. The renderer only lays them out.
import type { CandidatePreview, CharacterSpecFile, CriteriaPatch, FixEdits, ItemSettings, PartMove, Outline, PoseFile, PresetFile, SpecByKind, SpecFile, SpecOptions } from './maker/files'
import type { ArtStyleId } from './maker/artStyles'
import type { AssetOverview } from './overview'
import type { CameraView, GameMakeFile, ReadyAssetKind } from './maker/kinds'
import type { MakeJob } from './maker/job'
import type { RequestSet } from './maker/requests'
import type { Problem } from './maker/result'
import type { EffectFile, SkillFile, PlayBundle } from './playAssets'
import type { EffectBakeInput, EffectBakeResult, EffectBakeStatus } from './effectBake'
import type { AgentStatus, AttemptInput, AttemptResult, AttemptState, ExperimentFile, ExperimentKind, ExperimentRequest, ExperimentState, Feedback, StagingConditions } from './experiments'
import type { SideSkeleton } from './maker/projection'
import type { BodyKind, Skeleton } from './maker/skeleton3d'
import type { AssetSetup, SpecStart } from './maker/spec'
import type { StepId } from './maker/steps'
import type { CombatView, FrameBox } from './combat'

// ───────────────────────── Game folder files (spec §2) ─────────────────────────

/** `<game>/.workbench/settings.json`, normalized: a missing field is `null`. */
export interface GameSettings {
  view?: CombatView
  /** Relative to the game folder, e.g. `assets/characters`. */
  characterDir: string | null
  /** Relative path to a GIMP `.gpl` palette, e.g. `palettes/pixel-knights-24.gpl`. */
  palette: string | null
  /** Older settings files may contain this field. Playback uses each motion’s FPS. */
  defaultFps?: number | null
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

/** One horizontal animation strip's own frame layout, never inherited from game settings. */
export interface SheetLayout {
  frameWidth: number | null
  frameHeight: number | null
  frameCount: number | null
  durations?: number[]
  hurtboxes?: FrameBox[]
  hurtboxProblem?: string
  loop?: boolean
  frameIntents?: FrameIntent[]
  keyPoses?: KeyPoseLayout
}

/** `<characterDir>/<asset>/asset.json`; each motion can have a different canvas and frame count. */
export interface AssetManifest {
  version: 1
  kind?: ReadyAssetKind
  displayName?: string
  /** Snapshot of the palette actually used in production, independent of game settings. */
  palette?: { file: string | null; colors: string[] }
  motions: Record<string, SheetLayout>
}

export type AssetPresentation =
  | { kind: 'material'; data: MaterialOutput }
  | { kind: 'tileset'; data: TilesetOutput }
  | { kind: 'map'; data: MapOutput }
  | { kind: 'prop'; data: PropPlacement }

/** Human verdict. UI: good → 좋음, fix → 수정 필요. */
export type Verdict = 'good' | 'fix'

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

/** One judgment of a gym play session (판단 (선택)), appended to `Judgments.gym[item]`. */
export interface GymJudgment {
  at: string
  session: string
  verdict: Verdict | null
  memo: string
}

/** `<game>/.workbench/judgments.json`. */
export interface Judgments {
  version: 1
  assets: Record<string, AssetJudgment>
  /** Remembered FPS per `<char>/<motion>`. */
  fps: Record<string, number>
  gym: Record<string, GymJudgment[]>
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
}

/** Why the app started a headless run. UI: auto → 자동 확인, save_check → 저장할 때 확인. */
export type RunKind = 'auto' | 'save_check'

/** Final outcome of a headless run as the app sees it: the add-on verdict, or `error` (spec §4 Errors). */
export type RunOutcome = RunVerdict | 'error'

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
  /** Runs made as a reproduction pair (save check, or R on a 재현 안 됨 input) share this id; otherwise null. */
  pairId: string | null
  /** Item fingerprint at run time. */
  fingerprint: string
  inputSha256?: string
}

// ───────────────────────── App config (userData/config.json) ─────────────────────────

/** Top menu: 할 일 · 에셋 · 스킬·이펙트 · 로직 검사 (2026-11-14). */
export type TabId = 'todo' | 'assets' | 'skills' | 'logic' | 'cleanup'

/** A saved tab, including `gym` from before the menu split (read as 로직 검사, where the Gym used to open). */
export type SavedTab = TabId | 'gym'
export const readTab = (tab: SavedTab | undefined | null): TabId => (tab === 'gym' ? 'logic' : tab === 'assets' || tab === 'skills' || tab === 'logic' || tab === 'todo' || tab === 'cleanup' ? tab : 'todo')

export interface GameEntry {
  id: string
  /** Absolute game folder (contains project.godot). */
  path: string
  /** `config/name` from project.godot, else folder name. */
  name: string
  /** Per-game Godot override; null → AppConfig.godotPath. */
  godotPath: string | null
}

/** Where the user was: game → tab → item (plan §2). */
export interface LastLocation {
  gameId: string | null
  tab: SavedTab
  /** Character name on the assets tab, gym item name on the logic tab. */
  item: string | null
}

export interface AppConfig {
  games: GameEntry[]
  godotPath: string | null
  last: LastLocation
  /** Agent runner: default agent and CLI paths (missing in older configs → defaults). */
  agents?: AgentSettings
}

// ───────────────────────── View models: shared bits ─────────────────────────

/** Badge brightness tier (design-spec): attention = white fill, review = bright outline, done = dark fill, notyet = dashed. */
/** attention = 내 차례 (white fill), review = 작업 중 (outline), stopped = 멈춤·실패 (bright dashed), done, notyet = 대기 (dim dashed). */
export type BadgeTier = 'attention' | 'review' | 'stopped' | 'done' | 'notyet'

export interface BadgeView {
  text: string
  tier: BadgeTier
  /** 12px gray text right after the badge, e.g. `(자동: 실패)`. */
  note?: string
}

/** A run of text; `mono` parts (value names, paths, input names) render in the monospace stack. */
export interface TextPart {
  text: string
  mono?: boolean
}

export type RichText = TextPart[]

/** Result of an action that can fail with a sentence to show the user. */
export type ActionResult = { ok: true } | { ok: false; message: string }

/** 새 항목: `created` once the scene files exist; `message` also when they exist but the editor did not open. */
export type NewItemResult = { created: true; message: string | null } | { created: false; message: string }

// ───────────────────────── View models: app shell ─────────────────────────

/** addGame: null = the dialog was cancelled. */
export type AddGameResult = { game: GameView } | { problem: string } | null

export interface GameView {
  id: string
  name: string
  path: string
  pathExists: boolean
  /** Sidebar count chip (남은 일); 0 → no chip. */
  attention: number
  /** `addons/gym/plugin.cfg` exists and project.godot has the `Gym` autoload. */
  addonPresent: boolean
  /** VERSION from the game's copy of addons/gym/gym.gd; null when absent. */
  addonVersion: string | null
}

export interface AppStateView {
  games: GameView[]
  /** Global Godot path. */
  godotPath: string | null
  godotPathExists: boolean
  last: LastLocation
}

/** Game settings dialog (Settings artboard). */
export interface SettingsView {
  gameId: string
  name: string
  path: string
  /** Effective Godot path for this game (override, else global). */
  godotPath: string | null
  godotPathExists: boolean
  addonVersion: string | null
  settings: GameSettings
  /** Colors from the same baseline file used by the asset checks. */
  paletteSwatches: string[]
  paletteIssue: string | null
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
  /** `data:image/png;base64,...` of the whole sheet (frames laid out horizontally). */
  image: string
  sheetWidth: number
  sheetHeight: number
  frameWidth: number
  frameHeight: number
  frameCount: number
}

export interface CharacterRow {
  displayName?: string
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
  /** Some motion of the game has a `<motion>_n.png`. false → no 노멀맵 column, light card or L hint. */
  normalMaps: boolean
}

export interface MotionView {
  name: string
  /** Relative to the game folder, e.g. `assets/characters/knight/walk.png`. */
  file: string
  sheet: SpriteSheet
  expectedFrames: number | null
  /** Motion table 프레임 cell: `8 / 8`, `5 / 6`, or `8` without an expected count. */
  framesLabel: string
  /** Remembered FPS, else 12. */
  fps: number
  durations?: number[]
  hurtboxes?: FrameBox[]
  hurtboxProblem?: string
  loop?: boolean
  frameIntents?: FrameIntent[]
  keyPoses?: KeyPoseLayout & { image: string }
  checks: AutoCheck[]
  /** 자동 검사 cell: 통과 / 실패 n / 기준 없음. */
  autoBadge: BadgeView
  /** Colors used, sorted by count desc. */
  colors: ColorUse[]
  offPalette: OffPaletteColor[]
  /** All off-palette pixels (union of offPalette[].positions) for highlighting. */
  offPixels: PixelPos[]
  /** `팔레트 밖 2색 · 3픽셀`, or null when none / no palette. */
  offSummary: string | null
  /** Comparison only; these differences do not fail production validation. */
  gamePaletteDifference?: { colors: number; pixels: number }
  /** null without a `<motion>_n.png`. `normal` is its data URL, filled by getCharacter only (empty elsewhere). */
  light: { normal: string; normalFile: string } | null
  /** Pixels to outline when the 노멀맵 row fails or says 다시 확인 (like offPixels). */
  normalIssuePixels: PixelPos[]
  /** No `_n.png` for this motion while the game has normal maps: `attack_n.png가 없습니다.`; null otherwise. */
  noNormalNote: string | null
}

export interface CharacterView {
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
  badge: BadgeView
  /** The body of its part rig (06-parts/rig.json), which picks 애니메이션 만들기's fitting motion style; null without one. */
  body?: 'biped' | 'quadruped' | 'custom' | null
}

// ───────────────────────── View models: gym tab ─────────────────────────

/** Machine kind of a gym list status (for counts); the badge text is in GymListRow.badge. */
export type GymStatusKind =
  | 'map_changed'
  | 'not_reproduced'
  | 'error'
  | 'fail'
  | 'not_triggered'
  | 'pass'
  | 'good'
  | 'fix'
  | 'unchecked'

export interface GymListRow {
  name: string
  kind: GymStatusKind
  badge: BadgeView
  /** One-line 12px reason under the name, e.g. `프레임 101 · velocity_y +160`, `저장한 입력 없음`. */
  sub: RichText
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
  /** `판정 프레임 101`; null when none. */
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
  /** 로그 보기 available (error runs). */
  hasLog: boolean
  graph: GraphView | null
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

// ───────────────────────── Effect / skill assets and Gym experiments ─────────────────────────

export interface EffectEntry {
  id: string
  /** `assets/effects/<id>`. */
  dir: string
  effect: EffectFile | null
  /** Why the file cannot be used (unreadable JSON, out-of-range value, sheet size); shown, never auto-fixed. */
  problem: string | null
  sheetImage: string | null
  /** `assets/effects/<id>/sheet.aseprite` when such a source exists. */
  aseprite: string | null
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
}

export interface PlayAssetList { effects: EffectEntry[]; skills: SkillEntry[]; sounds?: import('./sounds').SoundEntry[] }
export type PlaySaveResult = { ok: true; id: string; message?: string; autoRun?: AutoRun } | { ok: false; message: string }
export type SheetImport = { ok: true; width: number; height: number; image: string } | { ok: false; message: string }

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
  commands: { codex: string; claude: string; prompt: string }
}

export interface ExperimentView { experiment: ExperimentFile; attempts: AttemptView[] }

export interface ExperimentRow {
  id: string
  name: string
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
}

export type ExperimentVerdict = { kind: 'adopt' } | { kind: 'reject'; reason: string } | { kind: 'clear' }

// ───────────────────────── Workbench MCP: app control and the in-app guide ─────────────────────────

export type StageShow = 'result' | 'input' | 'attempt'

/** Which experiment attempt (and which bundle of it) a Gym stage shows. */
export interface StageTarget {
  gameId: string
  experimentId: string
  attemptId: string
  /** result = this attempt's result, input = its start bundle, attempt = compareAttempt's result. */
  show: StageShow
  compareAttempt: string | null
}

export type CaptureMoment = 'start' | 'before-contact' | 'contact' | 'after-hitstop' | 'end'

/** The stage as actually drawn: time line position, phase, effects and the frame's intent. */
export interface StageState {
  target: StageTarget
  /** e.g. `시도 2 결과`, `시작 입력`. */
  showing: string
  playing: boolean
  loop: boolean
  speed: number
  timeMs: number
  totalMs: number
  /** 1-based, as the app shows (애니 n). */
  animFrame: number
  frames: number
  phase: string
  frozen: boolean
  intent: string | null
  next: string | null
  /** Effects and staging active at timeMs. */
  events: string[]
  scene: 'hit' | 'miss'
}

export interface StageTimeline {
  contactMs: number
  hitstopMs: number
  totalMs: number
  frames: { animFrame: number; startMs: number; endMs: number; phase: string; intent: string | null }[]
  effects: { name: string; effect: string; at: string; when: string; attach: string; startMs: number; endMs: number }[]
}

export interface ScreenState {
  tab: TabId | null
  gameId: string | null
  gymMode: 'experiments' | 'effects' | 'combat' | 'logic' | null
  /** The experiment stage on screen (null when none is shown). */
  stage: StageTarget | null
  /** Edits the user has not saved; the app refuses to change screens over them. */
  unsaved: string[]
  /** Title of an open dialog (사용자 가이드, 게임 설정, 에셋 이름 변경 …). Only the guide is ever closed for an attempt. */
  modal: string | null
}

export type AppControlCommand =
  | { kind: 'state' }
  | { kind: 'open'; target: StageTarget }
  | { kind: 'playback'; action: 'play' | 'pause' | null; loop: boolean | null; speed: number | null; timeMs: number | null; animFrame: number | null }
  | { kind: 'capture'; target: StageTarget; timeMs: number | null; animFrame: number | null; moment: CaptureMoment | null; area: 'stage' | 'window' }

export type AppControlReply =
  | { ok: true; screen: ScreenState; stage: StageState | null; timeline: StageTimeline | null; png: string | null }
  | { ok: false; code: string; message: string; hint?: string }

export interface AppControlRequest {
  id: string
  command: AppControlCommand
}

/** What the guide shows about the bridge; never the token. */
export interface McpInfo {
  bridge: { state: 'starting' | 'listening' | 'failed'; startedAt: string | null; problem: string | null }
  discoveryFile: string
  userData: string
  appDir: string
  server: { script: string; built: boolean }
  /** Last call that reached this app (a tool call proves a client is connected; nothing else does). */
  lastCall: { at: string; tool: string; ok: boolean } | null
  calls: number
  commands: { claude: string; codex: string; claudeCheck: string; codexCheck: string; build: string; start: string }
}

// ───────────────────────── View models: asset maker (새 에셋, art/make/<char>/) ─────────────────────────
// Domain types (spec, skeleton, job, requests) come from shared/maker; the renderer also calls the skeleton3d edits,
// projectSide, referencePixels and buildRequests directly for live previews. Everything that touches files goes over IPC.

/** A maker action: ok, or problems with the field to mark and a Korean sentence to show. */
/**
 * `autoRun`: what happened after the decision (자동 이어서 실행); `register`: the last confirm also put the asset in the
 * game (확정하고 게임에 넣기), or why it could not.
 */
export type MakerActionResult = { ok: true; autoRun?: AutoRun; register?: ActionResult } | { ok: false; problems: Problem[] }

export type MakeListState = 'draft' | 'active' | 'review' | 'attention' | 'ready'

export type MakerViewOf<K extends ReadyAssetKind> = Omit<MakerView, 'spec'> & { spec: SpecByKind[K] }

/** The detail pane for an asset being made: 종류별 설정 → 기준 → 요청 → 제작. Re-read on a `maker` change event. */
export interface MakerView {
  canOpenAseprite?: boolean
  char: string
  displayName?: string
  /** Relative to the game folder, e.g. `art/make/goblin_sword` (for 파일 위치 열기). */
  dir: string
  /** The 3D skeleton is spec.skeleton. */
  spec: SpecFile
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
  runCommands: { claude: string; codex: string; prompt?: string }
  /** status.json + decisions.json merged: step states, outputs, checks, waiting decisions, can* flags, hint. */
  job: MakeJob
  /** A file the app could not read, e.g. `status.json: 이 앱보다 새 형식입니다. …`; null when all read. Buttons are off when set. */
  fileProblem: string | null
  /**
   * 디자인 후보's dry runs of 02 (`<candidate>.preview.json`, written by the agent before it stops for the pick), by
   * candidate path as in job.steps[…].candidates; null when the file is missing or unreadable.
   */
  previews: Record<string, CandidatePreview | null>
  /**
   * The diagnosis text of each step whose status names one (status.json `diagnosis`, normally a failed 02), by step id.
   * The step's `cause` is on job.steps; stages.ts failureRoute gives the redo target and the words for it.
   */
  diagnoses: Partial<Record<StepId, MakerDiagnosis>>
  /** 픽셀 그림 확정 (04-touch): what to put side by side and check; null before 04 has a result or for kinds without 04. */
  touchReview: TouchReview | null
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

/**
 * 픽셀 그림 확정's comparison: pictures as paths relative to the asset folder (read with makerImage), each null when the
 * file is not there.
 */
export interface TouchReview {
  /** The picked design: its `.main.png` body when the sheet has one, else the picked file. */
  design: string | null
  /** 02's conversion, `02-pixel/pixel.png`. */
  pixel: string | null
  /** The touched picture, `04-touch/base.png`. */
  base: string | null
  /** `04-touch/review/base-*.png` (1×/4×, light/dark backgrounds), sorted. */
  comparisons: string[]
  /** Cells changed by hand (`04-touch/patches.json`): how many, and each reason with its count, in first-seen order. */
  patches: { count: number; reasons: { reason: string; count: number }[] }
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

/** A saved skeleton card (내 뼈대). */
export interface PresetView {
  name: string
  label: string
  body: BodyKind
  /** The whole 3D skeleton; a new character copies it. */
  skeleton: Skeleton
  /** validateSkeleton's broken problems; the card cannot be picked while not empty. */
  problems: Problem[]
}

export interface MakerRequestsView {
  requests: RequestSet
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
  palette: { file: string | null; colors: string[] } | null
  artStyle: ArtStyleId | null
  outline: Outline
  from: { kind: 'make'; title: string } | { kind: 'game' } | null
  view: CameraView
  tileSize: number
}
/** 파일 고르기: the file the spec will name (relative to the game folder), its colours, and whether it was copied in. */
export type PalettePickResult = { ok: true; file: string; colors: string[]; copied: boolean } | { ok: false; message: string }

// ───────────────────────── Events (main → renderer) ─────────────────────────

export type ChangeScope = 'games' | 'assets' | 'gym' | 'settings' | 'maker' | 'effects'

export interface ChangedEvent {
  /** null for app-wide changes (scope `games`). */
  gameId: string | null
  scope: ChangeScope
}

export interface GymProgressEvent {
  gameId: string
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

// ───────────────────────── WorkbenchApi (window.wb) ─────────────────────────

export interface WorkbenchApi {
  // App shell
  getState(): Promise<AppStateView>
  /** Folder dialog; the added game, a problem to show (`Godot 게임 폴더가 아닙니다 (project.godot 없음).`), or null when cancelled. */
  addGame(): Promise<AddGameResult>
  removeGame(gameId: string): Promise<void>
  setLast(last: LastLocation): Promise<void>
  /** File dialog for the Godot executable. gameId null → global path; else per-game override. Returns the chosen path or null. */
  pickGodotPath(gameId: string | null): Promise<string | null>
  /** Typed path from the settings dialog; null clears (per-game) or unsets (global). */
  setGodotPath(gameId: string | null, path: string | null): Promise<void>
  /** Folder dialog to point an existing game at another folder (설정 › 폴더 고르기). */
  pickGamePath(gameId: string): Promise<GameView | null>

  // Settings
  getSettings(gameId: string): Promise<SettingsView>
  saveSettings(gameId: string, settings: GameSettings): Promise<void>

  // Leaving the app
  /** `godot --path <game> -e [resPath]`. */
  openGodotEditor(gameId: string, resPath?: string): Promise<ActionResult>
  /** Reveal a path relative to the game folder in Finder. */
  revealInFinder(gameId: string, relPath: string): Promise<void>
  openAssetInAseprite(gameId: string, name: string, source: 'maker' | 'registered', motion?: string): Promise<ActionResult>
  /** Reveal the add-on folder bundled with the app (gym 애드온이 없는 게임). */
  revealAddon(): Promise<void>

  // Assets
  listCharacters(gameId: string): Promise<CharacterListView>
  getCharacter(gameId: string, character: string): Promise<CharacterView | null>
  setFps(gameId: string, character: string, motion: string, fps: number): Promise<void>
  animationList(gameId: string, asset: string): Promise<AnimationView[]>
  /** 에셋 목록: made assets by 할 일's rules and the assets in the game; no pictures. */
  assetOverview(gameId: string): Promise<AssetOverview>
  /** One card picture (64 px at most), or null. */
  assetThumb(gameId: string, source: 'make' | 'registered', name: string): Promise<SpriteSheet | null>
  /** One request (할 일): another request's unreadable files do not hide it. */
  animationGet(gameId: string, asset: string, id: string): Promise<AnimationView>
  animationCreate(gameId: string, asset: string, request: AnimationRequest): Promise<AnimationResult>
  animationRetry(gameId: string, asset: string, id: string, reason: string): Promise<AnimationResult>
  animationPublish(gameId: string, asset: string, id: string): Promise<AnimationResult>
  animationOpen(gameId: string, asset: string, id: string): Promise<ActionResult>
  /** One request's folder to the trash (2026-11-18); refused while an agent works on it or waits to. */
  animationDelete(gameId: string, asset: string, id: string): Promise<ActionResult>
  /** 정리 (2026-11-24): folders the agents' work left that nothing reads again. */
  cleanupList(gameId: string): Promise<CleanupView>
  /** The chosen 정리 items to the trash; only ones a fresh scan still lists. */
  cleanupTrash(gameId: string, ids: string[]): Promise<CleanupResult>

  // Gym
  listGymItems(gameId: string): Promise<GymListView>
  /** runId selects which run the result card shows (saved input row / history row click). */
  getGymItem(gameId: string, item: string, runId?: string | null): Promise<GymItemView | null>
  /** Opens the windowed play session; resolves once Godot started. onGymPlayEnded fires when it closes. */
  gymPlay(gameId: string, item: string): Promise<ActionResult>
  /** Saves an attempt as gym/inputs/<item>-<n>.json, then runs it headless twice (저장할 때 확인). Resolves when both runs finished. */
  gymSaveAttempt(gameId: string, item: string, session: string, attempt: number): Promise<ActionResult>
  /** R: runs every saved input (or one no-input run). Resolves when finished. */
  gymArenaPlay(gameId: string, input: import('./combat').CombatRunInput): Promise<import('./arena').ArenaPlayResult>
  gymCombatRun(gameId: string, input: import('./combat').CombatRunInput): Promise<import('./combat').CombatRunResult>
  /** S2: replaces motions.<motion>.hurtboxes in a registered character's asset.json (main/assets/hurtboxes.ts). */
  saveHurtboxes(gameId: string, character: string, motion: string, hurtboxes: FrameBox[]): Promise<ActionResult>
  /** G1: writes assets/skills/<skillId>/checks.json (main/gym/checks.ts). The file is validated in main, so the renderer passes it as unknown. */
  saveSkillChecks(gameId: string, skillId: string, checks: unknown): Promise<ActionResult>
  /** G1: reads the cases a run would use (saved checks.json or the default placement) without running Godot. */
  gymCombatPrepare(gameId: string, input: import('./combat').CombatRunInput): Promise<import('./combat').CombatPrepareResult>
  /** G1: cancels the running gymCombatRun with this request id. */
  gymCombatCancel(gameId: string, requestId: string): Promise<ActionResult>
  gymRun(gameId: string, item: string): Promise<ActionResult>
  /** Shift+R: every item with R enabled, sequentially. Resolves when finished or cancelled. */
  gymRunAll(gameId: string): Promise<ActionResult>
  gymBugList(gameId: string): Promise<BugMemoEntry[]>
  gymBugSave(gameId: string, memo: BugMemoDraft): Promise<PlaySaveResult>
  gymBugRequestFix(gameId: string, id: string, request: ExperimentRequest): Promise<PlaySaveResult & { experiment?: string }>
  gymRunFixedBugs(gameId: string): Promise<ActionResult>
  gymCancelRunAll(gameId: string): Promise<void>
  /** Windowed replay of a saved input with the current code. */
  gymReplay(gameId: string, item: string, inputName: string): Promise<ActionResult>
  /** G3: one input record of a gym item as a frame × button table. Result types live in shared/gymInput.ts. */
  getGymInput(gameId: string, item: string, name: string): Promise<import('./gymInput').GymInputResult>
  /** G3: saves presses up to `frame` as a new record; the source record stays. `sourceHash` guards against a changed source. */
  gymForkInput(gameId: string, item: string, name: string, frame: number, presses: InputPress[], sourceHash: string): Promise<import('./gymInput').GymForkResult>
  /** G3: runs the edited presses headless in Godot and returns the judgment and graphs. */
  gymRunInput(gameId: string, item: string, name: string, presses: InputPress[], sourceHash: string): Promise<import('./gymInput').GymInputRunResult>
  /** G3: opens Godot after fast-forwarding the edited presses to `frame`. */
  gymReplayInput(gameId: string, item: string, name: string, frame: number, presses: InputPress[], sourceHash: string): Promise<ActionResult>
  /** G5: the 4-step 게임과 연결 state of a game (types in shared/gymPlayConnection.ts). */
  gymPlayConnection(gameId: string): Promise<import('./gymPlayConnection').GymPlayConnection>
  /** G5: runs one 게임과 연결 step (install addon, pick the game's combat scene, ...). */
  gymPlayConnect(gameId: string, action: import('./gymPlayConnection').GymPlayConnectionAction): Promise<import('./gymPlayConnection').GymPlayConnectionResult>
  /** A3: the latest agent case report for a skill (에이전트가 찾은 배치). Types in shared/gymAgent.ts. */
  gymSkillAgentReport(gameId: string, skillId: string): Promise<import('./gymAgent').SkillAgentReport | null>
  /** A4: the latest agent play report for a logic-check item (에이전트 보고). */
  gymLogicAgentReport(gameId: string, item: string): Promise<import('./gymAgent').LogicAgentReport | null>
  /** A4: saves a 말로 조건 쓰기 request file only; unlike saveExperimentRequest it starts no agent run. */
  gymSaveConditionRequest(gameId: string, item: string, want: string): Promise<ActionResult>
  /** A1: the rig parts a skill's attack boxes can be proposed from (types in shared/skillAgentTools.ts). */
  gymSkillBoxParts(gameId: string, skill: import('./playAssets').SkillFile): Promise<import('./skillAgentTools').SkillBoxPartsResult>
  /** A1: per-frame attack/hurt box proposal from the part rig; never writes the skill file. */
  gymProposeSkillBoxes(gameId: string, input: import('./skillAgentTools').SkillBoxProposalInput): Promise<import('./skillAgentTools').SkillBoxProposalResult>
  /** A2: the latest 그림으로 읽은 공격 report of a skill. */
  gymSkillLook(gameId: string, skillId: string): Promise<import('./skillAgentTools').SkillLookReport | null>
  /** A2: asks a model that does not know the plan to read captures of the skill. */
  gymReadSkillLook(gameId: string, input: import('./skillAgentTools').SkillLookInput): Promise<import('./skillAgentTools').SkillLookResult>
  /** Moves gym/inputs/<inputName>.json to the OS trash. */
  gymDeleteInput(gameId: string, item: string, inputName: string): Promise<void>
  setGymJudgment(gameId: string, item: string, session: string, verdict: Verdict | null, memo: string): Promise<void>
  /** Creates gym/<name>.tscn + .gd from templates and opens the scene in the Godot editor. Fails with `이미 있는 이름입니다.` */
  gymNewItem(gameId: string, name: string): Promise<NewItemResult>
  /** Last 20 stderr lines of a run (로그 보기). */
  gymLog(gameId: string, item: string, runId: string): Promise<string[]>

  // Character maker (새 캐릭터). Characters live in <game>/art/make/<char>/; the agent writes status.json and the step folders.
  /** The 만드는 중 group, sorted by name. */
  makerMapAssets(gameId: string): Promise<MapAssets>
  makerMaterials(gameId: string): Promise<FinishedMaterial[]>
  /** readProgress included (mergeJob); null when the character folder has no readable spec.json. */
  makerGet(gameId: string, char: string): Promise<MakerView | null>
  /**
   * newSpec → spec.json. Fails with `이미 있는 이름입니다.` or a name / template / preset problem. `options`: 부위로 움직일
   * 캐릭터 (characters; the new-asset default is false) and 그림체 참고, as makerSaveOptions checks them.
   */
  makerCreate(gameId: string, char: string, start: SpecStart, options?: SpecOptions): Promise<MakerActionResult>
  /** Display name only; production identifiers and saved request fingerprints stay stable. */
  makerRename(gameId: string, char: string, name: string): Promise<MakerActionResult>
  /** Moves art/make/<char>, including its requests and generated images, to the OS trash. */
  makerDelete(gameId: string, char: string): Promise<MakerActionResult>
  makerRegister(gameId: string, char: string): Promise<ActionResult>
  /** 게임에 넣기 again after a last confirm that was recorded but not put in the game (status.py prepare, then register). */
  makerFinish(gameId: string, char: string): Promise<MakerActionResult>
  /** Kind-specific setup through one channel. Refused once the agent started. */
  makerSaveSetup(gameId: string, char: string, setup: AssetSetup): Promise<MakerActionResult>
  /** The whole 3D skeleton: parse + validateSkeleton (broken) again, replaceSkeleton → spec.json. Refused once the agent started. */
  makerSaveSkeleton(gameId: string, char: string, skeleton: Skeleton): Promise<MakerActionResult>
  /**
   * 뼈대 고치기 after the start: the new skeleton → spec.json, skeleton.json, skeleton-ref.png and requests again, then a
   * redo of the design that carries the new spec.json's hash. Refused while an agent works on the asset or a decision waits.
   */
  makerChangeSkeleton(gameId: string, char: string, skeleton: Skeleton, reason: string): Promise<MakerActionResult>
  makerSaveItem(gameId: string, char: string, item: ItemSettings): Promise<MakerActionResult>
  /** The changed 기준 fields over the spec.json read in the same call, then setCriteria. Refused once the agent started. */
  makerSaveCriteria(gameId: string, char: string, patch: CriteriaPatch): Promise<MakerActionResult>
  /**
   * spec.json's parts (characters only) and styleRef; a field left out keeps its value, styleRef null clears it. styleRef
   * must be one of makerStyleRefs. Refused once the agent started; a change makes a saved request stale like 기준 does.
   */
  makerSaveOptions(gameId: string, char: string, options: SpecOptions): Promise<MakerActionResult>
  /** 그림체 참고 choices: this game's registered assets with a confirmed picture, sorted by name. */
  makerStyleRefs(gameId: string): Promise<StyleRefOption[]>
  /** Request markdown from the saved spec, nothing written; null when the character does not exist. */
  makerPreviewRequests(gameId: string, char: string): Promise<MakerRequestsView | null>
  /**
   * 요청 저장: skeleton.json, skeleton-ref.png, style-ref.png (removed when there is no styleRef), requests/*.md,
   * requests/manifest.json. Refused while sendProblems is not empty.
   */
  makerSend(gameId: string, char: string): Promise<MakerActionResult>
  /** confirmGate → decisions.json. */
  makerConfirm(gameId: string, char: string, step: StepId, reason?: string): Promise<MakerActionResult>
  /** requestRedo → decisions.json. */
  makerRedo(gameId: string, char: string, step: StepId, reason: string): Promise<MakerActionResult>
  /** Joint moves or painted cells → append-only decisions.json. */
  makerFix(gameId: string, char: string, step: StepId, edits: FixEdits, reason: string): Promise<MakerActionResult>
  /** 부위 고치기: saves the cells handed to other parts as a 06 fix and applies it at once with the repository's tools. */
  makerApplyPartMoves(gameId: string, char: string, moves: PartMove[]): Promise<MakerActionResult>
  /** pickCandidate → decisions.json. choice is a candidate path relative to the character folder. */
  makerPick(gameId: string, char: string, step: StepId, choice: string): Promise<MakerActionResult>
  /** art/make/_presets/*.json, sorted by name. */
  makerPresets(gameId: string): Promise<PresetView[]>
  /** 뼈대로 저장 (the whole 3D skeleton) → art/make/_presets/<name>.json. */
  makerSavePreset(gameId: string, preset: Omit<PresetFile, 'version'>): Promise<MakerActionResult>
  /** art/make/_game.json: the game's view (side when missing). */
  makerGameSettings(gameId: string): Promise<GameMakeFile>
  /** 새 에셋's starting 그림체와 색 and the game's view and tile size. */
  makerDefaults(gameId: string): Promise<NewAssetDefaults>
  /** 이 게임의 시점 → art/make/_game.json. */
  makerSaveGameSettings(gameId: string, view: CameraView, tileSize?: number): Promise<MakerActionResult>
  /** art/make/_presets/poses/*.json (내 자세), sorted by label. */
  makerPoses(gameId: string): Promise<PoseFile[]>
  /** 내 자세로 저장 → art/make/_presets/poses/pose_<hash of the label>.json (the same label replaces it). */
  makerSavePose(gameId: string, pose: Omit<PoseFile, 'version' | 'name'>): Promise<MakerActionResult>
  /** A file under art/make/<char>/ (step output, skeleton-ref.png) as a data URL; null when missing. */
  makerImage(gameId: string, char: string, relPath: string): Promise<string | null>
  /** A path-checked .json inside this character folder; the caller validates its shape. */
  makerJson(gameId: string, char: string, relPath: string): Promise<unknown>
  /** A .gpl (a row named `transparent` skipped) or a text file of #rrggbb, relative to the game folder; never outside it. */
  makerReadPalette(gameId: string, file: string): Promise<PaletteReadResult>
  /** 팔레트 파일 고르기: an open dialog (.gpl, .hex, .txt) from <game>/palettes/; null when cancelled (importPaletteFile). */
  makerPickPalette(gameId: string): Promise<PalettePickResult | null>

  // Effect / skill assets (assets/effects, assets/skills)
  listPlayAssets(gameId: string): Promise<PlayAssetList>
  importSound(gameId: string): Promise<SoundImport>
  getSound(gameId: string, id: string): Promise<SoundDetail>
  saveSound(gameId: string, sound: SoundFile): Promise<PlaySaveResult>
  /** New ID from the style; the draft's id is ignored. */
  createEffect(gameId: string, draft: EffectFile): Promise<PlaySaveResult>
  /** `useImported` moves the sheet picked by importEffectSheet into place (checked against the frame fields first). */
  saveEffect(gameId: string, effect: EffectFile, useImported: boolean): Promise<PlaySaveResult>
  effectBakeStatus(gameId: string, input: EffectBakeInput): Promise<EffectBakeStatus>
  bakeEffect(gameId: string, input: EffectBakeInput): Promise<EffectBakeResult>
  /** PNG open dialog; copies the file as the effect's pending sheet. null when cancelled. */
  importEffectSheet(gameId: string, id: string): Promise<SheetImport | null>
  duplicateEffect(gameId: string, id: string): Promise<PlaySaveResult>
  /** Refused while a skill references it. */
  deleteEffect(gameId: string, id: string): Promise<PlaySaveResult>
  openEffectAseprite(gameId: string, id: string): Promise<ActionResult>
  createSkill(gameId: string, draft: SkillFile): Promise<PlaySaveResult>
  saveSkill(gameId: string, skill: SkillFile): Promise<PlaySaveResult>
  deleteSkill(gameId: string, id: string): Promise<PlaySaveResult>

  // Gym experiments (gym/experiments)
  listExperiments(gameId: string): Promise<ExperimentRow[]>
  getExperiment(gameId: string, id: string): Promise<ExperimentView>
  createExperiment(gameId: string, draft: NewExperiment): Promise<PlaySaveResult>
  /** Saves a request as a new attempt; never runs an agent or Godot. `from` revises that attempt. */
  saveExperimentRequest(gameId: string, id: string, request: ExperimentRequest, from: string | null): Promise<PlaySaveResult>
  addExperimentFeedback(gameId: string, id: string, attempt: string, item: Omit<Feedback, 'id' | 'at'>): Promise<PlaySaveResult>
  setExperimentVerdict(gameId: string, id: string, attempt: string, verdict: ExperimentVerdict): Promise<PlaySaveResult>
  updateExperiment(gameId: string, id: string, patch: { name?: string; archived?: boolean }): Promise<PlaySaveResult>
  duplicateExperiment(gameId: string, id: string): Promise<PlaySaveResult>
  /** Writes the attempt's proposed skill to the target skill or a new skill (`name`); never changes shared effects. */
  applyExperimentAttempt(gameId: string, id: string, attempt: string, mode: 'skill' | 'new', name: string): Promise<PlaySaveResult>

  // Agent runner: the user's installed claude / codex CLI as a child process (shared/agents.ts)
  /** Starts the agent on one target; refused while that target already runs, or with why the CLI cannot start. */
  agentRunStart(target: AgentTarget, agent: AgentId): Promise<AgentStartResult>
  /** SIGTERM to the agent's process group, SIGKILL after 5 s; resolves once it is gone. */
  agentRunStop(target: AgentTarget): Promise<ActionResult>
  /** The running or the last run of the target, also from before a restart; null when it never ran. */
  agentRunGet(target: AgentTarget): Promise<AgentRunView | null>
  /** Activity lines of that run (작업 기록 보기) and its raw output file. */
  agentRunLog(target: AgentTarget): Promise<AgentRunLog | null>
  /** Being started (no process yet) or in the 대기 line; null otherwise. 삭제 is refused in both, as while running. */
  agentWaiting(target: AgentTarget): Promise<'starting' | 'queued' | null>
  /** 할 일 of one game: decisions waiting, agents working, things that stopped. */
  todoList(gameId: string): Promise<TodoView>
  /** Default agent, CLI paths, and where each CLI was found (or why not). */
  getTeamRoster(): Promise<import('./agents').TeamRoster | null>
  sendToTeam(team: string, member: string, prompt: string): Promise<ActionResult>
  getAgentUsage(): Promise<import('./agents').AgentUsage | null>
  getAgentSettings(): Promise<AgentSettingsView>
  saveAgentSettings(settings: AgentSettings): Promise<AgentSettingsView>
  /** 설정's model lists as last read (agent-models.json); runs nothing. */
  agentModels(): Promise<AgentModelsView>
  /** 최신화: asks both CLIs again (`claude --help`, `codex debug models`) and keeps the result. */
  agentModelsRefresh(): Promise<AgentModelsView>

  // Workbench MCP (app control for an external Codex/Claude; see the in-app guide)
  getMcpInfo(): Promise<McpInfo>
  /** The renderer's answer to one app-control request (matched by id; late answers are dropped). */
  appControlReply(id: string, reply: AppControlReply): Promise<void>

  // Events — each returns an unsubscribe function
  onChanged(listener: (event: ChangedEvent) => void): () => void
  onGymProgress(listener: (event: GymProgressEvent) => void): () => void
  /** G1: per-case progress of gymCombatRun. Separate from onGymProgress, which the general gym detail consumes. */
  onGymCombatProgress(listener: (event: import('./combat').CombatProgressEvent) => void): () => void
  onGymPlayEnded(listener: (event: GymPlayEndedEvent) => void): () => void
  onAppControl(listener: (request: AppControlRequest) => void): () => void
  /** Every change of a run: start, activity, stop, end. */
  onAgentRun(listener: (run: AgentRunView) => void): () => void
}
