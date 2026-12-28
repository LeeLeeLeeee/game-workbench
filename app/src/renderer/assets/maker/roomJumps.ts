import { FIGHTER_DEFAULTS, type CharacterSettings } from '../../../shared/characterSettings'
import { fallStep, jumpRule, leapOf, letGo } from '../../../shared/jump'
import { isLost, moveAcross, moveDown, sideHalfWidth, standsOn } from '../../../shared/sideGround'
import type { Point } from '../../../shared/maker/projection'
import { snapSideRoomFoot, standLines, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { pathStart } from './roomPaths'

interface Ledge { left: number; right: number; y: number; reached: boolean }

/** A continuous top can be walked end to end. Try the next jump from every top we land on. */
export function roomJumps(map: RoomPlacement, settings: CharacterSettings, art: RoomSnapshot['props'] = {}) {
  const { pass, tileSize: tile } = map
  const speed = settings.speed ?? FIGHTER_DEFAULTS.speed.player
  const rule = jumpRule(settings.jump)
  const lines = standLines(map, art)
  const ground = { pass, left: 0, top: 0, lines }
  const ledges: Ledge[] = []
  for (const [row, marks] of pass.entries()) {
    for (let x = 0; x < marks.length; x++) {
      if (!'#='.includes(marks[x]) || (row && '#!'.includes(pass[row - 1][x]))) continue
      const last = ledges.at(-1)
      if (last && last.y === row * tile && last.right === x * tile) last.right += tile
      else ledges.push({ left: x * tile, right: (x + 1) * tile, y: row * tile, reached: false })
    }
  }
  for (const [left, right, y] of lines) ledges.push({ left, right, y, reached: false })
  const at = pathStart(map)
  const foot = at && snapSideRoomFoot(map, at, undefined, art)
  const start = foot && ledges.find(l => Math.floor(l.y) === foot[1] && foot[0] >= l.left && foot[0] < l.right)
  if (!start) return null
  const half = sideHalfWidth(tile)
  const arcs: Point[][] = []
  const leap = leapOf(rule, tile)
  // Move toward the landing, releasing the horizontal key over it. Use the game's body and collision rules.
  // `off`: walk off that side first and jump up to lateMs later. `hop`: let the key go at once.
  function lands(x: number, y: number, aim: number, target: Ledge, vy: number, { beside = false, off = 0, hop = false } = {}) {
    const body = { x, y }
    const arc: Point[] = [[x, y]]
    const dt = 4, stride = speed * dt / 1000
    let from = y
    if (off) {
      while (standsOn(ground, tile, body)) if (!moveAcross(ground, tile, body, off * stride)) return false
      let fall = 0
      for (let ms = dt; vy && ms <= rule.lateMs - dt; ms += dt) {
        moveAcross(ground, tile, body, off * stride)
        const step = fallStep(rule, tile, fall, dt)
        if (moveDown(ground, tile, body, step.dy) || isLost(ground, tile, body)) return false
        fall = step.vy
      }
      from = body.y
      arc.push([body.x, body.y])
    } else if (!vy) {
      while (standsOn(ground, tile, body)) {
        const dx = Math.sign(aim - body.x) * stride
        if (Math.abs(aim - body.x) < stride || !dx || !moveAcross(ground, tile, body, dx) || isLost(ground, tile, body)) return false
      }
      arc.push([body.x, y])
    }
    for (let ms = dt; ; ms += dt) {
      if (!beside || body.y <= target.y) moveAcross(ground, tile, body, Math.max(-stride, Math.min(aim - body.x, stride)))
      if (hop) vy = letGo(rule, tile, vy, from - body.y)
      const step = fallStep(rule, tile, vy, dt)
      const met = moveDown(ground, tile, body, step.dy)
      if (isLost(ground, tile, body)) return false
      if (ms % 40 === 0 || met) arc.push([body.x, body.y])
      if (met === 'floor') {
        if (body.y !== target.y || body.x + half <= target.left || body.x - half >= target.right) return false
        arcs.push(arc)
        return true
      }
      vy = met === 'ceiling' ? 0 : step.vy
      if (vy >= 0 && body.y > target.y) return false
    }
  }
  start.reached = true
  const queue = [start]
  for (const from of queue) for (const to of ledges) {
    if (to.reached || from.y - to.y > rule.cells * tile) continue
    const gap = Math.max(0, to.left - from.right, from.left - to.right)
    const drop = Math.max(0, (to.y - from.y) / tile)
    const flight = rule.riseMs / 1000 * (1 + Math.sqrt(1 + drop / rule.cells))
    if (gap > speed * (flight + rule.lateMs / 1000) + 2 * half) continue
    const aim = (to.left + to.right) / 2
    // Leave room for the body where a step rises against the take-off edge.
    const above = pass[from.y / tile - 1]
    const inset = (column: number) => above?.[column] === '#' ? half : 0.5
    const x = Math.max(from.left + inset(from.left / tile - 1), Math.min(aim, from.right - inset(from.right / tile)))
    const run = to.y > from.y && (to.left >= from.right || to.right <= from.left)
    // A solid shelf can project over the take-off floor. Rise beside it before steering onto it.
    const overlap = to.y < from.y && to.left < from.right && from.left < to.right
    const beside = (at: number) => at >= from.left && at < from.right && lands(at, from.y, aim, to, -leap, { beside: true })
    // The feet can hang over the edge, and a top below this one is reached by stepping off either side.
    const fromEdge = () => [-1, 1].some(dir => {
      if (dir < 0 ? to.left >= from.right : to.right <= from.left) return false
      const body = { x, y: from.y }, clear = dir < 0 ? from.left - half : from.right + half
      moveAcross(ground, tile, body, clear - dir * 0.5 - x)
      return [aim, Math.max(to.left, Math.min(clear, to.right))].some(at => lands(body.x, from.y, at, to, -leap)
        || (rule.lowCells > 0 && lands(body.x, from.y, at, to, -leap, { hop: true }))
        || (to.y > from.y && lands(body.x, from.y, at, to, 0, { off: dir }))
        || (rule.lateMs > 0 && lands(body.x, from.y, at, to, -leap, { off: dir })))
    })
    const reached = (run && lands(x, from.y, aim, to, 0)) || lands(x, from.y, aim, to, -leap)
      || (overlap && (beside(to.left - half) || beside(to.right + half))) || fromEdge()
    if (!reached) continue
    to.reached = true
    queue.push(to)
  }
  return { ledges, arcs, start: foot, cells: rule.cells }
}
