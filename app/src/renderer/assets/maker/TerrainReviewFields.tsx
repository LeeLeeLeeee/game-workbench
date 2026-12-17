import { useEffect, useId, useState } from 'react'
import { MAP_TERRAIN_LABEL_MAX, mapAssetChoices, mapTerrainLabel, mapTerrainName, trimMapTerrainLabel, type MapAssets, type MapPass, type MapSettings, type MapTerrain, type TerrainReviewSettings } from '../../../shared/maker/map'
import { Button } from '../../ui'

const passLabels = { walk: '걸음', block: '막힘', platform: '발판', hazard: '위험' } as const

export function TerrainReviewFields({ gameId, map, terrains, selected, draft, disabled, onChange, onReclassify }: {
  gameId: string; map: MapSettings; terrains: MapTerrain[]; selected: string
  draft: TerrainReviewSettings; disabled: boolean; onChange: (draft: TerrainReviewSettings) => void
  onReclassify?: (tileset: string) => void
}) {
  const [assets, setAssets] = useState<MapAssets | null>(null)
  // W60d: the room's own tileset, linked when the colour table opened, starts chosen.
  const [kit, setKit] = useState(() => (draft.links.find(({ name }) => map.tilesets.includes(name)) ?? draft.links[0])?.name ?? '')
  /** A linked tileset shows one line until 「연결 바꾸기」 opens its pickers. */
  const [changing, setChanging] = useState(false)
  const materialProblem = useId()
  useEffect(() => {
    let active = true
    void window.wb.makerMapAssets(gameId).then((loaded) => {
      if (active) setAssets(loaded)
    }, () => { if (active) setAssets(null) })
    return () => { active = false }
  }, [gameId])
  const index = terrains.findIndex(({ id }) => id === selected)
  const entry = terrains[index]
  const label = mapTerrainName(entry, index)
  const pass = entry.pass ?? 'walk'
  const material = entry.material ?? ''
  const materials = (assets?.materials ?? []).filter(({ tileSize }) => tileSize === map.tileSize)
  const unavailableMaterial = material && assets !== null && !materials.some(({ name }) => name === material)
  const passes: MapPass[] = map.view === 'side' ? ['walk', 'block', 'platform'] : ['walk', 'block']
  const saveStyle = (nextLabel: string, nextPass: MapPass, nextMaterial = material) =>
    onChange({ ...draft, styles: [...draft.styles.filter(({ id }) => id !== selected),
      { id: selected, label: nextLabel, pass: nextPass, ...(nextMaterial ? { material: nextMaterial } : {}) }] })
  const kits = assets ? mapAssetChoices(assets, map).tilesets.filter((asset) => !asset.pending) : []
  const tile = kits.find(({ name }) => name === kit)
  const link = draft.links.find(({ name }) => name === kit)
  const allowEmpty = link?.lower === null || tile?.lowerEmpty
  const options = terrains.map((terrain, i) => <option key={terrain.id} value={terrain.id}>{mapTerrainName(terrain, i)}</option>)
  const terrainName = (id: string | null): string => {
    if (id === null) return '빈 곳'
    const i = terrains.findIndex((terrain) => terrain.id === id)
    return i < 0 ? '없는 지형' : mapTerrainName(terrains[i], i)
  }
  return <>
    <div className="mk-map-tools">
      <label>지형 이름 <input key={JSON.stringify([selected, label])} className="input" defaultValue={label}
        maxLength={MAP_TERRAIN_LABEL_MAX} disabled={disabled} onBlur={(event) => {
          const input = event.currentTarget
          const value = trimMapTerrainLabel(input.value)
          input.value = mapTerrainLabel(value) ? value : label
          if (input.value !== label) saveStyle(input.value, pass)
        }} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} /></label>
      <label>통행 <select className="input" disabled={disabled} value={pass} onChange={(event) => {
        const next = passes.find((value) => value === event.currentTarget.value)
        if (next) saveStyle(label, next)
      }}>{passes.map((value) => <option key={value} value={value}>{passLabels[value]}</option>)}</select></label>
      {materials.length > 0 && <label>등록 재질 <select className="input" disabled={disabled} value={unavailableMaterial ? '' : material}
        onChange={(event) => saveStyle(label, pass, event.currentTarget.value)}>
        <option value="">미연결</option>
        {materials.map(({ name, displayName }) => <option key={name} value={name}>{displayName}</option>)}
      </select></label>}
      {unavailableMaterial && <div>
        <span id={materialProblem} className="caption">연결된 재질 없음</span>{' '}
        <Button type="button" aria-describedby={materialProblem} disabled={disabled} onClick={() => saveStyle(label, pass, '')}>연결 해제</Button>
      </div>}
    </div>
    {kits.length > 0 && <>
      <div className="mk-map-tools">
        <label>등록 타일셋 <select className="input" disabled={disabled} value={kit} onChange={(event) => { setKit(event.currentTarget.value); setChanging(false) }}>
          <option value="">고르기</option>
          {kits.map(({ name, displayName }) => <option key={name} value={name}>{displayName}{draft.links.some((entry) => entry.name === name) ? ' · 연결됨' : ''}</option>)}
        </select></label>
        {onReclassify && <Button disabled={disabled || !tile} onClick={() => onReclassify(kit)}>타일셋 두 재질로 다시 나누기</Button>}
      </div>
      {tile && link && !changing && <div className="mk-map-tools">
        <p className="caption" role="status">{tile.displayName} 연결됨 · {map.view === 'side' ? '땅' : '위 지형'} {terrainName(link.upper)} · {map.view === 'side' ? '하늘' : '아래 지형'} {terrainName(link.lower)}</p>
        <Button type="button" disabled={disabled} onClick={() => setChanging(true)}>연결 바꾸기</Button>
      </div>}
      {tile && (terrains.length > 1 || allowEmpty) && (!link || changing) && <form className="mk-map-tools" key={JSON.stringify([kit, link])} onSubmit={(event) => {
        event.preventDefault()
        setChanging(false)
        const fields = new FormData(event.currentTarget)
        const upper = fields.get('upper'), value = fields.get('lower')
        const lower = value === '' && allowEmpty ? null : value
        if (typeof upper !== 'string' || (lower !== null && typeof lower !== 'string') || upper === lower) return
        onChange({ ...draft, links: [...draft.links.filter(({ name }) => name !== kit), { name: kit, upper, lower }] })
      }}>
        <label>{map.view === 'side' ? '땅' : '위 지형'} ({tile.upperName}) <select name="upper" className="input" disabled={disabled}
          defaultValue={link?.upper ?? terrains.find(({ id }) => id === tile.terrains?.[0]?.id)?.id ?? selected}>{options}</select></label>
        <label>{map.view === 'side' ? '하늘(빈 곳)' : '아래 지형'} ({tile.lowerName}) <select name="lower" className="input" disabled={disabled}
          defaultValue={(link ? link.lower ?? '' : undefined) ?? terrains.find(({ id }) => id === tile.terrains?.[1]?.id)?.id ?? (allowEmpty ? '' : terrains.find(({ id }) => id !== selected)?.id)}>
          {allowEmpty && <option value="">빈 곳</option>}{options}</select></label>
        <Button type="submit" disabled={disabled}>{link ? '연결 저장' : '연결'}</Button>
        {link && <Button type="button" disabled={disabled} onClick={() => { setChanging(false); onChange({ ...draft, links: draft.links.filter(({ name }) => name !== kit) }) }}>연결 해제</Button>}
      </form>}
    </>}
  </>
}
