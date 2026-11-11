import { useEffect, useId, useRef, useState } from 'react'
import { CAMERA_VIEWS, DEFAULT_TILE_SIZE } from '../../../shared/maker/kinds'
import { ASSET_NAME } from '../../../shared/maker/spec'
import { REF_COLORS } from '../../../shared/maker/stickFigure'
import { tilesetMaterialProblem, tilesetMaterialsReady, tilesetReference, tilesetSizeProblem, type FinishedMaterial, type TilesetMaterial, type TilesetSettings } from '../../../shared/maker/tileset'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import type { SetupProps } from './ItemSetup'

export function TilesetGuide({ settings }: { settings: TilesetSettings }) {
  const ref = tilesetReference({ ...settings, tileSize: 8 })
  const tones = ['flesh_near', 'weapon', 'bone_near'] as const
  return <svg viewBox={`0 0 ${ref.width} ${ref.height}`} role="img" aria-label="경계 견본" style={{ imageRendering: 'pixelated' }}>
    {tones.map((tone) => <path key={tone} fill={REF_COLORS[tone]} d={ref.pixels.filter((p) => p.tone === tone).map((p) => `M${p.x} ${p.y}h1v1h-1z`).join('')} />)}
  </svg>
}

export function TilesetSetup({ gameId, view, onCreated, onSaved, onNext, saving }: SetupProps<'tileset'>) {
  const [name, setName] = useState(view?.char ?? '')
  const [settings, setSettings] = useState<TilesetSettings>(view?.spec.tileset ?? { tileSize: DEFAULT_TILE_SIZE, view: 'side', layout: 16, upper: { source: 'words', description: '' }, lower: { source: 'words', description: '' } })
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const [loaded, setLoaded] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const saved = useRef(true)
  const id = useId()
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerGameSettings(gameId), window.wb.makerMaterials(gameId)]).then(([game, finished]) => {
      if (!alive) return
      if (view === null) setSettings((s) => ({ ...s, tileSize: game.tileSize ?? DEFAULT_TILE_SIZE, view: game.view }))
      setMaterials(finished)
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, view === null])
  const update = (next: TilesetSettings): void => {
    setSettings(next)
    if (view === null) return
    saved.current = false
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'tileset', tileset: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
    }).catch((e: unknown) => setProblems([errorText(e)]))
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerCreate(gameId, name, { kind: 'tileset', tileset: settings })
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) onCreated(name)
    } catch (e) { setProblems([errorText(e)]) } finally { setBusy(false) }
  }
  const available = materials.filter((m) => m.tileSize === settings.tileSize)
  const missing = [settings.upper, settings.lower].find((m) => m.source === 'asset' && !available.some((finished) => finished.name === m.name))
  const problem = tilesetSizeProblem(settings) ?? tilesetMaterialProblem(settings) ?? (loaded && missing?.source === 'asset' ? `${missing.name} 재질이 다시 제작 중이거나 삭제되었습니다. 완성한 재질을 다시 고르거나 말로 설명으로 바꿔 주세요.` : null)
  const field = (key: 'upper' | 'lower', label: string) => {
    const current = settings[key]
    const set = (value: TilesetMaterial) => update({ ...settings, [key]: value })
    return <div className="mk-field" key={key}>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <select id={`${id}-${key}`} className="input" value={current.source === 'asset' ? current.name : ''} onChange={(e) => set(e.target.value ? { source: 'asset', name: e.target.value } : { source: 'words', description: '' })}>
        <option value="">말로 설명</option>{available.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
        {current.source === 'asset' && !available.some((m) => m.name === current.name) && <option value={current.name}>{current.name} · 찾을 수 없음</option>}
      </select>
      {current.source === 'words' ? <><label htmlFor={`${id}-${key}-words`}>{label} 설명</label><input id={`${id}-${key}-words`} className="input" maxLength={200} value={current.description} placeholder={key === 'upper' ? '예: 작은 잎이 빽빽한 초록 풀' : '예: 따뜻한 갈색 흙'} onChange={(e) => set({ source: 'words', description: e.target.value })} /></> : available.some((m) => m.name === current.name) && <img className="mk-tileset-material" src={available.find((m) => m.name === current.name)?.image} alt={`${label} 첫 타일`} />}
    </div>
  }
  return <>
    <div className="mk-bar"><p role="status">두 재질과 경계 구성을 정하세요.</p><Button variant="primary" disabled={!loaded || busy || problem !== null || !ASSET_NAME.test(name) || !tilesetMaterialsReady(settings)} onClick={() => {
      if (view === null) { void create(); return }
      void saving.current.then(() => { if (saved.current) onNext() })
    }}>{view === null ? '이 구성으로 시작' : '기준 정하기'}<Icon name="chevronRight" /></Button></div>
    <div className="mk-tileset-problems" role={problem || problems.length ? 'alert' : undefined}>{problem ?? problems.join(' · ')}</div>
    <section className="panel mk-tileset-setup" aria-label="타일셋 구성">
      <fieldset disabled={!loaded || view?.locked || busy} className="mk-fieldset">
        <div className="mk-field"><label htmlFor={`${id}-name`}>이름</label><input id={`${id}-name`} className="input mono" value={name} disabled={view !== null} autoComplete="off" spellCheck={false} placeholder="grass_dirt" onChange={(e) => setName(e.target.value)} /><span className="caption">영어 소문자·숫자·밑줄로 2–32자</span></div>
        <div className="mk-field"><label htmlFor={`${id}-tile`}>한 칸 크기 (px)</label><input id={`${id}-tile`} className="input" type="number" value={settings.tileSize} readOnly /><span className="caption">게임에서 정한 크기 · {CAMERA_VIEWS.find((v) => v.id === settings.view)?.label}{settings.view === 'quarter' ? ' · 마름모' : settings.view === 'side' ? ' · 지면과 그 경계' : ''}</span></div>
        <div className="mk-field mk-tileset-wide" role="radiogroup" aria-label="경계 구성"><span>경계 구성</span><div className="mk-options">{([16, 47] as const).map((layout) => <label key={layout} className="mk-option"><input type="radio" name={`${id}-layout`} checked={settings.layout === layout} onChange={() => update({ ...settings, layout })} />{layout}장</label>)}</div><span className="caption">16장은 반 칸 옮긴 별도 레이어용, 47장은 Godot에서 칸마다 칠하기용입니다.</span></div>
        {field('upper', '위 재질')}{field('lower', '아래 재질')}
        <p className="caption mk-tileset-wide">마무리한 같은 크기의 재질을 고르거나 말로 설명하세요.</p>
      </fieldset>
      <div className="mk-tileset-guide"><TilesetGuide settings={settings} /><p className="caption">아래 재질 위에 섬을 그려 모든 경계를 만듭니다.</p></div>
    </section>
  </>
}
