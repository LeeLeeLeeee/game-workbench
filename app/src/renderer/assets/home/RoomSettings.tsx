import { useState } from 'react'
import { MAP_ASSET_FIELDS, isRoomSize, mapAssetChoices, mapSizeProblem, wallView, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { MapAssetCards } from '../maker/MapAssetCards'
import { MapGuide } from '../maker/MapSetup'
import { RoomSizeGrid } from '../maker/RoomSizeGrid'

export function RoomSettings({ map, update, mapAssets }: { map: MapSettings; update: (map: MapSettings) => void; mapAssets: MapAssets }) {
  const choices = mapAssetChoices(mapAssets, map)
  const [pulled, setPulled] = useState<MapSettings['size'] | null>(null)
  const size = pulled ?? map.size
  const sizeProblem = isRoomSize(size) ? mapSizeProblem(map) : '8–128칸 필요'
  return <section className="na-field" aria-label="맵 구성">
    <RoomSizeGrid size={size} onSize={(next, held) => { setPulled(held ? next : null); if (!held) update({ ...map, size: next }) }} />
    <span className="caption" style={{ minHeight: '1lh' }}>{sizeProblem}</span>
    <div role="group" aria-label="쓸 재료">{MAP_ASSET_FIELDS.map(({ key, label }) => {
      const selected = map[key] ?? []
      const available = choices[key]
      if (key === 'wallSets' && !wallView(map.view) && !selected.length) return null
      return <div className="na-field" role="group" aria-label={`쓸 ${label}`} key={key}>
        <span className="na-label">쓸 {label}</span>
        <MapAssetCards choices={available} selected={selected} onChange={(names) => update({ ...map, [key]: names })} />
        {available.length === 0 && <span className="caption">고를 에셋 없음</span>}
      </div>
    })}</div>
    {(choices.tilesets.some((asset) => asset.pending) || choices.wallSets.some((asset) => asset.pending)) &&
      <p className="caption">배치 초안을 확정하려면 먼저 재료를 확정하세요.</p>}
    <div className="mk-map-guide"><MapGuide settings={{ ...map, size }} /></div>
  </section>
}
