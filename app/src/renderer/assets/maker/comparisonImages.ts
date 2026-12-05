import { useEffect, useState } from 'react'
import type { StepCheck } from '../../../shared/maker/files'
import { dataUrlToBlob, readPixels } from '../sprite'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface ComparisonImage extends Rect {
  src: string
  silhouette: Rect | null
  pixels: Uint8ClampedArray | null
}

async function loadImage(gameId: string, char: string, file: string | null, findSilhouette: boolean, keepPixels: boolean): Promise<ComparisonImage | null> {
  if (file === null) return null
  try {
    const src = await window.wb.makerImage(gameId, char, file)
    if (src === null) return null
    const bitmap = await createImageBitmap(dataUrlToBlob(src), { colorSpaceConversion: 'none' })
    try {
      const { width, height } = bitmap
      const data = findSilhouette || keepPixels ? readPixels(bitmap) : null
      return { src, x: 0, y: 0, width, height, silhouette: findSilhouette ? alphaBounds(data, width, height) : null, pixels: keepPixels ? data : null }
    } finally {
      bitmap.close()
    }
  } catch {
    return null
  }
}

/** A sheet has no single silhouette to align. Keep its existing review when no body crop is available. */
export function isComparisonDesign(file: string | null | undefined): file is string {
  return !!file && (/\.main\.png$/i.test(file) || !/(^|\/)sheet[-.]/i.test(file))
}

export function useComparisonImages(gameId: string, char: string, version: string, design: string | null, pixel: string | null, base: string | null) {
  const key = JSON.stringify([gameId, char, version, design, pixel, base])
  const [loaded, setLoaded] = useState<{ key: string; design: ComparisonImage | null; pixel: ComparisonImage | null; base: ComparisonImage | null } | null>(null)
  useEffect(() => {
    if (pixel === null && base === null) return
    let alive = true
    void Promise.all([loadImage(gameId, char, design, true, false), loadImage(gameId, char, pixel, design !== null, true), loadImage(gameId, char, base, false, true)])
      .then(([designImage, pixelImage, baseImage]) => {
        if (alive) setLoaded({ key, design: designImage, pixel: pixelImage, base: baseImage })
      })
    return () => { alive = false }
  }, [key, gameId, char, design, pixel, base])
  return loaded?.key === key ? loaded : null
}

function alphaBounds(data: Uint8ClampedArray | null, width: number, height: number): Rect | null {
  if (data === null) return null
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x) + 3] < 128) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  return right < left ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

export function alignDesign(design: ComparisonImage, pixel: ComparisonImage) {
  const before = design.silhouette
  const after = pixel.silhouette
  if (!before || !after) return null
  const scale = after.height / before.height
  const width = before.width * scale
  const x = after.x + (after.width - width) / 2
  // The visible heights are equal. Both bottom alignment and vertical centre alignment put their tops here.
  const y = after.y
  return {
    image: { ...design, x: x - before.x * scale, y: y - before.y * scale, width: design.width * scale, height: design.height * scale },
    silhouette: { x, y, width, height: after.height }
  }
}

export function boundsOf(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return {
    x, y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y
  }
}

export function warningRegions(check: StepCheck, base: ComparisonImage | null): Rect[] {
  if (!base || !['outlineClumps', 'strayPixels', 'nearColours'].includes(check.id)) return []
  const size = check.id === 'outlineClumps' ? 2 : 1
  return (check.cells ?? []).filter(([x, y]) => x + size <= base.width && y + size <= base.height)
    .map(([x, y]) => ({ x, y, width: size, height: size }))
}
