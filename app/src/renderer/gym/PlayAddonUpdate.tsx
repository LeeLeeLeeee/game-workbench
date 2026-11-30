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

/** Where the replaced add-on is and how to put it back (Opus review P2-1). */
export function addonBackupNote(backup: string): string {
  return `바꾸기 전 애드온은 ${backup}/workbench_play에 있습니다. 되돌리려면 게임의 addons/workbench_play를 이 폴더로 바꾸세요(Finder에서 숨은 폴더 보기: ⌘⇧.).`
}

/** What the game cannot do while these files are old (Opus review P3-2). */
function oldNote(old: string[]): string {
  if (old.includes('map.gd')) return '옛 map.gd로는 방 밝기와 빛 내는 프롭을 그리지 못해, 그런 방을 게임에 넣을 수 없습니다.'
  return '옛 파일이 있으면 게임이 앱의 지금 애드온과 다르게 돌 수 있습니다.'
}

/**
 * '애드온이 옛 판입니다' and '앱 것으로 바꾸기' for the game's addons/workbench_play (W6 flow check 4, block 2): on the
 * connection screen's 실행 애드온 step and beside the room editor's add-on message. While the add-on is current it shows
 * only where the last replaced add-on is kept. An update that stopped halfway shows only that, with 되돌리기 when the
 * app can put the old add-on back. `install`: also offer the app's add-on to a game that has none (the room editor; the
 * connection screen has its own step for that).
 */
export function PlayAddonUpdate({ gameId, install = false, onUpdated }: { gameId: string; install?: boolean; onUpdated?: (note: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [state, setState] = usePlayAddon(gameId, setMessage)

  async function update(): Promise<void> {
    if (!state) return
    setBusy(true)
    setMessage('')
    try {
      const result = await window.wb.playAddonUpdate(gameId, state.token)
      if (!result.ok) {
        // Files changed since the list was shown, or still differ: show the list as it is now (astra P1-3, P2-8).
        if (result.state) setState(result.state)
        setMessage(result.message)
        return
      }
      setState(result.state)
      const note = `애드온을 앱 것으로 바꿨습니다.${result.backup ? ` ${addonBackupNote(result.backup)}` : ''}`
      if (onUpdated && !result.state.old.length && !result.state.edited.length) onUpdated(note)
      else setMessage(note)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  async function restore(): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      const result = await window.wb.playAddonRestore(gameId)
      if (result.state) setState(result.state)
      setMessage(result.ok ? '바꾸기 전 애드온으로 되돌렸습니다.' : result.message)
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }

  const stopped = state?.interrupted
  if (stopped) {
    return <div className="play-addon-update">
      <p role="alert" className="caption gym-play-reason">
        {'애드온 바꾸기가 중간에 멈췄습니다.'}
        {stopped.backup && ` 바꾸기 전 애드온은 ${stopped.backup}/workbench_play에 있습니다.`}
        {stopped.problem && `\n${stopped.problem}`}
      </p>
      {stopped.restorable && <Button disabled={busy} onClick={() => void restore()}>되돌리기</Button>}
      {message && <p role="alert" className="caption gym-play-reason">{message}</p>}
    </div>
  }
  if (!state?.old.length || (!state.installed && !install)) {
    return <>
      {message && <p role="status" className="caption gym-play-reason">{message}</p>}
      {!message && state?.backup && <p className="caption gym-play-reason">{addonBackupNote(state.backup)}</p>}
    </>
  }
  return <div className="play-addon-update">
    <p className="caption gym-play-reason">
      {state.installed ? `애드온이 옛 판입니다: ${state.old.join(', ')}\n${oldNote(state.old)}` : '게임에 실행 애드온이 없습니다.'}
      {state.edited.length > 0 && `\n게임에서 고친 파일 ${state.edited.join(', ')}도 앱 것으로 덮습니다.`}
      {state.installed && '\n바꾸기 전 애드온은 게임 안 .workbench/addon-backups 폴더에 통째로 남깁니다.'}
    </p>
    <Button disabled={busy} onClick={() => void update()}>{state.installed ? '앱 것으로 바꾸기' : '앱의 애드온 넣기'}</Button>
    {message && <p role="alert" className="caption gym-play-reason">{message}</p>}
  </div>
}
