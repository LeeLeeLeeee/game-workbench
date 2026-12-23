import { useEffect, useState } from 'react'
import type { SpriteSheet } from '../../shared/types'

/** A card picture read on its own (64 px), so the list itself reads no images. */
export function useThumb(gameId: string, source: 'make' | 'registered', name: string, version: string): SpriteSheet | null {
  const [thumb, setThumb] = useState<SpriteSheet | null>(null)
  useEffect(() => {
    let alive = true
    window.wb.assetThumb(gameId, source, name).then((next) => { if (alive) setThumb(next) }, () => undefined)
    return () => { alive = false }
  }, [gameId, source, name, version])
  return thumb
}
