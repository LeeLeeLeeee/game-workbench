import { useEffect, useState } from 'react'
import { directionInfo, directionView } from '../../../shared/maker/directions'
import { Badge } from '../../ui'
import { AsepriteButton } from '../AsepriteButton'
import type { FinalOutputProps } from './FinalOutput'
import { directionVerdict } from './helpers'

const comparisonFile = '07-directions/review/directions.png'

export function DirectionsOutput({ gameId, view, version, backdrop, directionReview }: FinalOutputProps<'character'>) {
  const { char, spec, job } = view
  const info = directionInfo(spec)
  const step = job.steps.find(entry => entry.id === '07-directions')
  const checked = step?.outputs.some(output => output.file === comparisonFile) ?? false
  const [picture, setPicture] = useState<string | null>(null)

  useEffect(() => {
    if (!checked) return
    let current = true
    void window.wb.makerImage(gameId, char, comparisonFile).then(
      src => { if (current) setPicture(src) },
      () => { if (current) setPicture(null) }
    )
    return () => { current = false }
  }, [gameId, char, version, checked])

  if (!info || !checked || !picture) return <div className="mk-empty">아직 검사한 방향 그림이 없습니다</div>

  const labels = ['기준 그림', ...info.draw.map(id => directionView(id).label)]
  return <figure className="mk-figure">
    <figcaption className="caption">{labels.join(' / ')} (왼쪽부터)</figcaption>
    <div className="mk-img-stage" data-backdrop={backdrop}>
      <img src={picture} alt={labels.join(', ')} style={{ maxWidth: '100%', imageRendering: 'pixelated' }} />
    </div>
    <ul className="mk-checks mk-direction-checks" aria-label="방향별 검사">
      {info.draw.map(id => {
        const label = directionView(id).label
        const { text, tier, detail } = directionVerdict(step?.checks ?? [], id)
        const motion = `07-directions/${id}`
        const hasEditor = step?.outputs.some(output => output.file === `${motion}.aseprite`)
        return <li key={id}>
          <span className="check-label">{label}</span>
          <Badge text={text} tier={tier} />
          <span className="check-detail" title={detail}>{detail}</span>
          <div className="mk-direction-editor">
            {directionReview && hasEditor && <AsepriteButton gameId={gameId} name={char} source="maker" motion={motion} />}
          </div>
        </li>
      })}
    </ul>
  </figure>
}
