import type { KeyboardEvent } from 'react'

/** A whole number ≥ 1 typed into a number field; anything else (empty, 0, 1.5) → null. */
export function positiveInt(text: string): number | null {
  const n = Number(text)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** Esc leaves the field so single-key shortcuts work again. */
export function blurOnEscape(event: KeyboardEvent<HTMLElement>): void {
  if (event.key === 'Escape') event.currentTarget.blur()
}

/** A text field, select or editable element has the key: page shortcuts leave it alone. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/** A failed main-process call's message without Electron's 「Error invoking remote method '…': Error: 」 (walk check G3). */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')
}
