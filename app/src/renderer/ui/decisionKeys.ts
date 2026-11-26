import { isEditableTarget } from '../input'

/**
 * The decision keys of 할 일 (1–9, Enter, R) stay out of the way: not while the help is open, not while typing, composing Korean or repeating, not
 * for a key a control already handled, and Enter on a focused button, link or summary activates that control instead.
 * The selected row of the 할 일 list (`data-decision-keys`) hands Enter to its decision: ↑/↓, then Enter.
 */
export function decisionKeyIgnored(e: KeyboardEvent): boolean {
  // While the "?" help is open the screen behind it decides nothing, wherever the focus is (U1 review).
  // (`querySelector` is checked: key handlers also run against minimal document fixtures in tests.)
  if (typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector('section.help') !== null) return true
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return true
  const target = e.target
  if (!(target instanceof HTMLElement)) return false
  if (isEditableTarget(target)) return true
  // Keys inside an editor or window opened over the screen (자세히 정하기, 뼈대 고치기) are that editor's (U2 review P1).
  // (`closest` is checked: key handlers also receive minimal element fixtures in tests.)
  if (typeof target.closest === 'function' && target.closest('[role="dialog"]') !== null) return true
  if (e.key !== 'Enter' || !['BUTTON', 'A', 'SUMMARY'].includes(target.tagName)) return false
  // `dataset` is read defensively: key handlers also receive minimal element fixtures in tests.
  return (target.dataset as DOMStringMap | undefined)?.decisionKeys !== 'true'
}

/**
 * A focused control keeps Space for itself (V1 review P2-7, by decisionKeyIgnored's measure): a button, link, field,
 * picker or summary is pressed by Space, not the screen's play key.
 */
export function controlTarget(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && typeof target.closest === 'function' &&
    target.closest('button, a[href], input, select, textarea, summary, [role="button"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="tab"], [contenteditable="true"]') !== null
}
