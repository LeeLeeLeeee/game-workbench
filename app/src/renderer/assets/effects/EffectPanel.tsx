// 효과 탭의 옆 패널 (AssetFx-Character, AssetFx-Map): 적용 순서 and 더하기 with the save state at its right end. The
// picked effect's values are pulled on the picture (FxHandles). Everything changed is saved right away (useAssetEffects).
import { useState } from 'react'
import { EFFECT_LABEL, effectSummary, newEffect, newEffectId, type AssetEffect, type AssetEffectKind } from '../../../shared/assetEffects'
import { Button, Icon } from '../../ui'
import { arrowKeys, drag } from '../character/pointer'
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
  const kept = effects.list(target)
  /** The order while a row is being pulled. */
  const [pulled, setPulled] = useState<AssetEffect[] | null>(null)
  const list = pulled ?? kept
  const selectedId = effects.selected(target)
  const revert = effects.revert(target)
  /** A second 빛 번짐 turned on in a hand-edited file is not drawn (lead decision 5): its row says so. */
  const ignored = new Set(selectShaderEffects(list).ignoredGlowIds)
  const set = (next: AssetEffect[]): void => effects.change(target, next)
  const patch = (id: string, change: (effect: AssetEffect) => AssetEffect): void => set(list.map((e) => (e.id === id ? change(e) : e)))
  const moved = (index: number, by: number): AssetEffect[] => {
    const next = [...kept]
    const [item] = next.splice(index, 1)
    next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item)
    return next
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
            <button type="button" className="ae-pick" data-order={!off && list.length > 1 || undefined} title={!off && list.length > 1 ? '끌어서 순서 바꾸기 · 위아래 화살표로도 옮김' : undefined} onClick={() => effects.select(target, effect.id)}
              onPointerDown={(event) => {
                if (off || kept.length < 2) return
                const row = (event.currentTarget.closest('li')?.offsetHeight ?? 36) + 4
                let next: AssetEffect[] | null = null
                drag(event, { move: (_dx, dy) => { next = moved(index, Math.round(dy / row)); setPulled(next) },
                  end: (_at, cancelled) => { setPulled(null); if (!cancelled && next?.some((one, at) => one !== kept[at])) set(next) } })
              }}
              onKeyDown={off ? undefined : arrowKeys((dx, dy) => { const next = moved(index, Math.sign(dy)); if (!dx && next[index] !== effect) set(next) })}>
              <span className="ae-name">{name}</span><span className="ae-summary">{ignored.has(effect.id) ? `적용 안 됨 · ${effectSummary(effect)}` : effectSummary(effect)}</span>
            </button>
            <span className="ae-moves">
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
  </div>
}

/**
 * 옆 패널 맨 아래의 고정 칸 "이펙트 재질" (AssetFx-Export): the state in a word, the folder the files go to, the
 * files or what is happening, and 폴더 열기. It keeps one height whatever the state.
 */
export function MaterialBox({ label, material }: { label: string; material: EffectMaterialState }) {
  const { view, making } = material
  const word = making ? '만드는 중' : view === null ? '' : view.problem !== null ? '읽기 실패'
    : view.state === 'missing' ? '없음' : view.state === 'same' ? '현재 효과와 같음' : '갱신 필요'
  // Only the files that are there are named (F2b P3-8).
  const files = making || view?.state === 'missing' ? '' : view?.files.join(' · ') ?? ''
  return <section className="ae-material" aria-label="이펙트 재질">
    <div className="ae-material-head"><h2 className="side-panel-title">이펙트 재질 · {label}</h2><b>{word}</b></div>
    <div className="ae-material-path mono" title={view?.resFolder ?? undefined}>{view?.resFolder ?? ''}</div>
    {view?.problem && <details><summary>오류 자세히</summary>{view.problem}</details>}
    <div className="ae-material-row">
      <span className="ae-material-files">{files}</span>
      <Button disabled={making || view?.state === 'missing' || !view?.state} onClick={material.open}>폴더 열기</Button>
    </div>
  </section>
}
