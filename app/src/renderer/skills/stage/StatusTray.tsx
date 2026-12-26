import { useState } from 'react'
import { STATUS_WORDS, type NamedStatuses } from '../../../shared/skillStatus'
import { STATUS_KINDS, statusRamp, type SkillStatus, type StatusKind } from '../../../shared/status/status'
import { drag } from '../../assets/character/pointer'

/** x, y, width, height and which of the five colours, on a 12×12 grid. */
const ICONS: Record<StatusKind, readonly (readonly [number, number, number, number, number])[]> = {
  ice: [[5, 0, 2, 12, 3], [0, 5, 12, 2, 3], [2, 2, 2, 2, 2], [8, 2, 2, 2, 2], [2, 8, 2, 2, 2], [8, 8, 2, 2, 2], [5, 5, 2, 2, 4]],
  fire: [[5, 0, 2, 3, 2], [3, 3, 6, 3, 2], [2, 5, 8, 6, 2], [3, 6, 6, 5, 3], [5, 7, 3, 4, 4]],
  poison: [[5, 0, 2, 3, 2], [4, 3, 4, 2, 2], [3, 5, 6, 2, 3], [2, 7, 8, 4, 3], [4, 7, 2, 2, 4]],
  shock: [[6, 0, 4, 2, 3], [5, 2, 3, 3, 3], [3, 5, 7, 2, 4], [5, 7, 3, 2, 3], [4, 9, 2, 3, 3]]
}
/** Two rings around a body, for a status made from an effect. */
const EFFECT_ICON: typeof ICONS[StatusKind] = [[2, 0, 8, 2, 1], [0, 2, 2, 5, 1], [10, 2, 2, 5, 1], [4, 3, 4, 7, 2], [5, 4, 2, 3, 4], [1, 8, 2, 2, 3], [9, 8, 2, 2, 3], [3, 10, 6, 2, 3]]
type Look = Pick<SkillStatus, 'kind' | 'effect'>
export function StatusIcon({ look, size = 24 }: { look: Look; size?: number }) {
  const ramp = statusRamp(look)
  return <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
    {(look.effect ? EFFECT_ICON : ICONS[look.kind]).map(([x, y, width, height, colour], index) => <rect key={index} x={x} y={y} width={width} height={height} fill={ramp[colour]} />)}</svg>
}

const NEW_EFFECT: Look = { kind: 'poison', effect: { id: 'new', colour: '#a0a0a0', at: 'middle' } }

/** What a hit may leave on the one it hits: dropped on them, or pressed. */
export function StatusTray({ named, holds, blocked, target, onOver, onSample, onNamed, onEffect, onSpread }: {
  named: NamedStatuses; holds: string | SkillStatus | undefined
  /** Why none can be put on, or null. */
  blocked: string | null
  /** Where the one who is hit stands on screen. */
  target: () => DOMRect | null
  onOver: (over: boolean) => void
  /** 겹 펼치기, once there is a status to spread. */
  onSpread: (() => void) | null
  onSample: (kind: StatusKind) => void; onNamed: (id: string) => void
  /** 이펙트: a new status made from an installed layer effect; null when the game has none. */
  onEffect: (() => void) | null
}) {
  const [carry, setCarry] = useState<{ look: Look; x: number; y: number } | null>(null)
  const inside = ({ clientX, clientY }: PointerEvent): boolean => {
    const area = target()
    return area !== null && clientX >= area.left && clientX <= area.right && clientY >= area.top && clientY <= area.bottom
  }
  const piece = (key: string, look: Look, name: string, on: boolean, put: () => void, why = blocked) =>
    <button key={key} type="button" data-status={key} aria-pressed={on} disabled={why !== null} title={why ?? `${name} · 맞는 쪽에 끌어 놓기`}
      onPointerDown={(event) => drag(event, {
        move: (_dx, _dy, at) => { setCarry({ look, x: at.clientX, y: at.clientY }); onOver(inside(at)) },
        end: (at, cancelled) => { setCarry(null); onOver(false); if (!cancelled && inside(at)) put() },
        click: put })}
      onClick={(event) => { if (event.detail === 0) put() }}><StatusIcon look={look} /><span>{name}</span></button>
  return <>
    <div className="ss-statuses" role="group" aria-label="맞으면 걸리는 상태">
      {STATUS_KINDS.map((kind) => piece(kind, { kind }, STATUS_WORDS[kind].name, typeof holds === 'object' && !holds.effect && holds.kind === kind, () => onSample(kind)))}
      {piece('effect', typeof holds === 'object' && holds.effect ? holds : NEW_EFFECT, '이펙트', typeof holds === 'object' && !!holds.effect, () => onEffect?.(), blocked ?? (onEffect ? null : '게임에 넣은 레이어 이펙트가 없습니다'))}
      {Object.entries(named).map(([id, status]) => piece(id, status, status.name, holds === id, () => onNamed(id)))}
      {onSpread && <button type="button" className="ss-spread" onClick={onSpread}><span>겹 펼치기</span></button>}
    </div>
    {carry && <span className="ss-status-carry" style={{ left: carry.x, top: carry.y }}><StatusIcon look={carry.look} size={48} /></span>}
  </>
}
