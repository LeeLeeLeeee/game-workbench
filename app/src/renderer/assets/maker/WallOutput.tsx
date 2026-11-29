import { useEffect, useState } from 'react'
import type { FinalOutputProps } from './FinalOutput'

const ART = [
  { file: '05-wall/review/room.png', label: '인물을 세운 견본 방' },
  { file: 'walls.png', label: '높은 벽 조각' },
  { file: 'walls-low.png', label: '낮은 벽 조각' }
]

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
  if (!images.some(Boolean)) return <div className="mk-empty">아직 견본 방이 없습니다</div>
  return <section aria-label="벽 세트 마무리">
    {ART.map(({ file, label }, i) => images[i] && <figure className="mk-figure" key={file}>
      <figcaption className="caption">{label}</figcaption>
      <div className="mk-img-stage" data-backdrop="dark">
        <img src={images[i]} alt={label} style={{ imageRendering: 'pixelated' }} />
      </div>
    </figure>)}
  </section>
}
