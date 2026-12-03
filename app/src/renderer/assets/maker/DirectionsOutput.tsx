import { useEffect, useState } from 'react'
import { directionInfo, directionView } from '../../../shared/maker/directions'
import type { FinalOutputProps } from './FinalOutput'

const comparisonFile = '07-directions/review/directions.png'

export function DirectionsOutput({ gameId, view, version, backdrop }: FinalOutputProps<'character'>) {
  const { char, spec, job } = view
  const info = directionInfo(spec)
  const checked = job.steps.find(step => step.id === '07-directions')?.outputs.some(output => output.file === comparisonFile) ?? false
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
  </figure>
}
