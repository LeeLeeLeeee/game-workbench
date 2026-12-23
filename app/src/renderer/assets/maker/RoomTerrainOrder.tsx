import { useLayoutEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react'
import { mapTerrainName } from '../../../shared/maker/map'
import type { RoomPlacement } from '../../../shared/maker/room'
import { moveTerrainInOrder } from '../../../shared/maker/terrainOrder'
import { Button } from '../../ui'

/** The terrains as layers, top first, moved by dragging or the arrow keys. Without layers, only the terrains that move are listed. */
export function RoomTerrainOrder({ map, motionTerrains, disabled, latest, edit, remember, onLayersOff, children }: {
  map: RoomPlacement; motionTerrains: ReadonlySet<string | null>; disabled: boolean
  latest: RefObject<RoomPlacement>; edit: (next: RoomPlacement, confirm: boolean, onAccept: () => void) => boolean; remember: () => void
  onLayersOff: () => void
  /** What the layers could not draw, under the list. */
  children: ReactNode
}) {
  // W84 층 순서 끌기: the terrain being dragged and the row and side it would land on. Nothing moves until it lands.
  const [layerDrag, setLayerDrag] = useState<{ id: string; over: string | null; above: boolean } | null>(null)
  const layerFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    // Reordering rows moves the moved handle in the page and drops its focus: give it back for the next arrow key.
    const id = layerFocus.current
    layerFocus.current = null
    if (id) [...document.querySelectorAll<HTMLElement>('.room-order-handle[data-layer]')].find((node) => node.dataset.layer === id)?.focus()
  }, [map.terrainOrder])
  const order = map.terrainOrder
  const hiddenCount = map.terrains.filter(({ draw }) => draw === false).length
  const terrainRow = (entry: RoomPlacement['terrains'][number], i: number) => {
    const moving = motionTerrains.has(entry.id)
    return <>
      <span className="room-swatch" style={{ backgroundColor: entry.color }} />
      <span className="room-terrain-name" title={mapTerrainName(entry, i)}>{mapTerrainName(entry, i)}</span>
      {moving && <div className="room-terrain-motion">
        <span className="room-tool-hint">움직임 있음</span>
        {entry.material && <>
          <p className="room-tool-hint">반복 재질 · 물결 없음</p>
          <p className="room-tool-hint">끊으면 칸 {map.terrain.reduce((count, row) => count + row.filter(id => id === entry.id).length, 0)}개를 타일셋으로 다시 그림</p>
          <Button variant="text" disabled={disabled} onClick={() => {
            const current = latest.current
            edit({ ...current, terrains: current.terrains.map((item) => {
              if (item.id !== entry.id) return item
              const { material: _material, ...terrain } = item
              return terrain
            }) }, false, remember)
          }}>재질 연결 끊기</Button>
        </>}
      </div>}
    </>
  }
  if (order) {
    const index = new Map(map.terrains.map(({ id }, i) => [id, i]))
    const pointerAbove = (event: DragEvent<HTMLElement>) => {
      const box = event.currentTarget.getBoundingClientRect()
      return event.clientY < box.top + box.height / 2
    }
    // `to` is the place in the bottom → top order once the dragged terrain is taken out.
    const dropAt = (id: string, over: string, above: boolean) => {
      const at = order.filter((entry) => entry !== id).indexOf(over)
      return at === -1 ? null : at + (above ? 1 : 0)
    }
    const moveLayer = (id: string, to: number) => {
      const current = latest.current
      if (!current.terrainOrder) return
      const next = moveTerrainInOrder(current.terrainOrder, current.terrains, id, to)
      if (next.every((entry, k) => entry === current.terrainOrder?.[k])) return
      layerFocus.current = id
      edit({ ...current, terrainOrder: next }, false, remember)
    }
    return <>
      <div className="room-order-head">
        <span className="room-tool-hint">층으로 겹쳐 그리는 중</span>
        <Button variant="text" disabled={disabled} onClick={onLayersOff}>층 끄기</Button>
      </div>
      <p className="room-order-end" aria-hidden>위층</p>
      <div className="room-order-list" role="list" aria-label="층 순서 · 위가 위층">
        {[...order].reverse().map((id) => {
          const i = index.get(id)
          if (i === undefined) return null
          const entry = map.terrains[i]
          const name = mapTerrainName(entry, i)
          const fixed = order.indexOf(id) < hiddenCount
          const drop = layerDrag?.over === id ? layerDrag.above ? 'above' : 'below' : undefined
          return <div role="listitem" aria-label={name} key={id} className="room-terrain room-terrain-order" data-drop={drop}
            onDragOver={(event) => {
              if (!layerDrag) return
              const above = pointerAbove(event)
              const to = layerDrag.id === id ? null : dropAt(layerDrag.id, id, above)
              if (to === null || to < hiddenCount) {
                if (layerDrag.over !== null) setLayerDrag({ ...layerDrag, over: null })
                return
              }
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              if (layerDrag.over !== id || layerDrag.above !== above) setLayerDrag({ ...layerDrag, over: id, above })
            }}
            onDragLeave={(event) => {
              if (layerDrag?.over === id && !event.currentTarget.contains(event.relatedTarget as Node | null)) setLayerDrag({ ...layerDrag, over: null })
            }}
            onDrop={(event) => {
              event.preventDefault()
              const to = layerDrag && layerDrag.id !== id ? dropAt(layerDrag.id, id, pointerAbove(event)) : null
              if (layerDrag && to !== null && to >= hiddenCount) moveLayer(layerDrag.id, to)
              setLayerDrag(null)
            }}>
            {fixed ? <span className="room-order-handle" aria-hidden /> : <button type="button" className="room-order-handle"
              data-layer={id} draggable={!disabled} disabled={disabled} aria-label={`${name} 층 옮기기 · 끌기 또는 위아래 화살표`}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', id)
                event.dataTransfer.effectAllowed = 'move'
                setLayerDrag({ id, over: null, above: false })
              }}
              onDragEnd={() => setLayerDrag(null)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                moveLayer(id, order.indexOf(id) + (event.key === 'ArrowUp' ? 1 : -1))
              }}>⠿</button>}
            {terrainRow(entry, i)}
            {fixed && <span className="room-order-end room-order-fixed">{map.view === 'side' ? '그리지 않음 · 맨 아래 고정' : '맨 아래 고정'}</span>}
          </div>
        })}
      </div>
      <p className="room-order-end" aria-hidden>아래층</p>
      {children}
    </>
  }
  // The cards under the room are the list; here only what moves is said.
  return <>{map.terrains.map((entry, i) => motionTerrains.has(entry.id) && <div className="room-terrain" key={entry.id}>{terrainRow(entry, i)}</div>)}</>
}
