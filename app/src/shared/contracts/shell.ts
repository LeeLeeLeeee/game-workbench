import type { AgentSettings, AgentTarget } from '../agents'
import type { GameGenre, GameScreen } from '../gameGenre'
import type { CombatView } from '../combat'
import type { AssetJudgment } from './assets'
import type { GymJudgment } from './gym'

/** `<game>/.workbench/settings.json`, normalized: a missing field is `null`. */
export interface GameSettings {
  view?: CombatView
  /** Relative to the game folder, e.g. `assets/characters`. */
  characterDir: string | null
  /** Relative path to a GIMP `.gpl` palette, e.g. `palettes/pixel-knights-24.gpl`. */
  palette: string | null
  /** Set when `palette` is the copy of an aixel library palette (palettes.md 6절); absent for a plain file. */
  aixelPalette?: AixelPaletteRef
  /** 게임 화풍: one saved version of an aixel library style; null when 「고르지 않음」 was picked, absent when never set. */
  aixelStyle?: AixelStyleRef | null
  /** Older settings files may contain this field. Playback uses each motion’s FPS. */
  defaultFps?: number | null
}

/** An aixel library palette at one version (`<library>/palettes/<paletteId>/v<version>.json`). */
export interface AixelPaletteRef {
  paletteId: string
  version: number
}

/** An aixel library style at one saved version (`<library>/styles/<styleId>/v<version>.json`). `name` is the name
 * at that version, kept so the settings still name it when the library no longer has it. */
export interface AixelStyleRef {
  styleId: string
  version: number
  name: string
}

/** Human verdict. UI: good → 좋음, fix → 수정 필요. */
export type Verdict = 'good' | 'fix'

/** `<game>/.workbench/judgments.json`. */
export interface Judgments {
  version: 1
  assets: Record<string, AssetJudgment>
  /** Remembered FPS per `<char>/<motion>`. */
  fps: Record<string, number>
  gym: Record<string, GymJudgment[]>
  /** 게임 검사's 「그대로 둠」: finding → what it said then. Absent until one is kept. */
  kept?: Record<string, string>
}

// ───────────────────────── App config (userData/config.json) ─────────────────────────

/** Top menu: 할 일 · 에셋 · 스킬·이펙트 · 로직 검사 (2026-11-14). */
export type TabId = 'todo' | 'assets' | 'skills' | 'logic' | 'cleanup'

/** A saved tab, including `gym` from before the menu split (read as 로직 검사, where the Gym used to open). */
export type SavedTab = TabId | 'gym'
export const readTab = (tab: SavedTab | undefined | null): TabId => (tab === 'gym' ? 'logic' : tab === 'assets' || tab === 'skills' || tab === 'logic' || tab === 'todo' || tab === 'cleanup' ? tab : 'todo')

interface GameGenreSettings {
  genre?: GameGenre
  screen?: GameScreen
}

export interface GameEntry extends GameGenreSettings {
  id: string
  /** Absolute game folder (contains project.godot). */
  path: string
  /** `config/name` from project.godot, else folder name. */
  name: string
  /** Name chosen for the Workbench game list. */
  displayName?: string
  /** App-created projects can propose a palette from their first approved character. */
  suggestFirstPalette?: boolean
  /** Per-game Godot override; null → AppConfig.godotPath. */
  godotPath: string | null
  /** aixel library folder this game imports from and writes its profile to. */
  aixelLibrary?: string | null
  /** Older versions keep using the first library for imports, styles and palettes. */
  aixelExtraLibraries?: string[]
  /** Rewrite the game profile when settings change or a character is registered; missing → on. */
  aixelProfileAuto?: boolean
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
  /** The aixel app folder (its package.json) 「aixel에서 열기」 starts; missing → `aixel` beside this repository. */
  aixelApp?: string | null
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

// ───────────────────────── View models: app shell ─────────────────────────

/** addGame: null = the dialog was cancelled. */
export type AddGameResult = { game: GameView; warning?: string } | { problem: string } | null

export interface GameView extends GameGenreSettings {
  id: string
  name: string
  path: string
  pathExists: boolean
  activeAgentTargets: AgentTarget[]
  runningAgentCount: number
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
export interface SettingsView extends GameGenreSettings {
  gameId: string
  name: string
  path: string
  /** Effective Godot path for this game (override, else global). */
  godotPath: string | null
  godotPathExists: boolean
  addonVersion: string | null
  quarterWalk?: boolean
  smoothScreen?: boolean
  hudSize?: 1 | 2 | 3
  hideControls?: boolean
  smoothAddonOld?: boolean
  pixelScreen?: 'enabled' | 'custom' | 'available'
  /** What the game shows at once, when project.godot says so; `screen` is only what its genre starts with. */
  ownScreen?: [number, number]
  settings: GameSettings
  /** Colors from the same baseline file used by the asset checks. */
  paletteSwatches: string[]
  paletteIssue: string | null
  suggestFirstPalette?: boolean
  paletteSuggestion?: string[]
}

// ───────────────────────── Events (main → renderer) ─────────────────────────

export type ChangeScope = 'games' | 'assets' | 'gym' | 'settings' | 'maker' | 'effects' | 'assetEffects' | 'characterSettings' | 'liveGame'

export interface ChangedEvent {
  /** null for app-wide changes (scope `games`). */
  gameId: string | null
  scope: ChangeScope
}
