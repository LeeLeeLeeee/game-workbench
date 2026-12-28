import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { GameCheckBase, StandingAsset } from '../../shared/gameCheck'
import { josa } from '../../shared/gymStatus'
import { heightDifference } from '../../shared/maker/kinds'

/** Screen pixels the row stands in, without the words under it. */
const TALL = 250
const GAP = 28

/** Everything of the game on one floor at the size the game shows it, and the hero to walk along it. */
export function SizeRow({ base, hero, marked, onOpen }: {
  base: GameCheckBase; hero: string | undefined
  /** Assets whose size is also a finding below. */
  marked: ReadonlySet<string>
  onOpen: (name: string) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(12)
  const heightOf = (thing: StandingAsset): number => thing.height * thing.scale
  const walker = base.standing.find(({ name }) => name === hero)
  const things = base.standing.filter((thing) => thing !== walker)
  const tallest = Math.max(base.referenceHeight, ...base.standing.map(heightOf))
  // Whole steps, so the pixels stay even.
  const zoom = Math.max(1, Math.min(4, Math.floor(TALL / tallest)))
  const size = (thing: StandingAsset) => ({ width: thing.width * thing.scale * zoom, height: heightOf(thing) * zoom,
    imageRendering: thing.display === 'smooth' ? 'auto' as const : undefined })
  const walk = (to: number): void => setAt(Math.max(0, Math.min(to, (row.current?.scrollWidth ?? 0) - (walker ? size(walker).width : 0))))
  const drag = (event: PointerEvent<HTMLButtonElement>): void => {
    if (event.button) return
    const from = event.clientX - at
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const move = (next: globalThis.PointerEvent): void => walk(next.clientX - from)
    const stop = (): void => { target.removeEventListener('pointermove', move); target.removeEventListener('lostpointercapture', stop) }
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', stop)
  }
  const step = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
    if (!by) return
    event.preventDefault()
    walk(at + by)
  }
  useLayoutEffect(() => setAt(12), [hero])
  if (!base.standing.length) return null
  const line = (height: number) => ({ bottom: height * zoom })
  return <section className="gc-sizes" aria-label="크기 견주기">
    <div className="gc-sizes-head"><h2>크기 견주기</h2><span className="caption">게임에 보이는 크기의 {zoom}배입니다.{walker && ` 「${walker.title}」${josa(walker.title, '을', '를')} 끌어 옆에 세워 보세요.`}</span></div>
    <div className="gc-floor-scroll">
      <div ref={row} className="gc-floor" style={{ height: tallest * zoom + 12, paddingLeft: walker ? size(walker).width + 12 + GAP : 12, gap: GAP }}>
        <i className="gc-line" style={line(base.referenceHeight)}><span>기준 키 {base.referenceHeight}px</span></i>
        {walker && heightOf(walker) !== base.referenceHeight && <i className="gc-line" data-hero style={line(heightOf(walker))} />}
        {things.map((thing) => {
          const height = Math.round(heightOf(thing) * 10) / 10
          return <button key={thing.name} type="button" className="gc-stand" data-marked={marked.has(thing.name) || undefined} aria-label={`${thing.title} ${height}px`} onClick={() => onOpen(thing.name)}>
            <img src={thing.image} alt="" draggable={false} style={size(thing)} />
            <span className="gc-stand-words"><b>{thing.title}</b>{height}px{thing.kind === 'character' && <small>{heightDifference(height, base.referenceHeight, '기준')}</small>}</span>
          </button>
        })}
        {walker && <button type="button" className="gc-stand gc-hero" style={{ left: at }} aria-label={`${walker.title} 옮기기`} onPointerDown={drag} onKeyDown={step} onDoubleClick={() => onOpen(walker.name)}>
          <img src={walker.image} alt="" draggable={false} style={size(walker)} />
          <span className="gc-stand-words"><b>{walker.title}</b>{Math.round(heightOf(walker) * 10) / 10}px</span>
        </button>}
      </div>
    </div>
  </section>
}
