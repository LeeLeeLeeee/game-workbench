import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPlacement } from '../../../shared/maker/room'
import type { PlacedDetail } from '../../../shared/maker/roomTerrainDetail'
import type { HiddenDetail } from '../../../shared/maker/terrainDetail'
import type { StageBounds, StageBox } from '../../ui/StageOverlay'
import { Button } from '../../ui'
import { RoomPopup } from './RoomStageParts'

const sameCell = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]
const samePiece = (a: PlacedDetail, b: PlacedDetail) =>
  a.id === b.id && a.terrain === b.terrain && a.tileset === b.tileset && a.pinned === b.pinned && sameCell(a.at, b.at)

export function editDetail(map: RoomPlacement, { id, tileset, terrain, place, at, pinned, cover }: PlacedDetail, target?: Point): RoomPlacement {
  const edits = map.terrainDetailEdits
  // Clearing a top drawing clears every cell it covered. Moving it lets the ground close behind it.
  const cells = pinned ? [] : Array.from({ length: target ? 1 : cover ?? 1 }, (_, i): Point => [at[0] + i, at[1]])
  const hidden: HiddenDetail[] = (edits?.hidden ?? []).filter(entry => entry.tileset !== tileset || entry.terrain !== terrain ||
    entry.place !== place || !cells.some(cell => sameCell(cell, entry.at)))
  const fixed = (edits?.pinned ?? []).filter(entry =>
    !pinned || entry.piece !== id || entry.tileset !== tileset || entry.terrain !== terrain || !sameCell(entry.at, at))
  hidden.push(...cells.map(at => ({ tileset, terrain, place, at, ...(target && cover && { moved: true as const }) })))
  if (target) fixed.push({ tileset, terrain, piece: id, at: target })
  const { terrainDetailEdits: _old, ...rest } = map
  return { ...rest, ...((hidden.length || fixed.length) && {
    terrainDetailEdits: { ...(hidden.length && { hidden }), ...(fixed.length && { pinned: fixed }) }
  }) }
}

export function useRoomTileDetail() {
  const [selected, select] = useState<PlacedDetail | null>(null)
  const [preview, setPreview] = useState<RoomPlacement | null>(null)
  const cancelDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelDrag.current?.(), [])

  function begin(event: PointerEvent<HTMLCanvasElement>, pieces: readonly PlacedDetail[], at: Point,
    options: {
      fromView: (cell: Point) => Point
      point: (event: globalThis.PointerEvent) => Point
      cell: (point: Point) => Point | undefined
      rise: (cell: Point) => number
      anchor: (cell: Point) => Point
      current: () => RoomPlacement
      valid: (candidate: RoomPlacement, piece: PlacedDetail, target: Point) => boolean
      save: (map: RoomPlacement) => boolean
    }) {
    if (cancelDrag.current) return true
    const hit = pieces.findLast(({ bounds: [x, y, w, h], source, atlas, at: cell }) => {
      const dx = Math.floor(at[0] - x)
      const dy = Math.floor(at[1] - y + options.rise(cell))
      return dx >= 0 && dy >= 0 && dx < w && dy < h &&
        atlas.data[((source[1] + dy) * atlas.width + source[0] + dx) * 4 + 3] > 0
    })
    select(hit ?? null)
    if (!hit) return false
    const from = { ...hit, at: options.fromView(hit.at) }
    const initial = options.current()
    const pointer = event.pointerId
    const origin = [event.clientX, event.clientY]
    let target: Point | undefined, proposed: RoomPlacement | null = null
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      cancelDrag.current = null
      setPreview(null)
    }
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer) return
      const position = options.point(event)
      const anchor = options.anchor(hit.at)
      const moved = Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) >= 3
      const next = moved ? options.cell([anchor[0] + position[0] - at[0], anchor[1] + position[1] - at[1]]) : undefined
      if ((!next && !target) || (next && target && sameCell(next, target))) return
      target = next
      proposed = null
      if (next && !sameCell(next, from.at)) {
        const placement = editDetail(initial, from, next)
        if (options.valid(placement, from, next)) proposed = placement
      }
      setPreview(proposed)
    }
    const finish = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer) return
      if (event.type === 'pointerup') move(event)
      cleanup()
      if (event.type === 'pointerup' && proposed && initial === options.current() && options.save(proposed)) select(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    cancelDrag.current = cleanup
    return true
  }

  return {
    begin, preview,
    cancel() {
      const active = !!cancelDrag.current
      cancelDrag.current?.()
      select(null)
      return active
    },
    selected: (pieces: readonly PlacedDetail[]) => selected && pieces.find(piece => samePiece(piece, selected)),
    remove(piece: PlacedDetail | null | undefined, map: RoomPlacement, save: (next: RoomPlacement) => boolean) {
      if (!piece || !save(editDetail(map, piece))) return false
      select(null)
      return true
    }
  }
}

export function RoomTileDetailPopup({ box, bounds, remove, shortcuts }: {
  box: StageBox; bounds: StageBounds; remove: () => void; shortcuts: (event: KeyboardEvent<HTMLElement>) => void
}) {
  return <RoomPopup box={box} bounds={bounds} label="지형 장식" onKeyDown={shortcuts}>
    <Button onClick={remove}>장식 빼기</Button>
  </RoomPopup>
}
