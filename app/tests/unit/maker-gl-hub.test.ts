// WP-3.1: the skeleton editor's 3D screen and its three previews share one WebGL renderer.
import { afterEach, describe, expect, it, vi } from 'vitest'

const made: { disposed: number; lost: number; renders: number; size: [number, number] }[] = []

vi.mock('three', () => ({
  // look.ts makes its UP vector on import.
  Vector3: class {},
  WebGLRenderer: class {
    state = { disposed: 0, lost: 0, renders: 0, size: [300, 150] as [number, number] }
    domElement = { width: 300, height: 150 }
    constructor() {
      made.push(this.state)
    }
    setPixelRatio(): void {}
    setClearColor(): void {}
    setScissorTest(): void {}
    setViewport(): void {}
    setScissor(): void {}
    setSize(w: number, h: number): void {
      this.domElement.width = w
      this.domElement.height = h
      this.state.size = [w, h]
    }
    render(): void {
      this.state.renders++
    }
    dispose(): void {
      this.state.disposed++
    }
    forceContextLoss(): void {
      this.state.lost++
    }
  }
}))

const { createGlHub } = await import('../../src/renderer/assets/maker/viewport/glHub')

/** A pane's 2D canvas, typed only as far as paint uses it (tests/ compile without the DOM lib). */
function canvas() {
  const copies: number[][] = []
  return {
    copies,
    el: { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => ({ drawImage: (...a: unknown[]) => copies.push(a.slice(1) as number[]) }) }
  }
}

describe('createGlHub', () => {
  afterEach(() => {
    made.length = 0
    vi.unstubAllGlobals()
  })

  it('makes one renderer for four panes and drops it with the last one', () => {
    const hub = createGlHub()
    expect(made).toHaveLength(0)
    for (let i = 0; i < 4; i++) hub.acquire()
    expect(made).toHaveLength(1)
    for (let i = 0; i < 3; i++) hub.release()
    expect(made[0].disposed).toBe(0)
    hub.release()
    expect(made[0]).toMatchObject({ disposed: 1, lost: 1 })
    // Opened again (React's effects run twice in development): a new one.
    hub.acquire()
    expect(made).toHaveLength(2)
  })

  it('grows to the biggest pane and copies each pane from the bottom-left corner at device pixels', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 })
    const hub = createGlHub()
    hub.acquire()
    const big = canvas()
    const small = canvas()
    const scene = {} as never
    const camera = {} as never
    hub.paint(big.el as never, 400, 300, scene, camera)
    hub.paint(small.el as never, 100, 120, scene, camera)
    expect(made[0].size).toEqual([800, 600])
    expect(made[0].renders).toBe(2)
    expect([big.el.width, big.el.height, big.el.style.width, big.el.style.height]).toEqual([800, 600, '400px', '300px'])
    expect(small.copies).toEqual([[0, 600 - 240, 200, 240, 0, 0, 200, 240]])
  })
})
