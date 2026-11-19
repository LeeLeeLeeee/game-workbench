import { useEffect, useId, useRef, useState } from 'react'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { isMapSettings, mapCanvas, mapCellPosition, mapSizeProblem, mapTileHeight, type MapAssets, type MapSettings } from '../../../shared/maker/map'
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
    void Promise.all([window.wb.makerGameSettings(gameId), window.wb.makerMapAssets(gameId)]).then(([game, finished]) => {
      if (!alive) return
      setAssets(finished)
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
  const available = {
    tilesets: assets.tilesets.filter((a) => a.settings.tileSize === settings.tileSize && a.settings.view === settings.view),
    props: assets.props.filter((a) => a.tileSize === settings.tileSize && a.view === settings.view)
  }
  const missing = (['tilesets', 'props'] as const).flatMap((key) => settings[key].filter((n) => !available[key].some((a) => a.name === n)))
  const message = mapSizeProblem(settings) ?? view.sendProblems.find((p) => p.field === 'map')?.message ?? (!isMapSettings(settings) ? '가로·세로 8–128칸으로 정하세요.' : loaded && missing.length ? `${missing.join(', ')}을 다시 완성한 뒤 다시 요청하세요.` : null)
  return <>
    <div className="mk-bar"><p role="status">맵 크기와 쓸 에셋을 정하세요.</p><Button variant="primary" disabled={!loaded || message !== null} onClick={() => {
      void saving.current.then(() => { if (saved.current) onNext() })
    }}>닫기</Button></div>
    <div className="mk-tileset-problems" role={message || problems.length ? 'alert' : undefined}>{message ?? problems.join(' · ')}</div>
    <section className="panel mk-map-setup" aria-label="맵 구성">
      <fieldset disabled={!loaded || view.locked} className="mk-fieldset">
        <div className="mk-field mk-map-wide"><label htmlFor={`${id}-name`}>이름</label><input id={`${id}-name`} className="input mono" value={view.char} disabled autoComplete="off" spellCheck={false} placeholder="forest_village" /><span className="caption">영어 소문자·숫자·밑줄로 2–32자</span></div>
        {(['가로', '세로'] as const).map((label, i) => <div className="mk-field" key={label}><label htmlFor={`${id}-size-${i}`}>{label} (칸)</label><input id={`${id}-size-${i}`} className="input" type="number" min={8} max={128} value={settings.size[i]} onChange={(e) => update({ ...settings, size: i === 0 ? [Number(e.target.value), settings.size[1]] : [settings.size[0], Number(e.target.value)] })} /></div>)}
        <p className="caption mk-map-wide">한 칸 {settings.tileSize}px · {CAMERA_VIEWS.find((v) => v.id === settings.view)?.label}{settings.view === 'quarter' ? ' · 마름모' : ''}</p>
        {(['tilesets', 'props'] as const).map((key) => <div className="mk-field" key={key} role="group" aria-label={key === 'tilesets' ? '사용할 타일셋' : '사용할 프롭'}><span>{key === 'tilesets' ? '사용할 타일셋' : '사용할 프롭'}</span>
          <div className="mk-map-assets">{[...available[key].map((a) => a.name), ...settings[key].filter((n) => !available[key].some((a) => a.name === n))].map((asset) => <label className="mk-option" key={asset}><input type="checkbox" checked={settings[key].includes(asset)} onChange={(e) => update({ ...settings, [key]: e.target.checked ? [...settings[key], asset] : settings[key].filter((n) => n !== asset) })} />{asset}{!available[key].some((a) => a.name === asset) && ' · 찾을 수 없음'}</label>)}</div>
          <span className="caption">{available[key].length ? '같은 크기와 시점으로 완성한 에셋입니다. 안 골라도 됩니다.' : '고를 에셋이 없습니다. 그대로 시작해도 됩니다.'}</span>
        </div>)}
        <div className="mk-field mk-map-wide"><label htmlFor={`${id}-description`}>맵 설명</label><textarea id={`${id}-description`} className="input" rows={2} maxLength={2000} value={settings.description} placeholder="예: 숲 가운데 작은 마을. 흙길이 광장으로 모이고 북쪽에 연못이 있습니다." onChange={(e) => update({ ...settings, description: e.target.value })} /></div>
      </fieldset>
      <div className="mk-map-guide"><MapGuide settings={settings} /><p className="caption">받는 것: 그림과 Godot용 배치 초안.<br />Godot에서 직접 배치하세요.</p></div>
    </section>
  </>
}
