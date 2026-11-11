import { useEffect, useRef, useState } from 'react'
import type { PixelPos, SpriteSheet } from '../../shared/types'

const NONE: PixelPos[] = []

export function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',')
  const type = url.slice(5, url.indexOf(';'))
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type })
}

/**
 * Decodes a sheet data URL without color-space conversion, so drawn pixels and pixel lookups use the
 * file's raw RGB (the same values the main process checked). null until decoded.
 */
export function useSheetBitmap(src: string | null): ImageBitmap | null {
  const [loaded, setLoaded] = useState<{ src: string; bitmap: ImageBitmap } | null>(null)
  useEffect(() => {
    if (!src) return
    let alive = true
    void createImageBitmap(dataUrlToBlob(src), { colorSpaceConversion: 'none' }).then((bitmap) => {
      if (alive) setLoaded({ src, bitmap })
    })
    return () => {
      alive = false
    }
  }, [src])
  return loaded?.src === src ? loaded.bitmap : null
}

/** Largest scale that fits one frame in a `box`-px square; whole numbers when enlarging. */
export function fitScale(sheet: SpriteSheet, box: number): number {
  const fit = Math.min(box / sheet.frameWidth, box / sheet.frameHeight)
  return fit >= 1 ? Math.floor(fit) : fit
}

/** The bitmap's raw RGBA (decoded without color-space conversion); null without a 2D context. */
export function readPixels(bitmap: ImageBitmap): Uint8ClampedArray | null {
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0)
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data
}

/** Every sheet pixel whose RGBA passes `match`, as frame-relative positions (frame 1-based). */
export function findPixels(
  bitmap: ImageBitmap,
  sheet: SpriteSheet,
  match: (r: number, g: number, b: number, a: number) => boolean
): PixelPos[] {
  const data = readPixels(bitmap)
  if (!data) return NONE
  const found: PixelPos[] = []
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      const i = (y * bitmap.width + x) * 4
      if (!match(data[i], data[i + 1], data[i + 2], data[i + 3])) continue
      found.push({ frame: Math.floor(x / sheet.frameWidth) + 1, x: x % sheet.frameWidth, y })
    }
  }
  return found
}

/** Outline like Main.dc.html: a 1.8px square around the pixel, black 0.45 under white 0.2 (sprite-pixel units). */
function strokeOutlines(ctx: CanvasRenderingContext2D, pixels: PixelPos[], pad: number, scale: number): void {
  const size = 1.8 * scale
  for (const [color, width] of [
    ['#000000', 0.45],
    ['#ffffff', 0.2]
  ] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = width * scale
    for (const p of pixels) ctx.strokeRect((pad + p.x - 0.4) * scale, (pad + p.y - 0.4) * scale, size, size)
  }
}

interface FrameCanvasProps {
  /** The sheet, or one computed frame (then `frame` is 0). */
  bitmap: CanvasImageSource | null
  sheet: SpriteSheet
  /** 0-based frame index. */
  frame: number
  /** CSS pixels per sprite pixel (nearest-neighbor; averaged below one device pixel). */
  scale: number
  /** Margin in sprite pixels around the frame, room for outlines at the edges. */
  pad?: number
  /** Pixels of this frame to outline. */
  outline?: PixelPos[]
  /** Accessible name; without it the canvas is decorative. */
  label?: string
  /** Generated source cell, fitted uniformly into the frame canvas; never fit its opaque bounds. */
  sourceRect?: { x: number; y: number; width: number; height: number }
}

/** One sprite frame on a canvas, crisp at any devicePixelRatio. */
export function FrameCanvas({ bitmap, sheet, frame, scale, pad = 0, outline = NONE, label, sourceRect }: FrameCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const width = Math.round((sheet.frameWidth + pad * 2) * scale)
  const height = Math.round((sheet.frameHeight + pad * 2) * scale)

  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.canvas.width = Math.round(width * dpr)
    ctx.canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // Nearest-neighbor below one device pixel per sprite pixel would keep 1 of every few pixels; average them instead.
    ctx.imageSmoothingEnabled = sourceRect !== undefined || scale * dpr < 1
    ctx.imageSmoothingQuality = 'high'
    if (!bitmap) return
    const { frameWidth: fw, frameHeight: fh } = sheet
    if (sourceRect) {
      const fit = Math.min(fw / sourceRect.width, fh / sourceRect.height)
      const [w, h] = [sourceRect.width * fit, sourceRect.height * fit]
      ctx.drawImage(bitmap, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
        (pad + (fw - w) / 2) * scale, (pad + (fh - h) / 2) * scale, w * scale, h * scale)
      return
    }
    ctx.drawImage(bitmap, frame * fw, 0, fw, fh, pad * scale, pad * scale, fw * scale, fh * scale)
    strokeOutlines(ctx, outline, pad, scale)
  }, [bitmap, sheet, frame, scale, pad, outline, width, height, sourceRect])

  return (
    <canvas
      ref={ref}
      style={{ display: 'block', flex: 'none', width, height }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  )
}
