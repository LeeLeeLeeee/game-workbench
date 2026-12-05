import type { ReactNode } from 'react'
import './stage-overlay.css'

/** A box on the stage in CSS pixels of the stage element, which must be `position: relative`. */
export interface StageBox { x: number; y: number; width: number; height: number }

/** The hover or selection outline over a stage object (brief-w28-ui-proposals 공통 조작: 올림, 고름). An operation mark, never a state. */
export function StageMark({ box, selected = false }: { box: StageBox; selected?: boolean }) {
  return <span aria-hidden className="stage-mark" data-selected={selected || undefined}
    style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
}

/** The name chip over a hovered or selected object, at its top left. */
export function StageTag({ box, children }: { box: StageBox; children: ReactNode }) {
  return <span className="stage-tag" style={{ left: box.x, top: box.y }}>{children}</span>
}

export interface StageAction {
  label: string
  onClick: () => void
  /** One step of emphasis inside the bar; the white primary button stays the screen header's single one. */
  primary?: boolean
  disabled?: boolean
  /** Why it is off, said in words. */
  title?: string
}

/** The floating toolbar over the selected object: above it, or below when there is no room. Overlaid, so nothing around it moves. */
export function StageToolbar({ box, actions, label }: { box: StageBox; actions: readonly StageAction[]; label: string }) {
  const below = box.y < 40
  return <div role="toolbar" aria-label={label} className="stage-toolbar" data-below={below || undefined}
    style={{ left: box.x, top: below ? box.y + box.height + 6 : box.y - 6 }}
    onPointerDown={(event) => event.stopPropagation()}>
    {actions.map((action) => <button key={action.label} type="button" data-primary={action.primary || undefined}
      disabled={action.disabled} title={action.title} onClick={action.onClick}>{action.label}</button>)}
  </div>
}
