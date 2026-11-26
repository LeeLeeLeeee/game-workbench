import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { EffectMaterialView } from '../../../shared/assetEffects'
import { errorText } from '../../input'
import { MaterialBook } from './materialBook'

export interface EffectMaterialState {
  /**
   * null while it is read (or for no target). A target whose effects on screen are not saved yet shows a material made
   * before as different (F2b P3-6).
   */
  view: EffectMaterialView | null
  making: boolean
  /** Why the last 머티리얼 만들기 failed; the files made before stay. Cleared by a later read of the state. */
  failure: string | null
  /** The original error behind a plain failure, shown on hover in the 알림 칸. */
  failureDetail: string | null
  make: () => void
  open: () => void
  /** Why 폴더 열기 did not open the folder. */
  openError: string | null
}

/**
 * A target's Godot material (AssetFx-Export): read when the target changes, after each save (`version`) and when the
 * asset's pictures or effects file change outside (F2b P2-4); made from the saved effects once what waits to save is
 * saved (`beforeMake`). Reads and makes are numbered per target (MaterialBook), so a late answer never covers a newer one.
 */
export function useEffectMaterial(gameId: string, asset: string, target: string | null, version: number, unsaved: boolean,
  /** The target's effects as a key: a failure made from other effects is cleared (F2b P3-7). */
  effects: string, beforeMake: () => Promise<boolean>): EffectMaterialState {
  const [book] = useState(() => new MaterialBook())
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [openError, setOpenError] = useState<string | null>(null)
  const targetRef = useRef(target)
  targetRef.current = target
  const read = useCallback(async (key: string) => {
    const seq = book.startRead()
    try {
      book.readDone(key, seq, await window.wb.effectMaterialGet(gameId, asset, key))
    } catch (e) {
      book.readDone(key, seq, { state: null, resFolder: null, madeAt: null, files: [], problem: errorText(e) })
    }
    redraw()
  }, [book, gameId, asset])
  useEffect(() => {
    setOpenError(null)
    if (target !== null) void read(target)
  }, [target, version, read])
  // Effects changed after a failed make: the failure is no longer what the screen says (F2b P3-7).
  if (target !== null) book.effectsNow(target, effects)
  // A picture redrawn or asset-effects.json changed outside: the material may no longer match.
  useEffect(() => window.wb.onChanged((event) => {
    const key = targetRef.current
    if (event.gameId === gameId && (event.scope === 'assets' || event.scope === 'assetEffects') && key !== null) void read(key)
  }), [gameId, read])
  const entry = book.entry(target)
  const view = entry.view !== null && unsaved && entry.view.state === 'same' ? { ...entry.view, state: 'different' as const } : entry.view
  return {
    view, making: entry.making, failure: entry.failure, failureDetail: entry.failureDetail, openError,
    make: () => {
      if (target === null || entry.making) return
      const key = target
      const madeFrom = effects
      const seq = book.startMake(key)
      redraw()
      void (async () => {
        try {
          if (!await beforeMake()) throw new Error('효과를 저장하지 못해 머티리얼을 만들지 않았습니다.')
          const result = await window.wb.effectMaterialMake(gameId, asset, key)
          book.makeDone(key, seq, result.ok ? { ok: true, view: result.material } : result, madeFrom)
          // What the files are now, after anything that changed while making.
          if (result.ok) await read(key)
        } catch (e) {
          book.makeDone(key, seq, { ok: false, message: errorText(e) }, madeFrom)
        }
        redraw()
      })()
    },
    open: () => {
      if (target === null) return
      setOpenError(null)
      void window.wb.effectMaterialOpen(gameId, asset, target).then((r) => { if (!r.ok) setOpenError(r.message) }, (e: unknown) => setOpenError(errorText(e)))
    }
  }
}
