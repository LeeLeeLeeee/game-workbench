// 효과 탭의 무대, 보기 줄, 읽는 줄 (AssetFx-*.dc.html). The pictures read the effects' clock themselves, so only they
// and the 읽는 줄 draw again while it runs.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { EFFECT_LABEL, type AssetEffect } from '../../../shared/assetEffects'
import { effectMargin, fogShift, shakeOffset } from '../../../shared/effectShader'
import type { MotionView, SpriteSheet } from '../../../shared/types'
import { Button, Icon, Keycap } from '../../ui'
import { FrameCanvas } from '../sprite'
import { FrameStrip, characterMotionLabel } from '../player/SpritePlayer'
import { useBrightPixels, useClockTime, type EffectClock } from './effectClock'
import { EffectCanvas } from './EffectCanvas'
import { BARS_ROOM, FxHandles, type FxEdit } from './FxHandles'
import './asset-effects.css'

const SIDE_ROOM = 16
const CAPTION = 32

/** 그림 / 효과, at the 보기 줄's left end on both tabs (design-notes 1). */
type AssetViewTab = 'picture' | 'effects' | 'room'

export function ViewTabs({ tab, onTab, effects = true, room = false }: {
  tab: AssetViewTab; onTab: (tab: AssetViewTab) => void; effects?: boolean; room?: boolean
}) {
  return <>
    <div role="tablist" aria-label="보기" className="view-tabs">
      <button type="button" role="tab" className="view-tab" aria-selected={tab === 'picture'} onClick={() => onTab('picture')}>그림</button>
      {effects && <button type="button" role="tab" className="view-tab" aria-selected={tab === 'effects'} onClick={() => onTab('effects')}>효과</button>}
      {room && <button type="button" role="tab" className="view-tab" aria-selected={tab === 'room'} onClick={() => onTab('room')}>방 편집</button>}
    </div>
    <span className="read-sep" aria-hidden="true" />
  </>
}

/**
 * One picture with its effects at `scale`, laid out in the frame's box (with its 1px pad, like the 원본 beside it); what
 * the effects draw past the frame shows outside the box (lead decision 7: the stage does not crop). The picture that
 * counts bright pixels for the 읽는 줄 hands them to the clock.
 */
function EffectPicture({ sheet, frame, effects, timeMs, scale, probeId, clock, counts, label, children }: {
  sheet: SpriteSheet; frame: number; effects: readonly AssetEffect[]; timeMs: number; scale: number
  probeId: string | null; clock: EffectClock; counts: boolean; label?: string; children?: ReactNode
}) {
  const margin = effectMargin(effects)
  useEffect(() => { if (counts && probeId === null) clock.setBright(null) }, [counts, probeId, clock])
  return <span className="ae-picture" role={label ? 'img' : undefined} aria-label={label}
    style={{ width: (sheet.frameWidth + 2) * scale, height: (sheet.frameHeight + 2) * scale }}>
    <span className="ae-picture-canvas" style={{ left: (1 - margin) * scale, top: (1 - margin) * scale }}>
      <EffectCanvas smooth={sheet.display === 'smooth'} src={sheet.image} frame={{ x: frame * sheet.frameWidth, y: 0, width: sheet.frameWidth, height: sheet.frameHeight }}
        effects={effects} timeMs={timeMs} scale={scale} probeId={counts ? probeId : null}
        onBrightPixels={counts ? (n) => clock.setBright(n) : undefined} />
    </span>
    {children}
  </span>
}

/** The picture at the clock's time. */
function ClockedPicture(props: Omit<Parameters<typeof EffectPicture>[0], 'timeMs'>) {
  const timeMs = useClockTime(props.clock)
  return <EffectPicture {...props} timeMs={timeMs} />
}

/** A whole static picture as a one-frame sheet. */
const wholeSheet = (sheet: SpriteSheet): SpriteSheet => ({ ...sheet, frameWidth: sheet.sheetWidth, frameHeight: sheet.sheetHeight, frameCount: 1 })

/**
 * A character's effects stage (AssetFx-Character, AssetFx-1100): 원본 (비교 on), the motion with its effects, and its
 * 실제 크기; then the frame row. Without effects only the picture and 실제 크기 (AssetFx-Empty).
 */
export function EffectSpriteStage({ characterName, motion, bitmap, frame, scale, compare, effects, probeId, clock, onRoom, stripPlace, narrow, durations, onFrame, edit }: {
  characterName: string; motion: MotionView; bitmap: ImageBitmap | null; frame: number; scale: number
  compare: boolean
  /** The target's effects, off ones too; only the ones on are drawn. */
  effects: readonly AssetEffect[]
  probeId: string | null
  clock: EffectClock
  onRoom: (room: { width: number; height: number }) => void
  stripPlace: boolean; narrow: boolean; durations: number[]; onFrame: (index: number) => void
  edit: FxEdit | null
}) {
  const on = effects.filter((e) => e.on)
  const showOriginal = compare && effects.length > 0, bars = edit ? BARS_ROOM : 0
  const stageRef = useRef<HTMLDivElement>(null)
  const actualRef = useRef<HTMLElement>(null)
  const room = useRef(onRoom)
  room.current = onRoom
  useLayoutEffect(() => {
    const [stage, actual] = [stageRef.current, actualRef.current]
    if (!stage) return
    const measure = (): void => {
      const gap = parseFloat(getComputedStyle(stage).columnGap) || 0
      const width = stage.clientWidth - 2 * SIDE_ROOM - bars - (actual ? actual.offsetWidth + gap : 0)
      room.current({ width: showOriginal ? (width - gap) / 2 : width, height: stage.clientHeight - 2 * CAPTION })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    if (actual) observer.observe(actual)
    return () => observer.disconnect()
  }, [showOriginal, bars])
  const at = `${characterName} ${characterMotionLabel(motion)} ${frame + 1}번 프레임`
  return <>
    <div ref={stageRef} className="as-stage" tabIndex={-1}>
      {showOriginal && <figure className="as-picture">
        <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={frame} scale={scale} pad={1} label={`${at} 원본`} />
        <figcaption className="caption">원본 · {scale}배</figcaption>
      </figure>}
      <figure className="as-picture" style={{ marginRight: bars }}>
        <ClockedPicture sheet={motion.sheet} frame={frame} effects={on} scale={scale} probeId={probeId} clock={clock} counts
          label={on.length > 0 ? `${at}, ${on.map((e) => EFFECT_LABEL[e.kind]).join('와 ')}` : at}>
          {edit && <FxHandles edit={edit} width={(motion.sheet.frameWidth + 2) * scale} height={(motion.sheet.frameHeight + 2) * scale} scale={scale} bitmap={bitmap} frame={{ x: frame * motion.sheet.frameWidth, width: motion.sheet.frameWidth, height: motion.sheet.frameHeight }} />}
        </ClockedPicture>
        <figcaption className="caption">{effects.length === 0 ? '효과 없음' : '효과'} · {scale}배</figcaption>
      </figure>
      <figure ref={actualRef} className="as-picture as-actual">
        <ClockedPicture sheet={motion.sheet} frame={frame} effects={on} scale={1} probeId={null} clock={clock} counts={false} />
        <figcaption className="caption">실제 크기</figcaption>
      </figure>
    </div>
    {(motion.sheet.frameCount > 1 || stripPlace) && <FrameStrip motion={motion} bitmap={bitmap} frame={frame} narrow={narrow} durations={durations} onFrame={onFrame} />}
  </>
}

/** The largest scale for `count` pictures side by side or stacked; whole numbers when enlarging, at most 12. */
function fitScale(space: [number, number], size: [number, number], across: number, down: number, captions: number): number {
  const gap = 24
  const fit = Math.min((space[0] - 24 - gap * (across - 1)) / (size[0] * across), (space[1] - 24 - captions - gap * (down - 1)) / (size[1] * down), 12)
  return fit >= 1 ? Math.floor(fit) : Math.max(0.01, fit)
}

/**
 * A static picture's effects stage (AssetFx-Map, AssetFx-Compare): the whole picture with its effects; with 비교 the
 * 원본 beside it or above it, whichever leaves the larger scale (맵: 3배 → 2배, 위아래).
 */
export function EffectStaticStage({ label, motion, bitmap, compare, actual, effects, probeId, clock, onScale, edit }: {
  /** The kind's name for the stage region (맵 미리보기). */
  label: string
  motion: MotionView; bitmap: ImageBitmap | null; compare: boolean; actual: boolean
  effects: readonly AssetEffect[]; probeId: string | null; clock: EffectClock
  onScale: (scale: number) => void; edit: FxEdit | null
}) {
  const box = useRef<HTMLDivElement>(null), bars = edit ? BARS_ROOM : 0
  const [space, setSpace] = useState<[number, number]>([480, 360])
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => setSpace([entry.contentRect.width - bars, entry.contentRect.height]))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [bars])
  const sheet = wholeSheet(motion.sheet)
  const size: [number, number] = [sheet.frameWidth + 2, sheet.frameHeight + 2]
  const both = compare && effects.length > 0
  const across = both ? fitScale(space, size, 2, 1, CAPTION) : 0
  const down = both ? fitScale(space, size, 1, 2, 2 * CAPTION) : 0
  const fit = both ? Math.max(across, down) : fitScale(space, size, 1, 1, 0)
  const scale = actual ? Math.min(1, fit) : fit
  const onScaleRef = useRef(onScale)
  onScaleRef.current = onScale
  useLayoutEffect(() => onScaleRef.current(scale), [scale])
  const on = effects.filter((e) => e.on)
  const shown = scale >= 1 ? `${scale}배` : '화면에 맞춤'
  return <section ref={box} className="as-stage ae-static-stage" data-stack={both && down > across ? true : undefined} aria-label={`${label} 미리보기`}>
    {both && <figure className="as-picture">
      <FrameCanvas bitmap={bitmap} sheet={sheet} frame={0} scale={scale} pad={1} label={`${motion.name} 원본`} />
      <figcaption className="caption">원본 · {shown}</figcaption>
    </figure>}
    <figure className="as-picture" style={{ marginRight: bars }}>
      <ClockedPicture sheet={sheet} frame={0} effects={on} scale={scale} probeId={probeId} clock={clock} counts
        label={on.length > 0 ? `${motion.name}, ${on.map((e) => EFFECT_LABEL[e.kind]).join('와 ')}` : `${motion.name} 전체 그림`}>
        {edit && <FxHandles edit={edit} width={size[0] * scale} height={size[1] * scale} scale={scale} bitmap={bitmap} frame={{ x: 0, width: sheet.frameWidth, height: sheet.frameHeight }} />}
      </ClockedPicture>
      {both && <figcaption className="caption">효과 · {shown}</figcaption>}
    </figure>
  </section>
}

/** The 보기 줄's right side on the effects tab: 비교 원본, then 배율 (character) or 실제 크기 and the scale (static). */
export function EffectViewControls({ compare, onCompare, scales, actual }: {
  compare: boolean; onCompare: (on: boolean) => void
  scales: { options: number[]; scale: number; onScale: (scale: number) => void } | null
  actual: { on: boolean; onToggle: () => void; scale: number } | null
}) {
  return <>
    <div role="group" aria-label="비교" className="view-seg">
      <span className="view-seg-label">비교</span>
      <Button variant="segment" pressed={compare} onClick={() => onCompare(!compare)}>원본</Button>
    </div>
    <span className="view-gap" />
    {actual && <>
      <div role="group" aria-label="크기" className="view-seg"><Button variant="segment" pressed={actual.on} onClick={actual.onToggle}>실제 크기</Button></div>
      <span className="secondary">{actual.scale >= 1 ? `${actual.scale}배` : '화면에 맞춤'}</span>
    </>}
    {scales && <div role="group" aria-label="배율" className="view-seg">
      <span className="view-seg-label">배율</span>
      {scales.options.map((s) => <Button key={s} variant="segment" pressed={scales.scale === s} onClick={() => scales.onScale(s)}>{s}배</Button>)}
    </div>}
  </>
}

/** What the picked effect is doing now, after the 읽는 줄's play position (design-notes "효과의 값"). */
export function EffectReadout({ effect, ignored, clock, narrow }: {
  effect: AssetEffect | null
  /** A second 빛 번짐 the preview does not draw (lead decision 5). */
  ignored: boolean
  clock: EffectClock; narrow: boolean
}) {
  const timeMs = useClockTime(clock)
  const bright = useBrightPixels(clock)
  if (!effect) return null
  const text = !effect.on ? '꺼져 있음' : ignored ? '적용 안 됨 · 빛 번짐은 하나만'
    : effect.kind === 'shake' ? (() => { const n = shakeOffset(effect.values, timeMs); return `지금 ${effect.values.axis} ${n > 0 ? '+' : ''}${n}px` })()
    : effect.kind === 'fog' ? (() => { const n = fogShift(effect.values, timeMs); return `${n < 0 ? '왼쪽' : '오른쪽'}으로 ${Math.abs(n)}px 흘러감` })()
    : bright === null ? '' : `${narrow ? '' : '기준보다 '}밝은 픽셀 ${bright}개`
  return <>
    <span className="read-sep" aria-hidden="true" />
    <b>{EFFECT_LABEL[effect.kind]}</b>
    {text && <span className="secondary read-shrink" title={text}>{text}</span>}
  </>
}

/** A static picture's 읽는 줄 on the effects tab: play, the effects' clock, then the picked effect (AssetFx-Map). */
export function EffectClockRead({ playing, onPlaying, clock }: { playing: boolean; onPlaying: (on: boolean) => void; clock: EffectClock }) {
  const timeMs = useClockTime(clock)
  return <>
    <Button className="as-play" aria-label="재생" pressed={playing} icon={<Icon name={playing ? 'pause' : 'play'} size={14} />} onClick={() => onPlaying(!playing)}>
      {playing ? '일시정지' : '재생'}<Keycap hidden>Space</Keycap>
    </Button>
    <b>{(timeMs / 1000).toFixed(1)}초</b>
    <span className="secondary">효과 시계</span>
  </>
}
