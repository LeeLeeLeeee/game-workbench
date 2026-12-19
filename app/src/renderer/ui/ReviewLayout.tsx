import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { ReadBar, ViewBar } from './ScreenHeader'
import { SidePanel, SideSlotHost } from './SidePanel'
import './layout.css'

/** 할 일's list, shown as the 목록 칸 of the review screen open inside 할 일 (nothing elsewhere). */
export const ReviewListContext = createContext<ReactNode>(null)

/**
 * 확인 화면 (Todo-Review.dc.html): 화면 머리, then 목록 칸 (in 할 일), the stage with 보기 줄 above and 읽는 줄 below, and the
 * side panel whose `foot` (다시 요청) stays at the bottom. Only the side panel scrolls.
 */
export function ReviewLayout({ head, view, stage, read, under, side, sideHead, notice, foot, wide = false, label = '결정', rootLabel, overlay, onSideUse, className, hideSide }: {
  head: ReactNode; view?: ReactNode; stage: ReactNode; read?: ReactNode; side: ReactNode; foot?: ReactNode
  /** Below the 읽는 줄, a fixed-height strip (이펙트 한 장's layer timeline, Effect-Sheet.dc.html). */
  under?: ReactNode
  /** Fixed above the side panel's scrolling body (스킬 화면's 값 · 공격 범위 · 에이전트 tabs). */
  sideHead?: ReactNode
  /** The 380px side panel (스킬 화면). */
  wide?: boolean
  /** The header actions' warnings and failures, at the side panel's top (SidePanel `notice`). */
  notice?: ReactNode
  /** Anything done in the side panel (SidePanel `onUse`). */
  onSideUse?: () => void
  /** Dialogs opened as modals (이름 변경, 삭제): outside the side panel, which the help hides (U2 review). */
  overlay?: ReactNode
  /** The stage's name (main landmark). */
  label?: string
  /** The whole screen as a named region (에셋 한 장); none inside 할 일, whose screen is the list's item. */
  rootLabel?: string
  className?: string
  hideSide?: boolean
}) {
  const list = useContext(ReviewListContext)
  return <SideSlotHost><div className={className ? `review-screen ${className}` : 'review-screen'} role={rootLabel ? 'region' : undefined} aria-label={rootLabel}>
    {head}
    <div className="workspace">
      {list}
      <main className="workspace-stage" aria-label={label}>
        {view !== undefined && <ViewBar>{view}</ViewBar>}
        <div className="stage-area">{stage}</div>
        {read !== undefined && <ReadBar>{read}</ReadBar>}
        {under}
      </main>
      <SidePanel label="옆 패널" footer={foot} head={sideHead} notice={notice} wide={wide} onUse={onSideUse} hideWhenIdle={hideSide}>{side}</SidePanel>
    </div>
    {overlay}
  </div></SideSlotHost>
}

const NARROW = '(max-width: 1279px)'
const onNarrow = (change: () => void): (() => void) => {
  const media = window.matchMedia(NARROW)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

/** The 1100px layout (Todo-Review-1100.dc.html): what does not fit the 보기 줄 moves to the 읽는 줄. */
export function useNarrow(): boolean {
  return useSyncExternalStore(onNarrow, () => window.matchMedia(NARROW).matches)
}
