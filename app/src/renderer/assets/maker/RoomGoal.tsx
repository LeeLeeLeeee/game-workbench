import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { MAX_GOAL_COUNT, type RoomGoal } from '../../../shared/maker/map'
import type { RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import type { RoomPropLayer } from '../../../shared/maker/propLayers'
import { areaCorners, canGather, goalItemCount, goalProblems, goalPropIndex } from '../../../shared/maker/roomGoal'
import type { SoundEntry } from '../../../shared/sounds'
import { Button, Icon } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { EffectClock } from '../effects/effectClock'
import { useSoundAudio, type SoundAudio } from '../sound/useSoundAudio'
import { RoomPicks } from './RoomPicks'
import { StageValue } from './RoomStageParts'
import { roomAssetName } from './RoomThumb'
import './room-goal.css'

const NEW_COLLECTED_VOLUME = 60

export interface RoomGoalShow {
  sounds: readonly SoundEntry[] | undefined
  audio: SoundAudio
  clock: EffectClock
  /** The success is being shown on the stage. */
  showing: boolean
  play: (motion: RoomPropLayer | undefined, sound: string | undefined) => void
  hear: (sound: string, volume?: number) => void
  stop: () => void
}

/** 「성공 연출 미리 보기」: the prop's cuts and the sound start together and it ends when both have, as in the game. */
export function useRoomGoalShow(gameId: string, active: boolean): RoomGoalShow {
  const { data } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['assets'] })
  const sounds = useMemo(() => data?.sounds?.filter(({ sound }) => sound !== null), [data])
  const audio = useSoundAudio(gameId, active ? (sounds ?? []).map(({ id }) => id) : [])
  const [clock] = useState(() => new EffectClock())
  const [length, setLength] = useState<{ motion: number; sound: number } | null>(null)
  const stop = (): void => { audio.stop(); clock.play(false); setLength(null) }
  useEffect(() => { if (!active) stop() }, [active])
  useEffect(() => () => clock.play(false), [clock])
  useEffect(() => {
    if (!length) return
    return clock.subscribe(() => {
      const now = clock.time()
      // A sound that never says it ended (no sound device) does not keep the stage waiting.
      if (now < length.motion || (audio.isPlaying() && now < length.sound * 2)) return
      clock.play(false)
      setLength(null)
    })
  }, [clock, audio, length])
  const hear = (sound: string, volume = 100): void => {
    audio.stop()
    audio.unlock()
    audio.play(sound, volume, 1, false)
  }
  return {
    sounds, audio, clock, showing: length !== null, stop, hear,
    play: (motion, sound) => {
      stop()
      if (sound) hear(sound)
      const takes = sound ? audio.items.get(sound)?.takes ?? [] : []
      clock.set(0)
      setLength({ motion: motion?.durations.reduce((sum, ms) => sum + ms, 0) ?? 0, sound: Math.max(0, ...takes.map(({ buffer }) => buffer.duration * 1000)) })
      clock.play(true)
    }
  }
}

/** 「모아서 도착하기」 under the room. What to gather, where to go and what moves can also be pressed or dragged on the room itself. */
export function RoomGoalDock({ map, room, goal, show, disabled, onStart, onChange, onRemove }: {
  map: RoomPlacement; room: RoomSnapshot; goal: Partial<RoomGoal> | undefined; show: RoomGoalShow; disabled: boolean
  onStart: () => void; onChange: (patch: Partial<RoomGoal>) => void; onRemove: () => void
}): ReactNode {
  if (!goal) return <section className="room-palette" aria-label="방 목표">
    <div className="room-palette-list">
      <button type="button" className="room-goal-start" disabled={disabled} onClick={onStart}>
        <strong>목표 추가 · 모아서 도착하기</strong><span>아이템을 모아 정한 곳에 가면 게임이 끝남</span>
      </button>
    </div>
  </section>
  const { item, count, area, prop, sound, collectedSound } = goal
  const kinds = [...new Set([...item ? [item] : [], ...(map.items ?? []).filter(canGather).map(({ asset }) => asset),
    ...map.props.flatMap(({ change }) => change?.drop && change.drop.role !== 'key' ? [change.drop.asset] : [])])]
  const movers = map.props.flatMap((entry, index) => room.props[entry.name]?.goalMotion || (entry.order ?? index) === prop
    ? [{ value: String(entry.order ?? index), label: `${roomAssetName(room, { kind: 'prop', name: entry.name })} · 칸 (${entry.x}, ${entry.y})`, image: room.props[entry.name]?.image }] : [])
  const moving = map.props[goalPropIndex(map.props, prop)]
  const motion = moving && room.props[moving.name]?.goalMotion
  const full = item !== undefined && area !== undefined && count !== undefined ? { ...goal, item, area, count } : undefined
  const problems = full ? goalProblems(map, full, room, show.sounds?.map(({ id }) => id)) : []
  const soundPicks = (picked: string | undefined, none: string) => [{ value: '', label: none }, ...(show.sounds ?? []).map(({ id, sound: entry }) => ({ value: id, label: entry?.name ?? id })),
    ...(picked && show.sounds && !show.sounds.some(({ id }) => id === picked) ? [{ value: picked, label: '없는 소리' }] : [])]
  const collect = (id: string) => {
    if (!id) return onChange({ collectedSound: undefined })
    const volume = collectedSound?.volume ?? NEW_COLLECTED_VOLUME
    show.hear(id, volume)
    onChange({ collectedSound: { sound: id, volume } })
  }
  const setCount = (value: number) => onChange({ count: Math.max(1, Math.min(MAX_GOAL_COUNT, Math.round(value))) })
  return <section className="room-goal" aria-label="방 목표">
    <div className="room-goal-part" data-need={item === undefined || undefined}>
      <h3>무엇을 모으나요?</h3>
      {kinds.length ? <RoomPicks label="모을 아이템" value={item ?? ''} disabled={disabled} onPick={(next) => onChange({ item: next })}
        picks={kinds.map((value) => ({ value, label: roomAssetName(room, { kind: 'item', name: value }), image: room.items?.[value]?.image }))} />
        : <p>「놓기」에서 아이템을 먼저 놓아 주세요</p>}
      {item !== undefined ? <span className="room-goal-line">
        <strong className="room-goal-name">{roomAssetName(room, { kind: 'item', name: item })}</strong>
        <Button aria-label="하나 덜" disabled={disabled || (count ?? 1) <= 1} onClick={() => setCount((count ?? 1) - 1)}>−</Button>
        <StageValue label="모을 개수" value={count ?? 1} text={`${count ?? 1}개 이상`} disabled={disabled} onChange={setCount} />
        <Button aria-label="하나 더" disabled={disabled || (count ?? 1) >= MAX_GOAL_COUNT} onClick={() => setCount((count ?? 1) + 1)}>+</Button>
        <span>방에 {goalItemCount(map, item)}개</span>
      </span> : kinds.length > 0 && <p>방에서 아이템을 눌러도 됩니다</p>}
    </div>
    <div className="room-goal-part">
      <h3>다 모으면 낼 소리</h3>
      <RoomPicks label="다 모은 소리" value={collectedSound?.sound ?? ''} disabled={disabled} onPick={collect} picks={soundPicks(collectedSound?.sound, map.pickupSound ? '줍는 소리 그대로' : '없음')} />
    </div>
    <div className="room-goal-part" data-need={area === undefined || undefined}>
      <h3>어디까지 가야 하나요?</h3>
      <p>{area ? `칸 (${area[0]}, ${area[1]})부터 ${area[2]}×${area[3]}칸` : '주인공이 설 곳을 방에서 끌어 표시'}</p>
      {area && <p>다시 끌면 바뀜</p>}
    </div>
    <div className="room-goal-part">
      <h3>성공하면 움직일 소품</h3>
      {movers.length ? <RoomPicks label="움직일 소품" value={prop === undefined ? '' : String(prop)} disabled={disabled}
        picks={[{ value: '', label: '없음' }, ...movers]} onPick={(order) => onChange({ prop: order === '' ? undefined : Number(order) })} />
        : <p>{prop === undefined ? '동작이 있는 소품 없음 · aixel에서 만들어 가져오기' : <Button disabled={disabled} onClick={() => onChange({ prop: undefined })}>없는 소품 빼기</Button>}</p>}
      {moving && <p>{roomAssetName(room, { kind: 'prop', name: moving.name })} · 한 번 재생</p>}
    </div>
    <div className="room-goal-part">
      <h3>성공하면 낼 소리</h3>
      <RoomPicks label="성공 소리" value={sound ?? ''} disabled={disabled} onPick={(id) => { if (id) show.hear(id); onChange({ sound: id || undefined }) }}
        picks={soundPicks(sound, '없음')} />
    </div>
    <div className="room-goal-part room-goal-end">
      {!full ? <p role="status">{item === undefined ? '모을 아이템' : '도착 범위'}까지 정하면 저장됨</p>
        : problems.length ? <ul role="status">{problems.map((line) => <li key={line}>{line}</li>)}</ul>
          : <p role="status">{motion || sound ? '연출이 끝나면' : '도착하면 바로'} 게임 종료 화면</p>}
      <span className="room-goal-line">
        <Button icon={<Icon name={show.showing ? 'pause' : 'play'} />} disabled={!show.showing && (!motion && !sound || show.audio.loading)}
          onClick={() => { if (show.showing) show.stop(); else show.play(motion, sound) }}>{show.showing ? '멈추기' : '성공 연출 미리 보기'}</Button>
        <Button disabled={disabled} onClick={onRemove}>목표 지우기</Button>
      </span>
    </div>
  </section>
}

/** A rectangle of cells marked on the board. */
export function RoomAreaMark({ map, area, zoom, label, color, rise = 0 }: {
  map: Pick<RoomPlacement, 'view' | 'size' | 'tileSize'>; area: RoomGoal['area']; zoom: number; label: string; color?: string
  /** How far the floor there is drawn above its flat place, in map pixels. */
  rise?: number
}) {
  const points = areaCorners(map, area).map(([x, y]) => [x * zoom, (y - rise) * zoom])
  const left = Math.min(...points.map(([x]) => x)), top = Math.min(...points.map(([, y]) => y))
  const width = Math.max(...points.map(([x]) => x)) - left, height = Math.max(...points.map(([, y]) => y)) - top
  return <span className="room-area" data-area={area.join()} style={{ left, top, width, height, color }}>
    <svg aria-hidden="true" width={width} height={height}><polygon points={points.map(([x, y]) => `${x - left},${y - top}`).join(' ')} /></svg>
    <span>{label}</span>
  </span>
}
