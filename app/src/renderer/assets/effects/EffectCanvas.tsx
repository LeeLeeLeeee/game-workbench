import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { AssetEffect } from '../../../shared/assetEffects'
import { effectMargin, webglEffectFragment } from '../../../shared/effectShader'
import { dataUrlToBlob } from '../sprite'

interface Frame { x: number; y: number; width: number; height: number }
interface EffectCanvasProps {
  smooth?: boolean
  src: string
  frame?: Frame | null
  effects: readonly AssetEffect[]
  timeMs: number
  scale: number
  probeId?: string | null
  onBrightPixels?: (count: number) => void
  onError?: (reason: string) => void
}

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

function compile(gl: WebGL2RenderingContext, type: number, text: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('효과 셰이더를 만들 수 없습니다.')
  gl.shaderSource(shader, text)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  const message = gl.getShaderInfoLog(shader)
  gl.deleteShader(shader)
  throw new Error(`효과 셰이더 컴파일 실패 · ${message}`)
}

function link(gl: WebGL2RenderingContext, source: string) {
  const shaders: WebGLShader[] = []
  const program = gl.createProgram()
  if (!program) throw new Error('효과 프로그램을 만들 수 없습니다.')
  try {
    shaders.push(compile(gl, gl.VERTEX_SHADER, VERTEX))
    shaders.push(compile(gl, gl.FRAGMENT_SHADER, source))
    for (const shader of shaders) gl.attachShader(program, shader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`효과 셰이더 연결 실패 · ${gl.getProgramInfoLog(program)}`)
    return {
      source, program,
      sheet: gl.getUniformLocation(program, 'fx_sheet'),
      frame: gl.getUniformLocation(program, 'fx_frame'),
      pad: gl.getUniformLocation(program, 'fx_pad'),
      time: gl.getUniformLocation(program, 'fx_time')
    }
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  } finally {
    for (const shader of shaders) gl.deleteShader(shader)
  }
}

export class EffectRenderer {
  private readonly gl: WebGL2RenderingContext
  private readonly texture: WebGLTexture
  private sheet: ImageBitmap | null = null
  private programs = new Map<boolean, ReturnType<typeof link>>()
  private sources = new Map<boolean, { effects: readonly AssetEffect[]; probeId: string | null; text: string }>()
  private mask = new Uint8Array(0)
  private lastProbe: { sheet: ImageBitmap; frameKey: string; program: WebGLProgram; count: number } | null = null

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('이 장치에서 WebGL2 효과 미리보기를 열 수 없습니다.')
    this.gl = gl
    const texture = gl.createTexture()
    if (!texture) throw new Error('그림 텍스처를 만들 수 없습니다.')
    this.texture = texture
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  }

  private programFor(effects: readonly AssetEffect[], probeId: string | null) {
    const probing = probeId !== null
    let source = this.sources.get(probing)
    if (source?.effects !== effects || source.probeId !== probeId) {
      source = { effects, probeId, text: webglEffectFragment(effects, probeId) }
      this.sources.set(probing, source)
    }
    const cached = this.programs.get(probing)
    if (cached?.source === source.text) return cached
    const result = link(this.gl, source.text)
    if (cached) this.gl.deleteProgram(cached.program)
    this.programs.set(probing, result)
    return result
  }

  draw(sheet: ImageBitmap, frame: Frame, effects: readonly AssetEffect[], timeMs: number, probeId: string | null = null): number | null {
    const gl = this.gl
    const pad = effectMargin(effects)
    const width = frame.width + 2 * pad
    const height = frame.height + 2 * pad
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
    gl.viewport(0, 0, width, height)
    if (this.sheet !== sheet) {
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
      this.sheet = sheet
    }
    const paint = (p: ReturnType<typeof link>) => {
      gl.useProgram(p.program)
      gl.uniform1i(p.sheet, 0)
      gl.uniform4i(p.frame, frame.x, frame.y, frame.width, frame.height)
      gl.uniform1i(p.pad, pad)
      gl.uniform1f(p.time, timeMs / 1000)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    let count: number | null = null
    const index = probeId ? effects.findIndex((e) => e.on && e.kind === 'glow') : -1
    if (index >= 0 && effects[index].id === probeId) {
      const p = this.programFor(effects, probeId)
      // A static map with glow first can play indefinitely without another GPU readback.
      const moving = effects.slice(0, index).some((e) => e.on && (e.kind === 'shake' || e.kind === 'fog'))
      const frameKey = [frame.x, frame.y, width, height, pad, moving ? timeMs : 0].join(',')
      const last = this.lastProbe
      if (last?.sheet === sheet && last.frameKey === frameKey && last.program === p.program) count = last.count
      else {
        paint(p)
        if (this.mask.length !== width * height * 4) this.mask = new Uint8Array(width * height * 4)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.mask)
        count = 0
        for (let i = 3; i < this.mask.length; i += 4) if (this.mask[i] > 0) count++
        this.lastProbe = { sheet, frameKey, program: p.program, count }
      }
    }
    paint(this.programFor(effects, null))
    return count
  }

  dispose() {
    for (const p of this.programs.values()) this.gl.deleteProgram(p.program)
    this.gl.deleteTexture(this.texture)
  }
}

export function EffectCanvas({ smooth, src, frame, effects, timeMs, scale, probeId, onBrightPixels, onError }: EffectCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<EffectRenderer | null>(null)
  const [loaded, setLoaded] = useState<{ src: string; bitmap: ImageBitmap } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const report = useEffectEvent((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    setProblem(reason)
    onError?.(reason)
  })
  const reportCount = useEffectEvent((count: number) => onBrightPixels?.(count))
  useLayoutEffect(() => {
    if (!canvas.current) return
    try { renderer.current = new EffectRenderer(canvas.current) }
    catch (error) { report(error) }
    return () => { renderer.current?.dispose(); renderer.current = null }
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    let bitmap: ImageBitmap | undefined
    async function load() {
      const blob = src.startsWith('data:') ? dataUrlToBlob(src) : await (await fetch(src, { signal: abort.signal })).blob()
      bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      if (abort.signal.aborted) { bitmap.close(); return }
      setLoaded({ src, bitmap })
    }
    void load().catch((error: unknown) => { if (!abort.signal.aborted) report(error) })
    return () => { abort.abort(); bitmap?.close() }
  }, [src])

  const bitmap = loaded?.src === src ? loaded.bitmap : null
  const width = frame?.width ?? bitmap?.width ?? 0
  const height = frame?.height ?? bitmap?.height ?? 0
  const x = frame?.x ?? 0
  const y = frame?.y ?? 0
  const pad = effectMargin(effects)
  const probe = onBrightPixels ? probeId ?? null : null
  useLayoutEffect(() => {
    if (!bitmap || !renderer.current) return
    try {
      const count = renderer.current.draw(bitmap, { x, y, width, height }, effects, timeMs, probe)
      if (count !== null) reportCount(count)
      setProblem(null)
    } catch (error) { report(error) }
  }, [bitmap, x, y, width, height, effects, timeMs, probe])

  return <>
    <canvas ref={canvas} role="img" aria-label="효과 미리보기" style={{
      display: bitmap && !problem ? 'block' : 'none', flex: 'none', imageRendering: smooth ? 'auto' : 'pixelated',
      width: (width + 2 * pad) * scale, height: (height + 2 * pad) * scale
    }} />
    {problem && !onError && <div role="alert">
      <p>미리 보기 실패</p>
      <details><summary>오류 자세히</summary>{problem}</details>
    </div>}
  </>
}
