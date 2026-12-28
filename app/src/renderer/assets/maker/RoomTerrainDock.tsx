import { useMemo, useState, type ReactNode, type Ref } from 'react'
import { mapTerrainName, type MapPass, type MapSettings } from '../../../shared/maker/map'
import type { RoomPlacement, RoomSnapshot } from '../../../shared/maker/room'
import { renderRoomGround } from '../../../shared/maker/roomGround'
import { RoomThumb } from './RoomThumb'

const passNotes: Record<MapPass, string> = { walk: '다닐 수 있음', block: '막힘', platform: '발판', hazard: '구덩이' }

/** The floors to paint with, as they look in this room. */
export function RoomTerrainDock({ map, settings, sets, materials, tiles, picked, disabled, onPick, onAdd }: {
  map: RoomPlacement; settings: MapSettings; sets: Parameters<typeof renderRoomGround>[2]; materials: RoomSnapshot['materials']
  tiles: RoomSnapshot['tiles']; picked: string; disabled: boolean; onPick: (id: string) => void
  /** Makes the two floors of a tileset the room does not use yet. */
  onAdd: (tileset: string) => void
}) {
  const [allColors, setAllColors] = useState(false)
  const looks = useMemo(() => new Map(map.terrains.filter(({ draw }) => draw !== false).map(({ id }) => {
    const size: [number, number] = [3, 2]
    return [id, renderRoomGround({ ...settings, size }, { terrain: Array.from({ length: size[1] }, () => Array<string>(size[0]).fill(id)), terrains: map.terrains, seed: map.seed },
      sets, undefined, materials).image] as const
  })), [settings, map.terrains, map.seed, sets, materials])
  const fresh = useMemo(() => Object.entries(tiles).filter(([name]) => !map.tilesets.some((link) => link.name === name)).map(([name, tile]) => ({
    name, title: tile.displayName ?? name,
    image: renderRoomGround({ ...settings, size: [3, 2] }, { terrain: [['lower', 'lower', 'upper'], ['lower', 'upper', 'upper']], seed: 1,
      terrains: ['lower', 'upper'].map((id) => ({ id, name: id, color: '#555555' })) }, [{ ...tile, name, upper: 'upper', lower: 'lower' }]).image
  })), [tiles, map.tilesets, settings])
  const plain = (id: string, label?: string) => id.startsWith('color:') && !label && id !== picked && !map.tilesets.some(({ upper, lower }) => id === upper || id === lower)
  const colors = map.terrains.filter(({ id, label }) => plain(id, label)).length
  return <section className="room-palette" aria-label="칠할 것">
    <div className="room-palette-list">
      {map.terrains.map((entry, index) => {
        if (!allColors && plain(entry.id, entry.label)) return null
        const name = mapTerrainName(entry, index), look = looks.get(entry.id)
        return <button key={entry.id} type="button" className="room-palette-card" disabled={disabled} aria-label={name} title={name} aria-pressed={picked === entry.id} onClick={() => onPick(entry.id)}>
          {look ? <RoomThumb image={look} size={48} /> : <span className="room-thumb room-thumb-empty" aria-hidden="true">빈 곳</span>}
          <span className="room-palette-text"><strong>{name}</strong>
            <span>{entry.draw === false ? map.view === 'side' && (entry.pass ?? 'walk') === 'walk' ? '구덩이 · 그리지 않음' : '그리지 않음' : passNotes[entry.pass ?? 'walk']}</span></span>
        </button>
      })}
      {colors > 0 && <button type="button" className="room-palette-card" aria-expanded={allColors} onClick={() => setAllColors(!allColors)}>
        <span className="room-thumb room-thumb-empty" aria-hidden="true">색</span>
        <span className="room-palette-text"><strong>이름 없는 색 {colors}개</strong><span>{allColors ? '접기' : '펼치기'}</span></span>
      </button>}
      {fresh.length > 0 && <span className="room-dock-line">새 지형</span>}
      {fresh.map(({ name, title, image }) => <button key={name} type="button" className="room-palette-card" disabled={disabled} aria-label={`새 지형 · ${title}`} title={title} onClick={() => onAdd(name)}>
        <RoomThumb image={image} size={48} />
        <span className="room-palette-text"><strong>{title}</strong><span>새 지형으로 넣기</span></span>
      </button>)}
    </div>
  </section>
}

/** What the picked floor does, over the room. */
export function RoomTerrainBar({ entry, tileSize, onSlip, view, passes, disabled, detail, footing, label, onFill, onPass, onDraw, onDetail }: {
  tileSize: number; onSlip: (value: number, all: boolean) => void
  entry: RoomPlacement['terrains'][number]; view: RoomPlacement['view']; passes: readonly MapPass[]; disabled: boolean; detail: boolean
  /** Focused when the room has nothing to stand on yet. */
  footing?: Ref<HTMLButtonElement>; label: ReactNode
  onFill: () => void; onPass: (pass: MapPass) => void; onDraw: (draw: boolean) => void; onDetail: (open: boolean) => void
}) {
  const distance = (value: number) => (150 * (1 / 9 - 1 / 120) * value / 100 / tileSize).toFixed(2)
  return <section className="room-terrain-bar" aria-label="고른 지형">
    {label}
    <span className="room-seg" role="group" aria-label="지형의 통행">
      {passes.map((pass) => <button key={pass} ref={pass === 'block' ? footing : undefined} type="button" disabled={disabled} aria-pressed={(entry.pass ?? 'walk') === pass}
        onClick={() => onPass(pass)}>{passNotes[pass]}</button>)}
    </span>
    {view !== 'side' && <button type="button" className="btn btn-ghost" disabled={disabled} title="벽과 높이는 그대로 둡니다. 한 번에 되돌릴 수 있습니다." onClick={onFill}>바닥 전체 채우기</button>}
    {view === 'side' && <button type="button" className="btn btn-ghost" aria-pressed={entry.draw === false} disabled={disabled} title="게임 배경이 보임" onClick={() => onDraw(entry.draw === false)}>그리지 않음</button>}
    <button type="button" className="btn btn-ghost" aria-expanded={detail} onClick={() => onDetail(!detail)}>자세히</button>
    {view !== 'side' && (entry.pass ?? 'walk') === 'walk' && <div className="room-terrain-slip">
      <label>미끄러움 <input key={`${entry.id}:${entry.slip ?? 0}`} type="number" min={0} max={100} defaultValue={entry.slip ?? 0}
        disabled={disabled} onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') event.currentTarget.value = String(entry.slip ?? 0)
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
        }} onBlur={({ currentTarget }) => {
          const value = currentTarget.valueAsNumber
          currentTarget.value = String(entry.slip ?? 0)
          if (Number.isFinite(value)) onSlip(value, false)
        }} /></label>
      <button type="button" className="btn btn-ghost" disabled={disabled}
        onMouseDown={(event) => event.preventDefault() /* Keep the typed value unsaved, so one undo takes back the whole press. */}
        onClick={({ currentTarget }) => {
          const value = currentTarget.parentElement?.querySelector('input')?.valueAsNumber
          onSlip(value !== undefined && Number.isFinite(value) ? value : entry.slip ?? 0, true)
        }}>걸을 수 있는 지형 전체에 적용</button>
      <span>초당 150px에서 키를 놓으면 0 → 0칸 · 50 → {distance(50)}칸 · 100 → {distance(100)}칸 더 이동</span>
    </div>}
  </section>
}
