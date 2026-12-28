import { useCallback, useEffect, useRef, useState } from 'react'
import { readCharacterSettings, type CharacterGame, type CharacterSettings, type FighterTag } from '../../../shared/characterSettings'
import type { CharacterRow, CharacterView, PlayAssetList } from '../../../shared/types'
import { isCharacter } from '../../../shared/maker/kinds'
import { errorText } from '../../input'
import { usePendingSave } from '../../wb/pendingSaves'
import { useNewest } from '../../wb/useNewest'
import { dataUrlToBlob } from '../sprite'
import { edgeColor, type Backdrop } from './stagePicture'

/** Whatever order the values were written in. */
const same = (a: CharacterSettings, b: CharacterSettings): boolean => JSON.stringify(readCharacterSettings(a)) === JSON.stringify(readCharacterSettings(b))

export interface OtherStep { back: () => void; forth: () => void }
type Step = { before: CharacterSettings; after: CharacterSettings } | OtherStep

export interface CharacterSave {
  game: CharacterGame | null
  settings: CharacterSettings
  problem: string
  canUndo: boolean
  canRedo: boolean
  commit: (change: (current: CharacterSettings) => CharacterSettings) => void
  /** A change kept in another file, put among the steps. */
  note: (step: OtherStep) => void
  undo: () => void
  redo: () => void
}

/** One character's game settings: read, saved after every change in order, and stepped back and forth. */
export function useCharacterGame(gameId: string, character: string): CharacterSave {
  const [game, setGame] = useState<CharacterGame | null>(null)
  const [problem, setProblem] = useState('')
  const [steps, setSteps] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] })
  const settings = useRef<CharacterSettings>({})
  const saving = useRef(Promise.resolve())
  const pending = useRef(0)
  usePendingSave(() => saving.current)

  const load = useCallback(async (): Promise<void> => {
    if (pending.current) return
    try {
      const next = await window.wb.getCharacterGame(gameId, character)
      if (pending.current) return
      // Changed elsewhere: the steps kept here no longer lead anywhere.
      if (!same(next.settings, settings.current)) setSteps({ past: [], future: [] })
      settings.current = next.settings
      setGame(next)
    } catch (error) { setProblem(errorText(error)) }
  }, [gameId, character])
  useEffect(() => {
    void load()
    return window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['characterSettings', 'settings', 'assets'].includes(event.scope)) void load()
    })
  }, [gameId, load])

  const store = (next: CharacterSettings): void => {
    settings.current = next
    setProblem('')
    setGame((current) => current && { ...current, settings: next })
    pending.current++
    saving.current = saving.current.then(async () => {
      const result = await window.wb.saveCharacterSettings(gameId, character, next).catch((error: unknown) => ({ ok: false as const, message: errorText(error) }))
      pending.current--
      if (result.ok) return
      setProblem(`저장하지 못했습니다 · ${result.message ?? ''}`)
      void load()
    })
  }
  const note = (step: Step): void => setSteps(({ past }) => ({ past: [...past.slice(-59), step], future: [] }))
  const locked = !game || game.problem !== null
  const commit: CharacterSave['commit'] = (change) => {
    if (locked) return
    const before = settings.current, next = change(before)
    if (same(before, next)) return
    note({ before, after: next })
    store(next)
  }
  const step = (from: 'past' | 'future', to: 'past' | 'future'): void => {
    const next = steps[from].at(-1)
    if (!next || locked) return
    setSteps((current) => ({ ...current, [from]: current[from].slice(0, -1), [to]: [...current[to], next] }))
    const back = from === 'past'
    if ('before' in next) store(back ? next.before : next.after)
    else if (back) next.back()
    else next.forth()
  }
  return { game, settings: game?.settings ?? {}, problem: game?.problem ?? problem, canUndo: steps.past.length > 0, canRedo: steps.future.length > 0,
    commit, note, undo: () => step('past', 'future'), redo: () => step('future', 'past') }
}

export function useSkills(gameId: string): { plays: PlayAssetList | null; problem: string; reload: () => Promise<void> } {
  const [plays, setPlays] = useState<PlayAssetList | null>(null), [problem, setProblem] = useState('')
  const started = useNewest()
  const reload = useCallback(async () => {
    const newest = started()
    try {
      const next = await window.wb.listPlayAssets(gameId)
      if (newest()) { setPlays(next); setProblem('') }
    } catch (error) { if (newest()) setProblem(`스킬을 읽지 못했습니다. ${errorText(error)}`) }
  }, [gameId, started])
  useEffect(() => {
    void reload()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && (event.scope === 'effects' || event.scope === 'settings')) void reload() })
  }, [gameId, reload])
  return { plays, problem, reload }
}

export interface Opponent { view: CharacterView; tag: FighterTag; settings: CharacterSettings }

/** Who stands on the other side: an enemy for a hero and the hero for an enemy, else any other character, else the same one. */
export function useOpponent(gameId: string, rows: readonly CharacterRow[], character: CharacterView, hero: boolean): Opponent | null {
  const [opponent, setOpponent] = useState<Opponent | null>(null)
  const others = rows.filter((row) => isCharacter(row) && row.role !== 'portrait' && row.name !== character.name).map(({ name }) => name).join('/')
  useEffect(() => {
    let alive = true
    void (async () => {
      // The hero meets an ordinary enemy first: a boss can be as big as the stage.
      const wanted = hero ? ['enemy', 'boss'] : ['player']
      const rank = (view: CharacterView): number => (wanted.indexOf(view.role ?? '') + wanted.length + 1) % (wanted.length + 1)
      let found: CharacterView | null = null
      for (const name of others.split('/').filter(Boolean)) {
        const view = await window.wb.getCharacter(gameId, name).catch(() => null)
        if (!alive) return
        if (!view?.motions.length) continue
        if (!found || rank(view) < rank(found)) found = view
        if (rank(view) === 0) break
      }
      const view = found ?? character
      const game = await window.wb.getCharacterGame(gameId, view.name).catch(() => null)
      if (alive) setOpponent({ view, tag: !hero ? 'player' : view.role === 'boss' ? 'boss' : 'enemy', settings: game?.settings ?? {} })
    })()
    return () => { alive = false }
  }, [gameId, others, character, hero])
  return opponent
}

/** The game's room to stand the character in, if it has one. */
export function useRoom(gameId: string, character: string): Backdrop | null {
  const [room, setRoom] = useState<Backdrop | null>(null)
  useEffect(() => {
    let shown = true
    const load = async (): Promise<void> => {
      const found = await window.wb.getCharacterRoom(gameId, character)
      const bitmap = found && await createImageBitmap(dataUrlToBlob(found.image), { colorSpaceConversion: 'none' })
      const ctx = bitmap && new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      if (bitmap) ctx?.drawImage(bitmap, 0, 0)
      if (shown) setRoom(found && bitmap && ctx && { bitmap, flatShadows: found.flatShadows, display: found.display, at: found.at, ground: found.ground, edge: edgeColor(ctx.getImageData(0, 0, bitmap.width, bitmap.height)) })
    }
    // Only the look of the stage: without a room it has its grid.
    const read = (): void => void load().catch(() => { if (shown) setRoom(null) })
    read()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && ['assets', 'maker', 'settings'].includes(event.scope)) read() })
    return () => { shown = false; off() }
  }, [gameId, character])
  return room
}
