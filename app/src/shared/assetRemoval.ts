// 게임에서 빼기: an asset taken out of the game goes to .workbench/removed-assets and can come back.
import type { ReadyAssetKind } from './maker/kinds'
import type { SpriteSheet } from './contracts/assets'

export type RemovalKind = Exclude<ReadyAssetKind, 'map'> | 'effect' | 'effect-set' | 'sound'
/** `asset`: a folder of the registered asset folder. */
export interface RemovalTarget { type: 'asset' | 'effect' | 'effect-set' | 'sound'; id: string }

/** The screen where a use is cleared. `file` has no screen of its own: its place is shown in Finder. */
export type RemovalPlace =
  | { view: 'room'; name: string; registered: boolean }
  | { view: 'asset'; name: string }
  | { view: 'skill'; id: string }
  | { view: 'effect-set'; id: string }
  | { view: 'game-screen' }
  | { view: 'file'; path: string }

export interface AssetUse {
  title: string
  /** What it does there: `소품`, `시작 무기`, … */
  how: string[]
  picture?: { source: 'make' | 'registered'; name: string }
  open: RemovalPlace
}

export interface RemovalPlan {
  title: string
  kind: RemovalKind
  /** Each must be cleared first. */
  uses: AssetUse[]
  /** The character's skills that nothing else uses: they go with it, if the user says so. */
  skills: { id: string; name: string }[]
  /** Files that may use it but cannot be read. Nothing is removed while there is one. */
  unread: { title: string; path: string }[]
  /** Told before removing; they stop nothing. */
  notes: string[]
}

export const canRemove = (plan: RemovalPlan, withSkills: boolean): boolean =>
  plan.uses.length === 0 && plan.unread.length === 0 && (plan.skills.length === 0 || withSkills)

export type RemovalResult = { ok: true; id: string; title: string } | { ok: false; message: string }

export interface RemovedAsset {
  id: string
  title: string
  kind: RemovalKind
  /** ISO time. */
  at: string
  skills: string[]
  thumb: SpriteSheet | null
  /** Why it cannot be put back now. */
  problem?: string
}
/** `unread`: archive folders whose record cannot be read. */
export interface RemovedAssets { items: RemovedAsset[]; unread: string[] }

export const REMOVAL_KIND_LABELS: Record<RemovalKind, string> = {
  character: '캐릭터', item: '아이템', prop: '소품', material: '재질', tileset: '타일셋', wall: '벽 세트', effect: '이펙트', 'effect-set': '이펙트 세트', sound: '소리'
}
