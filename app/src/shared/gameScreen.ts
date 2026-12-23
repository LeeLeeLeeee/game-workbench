import { isRecord } from './validators'

export const GAME_SCREEN_FILE = 'workbench-screen.json'
export const SCREEN_PIECES = ['health', 'boss', 'coin', 'key', 'ammo', 'minimap', 'damageNumbers'] as const
export type ScreenPiece = typeof SCREEN_PIECES[number]
export type ScreenAnchor = Partial<Record<'left' | 'right' | 'center' | 'top' | 'bottom', number>>
type Placed = { at: ScreenAnchor }
export type GameScreen = {
  version: 1
  health?: Placed & { style: 'hearts' | 'bar' | 'number'; width?: number; image?: string }
  boss?: Placed & { width: number }
  coin?: Placed & { image?: string }
  key?: Placed & { image?: string }
  /** Shows by itself while a weapon that counts shots is held. Kept only once it is moved or given a picture: an older app refuses the whole file. */
  ammo?: Placed & { image?: string }
  minimap?: Placed & { width: number }
  damageNumbers?: true
}

const whole = (value: unknown, minimum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum

export function isScreenImage(value: unknown): value is string {
  return typeof value === 'string' && /\.png$/i.test(value) &&
    !/[\\:\x00-\x1f]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..')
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
    if (key === 'damageNumbers' && piece === true) continue
    if (!isRecord(piece) || !isAnchor(piece.at)) return null
    if (key === 'boss' || key === 'minimap') {
      if (!whole(piece.width, 1) || Object.keys(piece).some(field => !['at', 'width'].includes(field))) return null
    } else if (key === 'health' || key === 'coin' || key === 'key' || key === 'ammo') {
      const fields = key === 'health' ? ['at', 'style', 'width', 'image'] : ['at', 'image']
      if (Object.keys(piece).some(field => !fields.includes(field))) return null
      if (Object.hasOwn(piece, 'image') && !isScreenImage(piece.image)) return null
      if (key === 'health' && ((piece.style !== 'hearts' && piece.style !== 'bar' && piece.style !== 'number') ||
        (Object.hasOwn(piece, 'width') && !whole(piece.width, 1)))) return null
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
  const [freeX, freeY] = screen.map((dimension, axis) => Math.max(0, dimension - size[axis]))
  const x = Math.round(Math.max(0, Math.min(freeX, position[0])))
  const y = Math.round(Math.max(0, Math.min(freeY, position[1])))
  return {
    ...(snap ? { center: 0 } : x <= freeX - x ? { left: x } : { right: freeX - x }),
    ...(y <= freeY - y ? { top: y } : { bottom: freeY - y }),
  }
}
