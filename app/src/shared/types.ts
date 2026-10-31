// Single source of truth for every type that crosses a process boundary.
// Sections: game-folder files, app config, view models (what the renderer renders), WorkbenchApi.
// Rule: the main process computes every status, badge, sentence and sub-line (src/shared/status.ts)
// and sends ready-to-render view models. The renderer only lays them out.

// ───────────────────────── Game folder files (spec §2) ─────────────────────────

/** `<game>/.workbench/settings.json`, normalized: a missing field is `null` / `{}` (→ check reports `no_baseline`). */
export interface GameSettings {
  /** Relative to the game folder, e.g. `assets/characters`. */
  characterDir: string | null
  frameWidth: number | null
  frameHeight: number | null
  /** Expected frame count per motion name, e.g. `{ idle: 4, walk: 8, attack: 6 }`. */
  frameCounts: Record<string, number>
  /** Relative path to a GIMP `.gpl` palette, e.g. `palettes/pixel-knights-24.gpl`. */
  palette: string | null
  defaultFps: number | null
}

/** Human verdict. UI: good → 좋음, fix → 수정 필요. */
export type Verdict = 'good' | 'fix'

/** One asset judgment, keyed by `<char>/<motion>` in `Judgments.assets`. */
export interface AssetJudgment {
  verdict: Verdict | null
  memo: string
  /** sha1 of the PNG bytes at judgment time. Differs from the current file → changed (바뀜). */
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
}

// ───────────────────────── App config (userData/config.json) ─────────────────────────

export type TabId = 'assets' | 'gym'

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
  tab: TabId
  /** Character name on the assets tab, gym item name on the gym tab. */
  item: string | null
}

export interface AppConfig {
  games: GameEntry[]
  godotPath: string | null
  last: LastLocation
}

// ───────────────────────── View models: shared bits ─────────────────────────

/** Badge brightness tier (design-spec): attention = white fill, review = bright outline, done = dark fill, notyet = dashed. */
export type BadgeTier = 'attention' | 'review' | 'done' | 'notyet'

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
}

// ───────────────────────── View models: assets tab ─────────────────────────

export type CheckId = 'size' | 'frameCount' | 'palette' | 'transparency'
export type CheckStatus = 'pass' | 'fail' | 'no_baseline'

/** One automatic check row: label 크기 / 프레임 수 / 팔레트 / 투명 배경. */
export interface AutoCheck {
  id: CheckId
  label: string
  status: CheckStatus
  badge: BadgeView
  /** e.g. `프레임 32×32 · 시트 256×32`, `8개 · 기대 8개`, `기준 밖 2색 · 3픽셀 (프레임 5, 6)`, `반투명 픽셀 0개`. */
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
  name: string
  badge: BadgeView
  /** First motion's sheet for the 40×40 thumbnail (renderer shows frame 1); null when no readable PNG. */
  thumb: SpriteSheet | null
}

export interface CharacterListView {
  /** From settings; null when unset. */
  characterDir: string | null
  dirExists: boolean
  characters: CharacterRow[]
}

export interface MotionView {
  name: string
  /** Relative to the game folder, e.g. `assets/characters/knight/walk.png`. */
  file: string
  sheet: SpriteSheet
  expectedFrames: number | null
  /** Motion table 프레임 cell: `8 / 8`, `5 / 6`, or `8` without an expected count. */
  framesLabel: string
  /** Remembered FPS, else settings.defaultFps, else 12. */
  fps: number
  checks: AutoCheck[]
  /** 자동 검사 cell: 통과 / 실패 n / 기준 없음. */
  autoBadge: BadgeView
  /** 판단 cell: 미확인 / 좋음 / 수정 필요 / 바뀜. */
  judgmentBadge: BadgeView
  judgment: { verdict: Verdict | null; memo: string; changed: boolean }
  /** Colors used, sorted by count desc. */
  colors: ColorUse[]
  offPalette: OffPaletteColor[]
  /** All off-palette pixels (union of offPalette[].positions) for highlighting. */
  offPixels: PixelPos[]
  /** `기준 밖 2색 · 3픽셀`, or null when none / no palette. */
  offSummary: string | null
}

export interface CharacterView {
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
  motions: MotionView[]
  badge: BadgeView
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

// ───────────────────────── Events (main → renderer) ─────────────────────────

export type ChangeScope = 'games' | 'assets' | 'gym' | 'settings'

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
  /** Folder dialog; returns the added game, or null when cancelled / not a Godot project. */
  addGame(): Promise<GameView | null>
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
  /** Reveal the add-on folder bundled with the app (gym 애드온이 없는 게임). */
  revealAddon(): Promise<void>

  // Assets
  listCharacters(gameId: string): Promise<CharacterListView>
  getCharacter(gameId: string, character: string): Promise<CharacterView | null>
  /** G/F: verdict + memo, judged against the PNG as it is now (clears 바뀜). */
  setAssetJudgment(gameId: string, character: string, motion: string, verdict: Verdict | null, memo: string): Promise<void>
  /** Memo typing: keeps the verdict and the judged PNG hash (a 바뀜 motion stays 바뀜). */
  setAssetMemo(gameId: string, character: string, motion: string, memo: string): Promise<void>
  setFps(gameId: string, character: string, motion: string, fps: number): Promise<void>

  // Gym
  listGymItems(gameId: string): Promise<GymListView>
  /** runId selects which run the result card shows (saved input row / history row click). */
  getGymItem(gameId: string, item: string, runId?: string | null): Promise<GymItemView | null>
  /** Opens the windowed play session; resolves once Godot started. onGymPlayEnded fires when it closes. */
  gymPlay(gameId: string, item: string): Promise<ActionResult>
  /** Saves an attempt as gym/inputs/<item>-<n>.json, then runs it headless twice (저장할 때 확인). Resolves when both runs finished. */
  gymSaveAttempt(gameId: string, item: string, session: string, attempt: number): Promise<ActionResult>
  /** R: runs every saved input (or one no-input run). Resolves when finished. */
  gymRun(gameId: string, item: string): Promise<ActionResult>
  /** Shift+R: every item with R enabled, sequentially. Resolves when finished or cancelled. */
  gymRunAll(gameId: string): Promise<ActionResult>
  gymCancelRunAll(gameId: string): Promise<void>
  /** Windowed replay of a saved input with the current code. */
  gymReplay(gameId: string, item: string, inputName: string): Promise<ActionResult>
  /** Moves gym/inputs/<inputName>.json to the OS trash. */
  gymDeleteInput(gameId: string, item: string, inputName: string): Promise<void>
  setGymJudgment(gameId: string, item: string, session: string, verdict: Verdict | null, memo: string): Promise<void>
  /** Creates gym/<name>.tscn + .gd from templates and opens the scene in the Godot editor. Fails with `이미 있는 이름입니다.` */
  gymNewItem(gameId: string, name: string): Promise<NewItemResult>
  /** Last 20 stderr lines of a run (로그 보기). */
  gymLog(gameId: string, item: string, runId: string): Promise<string[]>

  // Events — each returns an unsubscribe function
  onChanged(listener: (event: ChangedEvent) => void): () => void
  onGymProgress(listener: (event: GymProgressEvent) => void): () => void
  onGymPlayEnded(listener: (event: GymPlayEndedEvent) => void): () => void
}
