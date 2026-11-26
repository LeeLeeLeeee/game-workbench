import { useCallback, useEffect, useState } from 'react'
import { targetList, type AssetEffect } from '../../../shared/assetEffects'
import { errorText } from '../../input'
import { assetEffectQueue, type SaveProgress } from './effectSaveQueue'

/** What the 더하기 줄 says at its right end; a failure goes to the 상태 한 줄 and the 알림 칸 too. */
export type SaveState = 'saved' | 'saving' | 'failed'

/** "열었을 때로 되돌리기" for one target (design-notes 3): back to how it was when the screen opened, and once more back. */
export interface RevertControl { label: '열었을 때로 되돌리기' | '되돌리기 전으로'; disabled: boolean; run: () => void }

export interface AssetEffectsState {
  loaded: boolean
  /** The file is there but unreadable: nothing can be changed. */
  problem: string | null
  /** Every target the file or the screen has, in the file's order. */
  keys: string[]
  list: (target: string) => AssetEffect[]
  /** Changes one target's list; saved shortly after (each change, no 저장 button). */
  change: (target: string, list: AssetEffect[]) => void
  save: SaveState
  /** Targets whose last save failed, with why; the screen's list for them is not what the file has. */
  saveFailures: ReadonlyMap<string, string>
  revert: (target: string) => RevertControl
  /** The effect whose values the side panel shows, per target (the first one unless one was picked). */
  selected: (target: string) => string | null
  select: (target: string, id: string) => void
  /** Counts saves that went through: what depends on the saved file (the material's state) reads it again. */
  savedVersion: number
  /** Sends what waits and resolves once every save is done: true when `target`'s list is the one in the file. */
  whenSaved: (target: string) => Promise<boolean>
}

const same = (a: readonly AssetEffect[], b: readonly AssetEffect[]): boolean => JSON.stringify(a) === JSON.stringify(b)

/** A Map from the file's own keys only (a target named `constructor` or `__proto__` is a name like any other). */
const toMap = (targets: Record<string, AssetEffect[]>): Map<string, AssetEffect[]> =>
  new Map(Object.keys(targets).map((key) => [key, targetList(targets, key) ?? []]))

const without = <T,>(map: Map<string, T>, key: string): Map<string, T> => {
  const next = new Map(map)
  next.delete(key)
  return next
}

/**
 * A registered asset's effects (asset-effects.json), read when the screen opens and saved as they change
 * (EffectSaveQueue). The list on screen is the one changed. Leaving the screen sends what is still waiting.
 */
export function useAssetEffects(gameId: string, asset: string): AssetEffectsState {
  const [loaded, setLoaded] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [targets, setTargets] = useState<Map<string, AssetEffect[]>>(() => new Map())
  const [progress, setProgress] = useState<SaveProgress>({ saving: false, failures: new Map(), saved: 0 })
  const [picked, setPicked] = useState<Map<string, string>>(() => new Map())
  /** Each target as the screen opened it, and the list a revert replaced (for 되돌리기 전으로). */
  const [opened, setOpened] = useState<Map<string, AssetEffect[]> | null>(null)
  const [undo, setUndo] = useState<Map<string, AssetEffect[]>>(() => new Map())
  // The app keeps one queue per asset: saves started here go on after leaving, and opening again shows what did not save.
  const [queue] = useState(() => assetEffectQueue(gameId, asset))
  useEffect(() => queue.subscribe(setProgress), [queue])

  const read = useCallback(async (first: boolean) => {
    try {
      const got = await window.wb.assetEffectsGet(gameId, asset)
      // A change made while reading, or a list that did not save, is newer than what was read.
      if (!first && (queue.busy || queue.hasFailures)) return
      // What the file has, with the lists still to save (or that failed) over it: never the file's older list in silence.
      const map = toMap(got.file.targets)
      for (const [target, list] of queue.unsaved()) map.set(target, list)
      setTargets(map)
      setProblem(got.problem)
      if (first) setOpened(map)
    } catch (e) {
      setProblem(errorText(e))
      if (first) setOpened(new Map())
    } finally {
      setLoaded(true)
    }
  }, [gameId, asset, queue])

  useEffect(() => { void read(true) }, [read])
  // Changed by someone else (an agent, an editor): read again unless this screen has lists still to save.
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId === gameId && event.scope === 'assetEffects' && !queue.busy && !queue.hasFailures) void read(false)
  }), [gameId, read, queue])
  useEffect(() => () => void queue.flush(), [queue])

  const change = (target: string, list: AssetEffect[]): void => {
    setTargets((was) => new Map(was).set(target, list))
    queue.change(target, list)
  }
  const list = (target: string): AssetEffect[] => targets.get(target) ?? []
  return {
    loaded, problem, keys: [...targets.keys()], list,
    save: progress.saving ? 'saving' : progress.failures.size > 0 ? 'failed' : 'saved',
    saveFailures: progress.failures,
    savedVersion: progress.saved,
    whenSaved: async (target) => {
      await queue.whenDone()
      return !queue.failedTarget(target)
    },
    change: (target, next) => {
      setUndo((was) => without(was, target))
      change(target, next)
    },
    revert: (target) => {
      const now = list(target)
      const start = opened?.get(target) ?? []
      const before = undo.get(target)
      if (before !== undefined && same(now, start)) {
        return { label: '되돌리기 전으로', disabled: false, run: () => { setUndo((was) => without(was, target)); change(target, before) } }
      }
      return { label: '열었을 때로 되돌리기', disabled: opened === null || same(now, start), run: () => { setUndo((was) => new Map(was).set(target, now)); change(target, start) } }
    },
    selected: (target) => {
      const items = list(target)
      const id = picked.get(target)
      return items.some((e) => e.id === id) ? id ?? null : items[0]?.id ?? null
    },
    select: (target, id) => setPicked((was) => new Map(was).set(target, id))
  }
}
