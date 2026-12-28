import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RoomGoal } from '../../../shared/maker/map'
import { roomExitNames, roomFootprints, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { applyPlanDoor, applySketch, moveExits, nextSketchUse, planDoorExits, planGoalState, SKETCH_USES, sketchKey, sketchRects, type RoomPlan, type RoomPlanDoor, type RoomPlanEdit, type RoomPlanRect, type StrayExit } from '../../../shared/maker/roomPlan'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { RoomPicks } from './RoomPicks'
import { roomAssetName } from './RoomThumb'
import './room-plan.css'

const OPENS = { 'enemy-clear': '적을 다 잡으면', task: '방 목표를 이루면', key: '열쇠', switch: '스위치' } as const

const strayKey = ({ id, cell, why }: StrayExit): string => [id, ...cell, why].join()

/** 「기획에서 온 것」: what 기획판 sent for this room beside what the room has. Nothing goes into the room until its button is pressed. */
export function RoomPlanPanel({ gameId, room, map, snapshot, disabled, onGoal, onMap, onSketch }: {
  gameId: string; room: string; map: RoomPlacement; snapshot: RoomSnapshot; disabled: boolean
  /** Opens the goal tool with these filled in; the rest is chosen there. */
  onGoal: (draft: Partial<RoomGoal>) => void
  onMap: (next: RoomPlacement) => void
  /** Shapes to show over the room, or null. */
  onSketch: (rects: RoomPlanRect[] | null) => void
}): ReactNode {
  const [plan, setPlan] = useState<RoomPlan | null>(null)
  const [problem, setProblem] = useState('')
  const [over, setOver] = useState(false)
  /** Whether to move an exit the sketch leaves in the ground or in the air, by `strayKey`. */
  const [moves, setMoves] = useState<Record<string, boolean>>({})
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    let active = true
    const read = (): void => {
      window.wb.roomPlan(gameId, room).then((next) => { if (active) { setPlan(next); setProblem('') } }, (error: unknown) => { if (active) setProblem(errorText(error)) })
    }
    read()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'maker') read() })
    return () => { active = false; off() }
  }, [gameId, room])
  const sketch = plan?.sketch
  const uses = plan?.uses
  const rects = useMemo(() => sketch && uses ? sketchRects(map, sketch, uses) : null, [sketch, uses, map.size, map.view])
  useEffect(() => {
    onSketch(over ? rects : null)
    return () => onSketch(null)
    // The editor passes a new function on each draw.
  }, [over, rects])
  const asIs = useMemo(() => plan && (plan.sketch || plan.applied) ? applySketch(map, plan, roomFootprints(snapshot.props)) : null, [map, plan, snapshot.props])
  const strays = asIs?.strays ?? []
  const moving = strays.filter((stray) => stray.to && moves[strayKey(stray)])
  const undecided = strays.some((stray) => stray.to && moves[strayKey(stray)] === undefined)
  const result = plan && moving.length ? applySketch(moveExits(map, moving), plan, roomFootprints(snapshot.props)) : asIs

  if (!plan) return problem ? <section className="room-plan" aria-label="기획에서 온 것"><p role="alert">받은 기획을 읽을 수 없습니다 · {problem}</p></section> : null
  const save = (edit: RoomPlanEdit): void => {
    if (edit.uses) setPlan({ ...plan, uses: { ...plan.uses, ...edit.uses } })
    window.wb.editRoomPlan(gameId, room, edit).then((next) => { setPlan(next); setProblem('') }, (error: unknown) => setProblem(errorText(error)))
  }

  /** The button goes away once it is done. Focus stays in the editor, so ⌘Z takes the change back. */
  const change = (next: RoomPlacement): void => {
    panel.current?.focus({ preventScroll: true })
    onMap(next)
  }

  const itemPick = (id: string, name: string): ReactNode => {
    const linked = plan.items[id]
    const names = Object.keys(snapshot.items ?? {})
    const first = plan.suggested[id]
    const lost = linked !== undefined && !names.includes(linked)
    const label = (item: string) => roomAssetName(snapshot, { kind: 'item', name: item })
    return <>
      <span className="room-plan-state" data-need={linked === undefined || lost || undefined}>{lost ? '연결한 아이템 없음' : linked === undefined ? '연결 필요' : '연결함'}</span>
      {names.length ? <RoomPicks label={`${name}에 이을 게임 아이템`} value={linked ?? ''} disabled={disabled} onPick={(asset) => save({ item: { id, asset: asset || null } })}
        picks={[{ value: '', label: '고르지 않음' }, ...[...names].sort((a, b) => Number(b === first) - Number(a === first))
          .map((item) => ({ value: item, label: item === first ? `${label(item)} · 같은 aixel 에셋` : label(item), image: snapshot.items?.[item]?.image, display: snapshot.items?.[item]?.display }))]} />
        : <p>게임에 아이템 없음 · aixel에서 만들어 가져온 뒤 연결</p>}
    </>
  }

  const { goal } = plan
  const goalItem = goal && plan.items[goal.item]
  const usable = goalItem !== undefined && snapshot.items?.[goalItem] ? goalItem : undefined
  const state = goal && planGoalState(map.goal, goal, usable)
  const applyGoal = (): void => {
    if (!goal) return
    if (map.goal) return change({ ...map, goal: { ...map.goal, count: goal.count, ...(usable && { item: usable }) } })
    onGoal({ count: goal.count, ...(usable && { item: usable }) })
  }

  const strayPick = (stray: StrayExit): ReactNode => {
    const index = map.exits.findIndex(({ id }) => id === stray.id)
    const name = [roomExitNames(map)[index], map.exits[index].link?.roomTitle].filter(Boolean).join(' · ')
    const key = strayKey(stray)
    return <div key={key} className="room-plan-stray" role="group" aria-label={`「${name}」 출입구 자리`}>
      <p className="room-plan-state" data-need>「{name}」 출입구 · {stray.why === 'buried' ? '방 그림의 바닥에 묻힘' : '밑의 바닥이 없어짐'}</p>
      {stray.to ? ([[true, '바닥 위로 옮기기'], [false, '그대로 두기']] as const).map(([move, label]) =>
        <Button key={label} variant="segment" pressed={moves[key] === move} disabled={disabled} onClick={() => setMoves({ ...moves, [key]: move })}>{label}</Button>)
        : <p>옮길 빈 바닥을 찾지 못함 · 적용한 뒤 직접 옮기기</p>}
    </div>
  }

  const door = (entry: RoomPlanDoor, index: number): ReactNode => {
    const exits = planDoorExits(map.exits, entry)
    const same = !!entry.opens && exits.length > 0 && exits.every(({ opens }) => opens === entry.opens)
    const waits = same && entry.opens === 'switch' && exits.some((exit) => exit.switch === undefined)
    return <div key={index} className="room-plan-part">
      <h3>「{entry.title}」(으)로 가는 문</h3>
      <p>기획 · {entry.opens ? OPENS[entry.opens] : '여는 방법을 정하지 않음'}{entry.need && ` · 필요한 것 「${entry.need.name}」`}</p>
      {exits.length ? <p>방 · {exits.map(({ opens }) => opens ? OPENS[opens] : '늘 열림').join(', ')}</p>
        : <p className="room-plan-state" data-need>이 방에 그 문 없음 · 지도에서 문을 먼저 잇기</p>}
      {entry.need && itemPick(entry.need.id, entry.need.name)}
      {entry.need && entry.opens === 'key' && <p>연결한 아이템을 놓고 「열쇠」로 정하세요. 게임에서는 어느 열쇠든 하나를 씁니다.</p>}
      {!entry.opens ? <p className="room-plan-state" data-need>조건 연결 필요 · 문을 눌러 여는 방법 고르기</p>
        : waits ? <p className="room-plan-state" data-need>연결 필요 · 문을 눌러 스위치로 쓸 소품 고르기</p>
          : same ? <p className="room-plan-state">기획과 같음</p>
            : exits.length > 0 && <Button disabled={disabled} onClick={() => change(applyPlanDoor(map, entry))}>문을 기획대로 바꾸기</Button>}
    </div>
  }

  return <section ref={panel} tabIndex={-1} className="room-plan" aria-label="기획에서 온 것">
    {problem && <p role="alert">{problem}</p>}
    <div className="room-plan-parts">
      {goal && <div className="room-plan-part">
        <h3>목표 · {goal.name} {goal.count}개</h3>
        {goal.destination && <p>도착할 곳 · {goal.destination}</p>}
        {goal.action && <p>성공하면 · {goal.action}</p>}
        {itemPick(goal.item, goal.name)}
        {map.goal && state === 'different' && <p>방 · {map.goal.item ? roomAssetName(snapshot, { kind: 'item', name: map.goal.item }) + ' ' + map.goal.count + '개' : '모을 것 없음'}</p>}
        {state === 'same' ? <p className="room-plan-state">{usable ? '방 목표와 같음' : '개수는 방 목표와 같음'}</p>
          : <Button disabled={disabled || (map.goal?.item === null && !usable)} onClick={applyGoal}>{state === 'missing' ? '방 목표로 옮기고 도착할 곳 그리기' : '방 목표를 기획 값으로 바꾸기'}</Button>}
      </div>}
      {result && <div className="room-plan-part">
        <h3>{sketch ? '방 그림' : '기획에서 방 그림이 빠짐'}</h3>
        {sketch && rects && <>
          <svg className="room-plan-sketch" viewBox={`0 0 ${map.size[0]} ${map.size[1]}`} role="group" aria-label="방 그림의 도형">
            {rects.map(({ area: [x, y, width, height], use, color, label }, index) => {
              const next = (): void => save({ uses: { [sketchKey(sketch.blocks[index])]: nextSketchUse(map, use) } })
              return <rect key={index} x={x} y={y} width={width} height={height} fill={color} role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled}
                aria-label={`도형 ${index + 1} · ${label}`} vectorEffect="non-scaling-stroke" onClick={() => { if (!disabled) next() }}
                onKeyDown={(event) => {
                  if (disabled || (event.key !== 'Enter' && event.key !== ' ')) return
                  event.preventDefault()
                  next()
                }}><title>{label}</title></rect>
            })}
          </svg>
          <ul className="room-plan-uses">{Object.entries(SKETCH_USES).filter(([use]) => use !== 'platform' || map.view === 'side')
            .map(([use, { label, color }]) => <li key={use}><i style={{ background: color }} />{label}</li>)}</ul>
          <p>도형을 누르면 쓰임이 바뀝니다. 장식은 지나는 길을 바꾸지 않습니다.</p>
          <Button variant="segment" pressed={over} onClick={() => setOver(!over)}>방 위에 겹쳐 보기</Button>
        </>}
        {result.kept > 0 && <p>직접 고쳤거나 무엇이 놓인 {result.kept}칸은 그대로 둡니다</p>}
        {strays.map(strayPick)}
        {undecided && <p>출입구를 어떻게 할지 고르면 적용할 수 있습니다</p>}
        {result.changed > 0 || moving.length > 0 ? <Button disabled={disabled || undecided} onClick={() => { change(result.next); save({ applied: result.applied }) }}>
          {sketch ? `방에 적용 · ${result.changed}칸${moving.length ? `, 출입구 ${moving.length}개` : ''}` : `방 그림으로 놓은 ${result.changed}칸 되돌리기`}</Button> : <p className="room-plan-state">방에 더 옮길 칸 없음</p>}
      </div>}
      {plan.doors.map(door)}
    </div>
  </section>
}
