import { useState } from 'react'
import type { Point } from '../../../shared/maker/projection'
import { DARK_INK, LIGHT_INK, type UiState } from '../../../shared/screenUi'
import { UiPiece, type ScreenLook } from './screenLook'
import type { Box } from './screenViews'
import './ScreenMenu.css'

// Same dimensions as screen_menu.gd, including the drop targets for shared end/again artwork.
export function menuPlace([width, height]: Point, settings: boolean) {
  const units = Math.max(1, Math.floor(Math.min(width / 480, height / 270)))
  const w = settings ? 192 : 160
  const left = Math.floor((width - w * units) / 2)
  const top = Math.floor(height / 2 - (settings ? 68 : 51) * units)
  const again = { left, top, width: w * units, height: (settings ? 140 : 96) * units }
  // On a small screen the edges give way, so the words stay on it.
  const endLeft = Math.max(0, left - 31 * units), endTop = Math.max(0, top - 43 * units)
  const end = { left: endLeft, top: endTop, width: Math.min(width, left + again.width + 31 * units) - endLeft,
    height: Math.min(height, top + again.height + 42 * units) - endTop }
  const pointer = { left: left - 24 * units, top, width: 24 * units, height: again.height }
  return { units, end, again, pointer }
}

const pauseRows = ['계속하기', '이 방 다시', '설정']
const settingsRows = ['소리 크기', '화면 흔들림과\n번쩍임 줄이기', '돌아가기']

export function ScreenMenu({ look, screen, settings, onPage }: {
  look: ScreenLook; screen: Point; settings: boolean; onPage?: (settings: boolean) => void
}) {
  const [selected, select] = useState(0)
  const [pressed, press] = useState(false)
  const [volume, setVolume] = useState(7)
  const [less, setLess] = useState(true)
  const { units, end, again } = menuPlace(screen, settings)
  const above = (again.top - end.top) / units, side = (again.left - end.left) / units
  const below = end.height / units - above - again.height / units
  const ink = look.ink('end') ?? LIGHT_INK
  const px = look.font ? look.pxWithin('text', '가', 1, 16) : 14
  const panel = look.used('end'), button = look.used('again')
  const pointer = look.used('pointer')
  const art = (used: NonNullable<typeof panel>, box: Box, state?: UiState) =>
    <UiPiece used={used} art={look.art} size={[box.width / units, box.height / units]} state={state} />
  function choose(index: number) {
    if (index === 2) onPage?.(!settings)
    if (settings && index === 1) setLess(!less)
  }
  function adjust(step: number) {
    setVolume(Math.max(0, Math.min(10, step)))
  }
  return <div className="gs-menu" onPointerUp={() => press(false)} onPointerLeave={() => press(false)}>
    <div className={panel ? 'drawn' : ''} style={{ left: end.left, top: end.top, width: end.width / units, height: end.height / units,
      transform: `scale(${units})`, color: ink, fontSize: px, ...look.text(px, ink, 0), lineHeight: '18px' }}>
      {panel && art(panel, end)}
      {above >= 16 && <div className="gs-menu-title" style={{ top: above * 24 / 43 - 9, color: ink === LIGHT_INK ? '#ffe19d' : ink }}><i />{settings ? '설정' : '일시정지'}<i /></div>}
      <div className="gs-menu-rows" style={{ inset: `${above}px ${side}px ${below}px` }}>
        {(settings ? settingsRows : pauseRows).map((words, index) => {
          const chosen = index === selected
          const state = chosen ? pressed ? 'pressed' : 'hover' : 'normal'
          const height = settings ? [54, 46, 28][index] : 28
          const color = look.ink('again', state) ?? (chosen ? DARK_INK : LIGHT_INK)
          return <button key={index} type="button" autoFocus={!!onPage && index === 0} tabIndex={onPage && chosen ? 0 : -1} data-state={state} aria-label={words}
            className={button ? 'drawn' : ''} style={{ height, color }}
            onPointerMove={() => select(index)} onPointerDown={() => { select(index); press(true) }}
            onClick={() => choose(index)} onKeyDown={event => {
              if (event.key === 'Escape' && settings) onPage?.(false)
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                const next = (selected + (event.key === 'ArrowUp' ? 2 : 1)) % 3
                select(next)
                event.currentTarget.parentElement?.querySelectorAll('button')[next].focus()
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
      {below >= 16 && <span className="gs-menu-keys" style={{ bottom: below * 22 / 42 - 9 }}>{look.shown(settings ? '←→ 조절 · Esc 뒤로' : '↑↓ 고르기 · Enter 결정')}</span>}
    </div>
  </div>
}
