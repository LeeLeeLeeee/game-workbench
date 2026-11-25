// 자동 검사 on a registered asset: one row per check; a failing palette, transparency or normal map row outlines its
// pixels on the stage.
import type { CheckId, MotionView } from '../../../shared/types'
import { CheckRow } from './CheckRow'
import type { Highlight } from './highlight'

interface AutoChecksProps {
  motion: MotionView
  /** Size and frame count are a character's checks only. */
  isCharacter: boolean
  highlight: Highlight
  onHighlight: (highlight: Highlight) => void
  onOpenSettings: () => void
}

export function AutoChecks({ motion, isCharacter, highlight, onHighlight, onOpenSettings }: AutoChecksProps) {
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
  return (
    <section aria-label="자동 검사" className="panel checks">
      <div className="panel-head">
        <span className="eyebrow">자동 검사 · {motion.name}</span>
        <span className="caption">
          {[motion.file, motion.light?.normalFile].flatMap((f) => (f ? [f.split('/').pop()] : [])).join(', ')} 저장 직후
          갱신
        </span>
      </div>
      {motion.checks.filter((check) => isCharacter || (check.id !== 'size' && check.id !== 'frameCount')).map((check) => (
        <CheckRow
          key={check.id}
          check={check}
          normalIssues={motion.normalIssuePixels.length}
          pressed={checkPressed(check.id)}
          onToggle={() => toggleCheck(check.id)}
          onOpenSettings={onOpenSettings}
        />
      ))}
    </section>
  )
}
