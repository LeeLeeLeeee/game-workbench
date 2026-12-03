import { useEffect, useRef, useState } from 'react'
import { pixelScale } from './helpers'

interface Props {
  gameId: string
  char: string
  madeFor: string
  file: string | undefined
  version: string | null
  backdrop: 'light' | 'dark'
}

export function WeaponScalePreview({ gameId, char, madeFor, file, version, backdrop }: Props) {
  const [src, setSrc] = useState<string | null | undefined>()
  useEffect(() => {
    if (!file) return
    let alive = true
    void window.wb.makerImage(gameId, char, file).then(
      (image) => { if (alive) setSrc(image) },
      () => { if (alive) setSrc(null) }
    )
    return () => { alive = false }
  }, [gameId, char, file, version])
  return <section className="mk-weapon-scale" aria-label="캐릭터가 무기를 쥔 모습">
    <p className="caption">{madeFor} · 기준 그림</p>
    <div className="mk-weapon-scale-views">
      {[1, 4].map((scale) => <HeldPicture key={scale} madeFor={madeFor} backdrop={backdrop}
        src={file ? src : null} maxScale={scale} />)}
    </div>
  </section>
}

function HeldPicture({ madeFor, backdrop, src, maxScale }: Pick<Props, 'madeFor' | 'backdrop'> & {
  src: string | null | undefined
  maxScale: number
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [imageWidth, setImageWidth] = useState(0)
  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])
  const scale = width > 0 && imageWidth > 0 ? Math.min(maxScale, pixelScale(imageWidth, 1, width)) : maxScale
  const scaleLabel = scale < 1 ? '화면에 맞춤' : `${scale}배`
  return <figure className="mk-figure">
    <figcaption className="caption">{scale === 1 && maxScale === 1 ? '실제 크기' : scaleLabel}</figcaption>
    <div ref={stage} className="mk-img-stage" data-backdrop={backdrop}>
      {src ? <img src={src} alt={`${madeFor} 손에 쥔 무기 · ${scaleLabel}`}
        onLoad={(event) => setImageWidth(event.currentTarget.naturalWidth)} style={{ zoom: scale }} />
        : <span className="mk-weapon-scale-empty">{src === undefined ? '그림을 읽는 중' : '손에 쥔 그림이 없습니다.'}</span>}
    </div>
  </figure>
}
