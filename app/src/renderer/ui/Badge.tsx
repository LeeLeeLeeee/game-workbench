import type { BadgeView } from '../../shared/types'

/** Status badge (design-spec tiers). `note` renders as 12px gray text after it, e.g. `(자동: 실패)`. */
export function Badge({ text, tier, note }: BadgeView) {
  const badge = <span className={`badge badge-${tier}`}>{text}</span>
  if (!note) return badge
  return (
    <span className="badge-group">
      {badge}
      <span className="caption">{note}</span>
    </span>
  )
}
