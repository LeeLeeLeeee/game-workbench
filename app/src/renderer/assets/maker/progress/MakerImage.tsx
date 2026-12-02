// A step output read over IPC, enlarged by a whole number (pixel art) or fitted when bigger than the box; a failed one
// can mark its alpha problems.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { diagnoseAlpha, type AlphaRule } from './imageDiagnostics'
import { Button } from '../../../ui'
import { readPixels, useSheetBitmap } from '../../sprite'
import { pixelScale } from '../helpers'
import type { RoomDoodleDraft } from '../../../../shared/maker/roomDoodle'
import { RoomDoodleOverlay } from '../RoomDoodleOverlay'

export type Backdrop = 'dark' | 'light'
export interface ImageDoodle { doodle: RoomDoodleDraft; shown: boolean }

/** A step picture as the progress screen shows it (its own box, backdrop and failure marks). */
export type ImageFn = (file: string, caption: string, box: number, actual?: boolean, boxHeight?: number, failed?: boolean, roomDoodle?: ImageDoodle) => ReactNode

interface ImageProps {
  gameId: string
  char: string
  file: string
  /** Changes when status.json changes, so a redone step's file (same path) is read again. */
  version: string | null
  box: number
  /** Maximum preview height; its width by default. */
  boxHeight?: number
  caption: string
  backdrop: Backdrop
  /** Also show it at 1× (실제 크기). */
  actual?: boolean
  diagnose?: AlphaRule
  roomDoodle?: ImageDoodle
}

/** A step output read over IPC, enlarged by a whole number (pixel art) or fitted when bigger than the box. */
export function MakerImage({ gameId, char, file, version, box, boxHeight = box, caption, backdrop, actual = false, diagnose, roomDoodle }: ImageProps) {
  const [src, setSrc] = useState<string | null>(null)
  const [size, setSize] = useState<[number, number] | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState<[number, number] | null>(null)
  const [showProblems, setShowProblems] = useState(true)
  const bitmap = useSheetBitmap(diagnose ? src : null)
  const diagnostic = useMemo(() => {
    if (!bitmap || !diagnose) return null
    const data = readPixels(bitmap)
    return data ? diagnoseAlpha(data, bitmap.width, bitmap.height, diagnose) : null
  }, [bitmap, diagnose])

  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSpace([width, height])
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let alive = true
    window.wb.makerImage(gameId, char, file).then(
      (url) => {
        if (alive) setSrc(url)
      },
      () => {
        if (alive) setSrc(null)
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, char, file, version])

  const scale = size ? pixelScale(size[0], size[1], Math.min(box, space?.[0] ?? box), Math.min(boxHeight, space?.[1] ?? boxHeight)) : 1
  const stretched = size && roomDoodle && size[0] * roomDoodle.doodle.size[1] !== size[1] * roomDoodle.doodle.size[0]
  return (
    <figure className="mk-figure">
      <figcaption className="caption">
        {caption}
        {size && ` · ${size[0]}×${size[1]}${scale >= 1 ? ` · ${scale}배` : ''}`}
      </figcaption>
      {stretched && <span className="caption" style={{ visibility: roomDoodle.shown ? 'visible' : 'hidden' }}>
        방 비율과 달라 낙서를 후보 전체에 맞춰 늘렸습니다.
      </span>}
      <div
        ref={stage}
        className="mk-img-stage mk-image-fit"
        data-backdrop={backdrop}
        style={{ '--mk-preview-height': `${boxHeight}px` } as CSSProperties}
      >
        {src === null && <span className="caption">그림이 아직 없습니다</span>}
        {src !== null && (
          <img
            src={src}
            alt={caption}
            className="mk-px"
            width={size ? Math.round(size[0] * scale) : undefined}
            height={size ? Math.round(size[1] * scale) : undefined}
            // Until its size is known the image takes no room (a 1024 px design would push the layout around).
            style={size ? undefined : { position: 'absolute', visibility: 'hidden' }}
            onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
          />
        )}
        {size && roomDoodle?.shown && <svg aria-hidden="true" className="mk-room-doodle-overlay" width={Math.round(size[0] * scale)}
          height={Math.round(size[1] * scale)} viewBox={`0 0 ${roomDoodle.doodle.size.join(' ')}`} preserveAspectRatio="none">
          <RoomDoodleOverlay doodle={roomDoodle.doodle} showDoodle />
        </svg>}
        {size && diagnostic && showProblems && <svg aria-label="알파 문제 위치" className="mk-diagnostic-overlay" width={Math.round(size[0] * scale)} height={Math.round(size[1] * scale)} viewBox={`0 0 ${size[0]} ${size[1]}`}><path d={diagnostic.path} fill="#ff5454" fillOpacity="0.85" /></svg>}
      </div>
      {diagnostic && <div className="mk-diagnostic">
        <Button pressed={showProblems} onClick={() => setShowProblems((v) => !v)}>문제 위치 {showProblems ? '숨기기' : '보기'}</Button>
        <p className="caption">반투명 {diagnostic.semi.toLocaleString()}픽셀{diagnose === 'opaque' ? ` · 빈 영역 ${diagnostic.empty.toLocaleString()}픽셀` : ' · 빈 배경은 허용'}{diagnostic.limited ? ' · 많아서 앞의 5,000곳만 표시' : ''}</p>
        {diagnostic.positions.length > 0 && <p className="caption">왼쪽 위 (0, 0) 기준: {diagnostic.positions.join(' · ')}</p>}
        <p className="caption">붉은 칸은 반투명한 칸입니다. 완전히 칠하거나 완전히 비워야 합니다. {diagnose === 'binary' ? '허용 영역·타일 경계는 아래 단계 검사 결과를 함께 확인하세요.' : '이 그림은 빈 곳 없이 모두 칠해야 합니다.'}</p>
      </div>}
      {src !== null && actual && size && scale > 1 && (
        <div className="mk-actual" data-backdrop={backdrop}>
          <img src={src} alt="" className="mk-px" width={size[0]} height={size[1]} />
          <span className="caption">실제 크기</span>
        </div>
      )}
    </figure>
  )
}
