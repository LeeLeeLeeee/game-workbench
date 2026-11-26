// 에셋 효과 (docs/design/asset-effects): 떨기, 안개, 빛 번짐 on a registered asset's motion or picture, kept in the
// asset folder's asset-effects.json. This file is the contract (types, defaults, ranges, parsing); the effect math, the
// preview canvas and the Godot material live in effectShader.ts and its neighbours (impl-plan "나눠 맡기").

import type { ReadyAssetKind } from './maker/kinds'

export const ASSET_EFFECTS_FILE = 'asset-effects.json'
export const ASSET_EFFECTS_VERSION = 1

export type AssetEffectKind = 'shake' | 'fog' | 'glow'

export interface ShakeValues {
  /** x = 좌우, y = 상하. */
  axis: 'x' | 'y'
  /** px from the centre, in the picture's own pixels. */
  amount: number
  /** 회/초. */
  rate: number
}

export interface FogValues {
  /** % */
  density: number
  /** #RRGGBB */
  color: string
  direction: 'left' | 'right'
  /** px/초 (0 = still). */
  speed: number
}

export interface GlowValues {
  /** % of full brightness (0.2126R + 0.7152G + 0.0722B) a pixel must be above. */
  threshold: number
  /** % */
  strength: number
  /** px */
  radius: number
}

export type AssetEffect =
  | { id: string; kind: 'shake'; on: boolean; values: ShakeValues }
  | { id: string; kind: 'fog'; on: boolean; values: FogValues }
  | { id: string; kind: 'glow'; on: boolean; values: GlowValues }

/**
 * The file: per target (a character's motion key, or a picture's path inside the asset folder) its effects in order.
 * Target names are the file's own keys only (`constructor`, `__proto__` and `toString` are motion names like any other):
 * read them with `targetList` and build the record with `ownTargets`.
 */
export interface AssetEffectsFile {
  version: typeof ASSET_EFFECTS_VERSION
  targets: Record<string, AssetEffect[]>
}

/** What the main process read: the file (empty when there is none) or why it could not be read. */
export interface AssetEffectsRead {
  file: AssetEffectsFile
  /** The file is there but cannot be read; nothing is saved over it. */
  problem: string | null
  /**
   * The asset folder's real path when it was read; saves carry it, so an edit made before the game's asset folder moved
   * never lands in another folder's asset of the same name (F1 re-review 2 P2-1). null when the asset is not found.
   */
  folder: string | null
}

/** A save: done, or why not; `folderChanged` when the asset folder is no longer the one the edit was made in. */
export type EffectSaveResult = { ok: true } | { ok: false; message: string; folderChanged?: true }

export const FOLDER_CHANGED = '에셋 폴더가 바뀌어 저장하지 않았습니다.'

export const EMPTY_EFFECTS: AssetEffectsFile = { version: ASSET_EFFECTS_VERSION, targets: {} }

/** A targets record without a prototype: setting `__proto__` or reading `constructor` touches only its own keys. */
export const ownTargets = (from?: Record<string, AssetEffect[]>): Record<string, AssetEffect[]> => {
  const targets: Record<string, AssetEffect[]> = Object.create(null)
  if (from) for (const key of Object.keys(from)) targets[key] = from[key]
  return targets
}

/** A target's list when the record has it as its own key; null otherwise. */
export const targetList = (targets: Record<string, AssetEffect[]>, key: string): AssetEffect[] | null =>
  Object.hasOwn(targets, key) ? targets[key] : null

export const EFFECT_LABEL: Record<AssetEffectKind, string> = { shake: '떨기', fog: '안개', glow: '빛 번짐' }

/** Which effects can be added (design-notes 4, lead decision 3–4): none for 재질, 타일셋 and 아이템. */
export function effectKindsFor(kind: ReadyAssetKind): AssetEffectKind[] {
  if (kind === 'character' || kind === 'prop') return ['shake', 'glow']
  if (kind === 'map') return ['fog', 'glow']
  return []
}

/** The effects tab is offered for these kinds only. */
export const hasEffectsTab = (kind: ReadyAssetKind): boolean => effectKindsFor(kind).length > 0

/** A character's target is its motion name; a picture's is its file inside the asset folder. */
export function effectTargetKey(kind: ReadyAssetKind, motion: string): string {
  return kind === 'character' ? motion : `${motion}.png`
}

/** The picture a target key stands for, relative to the asset folder. */
export function effectTargetFile(kind: ReadyAssetKind, key: string): string {
  return kind === 'character' ? `${key}.png` : key
}

/**
 * A target key the main process accepts: a plain motion name for a character; for a picture a relative `.png` path
 * with no `..`, `.` or empty parts (it must stay inside the asset folder; main checks the resolved path too).
 */
export function validTargetKey(kind: ReadyAssetKind, key: string): boolean {
  if (key === '' || key.length > 200 || /[\\\0]/.test(key)) return false
  if (kind === 'character') return !key.includes('/') && key !== '.' && key !== '..'
  if (!key.toLowerCase().endsWith('.png') || key.startsWith('/')) return false
  return key.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

export interface NumberField { key: string; label: string; unit: string; min: number; max: number; step: number }

export const SHAKE_FIELDS: NumberField[] = [
  { key: 'amount', label: '폭', unit: 'px', min: 0, max: 8, step: 1 },
  { key: 'rate', label: '속도', unit: '회/초', min: 0, max: 12, step: 1 }
]
export const FOG_FIELDS: NumberField[] = [
  { key: 'density', label: '농도', unit: '%', min: 0, max: 100, step: 1 },
  { key: 'speed', label: '속도', unit: 'px/초', min: 0, max: 32, step: 1 }
]
export const GLOW_FIELDS: NumberField[] = [
  { key: 'threshold', label: '밝기 기준', unit: '%', min: 0, max: 100, step: 1 },
  { key: 'strength', label: '세기', unit: '%', min: 0, max: 100, step: 1 },
  { key: 'radius', label: '반경', unit: 'px', min: 1, max: 8, step: 1 }
]

/** The values an effect starts with (plan.md "처음 열었을 때의 값"). */
export function newEffect(kind: AssetEffectKind, id: string): AssetEffect {
  if (kind === 'shake') return { id, kind, on: true, values: { axis: 'x', amount: 1, rate: 4 } }
  if (kind === 'fog') return { id, kind, on: true, values: { density: 35, color: '#BDD3DF', direction: 'right', speed: 2 } }
  return { id, kind, on: true, values: { threshold: 70, strength: 40, radius: 3 } }
}

/** A fresh id that no effect of the list has. */
export function newEffectId(list: readonly AssetEffect[]): string {
  const taken = new Set(list.map((e) => e.id))
  for (;;) {
    const id = `fx-${Math.random().toString(36).slice(2, 8)}`
    if (!taken.has(id)) return id
  }
}

/** The 목록 줄's summary (design-notes "효과의 값"); an off effect starts with 끔. */
export function effectSummary(effect: AssetEffect): string {
  const text = effect.kind === 'shake' ? `${effect.values.axis === 'x' ? '좌우' : '상하'} ${effect.values.amount}px · ${effect.values.rate}회/초`
    : effect.kind === 'fog' ? `${effect.values.density}% · ${effect.values.direction === 'right' ? '오른쪽' : '왼쪽'} ${effect.values.speed}px/초`
    : `기준 ${effect.values.threshold}% · ${effect.values.radius}px`
  return effect.on ? text : `끔 · ${text}`
}

const HEX = /^#[0-9a-fA-F]{6}$/
const ID = /^[A-Za-z0-9_-]{1,40}$/

/**
 * A value inside its field's range and on its step (F1 review 8: a hand-written fog speed of 15.05 made the fog jump
 * when Godot's clock wraps at 3600 s; whole steps do not).
 */
const clampNumber = (value: unknown, field: NumberField, fallback: number): number => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  const stepped = field.min + Math.round((n - field.min) / field.step) * field.step
  return Math.min(field.max, Math.max(field.min, stepped))
}
const field = (fields: NumberField[], key: string): NumberField => fields.find((f) => f.key === key)!

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** One effect from the file or the renderer, values kept inside their ranges; null when it is not an effect. */
export function parseEffect(raw: unknown): AssetEffect | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !ID.test(raw.id) || typeof raw.on !== 'boolean' || !isRecord(raw.values)) return null
  const v = raw.values
  if (raw.kind === 'shake') {
    const d = newEffect('shake', raw.id).values as ShakeValues
    return { id: raw.id, kind: 'shake', on: raw.on, values: {
      axis: v.axis === 'y' ? 'y' : 'x',
      amount: clampNumber(v.amount, field(SHAKE_FIELDS, 'amount'), d.amount),
      rate: clampNumber(v.rate, field(SHAKE_FIELDS, 'rate'), d.rate)
    } }
  }
  if (raw.kind === 'fog') {
    const d = newEffect('fog', raw.id).values as FogValues
    return { id: raw.id, kind: 'fog', on: raw.on, values: {
      density: clampNumber(v.density, field(FOG_FIELDS, 'density'), d.density),
      color: typeof v.color === 'string' && HEX.test(v.color) ? v.color.toUpperCase() : d.color,
      direction: v.direction === 'left' ? 'left' : 'right',
      speed: clampNumber(v.speed, field(FOG_FIELDS, 'speed'), d.speed)
    } }
  }
  if (raw.kind === 'glow') {
    const d = newEffect('glow', raw.id).values as GlowValues
    return { id: raw.id, kind: 'glow', on: raw.on, values: {
      threshold: clampNumber(v.threshold, field(GLOW_FIELDS, 'threshold'), d.threshold),
      strength: clampNumber(v.strength, field(GLOW_FIELDS, 'strength'), d.strength),
      radius: clampNumber(v.radius, field(GLOW_FIELDS, 'radius'), d.radius)
    } }
  }
  return null
}

/** A target's list as sent by the renderer: every entry an effect, ids unique; null otherwise. */
export function parseEffectList(raw: unknown): AssetEffect[] | null {
  if (!Array.isArray(raw)) return null
  const list = raw.map(parseEffect)
  if (list.some((e) => e === null)) return null
  const effects = list as AssetEffect[]
  return new Set(effects.map((e) => e.id)).size === effects.length ? effects : null
}

/** The whole file; throws with the reason when it is not this format (nothing is saved over it then). */
export function parseEffectsFile(raw: unknown): AssetEffectsFile {
  if (!isRecord(raw)) throw new Error('JSON 객체가 아닙니다.')
  if (raw.version !== ASSET_EFFECTS_VERSION) throw new Error(`형식 버전이 ${ASSET_EFFECTS_VERSION}이 아닙니다.`)
  if (!isRecord(raw.targets)) throw new Error('targets가 없습니다.')
  const targets = ownTargets()
  for (const [key, value] of Object.entries(raw.targets)) {
    const list = parseEffectList(value)
    if (list === null) throw new Error(`${key}의 효과 목록을 읽을 수 없습니다.`)
    targets[key] = list
  }
  return { version: ASSET_EFFECTS_VERSION, targets }
}

/** A target's Godot material (F2) as the screen shows it; `problem` when its state cannot be read. */
export type EffectMaterialView =
  | {
      /** missing: never made; same: made from the effects as they are now; different: made before a change. */
      state: 'missing' | 'same' | 'different'
      /** The output folder as Godot names it (res://generated/asset-effects/…/), with a trailing slash. */
      resFolder: string
      /** When the files were made (ISO), null when unknown. */
      madeAt: string | null
      /** Which of EFFECT_MATERIAL_FILES are there (F2b P3-8: only those are named on screen). */
      files: string[]
      problem: null
    }
  | { state: null; resFolder: null; madeAt: null; files: []; problem: string }

/** A make: the files' state, or why not in plain words with the original error in `detail` (shown on hover). */
export type EffectMaterialMakeResult = { ok: true; material: EffectMaterialView } | { ok: false; message: string; detail?: string }

/** The files a material is: the material to set on the node, and the shader it loads. */
export const EFFECT_MATERIAL_FILES = ['effect.tres', 'effect.gdshader'] as const
