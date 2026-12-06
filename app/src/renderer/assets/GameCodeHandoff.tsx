import { useRef, useState } from 'react'
import type { MapOutput } from '../../shared/maker/map'
import { errorText } from '../input'
import { Button } from '../ui'

export function GameCodeHandoff({ gameId, room, draft }: { gameId: string; room?: string; draft?: MapOutput }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const read = async (copy: boolean): Promise<void> => {
    setNotice('')
    setBusy(true)
    try {
      const message = await window.wb.gameCodeHandoff(gameId, room, draft)
      setText(message)
      if (copy) {
        await navigator.clipboard.writeText(message)
        setNotice('복사했습니다.')
      }
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  if (room) return <div className="room-publish-compatibility">
    <p className="caption">이 방을 게임에 쓰려면 아래 글을 코드 AI에게 보내세요.</p>
    <Button type="button" disabled={busy} onClick={() => void read(true)}>복사</Button>
    {notice && <span role="status"> {notice}</span>}
  </div>

  return <>
    <Button onClick={() => {
      setText('')
      dialog.current?.showModal()
      void read(false)
    }}>코드 AI에게 보낼 글</Button>
    <dialog ref={dialog} className="mk-manage-dialog" aria-label="코드 AI에게 보낼 글">
      <h2>코드 AI에게 보낼 글</h2>
      <textarea className="input" aria-label="코드 AI에게 보낼 글" readOnly value={text} rows={14} cols={52} />
      {notice && <p role="status">{notice}</p>}
      <div className="mk-manage-footer">
        <Button type="button" onClick={() => dialog.current?.close()}>닫기</Button>
        <Button type="button" disabled={busy || !text} onClick={() => void read(true)}>복사</Button>
      </div>
    </dialog>
  </>
}
