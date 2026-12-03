import type { Point } from '../../../shared/maker/projection'
import { pixelAt, pixelPoint } from '../../../shared/maker/review'

const arrows: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  grip: Point
  size: number
  interactive: boolean
  label?: string
  onGrip: (point: Point) => void
}

export function GripMarker({ grip, size, interactive, label = '잡는 점', onGrip }: Props) {
  return <circle cx={grip[0] + 0.5} cy={grip[1] + 0.5} r={interactive ? 2 : 0.8} fill="none" stroke="#ff3b70" strokeWidth={interactive ? 0.7 : 0.5}
    role={interactive ? 'button' : undefined} aria-label={interactive ? label : undefined} aria-hidden={!interactive} tabIndex={interactive ? 0 : undefined}
    aria-description={interactive ? `그림에서 끌거나 방향키로 옮깁니다. 현재 ${grip[0]}, ${grip[1]}` : undefined}
    style={{ pointerEvents: interactive ? 'all' : 'none', cursor: interactive ? 'move' : undefined, touchAction: 'none' }}
    onPointerDown={(e) => {
      if (!interactive) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={(e) => {
      if (!interactive || !e.currentTarget.hasPointerCapture(e.pointerId)) return
      const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect()
      if (rect) onGrip(pixelAt(e.clientX, e.clientY, rect, [size, size]))
    }}
    onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }}
    onKeyDown={(e) => {
      if (!interactive) return
      const move = arrows[e.key]
      if (!move) return
      e.preventDefault()
      onGrip(pixelPoint(grip[0] + move[0], grip[1] + move[1], [size, size]))
    }} />
}
