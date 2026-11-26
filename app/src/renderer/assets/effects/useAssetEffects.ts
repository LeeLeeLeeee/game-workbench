import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_EFFECTS, type AssetEffect } from '../../../shared/assetEffects'
import { errorText } from '../../input'

/** What the 더하기 줄 says at its right end; a failure goes to the 상태 한 줄 and the 알림 칸 too. */
export type SaveState = 'saved' | 'saving' | 'failed'

/** "열었을 때로 되돌리기" for one target (design-notes 3): back to how it was when the screen opened, and once more back. */
export interface RevertControl { label: '열었을 때로 되돌리기' | '되돌리기 전으로'; disabled: boolean; run: () => void }

export interface AssetEffectsState {
  loaded: boolean
  /** The file is there but unreadable: nothing can be changed. */
  problem: string | null
  targets: Record<string, AssetEffect[]>
  list: (target: string) => AssetEffect[]
  /** Changes one target's list; saved shortly after (each change, no 저장 button). */
  change: (target: string, list: AssetEffect[]) => void
  save: SaveState
  saveError: string | null
  revert: (target: string) => RevertControl
  /** The effect whose values the side panel shows, per target (the first one unless one was picked). */
  selected: (target: string) => string | null
  select: (target: string, id: string) => void
}

/** Wait after a change before saving: a slider dragged saves once it rests, not on every step. */
const SAVE_DELAY_MS = 250

const same = (a: readonly AssetEffect[], b: readonly AssetEffect[]): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * A registered asset's effects (asset-effects.json), read when the screen opens and saved as they change. The list on
 * screen is the one changed; saves go one at a time, the latest list of each target last. Leaving the screen sends what
 * is still waiting.
 */
export function useAssetEffects(gameId: string, asset: string): AssetEffectsState {
  const [loaded, setLoaded] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [targets, setTargets] = useState<Record<string, AssetEffect[]>>({})
  const [save, setSave] = useState<SaveState>('saved')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Record<string, string>>({})
  /** Each target as the screen opened it, and the list a revert replaced (for 되돌리기 전으로). */
  const [opened, setOpened] = useState<Record<string, AssetEffect[]> | null>(null)
  const [undo, setUndo] = useState<Record<string, AssetEffect[]>>({})
  const pending = useRef(new Map<string, AssetEffect[]>())
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const inFlight = useRef(0)

  const read = useCallback(async (first: boolean) => {
    try {
      const got = await window.wb.assetEffectsGet(gameId, asset)
      // A change made while reading is newer than what was read.
      if (!first && (pending.current.size > 0 || inFlight.current > 0)) return
      setTargets(got.file.targets)
      setProblem(got.problem)
      if (first) setOpened(got.file.targets)
    } catch (e) {
      setProblem(errorText(e))
      if (first) setOpened(EMPTY_EFFECTS.targets)
    } finally {
      setLoaded(true)
    }
  }, [gameId, asset])

  useEffect(() => { void read(true) }, [read])
  // Changed by someone else (an agent, an editor): read again unless this screen is saving.
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId === gameId && event.scope === 'assetEffects' && pending.current.size === 0 && inFlight.current === 0) void read(false)
  }), [gameId, read])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    const batch = [...pending.current]
    pending.current.clear()
    if (batch.length === 0) return
    inFlight.current += 1
    chain.current = chain.current.then(async () => {
      try {
        for (const [target, list] of batch) {
          const result = await window.wb.assetEffectsSave(gameId, asset, target, list)
          if (!result.ok) throw new Error(result.message)
        }
        if (inFlight.current === 1 && pending.current.size === 0) { setSave('saved'); setSaveError(null) }
      } catch (e) {
        setSave('failed')
        setSaveError(errorText(e))
      } finally {
        inFlight.current -= 1
      }
    })
  }, [gameId, asset])
  useEffect(() => () => flush(), [flush])

  const change = useCallback((target: string, list: AssetEffect[]) => {
    setTargets((was) => ({ ...was, [target]: list }))
    pending.current.set(target, list)
    setSave('saving')
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }, [flush])

  const list = (target: string): AssetEffect[] => targets[target] ?? []
  return {
    loaded, problem, targets, list, save, saveError,
    change: (target, next) => {
      setUndo((was) => { const { [target]: _, ...rest } = was; return rest })
      change(target, next)
    },
    revert: (target) => {
      const now = list(target)
      const start = opened?.[target] ?? []
      const before = undo[target]
      if (before !== undefined && same(now, start)) {
        return { label: '되돌리기 전으로', disabled: false, run: () => { setUndo(({ [target]: _, ...rest }) => rest); change(target, before) } }
      }
      return { label: '열었을 때로 되돌리기', disabled: opened === null || same(now, start), run: () => { setUndo((was) => ({ ...was, [target]: now })); change(target, start) } }
    },
    selected: (target) => {
      const items = list(target)
      const id = picked[target]
      return items.some((e) => e.id === id) ? id : items[0]?.id ?? null
    },
    select: (target, id) => setPicked((was) => ({ ...was, [target]: id }))
  }
}
