import { useEffect, useId, useState } from 'react'
import { MAP_TERRAIN_LABEL_MAX, mapAssetChoices, mapTerrainLabel, mapTerrainName, trimMapTerrainLabel, type MapAssets, type MapPass, type MapSettings, type MapTerrain, type TerrainReviewSettings } from '../../../shared/maker/map'
import { Button } from '../../ui'
import { RoomPicks } from './RoomPicks'

const passLabels = { walk: '걸음', block: '막힘', platform: '발판', hazard: '위험' } as const

export function TerrainReviewFields({ gameId, map, terrains, selected, draft, disabled, onChange, onReclassify }: {
  gameId: string; map: MapSettings; terrains: MapTerrain[]; selected: string
  draft: TerrainReviewSettings; disabled: boolean; onChange: (draft: TerrainReviewSettings) => void
  onReclassify?: (tileset: string) => void
}) {
  const [assets, setAssets] = useState<MapAssets | null>(null)
  // The room's own tileset, linked when the colour table opened, starts chosen.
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
  const passes: MapPass[] = map.view === 'side' ? ['walk', 'block', 'platform', 'hazard'] : ['walk', 'block', 'hazard']
  const saveStyle = (nextLabel: string, nextPass: MapPass, nextMaterial = material) =>
    onChange({ ...draft, styles: [...draft.styles.filter(({ id }) => id !== selected),
      { id: selected, label: nextLabel, ...(nextPass === 'hazard' ? { pass: 'walk' as const, hazard: true as const } : { pass: nextPass }), ...(nextMaterial ? { material: nextMaterial } : {}) }] })
  const kits = assets ? mapAssetChoices(assets, map).tilesets.filter((asset) => !asset.pending) : []
  const tile = kits.find(({ name }) => name === kit)
  const link = draft.links.find(({ name }) => name === kit)
  const allowEmpty = link?.lower === null || tile?.lowerEmpty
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
      <div className="room-pick-line"><span>통행</span><RoomPicks label="통행" value={pass} disabled={disabled} picks={passes.map((value) => ({ value, label: passLabels[value] }))}
        onPick={(value) => { const next = passes.find((one) => one === value); if (next) saveStyle(label, next) }} /></div>
      {materials.length > 0 && <div className="room-pick-line"><span>등록 재질</span><RoomPicks label="등록 재질" value={unavailableMaterial ? '' : material} disabled={disabled}
        picks={[{ value: '', label: '미연결' }, ...materials.map(({ name, displayName, image }) => ({ value: name, label: displayName, src: image }))]} onPick={(name) => saveStyle(label, pass, name)} /></div>}
      {unavailableMaterial && <div>
        <span id={materialProblem} className="caption">연결된 재질 없음</span>{' '}
        <Button type="button" aria-describedby={materialProblem} disabled={disabled} onClick={() => saveStyle(label, pass, '')}>연결 해제</Button>
      </div>}
    </div>
    {kits.length > 0 && <>
      <div className="mk-map-tools">
        <div className="room-pick-line"><span>등록 타일셋</span><RoomPicks label="등록 타일셋" value={kit} disabled={disabled} onPick={(name) => { setKit(name); setChanging(false) }}
          picks={kits.map(({ name, displayName, image }) => ({ value: name, label: `${displayName}${draft.links.some((entry) => entry.name === name) ? ' · 연결됨' : ''}`, src: image }))} /></div>
        {onReclassify && <Button disabled={disabled || !tile} onClick={() => onReclassify(kit)}>타일셋 두 재질로 다시 나누기</Button>}
      </div>
      {tile && link && !changing && <div className="mk-map-tools">
        <p className="caption" role="status">{tile.displayName} 연결됨 · {map.view === 'side' ? '땅' : '위 지형'} {terrainName(link.upper)} · {map.view === 'side' ? '하늘' : '아래 지형'} {terrainName(link.lower)}</p>
        <Button type="button" disabled={disabled} onClick={() => setChanging(true)}>연결 바꾸기</Button>
      </div>}
      {tile && (terrains.length > 1 || allowEmpty) && (!link || changing) && <LinkPicks key={JSON.stringify([kit, link])} disabled={disabled} linked={!!link}
        terrains={terrains} allowEmpty={!!allowEmpty}
        names={[`${map.view === 'side' ? '땅' : '위 지형'} (${tile.upperName})`, `${map.view === 'side' ? '하늘(빈 곳)' : '아래 지형'} (${tile.lowerName})`]}
        initial={[link?.upper ?? terrains.find(({ id }) => id === tile.terrains?.[0]?.id)?.id ?? selected,
          (link ? link.lower ?? '' : undefined) ?? terrains.find(({ id }) => id === tile.terrains?.[1]?.id)?.id ?? (allowEmpty ? '' : terrains.find(({ id }) => id !== selected)?.id ?? '')]}
        onLink={(upper, lower) => { setChanging(false); onChange({ ...draft, links: [...draft.links.filter(({ name }) => name !== kit), { name: kit, upper, lower }] }) }}
        onUnlink={() => { setChanging(false); onChange({ ...draft, links: draft.links.filter(({ name }) => name !== kit) }) }} />}
    </>}
  </>
}

/** Which terrain of the room each side of the tileset draws. */
function LinkPicks({ terrains, names, initial, allowEmpty, linked, disabled, onLink, onUnlink }: {
  terrains: MapTerrain[]; names: [string, string]; initial: [string, string]; allowEmpty: boolean; linked: boolean; disabled: boolean
  onLink: (upper: string, lower: string | null) => void; onUnlink: () => void
}) {
  const [[upper, lower], setSides] = useState(initial)
  const picks = terrains.map((terrain, index) => ({ value: terrain.id, label: mapTerrainName(terrain, index), color: terrain.color }))
  return <div className="mk-map-tools">
    <div className="room-pick-line"><span>{names[0]}</span><RoomPicks label={names[0]} value={upper} disabled={disabled} picks={picks} onPick={(id) => setSides([id, lower])} /></div>
    <div className="room-pick-line"><span>{names[1]}</span><RoomPicks label={names[1]} value={lower} disabled={disabled} picks={[...(allowEmpty ? [{ value: '', label: '빈 곳' }] : []), ...picks]} onPick={(id) => setSides([upper, id])} /></div>
    <Button disabled={disabled || upper === lower || (lower === '' && !allowEmpty)} onClick={() => onLink(upper, lower || null)}>{linked ? '연결 저장' : '연결'}</Button>
    {linked && <Button disabled={disabled} onClick={onUnlink}>연결 해제</Button>}
  </div>
}
