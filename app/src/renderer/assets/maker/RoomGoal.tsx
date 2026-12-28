import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_HIDE_MS, MAX_GOAL_COUNT, type RoomGoal, type RoomArrival } from '../../../shared/maker/map'
import { PROP_STATE_NAMES } from '../../../shared/maker/prop'
import type { RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import type { RoomPropLayer } from '../../../shared/maker/propLayers'
import { areaCorners, canGather, goalItemCount, goalProblems, goalPropIndex } from '../../../shared/maker/roomGoal'
import type { SoundEntry } from '../../../shared/sounds'
import { Button, Icon } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { EffectClock, useClockTime } from '../effects/effectClock'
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
  play: (motion: RoomPropLayer | undefined, sound: string | undefined, duration: number) => void
  hear: (sound: string, volume?: number) => void
  stop: () => void
}

/** Start the picture, effect and sound together and wait for the longest one, as in the game. */
export function useRoomGoalShow(gameId: string, active: 'goal' | number | null): RoomGoalShow {
  const { data } = useWorkbenchQuery((wb) => wb.listPlayAssets(gameId), [gameId], { gameId, scopes: ['assets'] })
  const sounds = useMemo(() => data?.sounds?.filter(({ sound }) => sound !== null), [data])
  const audio = useSoundAudio(gameId, active !== null ? (sounds ?? []).map(({ id }) => id) : [])
  const [clock] = useState(() => new EffectClock())
  const [length, setLength] = useState<{ motion: number; sound: number } | null>(null)
  const stop = (): void => { audio.stop(); clock.play(false); setLength(null) }
  useEffect(() => { stop() }, [active])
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
    play: (motion, sound, duration) => {
      stop()
      if (sound) hear(sound)
      const takes = sound ? audio.items.get(sound)?.takes ?? [] : []
      clock.set(0)
      setLength({ motion: Math.max(duration, motion?.durations.reduce((sum, ms) => sum + ms, 0) ?? 0), sound: Math.max(0, ...takes.map(({ buffer }) => buffer.duration * 1000)) })
      clock.play(true)
    }
  }
}

/** 「도착하기」 under the room. What to gather, where to go and what moves can also be pressed or dragged on the room itself. */
export function RoomGoalDock({ map, room, goal, show, disabled, onStart, onChange, onRemove }: {
  map: RoomPlacement; room: RoomSnapshot; goal: Partial<RoomGoal> | undefined; show: RoomGoalShow; disabled: boolean
  onStart: () => void; onChange: (patch: Partial<RoomGoal>) => void; onRemove: () => void
}): ReactNode {
  if (!goal) return <section className="room-palette" aria-label="방 목표">
    <div className="room-palette-list">
      <button type="button" className="room-goal-start" disabled={disabled} onClick={onStart}>
        <strong>목표 추가 · 도착하기</strong><span>정한 곳에 도착하면 게임이 끝남 · 아이템 선택 가능</span>
      </button>
    </div>
  </section>
  const { item, count, area, collectedSound } = goal
  const kinds = [...new Set([...item ? [item] : [], ...(map.items ?? []).filter(canGather).map(({ asset }) => asset),
    ...map.props.flatMap(({ timedChange, change = timedChange }) => change?.drop && change.drop.role !== 'key' ? [change.drop.asset] : [])])]
  const full = item !== undefined && area !== undefined && count !== undefined ? { ...goal, item, area, count } : undefined
  const problems = full ? goalProblems(map, full, room, show.sounds?.map(({ id }) => id)) : []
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
      <RoomPicks label="모을 아이템" value={item === null ? '@none' : item ?? ''} disabled={disabled} onPick={(next) => onChange({ item: next === '@none' ? null : next })}
        picks={[{ value: '@none', label: '모을 것 없음' }, ...kinds.map((value) => ({ value, label: roomAssetName(room, { kind: 'item', name: value }), image: room.items?.[value]?.image, display: room.items?.[value]?.display }))]} />
      {item ? <span className="room-goal-line">
        <strong className="room-goal-name">{roomAssetName(room, { kind: 'item', name: item })}</strong>
        <Button aria-label="하나 덜" disabled={disabled || (count ?? 1) <= 1} onClick={() => setCount((count ?? 1) - 1)}>−</Button>
        <StageValue label="모을 개수" value={count ?? 1} text={`${count ?? 1}개 이상`} disabled={disabled} onChange={setCount} />
        <Button aria-label="하나 더" disabled={disabled || (count ?? 1) >= MAX_GOAL_COUNT} onClick={() => setCount((count ?? 1) + 1)}>+</Button>
        <span>방에 {goalItemCount(map, item)}개</span>
      </span> : item === null ? <p>도착만 하면 됩니다</p> : kinds.length > 0 && <p>방에서 아이템을 눌러도 됩니다</p>}
    </div>
    {item !== null && <div className="room-goal-part">
      <h3>다 모으면 낼 소리</h3>
      <RoomPicks label="다 모은 소리" value={collectedSound?.sound ?? ''} disabled={disabled} onPick={collect} picks={soundPicks(show, collectedSound?.sound, map.pickupSound ? '줍는 소리 그대로' : '없음')} />
    </div>}
    <div className="room-goal-part" data-need={area === undefined || undefined}>
      <h3>어디까지 가야 하나요?</h3>
      <p>{area ? `칸 (${area[0]}, ${area[1]})부터 ${area[2]}×${area[3]}칸` : '주인공이 설 곳을 방에서 끌어 표시'}</p>
      {area && <p>다시 끌면 바뀜</p>}
    </div>
    <div className="room-goal-part">
      <label className="room-goal-line">다 이룬 모습 보여 주기
        <select value={goal.showMs ?? 0} disabled={disabled} onChange={event => onChange({ showMs: Number(event.target.value) || undefined })}>
          <option value={0}>기다리지 않음</option>
          {[...new Set([500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 10000, ...goal.showMs ? [goal.showMs] : []])].sort((a, b) => a - b)
            .map(ms => <option key={ms} value={ms}>{ms / 1000}초</option>)}
        </select>
      </label>
      {goal.showMs && <p>도착하면 선이 한 번 빛납니다. 연출이 더 길면 끝까지 기다립니다.</p>}
    </div>
    <ArrivalFields map={map} room={room} value={goal} minimum={goal.showMs} disabled={disabled} show={show} end onChange={onChange} onRemove={onRemove}
      status={!full ? (item === undefined ? '모을 아이템' : '도착 범위') + '까지 정하면 저장됨' : problems.join(' · ')} />
  </section>
}

export const soundPicks = (show: RoomGoalShow, picked: string | undefined, none: string) => [{ value: '', label: none }, ...(show.sounds ?? []).map(({ id, sound: entry }) => ({ value: id, label: entry?.name ?? id })),
    ...(picked && show.sounds && !show.sounds.some(({ id }) => id === picked) ? [{ value: picked, label: '없는 소리' }] : [])]

export const effectPicks = (room: RoomSnapshot) => [{ value: '', label: '없음' },
  ...Object.entries(room.effects ?? {}).map(([id, entry]) => ({ value: id, label: entry.displayName ?? id, image: entry.image, display: entry.display }))]

/** Use the same instant as RoomLayeredProp, even on a slow frame. */
export function ArrivalHero({ clock, duration = DEFAULT_HIDE_MS, left, top, dx, dy, children }: {
  clock: EffectClock; duration?: number; left: number; top: number; dx: number; dy: number; children: ReactNode
}) {
  const remaining = Math.max(0, 1 - useClockTime(clock) / duration)
  return <span className="room-arrive-hero" style={{ left, top, visibility: remaining ? 'visible' : 'hidden',
    transform: `translate(${dx * remaining}px, ${dy * remaining}px) scale(${0.01 + 0.99 * remaining})` }}>{children}</span>
}

function HideTime({ durations, value = DEFAULT_HIDE_MS, disabled, onChange }: {
  durations: number[]; value?: number; disabled: boolean; onChange: (value?: number) => void
}) {
  let end = 0
  const times = new Map([[DEFAULT_HIDE_MS, ''], [value, '']])
  durations.forEach((ms, i) => {
    end += ms
    times.set(end, i === durations.length - 1 ? ' · 동작 끝' : ` · ${i + 2}컷 시작`)
  })
  return <label className="room-goal-line">사라지는 시간
    <select aria-label="사라지는 시간" value={value} disabled={disabled} onChange={event => {
      const ms = Number(event.target.value)
      onChange(ms === DEFAULT_HIDE_MS ? undefined : ms)
    }}>
      {[...times].sort(([a], [b]) => a - b).map(([ms, edge]) =>
        <option key={ms} value={ms}>{`${ms / 1000}초${edge}${ms === DEFAULT_HIDE_MS ? ' · 기본' : ''}`}</option>)}
    </select>
  </label>
}

export function ArrivalFields({ map, room, value, disabled, show, onChange, onRemove, status, end, minimum = 0 }: {
  map: RoomPlacement; room: RoomSnapshot; value: RoomArrival; disabled: boolean; show: RoomGoalShow
  onChange: (patch: Partial<RoomArrival>) => void; onRemove?: () => void; status?: string; end: boolean; minimum?: number
}) {
  const { prop, state, effect, hide, sound } = value
  const looks = map.props.flatMap((entry, index) => {
    const source = room.props[entry.name]
    const order = entry.order ?? index
    const label = roomAssetName(room, { kind: 'prop', name: entry.name }) + ' · 칸 (' + entry.x + ', ' + entry.y + ')'
    return [
      ...(source?.goalMotion ? [{ value: String(order), label: label + ' · 동작', image: source.image, display: source.display, prop: order, state: undefined }] : []),
      ...(source?.states ?? []).map(key => ({ value: order + '@none' + key, label: label + ' · ' + PROP_STATE_NAMES[key] + ' 그림',
        image: source.stateImages?.[key], display: source.display, prop: order, state: key }))
    ]
  })
  const chosen = looks.find(entry => entry.prop === prop && entry.state === state)
  const motion = state ? undefined : room.props[map.props[goalPropIndex(map.props, prop)]?.name]?.goalMotion
  const effects = room.effects ?? {}
  const cycle = effect ? effects[effect]?.layers?.[0]?.effect?.cycle : 0
  const duration = Math.max(minimum, state ? 450 : 0, hide ? (value.hideMs ?? DEFAULT_HIDE_MS) + 200 : 0, cycle ?? 0)
  const missing = prop !== undefined && !chosen ? '없는 소품이나 그림' : effect && !cycle ? '없는 이펙트' : ''
  const active = motion || sound || duration
  return <>
    <div className="room-goal-part room-goal-arrival">
      <h3>도착할 때 소품</h3>
      <RoomPicks label="움직일 소품" value={chosen?.value ?? (prop === undefined ? '' : '?')} disabled={disabled}
        picks={[{ value: '', label: '없음' }, ...looks]} onPick={(id) => {
          const look = looks.find(entry => entry.value === id)
          onChange({ prop: look?.prop, state: look?.state, hideMs: look === chosen ? value.hideMs : undefined })
        }} />
      {chosen && <p>{chosen.label}</p>}
    </div>
    <div className="room-goal-part">
      <h3>도착 이펙트</h3>
      <RoomPicks label="도착 이펙트" value={effect ?? ''} disabled={disabled} onPick={(id) => onChange({ effect: id || undefined })}
        picks={effectPicks(room)} />
      <label><input type="checkbox" checked={!!hide} disabled={disabled} onChange={event => onChange({ hide: event.target.checked || undefined, hideMs: undefined })} />
        {prop === undefined ? '주인공 사라지기' : '소품 안으로 사라지기'}</label>
    </div>
    <div className="room-goal-part">
      <h3>성공하면 낼 소리</h3>
      <RoomPicks label="성공 소리" value={sound ?? ''} disabled={disabled} onPick={(id) => { if (id) show.hear(id); onChange({ sound: id || undefined }) }}
        picks={soundPicks(show, sound, '없음')} />
    </div>
    <div className="room-goal-part room-goal-end">
      {hide && motion && <HideTime durations={motion.durations} value={value.hideMs} disabled={disabled} onChange={hideMs => onChange({ hideMs })} />}
      {status || missing ? <ul role="status"><li>{status || missing}</li></ul>
        : <p role="status">{active ? '연출이 끝나면' : '도착하면 바로'} {end ? '게임 종료 화면' : '다음 방으로 이동'}</p>}
      <span className="room-goal-line">
        <Button icon={<Icon name={show.showing ? 'pause' : 'play'} />} disabled={!show.showing && (!active || show.audio.loading)}
          onClick={() => { if (show.showing) show.stop(); else show.play(motion, sound, duration) }}>{show.showing ? '멈추기' : '성공 연출 미리 보기'}</Button>
        {onRemove && <Button disabled={disabled} onClick={onRemove}>목표 지우기</Button>}
      </span>
    </div>
  </>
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
