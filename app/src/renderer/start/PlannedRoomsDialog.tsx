import { useEffect, useRef, useState } from 'react'
import type { PlannedChange, PlannedDoor, PlannedGoal, PlannedRooms, PlannedRoomsResult } from '../../shared/openRequest'
import { errorText } from '../input'
import { Button } from '../ui'
import { SketchThumb } from './SketchThumb'
import './start.css'

const OPENS = { 'enemy-clear': '적을 다 잡으면 열림', task: '방 목표를 이루면 열림', key: '열쇠로 열림', switch: '스위치를 누르면 열림' } as const
const goalText = ({ name, count, destination }: PlannedGoal): string => `${name} ${count}개를 모아 ${destination ? `「${destination}」에 도착` : '도착'}`
const conditionText = ({ need, opens }: PlannedDoor): string => [opens && OPENS[opens], need && `필요한 것: ${need.name}`].filter(Boolean).join(' · ') || '늘 열림'

function Change({ change }: { change: PlannedChange }) {
  if (change.kind === 'sketch') return <li>{change.name} · 방 그림 {!change.after ? '빠짐' : change.before ? '바뀜' : '새로 옴'}
    <div className="planned-sketches">{change.before && <SketchThumb sketch={change.before} />}{change.before && change.after && <span aria-hidden="true">→</span>}{change.after && <SketchThumb sketch={change.after} />}</div></li>
  const words = change.kind === 'goal' ? [change.before && goalText(change.before), change.after && goalText(change.after)]
    : [change.before && conditionText(change.before), change.after && conditionText(change.after)]
  return <li>{change.kind === 'goal' ? `${change.name} · 목표` : `${change.name} → ${change.to} · 문`}
    <span className="caption"> {words[0] ?? '없음'} → {words[1] ?? '빠짐'}</span></li>
}

/** 기획판에서 온 「빈 방 만들기」의 확인. Rooms and doors are made only by its button. */
export function PlannedRoomsDialog({ planned, onMade, onClose }: {
  planned: PlannedRooms; onMade: (result: Exclude<PlannedRoomsResult, { problem: string }>) => void; onClose: () => void
}) {
  const { game, request, make, join, doors, byHand, joined, changes } = planned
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
  const waits = make.some(({ goal, sketch }) => goal || sketch) || doors.some(({ need, opens }) => need || opens === 'switch')
  const names = new Map([...make, ...join].map(({ piece, name }) => [piece, name]))
  return <dialog className="settings planned-dialog" aria-label="기획의 방 만들기" ref={ref}
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <div className="eyebrow">기획에서 온 요청 · {game}</div>
    <h2>{make.length ? `빈 방 ${make.length}개를 만들까요?` : doors.length ? `문 ${doors.length}개를 이을까요?` : `바뀐 기획 ${changes.length}건을 받을까요?`}</h2>
    <div className="planned-lists">
      {make.length > 0 && <section aria-label="새로 만들 방">
        <h3>새로 만들 방 {make.length}</h3>
        <ul>{make.map(({ piece, name, size, start, goal, sketch }) => <li key={piece} className={sketch && 'planned-room'}>
          {sketch && <SketchThumb sketch={sketch} />}
          <span>{name}<span className="caption"> {size[0]} × {size[1]}px{start && ' · 게임이 시작하는 방'}</span>
            {goal && <span className="caption planned-goal">목표 · {goalText(goal)}</span>}</span></li>)}</ul>
      </section>}
      {changes.length > 0 && <section aria-label="바뀐 기획">
        <h3>바뀐 기획 {changes.length}</h3>
        <ul>{changes.map((change, index) => <Change key={index} change={change} />)}</ul>
        <p className="field-help">게임에 있는 방과 문은 바꾸지 않습니다. 방을 열어 견준 뒤 직접 적용합니다.</p>
      </section>}
      {join.length > 0 && doors.length > 0 && <section aria-label="문만 이을 방">
        <h3>이미 있어 문만 이을 방 {join.length}</h3>
        <ul>{join.map(({ piece, name }) => <li key={piece}>{name}</li>)}</ul>
      </section>}
      {doors.length > 0 && <section aria-label="이을 문">
        <h3>이을 문 {doors.length}</h3>
        <ul>{doors.map((door) => <li key={`${door.a} ${door.b}`}>{names.get(door.a)} ↔ {names.get(door.b)}
          {(door.need || door.opens) && <span className="caption"> {names.get(door.a)} 쪽 문 · {conditionText(door)}</span>}</li>)}</ul>
      </section>}
      {byHand.length > 0 && <section aria-label="직접 놓아야 할 문">
        <h3>직접 놓아야 할 문 {byHand.length}</h3>
        <ul>{byHand.map(({ a, b }) => <li key={`${a} ${b}`}>{names.get(a)} ↔ {names.get(b)}</li>)}</ul>
        <p className="field-help">방에 놓을 자리가 없어 만들지 않습니다. 만든 뒤 방을 열어 직접 놓으세요.</p>
      </section>}
    </div>
    <p className="field-help">{joined > 0 && `이미 이어진 문 ${joined}개는 그대로 둡니다. `}{(make.length > 0 || doors.length > 0) && '문의 자리는 방의 모양에 맞춰 정합니다. '}{waits && '목표, 방 그림, 문에 필요한 것은 만든 방을 열어 「기획에서 온 것」에서 연결합니다.'}</p>
    {problem && <p role="alert">{problem}</p>}
    <div className="settings-foot">
      <Button disabled={busy} onClick={onClose}>취소</Button>
      <Button variant="primary" disabled={busy} onClick={() => void run()}>{make.length ? '방 만들기' : doors.length ? '문 잇기' : '기획 받기'}</Button>
    </div>
  </dialog>
}
