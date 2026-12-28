import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { nearestHeroHeight, type HeroHeight } from '../../shared/plannedHero'
import { Button } from '../ui'

/** The hero standing on the game's screen at its real share of it: the head is dragged to one of the heights the game can take. */
export function HeroHeightPicker({ screen: [width, height], tileSize, planned, heights, smooth, value, disabled, onChange }: {
  screen: [number, number]; tileSize: number; planned: number; heights: readonly HeroHeight[]; value: HeroHeight; smooth?: boolean; disabled: boolean
  onChange: (height: HeroHeight) => void
}) {
  const stage = useRef<SVGSVGElement>(null)
  const floor = height - tileSize
  const left = width / 2 - value.height / 6
  const drag = (event: PointerEvent<SVGGElement>): void => {
    const box = stage.current?.getBoundingClientRect()
    if (disabled || !box || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    onChange(nearestHeroHeight(heights, floor - (event.clientY - box.top) / box.height * height))
  }
  const step = (by: number): void => {
    const next = heights[heights.indexOf(value) + by]
    if (next && !disabled) onChange(next)
  }
  const press = (event: KeyboardEvent): void => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    step(by)
  }
  const words = `기획 ${planned}px → 제작 ${value.height}px`
  return <section className="hero-height" aria-label="주인공 키">
    <svg ref={stage} viewBox={`0 0 ${width} ${height}`} className="hero-height-stage">
      <rect width={width} height={height} className="hero-height-sky" />
      <rect y={floor} width={width} height={tileSize} className="hero-height-floor" />
      <line x1={width / 4} x2={width * 3 / 4} y1={floor - planned} y2={floor - planned} className="hero-height-plan" vectorEffect="non-scaling-stroke" />
      <g role="slider" tabIndex={disabled ? -1 : 0} aria-label="주인공 머리 끌기" aria-orientation="vertical" aria-valuemin={heights[0].height}
        aria-valuemax={heights.at(-1)!.height} aria-valuenow={value.height} aria-valuetext={words} aria-disabled={disabled} className="hero-height-hero"
        onPointerDown={(event) => { if (!disabled) event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={drag} onKeyDown={press}>
        <rect x={left - tileSize} y={floor - value.height - tileSize} width={value.height / 3 + tileSize * 2} height={value.height + tileSize} fill="transparent" />
        <circle cx={width / 2} cy={floor - value.height * 5 / 6} r={value.height / 6} />
        <rect x={left} y={floor - value.height * 2 / 3} width={value.height / 3} height={value.height * 2 / 3} rx={value.height / 12} />
      </g>
    </svg>
    <div className="hero-height-value">
      <Button variant="icon" aria-label="키 한 단계 작게" disabled={disabled || value === heights[0]} onClick={() => step(-1)}>−</Button>
      <strong role="status">{words}</strong>
      <Button variant="icon" aria-label="키 한 단계 크게" disabled={disabled || value === heights.at(-1)} onClick={() => step(1)}>+</Button>
    </div>
    <p className="field-help">{planned > heights.at(-1)!.height && `게임에서 쓸 수 있는 가장 큰 키는 ${heights.at(-1)!.height}px입니다. `}점선은 기획의 키입니다. 머리를 위아래로 끌어 정하세요. {smooth ? '2D와 3D에는 이 키를, 도트 aixel에는 도트 제작 범위에 맞춘 키를 보냅니다.' : 'aixel에도 이 키가 기준으로 갑니다.'}</p>
  </section>
}
