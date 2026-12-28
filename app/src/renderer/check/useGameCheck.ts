import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { checkedAsset, gameFindings, type CheckFacts, type GameCheckBase } from '../../shared/gameCheck'
import type { ChangeScope, CharacterView, EffectEntry, MotionView } from '../../shared/types'
import { errorText } from '../input'
import { useSessionSlot } from '../wb/SessionMemoryContext'

/** What one look over the game read. Kept while the app is open, so coming back from a fix shows it at once. */
export interface GameChecked {
  facts: CheckFacts
  base: GameCheckBase | null
  /** Registered pictures by asset, for the cards. */
  motions: Map<string, MotionView[]>
  effects: EffectEntry[]
  /** What could not be read, in words. */
  problems: string[]
}

const SCOPES: ReadonlySet<ChangeScope> = new Set<ChangeScope>(['assets', 'maker', 'settings', 'effects', 'characterSettings'])

/** Reads one asset per request, so the app answers everything else in between. */
async function look(gameId: string, alive: () => boolean, onStep: (done: number, total: number, soFar: GameChecked) => void): Promise<GameChecked | null> {
  const problems: string[] = []
  const read = async <T,>(what: string, value: Promise<T>): Promise<T | null> => {
    try { return await value } catch (error) { problems.push(`${what}: ${errorText(error)}`); return null }
  }
  // The size row and the rooms come first: the asset list takes a second on a big game.
  const [base, map] = await Promise.all([read('방과 크기', window.wb.gameCheckBase(gameId)), read('게임 지도', window.wb.makerMap(gameId))])
  if (!alive()) return null
  onStep(0, 0, { facts: { overview: null, map, notices: null, rooms: base?.rooms ?? [], oldMotions: base?.oldMotions ?? [], assets: [], unused: [] }, base, motions: new Map(), effects: [], problems: [] })
  const [overview, notices, plays] = await Promise.all([
    read('에셋 목록', window.wb.assetOverview(gameId)), read('aixel 새 묶음', window.wb.aixelNotices(gameId)), read('이펙트', window.wb.listPlayAssets(gameId))
  ])
  if (!alive()) return null
  const registered = overview?.registered ?? []
  const names = [...registered.map(({ name }) => name), ...(overview?.makes ?? []).filter(({ inGame }) => inGame).map(({ char }) => char)]
  const inSets = new Set((plays?.effectSets ?? []).flatMap(({ phases }) => Object.values(phases)))
  const placed = [
    ...registered.filter(({ kind }) => kind !== 'map').map(({ name, title }) => ({ type: 'asset' as const, id: name, title, shows: name })),
    ...(plays?.effects ?? []).filter(({ id }) => !inSets.has(id)).map(({ id, effect }) => ({ type: 'effect' as const, id, title: effect?.name ?? id, shows: id })),
    ...(plays?.effectSets ?? []).flatMap(({ id, name, phases }) => {
      const first = Object.values(phases)[0]
      return first ? [{ type: 'effect-set' as const, id, title: name, shows: first }] : []
    }),
    ...(overview?.sounds ?? []).map(({ id, sound }) => ({ type: 'sound' as const, id, title: sound?.name ?? id, shows: id }))
  ]
  const views: CharacterView[] = []
  const assets: ReturnType<typeof checkedAsset>[] = []
  const unused: { type: 'asset' | 'effect' | 'sound'; id: string; title: string }[] = []
  const unread = new Set<string>()
  const soFar = (): GameChecked => ({
    facts: { overview, map, notices, rooms: base?.rooms ?? [], oldMotions: base?.oldMotions ?? [], assets: [...assets], unused: [...unused] }, base,
    motions: new Map(views.map(({ name, motions }) => [name, motions])), effects: plays?.effects ?? [],
    problems: [...problems, ...unread.size ? [`쓰는 곳을 다 찾지 못했습니다. 읽을 수 없는 파일: ${[...unread].join(', ')}`] : []]
  })
  const total = names.length + placed.length
  let done = 0
  for (const name of names) {
    const view = await read(name, window.wb.getCharacter(gameId, name, 'gameCheck'))
    if (!alive()) return null
    if (view) {
      views.push(view)
      assets.push(checkedAsset(view))
    }
    onStep(++done, total, soFar())
  }
  for (const { type, id, title, shows } of placed) {
    const plan = await read(title, window.wb.assetRemovalPlan(gameId, { type, id }))
    if (!alive()) return null
    for (const file of plan?.unread ?? []) unread.add(file.title)
    if (plan && !plan.uses.length && !plan.unread.length) unused.push({ type: type === 'effect-set' ? 'effect' : type, id: shows, title })
    onStep(++done, total, soFar())
  }
  return soFar()
}

export function useGameCheck(gameId: string) {
  const slot = useSessionSlot('game-check', () => new Map<string, GameChecked>())
  const [checked, setChecked] = useState<GameChecked | null>(slot.get(gameId) ?? null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>({ done: 0, total: 0 })
  // The cards left as they are, by finding. `changes` counts what the user changed here.
  const mine = useSessionSlot(`game-check-kept:${gameId}`, (): { kept: Record<string, string>; changes: number } => ({ kept: {}, changes: 0 }))
  const [kept, showKept] = useState(mine.kept)
  const saving = useRef(Promise.resolve())
  /** Saves one change after another, each made from what the one before left. `next` gives the finding and its new mark (null: none). */
  const change = useCallback((next: (kept: Record<string, string>) => [id: string, mark: string | null] | null, onSaved: (id: string, before: string | null) => void, onProblem: (error: unknown) => void): void => {
    saving.current = saving.current.then(async () => {
      const wanted = next(mine.kept)
      if (!wanted) return
      const [id, mark] = wanted
      const before = Object.hasOwn(mine.kept, id) ? mine.kept[id] : null
      mine.changes++
      await window.wb.setGameCheckKept(gameId, id, mark)
      const { [id]: _, ...others } = mine.kept
      mine.kept = mark === null ? others : { ...others, [id]: mark }
      showKept(mine.kept)
      onSaved(id, before)
    }).catch(onProblem)
  }, [gameId, mine])
  const run = useRef(0)
  const again = useCallback(async () => {
    const turn = ++run.current
    const { changes } = mine
    // A look reads the kept cards first and takes seconds: what the user changed meanwhile is newer.
    const takeKept = ({ base }: GameChecked): void => {
      if (!base || mine.changes !== changes) return
      mine.kept = base.kept
      showKept(base.kept)
    }
    const first = !slot.has(gameId)
    setProgress({ done: 0, total: 0 })
    const next = await look(gameId, () => run.current === turn, (done, total, soFar) => {
      setProgress({ done, total })
      // The first look fills in as it goes; a later one replaces the last only when it is whole, so nothing flickers.
      if (!first) return
      takeKept(soFar)
      setChecked(soFar)
    })
    if (!next) return
    slot.set(gameId, next)
    takeKept(next)
    setChecked(next)
    setProgress(null)
  }, [gameId, slot, mine])
  useEffect(() => {
    void again()
    let timer: number | undefined
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId || !SCOPES.has(event.scope)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void again(), 500)
    })
    return () => { run.current++; window.clearTimeout(timer); off() }
  }, [again, gameId])
  const findings = useMemo(() => checked ? gameFindings(checked.facts) : [], [checked])
  return { checked, findings, progress, again, kept, change }
}
