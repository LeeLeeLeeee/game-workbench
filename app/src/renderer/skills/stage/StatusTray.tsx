import { useState } from 'react'
import { STATUS_WORDS, type NamedStatuses } from '../../../shared/skillStatus'
import { STATUS_KINDS, STATUS_RAMPS, type SkillStatus, type StatusKind } from '../../../shared/status/status'
import { drag } from '../../assets/character/pointer'

/** x, y, width, height and which of the five colours, on a 12×12 grid. */
const ICONS: Record<StatusKind, readonly (readonly [number, number, number, number, number])[]> = {
  ice: [[5, 0, 2, 12, 3], [0, 5, 12, 2, 3], [2, 2, 2, 2, 2], [8, 2, 2, 2, 2], [2, 8, 2, 2, 2], [8, 8, 2, 2, 2], [5, 5, 2, 2, 4]],
  fire: [[5, 0, 2, 3, 2], [3, 3, 6, 3, 2], [2, 5, 8, 6, 2], [3, 6, 6, 5, 3], [5, 7, 3, 4, 4]],
  poison: [[5, 0, 2, 3, 2], [4, 3, 4, 2, 2], [3, 5, 6, 2, 3], [2, 7, 8, 4, 3], [4, 7, 2, 2, 4]],
  shock: [[6, 0, 4, 2, 3], [5, 2, 3, 3, 3], [3, 5, 7, 2, 4], [5, 7, 3, 2, 3], [4, 9, 2, 3, 3]]
}
export function StatusIcon({ kind, size = 24 }: { kind: StatusKind; size?: number }) {
  return <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
    {ICONS[kind].map(([x, y, width, height, colour], index) => <rect key={index} x={x} y={y} width={width} height={height} fill={STATUS_RAMPS[kind][colour]} />)}</svg>
}

/** What a hit may leave on the one it hits: dropped on them, or pressed. */
export function StatusTray({ named, holds, blocked, target, onOver, onSample, onNamed, onSpread }: {
  named: NamedStatuses; holds: string | SkillStatus | undefined
  /** Why none can be put on, or null. */
  blocked: string | null
  /** Where the one who is hit stands on screen. */
  target: () => DOMRect | null
  onOver: (over: boolean) => void
  /** 겹 펼치기, once there is a status to spread. */
  onSpread: (() => void) | null
  onSample: (kind: StatusKind) => void; onNamed: (id: string) => void
}) {
  const [carry, setCarry] = useState<{ kind: StatusKind; x: number; y: number } | null>(null)
  const inside = ({ clientX, clientY }: PointerEvent): boolean => {
    const area = target()
    return area !== null && clientX >= area.left && clientX <= area.right && clientY >= area.top && clientY <= area.bottom
  }
  const piece = (key: string, kind: StatusKind, name: string, on: boolean, put: () => void) =>
    <button key={key} type="button" data-status={key} aria-pressed={on} disabled={blocked !== null} title={blocked ?? `${name} · 맞는 쪽에 끌어 놓기`}
      onPointerDown={(event) => drag(event, {
        move: (_dx, _dy, at) => { setCarry({ kind, x: at.clientX, y: at.clientY }); onOver(inside(at)) },
        end: (at, cancelled) => { setCarry(null); onOver(false); if (!cancelled && inside(at)) put() },
        click: put })}
      onClick={(event) => { if (event.detail === 0) put() }}><StatusIcon kind={kind} /><span>{name}</span></button>
  return <>
    <div className="ss-statuses" role="group" aria-label="맞으면 걸리는 상태">
      {STATUS_KINDS.map((kind) => piece(kind, kind, STATUS_WORDS[kind].name, typeof holds === 'object' && holds.kind === kind, () => onSample(kind)))}
      {Object.entries(named).map(([id, status]) => piece(id, status.kind, status.name, holds === id, () => onNamed(id)))}
      {onSpread && <button type="button" className="ss-spread" onClick={onSpread}><span>겹 펼치기</span></button>}
    </div>
    {carry && <span className="ss-status-carry" style={{ left: carry.x, top: carry.y }}><StatusIcon kind={carry.kind} size={48} /></span>}
  </>
}
