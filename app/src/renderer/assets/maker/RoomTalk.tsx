import { useState } from 'react'
import { MAX_TALK_LENGTH, MAX_TALK_LINES, type MapTalk } from '../../../shared/maker/map'
import type { RoomSnapshot } from '../../../shared/maker/room'
import { Button } from '../../ui'
import { roomAssetName, RoomThumb } from './RoomPlacementPanel'
import { withLine } from './talkEdit'

/** W163 J3: what the picked character says, written in its own speech bubble. Undefined: it says nothing. */
export function RoomTalk({ talk, asset, room, disabled, change }: {
  talk: MapTalk | undefined; asset: string; room: RoomSnapshot; disabled: boolean; change: (next: MapTalk | undefined) => void
}) {
  const [page, setPage] = useState(0)
  const [faces, setFaces] = useState(false)
  const lines = talk?.lines ?? [], shown = Math.min(page, lines.length)
  const face = talk?.face ? room.actors[talk.face]?.image : undefined
  const setFace = (name: string | undefined) => {
    setFaces(false)
    if (talk && name !== talk.face) change({ lines: talk.lines, ...(name && { face: name }) })
  }
  return <section className="room-talk" aria-label="말풍선">
    <button type="button" className="room-talk-face" disabled={disabled || !talk} aria-expanded={faces} title={talk ? '초상 고르기' : '대사를 먼저 적으세요'}
      aria-label={`초상 · ${talk?.face ? roomAssetName(room, { kind: 'actor', name: talk.face }) : '없음'}`} onClick={() => setFaces(!faces)}>
      {face ? <RoomThumb image={face} size={40} /> : '초상'}
    </button>
    <textarea key={`${shown}:${lines[shown] ?? ''}`} aria-label="대사" rows={2} maxLength={MAX_TALK_LENGTH} placeholder="대사 적기" autoFocus={!talk} disabled={disabled} defaultValue={lines[shown] ?? ''}
      onBlur={(event) => {
        const next = withLine(talk, shown, event.currentTarget.value)
        if (next !== talk) change(next)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') event.currentTarget.value = lines[shown] ?? ''
        if (event.key !== 'Escape' && !(event.key === 'Enter' && !event.shiftKey)) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.blur()
      }} />
    <span className="room-talk-pages">
      <button type="button" aria-label="앞 대사" disabled={shown === 0} onClick={() => setPage(shown - 1)}>‹</button>
      <span>{shown + 1} / {Math.max(lines.length, shown + 1)}</span>
      <button type="button" aria-label="다음 대사" disabled={shown >= lines.length - 1} onClick={() => setPage(shown + 1)}>›</button>
      <button type="button" aria-label="대사 더하기" disabled={disabled || !talk || lines.length >= MAX_TALK_LINES} onClick={() => setPage(lines.length)}>＋</button>
    </span>
    {faces && <span className="room-talk-faces" role="group" aria-label="초상 고르기">
      <Button aria-pressed={!talk?.face} disabled={disabled} onClick={() => setFace(undefined)}>없음</Button>
      {[asset, ...Object.keys(room.actors).filter((name) => name !== asset)].map((name) => {
        const image = room.actors[name]?.image, title = roomAssetName(room, { kind: 'actor', name })
        return image && <button key={name} type="button" className="room-talk-face" disabled={disabled} aria-label={title} title={title} aria-pressed={talk?.face === name}
          onClick={() => setFace(name)}><RoomThumb image={image} size={32} /></button>
      })}
    </span>}
  </section>
}
