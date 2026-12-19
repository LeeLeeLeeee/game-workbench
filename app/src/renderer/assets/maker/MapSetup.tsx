import { mapCanvas, mapCellPosition, mapTileHeight, type MapSettings } from '../../../shared/maker/map'

export function MapGuide({ settings }: { settings: MapSettings }) {
  const safe = { ...settings, size: settings.size.map((n) => Math.min(128, Math.max(8, n))) as [number, number] }
  const [w, h] = mapCanvas(safe)
  const th = mapTileHeight(safe), tw = safe.tileSize
  return <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="방 칸 구성">
    {Array.from({ length: safe.size[1] }, (_, y) => Array.from({ length: safe.size[0] }, (_, x) => {
      const [px, py] = mapCellPosition(safe, x, y)
      return <path key={`${x},${y}`} d={safe.view === 'quarter' ? `M${px + tw / 2} ${py}l${tw / 2} ${th / 2}l${-tw / 2} ${th / 2}l${-tw / 2} ${-th / 2}z` : `M${px} ${py}h${tw}v${th}h${-tw}z`} fill={(x + y) % 2 ? '#637d61' : '#738e6b'} stroke="#adc09c" strokeWidth={0.5} />
    }))}
  </svg>
}
