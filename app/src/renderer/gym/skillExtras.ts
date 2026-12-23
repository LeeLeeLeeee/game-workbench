import type { ArenaShape, ArenaShot } from '../../shared/arena'
import type { CombatView, SkillFile } from '../../shared/play/types'

/** The same as workbench_play.gd: one copy of the character this often, each gone after this long. */
const TRAIL_EVERY_MS = 45, TRAIL_MS = 225
const WARN = '242, 120, 75'

/** 예고: where the attack on show will land. */
export function drawWarning(ctx: CanvasRenderingContext2D, shapes: ArenaShape[], time: number): void {
  if (!shapes.length) return
  ctx.save()
  ctx.fillStyle = `rgba(${WARN}, ${0.25 + 0.1 * Math.sin(time / 60)})`
  ctx.strokeStyle = `rgba(${WARN}, 0.8)`
  ctx.lineWidth = 1
  for (const shape of shapes) {
    ctx.beginPath()
    if (shape.kind === 'circle') ctx.arc(shape.x, shape.y, shape.radius, 0, Math.PI * 2)
    else shape.corners.forEach(({ x, y }, i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.closePath(); ctx.fill(); ctx.stroke()
  }
  ctx.restore()
}

/** 잔상: the moments a copy was left that still shows at `at`, oldest first. `clock` is the cast's own time. */
export function trailStamps<T extends { time: number }>(skill: SkillFile, durations: number[], poses: readonly T[], at: number, clock: (pose: T) => number | undefined): { pose: T; alpha: number }[] {
  const trail = skill.combat?.trail
  if (!trail) return []
  const end = Math.min(trail.toMs, durations.reduce((sum, ms) => sum + ms, 0)), stamps: { pose: T; alpha: number }[] = []
  let next = trail.fromMs, before = -Infinity
  for (const pose of poses) {
    if (pose.time > at) break
    const now = clock(pose)
    if (now === undefined) continue
    if (now < before) next = trail.fromMs
    before = now
    if (now < next || now >= end) continue
    next = trail.fromMs + (Math.floor((now - trail.fromMs) / TRAIL_EVERY_MS) + 1) * TRAIL_EVERY_MS
    const left = 1 - (at - pose.time) / TRAIL_MS
    if (left > 0) stamps.push({ pose, alpha: 0.6 * left })
  }
  return stamps
}

/** Draws a shot's picture turned the way it flies (a fan or a shot at the mouse) and at its height (views from above). */
export function atShot(ctx: CanvasRenderingContext2D, skill: SkillFile, view: CombatView, shot: Pick<ArenaShot, 'x' | 'y' | 'vx' | 'vy'>, draw: () => void): void {
  const { shots, aim, shotHeight = 0 } = skill.combat ?? {}
  const height = view === 'top' ? shotHeight : 0, turn = shots || aim ? shot.vx < 0 ? Math.atan2(-shot.vy, -shot.vx) : Math.atan2(shot.vy, shot.vx) : 0
  if (!height && !turn) return draw()
  ctx.save()
  ctx.translate(shot.x, shot.y - height)
  ctx.rotate(turn)
  ctx.translate(-shot.x, -shot.y)
  draw()
  ctx.restore()
}
