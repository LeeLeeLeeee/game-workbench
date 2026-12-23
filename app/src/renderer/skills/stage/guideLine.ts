import { isSkillGuidePath, placePathPoint, pathPointAt, skillPathRange, type SkillPathLink } from '../../../shared/paths'
import { cutStarts } from '../../../shared/skillStage'
import type { Camera } from './skillPicture'

/** 미리 보기 참고선: the line from the feet as they were at its start, and where it is now. */
export function drawGuide(ctx: CanvasRenderingContext2D, { path, placement, startFrame }: SkillPathLink, durations: readonly number[], clock: number, { home, floor, zoom }: Camera, shift: number): void {
  const starts = cutStarts(durations), from = starts[startFrame]
  if (from === undefined || startFrame >= durations.length || !isSkillGuidePath(path)) return
  const { end } = skillPathRange(path, from, starts[starts.length - 1])
  const place = (point: { x: number; y: number }): { x: number; y: number } => placePathPoint(point, path, placement)
  ctx.save()
  ctx.translate(home + shift * zoom, floor)
  ctx.scale(zoom, zoom)
  ctx.strokeStyle = ctx.fillStyle = '#76e3ff'
  ctx.lineWidth = 1
  ctx.beginPath()
  path.points.map(place).forEach(({ x, y }, index) => { if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
  ctx.stroke()
  if (clock >= from && clock <= end) {
    const at = place(pathPointAt(path.points, clock - from))
    ctx.beginPath(); ctx.arc(at.x, at.y, 2, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}
