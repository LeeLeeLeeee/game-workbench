import type { RoomVersions } from '../../../shared/maker/roomVersions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { mapCanvas } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { roomPreview, roomSprites, type RoomPictureImage, type RoomPictureImport, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { roomImage } from '../../../shared/maker/roomGround'
import { repaintPrompt, repaintSource, repaintTooLong, repaintTooLongMessage, type RepaintState } from '../../../shared/maker/roomRepaint'
import { Button, Spinner } from '../../ui'
import { RoomBitmap } from './RoomPictures'
import { RoomRepaintCompare } from './RoomRepaintCompare'

function Reference({ image }: RoomPictureImage) {
  return <svg viewBox={`0 0 ${image.width} ${image.height}`}>
    <foreignObject width={image.width} height={image.height}><RoomBitmap image={image} at={[0, 0]} zoom={1} /></foreignObject>
  </svg>
}

export function RoomRepaint({ gameId, name, map, initial, sources, fresh, open, setOpen, disabled, settle, saveVersion, replace, undo, brush, suggestedColor, changeBackdrop }: {
  gameId: string; name: string; map: RoomPlacement; initial: RoomSnapshot; sources: Record<string, RoomPictureImage>
  fresh: boolean; open: boolean; setOpen: (open: boolean) => void; disabled: boolean
  settle: () => Promise<string | null>; saveVersion: () => Promise<RoomVersions | null>
  replace: (id: string, result: Extract<RoomPictureImport, { ok: true }>) => RoomPlacement | null
  suggestedColor?: string; changeBackdrop: (color: string) => void
  undo: () => void; brush: (point: Point) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [job, setJob] = useState<RepaintState>({ status: 'idle' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dismissed, dismiss] = useState(false)
  const [applied, setApplied] = useState<RoomPlacement>()
  const [text, setText] = useState(map.view === 'side'
    ? '배경의 각진 경계를 자연스럽게 다듬고 그림의 결을 살려 주세요.'
    : '지형의 각진 경계를 자연스럽게 다듬고 바닥의 결을 살려 주세요.')
  const [style, setStyle] = useState(true)
  const [hero, setHero] = useState<RoomPictureImage | null>()
  const [revision, setRevision] = useState('')
  const picture = repaintSource(map)
  const source = picture && picture !== 'paint' ? sources[picture.id] : undefined
  const tooLong = !!source && repaintTooLong(source.image.width, source.image.height)
  const ready = job.status === 'ready'
  const running = job.status === 'running'
  const overlay = useMemo(() => open && ready && roomPreview(roomImage(...mapCanvas(map)),
    roomSprites(map, initial.props, initial.actors, undefined, [], initial.items, initial.effects)), [open, ready, map, initial])

  useEffect(() => {
    let alive = true
    let timeout: number
    async function check() {
      try {
        const status = await window.wb.makerRoomRepaint(gameId, name, { action: 'status' })
        if (!alive) return
        setJob(status)
        if (status.status === 'running') timeout = window.setTimeout(check, 2500)
      } catch (e) { if (alive) setError(String(e)) }
    }
    if (!busy) void check()
    return () => { alive = false; clearTimeout(timeout) }
  }, [gameId, name, busy])

  useEffect(() => {
    if (!open) return
    const el = dialog.current!
    el.showModal()
    let alive = true
    setError('')
    setRevision('')
    settle().then(async value => {
      if (!alive) return
      if (!value) throw new Error('방을 먼저 저장해 주세요.')
      setRevision(value)
      if (job.status !== 'idle') return
      const result = await window.wb.makerRoomRepaintHero(gameId, name).catch(() => null) // the style reference is optional
      if (alive) setHero(result)
    }).catch(e => { if (alive) setError(String(e)) })
    return () => { alive = false; el.close() }
  }, [open, gameId, name, job.status])

  async function run(action: 'start' | 'discard' | 'apply') {
    setBusy(true)
    setError('')
    try {
      if (action === 'start' && source) {
        setJob(await window.wb.makerRoomRepaint(gameId, name, {
          action, revision, hash: source.hash, heroHash: style && hero ? hero.hash : undefined, prompt: text
        }))
        return
      }
      if (job.status !== 'failed' && job.status !== 'ready') return
      if (action === 'apply' && job.status === 'ready') {
        const saved = await window.wb.makerRoomRepaint(gameId, name, { action, token: job.token, revision })
        if (saved.status !== 'applied') throw new Error('요청 기록을 다시 확인하세요.')
        if (!saved.result.ok) throw new Error(saved.result.message)
        const next = replace(job.picture.id, saved.result)
        if (!next) throw new Error('바뀐 방을 다시 확인하세요.')
        setApplied(next)
        if (!await saveVersion()) throw new Error('배경은 바뀌었지만 새 판을 저장하지 못했습니다. 방에서 판으로 저장을 눌러 주세요.')
      }
      setJob(await window.wb.makerRoomRepaint(gameId, name, { action: 'discard', token: job.token }))
      setOpen(false)
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  const compare = ready && source && picture && picture !== 'paint' && picture.id === job.picture.id && source.hash === job.hash
  const backdrop = map.backdrop ?? initial.clearColor ?? '#4c4c4c'
  const recommend = fresh && source && !tooLong && !dismissed
  return <>
    {applied === map && <div className="room-message" role="status">배경을 바꿨습니다.
      <Button disabled={disabled || busy} onClick={undo}>배경 되돌리기</Button>
      {suggestedColor && backdrop !== suggestedColor && <Button disabled={disabled || busy}
        title={`그림 가장자리에서 가장 많은 색 ${suggestedColor}`} onClick={() => changeBackdrop(suggestedColor)}>
        <span className="room-edge-swatch" style={{ background: suggestedColor }} /> 방 바깥 색 추천 · {suggestedColor}
      </Button>}
    </div>}
    {!open && (job.status !== 'idle' || recommend || error) && <div className="room-message" role="status">
      {error || (running ? '배경을 그리는 중…' : ready ? '새 배경이 왔습니다.' : job.status === 'failed' ? job.message : '통행과 배치를 두고 배경만 다듬어 보세요.')}
      <Button disabled={disabled} onClick={() => setOpen(true)}>{ready ? '배경 비교' : running || error || job.status === 'failed' ? '요청 확인' : '배경 다시 그리기'}</Button>
      {recommend && job.status === 'idle' && <Button onClick={() => dismiss(true)}>닫기</Button>}
    </div>}
    {open && <dialog ref={dialog} aria-label="배경 다시 그리기" className={`room-repaint mk-manage-dialog${compare ? '' : ' request'}`}
      onCancel={e => { e.preventDefault(); if (!busy) setOpen(false) }} onKeyDown={e => e.stopPropagation()}>
      <div className="repaint-row"><strong>{compare ? '배경 비교' : '배경 다시 그리기'}</strong>
        <span>{compare && `${job.size.join('×')} → ${source.image.width}×${source.image.height} · 통행과 배치 유지`}</span>
        <Button disabled={busy} onClick={() => setOpen(false)}>닫기</Button>
      </div>
      {job.status === 'idle' && tooLong && <p>{repaintTooLongMessage}</p>}
      {job.status === 'idle' && source && !tooLong && <>
        <div className="repaint-sources">
          <figure><Reference {...source} /><figcaption>보내는 배경 · {source.image.width}×{source.image.height}</figcaption></figure>
          {hero && <figure><div style={{ opacity: style ? 1 : 0.35 }}><Reference {...hero} /></div>
            <label><input type="checkbox" checked={style} onChange={e => setStyle(e.target.checked)} /> 주인공 그림체 참고</label></figure>}
        </div>
        <label>부탁 글<textarea value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={2000} /></label>
        <details><summary>함께 보낼 조건 · 배율과 지형 유지, 새 물건 추가 안 함</summary>
          <p>{repaintPrompt('', source.image.width, source.image.height, !!hero && style, picture !== 'paint' && !!picture?.repeat)}</p>
        </details>
        <div className="repaint-row"><span>AI 요청 1회 · 결과를 비교한 뒤에 바꿀 수 있어요.</span>
          <Button variant="primary" disabled={busy || disabled || !text.trim() || !revision || hero === undefined}
            onClick={() => void run('start')}>배경 다시 그리기</Button></div>
      </>}
      {running && <><p><Spinner /> 그리는 중입니다. 창을 닫아도 방에서 다시 볼 수 있어요.</p><p>{job.prompt}</p></>}
      {job.status === 'failed' && <p role="alert">{job.message}</p>}
      {ready && !compare && <p>요청한 배경이 바뀌어 적용할 수 없습니다. 기존 배경으로 돌아가 다시 열거나 결과를 버리세요.</p>}
      {compare && overlay && <>
        {revision && revision !== job.revision && <p>받는 동안 방이 바뀌어 최신 배치로 보여 드립니다.</p>}
        {job.restoredPercent > 0 && <p role="status">새 그림에서 크게 빈 부분({job.restoredPercent}%)을 원래 배경으로 채웠습니다.</p>}
        <RoomRepaintCompare backdrop={backdrop} map={map} picture={picture} before={source.image} after={job.image} overlay={overlay}
          brush={point => { setOpen(false); brush(point) }} />
      </>}
      {(ready || job.status === 'failed') && <div className="repaint-row">
        <Button disabled={busy} onClick={() => void run('discard')}>{ready ? '결과 버리기' : '요청 지우기'}</Button>
        <span>{compare && '새 판으로 저장합니다. 방에서 배경 되돌리기를 누르면 이전 그림으로 돌아갑니다.'}</span>
        {compare && <Button variant="primary" disabled={disabled || busy || !revision} onClick={() => void run('apply')}>이 배경 쓰기</Button>}
      </div>}
      {error && <p role="alert">{error}</p>}
    </dialog>}
  </>
}
