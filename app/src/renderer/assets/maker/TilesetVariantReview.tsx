import { useId, useState } from 'react'
import { mapCanvas, mapCellPosition, type MapSettings } from '../../../shared/maker/map'
import { chooseTilesetVariant, tileDimensions, validTilesetWeights, type TilesetSettings, type TilesetSide, type TilesetVariants } from '../../../shared/maker/tileset'
import { Button } from '../../ui'

const SIDES = { upper: '위 재질', lower: '아래 재질' } as const
const SIZE: MapSettings['size'] = [16, 12]
const PREVIEW_SEED = 1

export function NoTilesetVariants({ side, editable }: { side: TilesetSide; editable: boolean }) {
  return <p className="caption">{SIDES[side]} 변형 0장. {editable
    ? <>‘고칠 점’에 ‘점을 지운 {SIDES[side]} 바닥 한 장’을 적고 ‘이유만 적고 다시 요청’을 누르세요.</>
    : '기본 타일을 씁니다. 마무리를 다시 요청하면 바닥 변형을 만듭니다.'}</p>
}

interface Props {
  gameId: string
  char: string
  attempt: number
  settings: TilesetSettings
  variants: TilesetVariants
  atlas: string
  lower: string
  strip: string
  editable: boolean
  side: TilesetSide
  onSide: (side: TilesetSide) => void
}

export function TilesetVariantReview({ gameId, char, attempt, settings, variants, atlas, lower, strip, editable, side, onSide }: Props) {
  const id = useId()
  const [saved, setSaved] = useState(variants.weights)
  const [draft, setDraft] = useState({ upper: saved.upper.map(String), lower: saved.lower.map(String) })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const weights = { upper: draft.upper.map(weightValue), lower: draft.lower.map(weightValue) }
  const valid = validTilesetWeights(weights.upper, variants.upper) && validTilesetWeights(weights.lower, variants.lower)
  const changed = JSON.stringify(weights) !== JSON.stringify(saved)
  const [w, h] = tileDimensions(settings)
  const layout = { size: SIZE, tileSize: settings.tileSize, view: settings.view }
  const [width, height] = mapCanvas(layout)
  const offset = side === 'upper' ? 0 : variants.upper
  const stripWidth = (variants.upper + variants.lower) * w
  const upperBaseIndex = settings.layout - 1
  const baseViewBox = side === 'upper' ? `${upperBaseIndex % 8 * w} ${Math.floor(upperBaseIndex / 8) * h} ${w} ${h}` : `0 0 ${w} ${h}`
  const previewWeights = valid ? weights[side] : saved[side]
  const save = async (): Promise<void> => {
    setSaving(true)
    setMessage('')
    try {
      const result = await window.wb.makerSaveTilesetWeights(gameId, char, { attempt, expected: saved, weights })
      if (!result.ok) { setMessage(result.problems.map((problem) => problem.message).join(' ')); return }
      setSaved(weights)
      setMessage('비율을 저장했습니다.')
    } catch {
      setMessage('비율을 저장하지 못했습니다. 다시 시도하세요.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="mk-tileset-variants" aria-label="바닥 변형 비율과 미리보기">
    <div className="light-views mk-view-switch" role="group" aria-label="재질 고르기">
      {(['upper', 'lower'] as const).map((value) => <Button key={value} pressed={side === value} onClick={() => onSide(value)}>{SIDES[value]}</Button>)}
    </div>
    {variants[side] === 0 && <NoTilesetVariants side={side} editable={editable} />}
    <div className="mk-tileset-canvas">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${SIDES[side]} 16×12칸 미리보기`}>
        <defs>
          <symbol id={`${id}-0`} viewBox={baseViewBox}>
            <image href={side === 'upper' ? atlas : lower} width={side === 'upper' ? 8 * w : w} height={side === 'upper' ? Math.ceil(settings.layout / 8) * h : h} />
          </symbol>
          {Array.from({ length: variants[side] }, (_, i) => <symbol key={i} id={`${id}-${i + 1}`} viewBox={`${(offset + i) * w} 0 ${w} ${h}`}>
            <image href={strip} width={stripWidth} height={h} />
          </symbol>)}
        </defs>
        {Array.from({ length: SIZE[0] * SIZE[1] }, (_, i) => {
          const x = i % SIZE[0], y = Math.floor(i / SIZE[0])
          const [left, top] = mapCellPosition(layout, x, y)
          return <use key={i} href={`#${id}-${chooseTilesetVariant(PREVIEW_SEED, x, y, previewWeights)}`} x={left} y={top} width={w} height={h} />
        })}
      </svg>
    </div>
    <p className="caption">숫자가 클수록 자주 놓입니다. 0인 타일은 쓰지 않습니다.</p>
    <div className="mk-tileset-weights">
      {draft[side].map((weight, i) => <label key={i}>
        <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><use href={`#${id}-${i}`} width={w} height={h} /></svg>
        <span>{i === 0 ? '기본 타일' : `변형 ${i}`}</span>
        <input type="number" min="0" step="1" value={weight} readOnly={!editable} disabled={saving}
          onChange={(event) => {
            const value = event.currentTarget.value
            setDraft({ ...draft, [side]: draft[side].map((current, index) => index === i ? value : current) })
            setMessage('')
          }} />
      </label>)}
    </div>
    {editable && <Button disabled={!changed || !valid || saving} onClick={() => void save()}>비율 저장</Button>}
    <p role="status" className="caption">{!valid ? '재질마다 비율의 합을 1–4,294,967,295로 맞춰 주세요. 비율은 0 이상의 정수입니다.' : message}</p>
  </section>
}

function weightValue(text: string): number {
  return text === '' ? NaN : Number(text)
}
