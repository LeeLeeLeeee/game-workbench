import { useEffect, useRef, useState } from 'react'
import { GAME_GENRES } from '../../shared/gameGenre'
import { CAMERA_VIEWS } from '../../shared/maker/kinds'
import { PLAN_VIEWS, type NewGameRequest } from '../../shared/openRequest'
import type { GameView } from '../../shared/types'
import { errorText } from '../input'
import { Button } from '../ui'
import './start.css'

/** 기획판에서 온 「새 게임」의 확인. The game is made only by its button. */
export function PlannedGameDialog({ request, onMade, onClose }: {
  request: NewGameRequest; onMade: (added: { game: GameView; warning?: string }) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const make = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      const made = await window.wb.makePlannedGame(request)
      if (!('problem' in made)) return onMade(made)
      setProblem(made.problem)
    } catch (error) {
      setProblem(errorText(error))
    }
    setBusy(false)
  }
  const view = CAMERA_VIEWS.find(({ id }) => id === PLAN_VIEWS[request.view])
  return <dialog className="settings planned-dialog" aria-label="새 게임 만들기" ref={ref}
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <div className="eyebrow">기획에서 온 요청</div>
    <h2>새 게임을 만들까요?</h2>
    <dl className="planned-facts">
      <dt>이름</dt><dd>{request.name}</dd>
      <dt>화면 크기</dt><dd>{request.size[0]} × {request.size[1]}px</dd>
      <dt>시점</dt><dd>{view?.label}</dd>
      {request.genre && <><dt>장르</dt><dd>{GAME_GENRES[request.genre].label}</dd></>}
      <dt>폴더</dt><dd>{request.folder}</dd>
    </dl>
    <p className="field-help">화면 크기는 만든 뒤 게임 지도에서, 시점은 게임 설정에서 바꿀 수 있습니다.</p>
    {problem && <p role="alert">{problem}</p>}
    <div className="settings-foot">
      <Button disabled={busy} onClick={onClose}>취소</Button>
      <Button variant="primary" disabled={busy} onClick={() => void make()}>게임 만들기</Button>
    </div>
  </dialog>
}
