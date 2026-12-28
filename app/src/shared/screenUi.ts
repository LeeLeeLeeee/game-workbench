import { isRecord } from './validators'

// The pixel look of the game screen (W209): which drawn part of a UI set goes where, and the pixel font.
// ui_look.gd in the add-on reads the same values and draws them by the same rules.

export type UiSlice = [left: number, top: number, right: number, bottom: number]
type UiCut = { slice: UiSlice; stretch?: boolean }
export type UiPicture = UiCut & { file: string }
export type UiParts = {
  window?: UiPicture
  dialog?: UiPicture
  bubble?: UiPicture & { tail: { file: string; overlap?: number } }
  heart?: { full: { file: string }; empty: { file: string } }
  pointer?: { file: string }
  bar?: { frame: UiPicture; fill: UiPicture; inset: UiSlice }
  button?: UiCut & { normal: { file: string }; hover: { file: string }; pressed: { file: string } }
}
export const UI_PARTS = ['bar', 'window', 'dialog', 'button', 'bubble', 'pointer', 'heart'] as const
export type UiPart = typeof UI_PARTS[number]

/** Where a part can go; the first part is the usual one. As SLOTS in screen_layout.gd. */
export const UI_SLOTS = {
  health: ['bar'], boss: ['bar'], minimap: ['window', 'dialog'], talk: ['dialog', 'window'], end: ['window', 'dialog'], again: ['button'],
  bubble: ['bubble'], pointer: ['pointer'], heart: ['heart'], enemy: ['bar']
} as const satisfies Record<string, readonly UiPart[]>
export type UiSlot = keyof typeof UI_SLOTS
export const uiSlots = Object.keys(UI_SLOTS) as UiSlot[]
export const slotTakes = (slot: UiSlot, part: UiPart): boolean => (UI_SLOTS[slot] as readonly UiPart[]).includes(part)
export type UiUse = { set: string; part: UiPart }
export type ScreenUi = Partial<Record<UiSlot, UiUse>>

export const UI_FOLDER = 'assets/ui'
export const FONT_FOLDER = 'assets/fonts'
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
export const isUiName = (value: unknown): value is string => typeof value === 'string' && NAME.test(value)

/** The usual height of each kind of text, before the screen enlarges it. As USUAL in ui_look.gd. */
export const TEXT_ROLES = { text: 11, damage: 16, talk: 12, end: 24 } as const
export type TextRole = keyof typeof TEXT_ROLES
export const MAX_FONT_TIMES = 4
export type ScreenFont = { id: string; sizes?: Partial<Record<TextRole, number>> }

export function isScreenUi(value: unknown): value is ScreenUi {
  return isRecord(value) && Object.keys(value).length > 0 && Object.entries(value).every(([slot, use]) =>
    Object.hasOwn(UI_SLOTS, slot) && isRecord(use) && Object.keys(use).length === 2 && isUiName(use.set) &&
    typeof use.part === 'string' && (UI_SLOTS[slot as UiSlot] as readonly string[]).includes(use.part))
}

export function isScreenFont(value: unknown): value is ScreenFont {
  if (!isRecord(value) || !isUiName(value.id) || Object.keys(value).some((key) => key !== 'id' && key !== 'sizes')) return false
  if (value.sizes === undefined) return true
  return isRecord(value.sizes) && Object.keys(value.sizes).length > 0 && Object.entries(value.sizes).every(([role, times]) =>
    Object.hasOwn(TEXT_ROLES, role) && Number.isInteger(times) && Number(times) >= 1 && Number(times) <= MAX_FONT_TIMES)
}

/** How many times the size a pixel font is drawn at: a whole number, so its dots stay square. */
export const fontTimes = (font: ScreenFont, px: number, role: TextRole): number =>
  font.sizes?.[role] ?? Math.max(1, Math.round(TEXT_ROLES[role] / px))

const cutOf = ({ slice, stretch }: UiCut): UiCut => stretch === undefined ? { slice } : { slice, stretch }
const isFile = (value: unknown): value is string => typeof value === 'string' && /^[^\\/:\x00-\x1f]+\.png$/i.test(value) && !value.startsWith('.')
/** The parts of a UI set's asset.json; null when one of them is not as the bundle spec says. */
export function readUiParts(raw: unknown): UiParts | null {
  if (!isRecord(raw) || raw.version !== 1 || raw.kind !== 'ui' || !isRecord(raw.parts)) return null
  if (raw.display !== undefined && raw.display !== 'smooth' && raw.display !== 'pixel') return null
  const limit = raw.display === 'smooth' ? 16384 : 4096
  const isSlice = (value: unknown): value is UiSlice =>
    Array.isArray(value) && value.length === 4 && value.every((side) => Number.isInteger(side) && side >= 0 && side <= limit)
  const isCut = (value: unknown): value is UiCut & Record<string, unknown> =>
    isRecord(value) && isSlice(value.slice) && (value.stretch === undefined || typeof value.stretch === 'boolean')
  const isPicture = (value: unknown): value is UiPicture & Record<string, unknown> => isCut(value) && isFile(value.file)
  const { window, dialog, bar, button, bubble, pointer, heart, ...rest } = raw.parts
  if (Object.keys(rest).length || Object.keys(raw.parts).length === 0) return null
  const parts: UiParts = {}
  if (window !== undefined) {
    if (!isPicture(window)) return null
    parts.window = window
  }
  if (dialog !== undefined) {
    if (!isPicture(dialog)) return null
    parts.dialog = dialog
  }
  if (bubble !== undefined) {
    if (!isPicture(bubble) || !isRecord(bubble.tail) || !isFile(bubble.tail.file)) return null
    const { file, overlap } = bubble.tail
    if (overlap !== undefined && (typeof overlap !== 'number' || !Number.isInteger(overlap) || overlap < 0 || overlap > (raw.display === 'smooth' ? 64 : 16))) return null
    parts.bubble = { file: bubble.file, ...cutOf(bubble), tail: overlap === undefined ? { file } : { file, overlap } }
  }
  if (pointer !== undefined) {
    if (!isRecord(pointer) || !isFile(pointer.file)) return null
    parts.pointer = { file: pointer.file }
  }
  if (heart !== undefined) {
    if (!isRecord(heart) || !isRecord(heart.full) || !isFile(heart.full.file) || !isRecord(heart.empty) || !isFile(heart.empty.file)) return null
    parts.heart = { full: { file: heart.full.file }, empty: { file: heart.empty.file } }
  }
  if (bar !== undefined) {
    if (!isRecord(bar) || !isPicture(bar.frame) || !isPicture(bar.fill) || !isSlice(bar.inset)) return null
    parts.bar = { frame: bar.frame, fill: bar.fill, inset: bar.inset }
  }
  if (button !== undefined) {
    if (!isCut(button)) return null
    const { normal, hover, pressed } = button
    if (!isRecord(normal) || !isFile(normal.file) || !isRecord(hover) || !isFile(hover.file) || !isRecord(pressed) || !isFile(pressed.file)) return null
    parts.button = { normal: { file: normal.file }, hover: { file: hover.file }, pressed: { file: pressed.file }, ...cutOf(button) }
  }
  return parts
}

export type UiState = 'normal' | 'hover' | 'pressed'
/** The picture that stands for a part: a bar's frame, a button's state. */
export function partPicture(parts: UiParts, part: UiPart, state: UiState = 'normal'): UiPicture | undefined {
  if (part === 'bar') return parts.bar?.frame
  if (part === 'button') return parts.button && { file: parts.button[state].file, ...cutOf(parts.button) }
  if (part === 'heart') return parts.heart && { file: parts.heart.full.file, slice: [0, 0, 0, 0] }
  if (part === 'pointer') return parts.pointer && { file: parts.pointer.file, slice: [0, 0, 0, 0] }
  return parts[part]
}

/** Whether a part is stretched or overlaps its tail by its own measure, which an add-on without UI_FIT_API leaves out. */
export function needsUiFit(parts: UiParts, part: UiPart): boolean {
  if (part === 'bar') return !!(parts.bar?.frame.stretch || parts.bar?.fill.stretch)
  return !!partPicture(parts, part)?.stretch || (part === 'bubble' && parts.bubble?.tail.overlap !== undefined)
}

export const uiFiles = (parts: UiParts): string[] => [...new Set([
  parts.window?.file, parts.dialog?.file, parts.bar?.frame.file, parts.bar?.fill.file,
  parts.button?.normal.file, parts.button?.hover.file, parts.button?.pressed.file,
  parts.bubble?.file, parts.bubble?.tail.file, parts.pointer?.file, parts.heart?.full.file, parts.heart?.empty.file
].filter((file): file is string => file !== undefined))]

type Cut = [from: number, to: number, length: number, sourceLength?: number]
function cuts(whole: number, start: number, end: number, wanted: number, stretch: boolean): Cut[] {
  if (wanted <= start + end) {
    const first = Math.min(start, wanted), last = wanted - first
    return [[0, 0, first], [whole - last, first, last]]
  }
  const middle = whole - start - end
  if (stretch) return [[0, 0, start], [start, start, wanted - start - end, middle], [whole - end, wanted - end, end]]
  const result: Cut[] = [[0, 0, start]]
  for (let at = start; at < wanted - end; at += middle) result.push([start, at, Math.min(middle, wanted - end - at)])
  return [...result, [whole - end, wanted - end, end]]
}

/** Copy corners unchanged. Only the middle of each axis can change scale. */
type UiPieceRect = { from: [number, number]; to: [number, number]; size: [number, number]; sourceSize?: [number, number] }
export function nineSlice(source: readonly [number, number], slice: UiSlice, size: readonly [number, number], stretch = false): UiPieceRect[] {
  const rows = cuts(source[1], slice[1], slice[3], size[1], stretch)
  const result: UiPieceRect[] = []
  for (const [x, dx, w, sw = w] of cuts(source[0], slice[0], slice[2], size[0], stretch)) {
    for (const [y, dy, h, sh = h] of rows) {
      if (w <= 0 || h <= 0) continue
      const piece: UiPieceRect = { from: [x, y], to: [dx, dy], size: [w, h] }
      if (sw !== w || sh !== h) piece.sourceSize = [sw, sh]
      result.push(piece)
    }
  }
  return result
}

/** Pixels of the full bar that show; at least one while anything is left. */
export const barCut = (width: number, share: number, scale = 1): number => share <= 0 ? 0 : Math.min(width, Math.max(scale, Math.round(width * share)))

export const LIGHT_INK = '#f4ead6'
export const DARK_INK = '#241f2b'
/** Text over a box: light on a dark middle and dark on a light one. */
export function inkOver(rgba: ArrayLike<number>, source: readonly [number, number], slice: UiSlice): string {
  let sum = 0, count = 0
  for (let y = slice[1]; y < source[1] - slice[3]; y++) for (let x = slice[0]; x < source[0] - slice[2]; x++) {
    const at = (y * source[0] + x) * 4
    if (rgba[at + 3] === 0) continue
    sum += rgba[at] * 0.299 + rgba[at + 1] * 0.587 + rgba[at + 2] * 0.114
    count++
  }
  return count && sum / count > 140 ? DARK_INK : LIGHT_INK
}

/** A UI set the game screen offers: one in the game, the app's own, or one sent from aixel and not copied yet. */
export interface UiSet {
  /** `game:<folder>`, `basic` or `aixel:<asset id>`. */
  key: string
  name: string
  /** Folder under assets/ui once it is in the game. */
  folder: string | null
  display?: 'smooth'
  parts: UiParts
  /** File name → data URL. */
  images: Record<string, string>
  aixel?: { assetId: string; exportVersion: number }
}
export const uiScale = (set: Pick<UiSet, 'display'>): number => set.display === 'smooth' ? 4 : 1
export interface GameScreenLook { sets: UiSet[]; problems: string[] }
