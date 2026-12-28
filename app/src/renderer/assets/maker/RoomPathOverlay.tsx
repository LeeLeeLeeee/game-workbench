import { gapHint } from './RoomPropBlocks'
import { useEffect, useMemo, useState } from 'react'
import type { CharacterSettings } from '../../../shared/characterSettings'
import { mapCanvas } from '../../../shared/maker/map'
import { roomCellFoot, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { actorShadowWidth } from '../../../shared/maker/roomFootShadow'
import type { Point } from '../../../shared/maker/projection'
import { heightCellRise } from './roomEdits'
import { escapeWidth, roomPaths } from './roomPaths'
import { roomJumps } from './roomJumps'

const mint = '#7fffe1', orange = '#ff9e76', yellow = '#ffda79', ink = '#0b1c20'
const defaults: CharacterSettings = {}

function useJump(gameId: string, asset?: string) {
  const [loaded, setLoaded] = useState<{ asset: string; settings: CharacterSettings }>()
  useEffect(() => {
    if (!asset) return
    let gone = false
    const read = () => window.wb.getCharacterGame(gameId, asset).then(game => {
      if (!gone) setLoaded({ asset, settings: game.settings })
    }, () => { if (!gone) setLoaded(undefined) })
    void read()
    const stop = window.wb.onChanged(event => {
      if (event.gameId === gameId && ['characterSettings', 'settings', 'assets'].includes(event.scope)) void read()
    })
    return () => { gone = true; stop() }
  }, [gameId, asset])
  return loaded && loaded.asset === asset ? loaded.settings : defaults
}

/** Jumps take longer to work out than ways, so a brush stroke in a side room is read once it rests. */
function useRested(map: RoomPlacement, rests: boolean) {
  const [rested, setRested] = useState(map)
  useEffect(() => {
    if (!rests) return
    const timer = setTimeout(() => setRested(map), 150)
    return () => clearTimeout(timer)
  }, [map, rests])
  return rests ? rested : map
}

export function RoomPaths({ gameId, map, stage, viewCell, actors, props, registered, enemy, zoom, above }: {
  gameId: string; map: RoomPlacement; stage: RoomPlacement; viewCell: (cell: Point) => Point
  actors: RoomSnapshot['actors']; props: RoomSnapshot['props']; registered?: string; enemy?: number; zoom: number; above: number
}) {
  const [width, height] = mapCanvas(stage)
  const areas = map.props.some(p => p.blockBy)
  const hero = map.actors.find(actor => actor.tag === 'player')
  const asset = hero?.asset ?? registered
  const art = asset && actors[asset]
  const shadow = art ? actorShadowWidth(art.image, hero?.scale ?? art.gameScale ?? 1) : 0
  const side = map.view === 'side'
  const settings = useJump(gameId, side ? asset : undefined)
  const walk = useMemo(() => side ? null : roomPaths(map, shadow), [side, map, shadow])
  const rested = useRested(map, side)
  const jumps = useMemo(() => side ? roomJumps(rested, settings, props) : null, [side, rested, settings, props])
  const actor = enemy === undefined ? null : stage.actors[enemy]
  const ruler = enemy !== undefined && actor && escapeWidth(map, map.actors[enemy].at)
  const unit = 1 / zoom
  function center(p: Point): Point {
    const cell = viewCell(p)
    const [x, y] = roomCellFoot(stage, cell)
    return [x, y - heightCellRise(stage, cell)]
  }
  function label([x, y]: Point, text: string, color = mint, offset = -22) {
    const w = text.length * 12 + 16
    const u = Math.max(w / 2, Math.min(width * zoom - w / 2, x * zoom))
    const v = Math.min(height * zoom - 13, y * zoom + offset < 13 - above * zoom ? y * zoom - offset : y * zoom + offset)
    return <g transform={`translate(${u * unit} ${v * unit}) scale(${unit})`}>
      <rect x={-w / 2} y={-12} width={w} height={24} rx={6} fill={ink} opacity={0.95} />
      <text fill={color} fontSize={13} fontWeight={700} textAnchor="middle" y={4}>{text}</text>
    </g>
  }
  const dot = ([x, y]: Point, color = mint) => <circle cx={x} cy={y} r={5 * unit} fill={color} stroke={ink} strokeWidth={2 * unit} />
  const lines = walk?.lines.map(line => line.map(center))
  const route = lines?.map(line => 'M' + line.join('L')).join(' ')
  const tile = map.tileSize
  const firstNarrow = walk?.narrow[0]
  const narrowTarget = firstNarrow && walk?.targets.find(({ at }) => at[0] === firstNarrow[0] && at[1] === firstNarrow[1])
  const narrow = walk?.narrow.map(cell => {
    const [x, y] = center(cell), h = tile / 2
    return map.view === 'quarter' ? `M${x - h} ${y}l${h} ${-h / 2}l${h} ${h / 2}l${-h} ${h / 2}Z` : `M${x - h} ${y - h}h${tile}v${tile}h${-tile}Z`
  }).join(' ')
  return <svg aria-label="길과 폭" role="img" viewBox={`0 ${-above} ${width} ${height + above}`}
    width={width * zoom} height={(height + above) * zoom} style={{ position: 'absolute', left: 0, top: -above * zoom, pointerEvents: 'none' }}
    strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <pattern id="narrow-floor" width={8 * unit} height={8 * unit} patternUnits="userSpaceOnUse">
        <rect width="100%" height="100%" fill="#50201788" />
        <path d={`M0 ${8 * unit}L${8 * unit} 0`} stroke={orange} strokeWidth={3 * unit} />
      </pattern>
    </defs>
    {narrow && <path d={narrow} fill="url(#narrow-floor)" />}
    {route && <g fill="none">
      <path d={route} stroke={mint} strokeWidth={shadow} opacity={0.34} />
      <path d={route} stroke={ink} strokeWidth={5 * unit} />
      <path d={route} stroke={mint} strokeWidth={2.5 * unit} />
      {lines?.map((line, i) => {
        if (line.length < 4) return null
        const mid = Math.floor(line.length / 2)
        const [x, y] = line[mid], [u, v] = line[mid - 1]
        const angle = Math.atan2(y - v, x - u) * 180 / Math.PI
        return <g key={i} transform={`translate(${x} ${y}) rotate(${angle}) scale(${unit})`}>
          <path d="M-5 -5L1 0L-5 5" stroke={ink} strokeWidth={5} />
          <path d="M-5 -5L1 0L-5 5" stroke={mint} strokeWidth={2.5} />
        </g>
      })}
    </g>}
    {walk && <>
      {dot(center(walk.start))}
      {label(center(walk.start), hero ? '시작' : '입구', mint, 23)}
      {walk.targets.map((target, i) => {
        const { at, blocked, key, goal } = target
        const p = center(at), color = blocked || target === narrowTarget ? orange : mint
        const text = [blocked ? (areas ? gapHint : '길 없음') : goal ? '목표' : '', target === narrowTarget ? '좁음' : ''].filter(Boolean).join(' · ')
        return <g key={i}>
          {dot(p, color)}
          {(text || key) && label(p, (key ? '🔒' : '') + text, color)}
        </g>
      })}
      {firstNarrow && !narrowTarget && label(center(firstNarrow), '좁음', orange)}
    </>}
    {jumps && <>
      {jumps.arcs.map((arc, i) => <g key={i} fill="none">
        <polyline points={arc.join(' ')} stroke={ink} strokeWidth={4 * unit} />
        <polyline points={arc.join(' ')} stroke={mint} strokeWidth={2 * unit} strokeDasharray={5 * unit} />
        {dot(arc[arc.length - 1])}
      </g>)}
      {jumps.ledges.map(({ left, right, y, reached }, i) => <g key={i}>
        <rect x={left} y={y - 2 * unit} width={right - left} height={(reached ? 4 : 8) * unit}
          fill={reached ? mint : 'url(#narrow-floor)'} stroke={ink} strokeWidth={unit} />
      </g>)}
      {label(jumps.start, `점프 ${jumps.cells}칸${jumps.ledges.some(ledge => !ledge.reached) ? ' · 빗금은 닿는 점프를 못 찾음' : ''}`, mint, 23)}
      {map.goal && label(center([map.goal.area[0], map.goal.area[1]]), '목표')}
      {map.exits.map((exit, i) => exit.opens === 'key' && <g key={i}>{label(center(exit.cell), '🔒')}</g>)}
    </>}
    {!walk && !jumps && label([width / 2, 0], hero || map.exits.length ? (areas ? gapHint : '시작할 바닥 없음') : '주인공 시작 또는 입구 필요', orange, 24)}
    {actor && ruler && (() => {
      const { start, dir } = ruler
      const [x, foot] = actor.at
      const y = foot - heightCellRise(stage, viewCell(start))
      const [u, v] = roomCellFoot(stage, viewCell(start))
      const [i, j] = roomCellFoot(stage, viewCell([start[0] + dir, start[1]]))
      const rise = heightCellRise(stage, viewCell(ruler.end)) - heightCellRise(stage, viewCell(start))
      const end: Point = [x + (i - u) * ruler.cells, y + (j - v) * ruler.cells - rise]
      const angle = Math.atan2(end[1] - y, end[0] - x) * 180 / Math.PI
      const length = Math.hypot(end[0] - x, end[1] - y) * zoom
      const marks = `M0 -6V6M0 0H${length}m0 -6v12`
      return <>
        <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${unit})`}>
          <path d={marks} stroke={ink} strokeWidth={5} />
          <path d={marks} stroke={yellow} strokeWidth={2.5} />
        </g>
        {label(end, `${Number(ruler.cells.toFixed(1))}칸`, yellow)}
      </>
    })()}
  </svg>
}
