import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import './layout.css'

export interface MoreItem { label: string; onSelect: () => void; disabled?: boolean }

/** 상태 한 줄: the bold state word, then what comes next (`다음: …` says when a grey 주 버튼 turns on). */
export interface ScreenStatus { word: string; rest?: ReactNode }

/**
 * 화면 머리 (Main.dc.html, 72px): 돌아가기 (the tab's name), 제목 with 종류·크기, 상태 한 줄; on the right 보조 버튼,
 * 더 보기, and the screen's one white 주 버튼, always last.
 */
export function ScreenHeader({ back, title, meta, status, actions, more, primary }: {
  back?: { label: string; onClick: () => void }
  title: ReactNode
  meta?: ReactNode
  status?: ScreenStatus | null
  actions?: ReactNode
  more?: readonly MoreItem[]
  primary?: ReactNode
}) {
  return <header className="screen-head">
    {back && <>
      <button type="button" className="screen-back" onClick={back.onClick}><Icon name="chevronLeft" />{back.label}</button>
      <span className="screen-head-rule" aria-hidden="true" />
    </>}
    <div className="screen-head-main">
      <div className="screen-head-title"><h1>{title}</h1>{meta && <span className="screen-head-meta">{meta}</span>}</div>
      {status && <p className="screen-head-status"><b>{status.word}</b>{status.rest && <span> · {status.rest}</span>}</p>}
    </div>
    <div className="screen-head-actions">
      {actions}
      {more && more.length > 0 && <MoreMenu items={more} />}
      {primary}
    </div>
  </header>
}

/** 더 보기: the screen's less used actions in one menu. */
export function MoreMenu({ items }: { items: readonly MoreItem[] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const menuId = useId()
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent): void => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key, true) }
  }, [open])
  return <div className="more-menu" ref={box}>
    <Button variant="icon" aria-label="더 보기" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      icon={<Icon name="more" />} onClick={() => setOpen((value) => !value)} />
    {open && <div id={menuId} role="menu" className="more-menu-list">
      {items.map((item) => <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
        onClick={() => { setOpen(false); item.onSelect() }}>{item.label}</button>)}
    </div>}
  </div>
}

/** 보기 줄 (40px) above the work stage: step and view tabs on the left, view toggles on the right. */
export function ViewBar({ children }: { children: ReactNode }) {
  return <div className="view-bar">{children}</div>
}

/** 읽는 줄 (36px) under the work stage: results and the play position. Fixed height; only its words change. */
export function ReadBar({ children }: { children: ReactNode }) {
  return <div className="read-bar">{children}</div>
}
