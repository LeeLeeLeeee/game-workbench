import { useEffect, useRef, useState } from 'react'
import type { PlannedRooms, PlannedRoomsResult } from '../../shared/openRequest'
import { errorText } from '../input'
import { Button } from '../ui'
import './start.css'

/** 기획판에서 온 「빈 방 만들기」의 확인. Rooms and doors are made only by its button. */
export function PlannedRoomsDialog({ planned, onMade, onClose }: {
  planned: PlannedRooms; onMade: (result: Exclude<PlannedRoomsResult, { problem: string }>) => void; onClose: () => void
}) {
  const { game, request, make, join, doors, byHand, joined } = planned
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const run = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      const made = await window.wb.makePlannedRooms(request)
      if (!('problem' in made)) return onMade(made)
      setProblem(made.problem)
    } catch (error) {
      setProblem(errorText(error))
    }
    setBusy(false)
  }
  const names = new Map([...make, ...join].map(({ piece, name }) => [piece, name]))
  return <dialog className="settings planned-dialog" aria-label="기획의 방 만들기" ref={ref}
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <div className="eyebrow">기획에서 온 요청 · {game}</div>
    <h2>{make.length ? `빈 방 ${make.length}개를 만들까요?` : `문 ${doors.length}개를 이을까요?`}</h2>
    <div className="planned-lists">
      {make.length > 0 && <section aria-label="새로 만들 방">
        <h3>새로 만들 방 {make.length}</h3>
        <ul>{make.map(({ piece, name, size, start }) => <li key={piece}>{name}
          <span className="caption"> {size[0]} × {size[1]}px{start && ' · 게임이 시작하는 방'}</span></li>)}</ul>
      </section>}
      {join.length > 0 && <section aria-label="문만 이을 방">
        <h3>이미 있어 문만 이을 방 {join.length}</h3>
        <ul>{join.map(({ piece, name }) => <li key={piece}>{name}</li>)}</ul>
      </section>}
      {doors.length > 0 && <section aria-label="이을 문">
        <h3>이을 문 {doors.length}</h3>
        <ul>{doors.map(({ a, b }) => <li key={`${a} ${b}`}>{names.get(a)} ↔ {names.get(b)}</li>)}</ul>
      </section>}
      {byHand.length > 0 && <section aria-label="직접 놓아야 할 문">
        <h3>직접 놓아야 할 문 {byHand.length}</h3>
        <ul>{byHand.map(({ a, b }) => <li key={`${a} ${b}`}>{names.get(a)} ↔ {names.get(b)}</li>)}</ul>
        <p className="field-help">방에 놓을 자리가 없어 만들지 않습니다. 만든 뒤 방을 열어 직접 놓으세요.</p>
      </section>}
    </div>
    <p className="field-help">{joined > 0 && `이미 이어진 문 ${joined}개는 그대로 둡니다. `}문의 자리는 방의 모양에 맞춰 정합니다.</p>
    {problem && <p role="alert">{problem}</p>}
    <div className="settings-foot">
      <Button disabled={busy} onClick={onClose}>취소</Button>
      <Button variant="primary" disabled={busy} onClick={() => void run()}>{make.length ? '방 만들기' : '문 잇기'}</Button>
    </div>
  </dialog>
}
