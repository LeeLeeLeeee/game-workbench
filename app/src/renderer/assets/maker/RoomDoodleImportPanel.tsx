import type { Point } from '../../../shared/maker/projection'
import { DOODLE_CELL_LABELS, type RoomDoodleImportCell } from '../../../shared/maker/roomDoodleImport'

export function RoomDoodleImportPanel({ id, revision, count, problem, cells, selected }: {
  id: string; revision?: number; count?: number; problem?: string; cells: RoomDoodleImportCell[]; selected: Point | null
}) {
  const active = selected && cells.find(({ x, y }) => x === selected[0] && y === selected[1])
  return <section id={id} className="room-doodle-import" aria-label="보낸 방 배치 낙서">
    <h2>{revision === undefined ? '보낸 낙서' : `보낸 낙서 ${revision}판`}{count === undefined ? '' : ` · ${count}칸`}</h2>
    {problem ? <p role="status">{problem}</p> : <>
      <ul>{Object.entries(DOODLE_CELL_LABELS).map(([status, label]) =>
        <li key={status}><span className={`room-doodle-swatch ${status}`} />{label} {cells.filter((cell) => cell.status === status).length}칸</li>)}</ul>
      <p className="room-tool-hint">방에서 표시한 칸을 선택하면 색 뜻과 현재 지형을 볼 수 있습니다.</p>
      {active ? <div aria-live="polite">
        <p><span className="room-doodle-color" style={{ backgroundColor: active.color }} />({active.x}, {active.y}) · {active.name}</p>
        <p>{DOODLE_CELL_LABELS[active.status]} · {active.reason}</p>
        {active.meaning && <p>색 뜻 “{active.meaning}”</p>}
        <p>현재 지형 {active.terrain}</p>
      </div> : selected && <p role="status">({selected[0]}, {selected[1]})에 보낸 표시가 없습니다.</p>}
    </>}
  </section>
}

export function RoomDoodleImportOverlay({ cells, selected, tileSize }: {
  cells: RoomDoodleImportCell[]; selected: Point | null; tileSize: number
}) {
  const paths: Partial<Record<RoomDoodleImportCell['status'], string[]>> = {}
  const edge = Math.max(1, tileSize - 4)
  for (const { x, y, status } of cells) {
    const left = x * tileSize + 2, top = y * tileSize + 2
    const commands = paths[status] ??= []
    commands.push(`M${left} ${top}h${edge}v${edge}h-${edge}z`)
  }
  return <svg className="room-doodle-overlay" aria-hidden="true">
    {Object.entries(paths).map(([status, path]) => <path key={status} className={status} d={path.join('')} />)}
    {selected && <rect className="selected" x={selected[0] * tileSize + 1} y={selected[1] * tileSize + 1}
      width={tileSize - 2} height={tileSize - 2} />}
  </svg>
}
