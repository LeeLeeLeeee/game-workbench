import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CharacterView } from '../../../shared/types'
import { findSkillMotion, effectLife, effectLayers, materialLife, STYLE_LABEL, type EffectFile, type EffectLayer, type EffectPalettes, type SkillFile } from '../../../shared/playAssets'
import { Button, Icon, Keycap } from '../../ui'
import { drawEffect, effectImageSources, layerSheetRect, type EffectDrawOptions } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'
import { sprite } from '../../gym/effectsDraw'
import { NumberInput } from '../../gym/NumberInput'
import { Playhead } from '../../gym/playback'
import { StageView, type StagePlay } from '../../gym/StageView'
import { stagingToProfile } from '../../gym/bundles'
import type { Scene } from '../../gym/effects'
import { useSheetBitmap } from '../sprite'
import { isEditableTarget } from '../../input'
import { controlTarget } from '../../ui/decisionKeys'
import '../../gym/effects.css'
import './play.css'

// An effect's preview, used by 이펙트 한 장 (read-only since M35c; effects are changed in aixel).

const CAST_MS = 800
const WORLD = { w: 160, h: 112, ground: 92 }

export function LayerTimeline({ layers }: { layers: readonly EffectLayer[] }) {
  const ends = layers.map((layer) => layer.delayMs + materialLife(layer, layer.lasts === 'cast' ? CAST_MS - layer.delayMs : 0))
  const total = Math.max(1, ...ends)
  return <section className="fx-layer-timeline" aria-label="레이어별 시간">
    <p className="caption">레이어별 시간 · 0–{total}ms · 각 레이어의 시작 사건 기준</p>
    {layers.map((layer, i) => {
      const text = `${layer.delayMs}–${ends[i]}ms`
      return <div key={layer.id} className="fx-lane"><span className="fx-lane-lbl" title={STYLE_LABEL[layer.style]}>{STYLE_LABEL[layer.style]}</span>
        <div className="fx-lane-track"><span className="fx-ev fx-band soft fx-band-effect" style={{ left: `${layer.delayMs / total * 100}%`, width: `${(ends[i] - layer.delayMs) / total * 100}%` }} title={text}><i>{text}</i></span></div>
      </div>
    })}
  </section>
}

interface EffectPreviewProps {
  effect: EffectFile
  sheet: string | null
  layerImages?: Record<string, string>
  palettes: EffectPalettes
  attacker: CharacterView | null
  target: CharacterView | null
  map: CharacterView | null
  mapName: string
  skill: SkillFile | null
  skills: { id: string; name: string }[]
  skillId: string
  onSkill: (id: string) => void
  /** Space plays and pauses (the page; not the panel over a skill sheet, whose own stage has Space). */
  spaceKey?: boolean
}

/**
 * The preview's parts: the view choices (보기 줄), the picture (stage), play (읽는 줄) and the layer timeline under it.
 * 이펙트 한 장 (Effect-Sheet.dc.html) lays them out itself; the panel over a skill sheet stacks them (EffectPreview).
 */
export interface EffectPreviewParts { view: ReactNode; stage: ReactNode; read: ReactNode; under: ReactNode; canvas: boolean }

type PreviewMode = 'original' | 'actors' | 'map'

/** The sentences the preview shows in "?". */
export const EFFECT_PREVIEW_HELP = [
  '원본 크기의 십자 표시는 이펙트가 붙는 위치입니다. 시간 막대를 끌면 그 순간에 멈춥니다.',
  '‘거미와 기사’는 이 이펙트를 쓰는 스킬이 있을 때, ‘게임 바닥’은 등록한 맵이 있을 때 켜집니다.',
  '흩어지는 모양의 시드가 같으면 파편과 먼지 모양이 같습니다.'
]

/** The preview stacked in one column (the panel over a skill sheet). */
export function EffectPreview(props: EffectPreviewProps) {
  const { view, stage, read, under, canvas } = useEffectPreview(props)
  return <div className="fx-effect-stack">
    <div className="fx-stage-bar fx-effect-choices">{view}</div>
    {stage}
    {canvas && <div className="fx-transport pa-transport fx-effect-transport">{read}</div>}
    {/* This panel has no "?" of its own: the cross is named beside the preview, as before. */}
    {canvas && <p className="caption">십자 표시가 이펙트가 붙는 위치</p>}
    {under}
  </div>
}

/** The preview's state and parts; `effect` null (a file that cannot be read) gives empty parts. */
export function useEffectPreview({ effect, sheet, layerImages, palettes, attacker, target, map, mapName, skill, skills, skillId, onSkill, spaceKey = false }: Omit<EffectPreviewProps, 'effect'> & { effect: EffectFile | null }): EffectPreviewParts {
  const [mode, setMode] = useState<PreviewMode>('original')
  const [scene, setScene] = useState<Scene>('hit')
  const [playhead] = useState(() => new Playhead())
  const [playing, setPlaying] = useState(true)
  const [light, setLight] = useState(false)
  const [seed, setSeed] = useState(1)
  const clock = useRef<EffectClock>({ age: 0, time: null, read: null, draw: () => undefined })
  const preview = mode === 'actors' && !skills.length || mode === 'map' && !mapName ? 'original' : mode
  const motion = findSkillMotion(attacker?.motions, skill?.motion)
  const targetMotion = target?.motions.find((item) => item.name === 'idle') ?? target?.motions[0]
  const effectId = effect?.id ?? ''
  const sheets = useMemo(() => new Map(effectImageSources({ id: effectId, sheetImage: sheet, layerImages })), [effectId, sheet, layerImages])
  const stagePlay = useMemo((): StagePlay | null => skill && effect && ({
    skill: { ...skill, effects: skill.effects.filter((ref) => ref.effect === effect.id) },
    effects: new Map([[effect.id, effect]]),
    sheets
  }), [skill, effect, sheets])
  const mapMotion = map?.motions.find((item) => item.name === 'map-preview') ?? map?.motions[0]
  const mapScale = stagePlay?.skill.effects[0]?.scale ?? 1
  const layers = effect ? effectLayers(effect) : []
  const life = effect ? effectLife(effect, CAST_MS) : 0
  const scattered = layers.some((layer) => layer.style === 'dust' || layer.style === 'sparks' || layer.style === 'lines')
  const canvas = preview !== 'actors'
  const keys = useRef({ canvas, toggle: () => setPlaying((value) => !value) })
  keys.current = { canvas, toggle: () => setPlaying((value) => !value) }
  useEffect(() => {
    if (!spaceKey) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.repeat || event.metaKey || event.ctrlKey || event.altKey || !keys.current.canvas) return
      // A focused control keeps Space for itself (V1 review P2-7's rule).
      if (isEditableTarget(event.target) || controlTarget(event.target)) return
      if (document.querySelector('section.help') !== null) return
      event.preventDefault()
      keys.current.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [spaceKey])
  if (!effect) return { view: null, stage: null, read: null, under: null, canvas: false }

  const view = <>
    <div className="view-tabs" role="group" aria-label="이펙트 보기">
      <button type="button" className="view-tab" aria-pressed={preview === 'original'} onClick={() => setMode('original')}>원본 크기</button>
      <button type="button" className="view-tab" aria-pressed={preview === 'actors'} disabled={!skills.length} title={skills.length ? undefined : '이펙트를 쓰는 스킬 없음'} onClick={() => setMode('actors')}>거미와 기사</button>
      <button type="button" className="view-tab" aria-pressed={preview === 'map'} disabled={!mapName} title={mapName ? undefined : '등록한 맵 없음'} onClick={() => setMode('map')}>게임 바닥</button>
    </div>
    <span className="view-gap" />
    {preview === 'actors' ? <>
      <label className="fx-preview-skill">스킬 <select className="input" value={skillId} onChange={(event) => onSkill(event.target.value)}>
        {skills.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <div className="view-seg" role="group" aria-label="결과">
        <Button variant="segment" pressed={scene === 'miss'} onClick={() => setScene('miss')}>빈 바닥</Button>
        <Button variant="segment" pressed={scene === 'hit'} onClick={() => setScene('hit')}>{target?.displayName ?? '기사'} 명중</Button>
      </div>
    </> : <>
      {preview === 'original' && <div className="view-seg" role="group" aria-label="바탕"><Button variant="segment" pressed={!light} onClick={() => setLight(false)}>어두운 바탕</Button><Button variant="segment" pressed={light} onClick={() => setLight(true)}>밝은 바탕</Button></div>}
      <span className="secondary fx-effect-scale" title={preview === 'map' ? map?.displayName ?? mapName : undefined}>{preview === 'map' ? mapScale : 1}배</span>
    </>}
  </>
  const stage = preview === 'actors' ? stagePlay && attacker && motion && target && targetMotion
    ? <div className="fx-effect-viewport"><StageView playhead={playhead}
        cast={{ attacker: { title: attacker.displayName ?? attacker.name, motion, facesLeft: false, scale: attacker.gameScale },
          target: { title: target.displayName ?? target.name, motion: targetMotion, facesLeft: true, scale: target.gameScale }, waiting: null, hitFrame: stagePlay.skill.hitFrame }}
        show={{ scene, seed: 1, profile: stagingToProfile(stagePlay.skill.staging), play: stagePlay, palettes, seekKey: skillId + scene }}
        sound={{ on: false, onSound: () => undefined }}
        extras={{ slot: null }} /></div>
    : <p className="fx-effect-message" role="status">공격 동작 또는 피격자 읽기 실패</p>
    : <EffectCanvas effect={effect} sources={sheets} palettes={palettes} attacker={attacker} clock={clock} playing={playing} light={light} seed={seed} life={life}
        scale={preview === 'map' ? mapScale : 1} mapImage={preview === 'map' ? mapMotion?.sheet.image ?? null : undefined} />
  const read = canvas ? <>
    <Button className="fx-play" aria-label={playing ? '일시정지' : '재생'} icon={<Icon name={playing ? 'pause' : 'play'} size={14} />} onClick={() => setPlaying((value) => !value)}>
      {playing ? '일시정지' : '재생'}{spaceKey && <Keycap hidden>Space</Keycap>}</Button>
    <input ref={(el) => { clock.current.time = el }} type="range" aria-label="시간 (ms)" min={0} max={life} step={1} defaultValue={0} className="pa-time"
      onChange={(event) => { setPlaying(false); clock.current.age = event.target.valueAsNumber; clock.current.draw() }} />
    <b ref={(el) => { clock.current.read = el }} className="fx-readout" />
    <span className="secondary">수명 {life}ms</span>
  </> : <span className="secondary">수명 {life}ms · 재생은 무대 아래에서</span>
  const under = <div className="fx-effect-under">
    <LayerTimeline layers={layers} />
    {(scattered || layers.some((layer) => layer.style === 'trail') && !attacker?.motions.length) && <div className="pa-preview-notes">
      {layers.some((layer) => layer.style === 'trail') && !attacker?.motions.length && <span className="caption">잔상 미리 보기 · 등록 캐릭터 없음</span>}
      {scattered && canvas && <label className="pa-seed">흩어지는 모양의 시드 <NumberInput value={seed} min={0} max={99999} label="미리보기 시드" onCommit={setSeed} /></label>}
    </div>}
  </div>
  return { view, stage, read, under, canvas }
}

/** The canvas loop's state, shared with the 읽는 줄: the time, the slider and readout it writes, and a redraw. */
interface EffectClock { age: number; time: HTMLInputElement | null; read: HTMLElement | null; draw: () => void }

function EffectCanvas({ effect, sources, palettes, attacker, mapImage, scale, clock, playing, light, seed, life }: Pick<EffectPreviewProps, 'effect' | 'palettes' | 'attacker'> & {
  sources: ReadonlyMap<string, string>; mapImage?: string | null; scale: number; clock: { current: EffectClock }; playing: boolean; light: boolean; seed: number; life: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const bitmaps = useOwnedBitmaps(sources)
  const terrain = useSheetBitmap(mapImage ?? null)
  const layers = effectLayers(effect)
  const hasTrail = layers.some((layer) => layer.style === 'trail')
  const motion = attacker?.motions.find((item) => item.name === 'walk') ?? attacker?.motions.find((item) => item.sheet.frameCount > 1) ?? attacker?.motions[0]
  const figure = useSheetBitmap(hasTrail ? motion?.sheet.image ?? null : null)
  const sheets = layers.filter((layer) => layer.style === 'sheet')
  const groundPad = WORLD.h - WORLD.ground
  let belowGround = groundPad
  let raisedHeight = 0
  let width = Math.max(WORLD.w, figure && motion ? motion.sheet.frameWidth + 48 : 0, terrain?.width ?? 0)
  let height = Math.max(WORLD.h, figure && motion ? motion.sheet.frameHeight + 20 : 0, terrain?.height ?? 0)
  for (const layer of sheets) {
    const { sheet } = layer
    if (sheet.file === 'sheet.png') {
      width = Math.max(width, Math.ceil(sheet.frameWidth * 2 / (sheet.resolution ?? 1)))
      height = Math.max(height, Math.ceil(sheet.frameHeight * 2 / (sheet.resolution ?? 1)))
      continue
    }
    const rect = layerSheetRect(layer, scale)
    width = Math.max(width, Math.ceil(2 * Math.max(-rect.x, rect.x + rect.width)))
    if (!terrain && (layer.attach === 'ground' || effect.style === 'dust')) {
      belowGround = Math.max(belowGround, Math.ceil(rect.y + rect.height))
      raisedHeight = Math.max(raisedHeight, Math.ceil(-rect.y))
    } else {
      height = Math.max(height, Math.ceil(2 * Math.max(-rect.y, rect.y + rect.height)))
    }
  }
  height = Math.max(height, raisedHeight + belowGround)
  const ground = height - belowGround

  const draw = useMemo(() => (): void => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    if (ctx.canvas.width !== Math.round(width * dpr) || ctx.canvas.height !== Math.round(height * dpr)) {
      ctx.canvas.width = Math.round(width * dpr)
      ctx.canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = light ? '#e8e8e8' : '#0b0f15'
    ctx.fillRect(0, 0, width, height)
    if (terrain) {
      const x = Math.round((width - terrain.width) / 2)
      const y = Math.round((height - terrain.height) / 2)
      ctx.drawImage(terrain, x, y)
    } else {
      ctx.fillStyle = light ? '#b0b0b0' : '#2b323d'
      ctx.fillRect(0, ground, width, 1)
    }
    const origin = { x: width / 2, y: !terrain && effect.style === 'dust' ? ground : height / 2 }
    ctx.fillStyle = light ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)'
    ctx.fillRect(origin.x - 1, origin.y, 3, 1)
    ctx.fillRect(origin.x, origin.y - 1, 1, 3)
    const trailAt: EffectDrawOptions['trailAt'] = (time) => {
      if (!figure || !motion) return null
      const { frameWidth, frameHeight, frameCount } = motion.sheet
      return { actor: { bitmap: figure, frameWidth, frameHeight, display: motion.sheet.display }, frame: Math.floor(time / 90) % frameCount,
        x: Math.round((width - frameWidth) * (0.2 + 0.6 * Math.min(1, time / life))),
        y: (terrain ? origin.y : ground) - frameHeight, flip: false }
    }
    const options: EffectDrawOptions = {
      seed, scale, flip: false, targetColors: palettes.target ?? [], sheets: bitmaps, palettes, untilEnd: life, castEnd: CAST_MS, trailAt,
      layerOrigin: (layer, _event, time) => {
        const pose = layer.attach === 'attacker' ? trailAt(time) : null
        if (pose) return { x: pose.x + pose.actor.frameWidth / 2, y: pose.y + pose.actor.frameHeight }
        return { ...origin, y: !terrain && (layer.attach === 'ground' || layer.style === 'dust') ? ground : origin.y }
      }
    }
    const age = clock.current.age
    drawEffect(ctx, effect, age, origin, { ...options, pass: 'behind' })
    const pose = trailAt(age)
    if (pose) sprite(ctx, pose.actor, pose.frame, pose.x, pose.y, pose.flip, 0)
    drawEffect(ctx, effect, age, origin, { ...options, pass: 'front' })
  }, [effect, bitmaps, terrain, light, seed, motion, figure, life, palettes, width, height, ground, scale])

  const updateReadout = (): void => {
    const { age, time: slider, read } = clock.current
    const time = Math.round(Math.min(age, life))
    if (slider) slider.value = String(time)
    if (read) read.textContent = `${time} / ${life}ms${age >= life ? ' · 끝남' : ''}`
  }
  clock.current.draw = () => { updateReadout(); draw() }

  useEffect(() => {
    let raf = 0
    let last = 0
    const tick = (now: number): void => {
      if (playing) {
        clock.current.age = (clock.current.age + (last ? Math.min(64, now - last) : 0)) % (life + 300)
        last = now
      }
      updateReadout()
      draw()
      if (playing) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, draw, life])

  return <div className="pa-stage fx-effect-canvas">
    <canvas ref={ref} role="img" aria-label={`${effect.name} 미리보기`} style={{ width, height,
      imageRendering: motion?.sheet.display === 'smooth' || sheets.some(layer => layer.sheet.display === 'smooth') ? 'auto' : undefined }} />
    {mapImage === null && <span className="caption fx-effect-message" role="status">맵 그림 읽기 실패</span>}
  </div>
}
