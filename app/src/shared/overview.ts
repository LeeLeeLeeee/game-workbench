// 에셋 목록 (Assets.dc.html, 2026-11-14): every made asset by where it is, read with the same rules as 할 일, and the
// assets already in the game. No pictures here: cards load their thumbnail one by one (assetThumb).
import type { ReadyAssetKind } from './maker/kinds'

/** 내 차례 · 작업 중 · 대기 · 멈춤 are 할 일's groups for that asset; 작성 중 is a request not saved yet. */
export type MakeOverviewState = 'review' | 'running' | 'queued' | 'stopped' | 'draft'

export const MAKE_OVERVIEW_STATES: readonly { id: MakeOverviewState; label: string; section: string }[] = [
  { id: 'review', label: '내 차례', section: '내 차례' },
  { id: 'running', label: '작업 중', section: '작업 중' },
  { id: 'queued', label: '대기', section: '작업 중' },
  { id: 'stopped', label: '멈춤', section: '멈춤' },
  { id: 'draft', label: '작성 중', section: '작성 중' }
]

export interface MakeOverviewRow {
  char: string
  title: string
  /** null when spec.json cannot be read. */
  kind: ReadyAssetKind | null
  /** The stage it is at (디자인, 픽셀 그림 …), or null. */
  stage: string | null
  state: MakeOverviewState
  /** The same line as on 할 일 (what to decide, what the agent does, why it stopped). */
  task: string
  updatedAt: string
  /** 대기: place in the line for an automatic run (0 = next), else null. */
  queued: number | null
  /** A registered asset of the same name exists: shown on this one card, not as a second one. */
  inGame: boolean
}

export interface RegisteredOverviewRow {
  name: string
  title: string
  kind: ReadyAssetKind
  /** 동작 3개 · 96×84 … */
  detail: string
  /** New animations waiting on 할 일 for this asset. */
  reviews: number
  /** New animations an agent is making now (할 일's 작업 중, not 대기). */
  working: number
}

export interface AssetOverview {
  gameId: string
  makes: MakeOverviewRow[]
  registered: RegisteredOverviewRow[]
  sounds?: import('./sounds').SoundEntry[]
  /** null: no registered asset folder set; made assets still work. */
  characterDir: string | null
  dirExists: boolean
}
