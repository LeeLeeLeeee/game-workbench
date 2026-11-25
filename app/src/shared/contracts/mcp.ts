import type { TabId } from './shell'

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
