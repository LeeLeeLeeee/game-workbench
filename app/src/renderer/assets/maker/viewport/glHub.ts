// One WebGL renderer for the 3D screen and its previews (WP-3.1): it draws off screen, one pane at a time in its
// bottom-left corner, and each pane copies its picture onto its own 2D canvas. An editor holds one WebGL context
// instead of one per pane (Chromium keeps 16 at most, and each costs GPU memory).
import { WebGLRenderer, type Camera, type Scene } from 'three'
import { STAGE } from './look'

export interface GlHub {
  /** A pane starts using the renderer: made on the first one (throws when there is no WebGL). */
  acquire: () => void
  /** A pane let go: the renderer is dropped with the last one. */
  release: () => void
  /** Draws `scene` from `camera` onto `canvas` at its CSS size (w × h): the canvas is sized to it, as WebGLRenderer.setSize did. */
  paint: (canvas: HTMLCanvasElement, w: number, h: number, scene: Scene, camera: Camera) => void
}

export function createGlHub(): GlHub {
  let renderer: WebGLRenderer | null = null
  let users = 0
  return {
    acquire: () => {
      if (renderer === null) {
        renderer = new WebGLRenderer({ antialias: true })
        // Sizes below are device pixels already.
        renderer.setPixelRatio(1)
        renderer.setClearColor(STAGE)
        renderer.setScissorTest(true)
      }
      users++
    },
    release: () => {
      users = Math.max(0, users - 1)
      if (users > 0 || renderer === null) return
      renderer.dispose()
      renderer.forceContextLoss()
      renderer = null
    },
    paint: (canvas, w, h, scene, camera) => {
      if (renderer === null) return
      const dpr = window.devicePixelRatio || 1
      const dw = Math.floor(w * dpr)
      const dh = Math.floor(h * dpr)
      if (dw === 0 || dh === 0) return
      const gl = renderer.domElement
      // Grows only: the biggest pane fits, the others draw in a corner of it.
      if (gl.width < dw || gl.height < dh) renderer.setSize(Math.max(gl.width, dw), Math.max(gl.height, dh), false)
      renderer.setViewport(0, 0, dw, dh)
      renderer.setScissor(0, 0, dw, dh)
      renderer.render(scene, camera)
      if (canvas.width !== dw || canvas.height !== dh) {
        canvas.width = dw
        canvas.height = dh
      }
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      const ctx = canvas.getContext('2d')
      if (ctx === null) return
      // WebGL's corner (0, 0) is the bottom left: the canvas rows dh up from its bottom.
      ctx.drawImage(gl, 0, gl.height - dh, dw, dh, 0, 0, dw, dh)
    }
  }
}
