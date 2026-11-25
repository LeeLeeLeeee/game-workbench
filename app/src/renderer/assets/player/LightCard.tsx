// Light.dc.html 빛 card on a registered asset: 보기 toggle, light chips (up to 3), the selected light's settings, 주변광
// and 좌우 뒤집기.
import { useId, useState } from 'react'
import type { MotionView } from '../../../shared/types'
import { blurOnEscape } from '../../input'
import { Button, Icon, Keycap } from '../../ui'
import { WARM, WHITE, type Light } from '../light'
import { MAX_LIGHTS, type NormalLighting } from './useNormalLighting'

const SWATCHES = [
  { name: '흰색', rgb: WHITE },
  { name: '따뜻한 색', rgb: WARM }
]

function sameColor(a: Light['color'], b: Light['color']): boolean {
  return a.every((v, i) => v === b[i])
}

export function cssColor(color: Light['color']): string {
  return `rgb(${color.map((v) => Math.round(v * 255)).join(' ')})`
}

export function LightCard({ motion, lighting }: { motion: MotionView; lighting: NormalLighting }) {
  const { state } = lighting
  const lit = state.view === 'light'
  const current = state.lights[state.selected]
  const full = state.lights.length >= MAX_LIGHTS
  const limitId = useId()
  const fileName = (path: string): string | undefined => path.split('/').pop()
  return (
    <section aria-label="빛" className="panel">
      <div className="light-head">
        <div className="light-title">
          <span className="eyebrow">빛 · {motion.name}</span>
          <span className="caption">
            {motion.light ? (
              <>
                노멀맵 <span className="mono">{fileName(motion.light.normalFile)}</span> · 색 <span className="mono">{fileName(motion.file)}</span>
              </>
            ) : (
              motion.noNormalNote
            )}
          </span>
        </div>
        <div role="group" aria-label="보기" className="light-views">
          <Button variant="segment" pressed={!lit} onClick={() => lighting.setView('drawn')}>
            그린 명암
          </Button>
          <Button variant="segment" pressed={lit} onClick={() => lighting.setView('light')}>
            빛 계산
            <Keycap>L</Keycap>
          </Button>
        </div>
      </div>
      <div className="light-chips">
        {state.lights.map((light, i) => (
          <button key={i} type="button" className="light-chip" aria-pressed={i === state.selected} onClick={() => lighting.select(i)}>
            <span aria-hidden="true" className="light-chip-dot" style={{ background: cssColor(light.color) }} />빛 {i + 1}
          </button>
        ))}
        <span className="light-add">
          <Button variant="text" icon={<Icon name="plus" />} disabled={full} aria-describedby={full ? limitId : undefined} onClick={lighting.add}>
            빛 추가
          </Button>
          {full && (
            <span id={limitId} className="caption">
              3개까지
            </span>
          )}
        </span>
        {lighting.lightsShown && <span className={full ? 'caption own-line' : 'caption'}>그림에서 끌어서 옮깁니다</span>}
      </div>
      {current && (
        // Keyed by the light count too: after 지우기 another light can take the selected index, and the fields keep drafts.
        <div key={`${state.selected}/${state.lights.length}`} className="light-edit">
          <div className="light-edit-head">
            <span className="light-name">
              빛 {state.selected + 1}
              <span className="mono light-pos">
                x {current.x} · y {current.y}
              </span>
            </span>
            <Button variant="text" onClick={() => lighting.remove(state.selected)}>
              지우기
            </Button>
          </div>
          <div className="light-fields">
            <NumberField label="높이" unit="px" step={1} min={0} value={current.height} onChange={(height) => lighting.patch(state.selected, { height })} />
            <NumberField label="세기" step={0.01} min={0} value={current.energy} onChange={(energy) => lighting.patch(state.selected, { energy })} />
            <NumberField label="반경" unit="px" step={1} min={1} value={current.radius} onChange={(radius) => lighting.patch(state.selected, { radius })} />
          </div>
          <div role="group" aria-label="빛 색" className="light-colors">
            <span className="light-label">색</span>
            {SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                className="swatch"
                aria-label={`빛 색 ${swatch.name}`}
                aria-pressed={sameColor(current.color, swatch.rgb)}
                style={{ background: cssColor(swatch.rgb) }}
                onClick={() => lighting.patch(state.selected, { color: swatch.rgb })}
              />
            ))}
          </div>
        </div>
      )}
      <div className="light-fields">
        <NumberField label="주변광" step={0.01} min={0} value={state.ambient} onChange={lighting.setAmbient} />
        <Button className="light-flip" pressed={state.flip} icon={<Icon name="flip" />} onClick={lighting.flip}>
          좌우 뒤집기
        </Button>
      </div>
    </section>
  )
}

/** Number input that applies each valid value (≥ min) as it is typed; the parent remounts it for another light. */
function NumberField(props: { label: string; value: number; step: number; min: number; unit?: string; onChange: (value: number) => void }) {
  const id = useId()
  const [draft, setDraft] = useState(String(props.value))
  const change = (text: string): void => {
    setDraft(text)
    const n = Number(text)
    if (text === '' || !Number.isFinite(n) || n < props.min) return
    props.onChange(n)
  }
  return (
    <div className="light-field">
      <label htmlFor={id} className="light-label">
        {props.label}
      </label>
      <input
        id={id}
        type="number"
        className="fps-input"
        step={props.step}
        min={props.min}
        value={draft}
        onChange={(e) => change(e.target.value)}
        onKeyDown={blurOnEscape}
      />
      {props.unit && <span className="caption">{props.unit}</span>}
    </div>
  )
}
