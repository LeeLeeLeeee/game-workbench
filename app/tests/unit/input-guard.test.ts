// WP-1.5 (2026-11-25): one test for "the key belongs to a field" (isEditableTarget), shared by the page shortcuts of
// 할 일, 에셋 재생, 뼈대 ⌘Z, 떠 있는 창 Esc and gym keys. Runs without a DOM: HTMLElement is a small stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { errorText, isEditableTarget } from '../../src/renderer/input'

class ElementStub {
  constructor(readonly tagName: string, readonly isContentEditable = false) {}
}

beforeEach(() => { vi.stubGlobal('HTMLElement', ElementStub) })
afterEach(() => { vi.unstubAllGlobals() })

describe('isEditableTarget', () => {
  it('is true for text fields, selects and editable elements', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) expect(isEditableTarget(new ElementStub(tag) as unknown as EventTarget)).toBe(true)
    expect(isEditableTarget(new ElementStub('DIV', true) as unknown as EventTarget)).toBe(true)
  })

  it('is false for other elements, non-elements and no target', () => {
    for (const tag of ['BUTTON', 'A', 'DIV', 'SUMMARY']) expect(isEditableTarget(new ElementStub(tag) as unknown as EventTarget)).toBe(false)
    expect(isEditableTarget({} as EventTarget)).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})

// Walk check G3: a failed main-process call shows its own message, without Electron's 「Error invoking remote method」.
it('leaves Electron\'s call prefix out of an error message', () => {
  expect(errorText(new Error("Error invoking remote method 'wb:maker-map-terrain': Error: 맵 도구를 돌릴 Python에 Pillow가 없습니다.")))
    .toBe('맵 도구를 돌릴 Python에 Pillow가 없습니다.')
  expect(errorText(new Error('그대로'))).toBe('그대로')
})
