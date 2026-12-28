import { smoothSheet } from '../sprite'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { NearMiss } from '../../../shared/characterSettings'
import type { EffectEntry } from '../../../shared/contracts/assets'
import type { SoundEntry } from '../../../shared/sounds'
import { effectLife } from '../../../shared/playAssets'
import { drawEffect, effectImageSources } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'
import { Button, Icon } from '../../ui'
import { useSoundAudio } from '../sound/useSoundAudio'
import type { CharacterArt } from './characterArt'

function dimensions(art: CharacterArt) {
  const { x0, x1, y0, y1 } = art.base.box
  return { width: (x1 - x0) * art.scale, height: (y1 - y0) * art.scale }
}

function draw(ctx: CanvasRenderingContext2D, art: CharacterArt, x: number, y: number, scale: number) {
  const { x0, x1, y0, y1 } = art.base.box
  const { width, height } = dimensions(art)
  ctx.save()
  smoothSheet(ctx, art.base.motion.sheet)
  ctx.drawImage(art.base.bitmap, x0, y0, x1 - x0, y1 - y0, Math.round(x - width * scale / 2), Math.round(y - height * scale), width * scale, height * scale)
  ctx.restore()
}

const distance = (n: number) => Math.max(0.01, Math.min(2, Math.round(n * 100) / 100))

export function NearMissTry({ gameId, size, cell, art, other, effects, sounds, value = { enabled: false, cells: 0.5 }, change }: {
  gameId: string; size: { width: number; height: number }; cell: number; art: CharacterArt; other: CharacterArt | null
  effects: readonly EffectEntry[]; sounds: readonly SoundEntry[]; value?: NearMiss; change: (next: NearMiss) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [replay, setReplay] = useState(0)
  const [drag, setDrag] = useState<number | null>(null)
  const cells = drag ?? value.cells
  const audio = useSoundAudio(gameId, value.sound ? [value.sound] : [])
  const options = effects.filter((item) => item.effect && item.baked)
  const entry = options.find(({ id }) => id === value.effect)
  const sources = useMemo(() => new Map(entry ? effectImageSources(entry) : []), [entry])
  const sheets = useOwnedBitmaps(sources)
  const { width, height } = size
  const hero = dimensions(art), enemy = other ? dimensions(other) : { width: cell / 2, height: cell / 2 }
  const floor = height - 178, center = width / 2
  // Keep this example's closest gap independent of the distance being edited.
  const gap = Math.max(1, Math.round(0.44 * cell))
  const scale = Math.max(0.1, Math.min((floor - 54) / (enemy.height + Math.max(cell * 2, hero.height + gap)), width / (hero.width + enemy.width + cell * 5)))
  const unit = cell * scale, top = floor - enemy.height * scale
  const actual = +(gap / cell).toFixed(2)
  const triggered = value.enabled && gap <= value.cells * cell
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !width || floor <= 0) return
    ctx.imageSmoothingEnabled = false
    const start = performance.now()
    const half = (hero.width + enemy.width) * scale / 2
    const travel = Math.max(width * 0.32, half + 2 * unit)
    // Keep the feet level while the silhouettes overlap and round off the two corners.
    const feet = (x: number) => {
      const dx = Math.max(0, Math.abs(x) - half)
      return top - gap * scale + (floor - top + gap * scale) * (dx / (travel - half)) ** 2
    }
    const life = entry?.effect ? effectLife(entry.effect, 0) : 0
    let heard = false
    const paint = (now: number) => {
      const elapsed = now - start
      const progress = replay ? Math.min(1, elapsed / 1400) : 0.5
      const x = (2 * progress - 1) * travel
      const age = replay ? elapsed - 700 * (1 + (half + unit * value.cells) / travel) : life * 0.35
      ctx.fillStyle = '#0b1016'
      ctx.fillRect(0, 0, width, height)
      ctx.strokeStyle = '#19222c'
      ctx.beginPath()
      for (let i = center % unit; i < width; i += unit) { ctx.moveTo(i, 0); ctx.lineTo(i, floor) }
      for (let i = floor; i > 0; i -= unit) { ctx.moveTo(0, i); ctx.lineTo(width, i) }
      ctx.stroke()
      ctx.fillStyle = '#1d242e'
      ctx.fillRect(0, floor, width, height - floor)
      ctx.beginPath()
      ctx.setLineDash([3, 7])
      ctx.strokeStyle = '#637f92'
      ctx.lineWidth = 2
      for (let i = -travel; i <= travel; i++) ctx.lineTo(center + i, feet(i))
      ctx.stroke()
      ctx.setLineDash([])
      ctx.lineWidth = 1
      if (other) draw(ctx, other, center, floor, scale)
      else {
        ctx.fillStyle = '#f4a859'
        ctx.beginPath()
        ctx.arc(center, floor - unit / 4, unit / 4, 0, Math.PI * 2)
        ctx.fill()
      }
      draw(ctx, art, center + x, feet(x), scale)
      if (triggered && age >= 0) {
        if (replay && !heard && value.sound) audio.play(value.sound)
        heard = true
        if (entry?.effect && age < life) drawEffect(ctx, entry.effect, age, { x: center + x, y: feet(x) },
          { seed: 7, scale, flip: false, targetColors: [], sheets, castEnd: 0 })
      }
      if (replay && (progress < 1 || age < life)) frame = requestAnimationFrame(paint)
      else if (replay) setReplay(0)
    }
    let frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [width, height, floor, center, art, other, scale, hero.width, enemy.width, gap, top, unit, replay, triggered, value.cells, value.sound, audio, entry, sheets])

  const offset = Math.max(hero.width, enemy.width) * scale / 2 + 30
  const setDistance = (n: number) => change({ ...value, cells: distance(n) })
  return <div className="cs-near">
    <canvas ref={canvas} width={width} height={height} role="img" aria-label="아슬아슬하게 피하기 예시" />
    <div className="cs-near-gap" style={{ left: center + offset, top: top - gap * scale, height: gap * scale }}><span>실제 간격 {actual}칸</span></div>
    <div className="cs-near-gap cs-limit" style={{ left: center - offset, top: top - cells * unit, height: cells * unit }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(cells) }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || !canvas.current) return
          setDrag(distance((top + canvas.current.getBoundingClientRect().top - e.clientY) / unit))
        }}
        onLostPointerCapture={() => { if (drag !== null) setDistance(drag); setDrag(null) }}
      >
      <button type="button" role="slider" aria-label="정한 거리" aria-orientation="vertical" aria-valuenow={cells} aria-valuemin={0.01} aria-valuemax={2}
        title="위아래로 끌어 거리를 정합니다"
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDistance(cells + (e.key === 'ArrowUp' ? 0.01 : -0.01)) }
        }}>정한 거리 {cells}칸 ↕</button>
    </div>
    <div className="cs-near-panel">
      <div><Button pressed={value.enabled} onClick={() => change({ ...value, enabled: !value.enabled })}>{value.enabled ? '✓  켜짐' : '꺼짐'}</Button>
        <span>{value.enabled && !triggered ? '예시의 실제 간격이 더 넓어 울리지 않습니다.' : '적이나 공격에 닿지 않고 가까이 지나가면 한 번만 울립니다.'}</span></div>
      <label>몸에서 거리<span><input type="number" min="0.01" max="2" step="0.01" key={cells} defaultValue={cells}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        onBlur={(e) => { const n = e.currentTarget.valueAsNumber; if (Number.isFinite(n)) setDistance(n); e.currentTarget.value = String(Number.isFinite(n) ? distance(n) : cells) }} />칸</span></label>
      <label>이펙트<select value={value.effect ?? ''} onChange={(e) => change({ ...value, effect: e.target.value || undefined })}>
        <option value="">없음</option>{options.map(({ id, effect }) => <option key={id} value={id}>{effect?.name}</option>)}</select></label>
      <label>소리<select value={value.sound ?? ''} onChange={(e) => change({ ...value, sound: e.target.value || undefined })}>
        <option value="">없음</option>{sounds.map(({ id, sound }) => <option key={id} value={id}>{sound?.name}</option>)}</select></label>
      <Button icon={<Icon name="play" />} onClick={() => { audio.unlock(); setReplay((n) => n + 1) }}>다시 보기</Button>
    </div>
  </div>
}
