import { useEffect, useState } from 'react'
import type { PlayAddonState } from '../../shared/gymPlayConnection'
import { errorText } from '../input'
import { Button } from '../ui'

/** The game's add-on against the app's, read again when the window gets focus or the game's gym files change. */
export function usePlayAddon(gameId: string, onError?: (message: string) => void) {
  const [state, setState] = useState<PlayAddonState | null>(null)
  useEffect(() => {
    let active = true
    const read = (): void => void window.wb.playAddon(gameId).then(
      (next) => { if (active) setState(next) },
      (error) => { if (active) onError?.(errorText(error)) })
    read()
    window.addEventListener('focus', read)
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'gym') read() })
    return () => { active = false; off(); window.removeEventListener('focus', read) }
  }, [gameId])
  return [state, setState] as const
}

/**
 * '애드온이 옛 판입니다' and '앱 것으로 바꾸기' for the game's addons/workbench_play (W6 flow check 4, block 2): on the
 * connection screen's 실행 애드온 step and beside the room editor's add-on message. Shows nothing while the add-on is current.
 */
export function PlayAddonUpdate({ gameId, onUpdated }: { gameId: string; onUpdated?: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [state, setState] = usePlayAddon(gameId, setMessage)

  async function update(): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      const result = await window.wb.playAddonUpdate(gameId)
      if (!result.ok) throw new Error(result.message)
      const done = result.backup ? `애드온을 앱 것으로 바꿨습니다. 바꾸기 전 파일은 ${result.backup}에 있습니다.` : '애드온을 앱 것으로 바꿨습니다.'
      setState(await window.wb.playAddon(gameId))
      if (onUpdated) onUpdated(done)
      else setMessage(done)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  if (!state?.old.length) return message ? <p role="status" className="caption gym-play-reason">{message}</p> : null
  return <div className="play-addon-update">
    <p className="caption gym-play-reason">
      {state.installed ? `애드온이 옛 판입니다: ${state.old.join(', ')}` : '게임에 실행 애드온이 없습니다.'}
      {state.edited.length > 0 && `\n게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮습니다.`}
      {state.installed && '\n바꾸기 전 파일은 게임 안 .workbench/addon-backups 폴더에 남깁니다.'}
    </p>
    <Button disabled={busy} onClick={() => void update()}>{state.installed ? '앱 것으로 바꾸기' : '앱의 애드온 넣기'}</Button>
    {message && <p role="alert" className="caption gym-play-reason">{message}</p>}
  </div>
}
