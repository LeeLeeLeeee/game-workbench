import { useCallback, useEffect, useState } from 'react'
import type { EffectMaterialView } from '../../../shared/assetEffects'
import { errorText } from '../../input'

export interface EffectMaterialState {
  /** null while it is read (or for no target). */
  view: EffectMaterialView | null
  making: boolean
  /** Why the last 머티리얼 만들기 failed; the files made before stay. Cleared by the next try or another target. */
  failure: string | null
  make: () => void
  open: () => void
  /** Why 폴더 열기 did not open the folder. */
  openError: string | null
}

/**
 * A target's Godot material (AssetFx-Export): read again when the target changes and after each save (`version`), made
 * from the saved effects once what waits to save is saved (`beforeMake`).
 */
export function useEffectMaterial(gameId: string, asset: string, target: string | null, version: number, beforeMake: () => Promise<boolean>): EffectMaterialState {
  const [loaded, setLoaded] = useState<{ target: string; view: EffectMaterialView } | null>(null)
  const [making, setMaking] = useState(false)
  const [failure, setFailure] = useState<{ target: string; message: string } | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const read = useCallback(async (key: string) => {
    const view = await window.wb.effectMaterialGet(gameId, asset, key)
    setLoaded((was) => (was?.target === key || key === target ? { target: key, view } : was))
  }, [gameId, asset, target])
  useEffect(() => {
    setOpenError(null)
    if (target === null) return
    void read(target).catch(() => undefined)
  }, [target, version, read])
  const view = target !== null && loaded?.target === target ? loaded.view : null
  return {
    view, making, openError,
    failure: failure !== null && failure.target === target ? failure.message : null,
    make: () => {
      if (target === null || making) return
      setMaking(true)
      setFailure(null)
      void (async () => {
        try {
          if (!await beforeMake()) throw new Error('효과를 저장하지 못해 머티리얼을 만들지 않았습니다.')
          const result = await window.wb.effectMaterialMake(gameId, asset, target)
          if (!result.ok) throw new Error(result.message)
          setLoaded({ target, view: result.material })
        } catch (e) {
          setFailure({ target, message: errorText(e) })
          await read(target).catch(() => undefined)
        } finally {
          setMaking(false)
        }
      })()
    },
    open: () => {
      if (target === null) return
      setOpenError(null)
      void window.wb.effectMaterialOpen(gameId, asset, target).then((r) => { if (!r.ok) setOpenError(r.message) }, (e: unknown) => setOpenError(errorText(e)))
    }
  }
}
