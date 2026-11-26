// 효과 탭의 옆 패널 (AssetFx-Character, AssetFx-Map): 적용 순서, 더하기 with the save state at its right end, and the
// picked effect's values. Everything changed is saved right away (useAssetEffects).
import { EFFECT_LABEL, FOG_FIELDS, GLOW_FIELDS, SHAKE_FIELDS, effectSummary, newEffect, newEffectId, type AssetEffect, type AssetEffectKind, type NumberField } from '../../../shared/assetEffects'
import { Button, Icon } from '../../ui'
import { NumberInput } from '../../gym/NumberInput'
import { selectShaderEffects } from '../../../shared/effectShader'
import type { AssetEffectsState } from './useAssetEffects'
import type { EffectMaterialState } from './useEffectMaterial'
import './asset-effects.css'

const SAVE_WORD = { saved: '저장됨', saving: '저장 중', failed: '저장 실패' } as const

export function EffectPanel({ effects, target, label, kinds, locked, removeOnly = false, narrow }: {
  effects: AssetEffectsState
  /** The target key (walk, map-preview.png) and the name the panel says (walk, map-preview). */
  target: string; label: string
  /** What 더하기 offers for this kind. */
  kinds: AssetEffectKind[]
  /** Why nothing can be changed here (기준그림, a picture that is gone, an unreadable file); null when it can. */
  locked: string | null
  /** While locked, × (빼기) still works (a target whose picture is gone). */
  removeOnly?: boolean
  narrow: boolean
}) {
  const list = effects.list(target)
  const selectedId = effects.selected(target)
  const selected = list.find((e) => e.id === selectedId) ?? null
  const revert = effects.revert(target)
  /** A second 빛 번짐 turned on in a hand-edited file is not drawn (lead decision 5): its row says so. */
  const ignored = new Set(selectShaderEffects(list).ignoredGlowIds)
  const set = (next: AssetEffect[]): void => effects.change(target, next)
  const patch = (id: string, change: (effect: AssetEffect) => AssetEffect): void => set(list.map((e) => (e.id === id ? change(e) : e)))
  const move = (index: number, by: number): void => {
    const next = [...list]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    set(next)
  }
  const add = (kind: AssetEffectKind): void => {
    const effect = newEffect(kind, newEffectId(list))
    set([...list, effect])
    effects.select(target, effect.id)
  }
  const off = locked !== null
  return <div className="review-side ae-side">
    <section className="ae-section" aria-label="적용 순서">
      <div className="ae-head">
        <h2 className="side-panel-title">적용 순서 {list.length}{narrow ? '' : ' · 위에서 아래로'}</h2>
        <Button className="ae-small" disabled={off || revert.disabled} onClick={revert.run}>{revert.label}</Button>
      </div>
      {list.length > 0 && <ol className="ae-list" aria-label={`${label}의 효과`}>
        {list.map((effect, index) => {
          const name = EFFECT_LABEL[effect.kind]
          return <li key={effect.id} className="ae-row" aria-current={effect.id === selectedId ? 'true' : undefined} data-off={effect.on && !ignored.has(effect.id) ? undefined : true}
            title={ignored.has(effect.id) ? '빛 번짐은 대상마다 하나만 적용됩니다. 위의 빛 번짐만 그립니다.' : undefined}>
            <input type="checkbox" className="ae-check" checked={effect.on} disabled={off} aria-label={`${name} 켬`}
              onChange={(e) => patch(effect.id, (was) => ({ ...was, on: e.target.checked }))} />
            <button type="button" className="ae-pick" onClick={() => effects.select(target, effect.id)}>
              <span className="ae-name">{name}</span><span className="ae-summary">{ignored.has(effect.id) ? `적용 안 됨 · ${effectSummary(effect)}` : effectSummary(effect)}</span>
            </button>
            <span className="ae-moves">
              <button type="button" className="ae-icon" disabled={off || index === 0} aria-label={`${name} 위로`} title="위로" onClick={() => move(index, -1)}>↑</button>
              <button type="button" className="ae-icon" disabled={off || index === list.length - 1} aria-label={`${name} 아래로`} title="아래로" onClick={() => move(index, 1)}>↓</button>
              <button type="button" className="ae-icon" disabled={off && !removeOnly} aria-label={`${name} 빼기`} title="빼기" onClick={() => set(list.filter((e) => e.id !== effect.id))}><Icon name="close" size={14} /></button>
            </span>
          </li>
        })}
      </ol>}
      <div className="ae-add">
        <span className="ae-add-label">더하기</span>
        {/* One 빛 번짐 per target (lead decision 5: two would multiply the work); 떨기 and 안개 can repeat. */}
        {kinds.map((kind) => {
          const taken = kind === 'glow' && list.some((e) => e.kind === 'glow')
          return <Button key={kind} className="ae-chip" icon={<Icon name="plus" size={14} />} disabled={off || taken}
            title={taken ? '빛 번짐은 대상마다 하나입니다' : undefined} onClick={() => add(kind)}>{EFFECT_LABEL[kind]}</Button>
        })}
        <span className="ae-gap" />
        <span role="status" className="ae-save" data-failed={effects.save === 'failed' || undefined}>{SAVE_WORD[effects.save]}</span>
      </div>
    </section>
    {selected && <section className="ae-section" aria-label="고른 효과">
      <h2 className="side-panel-title">고른 효과 · {EFFECT_LABEL[selected.kind]}</h2>
      <EffectFields effect={selected} disabled={off} onChange={(next) => patch(selected.id, () => next)} />
    </section>}
  </div>
}

function Slider({ field, value, disabled, onChange }: { field: NumberField; value: number; disabled: boolean; onChange: (value: number) => void }) {
  return <div className="ae-field">
    <span className="ae-label">{field.label}</span>
    <input type="range" aria-label={field.label} min={field.min} max={field.max} step={field.step} value={value} disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))} />
    <NumberInput value={value} min={field.min} max={field.max} label={`${field.label} 값 (${field.unit})`} disabled={disabled} onCommit={onChange} />
    <span className="ae-unit">{field.unit}</span>
  </div>
}

function Choice<T extends string>({ label, options, value, disabled, onChange }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; disabled: boolean; onChange: (value: T) => void
}) {
  return <div role="group" aria-label={label} className="ae-field ae-choice">
    <span className="ae-label">{label}</span>
    <div className="view-seg">{options.map(([id, text]) => <Button key={id} variant="segment" disabled={disabled} pressed={value === id} onClick={() => onChange(id)}>{text}</Button>)}</div>
  </div>
}

const field = (fields: NumberField[], key: string): NumberField => fields.find((f) => f.key === key)!

/** The picked effect's values: name, slider, number field and unit per line (2차 FX-Lab's 연출 값). */
function EffectFields({ effect, disabled, onChange }: { effect: AssetEffect; disabled: boolean; onChange: (effect: AssetEffect) => void }) {
  if (effect.kind === 'shake') {
    const v = effect.values
    return <>
      <Choice label="방향" options={[['x', '좌우'], ['y', '상하']] as const} value={v.axis} disabled={disabled} onChange={(axis) => onChange({ ...effect, values: { ...v, axis } })} />
      <Slider field={field(SHAKE_FIELDS, 'amount')} value={v.amount} disabled={disabled} onChange={(amount) => onChange({ ...effect, values: { ...v, amount } })} />
      <Slider field={field(SHAKE_FIELDS, 'rate')} value={v.rate} disabled={disabled} onChange={(rate) => onChange({ ...effect, values: { ...v, rate } })} />
    </>
  }
  if (effect.kind === 'fog') {
    const v = effect.values
    return <>
      <Slider field={field(FOG_FIELDS, 'density')} value={v.density} disabled={disabled} onChange={(density) => onChange({ ...effect, values: { ...v, density } })} />
      <label className="ae-field"><span className="ae-label">색</span>
        <input type="color" className="ae-color" aria-label="안개 색" value={v.color.toLowerCase()} disabled={disabled}
          onChange={(e) => onChange({ ...effect, values: { ...v, color: e.target.value.toUpperCase() } })} />
        <span className="mono caption">{v.color}</span>
      </label>
      <Choice label="방향" options={[['left', '왼쪽'], ['right', '오른쪽']] as const} value={v.direction} disabled={disabled} onChange={(direction) => onChange({ ...effect, values: { ...v, direction } })} />
      <Slider field={field(FOG_FIELDS, 'speed')} value={v.speed} disabled={disabled} onChange={(speed) => onChange({ ...effect, values: { ...v, speed } })} />
    </>
  }
  const v = effect.values
  return <>
    <Slider field={field(GLOW_FIELDS, 'threshold')} value={v.threshold} disabled={disabled} onChange={(threshold) => onChange({ ...effect, values: { ...v, threshold } })} />
    <Slider field={field(GLOW_FIELDS, 'strength')} value={v.strength} disabled={disabled} onChange={(strength) => onChange({ ...effect, values: { ...v, strength } })} />
    <Slider field={field(GLOW_FIELDS, 'radius')} value={v.radius} disabled={disabled} onChange={(radius) => onChange({ ...effect, values: { ...v, radius } })} />
  </>
}

/**
 * 옆 패널 맨 아래의 고정 칸 "Godot 머티리얼" (AssetFx-Export): the state in a word, the folder the files go to, the
 * files or what is happening, and 폴더 열기. It keeps one height whatever the state.
 */
export function MaterialBox({ label, material }: { label: string; material: EffectMaterialState }) {
  const { view, making } = material
  const word = making ? '만드는 중' : view === null ? '' : view.problem !== null ? '읽을 수 없음'
    : view.state === 'missing' ? '없음' : view.state === 'same' ? '지금 효과와 같음' : '지금 효과와 다름'
  // Only the files that are there are named (F2b P3-8).
  const files = making ? '만드는 중' : view?.state === 'missing' ? '아직 만들지 않음' : view?.state ? view.files.join(' · ') : ''
  return <section className="ae-material" aria-label="Godot 머티리얼">
    <div className="ae-material-head"><h2 className="side-panel-title">Godot 머티리얼 · {label}</h2><b>{word}</b></div>
    <div className="ae-material-path mono" title={view?.resFolder ?? view?.problem ?? undefined}>{view?.resFolder ?? view?.problem ?? ''}</div>
    <div className="ae-material-row">
      <span className="ae-material-files">{files}</span>
      <Button disabled={making || view?.state === 'missing' || !view?.state} onClick={material.open}>폴더 열기</Button>
    </div>
  </section>
}
