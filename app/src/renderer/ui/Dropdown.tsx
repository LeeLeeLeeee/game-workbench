import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon'
import './dropdown.css'

interface Option { value: string; label: string; detail?: string; listDetail?: string; action?: () => void }
interface Props {
  id: string
  'aria-label': string
  value: string
  options: Option[]
  onChange: (value: string) => void
  onOpen?: () => void
  variant?: 'field' | 'game'
  disabled?: boolean
}

/** The popover escapes scroll containers. Keep its anchor in place and scroll only its own rows. */
function place(list: HTMLDivElement, anchor: HTMLInputElement, field: boolean): void {
  const rect = anchor.getBoundingClientRect()
  if (field) list.style.width = `${rect.width}px`
  const gap = 4
  const below = window.innerHeight - rect.bottom - 2 * gap
  const above = rect.top - 2 * gap
  const height = Math.min(241, list.scrollHeight + 2)
  const flip = below < height && above > below
  list.style.maxHeight = `${Math.min(241, Math.max(0, flip ? above : below))}px`
  list.style.top = `${flip ? rect.top - gap - list.offsetHeight : rect.bottom + gap}px`
  list.style.left = `${Math.max(gap, Math.min(rect.left, window.innerWidth - gap - list.offsetWidth))}px`
}

/** W96 clip: a long name is cut in the middle, so its last word (「2편」) and the detail after it stay readable; the whole text is the title. */
export function labelParts(label: string, detail?: string): { head: string; tail: string } {
  const cut = label.lastIndexOf(' ')
  const word = cut > 0 && label.length - cut <= 9 ? label.slice(cut) : ''
  const head = word ? label.slice(0, cut) : label
  return { head, tail: word + (detail ? ` · ${detail}` : '') }
}

function ShownLabel({ label, detail }: { label: string; detail?: string }) {
  const { head, tail } = labelParts(label, detail)
  return <span aria-hidden="true" className="wb-dropdown-label">
    <span className="wb-dropdown-head">{head}</span>{tail && <span className="wb-dropdown-tail">{tail}</span>}
  </span>
}

export function Dropdown({ id, 'aria-label': label, value, options, onChange, onOpen, variant = 'field', disabled }: Props) {
  const listId = useId()
  const trigger = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const query = useRef({ text: '', time: 0 })
  const [highlight, setHighlight] = useState<string | null>(null)
  const selected = options.find(option => option.value === value)
  const display = selected?.detail ? `${selected.label} · ${selected.detail}` : selected?.label ?? ''
  const open = !disabled && highlight !== null
  const index = options.findIndex(option => option.value === (highlight ?? value))

  useLayoutEffect(() => {
    if (open || !trigger.current) return
    trigger.current.value = display
    query.current = { text: '', time: 0 }
    setHighlight(null)
  }, [open, display])

  useLayoutEffect(() => {
    const anchor = trigger.current
    const popup = list.current
    if (!open || !popup || !anchor) return
    popup.showPopover()
    const reposition = () => place(popup, anchor, variant === 'field')
    reposition()
    const resize = new ResizeObserver(reposition)
    resize.observe(anchor)
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || anchor.contains(event.target) || popup.contains(event.target)) return
      setHighlight(null)
      // Leave focus on an outside control when it takes it; a click on the background returns to this field.
      requestAnimationFrame(() => { if (document.activeElement === document.body) anchor.focus({ preventScroll: true }) })
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      resize.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open, variant, options.length])

  useLayoutEffect(() => {
    const popup = list.current
    const row = popup?.children[index]
    if (!popup || !(row instanceof HTMLElement)) return
    const top = row.offsetTop - 4
    const bottom = row.offsetTop + row.offsetHeight + 4 - popup.clientHeight
    popup.scrollTop = Math.max(bottom, Math.min(top, popup.scrollTop))
  }, [open, index])

  function openList(next = value): void {
    setHighlight(next)
    if (!open) onOpen?.()
  }

  function choose(option: Option | undefined): void {
    if (!option) return
    setHighlight(null)
    if (option.action) option.action()
    else if (option.value !== value) onChange(option.value)
    trigger.current?.focus({ preventScroll: true })
  }

  function findText(text: string): void {
    const part = text.normalize().toLocaleLowerCase()
    if (!part) return
    const now = performance.now()
    const previous = now - query.current.time < 750 ? query.current.text : ''
    const find = (prefix: string, start: number) => {
      for (let i = 0; i < options.length; i++) {
        const option = options[(start + i) % options.length]
        if (option.label.normalize().toLocaleLowerCase().startsWith(prefix)) return option
      }
    }
    const match = previous && find(previous + part, Math.max(index, 0))
    query.current = { text: match ? previous + part : part, time: now }
    openList((match || find(part, index + 1))?.value ?? options[index]?.value ?? value)
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) { event.stopPropagation(); return }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const { key } = event
    if (key === 'Tab') { setHighlight(null); return }
    if (key === 'Escape' && !open) return
    event.stopPropagation()
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(key)) return
    event.preventDefault()
    if (key === 'Escape') { setHighlight(null); return }
    if (key === 'Enter' || key === ' ') {
      if (open) choose(options[index])
      else openList()
      return
    }
    if (!open) { openList(); return }
    const next = key === 'Home' ? 0 : key === 'End' ? options.length - 1 : index + (key === 'ArrowUp' ? -1 : 1)
    if (options[next]) setHighlight(options[next].value)
  }

  return <>
    <span className={`wb-dropdown wb-dropdown-${variant}`} data-open={open} data-disabled={!!disabled} title={display}>
      <ShownLabel label={selected?.label ?? ''} detail={selected?.detail} />
      <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} />
      {/* Native text input receives IME composition. The selected label stays visible during type-ahead. */}
      <input ref={trigger} id={id} role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open && index >= 0 ? `${listId}-${index}` : undefined}
        aria-autocomplete="none" autoComplete="off" spellCheck={false} disabled={disabled} defaultValue={display}
        onClick={() => { if (open) setHighlight(null); else openList() }} onKeyDown={keyDown} onBlur={() => setHighlight(null)}
        onCompositionEnd={event => {
          findText(event.data)
          event.currentTarget.value = display
        }} onInput={event => {
          const input = event.nativeEvent as InputEvent
          if (input.isComposing) return
          if (input.data) findText(input.data)
          event.currentTarget.value = display
        }} />
    </span>
    {open && <div ref={list} id={listId} popover="manual" role="listbox" aria-label={label} className="wb-dropdown-list">
      {options.map((option, i) => <div key={option.value} id={`${listId}-${i}`} role="option"
        aria-selected={option.value === value} data-active={i === index}
        onPointerMove={() => setHighlight(option.value)} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(option)}>
        <span className="wb-dropdown-label">{option.label}</span>
        {(option.listDetail ?? option.detail) && <span className="wb-dropdown-detail">{option.listDetail ?? option.detail}</span>}
        <span className="wb-dropdown-check">{option.value === value && <Icon name="check" size={14} />}</span>
      </div>)}
    </div>}
  </>
}
