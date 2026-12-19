// A step output read over IPC, enlarged by a whole number (pixel art) or fitted when bigger than the box; a failed one
// can mark its alpha problems.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { diagnoseAlpha, type AlphaRule } from './imageDiagnostics'
import { Button } from '../../../ui'
import type { StageBounds, StageBox } from '../../../ui/StageOverlay'
import type { MarkupPicture } from '../../../../shared/markup'
import { readPixels, useSheetBitmap } from '../../sprite'
import { pixelScale } from '../helpers'
import type { CandidatePreview } from '../../../../shared/maker/files'
import { mapCanvas } from '../../../../shared/maker/map'
import type { TouchPatchRect } from '../../../../shared/types'
import type { RoomDoodleDraft } from '../../../../shared/maker/roomDoodle'
import { TouchPatchOverlay } from '../TouchReview'
import { dataUrlSha256 } from '../mapBackdrop'
import { quarterReviewCellPath, RoomDoodleOverlay } from '../RoomDoodleOverlay'

import { RoomBoundary } from './RoomBoundary'

const BOUNDARY_PROBLEM = '낙서를 맞출 경계 없음'

export type Backdrop = 'dark' | 'light'
export interface ImageDoodle { doodle: RoomDoodleDraft; shown: boolean }

export interface ImageStage {
  picture: MarkupPicture
  refreshPicture: (picture: MarkupPicture) => void
  box: StageBox
  bounds: StageBounds
}
export type ImageOverlay = (stage: ImageStage) => ReactNode

/** A step picture as the progress screen shows it (its own box, backdrop and failure marks). */
export type ImageFn = (file: string, caption: string, box: number, actual?: boolean, boxHeight?: number, failed?: boolean, roomDoodle?: ImageDoodle, patches?: readonly TouchPatchRect[] | null, stageOverlay?: ImageOverlay) => ReactNode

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
  patches?: readonly TouchPatchRect[] | null
  boundaryReview?: boolean
  mapBoundary?: CandidatePreview['mapBoundary']
  stageOverlay?: ImageOverlay
  onSetBoundary?: (sha256: string, box: [number, number, number, number]) => Promise<string | null>
}

/** A step output read over IPC, enlarged by a whole number (pixel art) or fitted when bigger than the box. */
export function MakerImage({ gameId, char, file, version, box, boxHeight = box, caption, backdrop, actual = false, diagnose, roomDoodle, patches, boundaryReview, mapBoundary, stageOverlay, onSetBoundary }: ImageProps) {
  const imageKey = JSON.stringify([gameId, char, file, version])
  const [boundaryEdit, setBoundaryEdit] = useState<string | null>(null)
  const quarterDoodle = roomDoodle?.doodle.view === 'quarter' ? roomDoodle.doodle : null
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null)
  const src = (quarterDoodle && loaded?.key !== imageKey ? null : loaded?.url) ?? null
  const [measured, setMeasured] = useState<{ src: string; size: [number, number] } | null>(null)
  const size = measured?.src === src ? measured.size : null
  const refreshPicture = useCallback((picture: MarkupPicture) => {
    setLoaded(current => current && { ...current, url: picture.src })
    setMeasured({ src: picture.src, size: [picture.width, picture.height] })
  }, [])
  const [hashed, setHashed] = useState<{ src: string; sha256: string | null } | null>(null)
  const boundary = quarterDoodle && mapBoundary?.source.file === file &&
    mapBoundary.size[0] === quarterDoodle.size[0] && mapBoundary.size[1] === quarterDoodle.size[1] ? mapBoundary : null
  const hashSource = boundary ? src : null
  const stage = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState<{ width: number; height: number; bounds: StageBounds } | null>(null)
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
      if (width > 0 && height > 0) setSpace({ width, height, bounds: { width: entry.target.clientWidth, height: entry.target.clientHeight } })
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let alive = true
    window.wb.makerImage(gameId, char, file).then(
      (url) => {
        if (alive) setLoaded({ key: imageKey, url })
      },
      () => {
        if (alive) setLoaded({ key: imageKey, url: null })
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, char, file, imageKey])

  useEffect(() => {
    if (!hashSource) return
    let alive = true
    void dataUrlSha256(hashSource).then(
      (sha256) => { if (alive) setHashed({ src: hashSource, sha256 }) },
      () => { if (alive) setHashed({ src: hashSource, sha256: null }) }
    )
    return () => { alive = false }
  }, [hashSource])

  const scale = size ? pixelScale(size[0], size[1], Math.min(box, space?.width ?? box), Math.min(boxHeight, space?.height ?? boxHeight)) : 1
  const stretched = size && roomDoodle && !quarterDoodle && size[0] * roomDoodle.doodle.size[1] !== size[1] * roomDoodle.doodle.size[0]
  const checkedBoundary = size && boundary && hashed?.src === src && hashed.sha256 === boundary.source.sha256 &&
    boundary.box[0] + boundary.box[2] <= size[0] + 2 && boundary.box[1] + boundary.box[3] <= size[1] + 2 ? boundary : null
  const showBoundaryProblem = quarterDoodle && size && !checkedBoundary && (!boundary || hashed?.src === src)
  // A 4px tile makes an integer 2:1 lattice, scaled to the 01 source box instead of rounding to output pixels.
  const projection = quarterDoodle && checkedBoundary ? { size: quarterDoodle.size, view: 'quarter' as const, tileSize: 4 } : null
  let quarterTransform: string | undefined
  if (projection && checkedBoundary) {
    const [width, height] = mapCanvas(projection)
    const [x, y, w, h] = checkedBoundary.box
    quarterTransform = `translate(${x} ${y}) scale(${w / width} ${h / height})`
  }
  const editingBoundary = onSetBoundary && boundaryEdit === imageKey && loaded?.key === imageKey
  const boundaryNote = checkedBoundary?.method === 'front' ? '앞쪽 경계에 맞춤' : showBoundaryProblem ? BOUNDARY_PROBLEM : null
  const width = size ? Math.round(size[0] * scale) : 0
  const height = size ? Math.round(size[1] * scale) : 0
  const bounds = space?.bounds
  const overlay = bounds && size && src && stageOverlay?.({
    picture: { src, width: size[0], height: size[1] },
    refreshPicture,
    box: { x: (bounds.width - width) / 2, y: (bounds.height - height) / 2, width, height },
    bounds,
  })
  const picture = src !== null && <img
    src={src}
    alt={caption}
    className="mk-px"
    width={size ? width : undefined}
    height={size ? height : undefined}
    // Until its size is known the image takes no room (a 1024 px design would push the layout around).
    style={size ? undefined : { position: 'absolute', visibility: 'hidden' }}
    onLoad={(e) => setMeasured({ src, size: [e.currentTarget.naturalWidth, e.currentTarget.naturalHeight] })}
  />
  return (
    <figure className="mk-figure">
      <figcaption className="caption">
        {caption}
        {size && ` · ${size[0]}×${size[1]}${scale >= 1 ? ` · ${scale}배` : ''}`}
      </figcaption>
      {stretched && <span className="caption" style={{ visibility: roomDoodle.shown ? 'visible' : 'hidden' }}>가로세로 비율 다름 · 낙서를 늘려 겹침</span>}
      {boundaryReview && !onSetBoundary && <div className="caption mk-map-boundary-note" data-reserve={BOUNDARY_PROBLEM}>
        {boundaryNote && <span>{boundaryNote}</span>}
      </div>}
      {onSetBoundary && src && size && size[0] >= 4 && size[1] >= 2 &&
        <Button disabled={!!editingBoundary} onClick={() => setBoundaryEdit(imageKey)}>바닥 경계 조절</Button>}
      <div
        ref={stage}
        className="mk-img-stage mk-image-fit"
        data-backdrop={backdrop}
        style={{ '--mk-preview-height': `${boxHeight}px` } as CSSProperties}
      >
        {src === null && <span className="caption">{loaded?.key === imageKey ? '그림 없음' : '그림 읽는 중'}</span>}
        {patches === undefined ? picture : <div className="mk-touch-image">
          {picture}
          {size && patches && <TouchPatchOverlay regions={patches} width={size[0]} height={size[1]} className="mk-touch-overlay" />}
        </div>}
        {editingBoundary && src && size && <RoomBoundary key={imageKey} gameId={gameId} char={char} src={src} size={size} display={[width, height]}
          save={onSetBoundary} onClose={() => setBoundaryEdit(null)} />}
        {size && !editingBoundary && roomDoodle?.shown && (!quarterDoodle || projection) && <svg aria-hidden="true" className="mk-room-doodle-overlay"
          width={Math.round(size[0] * scale)} height={Math.round(size[1] * scale)}
          viewBox={`0 0 ${(projection ? size : roomDoodle.doodle.size).join(' ')}`} preserveAspectRatio="none">
          <RoomDoodleOverlay doodle={roomDoodle.doodle} showDoodle transform={quarterTransform}
            cellPath={projection ? ({ x, y }) => quarterReviewCellPath(projection, x, y) : undefined} />
        </svg>}
        {size && diagnostic && showProblems && <svg aria-label="문제 픽셀 위치" className="mk-diagnostic-overlay" width={Math.round(size[0] * scale)} height={Math.round(size[1] * scale)} viewBox={`0 0 ${size[0]} ${size[1]}`}><path d={diagnostic.path} fill="#ff5454" fillOpacity="0.85" /></svg>}
        {!editingBoundary && overlay}
      </div>
      {diagnostic && <div className="mk-diagnostic">
        <Button style={{ minHeight: 36, minWidth: '11em' }} pressed={showProblems} onClick={() => setShowProblems((v) => !v)}>문제 위치 {showProblems ? '숨기기' : '보기'}</Button>
        <p className="caption">반투명 {diagnostic.semi.toLocaleString()}픽셀{diagnose === 'opaque' && ` · 빈 영역 ${diagnostic.empty.toLocaleString()}픽셀`}{diagnostic.limited && ' · 처음 5,000픽셀 표시'}</p>
        <p className="caption">{diagnose === 'opaque' ? '모든 픽셀을 완전히 칠하세요.' : '반투명한 픽셀을 완전히 칠하거나 비우세요.'}</p>
        <p className="caption">빨강 · {diagnose === 'opaque' ? '반투명하거나 빈 픽셀' : '반투명한 픽셀'}</p>
        {diagnostic.positions.length > 0 && <p className="caption">왼쪽 위 (0, 0) · {diagnostic.positions.join(' · ')}</p>}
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
