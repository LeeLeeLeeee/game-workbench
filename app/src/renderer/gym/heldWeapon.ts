import { useMemo } from 'react'
import type { MotionView, WeaponItem } from '../../shared/types'
import { useSheetBitmap } from '../assets/sprite'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'
import type { ActorSprite } from './effectsDraw'

export function useAttackerItem(gameId: string, character: string | null, saved?: string) {
  const key = JSON.stringify([gameId, character, saved])
  const { data, error } = useWorkbenchQuery(async (wb) => {
    if (!character) return { key, item: null }
    const [items, name] = await Promise.all([wb.weaponItems(gameId), saved ?? wb.equipment(gameId).then(({ held }) =>
      Object.hasOwn(held, character) ? held[character] : undefined)])
    return { key, item: items.find((item) => item.name === name) ?? null }
  }, [key], { gameId, scopes: ['assets', 'settings', 'characterSettings'] })
  return { item: data?.key === key ? data.item : null, loading: !!character && data?.key !== key && !error, error }
}

export function useHeldWeapon(gameId: string | undefined, item: WeaponItem | null | undefined) {
  const poseFile = item ? `${item.dir}/${item.poseSet.sheet}` : null
  const key = JSON.stringify([gameId, poseFile])
  const { data } = useWorkbenchQuery(async (wb) => {
    if (!gameId || !item) return null
    const view = await wb.getCharacter(gameId, item.name)
    return { key, image: view?.motions.find(({ file }) => file === poseFile)?.sheet.image ?? null }
  }, [key], { gameId, scopes: ['assets'] })
  const bitmap = useSheetBitmap(data?.key === key ? data.image : null)
  const poseSet = item?.poseSet
  const hold = item?.hold, display = item?.display
  return useMemo(() => bitmap && poseSet ? { bitmap, poseSet, hold, display } : undefined, [bitmap, poseSet, hold, display])
}

export function actorSprite(bitmap: ImageBitmap, motion: MotionView, weapon?: Omit<NonNullable<ActorSprite['held']>, 'hand'>, scale = 1): ActorSprite {
  const { frameWidth, frameHeight } = motion.sheet
  return { bitmap, frameWidth, frameHeight, display: motion.sheet.display, partRig: motion.partRig, held: weapon ? { ...weapon, hand: motion.hand } : undefined, ...(scale !== 1 ? { scale } : {}) }
}
