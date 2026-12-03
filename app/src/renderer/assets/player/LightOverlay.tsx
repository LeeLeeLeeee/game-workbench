// The lights on the stage while 빛 계산 is on: a circle per light to drag or move with the arrow keys, its reach, and a
// tag beside the picked or focused one.
import { Fragment, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { Light } from '../light'
import { cssColor } from './LightCard'

/** .stage in assets.css: its padding. */
export const STAGE_PAD = 12
/** Half of .light-handle (44px): a light circle's centre stays this far inside the stage, so it is never clipped. */
const HANDLE_RADIUS = 22
/** Room a light tag needs right of its circle; with less, the tag goes to the left. */
const TAG_ROOM = 100

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface OverlayProps {
  lights: { lights: Light[]; selected: number }
  scale: number
  pad: number
  /** The sprite box's top-left in the stage, and the stage's size (CSS px). */
  box: { spriteAt: { x: number; y: number }; stageSize: { width: number; height: number } }
  /** The stage (focused after a drag or Esc) and the sprite box (pointer positions are read against it). */
  refs: { stage: RefObject<HTMLDivElement | null>; sprite: RefObject<HTMLDivElement | null> }
  onSelect: (index: number) => void
  /** New position in sprite pixels, already kept inside the stage. */
  onMove: (index: number, x: number, y: number) => void
}

export function LightOverlay({ lights, scale, pad, box, refs, onSelect, onMove }: OverlayProps) {
  const { spriteAt, stageSize } = box
  /** Light being dragged with the pointer. */
  const dragging = useRef<number | null>(null)
  /** Light circle with keyboard focus (shows the arrow hint). */
  const [focused, setFocused] = useState<number | null>(null)

  /**
   * Moves a light to sprite pixel (x, y), kept where its whole circle is inside the stage (lights may leave the
   * frame).
   */
  const moveLight = (index: number, x: number, y: number): void => {
    const clamp = (v: number, at: number, size: number): number =>
      Math.min(Math.floor((size - HANDLE_RADIUS - at) / scale - pad), Math.max(Math.ceil((HANDLE_RADIUS - at) / scale - pad), Math.round(v)))
    onMove(index, clamp(x, spriteAt.x, stageSize.width), clamp(y, spriteAt.y, stageSize.height))
  }

  /** Pointer drag; only while the primary button is down (a lost pointer capture leaves no drag behind). */
  const dragLight = (index: number, e: ReactPointerEvent<HTMLButtonElement>): void => {
    const sprite = refs.sprite.current?.getBoundingClientRect()
    if (dragging.current !== index || (e.buttons & 1) === 0 || !sprite) return
    moveLight(index, (e.clientX - sprite.left) / scale - pad, (e.clientY - sprite.top) / scale - pad)
  }

  /**
   * A light circle's centre in sprite-box px, kept inside the stage like moveLight: after a 배율 or stage size
   * change a light keeps its sprite pixel but its circle stays reachable at the stage edge.
   */
  const inStage = (v: number, at: number, size: number): number => Math.min(size - HANDLE_RADIUS, Math.max(HANDLE_RADIUS, at + v)) - at

  const nudgeLight = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number, light: Light): void => {
    if (e.key === 'Escape') {
      refs.stage.current?.focus()
      return
    }
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    moveLight(index, light.x + arrow[0] * step, light.y + arrow[1] * step)
  }

  return (
    <>
      {lights.lights.map((light, i) => {
        const [cx, cy] = [(pad + light.x) * scale, (pad + light.y) * scale]
        const [hx, hy] = [inStage(cx, spriteAt.x, stageSize.width), inStage(cy, spriteAt.y, stageSize.height)]
        // The tag sits up and right of the circle unless that crosses the stage's right edge or top padding.
        const tagLeft = spriteAt.x + hx + 16 + TAG_ROOM > stageSize.width - STAGE_PAD
        const tagBelow = spriteAt.y + hy - 30 < STAGE_PAD
        const diameter = 2 * light.radius * scale
        const selected = i === lights.selected
        return (
          <Fragment key={i}>
            {diameter <= Math.min(stageSize.width, stageSize.height) && (
              <span aria-hidden="true" className="light-radius" style={{ left: cx - diameter / 2, top: cy - diameter / 2, width: diameter, height: diameter }} />
            )}
            <button
              type="button"
              className="light-handle"
              data-light-handle=""
              aria-label={`빛 ${i + 1} 위치 x ${light.x}, y ${light.y}. 끌거나 화살표 키로 옮깁니다`}
              aria-pressed={selected}
              style={{ left: hx - HANDLE_RADIUS, top: hy - HANDLE_RADIUS }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                dragging.current = i
                onSelect(i)
              }}
              onPointerMove={(e) => dragLight(i, e)}
              onPointerUp={() => refs.stage.current?.focus()}
              onLostPointerCapture={() => {
                dragging.current = null
              }}
              onFocus={() => {
                setFocused(i)
                onSelect(i)
              }}
              onBlur={() => setFocused(null)}
              onKeyDown={(e) => nudgeLight(e, i, light)}
            >
              {selected && <span aria-hidden="true" className="light-ring" />}
              <span aria-hidden="true" className="light-dot" style={{ background: cssColor(light.color) }} />
            </button>
            {(selected || focused === i) && (
              <span
                aria-hidden="true"
                className="light-tag"
                style={{ left: tagLeft ? hx - 16 : hx + 16, top: tagBelow ? hy + 8 : hy - 30, transform: tagLeft ? 'translateX(-100%)' : undefined }}
              >
                {focused === i ? '화살표: 빛 옮김' : `빛 ${i + 1} · 높이 ${light.height}`}
              </span>
            )}
          </Fragment>
        )
      })}
    </>
  )
}
