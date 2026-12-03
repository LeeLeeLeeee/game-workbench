import { useEffect, useState } from 'react'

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
      {[1, 4].map((scale) => <figure className="mk-figure" key={scale}>
        <figcaption className="caption">{scale === 1 ? '실제 크기' : '4배'}</figcaption>
        <div className="mk-img-stage" data-backdrop={backdrop}>
          {file && src ? <img src={src} alt={`${madeFor} 손에 쥔 무기 · ${scale}배`} style={{ zoom: scale }} />
            : <span className="mk-weapon-scale-empty">{file && src === undefined ? '그림을 읽는 중' : '손에 쥔 그림이 없습니다.'}</span>}
        </div>
      </figure>)}
    </div>
  </section>
}
