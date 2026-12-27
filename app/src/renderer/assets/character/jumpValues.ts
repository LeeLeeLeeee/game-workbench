import type { CharacterSettings } from '../../../shared/characterSettings'
import { JUMP_DEFAULTS, JUMP_LIMITS, fallStep, jumpRule, leapOf, letGo, type CharacterJump } from '../../../shared/jump'
import { isLost, moveAcross, moveDown, type SideGround } from '../../../shared/sideGround'
import type { JumpPath } from './jumpPicture'

// The values 「뛰어 보기」 sets, and the curves they make. The curves step the game's own rule, so the hero lands where they end.

/** 보통 is the jump of a character without a height or a time of its own. */
export const JUMP_STARTS: readonly { name: string; cells?: number; riseMs?: number }[] = [
  { name: '가볍게', cells: 3.75, riseMs: 500 }, { name: '보통' }, { name: '묵직하게', cells: 3.25, riseMs: 320 }]

export function fitting(key: keyof CharacterJump, value: number): number {
  const { min, max, step } = JUMP_LIMITS[key]
  return Math.max(min, Math.min(max, Math.round(value / step) * step))
}

/** An undefined value is taken away. The usual height and time are never written, so such a character jumps exactly as before. */
export function changeJump(settings: CharacterSettings, change: CharacterJump): CharacterSettings {
  const { jump: before, ...rest } = settings
  const jump: CharacterJump = { ...before, ...change }
  const { cells, riseMs } = jumpRule(jump)
  if (cells === JUMP_DEFAULTS.cells && riseMs === JUMP_DEFAULTS.riseMs) { delete jump.cells; delete jump.riseMs }
  for (const key of Object.keys(JUMP_LIMITS) as (keyof CharacterJump)[]) if (jump[key] === undefined) delete jump[key]
  return Object.keys(jump).length ? { ...rest, jump } : rest
}

export const isStart = (jump: CharacterJump | undefined, start: CharacterJump): boolean => {
  const now = jumpRule(jump), then = jumpRule(start)
  return now.cells === then.cells && now.riseMs === then.riseMs
}

/** A jump at full speed until it is back at the height it left. `tapped`: the key is let go at once. */
export function jumpPath(jump: CharacterJump | undefined, tile: number, speed: number, tapped = false): JumpPath {
  const rule = jumpRule(jump), path: [number, number][] = [[0, 0]]
  let vy = -leapOf(rule, tile), y = 0
  do {
    if (tapped) vy = letGo(rule, tile, vy, -y)
    const step = fallStep(rule, tile, vy, 1)
    vy = step.vy
    y = Math.min(0, y + step.dy)
    path.push([speed * path.length / 1000, y])
  } while (y < 0)
  return path
}

/** Full-speed jump in the room, sampled every millisecond like stepStage. */
export function landingPath(jump: CharacterJump | undefined, tile: number, speed: number, ground: SideGround, start: { x: number; y: number }, way: number): JumpPath | null {
  const rule = jumpRule(jump), body = { x: start.x, y: start.y }, path: [number, number][] = [[0, 0]]
  let vy = -leapOf(rule, tile)
  for (;;) {
    moveAcross(ground, tile, body, way * speed / 1000)
    const step = fallStep(rule, tile, vy, 1), met = moveDown(ground, tile, body, step.dy)
    if (isLost(ground, tile, body)) return null
    path.push([(body.x - start.x) * way, body.y - start.y])
    if (met === 'floor') return path
    vy = met ? 0 : step.vy
  }
}

/** Off a ledge at full speed, for as long as a press still jumps. */
export function latePath(jump: CharacterJump | undefined, tile: number, speed: number): JumpPath {
  const rule = jumpRule(jump), path: [number, number][] = [[0, 0]]
  let vy = 0, y = 0
  while (path.length <= rule.lateMs) {
    const step = fallStep(rule, tile, vy, 1)
    vy = step.vy
    y += step.dy
    path.push([speed * path.length / 1000, y])
  }
  return path
}

export const topOf = (path: JumpPath): number => path.reduce((best, [, y], index) => y < path[best][1] ? index : best, 0)

/** The point of a jump this long before it lands, on its way down. */
export const beforeLanding = (path: JumpPath, ms: number): number => Math.max(topOf(path), path.length - 1 - ms)

/** The longer way down: a high ledge ends the jump too soon to pull every time on it. */
export const pullPath = (flat: JumpPath, landing: JumpPath | null | undefined): JumpPath =>
  landing && landing.length - topOf(landing) > flat.length - topOf(flat) ? landing : flat

/** The other way round: how long before landing the jump comes down past this height. */
export function msFromHeight(path: JumpPath, y: number): number {
  const top = topOf(path), at = path.findIndex((point, index) => index >= top && point[1] >= y)
  return at < 0 ? 0 : path.length - 1 - at
}
