import { useEffect, useMemo, useState } from 'react'
import type { SkillFile } from '../../shared/playAssets'
import { resolveStatus, type NamedStatus, type SkillStatus } from '../../shared/status/status'

/** What a hit of the skill puts on its target, for the rules of a replay: Godot's check counts it too (W192). */
export function useSkillStatus(gameId: string | undefined, skill: SkillFile): SkillStatus | undefined {
  const [named, setNamed] = useState<Record<string, NamedStatus>>({}), shared = typeof skill.combat?.status === 'string'
  useEffect(() => {
    if (!gameId || !shared) return
    let live = true
    void window.wb.listStatuses(gameId).then(({ statuses }) => { if (live) setNamed(statuses) }, () => { if (live) setNamed({}) })
    return () => { live = false }
  }, [gameId, shared])
  return useMemo(() => resolveStatus(skill, named), [skill, named])
}
