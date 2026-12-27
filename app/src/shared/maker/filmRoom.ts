import type { Point } from './projection'

export interface FilmLayer {
  file: string
  at: Point
  speed: number
  plane: 'back' | 'front' | number
  repeat?: 'x'
  durations?: number[]
}
export interface FilmPreview {
  game: string
  room: string
  edition: number
  view: string
  size: Point
  revision: string
  notes: string[]
  layers: FilmLayer[]
  pictures: Record<string, string>
}

export function firstAxis(value: number, limit: number): number {
  return limit <= 0 ? Math.round(limit / 2) : Math.max(0, Math.min(limit, Math.round(value)))
}
