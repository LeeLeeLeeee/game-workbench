import { useMemo } from 'react'
import type { CharacterSettings } from '../../shared/characterSettings'
import { snakeHurtbox } from '../../shared/characterStage'
import type { CombatBox } from '../../shared/combat'
import type { CharacterView } from '../../shared/types'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'

interface Read { topDown: boolean; settings: Record<string, CharacterSettings> }

/** The characters among these that the game moves by their parts, each with the only place it is hit: a snake's head or a walker's body. */
export function useSnakeHeads(gameId: string, views: Readonly<Record<string, CharacterView | null>>): Readonly<Record<string, CombatBox>> {
  const names = Object.values(views).flatMap((view) => view?.trail ? [view.name] : []).sort().join('|')
  const { data: read } = useWorkbenchQuery<Read | null>(async (wb) => {
    if (!names) return null
    const [{ view }, games] = await Promise.all([wb.makerGameSettings(gameId), Promise.all(names.split('|').map(async (name) => [name, (await wb.getCharacterGame(gameId, name)).settings] as const))])
    return { topDown: view === 'top-down', settings: Object.fromEntries(games) }
  }, [gameId, names], { gameId, scopes: ['characterSettings', 'settings', 'assets', 'maker'] })
  return useMemo(() => Object.fromEntries(Object.entries(views).flatMap(([name, view]) => {
    const head = view && read?.settings[name] && snakeHurtbox(view, read.settings[name], read.topDown)
    return head ? [[name, head]] : []
  })), [views, read])
}
