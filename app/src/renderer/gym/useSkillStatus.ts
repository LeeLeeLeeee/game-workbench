import { useEffect, useMemo, useState } from 'react'
import type { EffectEntry } from '../../shared/contracts/assets'
import type { SkillFile } from '../../shared/playAssets'
import { resolveStatus, type NamedStatus, type SkillStatus } from '../../shared/status/status'

import type { StatusEffectArt } from '../skills/stage/drawStatus'
import { effectImageSources } from './playDraw'
import { useOwnedBitmaps } from './stageAssets'

export type NamedStatuses = Readonly<Record<string, NamedStatus>>

/**
 * What a hit of the skill puts on its target, for the rules of a replay: Godot's check counts it too. `named` is
 * the game's named statuses as the screen has them, edits not saved yet included; without it they are read from the file.
 */
export function useSkillStatus(gameId: string | undefined, skill: SkillFile, named?: NamedStatuses): SkillStatus | undefined {
  const [read, setRead] = useState<NamedStatuses>({}), reads = !named && typeof skill.combat?.status === 'string'
  useEffect(() => {
    if (!gameId || !reads) return
    let newest = 0
    const load = (): void => {
      const mine = ++newest
      const land = (statuses: NamedStatuses): void => { if (mine === newest) setRead(statuses) }
      window.wb.listStatuses(gameId).then(({ statuses }) => land(statuses), () => land({}))
    }
    load()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'effects') load() })
    return () => { newest = -1; off() }
  }, [gameId, reads])
  return useMemo(() => resolveStatus(skill, named ?? read), [skill, named, read])
}

const NO_SOURCES: ReadonlyMap<string, string> = new Map()
/** The effect a status is made from, read from the game: the skill of a replay does not hold the one of a named status. */
export function useStatusEffect(gameId: string | undefined, status: SkillStatus | undefined): StatusEffectArt | undefined {
  const id = status?.effect?.id, [entry, setEntry] = useState<EffectEntry | null>(null)
  useEffect(() => {
    if (!gameId || !id) return
    let newest = 0
    const load = (): void => {
      const mine = ++newest
      const land = (effects: readonly EffectEntry[]): void => { if (mine === newest) setEntry(effects.find((one) => one.id === id) ?? null) }
      window.wb.listPlayAssets(gameId).then(({ effects }) => land(effects), () => land([]))
    }
    load()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'effects') load() })
    return () => { newest = -1; off() }
  }, [gameId, id])
  const mine = entry?.id === id ? entry : null
  const sheets = useOwnedBitmaps(useMemo(() => mine ? new Map(effectImageSources(mine)) : NO_SOURCES, [mine]))
  return useMemo(() => mine?.effect ? { file: mine.effect, sheets } : undefined, [mine, sheets])
}
