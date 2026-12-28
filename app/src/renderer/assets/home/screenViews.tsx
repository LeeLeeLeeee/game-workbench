import { useState } from 'react'
import { DEFAULT_END_TEXT, END_AGAIN, MAX_END_TEXT } from '../../../shared/gameScreen'
import type { UiState } from '../../../shared/screenUi'
import type { Point } from '../../../shared/maker/projection'
import { textWidth, UiPiece, type ScreenLook } from './screenLook'

// The talk box and the end screen, where room_talk.gd and room_end.gd draw them.

export type Box = { left: number; top: number; width: number; height: number }
/** As hud_units in pixel_screen.gd. */
export const hudUnits = (screen: Point, pixel: boolean): number => pixel ? 1 : Math.max(1, Math.floor(Math.min(screen[0] / 480, screen[1] / 270)))
const TALK_WORDS = '여기에 인물이 하는 말이 나옵니다. 글자를 누르면 크기를 고를 수 있습니다.'

export function talkPlace(look: ScreenLook, screen: Point, pixel: boolean,
  talk?: { words: string; space: number; side?: number; fixed?: number }) {
  const units = hudUnits(screen, pixel)
  const padding = (!talk?.fixed && look.used('talk') ? Math.max(8, look.edge('talk') + 3) : 8) * units
  const px = look.px('talk', 12) * units
  const width = Math.min(screen[0] - 12 * units, 440 * units)
  const side = (talk?.side ?? 0) * units
  const room = width - padding * 3 - (side ? side + padding : 0)
  const lines = (talk?.words ?? TALK_WORDS).split('\n').flatMap(line => look.wrapped(line, px, room))
  const row = (look.font ? look.height(px) : Math.ceil(look.ascent(px)) + Math.ceil(look.descent(px))) + 4 * units
  const fixed = (talk?.fixed ?? 0) * units
  const space = fixed || (talk?.space ?? screen[1]) - 12 * units
  const limit = Math.max(1, Math.min(4, Math.floor((space - padding * 2) / row)))
  const height = fixed || Math.ceil((Math.max(side, Math.min(lines.length, limit) * row) + padding * 2) / units) * units
  return { units, padding, px, row, lines, limit, box: { left: Math.round((screen[0] - width) / 2), top: 6 * units, width, height } satisfies Box }
}

export function TalkScreen({ look, screen, pixel, selected, onText }: { look: ScreenLook; screen: Point; pixel: boolean; selected: boolean; onText: () => void }) {
  const { units, padding, px, row, lines, box } = talkPlace(look, screen, pixel)
  const used = look.used('talk')
  const color = look.ink('talk') ?? '#f4ead6'
  return <div className={`gs-talk${used ? '' : ' plain'}`} style={{ ...box, borderWidth: used ? 0 : units }}>
    {used && <UiPiece used={used} art={look.art} size={[box.width / units, box.height / units]} zoom={units} />}
    <button type="button" className="gs-text" aria-label="대사 글자" aria-pressed={selected} disabled={!look.font} onClick={onText}
      style={{ left: padding - (used ? 0 : units), top: padding - (used ? 0 : units), fontSize: px, color, ...look.text(px, color, 0), lineHeight: `${row}px` }}>{lines.join('\n')}</button>
  </div>
}

export function endPlace(look: ScreenLook, text: string, screen: Point, pixel: boolean) {
  const units = hudUnits(screen, pixel)
  const middle: Point = [screen[0] / 2, screen[1] / 2]
  const panel = look.used('end')
  const padding = panel ? (look.edge('end') + 10) * units : 0
  const room = screen[0] - 2 * (8 * units + padding)
  const usual = 24 * units
  const px = look.font ? look.pxWithin('end', text, units, room) : Math.floor(usual * Math.min(1, room / textWidth(text, usual)))
  const againPx = look.px('text', 12) * units
  const baseline = middle[1] - 8 * units, againLine = middle[1] + 32 * units
  const againWidth = look.width(END_AGAIN, againPx)
  // As _on_dots in room_end.gd.
  const onDots = (left: number, top: number, width: number, height: number): Box => ({
    left: Math.floor(left / units) * units, top: Math.floor(top / units) * units, width: Math.ceil(width / units) * units, height: Math.ceil(height / units) * units })
  const edge = look.edge('again') * units, side = edge + 6 * units
  const words: Box = { left: middle[0] - againWidth / 2, top: againLine - look.ascent(againPx), width: againWidth, height: look.height(againPx) }
  const again = onDots(words.left - side, words.top - edge, words.width + side * 2, words.height + edge * 2)
  const button = look.used('again')
  const bottom = Math.max(againLine + look.descent(againPx), button ? again.top + again.height : 0)
  const width = Math.max(look.width(text, px), againWidth, button ? again.width : 0) + 2 * padding
  const top = baseline - look.ascent(px) - padding
  return { units, panel, button, px, againPx, baseline, words, again, box: onDots(middle[0] - width / 2, top, width, bottom + padding - top),
    shrunk: px < look.px('end', 24) * units }
}

/** The line is changed by pressing it. */
export function EndScreen({ look, text, screen, pixel, disabled, onChange, onText }: {
  look: ScreenLook; text: string; screen: Point; pixel: boolean; disabled: boolean; onChange: (text: string) => void; onText: () => void
}) {
  const [words, setWords] = useState(text)
  const [state, setState] = useState<UiState>('normal')
  const { units, panel, button, px, againPx, baseline, words: againWords, again, box } = endPlace(look, words || DEFAULT_END_TEXT, screen, pixel)
  const line = (top: number, size: number) => ({ top, fontSize: size, height: size, WebkitTextStrokeWidth: 4 * units })
  const ink = look.ink('end') ?? '#fff'
  const plain = panel ? { color: ink, WebkitTextStrokeWidth: 0 } : {}
  const title = look.font ? { top: baseline - look.ascent(px), height: look.height(px), ...look.text(px, ink, panel ? 0 : units) }
    : { ...line(baseline - px * 0.86, px), ...plain }
  const againInk = button ? look.ink('again', state) ?? '#fff' : ink
  const againStyle = look.font ? { top: againWords.top, height: againWords.height, ...look.text(againPx, againInk, panel || button ? 0 : units) }
    : { ...line(screen[1] / 2 + 32 * units - againPx * 0.86, againPx), ...(button ? { color: againInk, WebkitTextStrokeWidth: 0 } : plain) }
  return <div className="gs-end">
    {panel && <span className="gs-end-box" style={{ left: box.left, top: box.top }}><UiPiece used={panel} art={look.art} size={[box.width / units, box.height / units]} zoom={units} /></span>}
    <input aria-label="끝 화면의 글" value={words} placeholder={DEFAULT_END_TEXT} maxLength={MAX_END_TEXT} readOnly={disabled} spellCheck={false}
      style={title} onFocus={onText} onChange={(event) => setWords(event.target.value)}
      onBlur={() => { setWords(words.trim() || DEFAULT_END_TEXT); onChange(words) }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') event.currentTarget.blur()
        else if (event.key === 'Escape') setWords(text)
        // Typing not saved yet is taken back here, not in the whole screen.
        else if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ' && words !== text) event.stopPropagation()
      }} />
    {button && <span className="gs-end-box again" style={{ left: again.left, top: again.top }}
      onPointerEnter={event => setState(event.buttons & 1 ? 'pressed' : 'hover')} onPointerLeave={() => setState('normal')}
      onPointerDown={event => { if (event.button === 0) setState('pressed') }} onPointerUp={() => setState('hover')} onPointerCancel={() => setState('normal')}>
      <UiPiece used={button} art={look.art} size={[again.width / units, again.height / units]} zoom={units} state={state} /></span>}
    <span className="gs-end-again" style={againStyle}>{button ? END_AGAIN : `▸ ${END_AGAIN}`}</span>
  </div>
}
