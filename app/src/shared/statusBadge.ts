import type { BadgeTier, BadgeView } from './contracts/shell'

export function badge(text: string, tier: BadgeTier, note?: string): BadgeView {
  if (note === undefined) return { text, tier }
  return { text, tier, note }
}

export function unchecked(): BadgeView {
  return badge('미확인', 'notyet')
}
