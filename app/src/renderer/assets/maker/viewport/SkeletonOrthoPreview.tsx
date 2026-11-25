// A 2D preview beside the 3D screen: one side looked at straight on, drawn by the editor's one renderer.
import { useEffect, useRef, useState } from 'react'
import type { GlHub } from './glHub'
import { viewLabel, type Looks, type PaneProps, type PreviewView } from './look'
import { createPreviewStage, type PreviewStage } from './previewStage'

interface PreviewProps extends PaneProps {
  gl: GlHub
  view: PreviewView
  /** The note after its name (옆 · 그림 AI에 보내는 그림). */
  caption?: string
  /** Pressed (not while placing): the 3D screen should look from this side. */
  onPreviewClick?: (view: PreviewView) => void
}

export function SkeletonOrthoPreview(props: PreviewProps) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const stage = useRef<PreviewStage | null>(null)
  const looks = useRef<Looks>({ view: props.view, flesh: props.flesh, axes: props.axes })
  looks.current = { view: props.view, flesh: props.flesh, axes: props.axes }
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (host.current === null) return
    try {
      stage.current = createPreviewStage(host.current, latest.current.gl, latest, looks, latest.current.view)
    } catch {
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
  }, [props.skeleton, props.mode, props.selected, props.flesh, props.axes, props.drafting, props.colours, props.placing])

  useEffect(() => {
    stage.current?.look(props.view)
  }, [props.view])

  const label = viewLabel(props.view)
  return (
    <div className="mk-viewport">
      <div
        ref={host}
        role="img"
        aria-label={`${label}에서 본 미리보기${props.caption ? `, ${props.caption}` : ''}`}
        title={props.onPreviewClick ? '누르면 큰 화면을 이 방향으로 돌립니다' : undefined}
        className="mk-viewport-gl mk-preview-gl"
      />
      {failed && <p className="mk-viewport-failed">미리보기를 열 수 없습니다</p>}
      <span className="mk-pane-label">
        {label}
        {props.caption && <span className="caption"> · {props.caption}</span>}
      </span>
    </div>
  )
}
