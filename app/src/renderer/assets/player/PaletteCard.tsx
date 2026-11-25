// 쓴 색과 팔레트 on a registered asset: the motion's colours (pressing one outlines it), and the palette they are
// checked against.
import type { CharacterView, MotionView } from '../../../shared/types'
import { Button } from '../../ui'
import { PaletteColors } from '../../ui/PaletteColors'
import type { Highlight } from './highlight'

interface PaletteCardProps {
  character: CharacterView
  motion: MotionView
  highlight: Highlight
  onHighlight: (highlight: Highlight) => void
  onOpenSettings: () => void
}

export function PaletteCard({ character, motion, highlight, onHighlight, onOpenSettings }: PaletteCardProps) {
  const offColors = new Map(motion.offPalette.map((c) => [c.hex, c]))
  const selectedColor = highlight?.kind === 'color' ? motion.colors.find((c) => c.hex === highlight.hex) : undefined
  const isColor = (hex: string): boolean => highlight?.kind === 'color' && highlight.hex === hex
  const toggleColor = (hex: string): void => onHighlight(isColor(hex) ? null : { kind: 'color', hex })
  return (
    <section aria-label="팔레트" className="panel">
      <div className="panel-head">
        <span className="eyebrow">{character.name}가 쓴 색</span>
        {character.paletteName && (
          <span className="caption">
            팔레트 {character.paletteName}
            {character.paletteIssue && ` (${character.paletteIssue})`}
          </span>
        )}
      </div>
      <div className="swatches">
        {motion.colors.map((c) => {
          const off = offColors.get(c.hex)
          const detail = `${c.hex} · ${off?.detail ?? `${c.count}픽셀`}${off ? ' · 팔레트 밖' : ''}`
          return (
            <button
              key={c.hex}
              type="button"
              className={`swatch${off ? ' swatch-off' : ''}`}
              aria-label={c.hex}
              aria-description={detail}
              aria-pressed={isColor(c.hex)}
              title={detail}
              style={{ background: c.hex }}
              onClick={() => toggleColor(c.hex)}
            />
          )
        })}
      </div>
      <div className="caption" aria-live="polite">
        {selectedColor
          ? `${selectedColor.hex} · ${offColors.get(selectedColor.hex)?.detail ?? `${selectedColor.count}픽셀`}${offColors.has(selectedColor.hex) ? ' · 팔레트 밖' : ''}`
          : '색을 누르면 그림에서 사용 위치를 표시합니다.'}
      </div>
      {motion.offSummary && (
        <div className="caption">점선: {motion.offSummary}</div>
      )}
      <details className="baseline-palette">
        <summary>
          {character.paletteSource === 'production' ? '제작 팔레트' : '게임 팔레트'} · {character.paletteSwatches.length > 0
            ? `${character.paletteSwatches.length}색`
            : character.paletteIssue ? '확인 필요' : '미지정'}
        </summary>
        <div className="baseline-palette-body">
          {character.paletteSwatches.length > 0 ? (
            <>
              <p className="caption">{character.paletteOrigin && `${character.paletteOrigin}. `}이 목록에 없는 색은 ‘팔레트 밖’으로 표시합니다.</p>
              <PaletteColors colors={character.paletteSwatches} />
            </>
          ) : (
            <p className="caption">{character.paletteIssue ?? '게임 설정에서 게임 팔레트를 지정할 수 있습니다.'}</p>
          )}
          {character.paletteSource !== 'production' && <Button onClick={onOpenSettings}>게임 팔레트 설정</Button>}
        </div>
      </details>
      {character.paletteSource === 'production' && character.gamePalette && <details className="baseline-palette">
        <summary>게임 팔레트와 비교 · {character.gamePalette.name ?? '미지정'}</summary>
        <div className="baseline-palette-body">
          <p className="caption">{character.gamePalette.issue ?? (motion.gamePaletteDifference
            ? `게임 팔레트 밖 색 ${motion.gamePaletteDifference.colors}개 · ${motion.gamePaletteDifference.pixels}픽셀. 알려 주기만 하고 검사 실패로 치지 않습니다.`
            : '게임 팔레트를 지정하면 제작 색과 비교할 수 있습니다.')}</p>
          <PaletteColors colors={character.gamePalette.swatches} />
          <Button onClick={onOpenSettings}>게임 팔레트 설정</Button>
        </div>
      </details>}
    </section>
  )
}
