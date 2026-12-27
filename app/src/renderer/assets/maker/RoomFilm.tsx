import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { pictureAt } from '../../../shared/display'
import { firstAxis, type FilmPreview } from '../../../shared/maker/filmRoom'
import type { Point } from '../../../shared/maker/projection'
import { Button } from '../../ui'

function FirstFrame({ room, first }: { room: FilmPreview; first: Point }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [images, setImages] = useState<Map<string, HTMLImageElement>>()
  useEffect(() => {
    const all = new Map<string, HTMLImageElement>()
    for (const [file, src] of Object.entries(room.pictures)) {
      const img = new Image()
      img.src = src
      all.set(file, img)
    }
    void Promise.all([...all.values()].map(img => img.decode())).then(() => setImages(all))
  }, [room])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !images) return
    ctx.clearRect(0, 0, 320, 180)
    for (const { file, at, speed, repeat, durations } of room.layers) {
      const img = images.get(file)!
      const w = img.width / (durations?.length ?? 1)
      const pos = pictureAt({ x: at[0], y: at[1] }, { x: first[0], y: first[1] }, { parallax: speed })
      const x = pos.x - first[0], y = pos.y - first[1]
      const start = repeat ? x - Math.ceil(x / w) * w : x
      for (let left = start; left < 320; left += w) {
        ctx.drawImage(img, 0, 0, w, img.height, left, y, w, img.height)
        if (!repeat) break
      }
    }
  }, [room, images, first])
  return <canvas width={320} height={180} ref={canvas} aria-label="영상의 첫 화면" />
}

export function RoomFilm({ gameId, name, changed, close }: { gameId: string; name: string; changed: boolean; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [room, setRoom] = useState<FilmPreview>()
  const [first, setFirst] = useState<Point>([0, 0])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [w, h] = room?.size ?? [320, 180]
  const offset = useRef<Point>([0, 0])
  useEffect(() => {
    dialog.current?.showModal()
    void window.wb.makerRoomFilm(gameId, name).then(data => {
      setRoom(data)
      setFirst([Math.round((data.size[0] - 320) / 2), Math.round((data.size[1] - 180) / 2)])
    }).catch(e => setError(String(e)))
  }, [gameId, name])
  function move(e: PointerEvent<HTMLDivElement>) {
    if (busy || sent) return
    const box = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - box.left) * w / box.width, y = (e.clientY - box.top) * h / box.height
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId)
      offset.current = e.target === e.currentTarget ? [160, 90] : [x - first[0], y - first[1]]
    }
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    setFirst([firstAxis(x - offset.current[0], w - 320), firstAxis(y - offset.current[1], h - 180)])
  }
  async function send() {
    if (!room || busy) return
    setBusy(true)
    try {
      await window.wb.makerRoomFilm(gameId, name, { first, revision: room.revision })
      setSent(true)
    } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }
  return <dialog className="room-film" ref={dialog} aria-label="영상으로 보내기" onCancel={e => busy ? e.preventDefault() : close()}
    onKeyDown={e => e.stopPropagation()}>
    {room && <>
      <header><strong>{room.room} · 영상으로 보내기</strong>
        <span className="room-chip">게임에 넣은 {room.edition ? room.edition + '판' : '방'}</span>
        <span>{room.game}　/　{room.view === 'quarter' ? '쿼터뷰' : room.view === 'side' ? '옆모습' : '탑다운'}</span></header>
      {changed && <p role="alert">게임에 넣지 않은 변경은 보내지 않습니다. 새 작업을 보내려면 취소한 뒤 먼저 게임에 넣어 주세요.</p>}
      <div className="room-film-grid">
        <section><b>영상의 첫 화면 <span>320 × 180 px</span></b>
          <FirstFrame room={room} first={first} />
          방 전체를 보냅니다. 영상에서 카메라가 움직이면 화면 밖의 길과 언덕도 보입니다.</section>
        <section><b>방 전체 <span>{w} × {h} px</span></b>
          <div className="room-film-map" style={{ aspectRatio: w / h, maxWidth: 180 * w / h, backgroundImage: 'url(' + room.pictures['preview.png'] + ')' }}
            onPointerDown={move} onPointerMove={move}>
            <i style={{ left: first[0] * 100 / w + '%', top: first[1] * 100 / h + '%', width: 32000 / w + '%', height: 18000 / h + '%' }} />
          </div>
          주황색 테두리를 끌어 첫 화면을 정하세요.
          <hr />{room.layers.some(l => l.durations) ? '바닥의 반복 동작 포함' : '바닥 · 정지 그림'}<br />캐릭터와 체력 표시 제외
          {room.notes.map(n => <p key={n}>{n}</p>)}</section>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <footer><span role="status">{sent ? '보냈습니다. 영상 작업실의 「에셋 추가 → 게임의 방」에서 고르세요.' :
      room ? '영상 작업실의 「에셋 추가 → 게임의 방」에서 고를 수 있습니다.' : !error && '게임의 방을 읽고 있습니다…'}</span>
      <Button disabled={busy} onClick={close}>{sent || error ? '닫기' : '취소'}</Button>
      {!sent && !error && <Button variant="primary" disabled={!room || busy} onClick={send}>{busy ? '보내는 중…' : '영상으로 보내기'}</Button>}</footer>
  </dialog>
}
