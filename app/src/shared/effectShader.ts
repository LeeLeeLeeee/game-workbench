import type { AssetEffect, FogValues, ShakeValues } from './assetEffects'

export type EffectChain = (effects: readonly AssetEffect[], probeId?: string | null) => string
export type GodotEffectShader = (effects: readonly AssetEffect[], frameWidth: number, frameHeight: number) => string

export function shakeOffset(values: ShakeValues, timeMs: number): number {
  return Math.floor(values.amount * Math.sin(2 * Math.PI * values.rate * timeMs / 1000) + 0.5)
}

/** Match the float uniform and multiplication in the fragment shader before taking whole pixels. */
export function fogShift(values: FogValues, timeMs: number): number {
  const seconds = Math.fround(timeMs / 1000)
  const pixels = Math.floor(Math.fround(Math.fround(values.speed) * seconds))
  return values.direction === 'right' ? pixels : -pixels
}

/** Preserve render order and report enabled glow rows skipped after the first. */
export function selectShaderEffects(effects: readonly AssetEffect[]) {
  const active: AssetEffect[] = []
  const ignoredGlowIds: string[] = []
  let hasGlow = false
  for (const effect of effects) {
    if (!effect.on) continue
    if (effect.kind === 'glow' && hasGlow) {
      ignoredGlowIds.push(effect.id)
      continue
    }
    if (effect.kind === 'glow') hasGlow = true
    active.push(effect)
  }
  return { active, ignoredGlowIds }
}

export function effectMargin(effects: readonly AssetEffect[]): number {
  return selectShaderEffects(effects).active.reduce((margin, e) => {
    if (e.kind === 'fog') return margin
    return margin + Math.ceil(e.kind === 'shake' ? e.values.amount : e.values.radius)
  }, 0)
}

export function brightPixelCount(rgba: ArrayLike<number>, w: number, h: number, thresholdPct: number): number {
  let count = 0
  for (let i = 0; i < w * h * 4; i += 4) {
    const brightness = 2126 * rgba[i] + 7152 * rgba[i + 1] + 722 * rgba[i + 2]
    if (rgba[i + 3] > 0 && brightness > thresholdPct * 25500) count++
  }
  return count
}

// WebGL binds the sheet as a uniform and passes it through the effect chain.
const args = 'sampler2D sheet, ivec4 frame, float t, vec2 p'
const pass = 'sheet, frame, t, '
const scalar = (n: number): string => Number.isInteger(n) ? n.toFixed(1) : String(n)

// Both noise grids tile after 360 picture pixels, including across the default 3600 s Godot TIME rollover at integer speeds.
const fogPeriod = 360
const noise = `
float fx_hash(ivec2 point, int period) {
  point.x = int(mod(float(point.x), float(period)));
  uvec2 v = uvec2(point);
  uint h = v.x * 1664525u + v.y * 1013904223u;
  h ^= h >> 16u;
  h *= 2246822519u;
  return float((h ^ (h >> 13u)) & 16777215u) / 16777215.0;
}
float fx_noise(vec2 p, int period) {
  ivec2 c = ivec2(floor(p));
  vec2 f = smoothstep(vec2(0.0), vec2(1.0), fract(p));
  return mix(mix(fx_hash(c, period), fx_hash(c + ivec2(1, 0), period), f.x),
             mix(fx_hash(c + ivec2(0, 1), period), fx_hash(c + ivec2(1, 1), period), f.x), f.y);
}`

function stage(
  effect: AssetEffect,
  p: string,
  read: (point: string, local?: string) => string,
  write: (color: string) => string,
  suffix = ''
): string {
  const c = 'c' + suffix
  const s = 's' + suffix
  if (effect.kind === 'shake') {
    const { amount, rate, axis } = effect.values
    const direction = axis === 'x' ? 'vec2(1.0, 0.0)' : 'vec2(0.0, 1.0)'
    const shift = 'shift' + suffix
    return `float ${shift} = floor(${scalar(amount)} * sin(6.28318530718 * ${scalar(rate)} * t) + 0.5);
  ${read(`${p} - ${direction} * ${shift}`)}`
  }
  if (effect.kind === 'fog') {
    const { direction, speed, color, density } = effect.values
    const rgb = [1, 3, 5].map(i => scalar(parseInt(color.slice(i, i + 2), 16) / 255)).join(', ')
    return `${read(p, c)}
  vec2 q = ${p} - vec2(${direction === 'left' ? '-' : ''}mod(floor(${scalar(speed)} * t), ${scalar(fogPeriod)}), 0.0);
  float n = 0.65 * fx_noise(q / 24.0, ${fogPeriod / 24}) + 0.35 * fx_noise(q / 9.0 + vec2(17.0, 5.0), ${fogPeriod / 9});
  ${write(`vec4(mix(${c}.rgb, vec3(${rgb}), ${scalar(density / 100)} * (0.35 + 0.65 * n)), ${c}.a)`)}`
  }
  const { radius, strength, threshold } = effect.values
  if (strength === 0) return read(p)
  return `${read(p, c)}
  vec4 halo = vec4(0.0);
  for (int y = -${radius}; y <= ${radius}; y++) {
    for (int x = -${radius}; x <= ${radius}; x++) {
      vec2 delta = vec2(float(x), float(y));
      float d = length(delta);
      if (d > ${scalar(radius)}) { continue; }
      ${read(`${p} + delta`, s)}
      if (!fx_bright(${s}, ${scalar(threshold / 100)})) { continue; }
      float weight = ${s}.a * (1.0 - d / ${scalar(radius + 1)}) * ${scalar(strength / 100)};
      halo = max(halo, vec4(${s}.rgb * weight, weight));
    }
  }
  float alpha = ${c}.a + (1.0 - ${c}.a) * halo.a;
  if (alpha == 0.0) { ${write('vec4(0.0)')} } else {
    ${write(`vec4(min((${c}.rgb * ${c}.a + halo.rgb) / alpha, vec3(1.0)), alpha)`)}
  }`
}

const bright = `
bool fx_bright(vec4 c, float threshold) {
  return c.a > 0.0 && dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) > threshold;
}`
const outsideFrame = 'any(lessThan(xy, ivec2(0))) || any(greaterThanEqual(xy, frame.zw))'

/** A probe renders the threshold mask of the image entering the selected glow. */
export const effectChainGlsl: EffectChain = (effects, probeId) => {
  const parts = [`${bright}
vec4 fx_source(${args}) {
  ivec2 xy = ivec2(floor(p));
  if (${outsideFrame}) { return vec4(0.0); }
  return texelFetch(sheet, frame.xy + xy, 0);
}`]
  const { active } = selectShaderEffects(effects)
  if (active.some(e => e.kind === 'fog')) parts.push(noise)
  let prev = 'fx_source'
  for (const [i, effect] of active.entries()) {
    if (effect.id === probeId && effect.kind === 'glow') {
      parts.push(`vec4 fx_result(${args}) {
  return fx_bright(${prev}(${pass}p), ${scalar(effect.values.threshold / 100)}) ? vec4(1.0) : vec4(0.0);
}`)
      return parts.join('\n')
    }
    const name = `fx_stage_${i}`
    const write = (color: string) => `return ${color};`
    const read = (point: string, local?: string) => {
      const color = `${prev}(${pass}${point})`
      return local ? `vec4 ${local} = ${color};` : write(color)
    }
    parts.push(`vec4 ${name}(${args}) {
  ${stage(effect, 'p', read, write)}
}`)
    prev = name
  }
  parts.push(`vec4 fx_result(${args}) { return ${prev}(${pass}p); }`)
  return parts.join('\n')
}

export const webglEffectFragment: EffectChain = (effects, probeId) => `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D fx_sheet;
uniform ivec4 fx_frame;
uniform int fx_pad;
uniform float fx_time;
out vec4 fx_color;
${effectChainGlsl(effects, probeId)}
void main() {
  vec2 p = vec2(floor(gl_FragCoord.x) - float(fx_pad), float(fx_frame.w + fx_pad - 1) - floor(gl_FragCoord.y));
  vec4 c = fx_result(fx_sheet, fx_frame, fx_time, p);
  fx_color = vec4(c.rgb * c.a, c.a);
}`

// Godot 4.7's dummy renderer cannot resolve the built-in sampler through a
// function parameter. Inline the shared stages so all TEXTURE reads stay in fragment().
function godotEffectBody(effects: readonly AssetEffect[]): string {
  const emitSource = (point: string, dest: string) => `ivec2 xy = ivec2(floor(${point}));
  ${dest} = (${outsideFrame}) ? vec4(0.0) : texelFetch(TEXTURE, frame.xy + xy, 0);`
  let emit = emitSource
  for (const [i, effect] of effects.entries()) {
    const previous = emit
    const p = `p_${i}`
    emit = (point, dest) => {
      const read = (at: string, local?: string) => {
        if (!local) return previous(at, dest)
        return `vec4 ${local};
  {
    ${previous(at, local).replaceAll('\n', '\n  ')}
  }`
      }
      return `vec2 ${p} = ${point};
  ${stage(effect, p, read, color => `${dest} = ${color};`, `_${i}`)}`
    }
  }
  return emit('floor(pos) + origin - start', 'result')
}

export const godotEffectShader: GodotEffectShader = (effects, frameWidth, frameHeight) => {
  const { active } = selectShaderEffects(effects)
  return `// 지원하는 연결
// Sprite2D는 그림 한 장 전체 또는 region_rect, hframes/vframes로 고른 한 프레임을 그립니다.
// 반전, 배율, centered, offset을 사용할 수 있습니다.
// AnimatedSprite2D는 SpriteFrames의 한 프레임을 그립니다. 트림한 AtlasTexture와 margin도 지원합니다.
// 직접 그릴 때는 사각형 하나에 그림 한 장이나 한 프레임을 그립니다.
// 원본보다 크게 그리면 fx_rect_scale을 대상 사각형 크기 / 원본 영역 크기로 설정하세요.
// 지원하지 않음
// 한 사각형에 여러 프레임 그리기, 그림보다 넓은 영역에 투명 여백 더하기, 트림한 아틀라스 프레임에 안개 적용.
shader_type canvas_item;
render_mode unshaded;
uniform float fx_clock = -1.0;
uniform vec2 fx_rect_scale = vec2(1.0);
const vec2 fx_size = vec2(${scalar(frameWidth)}, ${scalar(frameHeight)});
const float fx_pad = ${scalar(effectMargin(effects))};
varying vec2 fx_corner;
varying vec2 fx_original;
vec2 fx_guard() {
  return (fx_size + fx_pad) * abs(fx_rect_scale);
}
varying vec4 fx_modulate;
void vertex() {
  int id = VERTEX_ID % 6;
  vec2 corner = vec2(float(id == 2 || id == 3 || id == 5), float(id == 1 || id == 2 || id == 5));

  fx_corner = corner;
  fx_original = VERTEX;
  fx_modulate = COLOR;
  // The vertex API has no signed destination rectangle. Cross the two ends of
  // the quad to cover both flip directions; an ordinary native rect gets exactly its padding.
  if (fx_pad > 0.0) {
    VERTEX -= (2.0 * corner - 1.0) * fx_guard();
  }
}
${bright}
${active.some(e => e.kind === 'fog') ? noise : ''}
void fragment() {
  float t = fx_clock < 0.0 ? TIME : fx_clock;
  // The sprite's visible region may be smaller than its exported cell after atlas trimming.
  vec2 origin = round(REGION_RECT.xy / TEXTURE_PIXEL_SIZE);
  vec2 size = round(abs(REGION_RECT.zw) / TEXTURE_PIXEL_SIZE);
  vec2 pos = fx_corner * size;
  if (fx_pad > 0.0) {
    // Both varyings are affine on this quad. Their screen gradients give the
    // original signed local width/height, even under a rotated or scaled Node2D.
    vec2 dx = dFdx(fx_corner), dy = dFdy(fx_corner);
    vec2 span = (dx * dFdx(fx_original) + dy * dFdy(fx_original)) / (dx * dx + dy * dy);
    pos -= (2.0 * fx_corner - 1.0) * fx_guard() * size / span;
    if (any(lessThan(pos, vec2(-fx_pad))) || any(greaterThanEqual(pos, size + fx_pad))) { discard; }
  }
  vec2 start = origin, end = origin + size;
  // A draw region can also span several exported frames. Isolate each cell on those axes.
  bvec2 multi = greaterThan(size, fx_size);
  if (any(multi)) {
    vec2 pixel = origin + clamp(floor(pos), vec2(0.0), size - 1.0);
    vec2 cell = floor(pixel / fx_size) * fx_size;
    start = mix(start, max(start, cell), multi);
    end = mix(end, min(end, cell + fx_size), multi);
  }
  ivec4 frame = ivec4(ivec2(start), ivec2(end - start));
  vec4 result;
  ${godotEffectBody(active)}
  COLOR = result * fx_modulate;
}
`
}
