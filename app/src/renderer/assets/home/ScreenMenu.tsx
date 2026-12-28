import { useState } from 'react'
import type { StartScreen } from '../../../shared/gameScreen'
import type { Point } from '../../../shared/maker/projection'
import { DARK_INK, LIGHT_INK, type UiState } from '../../../shared/screenUi'
import { UiPiece, type ScreenLook } from './screenLook'
import type { Box } from './screenViews'
import './ScreenMenu.css'

// Same dimensions as screen_menu.gd, including the drop targets for shared end/again artwork.
export function menuPlace([width, height]: Point, settings: boolean, canReturn = false, start?: StartScreen) {
  const units = Math.max(1, Math.floor(Math.min(width / 480, height / 270)))
  const beside = (again: Box) => ({ left: again.left - 24 * units, top: again.top, width: 24 * units, height: again.height })
  if (!settings && start) {
    const long = Array.from(start.play ?? '').length > 8
    const left = Math.floor(width / 2 + (Math.max(0, Math.min(98, width / units / 2 - 132)) - 72) * units)
    const top = Math.floor(height / 2 - (long ? 41 : 38) * units)
    const again = { left, top, width: 144 * units, height: (long ? 114 : 104) * units }
    // The title stands over the buttons, and closer to them on a small screen.
    const above = top / units, middle = Math.max(above - (long ? 46 : 49), Math.floor(above / 2))
    const wide = Math.min(264, width / units), high = Math.min(68, 2 * Math.min(middle, above - middle))
    const title = { left: left / units + 72 - wide / 2, top: middle - high / 2, width: wide, height: high }
    return { units, again, end: { left: 0, top: 0, width, height }, title, pointer: beside(again) }
  }
  const w = settings ? 192 : 160
  const left = Math.floor((width - w * units) / 2)
  const top = Math.floor(height / 2 - (settings || canReturn ? 68 : 51) * units)
  const again = { left, top, width: w * units, height: (settings ? 140 : canReturn ? 130 : 96) * units }
  // On a small screen the edges give way, so the words stay on it.
  const endLeft = Math.max(0, left - 31 * units), endTop = Math.max(0, top - 43 * units)
  const end = { left: endLeft, top: endTop, width: Math.min(width, left + again.width + 31 * units) - endLeft,
    height: Math.min(height, top + again.height + 42 * units) - endTop }
  return { units, end, again, pointer: beside(again) }
}

const pauseRows = ['계속하기', '이 방 다시', '설정']
const settingsRows = ['소리 크기', '화면 흔들림과\n번쩍임 줄이기', '돌아가기']

// Match screen_menu.gd, including titles with no spaces.
function wrap(words: string, limit: number): string {
  const letters = Array.from(words)
  if (letters.length <= limit) return words
  let cut = Math.ceil(letters.length / 2), best = limit + 1
  letters.forEach((letter, i) => {
    const distance = Math.abs(2 * i + 1 - letters.length)
    if (letter !== ' ' || i > limit || letters.length - i - 1 > limit || distance >= best) return
    cut = i
    best = distance
  })
  return letters.slice(0, cut).join('').trim() + '\n' + letters.slice(cut).join('').trim()
}

function StartWords({ initial, title, onSave, onDone }: {
  initial: string; title: boolean; onSave: (text: string) => void; onDone: () => void
}) {
  const [text, setText] = useState(initial)
  const limit = title ? 20 : 16
  const problem = Array.from(text.trim()).length > limit ? `${limit}자까지 쓸 수 있습니다` : title && !text.trim() ? '제목을 적으세요' : ''
  return <>
    <input autoFocus spellCheck={false} aria-label={title ? '게임 제목' : '시작 단추'} value={text} aria-invalid={!!problem}
      onFocus={event => event.currentTarget.select()} onChange={event => setText(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') onDone()
        else if (event.key === 'Enter' && !problem) event.currentTarget.blur()
        else if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && text !== initial) event.stopPropagation()
      }} onBlur={() => {
        const next = text.trim() || '시작'
        if (!problem && next !== initial) onSave(next)
        onDone()
      }} />
    {problem && <strong role="alert">{problem}</strong>}
  </>
}

export function ScreenMenu({ look, screen, settings, onPage, start, images, onStart }: {
  onStart?: (next: StartScreen) => void
  start?: StartScreen; images?: Record<string, string | null>
  look: ScreenLook; screen: Point; settings: boolean; onPage?: (settings: boolean) => void
}) {
  const [editing, edit] = useState<'title' | 'play'>()
  const [selected, select] = useState(0)
  const [pressed, press] = useState(false)
  const [volume, setVolume] = useState(7)
  const [less, setLess] = useState(true)
  const canReturn = !!look.layout.start && !look.layout.start.disabled
  const { units, end, again, title: titleBox } = menuPlace(screen, settings, canReturn, start)
  const opening = !!start && !settings
  const background = start?.background && images?.[start.background]
  const logo = start?.logo && images?.[start.logo]
  const title = wrap(start?.title ?? '', 11).split('\n')
  const rows = settings ? settingsRows : opening ? [wrap(start.play ?? '시작', 8), '설정', '끝내기']
    : canReturn ? [...pauseRows, '시작 화면으로'] : pauseRows
  const long = opening && rows[0].includes('\n')
  const ink = opening ? LIGHT_INK : look.ink('end') ?? LIGHT_INK
  const above = (again.top - end.top) / units, side = (again.left - end.left) / units
  const below = end.height / units - above - again.height / units
  const px = look.font ? look.pxWithin('text', '가', 1, 16) : 14
  const longest = Math.max(1, ...title.map(line => look.width(line, px)))
  const size = px * Math.max(1, Math.floor(Math.min((titleBox?.width ?? 264) / longest,
    Math.min(title.length > 1 ? 30 : 48, ((titleBox?.height ?? 68) + 4) / title.length - 4) / px)))
  const panel = opening ? undefined : look.used('end'), button = look.used('again')
  const pointer = look.used('pointer')
  const art = (used: NonNullable<typeof panel>, box: Box, state?: UiState) =>
    <UiPiece used={used} art={look.art} size={[box.width / units, box.height / units]} state={state} />
  function choose(index: number) {
    if (opening && index === 0 && onStart) edit('play')
    if (index === (opening ? 1 : 2)) onPage?.(!settings)
    if (settings && index === 1) setLess(!less)
  }
  function adjust(step: number) {
    setVolume(Math.max(0, Math.min(10, step)))
  }
  return <div className="gs-menu" onPointerUp={() => press(false)} onPointerLeave={() => press(false)}>
    {background && <div className="gs-start-back">
      <img className="gs-start-fill" alt="" src={background} /><img className="gs-start-bg" alt="" src={background} />
    </div>}
    <div className={opening ? 'drawn gs-start' : panel ? 'drawn' : ''} style={{ left: end.left, top: end.top, width: end.width / units, height: end.height / units,
      transform: `scale(${units})`, color: ink, fontSize: px, ...look.text(px, ink, 0), lineHeight: '18px' }}>
      {panel && art(panel, end)}
      {opening ? <div className="gs-start-title" style={{ ...titleBox, fontSize: size, lineHeight: `${size + 4}px` }}>
        {logo ? <img src={logo} alt="" /> : editing === 'title' ? <StartWords key={start.title} initial={start.title} title
          onSave={text => onStart?.({ ...start, title: text })} onDone={() => edit(undefined)} />
          : <button type="button" aria-label="게임 제목 고치기" onClick={() => edit('title')}>{look.shown(title.join('\n'))}</button>}
      </div> : above >= 16 && <div className="gs-menu-title" style={{ top: above * 24 / 43 - 9, color: ink === LIGHT_INK ? '#ffe19d' : ink }}><i />{settings ? '설정' : '일시정지'}<i /></div>}
      <div className="gs-menu-rows" style={opening ? { left: again.left / units, top: again.top / units, gap: long ? 7 : 10 } : { inset: `${above}px ${side}px ${below}px` }}>
        {rows.map((words, index) => {
          const chosen = index === selected
          const state = chosen ? pressed ? 'pressed' : 'hover' : 'normal'
          const height = settings ? [54, 46, 28][index] : long && index === 0 ? 44 : 28
          const color = look.ink('again', state) ?? (chosen ? DARK_INK : LIGHT_INK)
          if (opening && index === 0 && editing === 'play') return <div key={index} className="gs-start-edit" style={{ height, color }}>
            {button && art(button, { ...again, height: height * units }, state)}
            <StartWords key={start.play} initial={start.play ?? '시작'} title={false} onDone={() => edit(undefined)} onSave={text => {
              const next = { ...start }
              if (text === '시작') delete next.play
              else next.play = text
              onStart?.(next)
            }} />
          </div>
          return <button key={index} type="button" autoFocus={!!onPage && index === 0} tabIndex={onPage && chosen ? 0 : -1} data-state={state} aria-label={words}
            className={button ? 'drawn' : ''} style={{ height, color }}
            onPointerMove={() => select(index)} onPointerDown={() => { select(index); press(true) }}
            onClick={() => choose(index)} onKeyDown={event => {
              if (event.key === 'Escape' && settings) onPage?.(false)
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                const next = (selected + (event.key === 'ArrowUp' ? rows.length - 1 : 1)) % rows.length
                select(next)
                event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('button, input')[next]?.focus()
              }
              if (settings && selected === 0 && ['ArrowLeft', 'ArrowRight'].includes(event.key)) adjust(volume + (event.key === 'ArrowLeft' ? -1 : 1))
              if (['Enter', ' ', 'z'].includes(event.key)) { event.preventDefault(); press(true) }
            }} onKeyUp={event => {
              if (pressed && ['Enter', ' ', 'z'].includes(event.key)) { press(false); choose(selected) }
            }} onBlur={() => press(false)}>
            {button && art(button, { ...again, height: height * units }, state)}
            {chosen && <span className="gs-menu-tip" style={{ color: ink }}>{pointer && <UiPiece used={pointer} art={look.art} size={look.picture('pointer')?.size ?? [12, 12]} />}</span>}
            {settings && index === 0 ? <>
              <span className="gs-menu-sound">{look.shown(words)}<span>{volume * 10}%</span></span>
              <span className="gs-menu-meter" onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={event => { if (event.buttons === 1) adjust(Math.round(event.nativeEvent.offsetX / 15)) }}
                onClick={event => adjust(Math.round(event.nativeEvent.offsetX / 15))}>
                {Array.from({ length: 10 }, (_, i) => <i key={i} style={{ background: i < volume ? color : 'transparent' }} />)}
              </span>
            </> : settings && index === 1 ? <span className="gs-menu-less">{look.shown(words)}<span>{less ? '켬' : '끔'}</span></span>
              : <span>{look.shown(words)}</span>}
          </button>
        })}
      </div>
      {below >= 16 && <span className="gs-menu-keys" style={opening ? { left: titleBox?.left, width: titleBox?.width, top: (again.top + again.height) / units + Math.min(long ? 20 : 27, below / 2) - 9 }
        : { bottom: below * 22 / 42 - 9 }}>{look.shown(settings ? '←→ 조절 · Esc 뒤로' : '↑↓ 고르기 · Enter 결정')}</span>}
    </div>
  </div>
}
