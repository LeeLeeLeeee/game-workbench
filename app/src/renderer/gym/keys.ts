// Keys on gym and stage screens: never while typing or with a dialog open.
import { isEditableTarget } from '../input'

/** Keys never act while the user types or a dialog is open. */
export function ignoreKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return true
  const target = event.target
  if (!(target instanceof HTMLElement)) return false
  if (isEditableTarget(target)) return true
  if (target.closest('input, textarea, select, dialog, [role="dialog"]')) return true
  return false
}
