// Bundled into Chromium by the comparison test so it exercises the application's WebGL renderer.
import { EffectRenderer } from '../../src/renderer/assets/effects/EffectCanvas'
import type { AssetEffect } from '../../src/shared/assetEffects'

export interface PreviewInput {
  source: string
  frame: { x: number; y: number; width: number; height: number }
  effects: AssetEffect[]
  timeMs: number
  flipH: boolean
  flipV: boolean
  scale: number
}

export async function capture(input: PreviewInput): Promise<string> {
  const image = await createImageBitmap(await (await fetch(input.source)).blob(), { premultiplyAlpha: 'none' })
  const canvas = document.createElement('canvas')
  const renderer = new EffectRenderer(canvas)
  try {
    renderer.draw(image, input.frame, input.effects, input.timeMs)
    const flat = document.createElement('canvas')
    flat.width = canvas.width * input.scale
    flat.height = canvas.height * input.scale
    const ctx = flat.getContext('2d')!
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, flat.width, flat.height)
    ctx.imageSmoothingEnabled = false
    ctx.translate(input.flipH ? flat.width : 0, input.flipV ? flat.height : 0)
    ctx.scale(input.flipH ? -input.scale : input.scale, input.flipV ? -input.scale : input.scale)
    ctx.drawImage(canvas, 0, 0)
    return flat.toDataURL('image/png').split(',')[1]
  } finally {
    renderer.dispose()
    image.close()
  }
}
