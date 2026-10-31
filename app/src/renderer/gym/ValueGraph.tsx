import type { ReactNode } from 'react'
import { formatSigned, formatValue } from '../../shared/status'
import type { GraphView, GymValue } from '../../shared/types'

// Geometry from the Attempts / Result artboards (viewBox 816 wide, plot from x 188 to 800).
const WIDTH = 816
const PLOT_LEFT = 188
const PLOT_RIGHT = 800
const TOP = 16
const PRESS_LANE = 24
const BOOL_LANE = 60
const NUMBER_LANE = 48
const NUMBER_LANE_TALL = 120
const NUMBER_GAP = 14
const AXIS_ROOM = 18

const SANS = "Inter, 'Noto Sans KR', system-ui, sans-serif"
const MONO = "ui-monospace, 'SF Mono', Menlo, monospace"
const MIDNIGHT = '#0b0f15'
const CHARCOAL = '#171717'
const GRAPHITE = '#262626'
const IRON = '#404040'
const ASH = '#737373'
const FOG = '#a3a3a3'
const WHITE = '#ffffff'

/** Lane labels for the common input actions; other actions show their own name. */
const ACTION_LABEL: Record<string, string> = { jump: '점프', move_left: '왼쪽', move_right: '오른쪽' }

/** Smallest of 1, 2, 3, 5, 10 × 10^k that is ≥ x. */
function nice(x: number): number {
  if (x <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(x))
  for (const m of [1, 2, 3, 5, 10]) {
    if (m * p >= x) return m * p
  }
  return 10 * p
}

interface Props {
  graph: GraphView
  /** Value names the reason cites: tall lane + point label at the judge frame. */
  highlight: string[]
  /** Screen-reader name of the run, e.g. `coyote_time 14:05 저장할 때 확인`. */
  label: string
}

/** Value graph of one run (Attempts / Result artboards): presses, bool steps, number lines, expectation band, judge line. */
export function ValueGraph({ graph, highlight, label }: Props) {
  const { whenFrame, within, judgeFrame, stoppedAt } = graph
  const { start, end } = frameWindow(graph)
  const lastDrawn = stoppedAt === null ? end : Math.min(end, stoppedAt)
  const perFrame = (PLOT_RIGHT - PLOT_LEFT) / (end - start)
  const x = (f: number): number => PLOT_LEFT + (f - start) * perFrame
  const clampX = (v: number): number => Math.min(PLOT_RIGHT, Math.max(PLOT_LEFT, v))
  /** Right edge of a press bar: at least 6px wide around its start frame, else through its last held frame. */
  const pressRight = (s: number, e: number): number => Math.max(x(s) + 3, Math.min(x(e - 1) + 3, PLOT_RIGHT))

  const lanes: ReactNode[] = []
  let y = TOP

  // Presses that start inside the window, one lane per action.
  const actions = [...new Set(graph.presses.filter(([, s]) => s >= start && s <= end).map(([a]) => a))]
  for (const action of actions) {
    const top = y
    lanes.push(
      <g key={`press-${action}`}>
        <text x="0" y={top + 18} fontFamily={SANS} fontSize="12" fill={FOG}>
          {`${ACTION_LABEL[action] ?? action} 입력`}
        </text>
        {graph.presses
          .filter(([a, s]) => a === action && s >= start && s <= end)
          .map(([, s, e]) => (
            <rect
              key={s}
              x={x(s) - 3}
              y={top + 7}
              width={pressRight(s, e) - x(s) + 3}
              height="14"
              fill={WHITE}
              shapeRendering="crispEdges"
            />
          ))}
      </g>
    )
    y += PRESS_LANE
  }

  const visible = (points: (GymValue | null)[]): GymValue[] =>
    points.slice(start, lastDrawn + 1).filter((v): v is GymValue => v !== null)
  const isBool = (points: (GymValue | null)[]): boolean => points.every((v) => v === null || typeof v === 'boolean')
  const bools = graph.values.filter((row) => isBool(row.points))
  const numbers = graph.values
    .filter((row) => !isBool(row.points))
    .sort((a, b) => Number(highlight.includes(a.name)) - Number(highlight.includes(b.name)))

  for (const row of bools) {
    const top = y
    const trueY = top + 16
    const falseY = top + 40
    let d = ''
    let prev: boolean | null = null
    for (let f = start; f <= lastDrawn; f++) {
      const v = row.points[f]
      if (typeof v !== 'boolean') {
        prev = null
        continue
      }
      const vy = v ? trueY : falseY
      if (prev === null) d += `M${x(f)} ${vy}`
      if (prev !== null && prev !== v) d += `H${x(f)}V${vy}`
      prev = v
    }
    if (prev !== null) d += `H${x(lastDrawn)}`
    lanes.push(
      <g key={`bool-${row.name}`}>
        <text x="0" y={top + 32} fontFamily={MONO} fontSize="12" fill={FOG}>
          {row.name}
        </text>
        <g fontFamily={MONO} fontSize="12" fill={FOG} textAnchor="end">
          <text x={PLOT_RIGHT} y={trueY - 4}>
            true
          </text>
          <text x={PLOT_RIGHT} y={falseY - 4}>
            false
          </text>
        </g>
        <path d={d} fill="none" stroke={WHITE} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </g>
    )
    y += BOOL_LANE
  }

  const gridH: number[] = []
  numbers.forEach((row, i) => {
    if (i > 0) y += NUMBER_GAP
    const tall = highlight.includes(row.name)
    const top = y
    const bottom = top + (tall ? NUMBER_LANE_TALL : NUMBER_LANE)
    y = bottom
    gridH.push(top, bottom)

    const nums = visible(row.points).filter((v): v is number => typeof v === 'number')
    const lo = Math.min(0, ...nums)
    const hi = Math.max(0, ...nums)
    // Godot y grows downward: for `*_y` values, up on the graph = up in the game, and the axis is always ±.
    const inverted = row.name.endsWith('_y')
    const below = lo < 0 ? nice(-lo) : 0
    const above = hi > 0 ? nice(hi) : 0
    const signed = below > 0 || inverted
    const span = signed ? Math.max(below, above, 1) : Math.max(above, 1)
    const min = signed ? -span : 0
    const max = span
    const yOf = (v: number): number => {
      const t = (v - min) / (max - min)
      return inverted ? top + t * (bottom - top) : bottom - t * (bottom - top)
    }
    // Axis ticks; point labels use formatValue like the reason sentence.
    const fmt = (v: number): string => (signed ? formatSigned(v) : String(v))
    const mid = (top + bottom) / 2
    const midValue = (min + max) / 2

    let d = ''
    let drawing = false
    for (let f = start; f <= lastDrawn; f++) {
      const v = row.points[f]
      if (typeof v !== 'number') {
        drawing = false
        continue
      }
      d += `${drawing ? 'L' : 'M'}${x(f)} ${yOf(v)}`
      drawing = true
    }

    const judgeValue = judgeFrame === null ? undefined : row.points[judgeFrame]
    const whenValue = whenFrame === null ? undefined : row.points[whenFrame]
    lanes.push(
      <g key={`num-${row.name}`}>
        {signed && (
          <path d={`M${PLOT_LEFT} ${yOf(0)}H${PLOT_RIGHT}`} stroke={IRON} strokeWidth="1" shapeRendering="crispEdges" fill="none" />
        )}
        <text x="0" y={inverted ? mid - 8 : mid + 4} fontFamily={MONO} fontSize="12" fill={FOG}>
          {row.name}
        </text>
        {inverted && (
          <text x="0" y={mid + 10} fontFamily={SANS} fontSize="12" fill={FOG}>
            위 = 위로 뜸
          </text>
        )}
        <g fontFamily={MONO} fontSize="12" fill={FOG} textAnchor="end">
          <text x="178" y={top + 9}>
            {fmt(inverted ? min : max)}
          </text>
          <text x="178" y={mid + 4}>
            {fmt(midValue)}
          </text>
          <text x="178" y={bottom}>
            {fmt(inverted ? max : min)}
          </text>
        </g>
        <path d={d} fill="none" stroke={WHITE} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        {tall && judgeFrame !== null && typeof judgeValue === 'number' && judgeFrame <= lastDrawn && (
          <>
            <circle cx={x(judgeFrame)} cy={yOf(judgeValue)} r="4" fill={WHITE} stroke={MIDNIGHT} strokeWidth="2" />
            <text x={x(judgeFrame) + 8} y={yOf(judgeValue) - 6} fontFamily={MONO} fontSize="12" fill={WHITE}>
              {formatValue(judgeValue, row.points)}
            </text>
          </>
        )}
        {!tall && whenFrame !== null && typeof whenValue === 'number' && whenFrame >= start && whenFrame <= lastDrawn && (
          <>
            <circle cx={x(whenFrame)} cy={yOf(whenValue)} r="3" fill={WHITE} />
            <text x={x(whenFrame) - 8} y={yOf(whenValue) - 5} textAnchor="end" fontFamily={MONO} fontSize="12" fill={WHITE}>
              {formatValue(whenValue, row.points)}
            </text>
          </>
        )}
      </g>
    )
  })

  const bottom = Math.max(y, TOP + PRESS_LANE)
  const step = nice((end - start) / 9)
  const ticks: number[] = []
  for (let f = Math.ceil(start / step) * step; f <= end; f += step) ticks.push(f)

  const bandEnd = whenFrame !== null && within !== null ? whenFrame + within : null
  const judgeLow = judgeFrame !== null && bandEnd !== null && judgeFrame < bandEnd
  // The lowered label sits in the first press lane: move it past a press bar it would land on.
  const judgeX = judgeFrame === null ? 0 : x(judgeFrame) + 6
  const underBar = judgeLow
    ? graph.presses.find(([a, s, e]) => a === actions[0] && s >= start && s <= end && x(s) - 3 <= judgeX && pressRight(s, e) >= judgeX)
    : undefined
  const judgeLabelX = underBar ? pressRight(underBar[1], underBar[2]) + 6 : judgeX

  const description = [
    `${label}의 값 그래프입니다.`,
    `프레임 ${start}부터 ${end}까지입니다.`,
    whenFrame !== null && bandEnd !== null ? `기대 구간은 ${whenFrame}부터 ${bandEnd}까지입니다.` : '',
    judgeFrame !== null ? `판정 프레임은 ${judgeFrame}입니다.` : '',
    stoppedAt !== null ? `프레임 ${stoppedAt}에서 멈췄습니다.` : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <svg role="img" aria-label={description} viewBox={`0 0 ${WIDTH} ${bottom + AXIS_ROOM}`}>
      {whenFrame !== null && bandEnd !== null && (
        <>
          <rect
            x={clampX(x(whenFrame))}
            y={TOP}
            width={clampX(x(bandEnd)) - clampX(x(whenFrame))}
            height={bottom - TOP}
            fill={GRAPHITE}
          />
          <text
            x={(clampX(x(whenFrame)) + clampX(x(bandEnd))) / 2}
            y="11"
            textAnchor="middle"
            fontFamily={SANS}
            fontSize="12"
            fill={FOG}
          >
            {`기대 구간 ${within}프레임`}
          </text>
        </>
      )}
      <path
        d={ticks.map((f) => `M${x(f)} 18V${bottom}`).join('')}
        stroke={CHARCOAL}
        strokeWidth="1"
        shapeRendering="crispEdges"
        fill="none"
      />
      {gridH.length > 0 && (
        <path
          d={gridH.map((gy) => `M${PLOT_LEFT} ${gy}H${PLOT_RIGHT}`).join('')}
          stroke={CHARCOAL}
          strokeWidth="1"
          shapeRendering="crispEdges"
          fill="none"
        />
      )}
      {judgeFrame !== null && judgeFrame >= start && judgeFrame <= end && (
        <>
          <path d={`M${x(judgeFrame)} ${TOP}V${bottom}`} stroke={ASH} strokeWidth="1" strokeDasharray="4 4" fill="none" />
          <text x={judgeLabelX} y={judgeLow ? 34 : 11} fontFamily={SANS} fontSize="12" fontWeight="500" fill={WHITE}>
            {`판정 ${judgeFrame}`}
          </text>
        </>
      )}
      {stoppedAt !== null && stoppedAt >= start && stoppedAt <= end && (
        <>
          <path d={`M${x(stoppedAt)} ${TOP}V${bottom}`} stroke={ASH} strokeWidth="1" strokeDasharray="4 4" fill="none" />
          <text x={x(stoppedAt) + 6} y="11" fontFamily={SANS} fontSize="12" fontWeight="500" fill={WHITE}>
            멈춤
          </text>
        </>
      )}
      {lanes}
      <g fontFamily={SANS} fontSize="12" fill={FOG} textAnchor="middle">
        {ticks.map((f) => (
          <text key={f} x={x(f)} y={bottom + 16}>
            {f}
          </text>
        ))}
      </g>
    </svg>
  )
}

/** Visible frames: about whenFrame−10 … judge+5 around the judged window; around the stop for errors; else the whole run. */
function frameWindow({ frames, whenFrame, within, judgeFrame, stoppedAt }: GraphView): { start: number; end: number } {
  const last = Math.max(1, frames - 1)
  if (whenFrame !== null) {
    const start = Math.max(0, whenFrame - 10)
    const end = Math.min(last, Math.max(judgeFrame ?? whenFrame, whenFrame + (within ?? 0)) + 5)
    return { start, end: Math.max(end, start + 1) }
  }
  if (stoppedAt !== null) {
    const start = Math.max(0, stoppedAt - 15)
    return { start, end: Math.max(stoppedAt + 3, start + 1) }
  }
  return { start: 0, end: last }
}
