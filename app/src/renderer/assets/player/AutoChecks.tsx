// 자동 검사 on a registered asset (the side panel's first section): one row per check; a failing palette, transparency or normal map row outlines its
// pixels on the stage.
import type { CheckId, MotionView } from '../../../shared/types'
import { CheckRow } from './CheckRow'
import type { Highlight } from './highlight'

interface AutoChecksProps {
  motion: MotionView
  label: string
  /** Size and frame count are a character's checks only. */
  isCharacter: boolean
  highlight: Highlight
  onHighlight: (highlight: Highlight) => void
  onOpenSettings: () => void
}

export function visibleAssetChecks(motion: MotionView, isCharacter: boolean) {
  return isCharacter ? motion.checks : motion.checks.filter((check) => check.id !== 'size' && check.id !== 'frameCount')
}

export function AutoChecks({ motion, label, isCharacter, highlight, onHighlight, onOpenSettings }: AutoChecksProps) {
  const offColors = new Map(motion.offPalette.map((c) => [c.hex, c]))
  const palettePressed = highlight?.kind === 'off' || (highlight?.kind === 'color' && offColors.has(highlight.hex))
  const semiPressed = highlight?.kind === 'semi'
  const normalPressed = highlight?.kind === 'normal'
  const toggleCheck = (id: CheckId): void => {
    if (id === 'palette') {
      onHighlight(palettePressed ? null : { kind: 'off' })
      return
    }
    if (id === 'normal') {
      onHighlight(normalPressed ? null : { kind: 'normal' })
      return
    }
    onHighlight(semiPressed ? null : { kind: 'semi' })
  }
  const checkPressed = (id: CheckId): boolean => {
    if (id === 'palette') return palettePressed
    if (id === 'normal') return normalPressed
    return semiPressed
  }
  const shown = visibleAssetChecks(motion, isCharacter)
  if (!shown.length) return null
  const failed = shown.filter((check) => check.status === 'fail').length
  return (
    <section aria-label="자동 검사" className="review-section as-checks">
      <div className="as-section-head"><h2 className="side-panel-title">자동 검사 · {label}</h2>
        <span className="caption">{failed > 0 ? `실패 ${failed}` : shown.every((c) => c.status === 'pass') ? `${shown.length}개 모두 통과` : ''}</span></div>
      <div className="as-check-rows">
        {shown.map((check) => (
          <CheckRow
            key={check.id}
            check={check}
            normalIssues={motion.normalIssuePixels.length}
            pressed={checkPressed(check.id)}
            onToggle={() => toggleCheck(check.id)}
            onOpenSettings={onOpenSettings}
          />
        ))}
      </div>
    </section>
  )
}
