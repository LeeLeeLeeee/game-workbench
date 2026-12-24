import { useState } from 'react'
import type { FightDraft, SavedFight } from '../../shared/fightRecord'
import { errorText } from '../input'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'

export type ChosenFight = FightDraft & Partial<Pick<SavedFight, 'id' | 'savedAt' | 'picturesChanged'>>

/** The recorded fights of one skill, the one on the stage, and one just recorded that has no file yet. */
export function useFights(gameId: string, skill: string) {
  const { data, error, reload } = useWorkbenchQuery((wb) => wb.gymFights(gameId), [gameId], { gameId, scopes: ['gym'] })
  const [picked, setPicked] = useState<string | null>(null), [draft, setDraft] = useState<FightDraft | null>(null)
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('')
  const saved = data?.fights.filter((fight) => fight.values.skill.id === skill) ?? []
  const listed = saved.find(({ id }) => id === picked) ?? null
  // One just saved stays on the stage until the list has it.
  const unsaved = listed ? null : draft, chosen: ChosenFight | null = listed ?? draft
  const save = async (name: string): Promise<void> => {
    if (!unsaved || picked || busy) return
    setBusy(true); setProblem('')
    try {
      const result = await window.wb.gymSaveFight(gameId, { ...unsaved, name })
      if (!result.ok) { setProblem(result.message); return }
      setPicked(result.id); reload()
    } catch (cause) { setProblem(errorText(cause)) } finally { setBusy(false) }
  }
  const remove = async (id: string): Promise<void> => {
    if (busy) return
    setBusy(true); setProblem('')
    try {
      const result = await window.wb.gymDeleteFight(gameId, id)
      if (!result.ok) { setProblem(result.message); return }
      setPicked(null); setDraft(null); reload()
    } catch (cause) { setProblem(errorText(cause)) } finally { setBusy(false) }
  }
  return { saved, problems: data?.problems ?? [], error, chosen, draft: unsaved, busy, problem, save, remove,
    choose: (id: string | null) => { setProblem(''); setDraft(null); setPicked(id) },
    record: (fight: FightDraft) => { setProblem(''); setPicked(null); setDraft(fight) } }
}
export type Fights = ReturnType<typeof useFights>
