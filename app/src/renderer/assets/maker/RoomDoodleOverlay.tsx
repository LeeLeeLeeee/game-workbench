import { useEffect, useMemo, useState } from 'react'
import type { RoomDoodleApi } from '../../../shared/contracts/api'
import { mapCellAt, mapCellPosition, type MapSettings } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { Result } from '../../../shared/maker/result'
import { ROOM_DOODLE_STRUCTURES, roomDoodleInBounds, type RoomDoodleDraft, type RoomDoodleSnapshot } from '../../../shared/maker/roomDoodle'
import type { RoomDoodleComparison } from '../../../shared/maker/roomDoodleComparison'
import { Button } from '../../ui'

export const ROOM_DOODLE_READ_PROBLEM = '보낸 방 배치 낙서를 읽을 수 없습니다.'

export function useRequestedRoomDoodle(gameId: string, char: string, version: string | null, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ gameId: string; char: string; version: string | null; result: Result<RoomDoodleSnapshot | null> } | null>(null)
  useEffect(() => {
    const api: typeof window.wb & Partial<RoomDoodleApi> = window.wb
    if (!enabled || !api.makerReadRoomDoodle) return
    let alive = true
    void api.makerReadRoomDoodle(gameId, char, 'request').then(
      (result) => { if (alive) setLoaded({ gameId, char, version, result }) },
      () => { if (alive) setLoaded({ gameId, char, version, result: { ok: false, problems: [] } }) }
    )
    return () => { alive = false }
  }, [gameId, char, version, enabled])
  return enabled && loaded?.gameId === gameId && loaded.char === char && loaded.version === version ? loaded.result : null
}

export function RoomDoodleToggles({ drawing, onDrawing, differences }: {
  drawing: boolean
  onDrawing: () => void
  differences?: { shown: boolean; toggle: () => void }
}) {
  return <div className="light-views" role="group" aria-label="방 배치 낙서 보기">
    <Button variant="segment" pressed={drawing} onClick={onDrawing}>낙서 겹쳐 보기</Button>
    {differences && <Button variant="segment" pressed={differences.shown} onClick={differences.toggle}>차이 강조</Button>}
  </div>
}

const squareCellPath = ({ x, y }: { x: number; y: number }): string => `M${x} ${y}h1v1h-1z`

// 02 and 05 use the very same pixel rounding for the terrain and the review overlays.
export function quarterReviewCellPath(settings: Pick<MapSettings, 'size' | 'view' | 'tileSize'>, x: number, y: number, origin: Point = [0, 0]): string {
  const [left, top] = mapCellPosition(settings, x, y)
  const halfWidth = settings.tileSize / 2, halfHeight = settings.tileSize / 4
  return `M${left + origin[0] + halfWidth} ${top + origin[1]}l${halfWidth} ${halfHeight}l${-halfWidth} ${halfHeight}l${-halfWidth} ${-halfHeight}z`
}

export function reviewMapCellAt(settings: Pick<MapSettings, 'size' | 'view' | 'tileSize'>, px: number, py: number): Point | null {
  const cell = mapCellAt(settings, px, py)
  if (settings.view !== 'quarter' || settings.tileSize % 4 === 0) return cell
  const halfWidth = settings.tileSize / 2, halfHeight = settings.tileSize / 4
  const contains = (at: Point | null): boolean => {
    if (!at) return false
    const [left, top] = mapCellPosition(settings, ...at)
    return Math.abs(px - left - halfWidth) / halfWidth + Math.abs(py - top - halfHeight) / halfHeight <= 1
  }
  if (contains(cell)) return cell
  // Odd rows of diamonds move down half a pixel when their tops are rounded.
  const shifted = mapCellAt(settings, px, py - 0.5)
  return contains(shifted) ? shifted : null
}

export function RoomDoodleOverlay({ doodle, showDoodle, comparison, transform, cellPath = squareCellPath }: {
  doodle: RoomDoodleDraft
  showDoodle: boolean
  comparison?: RoomDoodleComparison
  transform?: string
  cellPath?: typeof squareCellPath
}) {
  const { layers, terrainOutline } = useMemo(() => {
    const paths = new Map<string, string[]>()
    for (const cell of doodle.cells) {
      if (!roomDoodleInBounds(cell, doodle.size)) continue
      const cells = paths.get(cell.key) ?? []
      cells.push(cellPath(cell))
      paths.set(cell.key, cells)
    }
    return { layers: paths, terrainOutline: doodle.terrains.flatMap(({ id }) => paths.get(id) ?? []).join('') }
  }, [doodle, cellPath])
  return <g transform={transform} pointerEvents="none" aria-hidden="true">
    {showDoodle && <g data-room-doodle-layer="drawing">
      {doodle.terrains.map(({ id, color }) => <path key={id} d={layers.get(id)?.join('')} fill={color} fillOpacity={0.42} />)}
      {terrainOutline && <>
        <path d={terrainOutline} fill="none" stroke="#101017" strokeWidth={3} vectorEffect="non-scaling-stroke" />
        <path d={terrainOutline} fill="none" stroke="#f8f5ff" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </>}
      {ROOM_DOODLE_STRUCTURES.map(({ key, color }) => <path key={key} d={layers.get(key)?.join('')}
        fill={color} fillOpacity={0.25} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
    </g>}
    {comparison && <g data-room-doodle-layer="differences" fill="none" strokeWidth={2}>
      <path d={comparison.paintCells.map(cellPath).join('')} stroke="#ffe676" vectorEffect="non-scaling-stroke" />
      <path d={comparison.missingCells.map(cellPath).join('')} stroke="#f8f5ff" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />
      <path d={comparison.overlappingStructureCells.map(cellPath).join('')} stroke="#ff6985" vectorEffect="non-scaling-stroke" />
    </g>}
  </g>
}
