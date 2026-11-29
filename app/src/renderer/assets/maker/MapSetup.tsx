import { useEffect, useId, useRef, useState } from 'react'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { MAP_ASSET_FIELDS, isMapSettings, mapAssetChoices, mapCanvas, mapCellPosition, mapSizeProblem, mapTileHeight, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { changedFields, settleKept, type KeptSetup, type SetupProps } from './ItemSetup'

export function MapGuide({ settings }: { settings: MapSettings }) {
  const safe = { ...settings, size: settings.size.map((n) => Math.min(128, Math.max(8, n))) as [number, number] }
  const [w, h] = mapCanvas(safe)
  const th = mapTileHeight(safe), tw = safe.tileSize
  return <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="맵 칸 구성">
    {Array.from({ length: safe.size[1] }, (_, y) => Array.from({ length: safe.size[0] }, (_, x) => {
      const [px, py] = mapCellPosition(safe, x, y)
      return <path key={`${x},${y}`} d={safe.view === 'quarter' ? `M${px + tw / 2} ${py}l${tw / 2} ${th / 2}l${-tw / 2} ${th / 2}l${-tw / 2} ${-th / 2}z` : `M${px} ${py}h${tw}v${th}h${-tw}z`} fill={(x + y) % 2 ? '#637d61' : '#738e6b'} stroke="#adc09c" strokeWidth={0.5} />
    }))}
  </svg>
}

export function MapSetup({ gameId, view, onSaved, onNext, saving, kept }: SetupProps<'map'>) {
  const restored = kept.current?.kind === 'map' ? kept.current : null
  const [settings, setSettings] = useState<MapSettings>({ ...view.spec.map, ...restored?.changes })
  const [assets, setAssets] = useState<MapAssets>({ tilesets: [], props: [] })
  const [loaded, setLoaded] = useState(false)
  const [problems, setProblems] = useState<string[]>(restored?.problems ?? [])
  const saved = useRef(!restored?.problems.length)
  const id = useId()
  useEffect(() => {
    let alive = true
    void window.wb.makerMapAssets(gameId).then((choices) => {
      if (!alive) return
      setAssets(choices)
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId])
  const update = (next: MapSettings): void => {
    setSettings(next)
    saved.current = false
    const edit: KeptSetup = { kind: 'map', changes: changedFields(next, view.spec.map), problems: [] }
    kept.current = edit
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'map', map: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      settleKept(kept, edit, result.ok ? null : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
      return result.ok
    }).catch((e: unknown) => { setProblems([errorText(e)]); settleKept(kept, edit, [errorText(e)]); return false })
  }
  const available = mapAssetChoices(assets, settings)
  const missing = MAP_ASSET_FIELDS.flatMap(({ key }) =>
    (settings[key] ?? []).filter((name) => !available[key].some((asset) => asset.name === name)))
  const message = mapSizeProblem(settings) ?? view.sendProblems.find((p) => p.field === 'map')?.message ?? (!isMapSettings(settings) ? '가로·세로 8–128칸으로 정하세요.' : loaded && missing.length ? `${missing.join(', ')}을 다시 완성한 뒤 다시 요청하세요.` : null)
  return <>
    <div className="mk-bar"><p role="status">맵 크기와 쓸 에셋을 정하세요.</p><Button variant="primary" disabled={!loaded || message !== null} onClick={() => {
      void saving.current.then(() => { if (saved.current) onNext() })
    }}>닫기</Button></div>
    <div className="mk-tileset-problems" role={message || problems.length ? 'alert' : undefined}>{message ?? problems.join(' · ')}</div>
    <section className="panel mk-map-setup" aria-label="맵 구성">
      <fieldset disabled={!loaded || view.locked} className="mk-fieldset">
        {(['가로', '세로'] as const).map((label, i) => <div className="mk-field" key={label}><label htmlFor={`${id}-size-${i}`}>{label} (칸)</label><input id={`${id}-size-${i}`} className="input" type="number" min={8} max={128} value={settings.size[i]} onChange={(e) => update({ ...settings, size: i === 0 ? [Number(e.target.value), settings.size[1]] : [settings.size[0], Number(e.target.value)] })} /></div>)}
        <p className="caption mk-map-wide">한 칸 {settings.tileSize}px · {CAMERA_VIEWS.find((v) => v.id === settings.view)?.label}{settings.view === 'quarter' ? ' · 마름모' : ''}</p>
        {MAP_ASSET_FIELDS.map(({ key, label }) => {
          const selected = settings[key] ?? []
          const choices = available[key]
          if (key === 'wallSets' && settings.view !== 'quarter' && !selected.length) return null
          return <div className="mk-field" key={key} role="group" aria-label={`쓸 ${label}`}><span>쓸 {label}</span>
            <div className="mk-map-assets">{[...new Set([...choices.map((asset) => asset.name), ...selected])].map((name) => {
              const asset = choices.find((entry) => entry.name === name)
              return <label className="mk-option" key={name}><input type="checkbox" checked={selected.includes(name)}
                onChange={(event) => update({ ...settings, [key]: event.target.checked ? [...selected, name] : selected.filter((entry) => entry !== name) })} />
                {name}{!asset ? ' · 찾을 수 없음' : 'pending' in asset && asset.pending ? ' · 확정 전' : ''}
              </label>
            })}</div>
            <span className="caption">{choices.length ? '같은 크기와 시점의 에셋입니다. 안 골라도 됩니다.' : '고를 에셋이 없습니다. 그대로 시작해도 됩니다.'}</span>
          </div>
        })}
        {(available.tilesets.some((asset) => asset.pending) || available.wallSets.some((asset) => asset.pending)) &&
          <p className="caption mk-map-wide">확정 전 재료로 맵을 시작할 수 있습니다. 배치 초안을 확정하려면 먼저 재료를 확정하세요.</p>}
      </fieldset>
      <div className="mk-map-guide"><MapGuide settings={settings} /><p className="caption">받는 것: 그림과 Godot용 배치 초안.<br />Godot에서 직접 배치하세요.</p></div>
    </section>
  </>
}
