export interface EffectBakeInput {
  effectId: string
  seed: number
  sampleMs: number
  paletteContext?: { attacker?: readonly string[] }
}

export interface BakedEffectLayer {
  id: string
  png: string
  spriteFrames: string
  cellWidth: number
  cellHeight: number
  columns: number
  frameCount: number
  durations: number[]
  anchor: { x: number; y: number }
  loop: boolean
  lasts?: import('./play/types').EffectLasts
  blend?: 'add'
  display?: 'smooth'
  resolution?: number
}

export interface EffectBakeRecord {
  effectId: string
  sourceHash: string
  effectFileHash: string
  rendererVersion: number
  bakedAt: string
  seed: number
  sampleMs: number
  resolution: 1
  palettes: { game?: readonly string[]; attacker?: readonly string[] }
  layers: BakedEffectLayer[]
  warnings: { layerId: string; reason: string }[]
}

export type EffectBakeStatus = { latest: EffectBakeRecord | null; matches: boolean }
export interface EffectBakePreview {
  layers: { id: string; image: string; pixelated: boolean }[]
  emptyReason?: string
}

export type EffectBakeResult = { ok: true; record: EffectBakeRecord; preview: EffectBakePreview } | { ok: false; message: string }
