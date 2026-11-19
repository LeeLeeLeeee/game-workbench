/**
 * The decision keys of 할 일 (1–9, Enter, R) stay out of the way: not while typing, composing Korean or repeating, not
 * for a key a control already handled, and Enter on a focused button, link or summary activates that control instead.
 * The selected row of the 할 일 list (`data-decision-keys`) hands Enter to its decision: ↑/↓, then Enter.
 */
export function decisionKeyIgnored(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return true
  const target = e.target
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  if (e.key !== 'Enter' || !['BUTTON', 'A', 'SUMMARY'].includes(target.tagName)) return false
  // `dataset` is read defensively: key handlers also receive minimal element fixtures in tests.
  return (target.dataset as DOMStringMap | undefined)?.decisionKeys !== 'true'
}
