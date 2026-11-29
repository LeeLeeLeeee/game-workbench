import { useEffect, useState } from 'react'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'

const ART = [
  { file: 'walls.png', label: '높은 벽 조각' },
  { file: 'walls-low.png', label: '낮은 벽 조각' }
]

export function WallRoomReview({ gameId, char, file, version }: { gameId: string; char: string; file: string; version: string | null }) {
  const [url, setUrl] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    let alive = true
    void window.wb.makerImage(gameId, char, file).then(
      (image) => { if (alive) setUrl(image) },
      () => { if (alive) setUrl(null) }
    )
    return () => { alive = false }
  }, [gameId, char, file, version])
  if (url === null) return <div className="mk-empty">아직 견본 방이 없습니다</div>
  return <figure className="mk-figure mk-wall-room">
    <figcaption className="caption">
      인물을 세운 견본 방
      <span role="group" aria-label="견본 방 확대">
        {[1, 2, 4].map((scale) => <Button key={scale} variant="segment" pressed={zoom === scale} onClick={() => setZoom(scale)}>{scale}배</Button>)}
      </span>
    </figcaption>
    <div className="mk-img-stage" data-backdrop="dark" tabIndex={0} aria-label="견본 방 그림">
      <img src={url} alt="인물을 세운 견본 방" width={width ? width * zoom : undefined} onLoad={(event) => setWidth(event.currentTarget.naturalWidth)} />
    </div>
  </figure>
}

export function WallOutput({ gameId, view, version }: FinalOutputProps<'wall'>) {
  const [images, setImages] = useState<(string | null)[]>([])
  const { char } = view
  useEffect(() => {
    let alive = true
    void Promise.all(ART.map(({ file }) => window.wb.makerImage(gameId, char, file))).then(
      (urls) => { if (alive) setImages(urls) },
      () => { if (alive) setImages([]) }
    )
    return () => { alive = false }
  }, [gameId, char, version])
  return <section aria-label="벽 세트 마무리">
    <WallRoomReview gameId={gameId} char={char} file="05-wall/review/room.png" version={version} />
    {images.some(Boolean) && <details className="mk-wall-pieces">
      <summary>개별 벽 조각</summary>
      {ART.map(({ file, label }, i) => images[i] && <figure className="mk-figure" key={file}>
        <figcaption className="caption">{label}</figcaption>
        <div className="mk-img-stage" data-backdrop="dark">
          <img src={images[i]} alt={label} style={{ imageRendering: 'pixelated' }} />
        </div>
      </figure>)}
    </details>}
  </section>
}
