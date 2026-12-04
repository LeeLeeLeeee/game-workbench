import { useRef, useState } from 'react'
import { REF_COLORS } from '../../../shared/maker/stickFigure'
import { limitTilesetMaterialDescription, tilesetMaterialDescriptionRemaining, tilesetReference, type TilesetSettings } from '../../../shared/maker/tileset'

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
