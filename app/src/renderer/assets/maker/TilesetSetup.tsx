import { useEffect, useId, useRef, useState } from 'react'
import { CAMERA_VIEWS } from '../../../shared/maker/kinds'
import { REF_COLORS } from '../../../shared/maker/stickFigure'
import { TILESET_LAYOUT_NOTES, TILESET_MATERIAL_LABELS, TILESET_SIDE_47_WARNING, limitTilesetMaterialDescription, tilesetMaterialDescriptionRemaining, tilesetMaterialProblem, tilesetMaterialsReady, tilesetReference, tilesetSizeProblem, type FinishedMaterial, type TilesetMaterial, type TilesetSettings } from '../../../shared/maker/tileset'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { changedFields, settleKept, type KeptSetup, type SetupProps } from './ItemSetup'

export function TilesetMaterialInput({ id, label, description, side, onChange }: {
  id: string; label?: string; description: string; side: 'upper' | 'lower'; onChange: (description: string) => void
}) {
  const [overflow, setOverflow] = useState(0)
  const [composingValue, setComposingValue] = useState<string | null>(null)
  const composition = useRef<{ value: string; start: number; end: number } | null>(null)
  const hintId = `${id}-hint`
  const commit = (input: HTMLInputElement, value: string, caret: number) => {
    const next = limitTilesetMaterialDescription(value, caret)
    if (input.value !== next.value || next.overflow > 0) {
      input.value = next.value
      input.setSelectionRange(next.caret, next.caret)
    }
    setOverflow(next.overflow)
    if (next.value !== description) onChange(next.value)
  }
  return <>
    <input id={id} aria-label={label} aria-describedby={hintId} className="input" value={composingValue ?? description}
      placeholder={side === 'upper' ? '예: 작은 잎이 빽빽한 초록 풀' : '예: 따뜻한 갈색 흙'}
      onCompositionStart={(event) => {
        const input = event.currentTarget
        const start = input.selectionStart ?? input.value.length
        composition.current = { value: input.value, start, end: input.selectionEnd ?? start }
        setComposingValue(input.value)
        setOverflow(0)
      }}
      onCompositionEnd={(event) => {
        const original = composition.current
        if (!original) return
        composition.current = null
        setComposingValue(null)
        // The IME can put its caret inside the composing text. Budget against the selection it replaced.
        const { value, start, end } = original
        const text = event.data
        commit(event.currentTarget, text ? value.slice(0, start) + text + value.slice(end) : value, start + text.length)
      }}
      onChange={(event) => {
        const input = event.currentTarget
        if (composition.current) {
          setComposingValue(input.value)
          return
        }
        commit(input, input.value, input.selectionEnd ?? input.value.length)
      }} />
    <span id={hintId} className="caption">
      {tilesetMaterialDescriptionRemaining(description)}자 남음
      <span role="status">{overflow > 0 && ` · 넘친 ${overflow}자는 입력되지 않았습니다.`}</span>
    </span>
  </>
}

export function TilesetGuide({ settings }: { settings: TilesetSettings }) {
  const ref = tilesetReference({ ...settings, tileSize: 8 })
  const tones = ['flesh_near', 'weapon', 'bone_near'] as const
  return <svg viewBox={`0 0 ${ref.width} ${ref.height}`} role="img" aria-label="경계 견본" style={{ imageRendering: 'pixelated' }}>
    {tones.map((tone) => <path key={tone} fill={REF_COLORS[tone]} d={ref.pixels.filter((p) => p.tone === tone).map((p) => `M${p.x} ${p.y}h1v1h-1z`).join('')} />)}
  </svg>
}

export function TilesetSetup({ gameId, view, onSaved, onNext, saving, kept }: SetupProps<'tileset'>) {
  const restored = kept.current?.kind === 'tileset' ? kept.current : null
  const [settings, setSettings] = useState<TilesetSettings>({ ...view.spec.tileset, ...restored?.changes })
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const [camera, setCamera] = useState(settings.view)
  const [loaded, setLoaded] = useState(false)
  const [problems, setProblems] = useState<string[]>(restored?.problems ?? [])
  const saved = useRef(!restored?.problems.length)
  const id = useId()
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.makerGameSettings(gameId), window.wb.makerMaterials(gameId)]).then(([game, finished]) => {
      if (!alive) return
      setMaterials(finished)
      setCamera(game.view)
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId])
  const update = (next: TilesetSettings): void => {
    setSettings(next)
    saved.current = false
    const edit: KeptSetup = { kind: 'tileset', changes: changedFields(next, view.spec.tileset), problems: [] }
    kept.current = edit
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'tileset', tileset: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      settleKept(kept, edit, result.ok ? null : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
      return result.ok
    }).catch((e: unknown) => { setProblems([errorText(e)]); settleKept(kept, edit, [errorText(e)]); return false })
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
        <option value="">글로 적기</option>{available.map((m) => <option key={m.name} value={m.name}>{m.displayName}</option>)}
        {current.source === 'asset' && !available.some((m) => m.name === current.name) && <option value={current.name}>{current.name} · 찾을 수 없음</option>}
      </select>
      {current.source === 'words' ? <>
        <label htmlFor={`${id}-${key}-words`}>{label} 설명</label>
        <TilesetMaterialInput id={`${id}-${key}-words`} side={key} description={current.description} onChange={(description) => set({ source: 'words', description })} />
      </> : available.some((m) => m.name === current.name) && <img className="mk-tileset-material" src={available.find((m) => m.name === current.name)?.image} alt={`${label} 첫 타일`} />}
    </div>
  }
  return <>
    <div className="mk-bar"><p role="status">두 재질과 경계 타일 수를 정하세요.</p><Button variant="primary" disabled={!loaded || problem !== null || !tilesetMaterialsReady(settings)} onClick={() => {
      void saving.current.then(() => { if (saved.current) onNext() })
    }}>닫기</Button></div>
    <div className="mk-tileset-problems" role={problem || problems.length ? 'alert' : undefined}>{problem ?? problems.join(' · ')}</div>
    <section className="panel mk-tileset-setup" aria-label="타일셋 구성">
      <fieldset disabled={!loaded || view.locked} className="mk-fieldset">
        <div className="mk-field"><label htmlFor={`${id}-tile`}>한 칸 크기 (px)</label><input id={`${id}-tile`} className="input" type="number" value={settings.tileSize} readOnly /><span className="caption">게임에서 정한 크기 · {CAMERA_VIEWS.find((v) => v.id === settings.view)?.label}{settings.view === 'quarter' ? ' · 마름모' : settings.view === 'side' ? ' · 지면과 그 경계' : ''}</span></div>
        <div className="mk-field mk-tileset-wide" role="radiogroup" aria-label="경계 타일 수"><span>경계 타일 수</span><div className="mk-options">{([16, 47] as const).map((layout) => <label key={layout} className="mk-option"><input type="radio" name={`${id}-layout`} checked={settings.layout === layout} onChange={() => update({ ...settings, layout })} />{layout}장 · {TILESET_LAYOUT_NOTES[layout]}</label>)}</div></div>
        {camera === 'side' && settings.layout === 47 && <p role="status" className="mk-message mk-tileset-wide">{TILESET_SIDE_47_WARNING}</p>}
        {field('upper', TILESET_MATERIAL_LABELS.upper)}{field('lower', TILESET_MATERIAL_LABELS.lower)}
        <p className="caption mk-tileset-wide">마무리한 같은 크기의 재질을 고르거나 ‘글로 적기’로 설명하세요.</p>
      </fieldset>
      <div className="mk-tileset-guide"><TilesetGuide settings={settings} /><p className="caption">아래 재질 위에 섬을 그려 모든 경계를 만듭니다.</p></div>
    </section>
  </>
}
