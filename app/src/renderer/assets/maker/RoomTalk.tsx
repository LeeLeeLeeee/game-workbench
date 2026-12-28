import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MAX_TALK_LENGTH, MAX_TALK_LINES, talkRows, type MapTalk, type TalkAfter } from '../../../shared/maker/map'
import { roomPreview, type roomFrame, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { calm, Expressions, faceName, FaceThumb, TalkScreen } from '../Portrait'
import { roomAssetName, RoomThumb } from './RoomThumb'
import { bodyChoices, bodyPose, TalkBodies, useBodies, type Role } from './TalkBodies'
import { afterLine, talkFace, withLine, type AfterSlot } from './talkEdit'

export function RoomTalk({ gameId, actor, map, room, frame, title, disabled, change, close }: {
  gameId: string; actor: RoomPlacement['actors'][number]; map: RoomPlacement; room: RoomSnapshot; frame: ReturnType<typeof roomFrame>
  title: string; disabled: boolean; change: (next: MapTalk | undefined) => void; close: () => void
}) {
  const { talk, asset } = actor
  const [index, select] = useState(0)
  const [faces, setFaces] = useState(false)
  const [playing, play] = useState(false)
  const [replay, restart] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const lines = talk?.lines ?? []
  const at = Math.min(index, lines.length)
  const [text, edit] = useState(lines[at] ?? '')
  const draft = withLine(talk, at, text)
  const rows = talkRows(talk ?? { lines })
  const [pendingBubble, setPendingBubble] = useState(false)
  const bubble = rows[at]?.bubble ?? (at === lines.length && pendingBubble)
  if (draft && text.trim() && at === lines.length && pendingBubble) {
    const list = talkRows(draft)
    list[at] = { ...list[at], bubble: true }
    draft.lineMotions = list
  }
  const start = Math.floor(at / 5) * 5
  const count = Math.max(lines.length, at + 1)
  const face = talk?.face ? room.actors[talk.face] : undefined
  const info = face?.portrait
  const head = useMemo(() => face && !face.portrait ? talkFace(face.image) : null, [face])
  const side = head?.width ?? 0
  const size = side ? side * Math.floor(56 / side) : 0
  const motions = face?.expressions ?? []
  const expression = (i: number) => motions.find(m => m.name === (rows[i]?.motion ?? calm)) ?? motions.find(m => m.name === calm)
  const current = expression(at)
  const [width, height] = room.viewport
  const large = !!info && (talk?.portrait ? talk.portrait === 'large' : width >= 480 && height >= 270)
  const hero = map.actors.find(a => a.tag === 'player')
  const bodies = useBodies(gameId, hero?.asset, asset)
  const [picker, pick] = useState<Role>()
  const [hover, show] = useState<string>()
  const chosen = (role: Role) => picker === role && hover !== undefined ? hover : rows[at]?.[role]
  const [afterTab, setAfterTab] = useState(false)
  const [previewMode, setPreview] = useState<'during' | 'idle' | 'move'>('idle')
  const [writing, setWriting] = useState(false)
  const again = draft?.again
  const oneLine = writing || typeof again === 'object'
  const after = rows[at]?.after
  const changedHero = after?.hero && after.hero.asset !== hero?.asset
  const previewAfter = afterTab && !playing && previewMode !== 'during'
  const prior = rows.slice(0, at + Number(previewAfter)).map(row => row.after)
  const travel = prior.filter(change => change?.hero?.asset === hero?.asset).map(change => change?.hero)
  const rest = prior.findLast(change => change?.speakerIdle)?.speakerIdle
  const state = previewAfter && previewMode === 'move' ? 'move' : 'idle'
  const heroMotion = (!previewAfter && chosen('heroMotion')) || travel.findLast(change => change?.[state])?.[state]
  const speakerMotion = (!previewAfter && chosen('speakerMotion')) || rest || (previewAfter ? actor.idleMotion : undefined)
  const smooth = room.actors[asset]?.display === 'smooth' || (hero && room.actors[hero.asset]?.display === 'smooth')
  const roles = ['heroMotion', 'speakerMotion'] as const
  const person = (role: Role) => role === 'heroMotion' ? hero?.asset : asset
  const choices = (role: Role) => bodyChoices(bodies[person(role) ?? ''])
  const loaded = Object.keys(bodies).length > 0
  const missing = (role: Role, name?: string) => loaded && name && !choices(role).some(m => m.name === name)
  /** What the game skips: a motion that is gone, or a change for another player. */
  const lostAfter = ({ hero: change, speakerIdle }: TalkAfter) => missing('speakerMotion', speakerIdle) ||
    (change && (change.asset !== hero?.asset || missing('heroMotion', change.idle) || missing('heroMotion', change.move)))
  const owner = picker && person(picker)
  function menu(role?: Role) {
    pick(role)
    show(undefined)
    setFaces(false)
  }
  function setBody(role: Role, name?: string) {
    if (!draft || !text.trim()) return
    menu()
    const list = talkRows(draft)
    const row = { ...list[at] }
    if (name) row[role] = name
    else delete row[role]
    list[at] = row
    const next = { ...draft, lineMotions: list }
    if (!list.some(r => r.motion || r.bubble || r.heroMotion || r.speakerMotion || r.after)) {
      const { lineMotions, ...plain } = next
      return save(plain)
    }
    save(next)
  }
  // Where the picture shows the speaker: raised on a high floor and moved in a turned room. Its hands come after it.
  const body = frame.sprites.find(sprite => sprite.kind === 'actor' && sprite.index === map.actors.indexOf(actor))
  const [x, y] = bubble ? body?.screenAt ?? actor.at : hero?.at ?? actor.at
  const pose = bubble && speakerMotion ? bodyPose(map, room, frame, bodies[asset], actor, hero, speakerMotion) : undefined
  const standing = room.actors[asset]?.visibleBounds?.height ?? room.actors[asset]?.image.height ?? 0
  // As _play_body in room_talk.gd: sparks far over the head lift the bubble by the body's own height at most.
  const speakerHeight = (pose && pose.motion.paintedTop !== undefined
    ? Math.min(pose.ground - pose.motion.paintedTop, standing * 2)
    : standing) * actor.scale
  const picture = room.actors[asset], bounds = picture?.visibleBounds
  // As _body in room_talk.gd: the painted width around the middle of the picture.
  const speakerWidth = bounds ? 2 * Math.max(picture.image.width / 2 - bounds.left, bounds.right - picture.image.width / 2) * actor.scale : body?.width
  const heroHeight = hero ? (room.actors[hero.asset]?.visibleBounds?.height ?? 0) * hero.scale : 0
  const offset = (pos: number, size: number, total: number) => Math.round(total < size ? (total - size) / 2 : Math.max(0, Math.min(pos - size / 2, total - size)))
  const sx = offset(x, width, frame.ground.width), sy = offset(y, height, frame.ground.height)
  const preview = useMemo(() => roomPreview(frame.ground, frame.sprites), [frame.ground, frame.sprites])
  const background = useMemo(() => <canvas width={width} height={height} ref={canvas => {
    const { image, geometry } = preview
    canvas?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
      -sx - geometry.origin[0], -sy - geometry.origin[1])
  }} />, [width, height, sx, sy, preview])

  useLayoutEffect(() => {
    dialog.current?.showModal()
    if (!talk) input.current?.focus()
  }, [])
  const nextLine = useCallback(() => {
    if (at + 1 >= lines.length) return play(false)
    select(at + 1)
    edit(lines[at + 1])
  }, [at, lines])
  function save(next: MapTalk | undefined) {
    if (next !== talk) change(next)
  }
  function go(i: number, next = draft) {
    menu()
    play(false)
    setPendingBubble(false)
    save(next)
    const target = !text.trim() && lines[at] && i > at ? i - 1 : i
    select(target)
    edit(next?.lines[target] ?? '')
    input.current?.focus()
  }
  function move(by: number) {
    if (!draft || !text.trim()) return
    const list = talkRows(draft)
    list.splice(at + by, 0, ...list.splice(at, 1))
    go(at + by, { ...draft, lines: list.map(r => r.line), ...(draft.lineMotions && { lineMotions: list }) })
  }
  function choose(name: string) {
    if (!draft || !text.trim()) return
    const list = talkRows(draft)
    list[at] = { ...list[at], motion: name === calm ? null : name }
    save({ ...draft, lineMotions: list })
    restart(replay + 1)
  }
  function setMode(useBubble: boolean) {
    if (useBubble === bubble) return
    setPendingBubble(useBubble)
    if (!draft || !text.trim()) return
    const list = talkRows(draft)
    const { bubble: previous, ...row } = list[at]
    list[at] = { ...row, ...(useBubble && { bubble: true }) }
    save({ ...draft, lineMotions: list })
  }
  function repeat(mode: MapTalk['again'], editing = false) {
    if (!draft) return
    setWriting(editing)
    const { again, ...plain } = draft
    save(mode ? { ...plain, again: mode } : plain)
  }
  function field(slot: AfterSlot, role: Role, value?: string) {
    const title = slot === 'move' ? '걷기' : '대기'
    const options = choices(role)
    const gone = missing(role, value)
    return <label>{title}<select aria-label={(role === 'heroMotion' ? '주인공 ' : '상대 ') + title}
      disabled={disabled || playing || !text.trim()} value={value ?? ''} onChange={e => {
        if (!draft) return
        setPreview(slot === 'move' ? 'move' : 'idle')
        save(afterLine(draft, at, hero?.asset, slot, e.target.value))
      }}>
      <option value="">그대로</option>
      {gone && <option disabled value={value}>{value} · 없어진 동작</option>}
      {[true, false].map(loop => {
        const group = options.filter(m => (m.loop !== false) === loop)
        return group.length > 0 && <optgroup key={String(loop)} label={loop ? '되풀이' : '한 번 · 끝에서 멈춤'}>
          {group.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
        </optgroup>
      })}
    </select></label>
  }
  function finish() {
    save(draft)
    close()
  }
  const label = (name: string) => roomAssetName(room, { kind: 'actor', name })
  return <dialog className="pt-dialog" ref={dialog} aria-label="말하기" onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); if (picker) return menu(); finish() }}>
    <header><strong>‹ {title}</strong> 말하기 <span>대사 {start + 1}–{Math.min(start + 5, count)} / {count}</span>
      <button disabled={!draft} onClick={() => {
        if (playing) return play(false)
        go(0)
        restart(replay + 1)
        play(true)
      }}>{playing ? '■ 멈추기' : '▶ 이어 보기'}</button>
      <button onClick={finish}>닫기</button></header>
    <div className={'pt-stage' + (smooth ? ' pt-smooth' : '') + (previewAfter ? ' pt-after-preview' : '')}>
    <TalkScreen {...{ gameId, width, height, info, large, replay }}
      background={heroMotion || speakerMotion ? <TalkBodies key={at + '-' + replay} {...{ map, room, frame, actor, hero, bodies, heroMotion, speakerMotion, sx, sy, loop: previewAfter, standing: !!speakerMotion && (previewAfter || !chosen("speakerMotion")) }} /> : background} motion={current}
      bubble={bubble ? { words: text, more: at + 1 < count, speaker: { x: x - sx, width: speakerWidth, top: y - sy - speakerHeight, bottom: y - sy } } : undefined}
      legacyFace={size ? { size, picture: <RoomThumb display={face?.display} image={head!} size={size} /> } : undefined}
      reading={playing ? { words: text, index: at, space: Math.max(y - sy - heroHeight, height - y + sy), next: nextLine } : undefined}
      left={(x + actor.at[0]) / 2 - sx >= width / 2} above={y - sy - heroHeight > height - y + sy}>
      <textarea ref={input} aria-label="대사" placeholder="대사 적기" maxLength={MAX_TALK_LENGTH} value={text}
        disabled={disabled} onChange={event => edit(event.target.value)}
        onBlur={event => { if (!event.relatedTarget && text.trim()) save(draft) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.key !== 'Enter' || event.shiftKey) return
          event.preventDefault()
          go(at)
        }} />
    </TalkScreen>
    {afterTab && !playing && <nav className="pt-compare">{(['during', 'idle', 'move'] as const).map(mode =>
      <button key={mode} aria-pressed={previewMode === mode} onClick={() => setPreview(mode)}>
        {mode === 'during' ? '대사 중' : mode === 'idle' ? '넘긴 뒤 · 대기' : '넘긴 뒤 · 걷기'}</button>)}</nav>}
    </div>
    <aside className="pt-controls">
      <strong>{at + 1}번째 대사</strong>
      <div className="pt-modes pt-tabs">{[false, true].map(mode =>
        <button key={String(mode)} aria-pressed={mode === afterTab} disabled={playing} onClick={() => {
          menu()
          setAfterTab(mode)
          setPreview('idle')
        }}>{mode ? '이 대사 뒤로' : '이 대사 중'}</button>)}</div>
      {afterTab ? <div className="pt-after">
        <small>이 줄을 넘기면 다른 방에 가도 동작이 유지됩니다.</small>
        {roles.map(role => {
          const name = person(role), image = name && room.actors[name]
          if (!image) return null
          return <section key={role}>
            <strong><RoomThumb display={image.display} image={image.image} size={30} />
              {role === 'heroMotion' ? '주인공' : '상대'} · {label(name)}</strong>
            {role === 'heroMotion' ? <>
              {changedHero && <small>주인공이 바뀌어 앞서 고른 동작은 쓰지 않아요.</small>}
              {field('idle', role, changedHero ? undefined : after?.hero?.idle)}
              {field('move', role, changedHero ? undefined : after?.hero?.move)}
            </> : field('speakerIdle', role, after?.speakerIdle)}
          </section>
        })}
        <section>
          <strong>다시 말을 걸면</strong>
          <div className="pt-repeat">{(['same', 'line', 'off'] as const).map(mode =>
            <button key={mode} disabled={disabled || playing || !draft} aria-pressed={mode === (oneLine ? 'line' : again ?? 'same')}
              onClick={() => {
                if (mode === 'line' && oneLine) return
                repeat(mode === 'off' ? 'off' : undefined, mode === 'line')
              }}>
              {mode === 'same' ? '같은 대사' : mode === 'line' ? '한 줄만' : '말 걸지 않음'}</button>)}</div>
          {oneLine && <input aria-label="다시 걸 때 대사" autoFocus disabled={disabled || playing || !draft}
            placeholder="두 번째부터 할 말" maxLength={MAX_TALK_LENGTH} value={typeof again === 'object' ? again.line : ''}
            onChange={e => repeat(e.target.value.trim() ? { line: e.target.value } : undefined, true)} />}
          {oneLine && !again && <small>한 줄을 적어 주세요. 비워 두면 같은 대사가 나옵니다.</small>}
          {!oneLine && !again && rows.some(row => row.after) && <small>바뀐 모습으로 같은 대사와 동작을 다시 합니다.</small>}
        </section>
      </div> : <>
      <div className="pt-modes">{[false, true].map(mode =>
        <button key={String(mode)} aria-pressed={bubble === mode} disabled={disabled || playing} onClick={() => setMode(mode)}>
          <svg viewBox="0 0 62 36" width="62" height="36" fill="#a5d7b6" aria-hidden="true">
            <rect x=".5" y=".5" width="61" height="35" fill="none" stroke="#999" rx="2" />
            <g transform={mode ? 'translate(19,24)' : 'translate(31,10)'}><circle r="4"/><path d="M-6 9Q-6 4 0 4T6 9Z"/></g>
            <path fill="#ffe1a0" d={mode ? 'M13 5H51V18H23L19 22V18H13Z' : 'M4 19H58V31H4Z'}/>
          </svg>{mode ? '말풍선' : '대화 상자'}
        </button>)}</div>
      <div className="pt-modes pt-actors">
        {roles.map(role => {
          const name = person(role), picture = name && room.actors[name]
          if (!picture) return null
          const value = rows[at]?.[role]
          const hint = (role === 'heroMotion' ? '주인공' : '상대') + ' 동작 · ' + label(name) + ' · ' + (value ?? '없음')
          return <button key={role} aria-label={hint} title={hint} aria-expanded={picker === role}
            disabled={disabled || playing || !text.trim()} onClick={() => menu(picker === role ? undefined : role)}>
            <RoomThumb display={picture.display} image={picture.image} size={32} />
            <span>{label(name)}<small>{missing(role, value) ? '없어진 동작' : value ?? '몸 동작'} ▾</small></span>
          </button>
        })}
        {picker && owner && <div role="group" aria-label="몸 동작" className="pt-faces pt-poses" onMouseLeave={() => show(undefined)}>
          <strong>{label(owner)} · 몸 동작</strong>
          {missing(picker, rows[at]?.[picker]) && <small>‘{rows[at][picker]}’ 동작이 없어요. 다시 고르세요.</small>}
          {choices(picker).map(m =>
            <button key={m.name} aria-pressed={rows[at]?.[picker] === m.name} onMouseEnter={() => show(m.name)}
              onFocus={() => show(m.name)} onClick={() => setBody(picker, m.name)}>
              <FaceThumb motion={m} size={54} />{m.name}</button>)}
          <button aria-pressed={!rows[at]?.[picker]} onMouseEnter={() => show('')} onFocus={() => show('')} onClick={() => setBody(picker)}>없음</button>
        </div>}
      </div>
      <button disabled={disabled || playing || !text.trim()} aria-label={'초상 · ' + (talk?.face ? label(talk.face) : '없음')} aria-expanded={faces} onClick={() => { menu(); setFaces(!faces) }}>
        {face && <RoomThumb display={face.display} image={face.image} size={40} />}초상 · {talk?.face ? label(talk.face) : '없음'} ▾</button>
      <small>초상 · 대화 상자에 나옴</small>
      {faces && <div role="group" aria-label="초상 고르기" className="pt-faces">
        {['', asset, ...Object.keys(room.actors).filter(n => n !== asset)].map(name =>
          <button key={name} disabled={disabled || playing || !text.trim()} onClick={() => {
            const next = draft
            setFaces(false)
            if (next) save(name === talk?.face ? next : { lines: next.lines, ...(next.again && { again: next.again }), ...(name && { face: name }),
              ...(next.lineMotions?.some(row => row.bubble || row.heroMotion || row.speakerMotion || row.after) && { lineMotions: talkRows(next).map(row => ({ ...row, motion: null })) }) })
          }}>{room.actors[name] && <RoomThumb display={room.actors[name].display} image={room.actors[name].image} size={38} />}{name ? label(name) : '없음'}</button>)}
      </div>}
      {info && !bubble && <><div className="pt-modes">{(['large', 'box'] as const).map(mode =>
        <button key={mode} aria-pressed={large === (mode === 'large')} disabled={disabled || playing || !text.trim()} onClick={() => {
          const next = draft
          if (next) save({ ...next, portrait: mode })
        }}>
          <svg viewBox="0 0 62 36" width="62" height="36" fill="#a5d7b6">
            <rect x=".5" y=".5" width="61" height="35" fill="none" stroke="#999" rx="2" />
            {mode === 'large' && <><circle cx="17" cy="12" r="7"/><path d="M7 27Q7 17 17 17T27 27Z"/></>}
            <rect x="4" y={mode === 'large' ? 25 : 16} width="54" height={mode === 'large' ? 8 : 16} fill="#dfbf65" rx="1" />
            {mode === 'box' && <g fill="#253d32"><circle cx="12" cy="24" r="6"/><path d="M24 21h28v2H24zm0 5h18v2H24z"/></g>}
          </svg>{mode === 'large' ? '크게' : '상자 안'}
        </button>)}</div>
        <Expressions motions={motions} info={info} selected={current?.name ?? calm} choose={choose} disabled={disabled || playing || !text.trim()} />
      </>}
      </>}
    </aside>
    <div className="pt-lines">
      <button aria-label="앞 대사" disabled={!start} onClick={() => go(start - 5)}>‹</button>
      {Array.from({ length: Math.min(5, count - start) }, (_, j) => {
        const i = start + j, m = expression(i)
        return <div key={i}>
          <button className="pt-card" aria-pressed={i === at} onClick={() => go(i)}>
            <span>{i + 1}　{(i === at ? bubble : rows[i]?.bubble) ? '말풍선' : m ? <><FaceThumb motion={m} info={info} size={26}/>{faceName(m.name)}</> : '대화 상자'}{rows[i]?.after && (lostAfter(rows[i].after) ? ' · ⚠ 이후 동작 변경' : ' · 이후 동작 변경')}</span>
            <b>{(i === at ? text : lines[i]) || '대사 적기'}</b>
            {(rows[i]?.heroMotion || rows[i]?.speakerMotion) && <span className="pt-actions">{roles.map(role => {
              const name = person(role), value = rows[i][role]
              if (!value) return null
              const picture = name && room.actors[name]
              return <span key={role} title={(name ? label(name) : '주인공') + ' · ' + value}>
                {picture && <RoomThumb display={picture.display} image={picture.image} size={24} />}
                <small>{missing(role, value) && '⚠ '}{value}</small>
              </span>
            })}</span>}
          </button>
          {i === at && !playing && <div className="pt-order">
            <button aria-label="앞으로" disabled={disabled || !i} onClick={() => move(-1)}>◀</button>
            <button aria-label="뒤로" disabled={disabled || i + 1 >= lines.length} onClick={() => move(1)}>▶</button>
            <button aria-label="대사 지우기" disabled={disabled} onClick={() => go(Math.max(0, Math.min(i, lines.length - 2)), withLine(talk, i, ''))}>✕</button>
          </div>}
        </div>
      })}
      <button aria-label="다음 대사" disabled={start + 5 >= count} onClick={() => go(start + 5)}>›</button>
      <button aria-label="대사 더하기" disabled={disabled || playing || !text.trim() || count >= MAX_TALK_LINES}
        onClick={() => go(count)}>＋</button>
    </div>
  </dialog>
}
