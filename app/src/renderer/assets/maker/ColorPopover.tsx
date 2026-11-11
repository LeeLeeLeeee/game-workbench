import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { hexToHsv, hsvToHex, type Hsv } from './helpers'

const HEX = /^#[0-9a-f]{6}$/
const clamp = (x: number): number => Math.min(1, Math.max(0, x))
/** .mk-color-pop's width: the picker opens to the swatch's left when this much does not fit on its right. */
const POP_WIDTH = 224

interface ColorPopoverProps {
  color: string
  /** Read out: '3번째 색'. */
  label: string
  /** The swatch it hangs under, looked up when needed (a new swatch has no element on the first render): a press on it is not "outside", it toggles the picker instead. */
  anchor: () => HTMLElement | null
  onChange: (color: string) => void
  /** returnFocus: Esc gives the focus back to the swatch; a press or Tab elsewhere leaves it where it went. */
  onClose: (returnFocus: boolean) => void
}

/**
 * The palette's colour picker, in the app under its swatch (the system one opens wherever the OS puts it: top left on
 * macOS). The square takes the pointer; the 색상, 채도 and 밝기 bars and the #rrggbb field take the keyboard and are read
 * out each with its own value. Every change applies at once. Esc closes it back to the swatch; a press or the focus
 * going outside closes it too.
 */
export function ColorPopover({ color, label, anchor, onChange, onClose }: ColorPopoverProps) {
  // The hue is kept here: a grey or black has none in its code, and dragging through one must not lose it.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(color))
  const [code, setCode] = useState(color)
  /** The colour this picker gave out last: another one coming in (a palette file picked meanwhile) starts it over. */
  const given = useRef(color)
  const box = useRef<HTMLDivElement>(null)
  const hueBar = useRef<HTMLInputElement>(null)
  const anchorOf = useRef(anchor)
  anchorOf.current = anchor
  const closeWith = useRef(onClose)
  closeWith.current = onClose
  /** Opens to the left of the swatch when the window has no room on its right. */
  const [toLeft, setToLeft] = useState(false)

  useEffect(() => {
    if (color === given.current) return
    given.current = color
    setHsv(hexToHsv(color))
    setCode(color)
  }, [color])

  // Placed from the swatch, and again whenever the window changes size.
  useLayoutEffect(() => {
    const place = (): void => {
      const a = anchorOf.current()?.getBoundingClientRect()
      if (a !== undefined) setToLeft(a.left + POP_WIDTH > window.innerWidth - 8)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])

  useEffect(() => {
    hueBar.current?.focus()
  }, [])

  useEffect(() => {
    const outside = (e: PointerEvent): void => {
      if (!(e.target instanceof Node) || box.current === null) return
      if (box.current.contains(e.target) || anchorOf.current()?.contains(e.target)) return
      closeWith.current(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [])

  const give = (hex: string): void => {
    given.current = hex
    onChange(hex)
  }

  const set = (next: Hsv): void => {
    setHsv(next)
    const hex = hsvToHex(next)
    setCode(hex)
    give(hex)
  }

  const pick = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    set([hsv[0], clamp((e.clientX - r.left) / r.width), 1 - clamp((e.clientY - r.top) / r.height)])
  }

  const [h, s, v] = hsv
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`${label} 고르기`}
      className="mk-color-pop"
      data-align={toLeft ? 'right' : 'left'}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose(true)
      }}
      onBlur={(e) => {
        // Tab (or a click) to something outside closes it; the window losing focus does not (nothing gets it here).
        const next = e.relatedTarget
        if (!(next instanceof Node)) return
        if (box.current?.contains(next) || anchorOf.current()?.contains(next)) return
        onClose(false)
      }}
    >
      <div
        aria-hidden="true"
        className="mk-color-area"
        style={{ background: `hsl(${Math.round(h)} 100% 50%)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e)
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) pick(e)
        }}
      >
        <span className="mk-color-thumb" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: code }} />
      </div>
      <label className="mk-color-row">
        <span>색상</span>
        <input
          ref={hueBar}
          type="range"
          className="mk-color-bar mk-color-hue"
          min={0}
          max={359}
          value={Math.round(h) % 360}
          aria-valuetext={`${Math.round(h) % 360}도`}
          onChange={(e) => set([Number(e.target.value), s, v])}
        />
      </label>
      <label className="mk-color-row">
        <span>채도</span>
        <input
          type="range"
          className="mk-color-bar"
          min={0}
          max={100}
          value={Math.round(s * 100)}
          aria-valuetext={`${Math.round(s * 100)}%`}
          style={{ background: `linear-gradient(to right, ${hsvToHex([h, 0, v])}, ${hsvToHex([h, 1, v])})` }}
          onChange={(e) => set([h, Number(e.target.value) / 100, v])}
        />
      </label>
      <label className="mk-color-row">
        <span>밝기</span>
        <input
          type="range"
          className="mk-color-bar"
          min={0}
          max={100}
          value={Math.round(v * 100)}
          aria-valuetext={`${Math.round(v * 100)}%`}
          style={{ background: `linear-gradient(to right, #000000, ${hsvToHex([h, s, 1])})` }}
          onChange={(e) => set([h, s, Number(e.target.value) / 100])}
        />
      </label>
      <div className="mk-color-code">
        <span className="mk-color-chip" style={{ background: code }} aria-hidden="true" />
        <input
          className="input mono"
          value={code}
          maxLength={7}
          spellCheck={false}
          aria-label="색 코드"
          onChange={(e) => {
            const text = e.target.value.trim().toLowerCase()
            setCode(text)
            if (!HEX.test(text)) return
            setHsv(hexToHsv(text))
            give(text)
          }}
        />
      </div>
    </div>
  )
}
