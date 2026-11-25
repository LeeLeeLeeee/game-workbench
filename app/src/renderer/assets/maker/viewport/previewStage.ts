// A preview's stage: one side looked at straight on, fitted to the skeleton. It edits nothing; a press asks the 3D
// screen to look from its side, and the side preview places bones while 뼈 추가 놓기 is on.
import { Vector2, Vector3 } from 'three'
import type { GlHub } from './glHub'
import { DRAG_START, type Looks, type PaneProps, type PreviewView } from './look'
import { createPane, type Aim } from './pane'

export interface PreviewStage {
  draw: () => void
  look: (view: PreviewView) => void
  dispose: () => void
}

export function createPreviewStage(
  host: HTMLDivElement,
  gl: GlHub,
  props: { current: PaneProps & { onPreviewClick?: (view: PreviewView) => void } },
  looks: { current: Looks },
  view: PreviewView
): PreviewStage {
  // Nothing turns or zooms a preview: the camera looks at a fixed point it is moved around.
  const aim: Aim = { target: new Vector3(), update: () => pane.camera.lookAt(aim.target) }
  const pane = createPane(host, gl, props, looks, view === 'side', () => aim, {
    hovered: () => null,
    dragging: () => false,
    afterDraw: () => undefined,
    afterRender: () => undefined
  })

  /** Where the press began, and whether it then moved past DRAG_START: a drag across a preview changes nothing. */
  let pressedAt: Vector2 | null = null
  let dragged = false
  const onDown = (e: PointerEvent): void => {
    pressedAt = pane.pointer(e)
    dragged = false
    if (pane.place.here()) pane.place.down(e)
  }
  const onMove = (e: PointerEvent): void => {
    if (pressedAt !== null && e.buttons !== 0 && pane.pointer(e).distanceTo(pressedAt) > DRAG_START) dragged = true
    if (pane.place.here()) {
      pane.place.move(pane.pointer(e))
      return
    }
    host.style.cursor = props.current.onPreviewClick ? 'pointer' : ''
  }
  const onLeave = (): void => {
    if (pane.place.here()) {
      pane.place.leave()
      return
    }
    host.style.cursor = ''
  }
  // A preview pressed (not dragged): the 3D screen looks from its side.
  const onClick = (): void => {
    const placed = pane.place.takePlaced()
    const moved = dragged
    pressedAt = null
    dragged = false
    if (placed || moved || pane.place.here()) return
    props.current.onPreviewClick?.(view)
  }
  host.addEventListener('click', onClick)
  host.addEventListener('pointerdown', onDown, { capture: true })
  host.addEventListener('pointermove', onMove)
  host.addEventListener('pointerleave', onLeave)

  pane.start()

  return {
    draw: pane.draw,
    look: pane.look,
    dispose: () => {
      host.removeEventListener('pointerdown', onDown, { capture: true })
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      host.removeEventListener('click', onClick)
      pane.dispose()
    }
  }
}
