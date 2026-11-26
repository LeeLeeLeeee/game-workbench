// Bundled into Chromium by the comparison test so it exercises the application's WebGL renderer.
import { EffectRenderer } from '../../src/renderer/assets/effects/EffectCanvas'
import type { AssetEffect } from '../../src/shared/assetEffects'

export interface PreviewInput {
  source: string
  frame: { x: number; y: number; width: number; height: number }
  effects: AssetEffect[]
  timeMs: number
  flip: boolean
}

export async function capture(input: PreviewInput): Promise<string> {
  const image = await createImageBitmap(await (await fetch(input.source)).blob(), { premultiplyAlpha: 'none' })
  const canvas = document.createElement('canvas')
  const renderer = new EffectRenderer(canvas)
  try {
    renderer.draw(image, input.frame, input.effects, input.timeMs)
    const flat = document.createElement('canvas')
    flat.width = canvas.width
    flat.height = canvas.height
    const ctx = flat.getContext('2d')!
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, flat.width, flat.height)
    if (input.flip) { ctx.translate(flat.width, 0); ctx.scale(-1, 1) }
    ctx.drawImage(canvas, 0, 0)
    return flat.toDataURL('image/png').split(',')[1]
  } finally {
    renderer.dispose()
    image.close()
  }
}
