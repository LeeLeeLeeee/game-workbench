import { useEffect, useState } from 'react'
import type { Point } from '../../../shared/maker/projection'
import { isRecord } from '../../../shared/validators'
import { isWeaponPoseSet, WEAPON_POSES, type WeaponPose, type WeaponPoseSet } from '../../../shared/weapon'
import { Button } from '../../ui'
import type { FinalOutputProps } from './FinalOutput'
import { GripMarker } from './GripMarker'

const labels: Record<WeaponPose, string> = { held: '들기', raised: '치켜들기', swing_a: '휘두르기', swing_b: '내리치기' }
const previewFile = '06-poses/review/held-character.png'

export function PosesOutput({ gameId, view, version, editable, backdrop, edits, onEdits }: FinalOutputProps<'item'>) {
  const [result, setResult] = useState<{ poses: WeaponPoseSet; sheet: string; preview: string | null } | null>(null)
  const [scale, setScale] = useState(4)
  const { char } = view
  const { size } = view.spec.item
  const showPreview = view.job.steps.find((step) => step.id === '06-poses')?.outputs.some((output) => output.file === previewFile) ?? false
  useEffect(() => {
    let alive = true
    const read = async () => {
      const json = await window.wb.makerJson(gameId, char, '06-poses/item.json')
      if (!isRecord(json) || !isWeaponPoseSet(json.poseSet, size)) return null
      const [sheet, preview] = await Promise.all([
        window.wb.makerImage(gameId, char, `06-poses/${json.poseSet.sheet}`),
        showPreview ? window.wb.makerImage(gameId, char, previewFile).catch(() => null) : null
      ])
      return sheet === null ? null : { poses: json.poseSet, sheet, preview }
    }
    void read().then((next) => { if (alive) setResult(next) }, () => { if (alive) setResult(null) })
    return () => { alive = false }
  }, [gameId, char, version, showPreview, size])

  if (result === null) return <div className="mk-empty">아직 자세 결과가 없습니다</div>
  const draft = edits !== null && 'poses' in edits ? edits.poses : {}
  const moveGrip = (pose: WeaponPose, point: Point) => {
    const next = { ...draft, [pose]: point }
    const original = result.poses.poses[pose].grip
    if (original[0] === point[0] && original[1] === point[1]) delete next[pose]
    onEdits(Object.keys(next).length ? { poses: next } : null)
  }

  return <section aria-label="무기 자세" className="mk-item-output mk-weapon-output">
    <div className="light-views mk-view-switch" role="group" aria-label="자세 배율">
      {[1, 4].map((value) => <Button key={value} pressed={scale === value} onClick={() => setScale(value)}>{value}배</Button>)}
    </div>
    {editable && <p className="caption">분홍색 잡는 점을 끌거나 방향키로 옮기세요. 노란색은 무기 끝입니다.</p>}
    <div className="mk-weapon-poses">
      {WEAPON_POSES.map((pose) => {
        const cell = result.poses.poses[pose]
        return <figure className="mk-figure" key={pose}>
          <figcaption className="caption">{labels[pose]} · {cell.angle}°</figcaption>
          <div className="mk-img-stage" data-backdrop={backdrop}>
            <svg width={size * scale} height={size * scale} viewBox={`0 0 ${size} ${size}`} aria-label={labels[pose]}>
              <image href={result.sheet} x={-cell.cell * size} width={size * WEAPON_POSES.length} height={size} style={{ imageRendering: 'pixelated' }} />
              <circle cx={cell.tip[0] + 0.5} cy={cell.tip[1] + 0.5} r={0.9} fill="none" stroke="#f5b82e" strokeWidth={0.6} aria-hidden="true" />
              <GripMarker size={size} grip={draft[pose] ?? cell.grip} interactive={editable} label={`${labels[pose]} 잡는 점`} onGrip={(point) => moveGrip(pose, point)} />
            </svg>
          </div>
        </figure>
      })}
    </div>
    {editable && Object.keys(draft).length > 0 && <Button onClick={() => onEdits(null)}>잡는 점 되돌리기</Button>}
    {result.preview && <figure className="mk-figure">
      <figcaption className="caption">{result.poses.madeFor} 손에 붙인 모습</figcaption>
      <div className="mk-img-stage" data-backdrop={backdrop}>
        <img src={result.preview} alt={`${result.poses.madeFor}의 기준 그림에 붙인 무기`} style={{ imageRendering: 'pixelated' }} />
      </div>
    </figure>}
  </section>
}
