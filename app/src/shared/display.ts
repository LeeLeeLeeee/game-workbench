import { FieldReader } from './validators'

export interface DisplaySpec {
  display?: 'pixel' | 'smooth'
  /** Source image pixels per game pixel. */
  resolution?: number
}

export const DISPLAY_EDGE = 4096
export const MAX_RESOLUTION = 16

/** Read optional display fields and omit their defaults from the saved object. */
export function readDisplay(source: Record<string, unknown>, problems: string[], path: string): DisplaySpec {
  const reader = new FieldReader(source, problems, path)
  const display = source.display === undefined ? 'pixel' : reader.oneOf('display', ['pixel', 'smooth'])
  const resolution = source.resolution === undefined ? 1 : reader.num('resolution', 1, display === 'pixel' ? 1 : MAX_RESOLUTION,
    display === 'pixel' ? '픽셀 그림의 해상도는 1이어야 합니다' : undefined)
  return display === 'pixel' ? {} : resolution === 1 ? { display } : { display, resolution }
}

type Point = { x: number; y: number }
type Size = { width: number; height: number }
export type DisplayRect = Point & Size

/** The rectangle in game pixels, before any pixel snapping. */
export function displayRect(
  image: Size & { anchor: Point; resolution?: number }, at: Point, scale = 1, flip = false
): DisplayRect {
  const k = scale / (image.resolution ?? 1)
  return {
    x: at.x - (flip ? image.width - image.anchor.x : image.anchor.x) * k,
    y: at.y - image.anchor.y * k,
    width: image.width * k,
    height: image.height * k
  }
}
