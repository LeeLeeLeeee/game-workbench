import { isScreenFont, isScreenUi, type ScreenFont, type ScreenUi } from './screenUi'
import { isRecord } from './validators'

export const GAME_SCREEN_FILE = 'workbench-screen.json'
export const SCREEN_PIECES = ['health', 'boss', 'coin', 'key', 'ammo', 'minimap', 'damageNumbers'] as const
export const AUTO_COUNTERS = ['health', 'ammo', 'boss', 'collection'] as const
export type AutoCounter = typeof AUTO_COUNTERS[number]
export type ScreenPiece = typeof SCREEN_PIECES[number]
export type ScreenAnchor = Partial<Record<'left' | 'right' | 'center' | 'top' | 'bottom', number>>
type Placed = { at: ScreenAnchor }
export type StartScreen = { title: string; play?: string; background?: string; logo?: string; disabled?: true }
export const startPicturePath = (hash: string) => `generated/workbench_screen/${hash}.png`
export type GameScreen = {
  version: 1
  /** Keep placed pieces intact while hidden. Omit when empty so older apps can read the layout. */
  hidden?: Partial<Record<AutoCounter, true>>
  health?: Placed & { style: 'hearts' | 'bar' | 'number'; width?: number; /** Of a bar. */ height?: number; image?: string }
  boss?: Placed & { width: number; /** Of the bar alone, without the name. */ height?: number }
  coin?: Placed & { image?: string }
  key?: Placed & { image?: string }
  /** Shows by itself while a weapon that counts shots is held. Kept only once it is moved or given a picture: an older app refuses the whole file. */
  ammo?: Placed & { image?: string }
  minimap?: Placed & { width: number }
  damageNumbers?: true
  pause?: true
  hideHealthInTalk?: true
  start?: StartScreen
  /** What the end of the game says. Kept only when it differs from DEFAULT_END_TEXT: an older app refuses the whole file. */
  end?: { text: string }
  /** Drawn parts of UI sets in the game (assets/ui/<set>) and the pixel font (assets/fonts/<id>). A game without them looks as before (W209). */
  ui?: ScreenUi
  font?: ScreenFont
}

export function withCounterHidden(layout: GameScreen, key: AutoCounter, hide: boolean): GameScreen {
  const { hidden, ...rest } = layout
  const next = { ...hidden }
  if (hide) next[key] = true
  else delete next[key]
  return Object.keys(next).length ? { ...rest, hidden: next } : rest
}

/** As room_end.gd and screen_layout.gd. */
export const DEFAULT_END_TEXT = '끝까지 왔습니다'
export const END_AGAIN = '처음부터 다시'
export const MAX_END_TEXT = 40
const isEndText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= MAX_END_TEXT && !/[\r\n]/.test(value)

export function withEndText({ end: _, ...layout }: GameScreen, words: string): GameScreen {
  const text = words.trim()
  return isEndText(text) && text !== DEFAULT_END_TEXT ? { ...layout, end: { text } } : layout
}

const whole = (value: unknown, minimum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum

export function isScreenImage(value: unknown): value is string {
  return typeof value === 'string' && /\.png$/i.test(value) &&
    !/[\\:\x00-\x1f]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..')
}

function startLine(value: unknown, limit: number): boolean {
  return typeof value === 'string' && !!value.trim() && !/[\r\n]/.test(value) && Array.from(value).length <= limit
}

function isAnchor(value: unknown): value is ScreenAnchor {
  if (!isRecord(value) || Object.keys(value).length !== 2) return false
  const axis = (names: string[]) => {
    const present = names.filter(name => Object.hasOwn(value, name))
    return present.length === 1 && whole(value[present[0]], present[0] === 'center' ? Number.MIN_SAFE_INTEGER : 0)
  }
  return axis(['left', 'center', 'right']) && axis(['top', 'bottom'])
}

export function readGameScreen(raw: unknown): GameScreen | null {
  if (!isRecord(raw) || raw.version !== 1) return null
  for (const [key, piece] of Object.entries(raw)) {
    if (key === 'version') continue
    if ((key === 'damageNumbers' || key === 'pause' || key === 'hideHealthInTalk') && piece === true) continue
    if (key === 'ui' && isScreenUi(piece)) continue
    if (key === 'font' && isScreenFont(piece)) continue
    if (key === 'hidden') {
      if (!isRecord(piece) || !Object.keys(piece).length ||
        Object.entries(piece).some(([name, value]) => !AUTO_COUNTERS.some(counter => counter === name) || value !== true)) return null
      continue
    }
    if (key === 'start') {
      if (!isRecord(piece) || !startLine(piece.title, 20)) return null
      for (const [field, value] of Object.entries(piece)) {
        if (field === 'title' || (field === 'disabled' && value === true)) continue
        if ((field === 'background' || field === 'logo') && isScreenImage(value)) continue
        if (field === 'play' && startLine(value, 16)) continue
        return null
      }
      continue
    }
    if (key === 'end') {
      if (!isRecord(piece) || Object.keys(piece).length !== 1 || !isEndText(piece.text)) return null
      continue
    }
    if (!isRecord(piece) || !isAnchor(piece.at)) return null
    if (key === 'boss' || key === 'minimap') {
      if (!whole(piece.width, 1) || Object.keys(piece).some(field => !['at', 'width', ...(key === 'boss' ? ['height'] : [])].includes(field)) ||
        (Object.hasOwn(piece, 'height') && !whole(piece.height, 1))) return null
    } else if (key === 'health' || key === 'coin' || key === 'key' || key === 'ammo') {
      const fields = key === 'health' ? ['at', 'style', 'width', 'height', 'image'] : ['at', 'image']
      if (Object.keys(piece).some(field => !fields.includes(field))) return null
      if (Object.hasOwn(piece, 'image') && !isScreenImage(piece.image)) return null
      if (key === 'health' && ((piece.style !== 'hearts' && piece.style !== 'bar' && piece.style !== 'number') ||
        (Object.hasOwn(piece, 'width') && !whole(piece.width, 1)) || (Object.hasOwn(piece, 'height') && !whole(piece.height, 1)))) return null
    } else return null
  }
  return raw as GameScreen
}

export function screenPosition(at: ScreenAnchor, screen: readonly [number, number], size: readonly [number, number]): [number, number] {
  const [freeX, freeY] = screen.map((dimension, axis) => Math.max(0, dimension - size[axis]))
  const x = at.center !== undefined ? freeX / 2 + at.center : at.left ?? freeX - (at.right ?? 0)
  return [Math.round(Math.max(0, Math.min(freeX, x))), Math.round(Math.max(0, Math.min(freeY, at.top ?? freeY - (at.bottom ?? 0))))]
}

export function screenAnchor(
  position: readonly [number, number], screen: readonly [number, number], size: readonly [number, number], snap: boolean,
): ScreenAnchor {
  const [freeX, freeY] = screen.map((dimension, axis) => Math.max(0, Math.round(dimension - size[axis])))
  const x = Math.round(Math.max(0, Math.min(freeX, position[0])))
  const y = Math.round(Math.max(0, Math.min(freeY, position[1])))
  return {
    ...(snap ? { center: 0 } : x <= freeX - x ? { left: x } : { right: freeX - x }),
    ...(y <= freeY - y ? { top: y } : { bottom: freeY - y }),
  }
}
