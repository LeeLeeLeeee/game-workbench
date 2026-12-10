import {
  dustAt, resolveEffectColor, ringAt, rng, sparksAt, type ColorStop, type CurvePoint, type EffectBody, type EffectLayer, type EffectPalettes,
  type LinesParams, type OrbParams, type SlashParams, type StreakParams
} from './playAssets'

import { paintStroke } from './effectStroke'

export const effectMirrored = (directionX: number, flip = true): boolean => flip && directionX < 0

export type EffectPoint = { x: number; y: number }
export type PaintPixel = (x: number, y: number, width: number, height: number, color: string, alpha: number) => void

export const pixelOpacity = (alpha: number): number => Math.max(0, Math.min(1, alpha))

function interpolate<T extends { t: number }>(points: readonly T[], t: number): { start: T; end: T; ratio: number } {
  const index = points.findIndex((point, i) => i > 0 && point.t >= t)
  const end = points[index < 0 ? points.length - 1 : index]
  const start = points[index < 0 ? points.length - 2 : index - 1]
  return { start, end, ratio: (t - start.t) / (end.t - start.t) }
}

function curveValue(points: readonly CurvePoint[] | undefined, t: number): number | undefined {
  if (!points) return undefined
  const { start, end, ratio } = interpolate(points, t)
  return start.value + (end.value - start.value) * ratio
}

function rampColor(points: readonly ColorStop[] | undefined, t: number, palettes: EffectPalettes): string | undefined {
  if (!points) return undefined
  const { start, end, ratio } = interpolate(points, t)
  const a = resolveEffectColor(start.color, palettes)
  const b = resolveEffectColor(end.color, palettes)
  if (!a || !b) return undefined
  return '#' + [1, 3, 5].map((i) => {
    const first = Number.parseInt(a.slice(i, i + 2), 16)
    const last = Number.parseInt(b.slice(i, i + 2), 16)
    return Math.round(first + (last - first) * ratio).toString(16).padStart(2, '0')
  }).join('')
}

export function layerPaint(layer: EffectLayer, age: number, life: number, palettes: EffectPalettes) {
  const t = Math.min(1, age / life)
  return {
    scale: layer.scale * (curveValue(layer.curves?.size, t) ?? 1),
    alpha: curveValue(layer.curves?.opacity, t),
    color: rampColor(layer.colorRamp, t, palettes)
  }
}

/** Pixel ring: one world pixel per step around the circle; `squash` is the vertical ratio. */
export function ringPixels(cx: number, cy: number, r: number, squash: number, pixel: (x: number, y: number) => void): void {
  if (!Number.isFinite(r)) return
  const steps = Math.max(12, Math.min(8192, Math.round(r * 7)))
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    pixel(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * squash))
  }
}

// ── E5 새 재료: 한 월드 픽셀씩. 같은 칸을 두 번 칠해 진하기가 겹치지 않도록 칸마다 가장 진한 값 하나만 낸다. ──

type Dot = (x: number, y: number, alpha: number) => void
function dots(emit: (dot: Dot) => void, paint: (x: number, y: number, alpha: number) => void): void {
  const seen = new Map<string, { x: number; y: number; alpha: number }>()
  emit((x, y, alpha) => {
    const key = `${x},${y}`
    const old = seen.get(key)
    if (!old || old.alpha < alpha) seen.set(key, { x, y, alpha })
  })
  for (const dot of seen.values()) paint(dot.x, dot.y, dot.alpha)
}
const rad = (deg: number): number => (deg * Math.PI) / 180

/** 휘두르기 궤적: 머리는 sweep% 동안 fromDeg → toDeg로 가고, 꼬리는 머리 뒤를 따라와 남은 시간에 머리까지 줄어든다. 머리 쪽이 두껍다. */
export function slashDots(p: SlashParams, age: number, x0: number, y0: number, scale: number, flip: boolean, dot: Dot): void {
  if (age < 0 || age >= p.lifeMs) return
  const sweepMs = Math.max(1, (p.lifeMs * p.sweep) / 100)
  const span = p.toDeg - p.fromDeg
  const head = p.fromDeg + span * Math.min(1, age / sweepMs)
  const lag = span * 0.7
  const rest = age < sweepMs ? 1 : 1 - (age - sweepMs) / Math.max(1, p.lifeMs - sweepMs)
  const behind = head - lag * rest
  const tail = span > 0 ? Math.max(p.fromDeg, behind) : Math.min(p.fromDeg, behind)
  const fade = age < sweepMs ? 1 : 0.4 + 0.6 * rest
  const r = p.radius * scale
  const thick = Math.max(1, Math.round(p.thickness * scale))
  const dir = flip ? -1 : 1
  const steps = Math.max(4, Math.ceil(Math.abs(rad(head - tail)) * r * 1.5))
  for (let i = 0; i <= steps; i++) {
    const u = i / steps
    const a = rad(tail + (head - tail) * u)
    const w = Math.max(1, Math.round(thick * (0.25 + 0.75 * u)))
    for (let k = 0; k < w; k++) {
      const rr = r - k
      dot(Math.round(x0 + Math.cos(a) * rr * dir), Math.round(y0 + Math.sin(a) * rr * (p.squash / 100)), fade * (0.35 + 0.65 * u))
    }
  }
}

/** 충격선: 선마다 시드로 조금씩 다른 각도·길이. 바깥으로 밀려나며 짧아지고 옅어진다. 퍼짐 360°면 둘레 전체, 아니면 앞을 가운데로. */
export function linesDots(p: LinesParams, age: number, x0: number, y0: number, scale: number, seed: number, flip: boolean, dot: Dot): void {
  if (age < 0 || age >= p.lifeMs) return
  const random = rng(seed * 17 + 3)
  const q = age / p.lifeMs
  const dir = flip ? -1 : 1
  for (let i = 0; i < p.count; i++) {
    const slot = p.spreadDeg / p.count
    const base = p.spreadDeg >= 360 ? i * slot : -p.spreadDeg / 2 + slot * (i + 0.5)
    const a = rad(base + (random() - 0.5) * slot * 0.6)
    const stretch = 0.7 + random() * 0.6
    const from = (p.inner + (p.speed * age) / 1000) * scale
    const length = p.length * stretch * (1 - q) * scale
    for (let d = 0; d <= length; d++) dot(Math.round(x0 + Math.cos(a) * (from + d) * dir), Math.round(y0 + Math.sin(a) * (from + d)), 1 - q * q)
  }
}

/** 투사체 몸통: 꽉 찬 픽셀 원, 안쪽 절반은 core 색. 맥동은 반지름을 사인으로 키우고 줄인다. */
export function orbDots(p: OrbParams, age: number, x0: number, y0: number, scale: number, dot: (x: number, y: number, core: boolean) => void): void {
  if (age < 0 || age >= p.lifeMs) return
  const r = Math.max(0.5, p.radius * scale * (1 + (p.pulse / 100) * 0.5 * Math.sin((2 * Math.PI * age) / p.pulseMs)))
  const reach = Math.ceil(r)
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const d2 = dx * dx + dy * dy
    if (d2 <= r * r + 0.25) dot(x0 + dx, y0 + dy, d2 <= (r * 0.5) ** 2)
  }
}

/** 투사체 꼬리: 나아가는 방향(flip이면 왼쪽)의 반대쪽으로 끌리는 줄. 끝으로 갈수록 가늘고 옅다. */
export function streakDots(p: StreakParams, age: number, x0: number, y0: number, scale: number, flip: boolean, dot: Dot): void {
  if (age < 0 || age >= p.lifeMs) return
  const length = Math.max(1, Math.round(p.length * scale))
  const thick = Math.max(1, Math.round(p.thickness * scale))
  const dir = flip ? -1 : 1
  for (let i = 1; i <= length; i++) {
    const u = i / length
    const w = Math.max(1, Math.round(thick * (1 - u * 0.6)))
    for (let k = 0; k < w; k++) dot(x0 - dir * i, y0 - Math.floor((w - 1) / 2) + k, 1 - (p.fade / 100) * u)
  }
}

export function paintMaterial(
  effect: EffectBody, age: number, origin: EffectPoint, scale: number, seed: number, flip: boolean,
  targetColors: readonly string[], color: string | undefined, alpha: number | undefined, paint: PaintPixel
): void {
  if (effect.style === 'stroke') {
    paintStroke(effect, age, origin, scale, flip, color, alpha, paint)
  } else if (effect.style === 'ring') {
    const shape = ringAt(effect.params, age, scale)
    if (!shape) return
    const ink = color ?? effect.params.color
    for (let k = 0; k < effect.params.thickness; k++) {
      ringPixels(origin.x, origin.y, Math.max(0, shape.r - k), effect.params.squash / 100,
        (x, y) => paint(x, y, 1, 1, ink, alpha ?? shape.alpha))
    }
  } else if (effect.style === 'dust') {
    for (const puff of dustAt(effect.params, age, seed, scale, flip)) {
      const r = Math.max(1, Math.round(puff.r))
      paint(Math.round(origin.x + puff.x - r), Math.round(origin.y + puff.y - r), r * 2, r * 2, color ?? effect.params.color, alpha ?? puff.alpha)
    }
  } else if (effect.style === 'sparks') {
    const colors = effect.params.colorSource === 'target' && targetColors.length ? targetColors : effect.params.colors
    for (const p of sparksAt(effect.params, age, seed, scale, flip)) {
      const ink = color ?? colors[Math.min(colors.length - 1, Math.floor(p.tone * colors.length))]
      const x = Math.round(origin.x + p.x)
      const y = Math.round(origin.y + p.y)
      if (effect.params.shape === 'star' && p.size > 1) {
        const arm = p.size - 1
        paint(x - arm, y, arm * 2 + 1, 1, ink, alpha ?? p.alpha)
        paint(x, y - arm, 1, arm * 2 + 1, ink, alpha ?? p.alpha)
      } else paint(x, y, p.size, p.size, ink, alpha ?? p.alpha)
    }
  } else if (effect.style === 'slash' || effect.style === 'lines' || effect.style === 'streak') {
    const ink = color ?? effect.params.color
    const x0 = Math.round(origin.x), y0 = Math.round(origin.y)
    dots((dot) => {
      if (effect.style === 'slash') slashDots(effect.params, age, x0, y0, scale, flip, dot)
      else if (effect.style === 'lines') linesDots(effect.params, age, x0, y0, scale, seed, flip, dot)
      else streakDots(effect.params, age, x0, y0, scale, flip, dot)
    }, (x, y, shade) => paint(x, y, 1, 1, ink, alpha ?? shade))
  } else if (effect.style === 'orb') {
    const p = effect.params
    orbDots(p, age, Math.round(origin.x), Math.round(origin.y), scale, (x, y, core) => paint(x, y, 1, 1, core ? p.core : color ?? p.color, alpha ?? 1))
  }
}
