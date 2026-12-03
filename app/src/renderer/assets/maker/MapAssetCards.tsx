import type { MapAssets } from '../../../shared/maker/map'

type Choice = MapAssets['tilesets'][number] | NonNullable<MapAssets['wallSets']>[number] | MapAssets['props'][number]

export function MapAssetCards({ choices, selected, onChange }: {
  choices: readonly Choice[]; selected: readonly string[]; onChange: (selected: string[]) => void
}) {
  return <div className="mk-map-assets">{[...new Set([...choices.map((asset) => asset.name), ...selected])].map((name) => {
    const asset = choices.find((entry) => entry.name === name)
    const label = asset?.displayName ?? name
    const detail = asset && ('upperName' in asset ? `위 ${asset.upperName} · 아래 ${asset.lowerName}` :
      'footprint' in asset ? `${asset.footprint.join('×')}칸` : '')
    const pending = asset && 'pending' in asset && asset.pending
    const details = [asset?.description && detail, pending && '확정 전'].filter(Boolean).join(' · ')
    return <label className="mk-map-asset" key={name}>
      <input type="checkbox" aria-label={label} checked={selected.includes(name)} onChange={(event) =>
        onChange(event.target.checked ? [...selected, name] : selected.filter((entry) => entry !== name))} />
      {asset?.image && <img src={asset.image} alt="" />}
      <span className="mk-map-asset-text">
        <strong title={label}>{label}</strong>
        <span className="caption" title={asset?.description}>{asset?.description || detail || '찾을 수 없음 · 선택을 해제하세요'}</span>
        {details && <span className="caption" title={details}>{details}</span>}
      </span>
    </label>
  })}</div>
}
