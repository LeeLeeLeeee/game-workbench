// What the stage reads from pictures: each actor frame's opaque box and spark colours, and effect sheets as bitmaps.
import { useEffect, useMemo, useState } from 'react'
import type { MotionView } from '../../shared/types'
import { decodeSheet, readPixels } from '../assets/sprite'
import { frameBounds, type Box } from './effects'
import { sparkColors } from './effectsDraw'
import { decodeImage } from './playDraw'

export interface SheetInfo { bounds: (Box | null)[]; sparks: string[] }

export function useSheetInfo(bitmap: ImageBitmap | null, motion: MotionView | null): SheetInfo | null {
  return useMemo(() => {
    if (!bitmap || !motion) return null
    const data = readPixels(bitmap)
    if (!data) return null
    const { frameWidth, frameHeight, frameCount } = motion.sheet
    return { bounds: frameBounds(data, bitmap.width, frameWidth, frameHeight, frameCount), sparks: sparkColors(data) }
  }, [bitmap, motion])
}

/** Bitmaps of frame-sheet effects by effect id. */
export function useBitmaps(images: ReadonlyMap<string, string>): ReadonlyMap<string, ImageBitmap> {
  const key = sourcesKey(images)
  const [map, setMap] = useState<{ key: string; bitmaps: Map<string, ImageBitmap> }>({ key: '', bitmaps: new Map() })
  useEffect(() => {
    let alive = true
    void Promise.all([...images.entries()].map(async ([id, src]) => [id, await decodeImage(src)] as const)).then((list) => {
      if (alive) setMap({ key, bitmaps: new Map(list.flatMap(([id, bitmap]) => bitmap ? [[id, bitmap] as const] : [])) })
    })
    return () => { alive = false }
  }, [key]) // `key` summarises `images`
  return map.key === key ? map.bitmaps : EMPTY_BITMAPS
}
const EMPTY_BITMAPS: ReadonlyMap<string, ImageBitmap> = new Map()
const sourcesKey = (sources: ReadonlyMap<string, string>): string => [...sources].map(([id, src]) => `${id}:${src.length}:${src.slice(-24)}`).join('|')

/**
 * Bitmaps this hook owns and closes, by id. Empty until the current sources are read, so a paint never gets the last
 * sources' pictures (another 피격자's `t:idle`); a set is closed only after the next one replaced it, or on unmount.
 * `sources` must be memoised by the caller: a new map is a new set to read (a summary key missed same-sized PNGs).
 */
export function useOwnedBitmaps(sources: ReadonlyMap<string, string | MotionView>): ReadonlyMap<string, ImageBitmap> {
  const [map, setMap] = useState<{ sources: ReadonlyMap<string, string | MotionView> | null; bitmaps: ReadonlyMap<string, ImageBitmap> }>({ sources: null, bitmaps: EMPTY_BITMAPS })
  useEffect(() => {
    let alive = true
    void Promise.all([...sources].map(async ([id, src]) => [id, typeof src === 'string' ? await decodeImage(src) : await decodeSheet(src.sheet.image, src.weaponless).catch(() => null)] as const)).then((list) => {
      const bitmaps = new Map(list.flatMap(([id, bitmap]) => bitmap ? [[id, bitmap] as const] : []))
      if (alive) setMap({ sources, bitmaps })
      else bitmaps.forEach((bitmap) => bitmap.close())
    })
    return () => { alive = false }
  }, [sources])
  useEffect(() => () => map.bitmaps.forEach((bitmap) => bitmap.close()), [map.bitmaps])
  return map.sources === sources ? map.bitmaps : EMPTY_BITMAPS
}
