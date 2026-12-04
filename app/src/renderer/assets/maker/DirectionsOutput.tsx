import { useEffect, useState } from 'react'
import { directionInfo, directionView } from '../../../shared/maker/directions'
import { Badge } from '../../ui'
import { AsepriteButton } from '../AsepriteButton'
import type { FinalOutputProps } from './FinalOutput'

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
    <ul className="mk-checks" aria-label="방향별 다른 모델 검사">
      {info.draw.map(id => {
        const result = step?.checks.find(check => check.id === 'directionLook' && check.candidate === `07-directions/${id}.png`)
        const passed = result?.severity === 'pass'
        const motion = `07-directions/${id}`
        const hasEditor = step?.outputs.some(output => output.file === `${motion}.aseprite`)
        return <li key={id}>
          <span className="check-label">{directionView(id).label}</span>
          <Badge text={passed ? '통과' : '주의'} tier={passed ? 'done' : 'attention'} />
          <span className="check-detail">{result?.detail ?? '다른 모델 검사 안 함'}</span>
          {directionReview && hasEditor && <AsepriteButton gameId={gameId} name={char} source="maker" motion={motion} />}
        </li>
      })}
    </ul>
  </figure>
}
