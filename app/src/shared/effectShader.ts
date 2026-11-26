import type { AssetEffect, FogValues, ShakeValues } from './assetEffects'

export type EffectChain = (effects: readonly AssetEffect[], probeId?: string | null) => string
export type GodotEffectShader = (effects: readonly AssetEffect[], frameWidth: number, frameHeight: number) => string

export function shakeOffset(values: ShakeValues, timeMs: number): number {
  return Math.floor(values.amount * Math.sin(2 * Math.PI * values.rate * timeMs / 1000) + 0.5)
}

/** Signed horizontal displacement, in picture pixels. */
export function fogShift(values: FogValues, timeMs: number): number {
  return (values.direction === 'right' ? 1 : -1) * Math.floor(values.speed * timeMs / 1000)
}

export function effectMargin(effects: readonly AssetEffect[]): number {
  return effects.reduce((margin, e) => {
    if (!e.on || e.kind === 'fog') return margin
    return margin + Math.ceil(e.kind === 'shake' ? e.values.amount : e.values.radius)
  }, 0)
}

export function brightPixelCount(rgba: ArrayLike<number>, w: number, h: number, thresholdPct: number): number {
  let count = 0
  for (let i = 0; i < w * h * 4; i += 4) {
    const brightness = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
    if (rgba[i + 3] > 0 && brightness > thresholdPct * 2.55) count++
  }
  return count
}

// Shared shader API: effectChainGlsl and webglEffectFragment implement EffectChain.
// godotEffectShader implements GodotEffectShader.
