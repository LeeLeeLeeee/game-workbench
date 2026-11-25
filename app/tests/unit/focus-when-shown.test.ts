import { afterEach, describe, expect, it } from 'vitest'
import { focusWhenShown } from '../../src/renderer/ui/focusWhenShown'

// (2026-11-25, U2·U3 re-review P3) The side-panel editor's focus is tried each frame until it shows; a focus the person
// moved meanwhile is kept. Minimal DOM stand-ins: an element focuses when shown, the frames run by hand.
class El {
  shown = false
  constructor(private doc: { activeElement: unknown }) {}
  focus(): void { if (this.shown) this.doc.activeElement = this }
  contains(other: unknown): boolean { return other === this }
}
const g = globalThis as unknown as { document?: { activeElement: unknown }; requestAnimationFrame?: (f: () => void) => number; cancelAnimationFrame?: (id: number) => void }
let frames: (() => void)[] = []
function setup(): { doc: { activeElement: unknown }; opener: object; panel: El; run: () => void } {
  const opener = {}
  const doc = { activeElement: opener as unknown }
  g.document = doc
  frames = []
  g.requestAnimationFrame = (f) => frames.push(f)
  g.cancelAnimationFrame = () => { frames = [] }
  const run = (): void => { const now = frames; frames = []; now.forEach((f) => f()) }
  return { doc, opener, panel: new El(doc), run }
}
afterEach(() => { delete g.document; delete g.requestAnimationFrame; delete g.cancelAnimationFrame })

describe('focusWhenShown', () => {
  it('moves the focus in once the editor shows', () => {
    const { doc, panel, run } = setup()
    focusWhenShown(() => panel as unknown as HTMLElement)
    run()
    expect(doc.activeElement).not.toBe(panel)
    panel.shown = true
    run()
    expect(doc.activeElement).toBe(panel)
    expect(frames).toHaveLength(0)
  })
  it('leaves a focus the person moved before the editor showed', () => {
    const { doc, panel, run } = setup()
    focusWhenShown(() => panel as unknown as HTMLElement)
    run()
    const other = {}
    doc.activeElement = other
    panel.shown = true
    run()
    expect(doc.activeElement).toBe(other)
    expect(frames).toHaveLength(0)
  })
  it('stops when cancelled (the editor closed)', () => {
    const { doc, opener, panel, run } = setup()
    const cancel = focusWhenShown(() => panel as unknown as HTMLElement)
    cancel()
    panel.shown = true
    run()
    expect(doc.activeElement).toBe(opener)
  })
})
