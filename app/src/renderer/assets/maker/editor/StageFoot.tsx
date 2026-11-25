// Under the 3D screen: 조작법, the note row (what just happened, or how the mouse works), and what the panes show.
import { forwardRef, useState } from 'react'
import { Button } from '../../../ui'
import type { ColourMode } from '../boneColours'
import type { EditMode } from '../helpers'
import type { ViewId } from '../viewport/look'

/** Which axis the arrow keys move a joint along in each view: the screen's nearest one (2026-11-22). */
const ARROW_AXES: Record<ViewId, string> = {
  side: '화살표 키(1px): ←→ 앞뒤(x) · ↑↓ 위아래(y).',
  front: '화살표 키(1px): ←→ 옆(z) · ↑↓ 위아래(y).',
  back: '화살표 키(1px): ←→ 옆(z) · ↑↓ 위아래(y).',
  top: '화살표 키(1px): ←→ 앞뒤(x) · ↑↓ 옆(z).',
  tq: '화살표 키는 화면 방향에 가까운 축으로 1px 옮깁니다. 정확히 옮기려면 옆·앞·위 보기에서 누르세요.',
  free: '화살표 키는 화면 방향에 가까운 축으로 1px 옮깁니다. 정확히 옮기려면 옆·앞·위 보기에서 누르세요.'
}

interface FootProps {
  mode: EditMode
  hasPose: boolean
  /** The 3D screen's view, for the arrow keys' axes. */
  view3d: ViewId
  /** What just happened (null: `fallback`, how the mouse works in this mode). */
  note: { told: string | null; fallback: string }
  shows: { flesh: boolean; axes: boolean; colourMode: ColourMode; setFlesh: (on: boolean) => void; setAxes: (on: boolean) => void; setColourMode: (m: ColourMode) => void }
}

/** Its element is measured: the editor's work area takes the height left above it. */
export const StageFoot = forwardRef<HTMLDivElement, FootProps>(function StageFoot({ mode, hasPose, view3d, note, shows }, ref) {
  /** 조작법 open: how the mouse and keys work, over the 3D screen (the note row only says what just happened). */
  const [howto, setHowto] = useState(false)
  const text = note.told ?? note.fallback
  return (
    <div ref={ref} className="mk-stage-foot">
      {howto && (
        <div role="dialog" aria-label="조작법" className="mk-howto">
          <ul>
            <li>관절 끌기: {mode === 'build' ? '관절을 옮깁니다' : '뼈가 그쪽을 가리킵니다'}</li>
            <li>빈 곳 끌기: 화면을 돌립니다 · 휠: 확대 · 오른쪽 끌기: 화면 옮기기</li>
            <li>{ARROW_AXES[view3d]}</li>
            <li>오른쪽 미리보기를 누르면 큰 화면이 그 방향으로 돕니다</li>
            <li>밝을수록 가까운 쪽 뼈입니다</li>
            {mode === 'build' && hasPose && <li>‘뼈 놓기’에서는 돌림을 뺀 서 있는 자세로 보입니다</li>}
          </ul>
        </div>
      )}
      <Button pressed={howto} onClick={() => setHowto(!howto)}>
        조작법
      </Button>
      <p role="status" className="mk-note" data-told={note.told !== null} title={text}>
        {text}
      </p>
      <div role="group" aria-label="보이는 것" className="mk-segments mk-compact">
        <Button variant="segment" pressed={shows.flesh} onClick={() => shows.setFlesh(!shows.flesh)}>
          굵기 보기
        </Button>
        <Button variant="segment" pressed={shows.axes} onClick={() => shows.setAxes(!shows.axes)}>
          축 화살표
        </Button>
      </div>
      <div role="group" aria-label="살 색" className="mk-segments mk-compact">
        <Button variant="segment" pressed={shows.colourMode === 'branch'} onClick={() => shows.setColourMode('branch')}>
          색: 팔다리별
        </Button>
        <Button variant="segment" pressed={shows.colourMode === 'bone'} onClick={() => shows.setColourMode('bone')}>
          뼈마다
        </Button>
      </div>
    </div>
  )
})
