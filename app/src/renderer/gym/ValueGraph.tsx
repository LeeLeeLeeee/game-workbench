import type { ReactNode } from 'react'
import type { ArenaTarget, CombatEvent } from '../../shared/arena'
import type { MotionEvent } from '../../shared/play/types'
import type { CaseActual, CombatCheck } from '../../shared/combat'
import { eventTitle } from './combatPlayback'
import { formatSigned, formatValue } from '../../shared/gymStatus'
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

export function CombatHpGraph({ targets, events, selected, time, total }: {
  targets: ArenaTarget[]; events: CombatEvent[]; selected: CombatEvent | null; time: number; total: number
}) {
  const width = 400, height = 20
  const xAt = (ms: number): number => Math.min(width, Math.max(0, ms / total * width))
  return <div className="combat-hp-graph" aria-label="같은 시점의 HP 값 그래프">
    {targets.length === 0 && <span>HP 기록 없음</span>}
    {targets.map((target) => {
      const yAt = (hp: number): number => 2 + (1 - hp / Math.max(target.hp, 1)) * (height - 4)
      const changes = events.filter((event) => event.targetId === target.id && event.hpAfter !== null && event.hpBefore !== event.hpAfter)
      const hp = (selected?.targetId === target.id ? selected.hpAfter : null) ??
        changes.findLast((event) => event.timeMs < time || (event.timeMs === time && (!selected || event.seq <= selected.seq)))?.hpAfter ?? target.hp
      const path = `M0 ${yAt(target.hp)} ${changes.map((event) => `H${xAt(event.timeMs)} V${yAt(event.hpAfter!)}`).join(' ')} H${width}`
      const x = Math.max(0.5, Math.min(width - 0.5, xAt(time)))
      return <div className="combat-hp-lane" key={target.id}>
        <span>{target.id} · HP {hp}</span>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${target.id} HP ${hp} · ${Math.floor(time)}ms`}>
          <path d={path} fill="none" stroke="#d4d4d5" vectorEffect="non-scaling-stroke" />
          <line x1={x} x2={x} y1={0} y2={height} stroke="white" vectorEffect="non-scaling-stroke" />
          <circle cx={x} cy={yAt(hp)} r={1.5} fill="white" />
        </svg>
      </div>
    })}
  </div>
}

export function CombatEvents({ events, selected, onSelect, compare, quiet = false, effects = [], motionEvents = [] }: {
  events: CombatEvent[]; selected: CombatEvent | null; onSelect: (event: CombatEvent) => void; compare?: CombatCheck
  /** The skill's effects: an effect piece's line names it instead of its ID (W66 T4-d). */
  effects?: readonly { id: string; name: string }[]
  /** The skill's motion events: a named one reads by its name, not its ID (W66e review 6). */
  motionEvents?: readonly MotionEvent[]
  /** 스킬 화면 (Skill-Map.dc.html): the lines under the chips stay, empty until an event is picked; their guide is in "?". */
  quiet?: boolean
}) {
  const appEvents = compare?.appActual?.events
  const godotEvents = compare?.godotActual?.events
  const appIndex = selected ? appEvents?.indexOf(selected) ?? -1 : -1
  const godotIndex = selected ? godotEvents?.indexOf(selected) ?? -1 : -1
  const index = Math.max(appIndex, godotIndex)
  const other = godotEvents?.[index]
  const appEvent = appEvents?.[index]
  const shape = (entry: CombatEvent | null | undefined): string => entry?.attackShape?.kind === 'circle' ? '원' : entry?.attackShape ? '상자' : '도형 없음'
  const point = (entry: CombatEvent | null | undefined): string => {
    const point = entry?.contact
    return point ? `접점 (${point.x.toFixed(1)}, ${point.y.toFixed(1)})` : ''
  }
  const hp = (entry: CombatEvent | null | undefined): string =>
    entry?.hpBefore != null && entry.hpAfter != null ? `HP ${entry.hpBefore} → ${entry.hpAfter} (피해 ${entry.hpBefore - entry.hpAfter})` : 'HP 변화 없음'
  const xy = (at: { x: number; y: number }): string => `(${at.x.toFixed(1)}, ${at.y.toFixed(1)})`
  const bounds = (s: CombatEvent['attackShape']): string => !s ? '' : s.kind === 'circle' ?
    `원 ${xy(s)} 반지름 ${s.radius}` : `상자 ${s.corners.map(xy).join(' ')}`
  const eventLine = (event: CombatEvent | undefined): string => event ?
    [eventTitle(event, effects, motionEvents), hp(event), point(event), bounds(event.attackShape), bounds(event.hurtShape)].filter(Boolean).join(' · ') : '해당 사건 없음'
  const delta = appEvent && other?.kind === appEvent.kind ? other.timeMs - appEvent.timeMs : 0
  const comparison = !compare ? quiet ? '\u00a0' : '앱에서 계산한 사건입니다.' : compare.parity ? 'Godot 결과와 같음' :
    selected ? `앱 ${eventLine(appEvent)} / Godot ${eventLine(other)}${delta ? ` · 앱보다 ${Math.abs(delta)}ms ${delta > 0 ? '늦음' : '빠름'}` : ''}` :
    compare.differenceIndex === undefined && compare.appActual && compare.godotActual ?
      `끝 위치·HP가 다름. 앱 ${endState(compare.appActual)} / Godot ${endState(compare.godotActual)}` :
      '앱과 Godot의 사건 기록이 다릅니다.'
  const chain = selected ? [
    `시전 ${selected.castId}`,
    selected.attackId ? `공격 물체 ${selected.attackId}${selected.group === null ? '' : ` · 그룹 ${selected.group}`}` : '공격 물체 없음',
    selected.targetId ? `대상 ${selected.targetId}` : '대상 없음',
    selected.attackShape ? `${shape(selected)}${selected.hurtShape ? '와 맞는 상자' : ''}` : '판정 모양 없음',
    selected.kind === 'invincible' ? '겹쳤지만 무적 시간이라 피해 0' : hp(selected)
  ].join(' → ') : ''
  const differingAppEvent = compare?.differenceIndex === undefined ? undefined : appEvents?.[compare.differenceIndex]
  const options = differingAppEvent && !events.includes(differingAppEvent) ? [...events, differingAppEvent] : events
  return <section className="combat-inspection" aria-label="사건 줄">
    <div className="combat-events combat-event-strip">
      {options.length ? options.map((event) => <button key={event === differingAppEvent && !events.includes(event) ? 'app-difference' : event.seq} type="button" aria-pressed={selected === event} onClick={() => onSelect(event)}>
        {event === differingAppEvent && !events.includes(event) ? '앱 · ' : ''}{eventTitle(event, effects, motionEvents)}
      </button>) : <span className="caption">기록을 재생하거나 Godot로 검사하면 사건이 쌓입니다</span>}
    </div>
    <div className="combat-event-detail" aria-label="고른 사건">
      <p>{selected ? <><strong>{eventTitle(selected, effects, motionEvents)}</strong>{selected.animFrame === null ? '' : ` · ${selected.animFrame + 1}번 그림`}</> : quiet ? '\u00a0' : '사건을 고르면 왜 맞았는지 나옵니다'}</p>
      <p>{chain || '\u00a0'}</p>
      <p className="caption">{comparison}</p>
    </div>
  </section>
}

function endState(actual: CaseActual): string {
  const at = (actor: { x: number; y: number }): string => `(${actor.x.toFixed(1)}, ${actor.y.toFixed(1)})`
  return [`공격자 ${at(actual)}`, ...actual.targets.map((target) => `${target.id} ${at(target)} · HP ${target.hp}`)].join(' · ')
}
