import { drawEquipped, smoothSheet } from '../assets/sprite'
import { itemHandFrame, type ItemHold, type MotionHand, type WeaponPoseSet } from '../../shared/weapon'
import { ringPixels } from '../../shared/effectPixels'
import type { SceneFrame, StageLayout } from './effects'
import type { MotionPartRig } from '../../shared/contracts/assets'

export interface ActorSprite {
  display?: 'smooth'
  bitmap: ImageBitmap
  frameWidth: number
  frameHeight: number
  partRig?: MotionPartRig
  held?: { display?: 'smooth'; bitmap: ImageBitmap; poseSet: WeaponPoseSet; hold?: ItemHold; hand?: MotionHand }
  /** The character's game scale (asset.json gameScale): drawn this many world pixels per sheet pixel; absent means 1. */
  scale?: number
}

/** The frame's size in world pixels, at the character's game scale. */
export function spriteSize(s: ActorSprite): { width: number; height: number } {
  const k = s.scale ?? 1
  return { width: s.frameWidth * k, height: s.frameHeight * k }
}

export interface StageDraw {
  layout: StageLayout
  attacker: ActorSprite
  target: ActorSprite
  frame: SceneFrame
  /** Colours for sparks, taken from the target's own sheet. */
  sparks: string[]
  /** prefers-reduced-motion: no stage movement, softer flashes, a border marks the shake instead. */
  reduced: boolean
  top?: boolean
  /** World-space drawing behind the actors (trails) and over them (skill effects, hitbox). */
  under?: (ctx: CanvasRenderingContext2D) => void
  over?: (ctx: CanvasRenderingContext2D) => void
}

let tint: OffscreenCanvas | null = null

/** One frame with its top-left at (x, y), at the sprite's game scale; `flash` 0–1 tints it with `color` (white = hit flash). */
export function sprite(ctx: CanvasRenderingContext2D, s: ActorSprite, frame: number, x: number, y: number, flip: boolean, flash: number, alpha = 1, color = '255,255,255'): void {
  const { frameWidth: w, frameHeight: h, held } = s
  const hand = itemHandFrame(held?.hand, frame, held?.hold)
  const cell = hand && held?.poseSet.poses[hand.pose]
  const size = cell && held ? held.bitmap.height : 0
  const dx = hand && cell ? hand.at[0] - cell.grip[0] : 0
  const dy = hand && cell ? hand.at[1] - cell.grip[1] : 0
  const left = Math.min(0, dx), top = Math.min(0, dy)
  const width = Math.max(w, dx + size) - left, height = Math.max(h, dy + size) - top

  const k = s.scale ?? 1
  // A smooth weapon in a pixel character's hand needs the screen's own pixels; everything else is composed at the sheet's.
  const fine = cell && held?.display && !s.display ? Math.max(1, Math.abs(ctx.getTransform().a) * k) : 1
  const wide = Math.ceil(width * fine), high = Math.ceil(height * fine)

  let source: CanvasImageSource = s.bitmap
  let sx = frame * w
  // Compose first so the body and the weapon share a single flash and trail opacity.
  if (held || flash > 0) {
    if (!tint || tint.width < wide || tint.height < high) {
      tint = new OffscreenCanvas(Math.max(wide, tint?.width ?? 0), Math.max(high, tint?.height ?? 0))
    }
    const t = tint.getContext('2d')
    if (t) {
      t.save()
      t.clearRect(0, 0, wide, high)
      t.scale(fine, fine)
      if (fine > 1) t.imageSmoothingEnabled = false
      const drawHeld = () => {
        if (!held || !cell) return
        if (fine > 1) smoothSheet(t, held)
        t.drawImage(held.bitmap, cell.cell * size, 0, size, size, dx - left, dy - top, size, size)
        if (fine > 1) t.imageSmoothingEnabled = false
      }
      drawEquipped(s.bitmap, !!held, hand?.layer,
        image => t.drawImage(image, sx, 0, w, h, -left, -top, w, h), drawHeld)
      if (flash > 0) {
        t.globalCompositeOperation = 'source-atop'
        t.fillStyle = `rgba(${color},${flash})`
        t.fillRect(0, 0, width, height)
        t.globalCompositeOperation = 'source-over'
      }
      t.restore()
      source = tint
      sx = 0
    }
  }
  ctx.save()
  smoothSheet(ctx, s)
  ctx.globalAlpha = alpha
  if (flip) {
    ctx.translate(x + w * k, y)
    ctx.scale(-k, k)
  } else {
    ctx.translate(x, y)
    ctx.scale(k, k)
  }
  if (source === s.bitmap) ctx.drawImage(source, sx, 0, w, h, 0, 0, w, h)
  else ctx.drawImage(source, sx, 0, width * fine, height * fine, left, top, width, height)
  ctx.restore()
}

export function ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, squash = 0.8): void {
  ringPixels(cx, cy, r, squash, (x, y) => ctx.fillRect(x, y, 1, 1))
}

/** Draws the whole stage in world pixels; `scale` = device pixels per world pixel. */
export function drawStage(ctx: CanvasRenderingContext2D, scale: number, d: StageDraw): void {
  const { layout, frame: f, reduced } = d
  const { width: W, height: H, floor } = layout
  const [ox, oy] = reduced ? [0, 0] : f.shake
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = '#0b0f15'
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, ox * scale, oy * scale)
  ctx.imageSmoothingEnabled = false

  // Room: faint grid, floor band and the floor line.
  if (!d.top) {
    ctx.fillStyle = '#111722'
    for (let x = 0; x < W; x += 8) ctx.fillRect(x, 0, 1, floor)
    for (let y = floor - 8; y > 0; y -= 8) ctx.fillRect(0, y, W, 1)
  }
  ctx.fillStyle = '#1a202a'
  const floorTop = d.top ? -16 : floor
  ctx.fillRect(-16, floorTop, W + 32, H - floorTop + 16)
  ctx.fillStyle = '#2b323d'
  ctx.fillRect(-16, floor, W + 32, 1)

  const ta = layout.target
  const at = layout.attacker

  for (const ghost of f.ghosts) sprite(ctx, d.attacker, ghost.frame, ghost.x, at.y, at.flip, 0, ghost.alpha)
  d.under?.(ctx)
  sprite(ctx, d.target, f.target.frame, f.target.x, ta.y, ta.flip, f.target.flash ? (reduced ? 0.45 : 0.88) : 0)
  sprite(ctx, d.attacker, f.attacker.frame, f.attacker.x, at.y, at.flip, 0)

  for (const puff of f.dust) {
    ctx.fillStyle = `rgba(196,188,176,${puff.alpha.toFixed(3)})`
    const r = Math.round(puff.r)
    ctx.fillRect(Math.round(puff.x - r), Math.round(puff.y - r), r * 2, r * 2)
  }
  if (f.ring) {
    ctx.fillStyle = `rgba(255,255,255,${f.ring.alpha.toFixed(3)})`
    ring(ctx, f.ring.x, f.ring.y, f.ring.r)
  }
  for (const p of f.particles) {
    ctx.fillStyle = d.sparks[Math.min(d.sparks.length - 1, Math.floor(p.tone * d.sparks.length))]
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size)
  }

  d.over?.(ctx)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (f.screenFlash > 0 && !reduced) {
    ctx.fillStyle = `rgba(255,255,255,${f.screenFlash.toFixed(3)})`
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }
  if (reduced && (f.shaking || f.screenFlash > 0)) {
    const line = Math.max(2, Math.round(scale / 2))
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = line
    ctx.strokeRect(line / 2, line / 2, ctx.canvas.width - line, ctx.canvas.height - line)
  }
}

/** The target's most used vivid opaque colours (plus white) for its sparks. */
export function sparkColors(data: Uint8ClampedArray): string[] {
  const counts = new Map<number, number>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (r + g + b < 120) continue // outlines and deep shadows read as holes, not sparks
    // Saturated colours count more, so lava sparks orange rather than rock grey.
    const weight = 0.25 + (Math.max(r, g, b) - Math.min(r, g, b)) / 255
    const key = (r << 16) | (g << 8) | b
    counts.set(key, (counts.get(key) ?? 0) + weight)
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  return [...top.map(([key]) => `#${key.toString(16).padStart(6, '0')}`), '#ffffff']
}
