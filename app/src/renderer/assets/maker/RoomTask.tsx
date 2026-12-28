import { validWaves, startWaves } from './waveEdit'
import { useState } from 'react'
import { actorEndsGame, canEndGame, type RoomTask } from '../../../shared/maker/map'
import type { RoomPlacement } from '../../../shared/maker/room'

export function taskTitle(task?: RoomTask): string {
  if (!task) return ''
  return [task.fell && `${task.fell}마리`, task.seconds && `${task.seconds}초 ${task.end === 'win' ? '버티기' : '안에 끝내기'}`].filter(Boolean).join(' · ')
}

function totalEnemies(map: RoomPlacement, seconds = Infinity): number {
  let elapsed = 0
  const times = seconds !== Infinity && validWaves(map) ? map.waveWaitMs?.map((ms, i) => {
    if (map.actors.some(a => a.spawn?.waveNos?.includes(i + 1))) elapsed += ms
    return elapsed
  }) : undefined
  return map.actors.reduce((sum, { tag, spawn }) => {
    if (tag !== 'spawn' || !spawn) return sum + Number(canEndGame(tag))
    if (seconds === Infinity) return sum + spawn.list.length
    if (times && spawn.waveNos) return sum + spawn.waveNos.filter(n => times[n - 1] <= seconds * 1000).length
    return sum + spawn.list.filter((_, index) => 800 + index * spawn.gapMs <= seconds * 1000).length
  }, 0)
}

export function TaskPreview({ map }: { map: RoomPlacement }) {
  const { task } = map
  if (!task) return <div>Enter를 누르거나 칸을 벗어나면 저장됩니다. 시간과 쓰러뜨리기 중 한 가지만 정할 수도 있어요.</div>
  const { seconds, fell, end } = task
  const total = totalEnemies(map)
  const inTime = seconds ? totalEnemies(map, seconds) : total
  const result = map.exits.some(exit => exit.opens === 'task') ? '문이 열려요' : '게임에서 이겨요'
  const early = map.goal || map.exits.some(exit => exit.opens !== 'task') || map.actors.some(actorEndsGame)
  return <div className="room-task-preview">
    <strong>게임에 보이는 목표</strong>
    <div>
      {seconds && <>남은 시간 <b>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</b></>}
      {fell && <>쓰러뜨림 <b>0 / {fell}</b></>}
    </div>
    {seconds && end === 'win' ? <p>{fell && `${fell}마리를 쓰러뜨리고 `}{seconds}초가 끝날 때까지 버티면 {result}.</p>
      : <p>{seconds && `${seconds}초 안에 `}{fell}마리를 쓰러뜨리면 {result}.</p>}
    {seconds && fell && <p>시간이 다 됐을 때 {fell}마리를 못 채우면 이 방부터 다시 시작해요.</p>}
    {fell && total < fell ? <p className="room-height-notice">나올 적이 {total}마리라 목표에 {fell - total}마리 모자라요.</p>
      : fell && seconds && inTime < fell ? <p className="room-height-notice">등장 간격대로면 {seconds}초 안에 최대 {inTime}마리만 나와요.</p>
      : seconds && end === 'win' && fell === total && <p className="room-height-notice">나올 적 {total}마리, 목표 {fell}마리라 다 잡으면 남은 시간에 적이 없어요.</p>}
    {early && <p>다른 목표나 출입구로 먼저 끝날 수 있어요.</p>}
  </div>
}

// Editor limits only. Older, larger goals remain valid when reading or editing other fields.
const MAX_ENEMIES = 9999
const MAX_SECONDS = 3599 // 59:59

function Count({ label, value, min = 1, max, change, ready }: {
  label: string; value?: number; min?: number; max: number; change: (value: number) => void; ready?: (valid: boolean) => void
}) {
  const [draft, setDraft] = useState<string>()
  const range = `${min}부터 ${max}까지`
  return <input type="number" min={min} max={max} title={range} aria-label={label} value={draft ?? value ?? ''} placeholder="입력"
    onChange={({ currentTarget: field }) => {
      setDraft(field.value)
      ready?.(field.value !== '' && field.validity.valid)
    }}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.currentTarget.blur()
    }}
    onBlur={({ currentTarget: field }) => {
      setDraft(undefined)
      ready?.(false)
      if (draft === undefined || !field.validity.valid || !field.value || field.valueAsNumber === value) return
      change(field.valueAsNumber)
    }} />
}

function Waves({ map, update, open }: { open: () => void; map: RoomPlacement; update: (room: RoomPlacement) => void }) {
  const spots = map.actors.filter(a => a.tag === 'spawn' && a.spawn)
  const [selection, select] = useState<number[]>([])
  const [pending, setPending] = useState(false)
  if (!spots.length) return <div><strong>다음 무리</strong>「놓기」에서 적이 차례로 나올 곳을 먼저 정하세요.</div>
  if (validWaves(map)) return <div><strong>다음 무리</strong><button type="button" onClick={open}>무리 {map.waveWaitMs?.length}개 편집</button></div>
  const group = <button type="button" onClick={() => { update(startWaves(map)); open() }}>무리로 나누기</button>
  if (map.waveWaitMs) return <div><strong>다음 무리</strong>등장 위치가 바뀌었어요. 현재 줄로 다시 나눠 주세요.{group}</div>
  const selected = spots.filter(a => selection.includes(a.order))
  const targets = selected.length ? selected : spots
  const values = new Set(targets.map(a => a.spawn?.nextWhenLeft))
  const left = values.size === 1 ? targets[0].spawn?.nextWhenLeft : undefined
  function apply(nextWhenLeft?: number) {
    setPending(false)
    update({ ...map, actors: map.actors.map(actor => {
      if (!actor.spawn || !targets.includes(actor)) return actor
      const spawn = { ...actor.spawn }
      if (nextWhenLeft === undefined) delete spawn.nextWhenLeft
      else spawn.nextWhenLeft = nextWhenLeft
      return { ...actor, spawn }
    }) })
  }
  return <div className="room-waves">
    <strong>다음 무리</strong>
    <details onBlur={e => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
    }}>
      <summary>등장 위치 {targets.length}곳{selected.length ? ' 선택' : ' 모두'}</summary>
      <div>
        <button type="button" onClick={() => { select([]); setPending(false) }}>모두</button>
        {spots.map(({ order, at, spawn }, i) => <label key={order}>
          <input type="checkbox" checked={selection.includes(order)} onChange={e => {
            select(e.target.checked ? [...selection, order] : selection.filter(n => n !== order))
            setPending(false)
          }} />{i + 1}번 ({at.join(', ')}) · {spawn?.list.length}마리
        </label>)}
      </div>
    </details>
    <span>
      <button type="button" aria-pressed={!pending && left === undefined && values.size === 1} onClick={() => apply()}>간격대로</button>
      <button type="button" aria-pressed={pending || left !== undefined} onClick={() => setPending(true)}>남은 적이</button>
    </span>
    {pending || left !== undefined ? <><Count label="남은 적 수" min={0} max={MAX_ENEMIES} value={left} change={apply} />마리 이하일 때</>
      : values.size > 1 && '위치마다 다름'}
    {group}
  </div>
}

export function RoomTaskDock({ openWaves, map, exitNames, disabled, update, arrival, warnDoor }: {
  openWaves: () => void
  map: RoomPlacement; exitNames: string[]; disabled: boolean; update: (room: RoomPlacement) => void; arrival: () => void; warnDoor: () => void
}) {
  const { task, exits } = map
  const doors = exits.filter(e => e.opens === 'task')
  const [addCount, setCount] = useState(false)
  const [countReady, setCountReady] = useState(false)
  const [timeReady, setTimeReady] = useState(false)
  const [mode, setMode] = useState<RoomTask['end']>()
  const time = task?.seconds ? task.end : mode
  function save(fell?: number, seconds?: number, end: RoomTask['end'] = 'win') {
    const next = { ...map }
    if (!fell && !seconds) delete next.task
    else next.task = { ...(fell && { fell }), ...(seconds && { seconds }), end }
    update(next)
    if (seconds || !fell) setMode(undefined)
    if (fell || !seconds) setCount(false)
  }
  function chooseDoor(id: string) {
    update({ ...map, exits: exits.map(exit => {
      if (exit.id === id) return { ...exit, opens: 'task' }
      if (exit.opens !== 'task') return exit
      const { opens, ...rest } = exit
      return rest
    }) })
    if (id) warnDoor()
  }
  return <div className="room-task">
    <nav>
      <div>쓰러뜨리기 · 시간<small>{taskTitle(task) || '수와 시간 정하기'}</small></div>
      <button type="button" onClick={arrival} disabled={disabled}>{map.goal ? '도착하기' : '목표 추가 · 도착하기'}<small>모을 아이템도 정할 수 있음</small></button>
    </nav>
    <fieldset disabled={disabled}>
      <div>
        <strong><label><input type="checkbox" checked={!!task?.fell || addCount}
          disabled={!!task?.fell && (task.end === 'lose' || (!!doors.length && !task.seconds))}
          onChange={e => task?.fell ? save(undefined, task.seconds) : setCount(e.target.checked)} /> 쓰러뜨리기</label></strong>
        {(task?.fell || addCount) && <><Count label="쓰러뜨릴 수" max={MAX_ENEMIES} ready={setCountReady} value={task?.fell} change={n => save(n, task?.seconds, task?.end)} />마리</>}
        <small>이 방에 나올 적 {totalEnemies(map)}마리</small>
        {task && <button type="button" disabled={!!doors.length} title={doors.length ? '먼저 목표 문 연결을 해제하세요' : undefined} onClick={() => save()}>목표 빼기</button>}
      </div>
      <div><strong>시간</strong>
        <span>
          <button type="button" aria-pressed={!time} disabled={!!doors.length && !task?.fell} onClick={() => task?.seconds ? save(task.fell) : setMode(undefined)}>없음</button>
          {(['win', 'lose'] as const).map(end => <button type="button" key={end} aria-pressed={time === end}
            disabled={end === 'lose' && !task?.fell && !countReady} title={end === 'lose' && !task?.fell && !countReady ? '쓰러뜨릴 수를 먼저 정하세요' : undefined}
            onClick={() => task?.seconds ? save(task.fell, task.seconds, end) : setMode(end)}>{end === 'win' ? '버티기' : '안에 끝내기'}</button>)}
        </span>
        {time && <><Count label="목표 시간" max={MAX_SECONDS} ready={setTimeReady} value={task?.seconds} change={n => save(task?.fell, n, time)} />초</>}
      </div>
      <div><strong>목표를 이루면</strong>
        <select aria-label="목표를 이루면" disabled={(!task && !countReady && !timeReady) || doors.length > 1} value={doors[0]?.id ?? ''} onChange={e => chooseDoor(e.target.value)}>
          <option value="">게임 끝</option>
          {exits.map((exit, i) => <option key={exit.id} value={exit.id} disabled={!!exit.opens && exit.opens !== 'task'}>{exitNames[i]} 문 열기{exit.opens && exit.opens !== 'task' && ' · 다른 조건 있음'}</option>)}
        </select>
        {doors.length > 1 && `${doors.length}곳 · 출입구에서 변경`}
      </div>
      <Waves open={openWaves} map={map} update={update} />
    </fieldset>
  </div>
}
