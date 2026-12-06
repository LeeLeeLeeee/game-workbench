import { useEffect, useRef, useState } from 'react'
import type { CharacterScalePreview } from '../../../shared/contracts/maker'
import { Button } from '../../ui/Button'

const MAX_FIGURE_HEIGHT = 144
const MAX_ZOOM = 2
const FLOOR_DEPTH = 24
const PREVIEW_HEIGHT = MAX_FIGURE_HEIGHT + FLOOR_DEPTH * MAX_ZOOM + 1

const constrain = (value: number) => Math.max(0.1, Math.min(8, Math.round(value * 100) / 100))

export function CharacterScaleReview({ gameId, name, title, version, value, onScale, registered }: {
  gameId: string; name: string; title: string; version: string; value?: number
  onScale: (value: number) => void; registered: boolean
}) {
  const [preview, setPreview] = useState<CharacterScalePreview | null>(null)
  const [floor, setFloor] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const drag = useRef<{ y: number; scale: number; height: number }>(null)
  useEffect(() => {
    let current = true
    window.wb.makerScalePreview(gameId, name).then(result => {
      if (current) setPreview(result)
    }).catch(() => {
      if (current) setPreview(null)
    })
    return () => { current = false }
  }, [gameId, name, version])
  if (!preview) return null

  const { character, player, floors } = preview
  const scale = value ?? preview.gameScale
  const room = floors.find(room => room.name === floor)
  const playerWidth = player ? player.width * player.gameScale : 0
  const playerHeight = player ? player.height * player.gameScale : 0
  const height = Math.max(character.height * scale, playerHeight)
  const zoom = Math.min(MAX_ZOOM, 224 / (character.width * scale + playerWidth), MAX_FIGURE_HEIGHT / height)
  const groundDepth = room ? (room.height - room.footY) * zoom : FLOOR_DEPTH
  const updateScale = (next: number) => {
    setNotice('')
    onScale(constrain(next))
  }
  const saveScale = async () => {
    setSaving(true)
    try {
      const result = await window.wb.assetSetGameScale(gameId, name, scale)
      setNotice(result.ok ? '게임 배율을 저장했습니다.' : result.message ?? '게임 배율을 저장하지 못했습니다.')
    } catch {
      setNotice('게임 배율을 저장하지 못했습니다.')
    } finally {
      setSaving(false)
    }
  }

  return <figure className="na-height-comparison mk-character-scale" aria-label="게임에서 캐릭터 크기 비교">
    <div className="na-height-figures" style={{ height: PREVIEW_HEIGHT, paddingBottom: groundDepth,
      backgroundImage: room ? `url("${room.image}")` : undefined,
      backgroundSize: room ? `${room.width * zoom}px ${room.height * zoom}px` : undefined }}>
      {player && <img src={player.image} alt={`주인공 ${player.title}`} title={`주인공 ${player.title} · ${player.gameScale}배`}
        style={{ width: playerWidth * zoom, height: playerHeight * zoom }} />}
      <img src={character.image} alt={title} draggable={false} style={{ width: character.width * scale * zoom,
        height: character.height * scale * zoom, cursor: 'ns-resize', touchAction: 'none' }}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { y: event.clientY, scale, height: character.height * zoom }
        }}
        onPointerMove={event => {
          const start = drag.current
          if (start && event.currentTarget.hasPointerCapture(event.pointerId)) updateScale(start.scale + (start.y - event.clientY) / start.height)
        }}
        onLostPointerCapture={() => { drag.current = null }} />
    </div>
    <figcaption className="caption">
      <span>{player ? `주인공 ${player.title} 옆의 ${title}` : '비교할 등록 주인공이 없습니다. 에셋 화면에서 캐릭터의 역할을 ‘주인공’으로 정하세요.'}</span>
      {!!floors.length && <label className="na-field">방 바닥
        <select className="input" value={floor} onChange={event => setFloor(event.target.value)}>
          <option value="">기본 바탕</option>
          {floors.map(room => <option key={room.name} value={room.name}>{room.title}</option>)}
        </select>
      </label>}
      <label className="na-field">게임에서 그릴 배율 · {scale}배
        <input type="range" min={0.1} max={8} step={0.01} value={scale} onChange={event => updateScale(event.currentTarget.valueAsNumber)} />
      </label>
      <span>새 캐릭터를 위아래로 끌어 크기를 맞추세요.</span>
      {registered && <Button disabled={saving} onClick={() => void saveScale()}>게임 배율 저장</Button>}
      {notice && <span role="status">{notice}</span>}
    </figcaption>
  </figure>
}
