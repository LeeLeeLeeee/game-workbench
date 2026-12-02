import { tileDimensions, tilesetMasks, type TilesetInspection, type TilesetSettings } from '../../../shared/maker/tileset'
import rules from '../../../shared/maker/tilesetRules.json'

type Spans = TilesetInspection['maskFailures'][number]['spans']

export function TileMaskGuide({ settings, tile, spans, showRegions = true }: { settings: TilesetSettings; tile: number; spans?: Spans; showRegions?: boolean }) {
  const [w, h] = tileDimensions(settings)
  const position = (u: number, v: number) => settings.view === 'quarter'
    ? `${(0.5 + (u - v) / 2) * w},${(u + v) * h / 2}` : `${u * w},${v * h}`
  const mask = tile < 0 ? null : tilesetMasks(settings.layout)[tile]
  const stops = [0, 0.25, 0.75, 1]
  const lower = showRegions && stops.slice(0, -1).flatMap((v, y) => stops.slice(0, -1).flatMap((u, x) => {
    const bit = rules.neighbors.find(({ dx, dy }) => dx === x - 1 && dy === y - 1)?.bit
    if (mask !== null && (x === 1 && y === 1 || bit && mask & bit)) return []
    return [<polygon key={`${x},${y}`} points={[position(u, v), position(stops[x + 1], v), position(stops[x + 1], stops[y + 1]), position(u, stops[y + 1])].join(' ')} />]
  }))
  const failure = spans?.map(([y, x1, x2]) => `M${x1} ${y}h${x2 - x1}v1H${x1}Z`).join('')
  return <g className="mk-tile-mask-guide" aria-hidden="true" pointerEvents="none">
    <g className="mk-tile-mask-lower">{lower}</g>
    {failure && <path className="mk-tile-mask-failure" d={failure} />}
    {showRegions && [0.25, 0.75].map((at) => <g key={at}>
      <polyline points={`${position(at, 0)} ${position(at, 1)}`} vectorEffect="non-scaling-stroke" />
      <polyline points={`${position(0, at)} ${position(1, at)}`} vectorEffect="non-scaling-stroke" />
    </g>)}
  </g>
}

export const MASK_GUIDE_LEGEND = '가는 선은 바깥 25% 기준 · 파랑은 아래 재질이 들어갈 구역 · 분홍은 재질이 맞지 않은 픽셀'
