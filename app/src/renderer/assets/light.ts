// Godot 2D point-light preview of one frame (docs/asset-light-preview.md "조명 계산", matched to Godot 4 in the
// light gate within 1/255). Pure: no DOM, so tests/unit can run it.

/** One PointLight2D. x, y: sprite pixels from the frame's top-left, screen-fixed (not mirrored by flip). */
export interface Light {
  x: number
  y: number
  /** PointLight2D.height in sprite pixels. */
  height: number
  /** Light2D.energy. */
  energy: number
  /** Radial GradientTexture2D radius in sprite pixels (texture size 2 × radius, texture_scale 1). */
  radius: number
  /** Light2D.color, 0–1. */
  color: readonly [number, number, number]
}

export interface LightScene {
  lights: Light[]
  /** CanvasModulate grey, 0–1. */
  ambient: number
  /** Sprite2D.flip_h. */
  flip: boolean
}

/** Unit normals per sheet pixel (x, y, z; +y up), from a normal map as Godot reads it. */
export interface Normals {
  width: number
  xyz: Float32Array
}

/** x = R, y = G (green up) as −1–1; z = √max(0, 1 − x² − y²), B unused; then normalized. */
export function decodeNormals(rgba: ArrayLike<number>, width: number, height: number): Normals {
  const xyz = new Float32Array(width * height * 3)
  for (let p = 0; p < width * height; p++) {
    const x = (rgba[p * 4] / 255) * 2 - 1
    const y = (rgba[p * 4 + 1] / 255) * 2 - 1
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    const length = Math.hypot(x, y, z)
    xyz[p * 3] = x / length
    xyz[p * 3 + 1] = y / length
    xyz[p * 3 + 2] = z / length
  }
  return { width, xyz }
}

export interface FrameSource {
  /** Sheet RGBA, row-major, raw values (no color-space conversion). */
  rgba: ArrayLike<number>
  sheetWidth: number
  frameWidth: number
  frameHeight: number
  /** 0-based frame index. */
  frame: number
  /** null: the motion has no normal map → no N·L, attenuation only (Godot without a normal texture). */
  normals: Normals | null
}

/**
 * The frame as Godot draws it (mirrored when flip), RGBA frameWidth × frameHeight:
 * rgb = round(255 · clamp(C · (ambient + Σ color · energy · att · N·L))), alpha copied, alpha-0 pixels left 0.
 * att = round(255 · clamp(1 − d ÷ (radius − 0.5))) ÷ 255 (the gradient texel), N·L = max(0, N · normalize(dx, −dy, height)).
 */
export function lightFrame(src: FrameSource, scene: LightScene): Uint8ClampedArray<ArrayBuffer> {
  const { rgba, sheetWidth, frameWidth: fw, frameHeight: fh, frame, normals } = src
  const out = new Uint8ClampedArray(fw * fh * 4)
  for (let py = 0; py < fh; py++) {
    for (let px = 0; px < fw; px++) {
      const sx = frame * fw + (scene.flip ? fw - 1 - px : px)
      const s = (py * sheetWidth + sx) * 4
      const alpha = rgba[s + 3]
      if (alpha === 0) continue
      const sum = [scene.ambient, scene.ambient, scene.ambient]
      for (const light of scene.lights) {
        const dx = light.x - (px + 0.5)
        const dy = light.y - (py + 0.5)
        const falloff = Math.min(1, Math.max(0, 1 - Math.hypot(dx, dy) / (light.radius - 0.5)))
        const att = Math.round(falloff * 255) / 255
        if (att === 0) continue
        const nl = normals === null ? 1 : normalDotLight(normals, py * normals.width + sx, scene.flip, dx, dy, light.height)
        for (let c = 0; c < 3; c++) sum[c] += light.color[c] * light.energy * att * nl
      }
      const o = (py * fw + px) * 4
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(255 * Math.min(1, Math.max(0, (rgba[s + c] / 255) * sum[c])))
      out[o + 3] = alpha
    }
  }
  return out
}

/** max(0, N · normalize(dx, −dy, height)); flip negates N.x (Godot: normal.xy *= sign(src_rect.zw)). */
function normalDotLight(normals: Normals, p: number, flip: boolean, dx: number, dy: number, height: number): number {
  const nx = flip ? -normals.xyz[p * 3] : normals.xyz[p * 3]
  const length = Math.hypot(dx, dy, height)
  const dot = (nx * dx - normals.xyz[p * 3 + 1] * dy + normals.xyz[p * 3 + 2] * height) / length
  return Math.max(0, dot)
}

export const DEFAULT_AMBIENT = 0.73
export const WHITE = [1, 1, 1] as const
/** #ffd9a0, the warm swatch of the light card. */
export const WARM = [1, 217 / 255, 160 / 255] as const

/**
 * Light n (0-based) for a motion, per the spec's defaults ("그린 그림에 절반 세기"): white (light 2 warm, as on
 * Light.dc.html), energy 0.57,
 * radius = frame width × 3, height = opaque height × 0.4, placed opaque height × 0.75 from the centre of the
 * motion's opaque box (union of all frames, as normal_lab.py clip_frame_box): light 1 to the upper left,
 * later lights a quarter turn further clockwise (upper right, lower right).
 */
export function defaultLight(rgba: ArrayLike<number>, sheetWidth: number, frameWidth: number, frameHeight: number, n: number): Light {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let y = 0; y < frameHeight; y++) {
    for (let x = 0; x < sheetWidth; x++) {
      if (rgba[(y * sheetWidth + x) * 4 + 3] !== 255) continue
      const fx = x % frameWidth
      ;[x0, x1, y0, y1] = [Math.min(x0, fx), Math.max(x1, fx), Math.min(y0, y), Math.max(y1, y)]
    }
  }
  if (x1 < 0) [x0, x1, y0, y1] = [0, frameWidth - 1, 0, frameHeight - 1]
  const height = y1 + 1 - y0
  const angle = ((135 - 90 * n) * Math.PI) / 180
  return {
    x: Math.round((x0 + x1 + 1) / 2 + 0.75 * height * Math.cos(angle)),
    y: Math.round((y0 + y1 + 1) / 2 - 0.75 * height * Math.sin(angle)),
    height: Math.round(height * 0.4),
    energy: 0.57,
    radius: frameWidth * 3,
    color: n === 1 ? WARM : WHITE
  }
}
