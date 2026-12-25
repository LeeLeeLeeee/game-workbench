import type { CameraView } from '../../../shared/maker/kinds'
import { baseWalkTerrain, mapCellKey, mapTileHeight, roomDimensionLabel } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement } from '../../../shared/maker/room'
import { resizeRoom, type RoomRemovedKind, type RoomSide } from '../../../shared/maker/roomResize'
import type { RoomWallSets } from '../../../shared/maker/roomWalls'
import { Button } from '../../ui'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import { RoomPopup, StageGrip } from './RoomStageParts'
import type { CSSProperties, KeyboardEvent } from 'react'

const SIDES: readonly RoomSide[] = ['left', 'right', 'top', 'bottom']
const sideNames: Record<RoomSide, string> = { left: '왼쪽', right: '오른쪽', top: '위', bottom: '아래' }
const quarterSideNames: Record<RoomSide, string> = { left: '왼쪽 위', right: '오른쪽 아래', top: '오른쪽 위', bottom: '왼쪽 아래' }
/** What a pull takes away by asking first. The rest is ground, which is shown while pulling. */
const ASKED: readonly RoomRemovedKind[] = ['소품', '캐릭터', '아이템', '출입구', '모닥불', '목표', '계단', '높이', '벽']

/** One edge of the room pulled by whole cells: more than 0 is outward. `asking`: let go, and waiting for a yes to what it cuts. */
export interface EdgePull {
  side: RoomSide; cells: number; asking: boolean
  /** Cells it already stood away when the pointer took it, and those added while the pointer waits at the end of the stage. */
  from: number
  /** Where along its way the edge stood on the stage when the pointer took it, in CSS pixels. */
  start: number
  /** The pointer is at the end of the stage: the room goes on growing. */
  growing: boolean
}

const across = (side: RoomSide) => side === 'left' || side === 'right' ? 0 : 1
const outward = (side: RoomSide) => side === 'left' || side === 'top' ? -1 : 1

type Stage = Pick<RoomPlacement, 'size' | 'tileSize' | 'view'>

/** The cells a pointer went along the edge's own direction, kept to the sizes a room can have. */
export function pulledCells(map: Stage, side: RoomSide, dx: number, dy: number, zoom: number): number {
  const x = dx / zoom / map.tileSize, y = dy / zoom / mapTileHeight(map)
  const along = map.view === 'quarter' ? across(side) ? y - x : x + y : across(side) ? y : x
  return keptCells(map, side, Math.round(along * outward(side)))
}
/** Whether a pointer that took the edge at `start` has reached the end of the stage, going outward. A quarter room's edges have room beside them. */
export function atStageEnd({ view }: Stage, side: RoomSide, start: number, dx: number, dy: number, bounds: StageBounds): boolean {
  if (view === 'quarter') return false
  const at = start + (across(side) ? dy : dx), moved = (across(side) ? dy : dx) * outward(side)
  return moved > 4 && (outward(side) < 0 ? at < 16 : at > (across(side) ? bounds.height : bounds.width) - 16)
}
export function keptCells({ size }: Stage, side: RoomSide, cells: number): number {
  const length = size[across(side)]
  return Math.max(8, Math.min(128, length + cells)) - length
}

export function pullRoom(map: RoomPlacement, { side, cells }: Pick<EdgePull, 'side' | 'cells'>, wallSets: RoomWallSets, footprints: Readonly<Record<string, Point>>) {
  const axis = across(side)
  const size: Point = [map.size[0] + (axis ? 0 : cells), map.size[1] + (axis ? cells : 0)]
  const next = resizeRoom(map, size, { mode: 'side', side }, wallSets, footprints)
  // The wall around the room only gets shorter. A wall inside it is lost.
  const cut = next.cut.filter(({ kind, cell }) => ASKED.includes(kind) &&
    (kind !== '벽' || cell.every((at, i) => at > 0 && at < map.size[i] - 1)))
  // Open ground, and ground like what stays beside the cut, only gets shorter too.
  const lines = axis ? next.terrainCut.rows : next.terrainCut.columns
  const last = outward(side) > 0
  const beside = last ? lines[0] - 1 : lines[lines.length - 1] + 1
  const at = (line: number, along: number): Point => axis ? [along, line] : [line, along]
  const ground = ([x, y]: Point) => `${map.terrain[y][x]} ${next.pulled?.edits.get(mapCellKey({ x, y })) ?? ''}`
  const open = `${baseWalkTerrain(map.terrain, map.terrains)?.id} `
  const drawn = lines.some((line) => Array.from({ length: map.size[1 - axis] }).some((_, along) =>
    !next.pulled?.goesAlong(at(line, along)) && ![open, ground(at(beside, along))].includes(ground(at(line, along)))))
  return { ...next, cut, drawn, asks: drawn || cut.length > 0 || next.propsToMove.length > 0 }
}
type Pulled = ReturnType<typeof pullRoom>

/** A corner of the cell grid on the board, before zoom. It may lie outside the room. */
function corner({ size, tileSize, view }: Stage, x: number, y: number): Point {
  return view === 'quarter' ? [(x - y + size[1]) * tileSize / 2, (x + y) * tileSize / 4] : [x * tileSize, y * tileSize]
}
/** The two ends of an edge `cells` away from where it is. */
function edge(map: Stage, side: RoomSide, cells = 0): [Point, Point] {
  const [cols, rows] = map.size
  const at = side === 'left' ? -cells : side === 'top' ? -cells : (across(side) ? rows : cols) + cells
  return across(side) ? [corner(map, 0, at), corner(map, cols, at)] : [corner(map, at, 0), corner(map, at, rows)]
}

export function edgeBox(map: Stage, side: RoomSide, cells: number): StageBox {
  const [a, b] = edge(map, side, cells)
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) }
}

const sideName = (view: CameraView, side: RoomSide) => (view === 'quarter' ? quarterSideNames : sideNames)[side]

/** The four edges to pull, and what the pulled one adds or cuts. */
export function RoomEdges({ map, zoom, pull, pulled, disabled, onKeyDown, onDrag, onDrop, onCancel, onStep }: {
  map: RoomPlacement; zoom: number; pull: EdgePull | null; pulled: Pulled | null; disabled: boolean
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onDrag: (side: RoomSide, dx: number, dy: number) => void; onDrop: (side: RoomSide, dx: number, dy: number) => void
  onCancel: () => void; onStep: (side: RoomSide, cells: number) => void
}) {
  const points = (list: Point[]) => list.map(([x, y]) => `${x * zoom},${y * zoom}`).join(' ')
  const cell = ([x, y]: Point) => points([corner(map, x, y), corner(map, x + 1, y), corner(map, x + 1, y + 1), corner(map, x, y + 1)])
  const center = corner(map, map.size[0] / 2, map.size[1] / 2)
  // The room's own shortcuts work from a held edge too: Esc lets go of it, ⌘Z takes the pull back.
  return <div style={{ display: 'contents' }} onKeyDown={onKeyDown}>
    {pull && pull.cells !== 0 && <svg className="room-edge-pull" aria-hidden="true">
      <polygon className={pull.cells > 0 ? 'added' : 'cut'} points={points([...edge(map, pull.side), ...edge(map, pull.side, pull.cells).reverse()])} />
      {pulled?.cut.map(({ kind, cell: at }, index) => <polygon key={`${kind}:${index}`} className="lost" points={cell(at)} />)}
      {pulled?.propsToMove.map(({ cell: at }, index) => <polygon key={index} className="stuck" points={cell(at)} />)}
    </svg>}
    {SIDES.map((side) => {
      const [a, b] = edge(map, side, pull?.side === side ? pull.cells : 0).map(([x, y]) => [x * zoom, y * zoom])
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      // Just outside the edge, so that the cells along it can still be clicked.
      const normal = [(b[1] - a[1]) / length, (a[0] - b[0]) / length]
      const out = (a[0] - center[0] * zoom) * normal[0] + (a[1] - center[1] * zoom) * normal[1] > 0 ? 1 : -1
      // Only the middle takes the press: a tall prop standing at the edge reaches over it and is picked there.
      const held = Math.min(72, length * 0.4), start = (length - held) / 2
      const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
      return <StageGrip key={side} className="room-edge" label={`방 ${sideName(map.view, side)} 끝 · 끌어서 크기 바꾸기`} disabled={disabled}
        style={{ left: a[0] + along[0] * start + normal[0] * out * 8, top: a[1] + along[1] * start + normal[1] * out * 8, width: held, '--edge': `${length}px`,
          rotate: `${Math.atan2(b[1] - a[1], b[0] - a[0])}rad`, cursor: map.view === 'quarter' ? across(side) ? 'nesw-resize' : 'nwse-resize' : across(side) ? 'ns-resize' : 'ew-resize' } as CSSProperties}
        onDrag={(dx, dy) => onDrag(side, dx, dy)} onDrop={(dx, dy) => onDrop(side, dx, dy)} onCancel={onCancel}
        onStep={(dx, dy) => onStep(side, outward(side) * (map.view === 'quarter' ? across(side) ? dy - dx : dx + dy : across(side) ? dy : dx))} />
    })}
  </div>
}

const kindWords: Partial<Record<RoomRemovedKind, string>> = { 캐릭터: '캐릭터', 출입구: '문', 벽: '벽', 높이: '높인 바닥' }
const countless: readonly RoomRemovedKind[] = ['벽', '높이', '계단']

/** Beside the pulled edge: the size it gives and what it cuts, then the choice when something would be lost. */
export function RoomEdgePullNote({ map, pull, pulled, box, bounds, nameOf, problem, onKeyDown, onApply, onCancel }: {
  map: RoomPlacement; pull: EdgePull; pulled: Pulled; box: StageBox; bounds: StageBounds
  nameOf: (kind: RoomRemovedKind, name: string) => string; problem: string
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; onApply: () => void; onCancel: () => void
}) {
  const kinds = [...new Set(pulled.cut.map(({ kind }) => kind))]
  const lines = Math.max(pulled.terrainCut.columns.length, pulled.terrainCut.rows.length)
  const stuck = [...new Set(pulled.propsToMove.map(({ name }) => nameOf('소품', name)))]
  return <RoomPopup box={box} bounds={bounds} label="방 크기" onKeyDown={onKeyDown}>
    <div className="room-edge-note" role="status">
      <strong>{roomDimensionLabel(pulled.placement).replace(' / ', ' · ')}</strong>
      <span>{pull.cells > 0 ? `${pull.cells}칸 넓힘` : pull.cells < 0 ? `${-pull.cells}칸 줄임` : '그대로'}</span>
      {pull.cells < 0 && <ul>
        {kinds.map((kind) => {
          const cut = pulled.cut.filter((entry) => entry.kind === kind)
          const counts = new Map<string, number>()
          for (const { name } of cut) if (name && !countless.includes(kind)) counts.set(nameOf(kind, name), (counts.get(nameOf(kind, name)) ?? 0) + 1)
          const what = counts.size ? [...counts].map(([name, count]) => count > 1 ? `${name} ${count}` : name).join(', ') : countless.includes(kind) ? `${cut.length}칸` : ''
          return <li key={kind} className="lost">{kindWords[kind] ?? kind}{what && ` · ${what}`} 지워짐</li>
        })}
        {lines > 0 && <li className={pulled.drawn ? 'lost' : undefined}>땅 {lines}줄 지워짐</li>}
        {stuck.length > 0 && <li className="stuck">{stuck.join(', ')} · 가장자리에 걸림. 먼저 옮겨야 줄일 수 있음</li>}
      </ul>}
      {problem && <span className="stuck">{problem}</span>}
    </div>
    {pull.asking && <div className="room-popup-row">
      {stuck.length === 0 && <Button onClick={onApply}>지우고 줄이기</Button>}
      <Button onClick={onCancel}>취소</Button>
    </div>}
  </RoomPopup>
}
