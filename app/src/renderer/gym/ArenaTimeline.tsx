import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { DEFAULT_COMBAT, type SkillFile } from '../../shared/play/types'
import { arrowKeys, drag, StageNumber } from '../assets/character/pointer'
import { stunOf, type ArenaEdit } from './ArenaHandles'
import type { ArenaPicture } from './arenaPicture'
import { usePlayhead, type Playhead } from './playback'

const clamp = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(high, value)))
const tens = (ms: number): number => Math.round(ms / 10) * 10

/** The recorded fight over time. What lasts is a bar, and its end is pulled. */
export function ArenaTimeline({ picture, skill, playhead, onDraft, onChange }: {
  picture: ArenaPicture; skill: SkillFile; playhead: Playhead
  onDraft: (next: ArenaEdit | null) => void; onChange: (next: ArenaEdit) => void
}) {
  const time = usePlayhead(playhead), track = useRef<HTMLDivElement>(null)
  const { arena, replay } = picture, shown = picture.bundle.skill, events = replay.at(-1)?.events ?? []
  // The scale rests while an end is pulled, or the bar would run from the pointer.
  const [held, setHeld] = useState<number | null>(null), span = held ?? arena.durationMs * 1.12
  const at = (ms: number): string => `${Math.min(100, ms / span * 100)}%`
  const casts = events.filter(({ kind }) => kind === 'cast').map(({ time }) => time), hits = [...new Set(events.filter(({ kind }) => kind === 'hit' || kind === 'block' || kind === 'kill').map(({ time }) => time))]
  const pull = (event: ReactPointerEvent, make: (dms: number) => ArenaEdit): void => {
    const perMs = (track.current?.clientWidth ?? 1) / span
    let next: ArenaEdit | null = null
    setHeld(span)
    drag(event, { click: () => setHeld(null), move: (dx) => { next = make(dx / perMs); onDraft(next) }, end: (_at, cancelled) => { setHeld(null); onDraft(null); if (!cancelled && next) onChange(next) } })
  }
  const bar = (name: string, from: number, ms: number, was: number, limit: [number, number], make: (ms: number) => ArenaEdit) => <>
    <i className="am-bar" style={{ left: at(from), width: `max(3px, ${at(ms)})` }} />
    <button type="button" className="am-end" aria-label={`${name} 끝 ${ms / 1000}초`} style={{ left: at(from + ms) }} onPointerDown={(event) => { event.stopPropagation(); pull(event, (dms) => make(clamp(tens(was + dms), ...limit))) }}
      onKeyDown={arrowKeys((dx, dy) => onChange(make(clamp(was + (dx || -dy) * 10, ...limit))))} />
    <span className="am-said" style={{ left: at(from + ms) }}><StageNumber text={`${ms / 1000}초`} value={ms / 1000} label={`${name} 초`} onValue={(value) => onChange(make(clamp(value * 1000, ...limit)))} /></span>
  </>
  const hit = hits[0]
  const rows: [string, ReactNode][] = [
    ['시전', casts.map((ms) => <i key={ms} className="am-dot" style={{ left: at(ms) }} />)],
    ['명중', hits.map((ms) => <i key={ms} className="am-hit" style={{ left: at(ms) }} />)],
    ['재사용', bar('재사용 시간', casts[0] ?? 0, shown.cooldownMs, skill.cooldownMs, [0, 60000], (cooldownMs) => ({ skill: { ...skill, cooldownMs } }))],
    ['타격 정지', bar('타격 정지', hit ?? 0, shown.staging.hitstop, skill.staging.hitstop, [0, 200], (hitstop) => ({ skill: { ...skill, staging: { ...skill.staging, hitstop } } }))],
    ['경직', bar('경직', hit ?? 0, stunOf(shown), stunOf(skill), [0, 3000], (stunMs) => ({ skill: { ...skill, combat: { ...(skill.combat ?? DEFAULT_COMBAT), stunMs } } }))],
    ['재생 길이', bar('재생 길이', 0, arena.durationMs, arena.durationMs, [500, 15000], (durationMs) => ({ arena: { durationMs } }))]
  ]
  return <div className="am-time" role="group" aria-label="맵 전투 시간줄">
    {rows.map(([name, body], index) => <div key={name} className="am-row" data-none={hit === undefined && (name === '타격 정지' || name === '경직') || undefined}><b>{name}</b>
      <div ref={index ? undefined : track} onPointerDown={(event) => {
        if ((event.target as Element).closest('button, input')) return
        const area = event.currentTarget.getBoundingClientRect(), seek = (x: number): void => playhead.seek(Math.max(0, Math.min(arena.durationMs, (x - area.left) / area.width * span)))
        seek(event.clientX)
        drag(event, { move: (_dx, _dy, moved) => seek(moved.clientX) })
      }}>{body}<i className="am-now" style={{ left: at(time) }} /></div></div>)}
  </div>
}
