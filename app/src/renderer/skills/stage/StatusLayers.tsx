import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { setCover, setStrength, toggleLayer } from '../../../shared/skillStatus'
import { STATUS_LAYERS, STATUS_RAMPS, type SkillStatus, type StatusLayer } from '../../../shared/status/status'
import type { Art, CharacterArt } from '../../assets/character/characterArt'
import { arrowKeys } from '../../assets/character/pointer'
import { frameAt } from '../../../shared/combat'
import { drawStatus } from './drawStatus'
import { statusArt } from './skillPicture'

const LAYER_WORDS: Record<StatusLayer, string> = { ground: '바닥', body: '몸 색', attach: '붙는 그림', scatter: '흩날림' }
/** px of a drag for each %. */
const PULL = 1.8

/** 겹 펼치기: the four layers side by side on the one who is hit. Pressed, one goes off; pulled up, it grows stronger. */
export function StatusLayers({ look, target, idle, flip, playing, change, pull, onClose }: {
  look: SkillStatus; target: CharacterArt; idle: Art; flip: boolean; playing: boolean
  change: (edit: (now: SkillStatus) => SkillStatus) => void
  pull: (event: ReactPointerEvent, make: (from: SkillStatus, dx: number, dy: number) => SkillStatus, click?: () => void) => void
  onClose: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null), time = useRef(0)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = canvas.current?.parentElement
    if (!node) return
    const observer = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const paint = useRef<(dt: number) => void>(() => undefined)
  paint.current = (dt) => {
    const ctx = canvas.current?.getContext('2d'), art = statusArt(idle), { width, height } = size
    if (!ctx || !art || !width) return
    if (playing) time.current += dt
    const dpr = window.devicePixelRatio || 1, column = width / STATUS_LAYERS.length
    if (ctx.canvas.width !== Math.round(width * dpr) || ctx.canvas.height !== Math.round(height * dpr)) { ctx.canvas.width = Math.round(width * dpr); ctx.canvas.height = Math.round(height * dpr) }
    // A long weapon may reach out of its column, rather than make the body small.
    const fit = Math.min((height - 130) / target.tall, column / (Math.min(target.half, target.tall * 0.7) * 2)), zoom = fit >= 1 ? Math.min(6, Math.floor(fit)) : Math.max(0.2, Math.floor(fit * 20) / 20), floor = height - 76
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // Plain, as the people of a room would look like more of them.
    ctx.fillStyle = '#15181f'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#0d1015'
    ctx.fillRect(0, floor, width, height - floor)
    const long = idle.ms.reduce((sum, ms) => sum + ms, 0), frame = look.move === 'stop' ? 0 : frameAt(time.current % long, idle.ms)
    STATUS_LAYERS.forEach((only, index) => {
      ctx.save()
      ctx.beginPath(); ctx.rect(index * column, 0, column, height); ctx.clip()
      ctx.translate(Math.round((index + 0.5) * column), floor)
      ctx.scale(zoom, zoom)
      // Long since put on, so every layer has grown to its full.
      drawStatus(ctx, { art, frame, standing: art, x: 0, y: 0, flip, scale: target.scale, status: look, age: 1000 + time.current, only })
      ctx.restore()
    })
  }
  useEffect(() => {
    let id = 0, last = performance.now()
    const tick = (at: number): void => { paint.current(Math.min(50, at - last)); last = at; id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
  const more = (layer: StatusLayer, by: number) => (from: SkillStatus): SkillStatus => layer === 'body' ? setCover(from, from.cover + by) : setStrength(from, layer, from.layers[layer].strength + by)
  return <div className="ss-layers" role="group" aria-label="상태의 네 겹" style={{ color: STATUS_RAMPS[look.kind][3] }}>
    <canvas ref={canvas} aria-hidden="true" />
    <div className="ss-layer-columns">{STATUS_LAYERS.map((layer) => {
      const { on } = look.layers[layer], value = layer === 'body' ? `높이 ${look.cover}%` : `세기 ${look.layers[layer].strength}%`
      const toggle = (): void => change((now) => toggleLayer(now, layer))
      return <button key={layer} type="button" data-layer={layer} aria-pressed={on} aria-label={`${LAYER_WORDS[layer]} ${on ? value : '꺼짐'}`} title="누르면 켜고 끕니다 · 위아래로 끌면 바뀝니다"
        onPointerDown={(event) => pull(event, (from, _dx, dy) => more(layer, -dy / PULL)(from), toggle)} onClick={(event) => { if (event.detail === 0) toggle() }}
        onKeyDown={arrowKeys((dx, dy) => change(more(layer, (dx || -dy) * 5)))}><span><b>{LAYER_WORDS[layer]}</b>{on ? value : '꺼짐'}</span></button>
    })}</div>
    <button type="button" className="ss-layers-close" onClick={onClose}>겹 모으기</button>
  </div>
}
