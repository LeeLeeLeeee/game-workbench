/**
 * Moves the focus to `target()` once it can take it (an editor opened into the side panel shows a render or two later),
 * trying each frame up to `frames` times. It gives up as soon as the person moved the focus elsewhere themselves
 * (U2·U3 re-review P3), so a later try never takes it back. Returns a function that cancels what is still to come.
 */
export function focusWhenShown(target: () => HTMLElement | null, frames = 20): () => void {
  const start = document.activeElement
  let frame = 0
  let tries = 0
  const step = (): void => {
    const el = target()
    const now = document.activeElement
    if (now !== start && !(el?.contains(now) ?? false)) return
    el?.focus()
    if (!(el?.contains(document.activeElement) ?? false) && ++tries < frames) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
