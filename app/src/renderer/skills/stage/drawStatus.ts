import { smoothSheet } from '../../assets/sprite'
import type { BodySheet } from '../../../shared/bodyBox'
import { effectLayers, materialLife, withEffectLayers, type EffectFile, type EffectLayer, type EffectPalettes } from '../../../shared/playAssets'
import { drawEffect } from '../../gym/playDraw'
import { STATUS_RAMPS, statusRamp, type SkillStatus, type StatusKind, type StatusLayer } from '../../../shared/status/status'
import { bodyColour, bodyColourKey, standOf, STATUS_PIECES, statusEffectSpot, statusFigure, statusLook, type PieceName, type StatusDot, type StatusFigure, type StatusPiece } from '../../../shared/status/statusLook'

// A character with a status on it, body and all: the ground is behind the body and the pieces are on both sides of it.
// What goes where is statusLook.ts, as in the game; this only paints it.

export { statusTop } from '../../../shared/status/statusLook'

export interface StatusArt extends BodySheet { display?: 'smooth'; bitmap: ImageBitmap }
export interface StatusDraw {
  /** The sheet on show and its pixels (readPixels of the bitmap). */
  art: StatusArt
  frame: number
  /** Its standing picture, first cut. The ice and the ground keep to it, so they do not slide while the cuts change. */
  standing?: BodySheet
  /** The feet, in game px. */
  x: number; y: number
  flip: boolean; scale: number
  status: SkillStatus
  /** ms since it began, and since it was over. The same ones always give the same picture. */
  age: number
  ended?: number
  /** This layer alone, over a faint body. */
  only?: StatusLayer
  /** What the effect of the status (`status.effect`) is drawn from; left out while it is still being read. */
  effect?: StatusEffectArt
  /** The hit flash on the body: 0–1 and `r,g,b`. */
  flash?: { strength: number; color: string }
}

export interface StatusEffectArt { file: EffectFile; sheets: ReadonlyMap<string, ImageBitmap>; palettes?: EffectPalettes }

export function statusEffectArt({ effect }: SkillStatus, files: ReadonlyMap<string, EffectFile>, sheets: StatusEffectArt['sheets'], palettes?: EffectPalettes): StatusEffectArt | undefined {
  const file = effect && files.get(effect.id)
  return file && { file, sheets, palettes }
}

/** The layers of the effect on one side of the body. Each goes round on its own, whatever it says of how long it lasts, as status_look.gd plays it. */
function drawStatusEffect(ctx: CanvasRenderingContext2D, { file, sheets, palettes }: StatusEffectArt, age: number, at: { x: number; y: number }, pass: 'behind' | 'front'): void {
  for (const layer of [...effectLayers(file)].sort((a, b) => a.order - b.order)) {
    const since = age - layer.delayMs
    if (since < 0) continue
    const once: EffectLayer = { ...layer, delayMs: 0, trigger: 'inherit', lasts: 'once' }
    drawEffect(ctx, withEffectLayers(file, [once]), since % materialLife(once), at, { seed: 1, scale: 1, flip: false, targetColors: palettes?.target ?? [], sheets, palettes, pass })
  }
}

const FAINT = 0.22
const figures = new WeakMap<BodySheet['data'], Map<string, StatusFigure | null>>()
function figureOf(art: BodySheet, frame: number): StatusFigure | null {
  const own = figures.get(art.data) ?? new Map<string, StatusFigure | null>(), key = `${frame}:${art.feet}`
  figures.set(art.data, own)
  const known = own.get(key)
  if (known !== undefined) return known
  const made = statusFigure(art, frame)
  own.set(key, made)
  return made
}

const rgbOf = (ramp: readonly string[]): number[][] => ramp.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)))
const rgb = Object.fromEntries(Object.entries(STATUS_RAMPS).map(([kind, ramp]) => [kind, rgbOf(ramp)])) as Record<StatusKind, number[][]> // Keys come from STATUS_RAMPS.

const pieces = new Map<string, OffscreenCanvas>()
function pieceOf(name: PieceName, cut: number, kind: StatusKind): OffscreenCanvas {
  const key = `${name}:${cut}`, known = pieces.get(key)
  if (known) return known
  const { width, height, cuts } = STATUS_PIECES[name], canvas = new OffscreenCanvas(width, height), data = new ImageData(width, height)
  for (let i = 0; i < width * height; i++) if (cuts[cut][i] !== '.') data.data.set([...rgb[kind][Number(cuts[cut][i])], 255], i * 4)
  canvas.getContext('2d')?.putImageData(data, 0, 0)
  pieces.set(key, canvas)
  return canvas
}

const KEPT = 48
const bodies = new WeakMap<BodySheet['data'], Map<string, OffscreenCanvas>>()
/** One cut with the colours of the status. The last ones are kept: a big boss takes long to paint. */
function bodyOf(art: StatusArt, body: StatusFigure | null, frame: number, status: SkillStatus | null, age: number): OffscreenCanvas {
  const own = bodies.get(art.data) ?? new Map<string, OffscreenCanvas>(), key = `${frame}:${art.feet}:${body && status ? bodyColourKey(body, status, age) : ''}`
  bodies.set(art.data, own)
  const known = own.get(key)
  if (known) return known
  const colours = status && (status.effect ? rgbOf(statusRamp(status)) : rgb[status.kind])
  const { frameWidth: width, frameHeight: height, frameCount } = art, cell = new ImageData(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width * frameCount + frame * width + x) * 4, to = (y * width + x) * 4
    const [r, g, b, a] = art.data.subarray(from, from + 4)
    if (a === 0) continue
    const colour = body && status ? bodyColour(body, status, age, x, y, r, g, b) : -1
    cell.data.set(colour < 0 || !colours ? [r, g, b, a] : [...colours[colour], a], to)
  }
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')?.putImageData(cell, 0, 0)
  if (own.size >= KEPT) own.delete([...own.keys()][0])
  own.set(key, canvas)
  return canvas
}

function flashed(body: OffscreenCanvas, flash: StatusDraw['flash']): OffscreenCanvas {
  if (!flash || flash.strength <= 0) return body
  const canvas = new OffscreenCanvas(body.width, body.height), ctx = canvas.getContext('2d')
  if (!ctx) return body
  ctx.drawImage(body, 0, 0)
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = `rgba(${flash.color},${flash.strength})`
  ctx.fillRect(0, 0, body.width, body.height)
  return canvas
}

export function drawStatus(ctx: CanvasRenderingContext2D, { art, frame, standing, x, y, flip, scale, status, age, ended, only, effect, flash }: StatusDraw): void {
  const body = figureOf(art, frame), { kind, layers } = status
  const still = standing && figureOf(standing, 0), stand = still ? standOf(still, -standing.frameWidth / 2) : undefined
  const look = body && statusLook(body, status, { left: -art.frameWidth / 2, flip, scale, age, ended, stand })
  const own = stand ?? (body && standOf(body, -art.frameWidth / 2))
  const spin = (pass: 'behind' | 'front'): void => {
    if (status.effect && effect && own && ended === undefined && !only) drawStatusEffect(ctx, effect, age, statusEffectSpot(own, flip, scale, status.effect.at), pass)
  }
  const wants = (layer: StatusLayer): boolean => !only || only === layer
  const dots = (list: StatusDot[]): void => {
    for (const dot of list) {
      ctx.fillStyle = STATUS_RAMPS[kind][dot.c]
      ctx.fillRect(dot.x, dot.y, 1, 1)
    }
  }
  const put = (list: StatusPiece[]): void => {
    for (const piece of list) {
      const { width } = STATUS_PIECES[piece.name], picture = pieceOf(piece.name, piece.cut, kind)
      ctx.save()
      ctx.translate(piece.flip ? piece.x + width : piece.x, piece.y)
      if (piece.flip) ctx.scale(-1, 1)
      ctx.drawImage(picture, 0, 0)
      ctx.restore()
    }
  }
  ctx.save()
  ctx.imageSmoothingEnabled = false
  // Whole px, so the body and the pieces share one grid.
  ctx.translate(Math.round(x), Math.round(y))
  if (look && wants('ground')) dots(look.ground)
  if (look && wants('attach')) put(look.back)
  spin('behind')
  ctx.save()
  if (only && !(only === 'body' && layers.body.on)) ctx.globalAlpha *= FAINT
  if (flip) ctx.scale(-1, 1)
  ctx.scale(scale, scale)
  smoothSheet(ctx, art)
  ctx.drawImage(flashed(bodyOf(art, body, frame, ended === undefined && layers.body.on && wants('body') ? status : null, age), flash), -art.frameWidth / 2, -art.feet)
  ctx.restore()
  if (look && wants('attach')) { put(look.front); dots(look.burst) }
  if (look && wants('scatter')) dots(look.scatter)
  spin('front')
  ctx.restore()
}
