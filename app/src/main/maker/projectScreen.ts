import { existsSync, readFileSync } from 'node:fs'
import type { GameEntry } from '../../shared/contracts/shell'
import { GAME_GENRES } from '../../shared/gameGenre'
import type { Point } from '../../shared/maker/projection'
import { resolveInside } from '../infra/pathGuard'
import { projectValue } from '../infra/projectGodot'

/** The game's screen from project.godot; `fallback` (480×270 unless given) where the project does not set it. */
export function roomViewport(game: string, fallback: Point = [480, 270]): Point {
  const file = resolveInside(game, 'project.godot')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const dimension = (axis: 'width' | 'height', fallback: number) => {
    const value = Number(projectValue(text, 'display', `window/size/viewport_${axis}`))
    return value > 0 ? value : fallback
  }
  const own: Point = [dimension('width', fallback[0]), dimension('height', fallback[1])]
  // pixel_screen.gd: a size that holds 480×270 twice or more is the window's, and the game still shows 480×270, unless
  // the person chose it on the game map (own_size).
  const on = (key: string) => projectValue(text, 'workbench_pixel_screen', key) === 'true'
  return on('enabled') && !on('own_size') && Math.min(own[0] / 480, own[1] / 270) >= 2 ? [480, 270] : own
}

/** What project.godot says the game shows at once, or undefined when it says nothing. */
export function ownScreen(game: string): Point | undefined {
  const own = roomViewport(game, [0, 0])
  return own[0] > 0 && own[1] > 0 ? own : undefined
}

/** The screen a game is made for: project.godot's, else what its genre starts with. */
export function gameScreen({ path, screen, genre }: Pick<GameEntry, 'path' | 'screen' | 'genre'>): Point {
  const preset = screen ?? (genre ? GAME_GENRES[genre].screen : undefined)
  return roomViewport(path, preset && [preset.width, preset.height])
}

/** Godot's own gray as its window shows it (0.3 lands on 76) where project.godot names no color. A named one may differ by 1. */
export function gameClearColor(game: string): string {
  const file = resolveInside(game, 'project.godot')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const saved = /^Color\(([^)]*)\)/.exec(projectValue(text, 'rendering', 'environment/defaults/default_clear_color') ?? '')?.[1].split(',').map(Number) ?? []
  if (saved.length < 3 || !saved.every(Number.isFinite)) return '#4c4c4c'
  return `#${saved.slice(0, 3).map((part) => Math.round(Math.min(1, Math.max(0, part)) * 255).toString(16).padStart(2, '0')).join('')}`
}
