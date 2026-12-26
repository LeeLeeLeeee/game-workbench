import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { FOG_FIELDS, GLOW_FIELDS, SHAKE_FIELDS, type AssetEffect, type NumberField } from '../../../shared/assetEffects'
import { arrowKeys, drag, StageNumber } from '../character/pointer'

/** The picked effect, pulled on its picture: `draft` while it is held, `change` once when it is let go. */
export interface FxEdit { effect: AssetEffect; shown: AssetEffect; draft: (next: AssetEffect | null) => void; change: (next: AssetEffect) => void }

const field = (fields: NumberField[], key: string): NumberField => fields.find((one) => one.key === key)!
const fit = ({ min, max }: NumberField, value: number): number => Math.max(min, Math.min(max, Math.round(value)))
/** The bars stand beside the picture; the stage keeps this much for them. */
export const BARS_ROOM = 92
const BAR = 120

export function FxHandles({ edit, width, height, scale, bitmap, frame }: { edit: FxEdit; width: number; height: number; scale: number; bitmap: ImageBitmap | null; frame: { x: number; width: number; height: number } }) {
  const { effect, shown, change } = edit, middle = { x: width / 2, y: height / 2 }
  // A small picture's pixels are too fine to pull.
  const unit = Math.max(scale, 4)
  const pull = (event: ReactPointerEvent, make: (dx: number, dy: number) => AssetEffect): void => {
    let next: AssetEffect | null = null
    drag(event, { move: (dx, dy) => { next = make(dx, dy); edit.draft(next) }, end: (_at, cancelled) => { edit.draft(null); if (!cancelled && next) change(next) } })
  }
  const knob = (name: string, said: ReactNode, text: string, at: CSSProperties, make: (dx: number, dy: number) => AssetEffect, step: (dx: number, dy: number) => AssetEffect): ReactNode => <div className="ae-knob" style={at}>
    <button type="button" className="ss-knob" aria-label={`${name} ${text}`} onPointerDown={(event) => pull(event, make)} onKeyDown={arrowKeys((dx, dy) => change(step(dx, dy)))} />
    <span className="ae-said">{name} {said}</span></div>
  const bar = (one: NumberField, value: number, was: number, set: (value: number) => AssetEffect): ReactNode => {
    const { label, unit: of, min, max } = one, high = (value - min) / (max - min) * BAR
    return <div key={one.key} className="ae-bar"><div className="ae-bar-line" style={{ height: BAR }}><i style={{ height: high }} />
      <button type="button" className="ss-knob" style={{ left: '50%', top: BAR - high }} title="위아래로 끌기" aria-label={`${label} ${value}${of}`} onPointerDown={(event) => pull(event, (_dx, dy) => set(fit(one, was - dy / BAR * (max - min))))}
        onKeyDown={arrowKeys((dx, dy) => change(set(fit(one, was + (dx || -dy)))))} /></div>
      <span>{label}</span><StageNumber text={`${value}${of}`} value={was} label={`${label} ${of}`} onValue={(next) => change(set(fit(one, next)))} /></div>
  }
  if (effect.kind === 'shake' && shown.kind === 'shake') {
    const v = effect.values, now = shown.values, amount = field(SHAKE_FIELDS, 'amount'), far = now.amount * unit
    const set = (patch: Partial<typeof v>): AssetEffect => ({ ...effect, values: { ...v, ...patch } })
    const along = (px: number): { x: number; y: number } => now.axis === 'x' ? { x: middle.x + px, y: middle.y } : { x: middle.x, y: middle.y + px }
    const [from, to] = [along(-far), along(far)], start = v.amount * unit
    return <><svg className="ae-lines" aria-hidden="true"><line x1={from.x} y1={from.y} x2={to.x} y2={to.y} /><circle cx={from.x} cy={from.y} r="3" /></svg>
      {knob(now.axis === 'x' ? '좌우' : '상하', <StageNumber text={`${now.amount}px`} value={v.amount} label="떨기 폭 px" onValue={(value) => change(set({ amount: fit(amount, value) }))} />, `${now.amount}px 떨기`, { left: to.x, top: to.y },
        // Pulled the other way it shakes the other way.
        (dx, dy) => { const x = dx + (v.axis === 'x' ? start : 0), y = dy + (v.axis === 'y' ? start : 0), sideways = Math.abs(x) >= Math.abs(y); return set({ axis: sideways ? 'x' : 'y', amount: fit(amount, Math.abs(sideways ? x : y) / unit) }) },
        (dx, dy) => { const axis = dx ? 'x' : 'y'; return axis === v.axis ? set({ amount: fit(amount, v.amount + dx + dy) }) : set({ axis }) })}
      <div className="ae-bars">{bar(field(SHAKE_FIELDS, 'rate'), now.rate, v.rate, (rate) => set({ rate }))}</div></>
  }
  if (effect.kind === 'fog' && shown.kind === 'fog') {
    const v = effect.values, now = shown.values, speed = field(FOG_FIELDS, 'speed'), signed = (one: typeof v): number => one.direction === 'left' ? -one.speed : one.speed
    const set = (patch: Partial<typeof v>): AssetEffect => ({ ...effect, values: { ...v, ...patch } })
    const flow = (value: number): AssetEffect => set({ speed: fit(speed, Math.abs(value)), direction: Math.round(value) === 0 ? v.direction : value < 0 ? 'left' : 'right' })
    const end = middle.x + signed(now) * 4, tip = signed(now) < 0 ? 6 : -6
    return <><svg className="ae-lines" aria-hidden="true"><line x1={middle.x} y1={middle.y} x2={end} y2={middle.y} /><path d={`M${end + tip * 2} ${middle.y - 6}L${end + tip} ${middle.y}L${end + tip * 2} ${middle.y + 6}`} /></svg>
      {knob(now.direction === 'left' ? '왼쪽으로' : '오른쪽으로', <StageNumber text={`${now.speed}px/초`} value={v.speed} label="안개 속도 px/초" onValue={(value) => change(set({ speed: fit(speed, value) }))} />, `${now.speed}px/초 흐르기`, { left: end, top: middle.y },
        (dx) => flow(signed(v) + dx / 4), (dx, dy) => flow(signed(v) + (dx || -dy)))}
      <div className="ae-bars">{bar(field(FOG_FIELDS, 'density'), now.density, v.density, (density) => set({ density }))}
        <label className="ae-tint" title={`안개 색 ${v.color}`}><input type="color" aria-label="안개 색" value={v.color.toLowerCase()} onChange={(event) => change(set({ color: event.target.value.toUpperCase() }))} /><span>색</span></label></div></>
  }
  if (effect.kind !== 'glow' || shown.kind !== 'glow') return null
  const v = effect.values, now = shown.values, radius = field(GLOW_FIELDS, 'radius'), r = now.radius * unit
  const set = (patch: Partial<typeof v>): AssetEffect => ({ ...effect, values: { ...v, ...patch } })
  return <><LightPick bitmap={bitmap} frame={frame} scale={scale} onPick={(threshold) => change(set({ threshold }))} />
    <svg className="ae-lines" aria-hidden="true"><circle cx={middle.x} cy={middle.y} r={r} /></svg>
    {knob('번짐', <StageNumber text={`${now.radius}px`} value={v.radius} label="번짐 반경 px" onValue={(value) => change(set({ radius: fit(radius, value) }))} />, `${now.radius}px`, { left: middle.x + r, top: middle.y },
      (dx) => set({ radius: fit(radius, v.radius + dx / unit) }), (dx, dy) => set({ radius: fit(radius, v.radius + (dx || -dy)) }))}
    <div className="ae-bars">{bar(field(GLOW_FIELDS, 'strength'), now.strength, v.strength, (strength) => set({ strength }))}{bar(field(GLOW_FIELDS, 'threshold'), now.threshold, v.threshold, (threshold) => set({ threshold }))}</div></>
}

/** Pressed on the picture, everything as bright as that pixel glows. */
function LightPick({ bitmap, frame, scale, onPick }: { bitmap: ImageBitmap | null; frame: { x: number; width: number; height: number }; scale: number; onPick: (threshold: number) => void }) {
  const [over, setOver] = useState<{ x: number; y: number; light: number | null } | null>(null)
  const read = (event: ReactPointerEvent): typeof over => {
    const box = event.currentTarget.getBoundingClientRect(), x = Math.floor((event.clientX - box.left) / scale), y = Math.floor((event.clientY - box.top) / scale)
    if (!bitmap || x < 0 || y < 0 || x >= frame.width || y >= frame.height) return null
    const canvas = new OffscreenCanvas(1, 1), context = canvas.getContext('2d')
    context?.drawImage(bitmap, frame.x + x, y, 1, 1, 0, 0, 1, 1)
    const [red, green, blue, alpha] = context?.getImageData(0, 0, 1, 1).data ?? [0, 0, 0, 0]
    return { x, y, light: alpha ? (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 2.55 : null }
  }
  // A pixel glows when it is brighter than the threshold, so this one is just over it.
  const threshold = over?.light == null ? null : Math.max(0, Math.ceil(over.light) - 1)
  return <div className="ae-light" style={{ left: scale, top: scale, width: frame.width * scale, height: frame.height * scale }} data-on={threshold !== null || undefined}
    onPointerMove={(event) => setOver(read(event))} onPointerLeave={() => setOver(null)} onPointerDown={(event) => { const at = read(event); if (event.button === 0 && at?.light != null) onPick(Math.max(0, Math.ceil(at.light) - 1)) }}>
    {over && threshold !== null && <span style={{ left: over.x * scale, top: over.y * scale, width: scale, height: scale }}><b>눌러서 이 밝기부터 빛나기 · {threshold}%</b></span>}
  </div>
}
