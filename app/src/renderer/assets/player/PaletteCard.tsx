// 쓴 색과 팔레트 on a registered asset, always in its side panel (Asset-Sheet.dc.html; no floating window): the motion's
// colours (pressing one outlines it), and folds for the palette they are checked against and the game palette.
import type { CharacterView, MotionView } from '../../../shared/types'
import { SHOWN_COLORS } from '../../../shared/assetsStatus'
import { outsideGamePalette } from '../../../shared/gameCheck'
import { Button } from '../../ui'
import { PaletteColors } from '../../ui/PaletteColors'
import type { Highlight } from './highlight'

interface PaletteCardProps {
  character: CharacterView
  compareGame?: boolean
  motion: MotionView
  highlight: Highlight
  onHighlight: (highlight: Highlight) => void
  /** Opens the settings window on its 게임 팔레트 tab. */
  onOpenSettings: (tab?: 'palette') => void
}

/** 1-8: a production palette without a file is still a palette (「제작 팔레트 24색」), not 「팔레트 없음」. */
export function paletteCaption(character: Pick<CharacterView, 'paletteName' | 'paletteSource' | 'paletteSwatches'>): string {
  if (character.paletteName) return character.paletteName
  return character.paletteSource === 'production' ? `제작 팔레트 ${character.paletteSwatches.length}색` : '팔레트 없음'
}

export function PaletteCard({ character, compareGame, motion, highlight, onHighlight, onOpenSettings }: PaletteCardProps) {
  const offColors = new Map(motion.offPalette.map((c) => [c.hex, c]))
  const selectedColor = highlight?.kind === 'color' ? motion.colors.find((c) => c.hex === highlight.hex) : undefined
  const isColor = (hex: string): boolean => highlight?.kind === 'color' && highlight.hex === hex
  const toggleColor = (hex: string): void => onHighlight(isColor(hex) ? null : { kind: 'color', hex })
  const gameOff = outsideGamePalette(motion, new Set(character.gamePalette?.swatches))
  const selectedLine = selectedColor
    ? `${selectedColor.hex} · ${offColors.get(selectedColor.hex)?.detail ?? `${selectedColor.count}픽셀`}${gameOff.includes(selectedColor.hex) ? ' · 게임 팔레트 밖' : offColors.has(selectedColor.hex) ? ' · 팔레트 밖' : ''}`
    : ''
  const off = motion.colorStats?.offColors ?? motion.offPalette.length
  const count = motion.colorStats?.colors ?? motion.colors.length
  return <section aria-label="팔레트" className="review-section as-palette">
      <div className="as-section-head"><h2 className="side-panel-title">쓴 색 {count}</h2>
        <span className="caption">{paletteCaption(character)}{character.paletteIssue && ` (${character.paletteIssue})`}{off > 0 ? ` · 팔레트 밖 ${off}색` : ''}</span></div>
      <div className="swatches">
        {motion.colors.slice(0, SHOWN_COLORS).map((c) => {
          const outside = offColors.get(c.hex)
          const detail = `${c.hex} · ${outside?.detail ?? `${c.count}픽셀`}${outside ? ' · 팔레트 밖' : ''}`
          return <button key={c.hex} type="button" className={`swatch${outside ? ' swatch-off' : ''}`} aria-label={c.hex} aria-description={detail}
            aria-pressed={isColor(c.hex)} title={detail} style={{ background: c.hex }} onClick={() => toggleColor(c.hex)} />
        })}
      </div>
      {count > SHOWN_COLORS && <p className="caption">많이 쓴 {SHOWN_COLORS.toLocaleString()}색만 표시</p>}
      {off > 0 && <p className="caption as-palette-legend">점선 · 팔레트 밖 색</p>}
      {/* One line of fixed height: picking a colour changes only its words (Asset-Sheet-1100). */}
      <p className="caption as-color-line" aria-live="polite">{selectedLine}</p>
    <div className="as-folds">
      <details className="review-fold as-fold">
        <summary><span>{character.paletteSource === 'production' ? '제작 팔레트' : '게임 팔레트'}</span>
          <span className="caption">{character.paletteSwatches.length > 0 ? `${character.paletteSwatches.length}색` : character.paletteIssue ? '확인 필요' : '미지정'}</span></summary>
        <div className="as-fold-body">
          {character.paletteSwatches.length > 0 ? <>
            {character.paletteOrigin && <p className="caption">{character.paletteOrigin}</p>}
            <PaletteColors colors={character.paletteSwatches} />
          </> : <p className="caption">{character.paletteIssue ?? '게임 팔레트 미지정'}</p>}
          {character.paletteSource !== 'production' && <div><Button onClick={() => onOpenSettings('palette')}>게임 팔레트 설정</Button></div>}
        </div>
      </details>
      {motion.gamePaletteDifference !== null && character.paletteSource === 'production' && character.gamePalette && <details open={compareGame} className="review-fold as-fold">
        <summary><span>게임 팔레트와 비교</span><span className="caption">{character.gamePalette.name ?? '미지정'}</span></summary>
        <div className="as-fold-body">
          <p className="caption">{character.gamePalette.issue ?? (motion.gamePaletteDifference
            ? `게임 팔레트 밖 색 ${motion.gamePaletteDifference.colors}개 · ${motion.gamePaletteDifference.pixels}픽셀`
            : '게임 팔레트 미지정')}</p>
          {gameOff.length > 0 && <div className="swatches">
            {gameOff.slice(0, SHOWN_COLORS).map((hex) => <button key={hex} type="button" className="swatch" aria-label={`게임 팔레트 밖 ${hex}`}
              aria-pressed={isColor(hex)} title={hex} style={{ background: hex }} onClick={() => toggleColor(hex)} />)}
          </div>}
          <PaletteColors colors={character.gamePalette.swatches} />
          <div><Button onClick={() => onOpenSettings('palette')}>게임 팔레트 설정</Button></div>
        </div>
      </details>}
    </div>
  </section>
}
