// The 3D screen and tabs take the height left under them and the note row: the bar and toolbar above change height
// with their captions, the note with its message. Inside 자세히 정하기 that is its panel's inside (2026-11-22: moved
// or made smaller, the bottom row stays in it), measured again whenever the panel changes size; else the window's.
// Measured after every render (the captions above change with it), and again once that render's layout has settled:
// observing the panel anew makes its one ResizeObserver report after layout (what a new observer per render did).
import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Under the note row (measured): its 8px gap and the page's 40px bottom padding. */
const FOOT = 48

/** Sets `--mk-work-h` on `editorRef`'s element after every render of the calling component. */
export function useWorkHeight(editorRef: RefObject<HTMLDivElement | null>, footRef: RefObject<HTMLDivElement | null>): void {
  const fitWork = (): void => {
    const el = editorRef.current
    if (el === null) return
    const panel = el.closest<HTMLElement>('.floating-panel-body')
    const foot = (footRef.current?.offsetHeight ?? 36) + FOOT
    const room =
      panel === null
        ? window.innerHeight - (el.getBoundingClientRect().top + window.scrollY)
        : panel.clientHeight - (el.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop)
    el.style.setProperty('--mk-work-h', `${Math.round(Math.min(900, Math.max(320, room - foot)))}px`)
  }
  const fitWorkRef = useRef(fitWork)
  fitWorkRef.current = fitWork
  const panelWatch = useRef<{ watch: ResizeObserver; panel: HTMLElement } | null>(null)
  useLayoutEffect(() => {
    fitWorkRef.current()
    const w = panelWatch.current
    if (w === null) return
    w.watch.unobserve(w.panel)
    w.watch.observe(w.panel)
  })
  useLayoutEffect(() => {
    const panel = editorRef.current?.closest<HTMLElement>('.floating-panel-body') ?? null
    const fit = (): void => fitWorkRef.current()
    window.addEventListener('resize', fit)
    if (panel !== null) {
      panelWatch.current = { watch: new ResizeObserver(fit), panel }
      panelWatch.current.watch.observe(panel)
    }
    return () => {
      window.removeEventListener('resize', fit)
      panelWatch.current?.watch.disconnect()
      panelWatch.current = null
    }
  }, [])
}
