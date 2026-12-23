import { useCallback, useEffect, useMemo, useState } from 'react'
import type { NamedStatus, StatusesView } from '../../shared/status/status'
import { errorText } from '../input'
import { useNewest } from '../wb/useNewest'

export type StatusEdits = Record<string, NamedStatus | null>
const EMPTY: StatusesView = { statuses: {}, uses: {}, problem: null }

/** The game's named statuses with what is changed here and not saved yet. A null takes one away. */
export function useStatuses(gameId: string, version: string) {
  const [read, setView] = useState<StatusesView | null>(null), view = read ?? EMPTY
  const [edits, setEdits] = useState<StatusEdits>({})
  const started = useNewest()
  const load = useCallback(() => {
    const newest = started()
    const land = (next: StatusesView): void => { if (newest()) setView(next) }
    return window.wb.listStatuses(gameId).then(land, (error: unknown) => land({ ...EMPTY, problem: errorText(error) }))
  }, [gameId, started])
  useEffect(() => { void load() }, [load, version])
  useEffect(() => window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'effects') void load() }), [gameId, load])
  const named = useMemo(() => withEdits(view.statuses, edits), [view.statuses, edits])
  /** Written: they are the file's own now, unless changed again meanwhile. */
  const saved = (sent: StatusEdits): void => {
    setView((now) => now && { ...now, statuses: withEdits(now.statuses, sent) })
    setEdits((now) => Object.fromEntries(Object.entries(now).filter(([id, status]) => sent[id] !== status)))
    void load()
  }
  return { named, uses: view.uses, problem: view.problem, loaded: read !== null, edits, edit: (next: StatusEdits) => setEdits((now) => ({ ...now, ...next })), saved }
}

const withEdits = (statuses: Record<string, NamedStatus>, edits: StatusEdits): Record<string, NamedStatus> =>
  Object.fromEntries(Object.entries({ ...statuses, ...edits }).filter((entry): entry is [string, NamedStatus] => entry[1] !== null))
