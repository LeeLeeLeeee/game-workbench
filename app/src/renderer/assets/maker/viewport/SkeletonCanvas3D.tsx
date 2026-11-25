// 3D 화면 (architecture §3-8): it owns no skeleton. It draws the one it gets and reports drags as domain requests
// (onMoveJoint / onAim / onRotate), then onCommit when the pointer lets go.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Button, Icon } from '../../../ui'
import { createEditStage, type EditStage } from './editStage'
import type { GlHub } from './glHub'
import { VIEWS, viewLabel, type EditProps, type Looks, type PreviewView, type ViewId } from './look'

interface Canvas3DProps extends EditProps {
  /** The editor's one renderer, shared with the previews. */
  gl: GlHub
  /** Turns to `view` whenever `n` changes (a preview was pressed); zoom and place stay. */
  lookRequest?: { view: PreviewView; n: number }
  /** The view it shows, on the first draw and whenever it changes (a button, a preview, turning by hand). */
  onViewChange?: (view: ViewId) => void
}

/** The view buttons: they turn the camera only, zoom and place stay (전체 보기 fits again). */
const VIEW_BUTTONS: ViewId[] = ['side', 'front', 'back', 'top', 'tq', 'free']

/** 자유 보기 돌리기: [aria-label, icon, yaw°, pitch°]. */
const NUDGES = [
  ['왼쪽으로 돌리기', 'chevronLeft', -15, 0],
  ['오른쪽으로 돌리기', 'chevronRight', 15, 0],
  ['위에서 보기 쪽으로', 'chevronUp', 0, 15],
  ['아래에서 보기 쪽으로', 'chevronDown', 0, -15]
] as const

/** Arrow key → [right, up] in screen steps. */
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

export function SkeletonCanvas3D(props: Canvas3DProps) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const stage = useRef<EditStage | null>(null)
  const [view, setView] = useState<ViewId>('tq')
  const looks = useRef<Looks>({ view, flesh: props.flesh, axes: props.axes })
  looks.current = { view, flesh: props.flesh, axes: props.axes }
  const [failed, setFailed] = useState(false)
  const [angles, setAngles] = useState<[number, number]>([0, 0])

  useEffect(() => {
    if (host.current === null) return
    const onAngles = (yaw: number, pitch: number): void => setAngles((a) => (a[0] === yaw && a[1] === pitch ? a : [yaw, pitch]))
    try {
      stage.current = createEditStage(host.current, latest.current.gl, latest, looks, onAngles, () => setView('free'))
    } catch {
      // No WebGL: the bone list, the number fields and the side view still edit everything.
      setFailed(true)
      return
    }
    return () => {
      stage.current?.dispose()
      stage.current = null
    }
  }, [])

  useEffect(() => {
    stage.current?.draw()
  }, [props.skeleton, props.mode, props.selected, props.readOnly, props.flesh, props.axes, props.drafting, props.colours, props.placing])

  useEffect(() => {
    // Turning by hand already left the view where it is.
    if (view !== 'free') stage.current?.look(view)
  }, [view])

  // The view shown, told to the editor (its note says which axis an arrow key moves along).
  useEffect(() => {
    latest.current.onViewChange?.(view)
  }, [view])

  // A preview pressed: turn to its side.
  const asked = props.lookRequest
  useEffect(() => {
    if (asked !== undefined) setView(asked.view)
  }, [asked?.n])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const arrow = ARROWS[e.key]
    if (arrow === undefined) return
    e.preventDefault()
    stage.current?.nudge(arrow[0], arrow[1])
  }

  const label = viewLabel(view)

  return (
    <div className="mk-viewport">
      <div
        ref={host}
        role="application"
        tabIndex={0}
        aria-label={`3D 뼈대, ${label} 보기. 고른 뼈 ${props.selected.bone}. 화살표 키로 1px씩 옮깁니다. 휠은 마우스 쪽으로 확대, 오른쪽 끌기는 화면 옮기기.`}
        className="mk-viewport-gl"
        onKeyDown={onKeyDown}
      />
      {failed && <p className="mk-viewport-failed">3D 화면을 열 수 없습니다</p>}
      {!failed && (
        <>
          <div role="group" aria-label="보는 방향" className="mk-segments mk-views mk-compact">
            {VIEW_BUTTONS.map((id) => (
              <Button key={id} variant="segment" pressed={view === id} onClick={() => setView(id)}>
                {VIEWS.find((v) => v.id === id)?.label}
              </Button>
            ))}
          </div>
          <div role="group" aria-label="화면 돌리기와 맞추기" className="mk-nudges mk-view-side mk-compact">
            {NUDGES.map(([name, icon, yaw, pitch]) => (
              <Button key={name} variant="icon" aria-label={name} onClick={() => stage.current?.turn(yaw, pitch)}>
                <Icon name={icon} size={16} />
              </Button>
            ))}
            <Button variant="segment" onClick={() => stage.current?.fit()}>
              전체 보기
            </Button>
          </div>
          <span className="mk-view-chip mono">
            {label} · 돌림 {angles[0]}° · 기울임 {angles[1]}°
          </span>
        </>
      )}
    </div>
  )
}
