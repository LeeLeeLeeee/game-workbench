import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { mapCanvas, mapCellAt, mapCellPosition, mapTileHeight, type MapSettings } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { renderRoomGround, type RoomImage } from '../../../shared/maker/roomGround'
import { tilesetMasks, type TilesetSettings } from '../../../shared/maker/tileset'
import { Button } from '../../ui'
import { drawRoomImage, tileName } from './tilesetPreview'

const SIZE = 8
const terrains = [
  { id: 'lower', name: '아래 재질', color: '#28303a' },
  { id: 'upper', name: '위 재질', color: '#d7ac50' }
]
const blank = () => Array.from({ length: SIZE }, () => Array<string>(SIZE).fill('lower'))
const movement: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  settings: TilesetSettings
  tiles: Record<number, RoomImage> | null
  loading: boolean
  inspected: boolean
  maskProblem?: string
  issue: (index: number) => string
  onInspect: (tile: number, origin: HTMLElement) => void
}

export function TilesetBrush({ settings, tiles, loading, inspected, issue, maskProblem, onInspect }: Props) {
  const [terrain, setTerrain] = useState(blank)
  const [tool, setTool] = useState('upper')
  const [actual, setActual] = useState(false)
  const [available, setAvailable] = useState<Point>([0, 0])
  const [cell, setCell] = useState<Point | null>(null)
  const [pointer, setPointer] = useState<Point | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<Point | null>(null)
  const map = useMemo<MapSettings>(() => ({ size: [SIZE, SIZE], tileSize: settings.tileSize, view: settings.view, description: '', tilesets: [], props: [] }), [settings.tileSize, settings.view])
  const [width, height] = mapCanvas(map)
  const w = map.tileSize, h = mapTileHeight(map)
  const masks = tilesetMasks(settings.layout)
  const result = useMemo(() => {
    if (!tiles) return null
    const pixelTiles = new Int16Array(width * height)
    const image = renderRoomGround(map, { terrain, terrains }, [{
      upper: 'upper', lower: 'lower', layout: settings.layout, lowerImage: tiles[settings.layout === 47 ? -1 : 0],
      tiles: Object.fromEntries(masks.map((mask, index) => [mask, tiles[index]]))
    }], pixelTiles).image
    return { image, pixelTiles }
  }, [width, height, map, terrain, tiles, settings.layout, masks])
  useLayoutEffect(() => {
    if (result && canvas.current) drawRoomImage(canvas.current, result.image)
  }, [result])
  useEffect(() => {
    const stage = viewport.current
    if (!stage) return
    const observer = new ResizeObserver(() => setAvailable([stage.clientWidth, stage.clientHeight]))
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])
  const scale = actual ? 1 : Math.max(1, Math.floor(Math.min(available[0] / width, available[1] / height)))
  const centre = ([x, y]: Point): Point => {
    const [left, top] = mapCellPosition(map, x, y)
    return [Math.floor(left + w / 2), Math.floor(top + h / 2)]
  }
  const tileAt = (at: Point | null): { index: number; mask: number } | null => {
    if (!result || !at || at[0] < 0 || at[1] < 0 || at[0] >= width || at[1] >= height) return null
    const pixel = at[1] * width + at[0], mask = result.pixelTiles[pixel]
    if (mask === -2 || result.image.data[pixel * 4 + 3] === 0) return null
    return { mask, index: mask === -1 ? -1 : masks.indexOf(mask) }
  }
  const pixelsAt = (e: PointerEvent<HTMLDivElement>): Point => {
    const bounds = e.currentTarget.getBoundingClientRect()
    return [Math.floor((e.clientX - bounds.left) / scale), Math.floor((e.clientY - bounds.top) / scale)]
  }
  const paint = (next: Point, prev = next): void => {
    const dx = next[0] - prev[0], dy = next[1] - prev[1], distance = Math.max(Math.abs(dx), Math.abs(dy), 1)
    setTerrain((old) => {
      const copy = old.map((row) => [...row])
      for (let i = 0; i <= distance; i++) copy[Math.round(prev[1] + dy * i / distance)][Math.round(prev[0] + dx * i / distance)] = tool
      return copy
    })
  }
  const inspectAt = (at: Point, origin: HTMLElement): void => {
    const tile = tileAt(at)
    if (tile && issue(tile.index)) onInspect(tile.index, origin)
  }
  const info = tileAt(pointer ?? (cell && centre(cell)))
  const squares = Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = i % SIZE, y = Math.floor(i / SIZE)
    const [left, top] = mapCellPosition(map, x, y)
    const position = centre([x, y])
    const tile = tileAt(position)
    return { position, failed: tile !== null && Boolean(issue(tile.index)), points: map.view === 'quarter'
      ? `${left + w / 2},${top} ${left + w},${top + h / 2} ${left + w / 2},${top + h} ${left},${top + h / 2}`
      : `${left},${top} ${left + w},${top} ${left + w},${top + h} ${left},${top + h}`,
    focus: cell?.[0] === x && cell[1] === y }
  })
  return <div className="mk-tileset-brush">
    <div className="mk-tile-tools" role="group" aria-label="브러시 도구">
      {terrains.slice().reverse().map(({ id, name }) => <Button key={id} pressed={tool === id} onClick={() => setTool(id)}>{name} 칠하기</Button>)}
      <Button pressed={tool === 'inspect'} onClick={() => setTool('inspect')}>실패 칸 고르기</Button>
      <Button onClick={() => { setTerrain(blank()); setCell(null); setPointer(null) }}>판 비우기</Button>
      <Button pressed={actual} onClick={() => setActual(!actual)}>1배</Button>
      <output className="caption" aria-label="브러시 배율">{scale}배로 보는 중</output>
    </div>
    <p className="caption">가장자리 밖은 끝 칸 재질로 이어집니다. 고립 타일은 안쪽 6×6에서 확인하세요. 붉은 점과 테두리는 검사에 걸린 칸입니다.</p>
    <div className="mk-tileset-brush-stage" ref={viewport}>
      {result ? <div className="mk-tileset-brush-board" data-inspect={tool === 'inspect'} aria-label="8×8 브러시 판" tabIndex={0}
        aria-description="끌거나 방향키로 칸을 옮겨 Enter로 칠합니다. 실패 칸 고르기 도구에서는 실패한 타일을 엽니다."
        style={{ width: width * scale, height: height * scale }}
        onFocus={() => setCell((old) => old ?? [3, 3])}
        onBlur={() => { setCell(null); setPointer(null) }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return
          const at = pixelsAt(e), next = mapCellAt(map, at[0] + 0.5, at[1] + 0.5)
          if (!next) return
          e.currentTarget.focus({ preventScroll: true })
          setCell(next); setPointer(at)
          if (tool === 'inspect') { inspectAt(at, e.currentTarget); return }
          e.currentTarget.setPointerCapture(e.pointerId)
          stroke.current = next
          paint(next)
        }}
        onPointerMove={(e) => {
          const at = pixelsAt(e)
          setPointer(at)
          if (!stroke.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          const next = mapCellAt(map, at[0] + 0.5, at[1] + 0.5)
          if (!next || (stroke.current[0] === next[0] && stroke.current[1] === next[1])) return
          paint(next, stroke.current)
          setCell(next)
          stroke.current = next
        }}
        onPointerLeave={() => setPointer(null)}
        onLostPointerCapture={() => { stroke.current = null }}
        onKeyDown={(e) => {
          const next = cell ?? [3, 3]
          const delta = movement[e.key]
          if (delta) {
            e.preventDefault(); e.stopPropagation(); setPointer(null)
            setCell([Math.max(0, Math.min(SIZE - 1, next[0] + delta[0])), Math.max(0, Math.min(SIZE - 1, next[1] + delta[1]))])
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault(); e.stopPropagation(); setPointer(null)
            if (tool === 'inspect') inspectAt(centre(next), e.currentTarget)
            else paint(next)
          }
        }}>
        <canvas aria-hidden="true" ref={canvas} width={width} height={height} />
        <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
          {squares.map(({ position: [x, y], points, focus, failed }, i) => <g key={i} data-failed={failed}>
            <polygon points={points} data-focus={focus} vectorEffect="non-scaling-stroke" />
            {failed && <circle cx={x} cy={y} r={3 / scale} vectorEffect="non-scaling-stroke" />}
          </g>)}
        </svg>
      </div> : <p className="caption">{loading ? '타일 그림 읽는 중…' : '브러시에 쓸 타일 그림을 읽을 수 없습니다.'}</p>}
    </div>
    <output className="caption mk-brush-info" aria-label="브러시 칸 정보">
      {info ? `${tileName(info.index)} · ${info.mask < 0 ? '연결 값 없음' : `연결 값 ${info.mask} (${info.mask.toString(2).padStart(settings.layout === 16 ? 4 : 8, '0')})`} · ${[issue(info.index), maskProblem].filter(Boolean).join(' · ') || (inspected ? '재질·경계 검사 통과' : '검사 결과 없음')}` : maskProblem ?? '칸에 포인터를 올리거나 방향키로 옮겨 타일을 확인하세요.'}
    </output>
  </div>
}
