import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import './layout.css'

export interface MoreItem { label: string; onSelect: () => void; disabled?: boolean
  /** A view picked in a 보기 menu (menuitemradio). */
  checked?: boolean }

/** 상태 한 줄: the bold state word, then what comes next (`다음: …` says when a grey 주 버튼 turns on). */
export interface ScreenStatus { word: string; rest?: ReactNode
  /** Read out when it changes (스킬 화면: 에이전트 작업 중 → 내 차례). */
  live?: boolean
  wrap?: boolean }

/**
 * 화면 머리 (Main.dc.html, 72px): 돌아가기 (the tab's name), 제목 with 종류·크기, 상태 한 줄; on the right 보조 버튼,
 * 더 보기, and the screen's one white 주 버튼, always last.
 */
export function ScreenHeader({ back, title, meta, status, notice, actions, more, moreLabel, moreTriggerRef, primary }: {
  back?: { label: string; onClick: () => void }
  title: ReactNode
  meta?: ReactNode
  status?: ScreenStatus | null
  notice?: ReactNode
  actions?: ReactNode
  more?: readonly MoreItem[]
  /** The menu's name (Make-*.dc.html: 에셋 관리); 더 보기 by default. */
  moreLabel?: string
  moreTriggerRef?: RefObject<HTMLButtonElement | null>
  primary?: ReactNode
}) {
  return <header className="screen-head">
    {back && <>
      <button type="button" className="screen-back" onClick={back.onClick}><Icon name="chevronLeft" />{back.label}</button>
      <span className="screen-head-rule" aria-hidden="true" />
    </>}
    <div className="screen-head-main">
      <div className="screen-head-title"><h1>{title}</h1>{meta && <span className="screen-head-meta">{meta}</span>}</div>
      {status && <p className="screen-head-status" role={status.live ? 'status' : undefined} data-wrap={status.wrap || undefined}><b>{status.word}</b>{status.rest && <span> · {status.rest}</span>}</p>}
      {notice && <div className="screen-head-notice">{notice}</div>}
    </div>
    <div className="screen-head-actions">
      {actions}
      {more && more.length > 0 && <MoreMenu items={more} label={moreLabel} triggerRef={moreTriggerRef} />}
      {primary}
    </div>
  </header>
}

/**
 * 더 보기: the screen's less used actions in one menu. Opening it focuses the first item; ↑↓ move, Esc closes it and
 * gives the focus back to 더 보기. Keys in the menu stay in it (the screen's 1, R, Enter do not run behind it).
 */
export function MoreMenu({ items, label = '더 보기', text, triggerRef }: { items: readonly MoreItem[]; label?: string
  /** A text button instead of the ⋯ icon (a 보기 menu in the 보기 줄). */
  text?: string
  triggerRef?: RefObject<HTMLButtonElement | null> }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const ownTrigger = useRef<HTMLButtonElement>(null)
  const trigger = triggerRef ?? ownTrigger
  const menuId = useId()
  const entries = (): HTMLButtonElement[] => [...(list.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  useEffect(() => {
    if (!open) return
    // With every item off the menu itself takes the focus, so Esc and the screen's keys still stop here.
    const first = entries()[0]
    if (first) first.focus()
    else list.current?.focus()
    const away = (event: MouseEvent): void => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  const close = (): void => { setOpen(false); trigger.current?.focus() }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!open) return
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key === 'Tab') { setOpen(false); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const all = entries()
    if (all.length === 0) return
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(at + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus()
  }
  return <div className="more-menu" ref={box} onKeyDown={onKeyDown}>
    {text === undefined ? <Button ref={trigger} variant="icon" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      icon={<Icon name="more" />} onClick={() => setOpen((value) => !value)} />
      : <Button ref={trigger} variant="segment" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        icon={<Icon name="chevronDown" size={14} />} onClick={() => setOpen((value) => !value)}>{text}</Button>}
    {open && <div ref={list} id={menuId} role="menu" aria-label={label} tabIndex={-1} className="more-menu-list">
      {items.map((item) => <button key={item.label} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} tabIndex={-1} disabled={item.disabled}
        onClick={() => { close(); item.onSelect() }}>{item.label}</button>)}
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
