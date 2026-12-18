import { useId } from 'react'
import { MAP_ASSET_FIELDS, isRoomSize, mapAssetChoices, mapSizeProblem, wallView, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { MapAssetCards } from '../maker/MapAssetCards'
import { MapGuide } from '../maker/MapSetup'

export function RoomSettings({ map, update, mapAssets }: { map: MapSettings; update: (map: MapSettings) => void; mapAssets: MapAssets }) {
  const sizeId = useId()
  const choices = mapAssetChoices(mapAssets, map)
  const widthInvalid = !isRoomSize([map.size[0], 8])
  const heightInvalid = !isRoomSize([8, map.size[1]])
  const sizeProblem = widthInvalid || heightInvalid ? '8–128칸 필요' : mapSizeProblem(map)
  return <section className="na-field" aria-label="맵 구성">
    <div className="na-row">
      <label className="na-field"><span className="na-label">가로 칸</span><input className="input" aria-invalid={widthInvalid} aria-describedby={sizeId} type="number" min={8} max={128} value={map.size[0]} onChange={(e) => update({ ...map, size: [Number(e.target.value), map.size[1]] })} /></label>
      <label className="na-field"><span className="na-label">세로 칸</span><input className="input" aria-invalid={heightInvalid} aria-describedby={sizeId} type="number" min={8} max={128} value={map.size[1]} onChange={(e) => update({ ...map, size: [map.size[0], Number(e.target.value)] })} /></label>
    </div>
    <span id={sizeId} className="caption" style={{ minHeight: '1lh' }}>{sizeProblem}</span>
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
    <div className="mk-map-guide"><MapGuide settings={map} /></div>
  </section>
}
