import { useEffect, useRef } from 'react'
import type { RoomsPlay } from '../../../shared/maker/roomVersions'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { Button } from '../../ui'

/** 「해 보기」 stopped before any room went in (K1): which rooms to look at, or to leave out this time. */
export function PlayStops({ gameId, play: { message, stopped }, onOpen, onSkip, onClose }: {
  gameId: string; play: Extract<RoomsPlay, { ok: false }>; onOpen: (room: string) => void; onSkip: () => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="mk-manage-dialog" aria-label="해 보기 전에 확인할 방" onClose={onClose}>
    <h2 className="h-card">해 보기 전에 확인할 방이 있습니다</h2>
    <p className="caption">{message}</p>
    <ul className="play-stops">
      {stopped.map(({ room, title, message }) => <li key={room}>
        <span><strong>{title}</strong><span className="caption">{message}</span></span>
        <Button onClick={() => onOpen(room)}>방에서 확인</Button>
      </li>)}
    </ul>
    {stopped.some(({ addonOutdated }) => addonOutdated) && <PlayAddonUpdate gameId={gameId} install />}
    <div className="mk-manage-footer">
      <Button autoFocus onClick={() => dialog.current?.close()}>취소</Button>
      <Button onClick={onSkip}>{stopped.length > 1 ? '이 방들 빼고 해 보기' : '이 방 빼고 해 보기'}</Button>
    </div>
  </dialog>
}
