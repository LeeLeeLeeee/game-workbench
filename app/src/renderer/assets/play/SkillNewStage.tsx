import { useLayoutEffect, useRef, useState } from 'react'
import type { Delivery } from '../../../shared/arena'
import type { CombatView } from '../../../shared/combat'
import type { SkillFile } from '../../../shared/playAssets'
import type { MotionView } from '../../../shared/types'
import { motionDurations } from '../../gym/effects'
import { sheetBox, trialLayout, trialScale } from './newSkillLayout'

function Sprite({ motion, frame, foot, faceBack = false }: { motion: MotionView; frame: number; foot: number; faceBack?: boolean }) {
  const { sheet } = motion
  const box = sheetBox(sheet, foot)
  return <g transform={faceBack ? `translate(${2 * foot} 0) scale(-1 1)` : undefined}>
    <svg {...box} viewBox={`${frame * sheet.frameWidth} 0 ${sheet.frameWidth} ${sheet.frameHeight}`}>
      <image href={sheet.image} width={sheet.sheetWidth} height={sheet.sheetHeight} />
    </svg>
  </g>
}

export function SkillNewStage({ skill, delivery, attacker, target, targetName, view = 'side' }: {
  skill: SkillFile; delivery: Delivery; attacker: MotionView; target: MotionView | null; targetName: string; view?: CombatView
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const resize = (): void => setSize({ width: element.clientWidth, height: element.clientHeight })
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    return () => observer.disconnect()
  }, [])

  const durations = motionDurations({ durations: attacker.durations, fps: attacker.fps, frameCount: attacker.sheet.frameCount })
  const { dash, attacks, area, flight, wall, targets, bounds } = trialLayout(skill, delivery, attacker.sheet, target, durations[skill.hitFrame], view)
  const scale = trialScale(bounds, Math.max(1, size.width - 24), Math.max(1, size.height - 20), wall !== null)
  const width = size.width / scale, height = size.height / scale
  const left = Math.round(bounds.x * scale - (size.width - bounds.width * scale) / 2) / scale
  const top = Math.round(bounds.y * scale - (size.height - bounds.height * scale) / 2) / scale
  const caption = targets.map((t, i) => {
    const range = t.hit ? '범위 안' : '범위 밖'
    const dashRange = t.hit ? '돌진 끝 안' : '바로 밖'
    const status = !t.boxes.length ? '몸 상자 없음' : wall !== null ? '벽 뒤' : dash ? dashRange : range
    return `${i + 1} 피격자 · ${status}`
  })
  if (!target) caption.push(`${targetName} 동작 없음`)
  if (!target?.hurtboxes) caption.push(`${targetName} 몸 기본값`)

  return <>
    <div className="pa-preview-stage pa-trial" ref={ref}>
      {size.width > 0 && size.height > 0 && <svg role="img" data-scale={scale} aria-label={`${skill.name} · ${attacker.name} ${skill.hitFrame + 1}번 · ${caption.join(' · ')}`}
        width="100%" height="100%" viewBox={`${left} ${top} ${width} ${height}`}>
        <line className="pa-floor" x1={left} x2={left + width} y1="0" y2="0" />
        <Sprite motion={attacker} frame={skill.hitFrame} foot={0} />
        {target && <Sprite motion={target} frame={0} foot={targets[0].foot} faceBack />}
        {dash > 0 && <line className="pa-dash" x1="0" x2={dash} y1="0" y2="0" />}
        {wall !== null && <g className="pa-flight">
          <line x1="0" x2={flight} y1="0" y2="0" />
          <circle cx="0" cy="0" r={delivery.radius} />
          <line className="pa-wall" x1={wall} x2={wall} y1={bounds.y} y2="0" />
        </g>}
        {area && <rect className="pa-area" x={area.x - area.radius} y={-3} width={2 * area.radius} height={3} />}
        {attacks.map((box, i) => <rect className="pa-attack-box" key={i} {...box} />)}
        {targets.map((t, i) => <g className="pa-target-boxes" key={i}>
          {t.boxes.map((box, j) => <rect key={j} {...box} />)}
        </g>)}
        {[0, ...(dash ? [dash] : []), ...(area ? [area.x] : [])].map((x) =>
          <path key={x} className="pa-foot" d={`M ${x - 2} 0 h 4 M ${x} -2 v 4`} />)}
      </svg>}
    </div>
    <p className="pa-preview-bar pa-trial-caption">{caption.join(' · ')}</p>
  </>
}
