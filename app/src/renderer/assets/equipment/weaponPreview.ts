import { useEffect, useState } from 'react'
import type { WeaponItem } from '../../../shared/types'
import type { HandFrame } from '../../../shared/weapon'
import { useSheetBitmap, type HeldFrame } from '../sprite'

export function useWeaponSheet(gameId: string, item: WeaponItem | undefined) {
  const name = item?.name
  const file = item ? `${item.dir}/${item.poseSet.sheet}` : undefined
  const key = JSON.stringify([gameId, name, file])
  const [loaded, setLoaded] = useState<{ key: string; image: string | null } | null>(null)
  useEffect(() => {
    if (!name || !file) return
    let active = true
    const finish = (image: string | null) => { if (active) setLoaded({ key, image }) }
    void window.wb.getCharacter(gameId, name).then((view) => {
      finish(view?.motions.find((entry) => entry.file === file)?.sheet.image ?? null)
    }, () => finish(null))
    return () => { active = false }
  }, [gameId, name, file, key])
  const current = loaded?.key === key ? loaded : null
  const bitmap = useSheetBitmap(current?.image ?? null)
  return { bitmap, failed: current?.image === null }
}

export function heldFrame(item: WeaponItem | undefined, bitmap: ImageBitmap | null, hand: HandFrame | null | undefined): HeldFrame | undefined {
  return item && bitmap && hand ? { bitmap, display: item.display, size: item.size, cell: item.poseSet.poses[hand.pose], hand } : undefined
}
