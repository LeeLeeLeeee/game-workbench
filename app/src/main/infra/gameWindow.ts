import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectValue } from './projectGodot'

interface Size { width: number; height: number }

let workArea: (() => Size) | null = null

/** The screen's free area in physical pixels, which is what Godot counts a window in. Unset (tests): the game's own size. */
export function setWorkArea(read: () => Size): void {
  workArea = read
}

/** Part of the free area a game window may fill, so its title bar and the app behind it stay in reach. */
const SHARE = 0.85

/**
 * The game's screen times the largest whole number that fits, or null when the game does not stretch its screen: a
 * larger window would then show more of the room, not larger pixels.
 */
export function gameWindowSize(project: string, area: Size): Size | null {
  const number = (key: string): number => Number(projectValue(project, 'display', `window/size/${key}`))
  const width = number('viewport_width'), height = number('viewport_height')
  const stretched = /^"(?:viewport|canvas_items)"$/.test(projectValue(project, 'display', 'window/stretch/mode') ?? '') ||
    projectValue(project, 'workbench_pixel_screen', 'enabled') === 'true'
  if (!width || !height || !stretched) return null
  const times = Math.floor(Math.min(area.width * SHARE / width, area.height * SHARE / height))
  return times < 1 ? null : { width: width * times, height: height * times }
}

/** Godot arguments that open a game's window at a size its pixels can be seen at; the game's files stay as they are. */
export function gameWindowArgs(gamePath: string): string[] {
  const file = join(gamePath, 'project.godot')
  if (!workArea || !existsSync(file)) return []
  const size = gameWindowSize(readFileSync(file, 'utf8'), workArea())
  return size ? ['--resolution', `${size.width}x${size.height}`] : []
}
