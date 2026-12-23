import { useEffect, useMemo, useState } from 'react'
import type { SkillFile } from '../../shared/playAssets'
import { resolveStatus, type NamedStatus, type SkillStatus } from '../../shared/status/status'

export type NamedStatuses = Readonly<Record<string, NamedStatus>>

/**
 * What a hit of the skill puts on its target, for the rules of a replay: Godot's check counts it too (W192). `named` is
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
