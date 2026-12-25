import { useSyncExternalStore } from 'react'
import type { DroppedSound } from '../../../shared/sounds'
import { errorText } from '../../input'
import { newSoundRequest, type SoundRequest } from '../../../shared/soundRequest'

export interface Take { id: string; file: DroppedSound }
export interface SoundMaking {
  request: SoundRequest
  /** The files to hear and choose from; none of them is in the game yet. */
  takes: readonly Take[]
  /** When Codex was asked, while it makes them. */
  since: string | null
  problem: string | null
  notice?: string
}

/**
 * Kept outside the window, one for each game: Codex takes minutes, and what it made must be there when the person comes
 * back from another screen or another game. After the app is closed they are only in the downloads folder.
 */
const games = new Map<string, SoundMaking>()
const listeners = new Set<() => void>()
let made = 0

export function soundMaking(gameId: string): SoundMaking {
  const known = games.get(gameId)
  if (known) return known
  const fresh: SoundMaking = { request: newSoundRequest(), takes: [], since: null, problem: null }
  games.set(gameId, fresh)
  return fresh
}

export function changeMaking(gameId: string, change: Partial<SoundMaking>): void {
  games.set(gameId, { ...soundMaking(gameId), ...change })
  for (const listener of listeners) listener()
}

/** The newest come first, where they are seen. */
export const addTakes = (gameId: string, files: readonly DroppedSound[]): void =>
  changeMaking(gameId, { takes: [...files.map((file) => ({ id: `take-${++made}`, file })), ...soundMaking(gameId).takes] })

export const dropTakes = (gameId: string, ids: readonly string[]): void =>
  changeMaking(gameId, { takes: soundMaking(gameId).takes.filter(({ id }) => !ids.includes(id)) })

/** Asks Codex once; asked again while it works, nothing is sent. */
export async function generateTakes(gameId: string): Promise<void> {
  const { request, since } = soundMaking(gameId)
  if (since !== null) return
  changeMaking(gameId, { since: new Date().toISOString(), problem: null, notice: undefined })
  try {
    const result = await window.wb.generateSound(gameId, { ...request, description: request.description.trim() })
    if (!result.ok) { changeMaking(gameId, { problem: result.message }); return }
    if (!result.files.length) { changeMaking(gameId, { problem: '받은 소리 파일이 없습니다' }); return }
    addTakes(gameId, result.files)
    if (result.files.length < request.takes) {
      changeMaking(gameId, { notice: `요청한 ${request.takes}개 중 ${result.files.length}개를 받았습니다. 받은 소리는 아래에서 들을 수 있습니다.` })
    }
  } catch (error) { changeMaking(gameId, { problem: errorText(error) }) } finally { changeMaking(gameId, { since: null }) }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useSoundMaking = (gameId: string): SoundMaking => useSyncExternalStore(subscribe, () => soundMaking(gameId))
