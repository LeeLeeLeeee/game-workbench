import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MakerActionResult } from '../../../shared/contracts/maker'
import type { RoomImage } from '../../../shared/maker/roomGround'
import { tilesetMasks, type TilesetSettings, type TilesetInspection, type TileTransform, type TilesetFix } from '../../../shared/maker/tileset'
import { Button } from '../../ui'
import { MASK_GUIDE_LEGEND, TileMaskGuide } from './TileMaskGuide'
import { drawRoomImage, joinedTiles, mismatchedEdgePixels, tileName, tileSeams, transformTile, type Seam } from './tilesetPreview'

const seamName = ({ a, b, direction }: Seam) => `${tileName(a)} → ${tileName(b)} · ${direction === 'right' ? '오른쪽' : '아래쪽'}`

interface Props {
  tile: number
  settings: TilesetSettings
  inspection: TilesetInspection | null
  pixels: Record<number, RoomImage> | null
  loading: boolean
  issue: string
  maskProblem?: string
  editable: boolean
  confirmed: boolean
  marked: boolean
  onClose: () => void
  onApply: (edits: TilesetFix) => Promise<MakerActionResult>
}

export function TilesetTileReview({ tile, settings, inspection, pixels, loading, issue, maskProblem, editable, confirmed, marked, onClose, onApply }: Props) {
  const title = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [transform, setTransform] = useState<TileTransform>({ tile, rotate: 0, flipX: false, flipY: false })
  const [chosen, setChosen] = useState<number | null>(null)
  const [overlayChoice, setOverlayChoice] = useState<boolean | null>(null)
  const overlay = settings.layout === 47 && (overlayChoice ?? issue.includes('재질'))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const changed = transform.rotate !== 0 || transform.flipX || transform.flipY
  const neighbours = useMemo(() => {
    if (!inspection || !pixels) return []
    return tileSeams(inspection, tile).map((pair) => ({ pair, pixels: mismatchedEdgePixels(inspection, pixels, pair).length }))
      .sort((first, second) => second.pixels - first.pixels)
  }, [inspection, pixels, tile])
  const active = neighbours[chosen ?? 0]?.pair
  const preview = useMemo(() => {
    if (!pixels || !inspection) return null
    const after = changed ? { ...pixels, [tile]: transformTile(pixels[tile], transform) } : pixels
    const counts = neighbours.map(({ pair, pixels: before }) => ({ before, after: mismatchedEdgePixels(inspection, after, pair).length }))
    const key = `${transform.rotate}:${Number(transform.flipX)}:${Number(transform.flipY)}`
    const movedSpans = changed ? inspection.maskTransforms?.[key] : undefined
    const failures = movedSpans ? [
      ...inspection.maskFailures.filter((failure) => failure.tile !== tile),
      ...(movedSpans.length ? [{ tile, spans: movedSpans }] : [])
    ] : inspection.maskFailures
    const failurePixels = (list: TilesetInspection['maskFailures']): number =>
      list.find((failure) => failure.tile === tile)?.spans.reduce((total, [, x1, x2]) => total + x2 - x1, 0) ?? 0
    return { after, counts, failures, maskBefore: failurePixels(inspection.maskFailures), maskAfter: failurePixels(failures) }
  }, [pixels, inspection, changed, tile, transform, neighbours])
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  const editableWork = editable && inspection?.editable
  const apply = async (): Promise<void> => {
    if (!inspection || !changed || !editableWork || marked || busy) return
    setBusy(true); setProblem('')
    try {
      const { atlasSha256, lowerSha256 } = inspection
      const result = await onApply({ tiles: [tile], transforms: [transform], atlasSha256, ...(lowerSha256 ? { lowerSha256 } : {}) })
      if (result.ok) onClose()
      else setProblem(result.problems.map(({ message }) => message).join(' · '))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  const closure = (): void => { if (!busy) onClose() }
  const mask = tilesetMasks(settings.layout)[tile]
  const verdict = [issue, maskProblem].filter(Boolean).join(' · ') || (inspection ? '재질·경계 검사 통과' : '')
  return <dialog className="mk-manage-dialog mk-tile-dialog" ref={ref} role="dialog" aria-labelledby={title} onCancel={(e) => { e.preventDefault(); closure() }}>
    <header className="mk-tile-dialog-head">
      <h3 id={title}>{tileName(tile)} 검사·보정</h3>
      <Button onClick={closure} disabled={busy}>닫기</Button>
    </header>
    <p className="caption">{mask === undefined ? '아래 재질' : `연결 값 ${mask} (${mask.toString(2).padStart(settings.layout === 16 ? 4 : 8, '0')})`}{verdict && ` · ${verdict}`}</p>
    {confirmed && <p className="caption">확정한 타일셋은 마무리를 다시 요청한 뒤 보정할 수 있습니다.</p>}
    {!preview || !pixels || !inspection ? <p role="status">{loading ? '작업 PNG와 검사 결과를 읽는 중…' : '작업 PNG의 검사 위치를 읽을 수 없습니다.'}</p> : <>
      {active && <label className="mk-tile-neighbour">붙여 볼 이웃<select className="input" value={chosen ?? 0} onChange={(e) => setChosen(Number(e.target.value))}>
        {neighbours.map(({ pair, pixels: count }, index) => <option key={index} value={index}>{seamName(pair)}{count ? ` · 불일치 ${count}px` : ''}</option>)}
      </select></label>}
      <div className="mk-tile-dialog-pictures">
        <TilePairPicture settings={settings} pictures={pixels} tile={tile} seam={active} caption="보정 전"
          inspection={inspection} overlay={overlay} failures={inspection.maskFailures} />
        <TilePairPicture settings={settings} pictures={preview.after} tile={tile} seam={active} caption="보정 후 예상"
          inspection={inspection} overlay={overlay} failures={preview.failures} />
      </div>
      <p className="caption" role="status">이 타일이 닿는 경계 {preview.counts.length}쌍 · 예상 불일치 {preview.counts.filter(({ before }) => before).length} → {preview.counts.filter(({ after }) => after).length}쌍
        {' · '}{preview.counts.reduce((sum, { before }) => sum + before, 0)} → {preview.counts.reduce((sum, { after }) => sum + after, 0)}px
        {' · '}새 불일치 {preview.counts.filter(({ before, after }) => before === 0 && after > 0).length}쌍
      </p>
      {!maskProblem && <p className="caption" role="status">이 타일의 재질 실패 픽셀 {preview.maskBefore} → {preview.maskAfter}칸
        {' · '}{preview.maskAfter ? `보정 후에도 ${preview.maskAfter}칸 실패` : '보정 후 재질 검사 통과'}
      </p>}
      <div className="mk-tile-tools">
        {settings.layout === 47 && <Button pressed={overlay} onClick={() => setOverlayChoice(!overlay)}>재질 기대 구역</Button>}
        {editableWork && settings.view !== 'quarter' && <Button disabled={busy} onClick={() => setTransform({ ...transform, rotate: ((transform.rotate + 90) % 360) as TileTransform['rotate'] })}>시계 방향 90°</Button>}
        {editableWork && <><Button disabled={busy} pressed={transform.flipX} onClick={() => setTransform({ ...transform, flipX: !transform.flipX })}>좌우 반전</Button>
          <Button disabled={busy} pressed={transform.flipY} onClick={() => setTransform({ ...transform, flipY: !transform.flipY })}>상하 반전</Button>
          <Button disabled={!changed || busy} onClick={() => setTransform({ tile, rotate: 0, flipX: false, flipY: false })}>보정 초기화</Button></>}
      </div>
      <p className="caption">붉은 선은 맞지 않는 이웃 경계 픽셀 · {overlay ? MASK_GUIDE_LEGEND : '분홍은 재질이 맞지 않은 픽셀'}</p>
      {editableWork && settings.view === 'quarter' && <p className="caption">쿼터뷰 타일은 가로가 세로의 두 배입니다. 90° 회전하면 칸 크기가 바뀌므로 반전만 할 수 있습니다.</p>}
      {!inspection.masksOk && <p className="caption">재질 검사(masks)를 통과해야 확정할 수 있습니다.</p>}
      {inspection.masksOk && inspection.mismatches.length > 0 && <p className="caption">이웃 경계 검사(neighbours)만 걸린 경우 사유를 적어 확정할 수 있습니다.</p>}
      {editableWork && <div className="mk-tile-dialog-actions">
        <p className="caption">{marked ? '보정하려면 타일 모음의 수정 표시를 먼저 지우세요.' : '보정을 적용하면 타일셋 검사와 Aseprite 내보내기 검사를 다시 합니다.'}</p>
        <Button variant="primary" disabled={!changed || busy || marked} onClick={() => void apply()}>{busy ? '보정하고 다시 검사하는 중…' : '보정 적용·재검사'}</Button>
      </div>}
    </>}
    {problem && <p className="caption" role="alert">{problem}</p>}
  </dialog>
}

function TilePairPicture({ settings, pictures, tile, seam, caption, inspection, overlay, failures }: {
  settings: TilesetSettings; pictures: Record<number, RoomImage>; tile: number; seam?: Seam; caption: string; inspection: TilesetInspection; overlay: boolean; failures: TilesetInspection['maskFailures']
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { image, offsets } = useMemo(() => seam ? joinedTiles(settings, pictures, seam) : { image: pictures[tile], offsets: [[0, 0]] }, [settings, pictures, seam, tile])
  useLayoutEffect(() => {
    if (canvas.current) drawRoomImage(canvas.current, image)
  }, [image])
  const tiles = seam ? [seam.a, seam.b] : [tile]
  const edges = seam ? mismatchedEdgePixels(inspection, pictures, seam) : []
  const w = pictures[tile].width, h = pictures[tile].height
  const right = seam?.direction === 'right'
  const dx = settings.view === 'quarter' || !right ? 0.5 : 0
  const dy = settings.view === 'quarter' ? dx * h / w * (right ? -1 : 1) : right ? 0.5 : 0
  const boundary = edges.map(([a, b]) => {
    const x = (a % w + offsets[0][0] + b % w + offsets[1][0]) / 2 + 0.5
    const y = (Math.floor(a / w) + offsets[0][1] + Math.floor(b / w) + offsets[1][1]) / 2 + 0.5
    return `M${x - dx} ${y - dy}L${x + dx} ${y + dy}`
  }).join('')
  const scale = Math.max(1, Math.floor(Math.min(220 / image.width, 140 / image.height)))
  return <figure>
    <figcaption className="caption">{caption}</figcaption>
    <div className="mk-tile-pair" style={{ width: image.width * scale, height: image.height * scale }}>
      <canvas ref={canvas} width={image.width} height={image.height} aria-label={`${caption} · ${seam ? seamName(seam) : tileName(tile)}`} role="img" />
      <svg viewBox={`0 0 ${image.width} ${image.height}`} aria-hidden="true">
        {tiles.map((index, i) => <g key={i} transform={`translate(${offsets[i].join(' ')})`}>
          <TileMaskGuide settings={settings} tile={index} showRegions={overlay} spans={failures.find((failure) => failure.tile === index)?.spans} />
        </g>)}
        {boundary && <path className="mk-tile-seam-failure" d={boundary} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  </figure>
}
