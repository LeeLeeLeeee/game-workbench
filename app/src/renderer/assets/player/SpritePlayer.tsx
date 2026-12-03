// 재생 on a registered character (Asset-Sheet.dc.html): the stage (the motion, the 핵심 자세 or 기준 그림 beside it, and
// 실제 크기), one frame row (a thin band of play times over the frame pictures), and the 보기 줄 and 읽는 줄 around it.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { DIRECTION_LABELS, directionPicture, isBasePicture } from '../../../shared/animation'
import { directionView } from '../../../shared/maker/directions'
import type { MotionView, PixelPos } from '../../../shared/types'
import type { WeaponPoint } from '../../../shared/weapon'
import { blurOnEscape } from '../../input'
import { Button, Icon, Keycap } from '../../ui'
import type { Light } from '../light'
import { FrameCanvas, fitScale, useSheetBitmap, type HeldFrame } from '../sprite'
import { highlightName, type Highlight } from './highlight'
import { LightOverlay } from './LightOverlay'

/** 배율 steps; the 보기 줄 offers the three largest that fit the stage. */
const SCALE_STEPS = [1, 2, 3, 4, 6, 8]
/** Room kept at the stage's sides, and the caption under each picture (.as-stage; the gap between pictures is its CSS gap). */
const SIDE_ROOM = 16
const CAPTION = 32

/** What sits beside the motion on the stage: its 핵심 자세 (AI key poses) or the one-frame 기준 그림. */
export type Compare = 'poses' | 'base'

/** The motion, the one-frame 기준그림 / base beside it, and the bitmap of the motion's sheet. */
export interface PlayerAsset { characterName: string; motion: MotionView; reference: MotionView | null; bitmap: ImageBitmap | null }

export function characterMotionLabel(motion: MotionView): string {
  const direction = directionPicture(motion)
  if (!direction) return isBasePicture(motion.name) ? '기준 그림' : motion.name
  const label = direction === 'e' || direction === 's' || direction === 'n' || direction === 'ne' ? directionView(direction).label : DIRECTION_LABELS[direction]
  return `기준 그림 · ${label}`
}

/** What can be compared for this motion: both (the 보기 줄 offers 비교), one, or none. */
export function compareOptions(motion: MotionView, reference: MotionView | null): Compare[] {
  return [...(motion.keyPoses ? ['poses' as const] : []), ...(reference && reference.name !== motion.name ? ['base' as const] : [])]
}

/** Scales whose padded frame fits the available room. */
export function scaleOptions(frameWidth: number, frameHeight: number, room: number, height: number, pad = 1): number[] {
  const fits = SCALE_STEPS.filter((s) => (frameWidth + 2 * pad) * s <= room && (frameHeight + 2 * pad) * s <= height).slice(-3)
  return fits.length > 0 ? fits : [1]
}

export function SpriteStage({ asset, frame, scale, compare, onRoom, lighting, overlay, stripPlace, narrow, durations, onFrame,
  pad = 1, held, handPoint, onHandPick }: {
  asset: PlayerAsset
  /** 0-based frame on the stage. */
  frame: number
  scale: number
  /** The picture beside the motion; null shows the motion alone. */
  compare: Compare | null
  /** The room one picture has (CSS px), measured from the stage, for the 보기 줄's 배율. */
  onRoom: (room: { width: number; height: number }) => void
  lighting: {
    /** What the stage and 실제 크기 show: the sheet, or the lit frame (then stageFrame is 0). */
    stageImage: CanvasImageSource | null
    stageFrame: number
    /** Lights on the stage while 빛 계산 is on; null otherwise. */
    lights: { lights: Light[]; selected: number } | null
    onLightSelect: (index: number) => void
    /** New position in sprite pixels, already kept inside the stage. */
    onLightMove: (index: number, x: number, y: number) => void
  }
  overlay: { stageOutline: PixelPos[]; highlight: Highlight }
  /** The frame row's place is kept for a one-frame motion of a character that has motions (no size change on switching). */
  stripPlace: boolean
  narrow: boolean
  /** Each frame's play time in ms. */
  durations: number[]
  onFrame: (index: number) => void
  pad?: number
  held?: HeldFrame
  handPoint?: WeaponPoint
  onHandPick?: (point: WeaponPoint) => void
}) {
  const { characterName, motion, reference, bitmap } = asset
  const count = motion.sheet.frameCount
  const poses = motion.keyPoses
  const showPoses = compare === 'poses' && poses !== undefined
  const shownReference = compare === 'base' ? reference : null
  const referenceBitmap = useSheetBitmap(showPoses ? poses.image : shownReference?.sheet.image ?? null)
  const poseIndex = Math.max(0, poses?.frames.findLastIndex((at) => at <= frame + 1) ?? 0)
  const poseFrame = poses?.frames[poseIndex]
  const sourceRect = showPoses && referenceBitmap ? {
    x: poseIndex % poses.columns * referenceBitmap.width / poses.columns,
    y: Math.floor(poseIndex / poses.columns) * referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns),
    width: referenceBitmap.width / poses.columns,
    height: referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns)
  } : undefined
  const hasReference = showPoses || shownReference !== null
  const stageRef = useRef<HTMLDivElement>(null)
  const actualRef = useRef<HTMLElement>(null)
  const spriteRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  /** The sprite box's top-left in the stage; the light circles are placed from it. */
  const [spriteAt, setSpriteAt] = useState({ x: 0, y: 0 })
  const room = useRef(onRoom)
  room.current = onRoom
  useLayoutEffect(() => {
    const [stage, actual] = [stageRef.current, actualRef.current]
    if (!stage) return
    const measure = (): void => {
      const gap = parseFloat(getComputedStyle(stage).columnGap) || 0
      const width = stage.clientWidth - 2 * SIDE_ROOM - (actual ? actual.offsetWidth + gap : 0)
      room.current({ width: hasReference ? (width - gap) / 2 : width, height: stage.clientHeight - 2 * CAPTION })
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    if (actual) observer.observe(actual)
    return () => observer.disconnect()
  }, [hasReference])
  const measureSprite = useRef<() => void>(() => undefined)
  useLayoutEffect(() => {
    const [stage, sprite] = [stageRef.current, spriteRef.current]
    if (!stage || !sprite) return
    const measure = (): void => {
      const [box, at] = [stage.getBoundingClientRect(), sprite.getBoundingClientRect()]
      const [x, y] = [at.left - box.left, at.top - box.top]
      setSpriteAt((was) => (was.x === x && was.y === y ? was : { x, y }))
    }
    measureSprite.current = measure
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [stage, ...stage.querySelectorAll('.as-picture')]) observer.observe(el)
    return () => observer.disconnect()
  }, [hasReference])
  // A new 배율 moves the sprite box: measured again in the same commit, so the light circles are right before the paint.
  useLayoutEffect(() => measureSprite.current(), [scale, pad])
  const lights = lighting.lights
  const motionLabel = characterMotionLabel(motion)
  const stageLabel =
    `${characterName} ${motionLabel} ${frame + 1}번 프레임` +
    (lights ? `. 그린 그림에 ${motion.light ? '노멀맵으로 ' : ''}빛 ${lights.lights.length}개를 계산한 모습` : '') +
    (overlay.highlight ? `. ${highlightName(overlay.highlight)} 픽셀에 테두리 표시` : '')
  return <>
    <div ref={stageRef} className="as-stage" tabIndex={-1}>
      <figure className="as-picture">
        <div ref={spriteRef} className="as-sprite">
          <FrameCanvas bitmap={lighting.stageImage} sheet={motion.sheet} frame={lighting.stageFrame} scale={scale} pad={pad}
            outline={overlay.stageOutline} label={stageLabel} held={held} handPoint={handPoint} onPick={onHandPick} />
          {/* The circles are placed in the sprite box's px and kept inside the stage (LightOverlay). */}
          {lights && !onHandPick && <LightOverlay lights={lights} scale={scale} pad={pad} box={{ spriteAt, stageSize }} refs={{ stage: stageRef, sprite: spriteRef }}
            onSelect={lighting.onLightSelect} onMove={lighting.onLightMove} />}
        </div>
        <figcaption className="caption as-stage-meta">{count > 1 ? '동작 그림' : motionLabel} · {scale}배{lights ? ` · 빛 계산${motion.light ? '' : ' · 노멀맵 없음 · 굴곡 없이 계산'}` : ''}</figcaption>
      </figure>
      {hasReference && <figure className="as-picture as-reference">
        <FrameCanvas bitmap={referenceBitmap} sheet={showPoses ? motion.sheet : shownReference!.sheet} frame={0} scale={scale} pad={1} sourceRect={sourceRect}
          label={showPoses ? `${characterName} ${motion.name} 핵심 자세 ${poseIndex + 1}, 프레임 ${poseFrame} 기준` : `${characterName} 기준 그림`} />
        <figcaption className="caption">{showPoses ? `핵심 자세 ${poseIndex + 1} / ${poses.frames.length} · 프레임 ${poseFrame}의 바탕${poseFrame === frame + 1 ? '' : ' · 지금 프레임은 그 사이'}`
          : `기준 그림 · ${shownReference!.sheet.frameWidth}×${shownReference!.sheet.frameHeight}`}</figcaption>
      </figure>}
      <figure ref={actualRef} className="as-picture as-actual">
        <FrameCanvas bitmap={lighting.stageImage} sheet={motion.sheet} frame={lighting.stageFrame} scale={1} pad={pad === 1 ? 0 : pad} held={held} />
        <figcaption className="caption">실제 크기</figcaption>
      </figure>
    </div>
    {(count > 1 || stripPlace) && <FrameStrip motion={motion} bitmap={bitmap} frame={frame} narrow={narrow} durations={durations} onFrame={onFrame} />}
  </>
}

/**
 * The frames in one row (design-notes-r2 3번): a thin band above shows each frame's share of the play time, the frame
 * pictures below are what is pressed. Past 8 frames the row keeps its height and scrolls sideways by itself.
 */
export function FrameStrip({ motion, bitmap, frame, narrow, durations, onFrame }: {
  motion: MotionView; bitmap: ImageBitmap | null; frame: number; narrow: boolean; durations: number[]; onFrame: (index: number) => void
}) {
  const count = motion.sheet.frameCount
  const offFrames = new Set(motion.offPixels.map((p) => p.frame))
  const thumb = fitScale(motion.sheet, narrow ? 44 : 50)
  return <div className="as-strip" data-many={count > 8 || undefined}>
    {/* With fewer than 8 frames the cells keep an eighth each; the band spans only those cells. */}
    <div className="as-strip-band" aria-hidden="true" style={count < 8 ? { width: `calc((100% + 6px) * ${count} / 8 - 6px)` } : undefined}>
      {durations.map((ms, i) => <span key={i} style={{ flexGrow: ms }} data-on={i === frame || undefined} />)}
    </div>
    <div role="group" aria-label="프레임" className="as-frames">
      {Array.from({ length: count }, (_, i) => {
        const note = motion.frameIntents?.[i]
        const marked = offFrames.has(i + 1)
        const label = `프레임 ${i + 1}` + (note ? `, ${note.intent}` : '') + `, ${durations[i]}ms` + (marked ? ', 팔레트 밖 색 있음' : '')
        return <button key={i} type="button" className="as-frame" aria-label={label} aria-pressed={i === frame}
          title={note ? `${i + 1}. ${note.intent} · ${note.next}` : `${i + 1}번 · ${durations[i]}ms`} onClick={() => onFrame(i)}>
          <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={i} scale={thumb} />
          <span className="as-frame-time">{i + 1} · {durations[i]}ms{marked && <span aria-hidden="true" className="frame-dot" />}</span>
          {/* The line is there with or without a note, so motions with and without notes keep one stage height (V1 review P2-10). */}
          {!narrow && <span className="as-frame-intent">{note?.intent ?? ''}</span>}
        </button>
      })}
    </div>
  </div>
}

/** The 보기 줄 of a registered character: 비교 on the left, then 빛 (normal-map games) and 배율 on the right. */
export function PlayerViewBar({ compares, compare, onCompare, light, scales, scale, onScale }: {
  compares: Compare[]; compare: Compare | null; onCompare: (compare: Compare) => void
  light: { lit: boolean; onView: (view: 'drawn' | 'light') => void } | null
  scales: number[]; scale: number; onScale: (scale: number) => void
}) {
  return <>
    {compares.length > 1 && <div role="group" aria-label="비교" className="view-seg">
      <span className="view-seg-label">비교</span>
      <Button variant="segment" pressed={compare === 'poses'} onClick={() => onCompare('poses')}>핵심 자세</Button>
      <Button variant="segment" pressed={compare === 'base'} onClick={() => onCompare('base')}>기준 그림</Button>
    </div>}
    <span className="view-gap" />
    {light && <div role="group" aria-label="보기" className="view-seg">
      <Button variant="segment" pressed={!light.lit} onClick={() => light.onView('drawn')}>그린 명암</Button>
      <Button variant="segment" pressed={light.lit} onClick={() => light.onView('light')}>빛 계산<Keycap>L</Keycap></Button>
    </div>}
    <div role="group" aria-label="배율" className="view-seg">
      <span className="view-seg-label">배율</span>
      {scales.map((s) => <Button key={s} variant="segment" pressed={scale === s} onClick={() => onScale(s)}>{s}배</Button>)}
    </div>
  </>
}

/** The 읽는 줄 of a registered character: play, the frame and its time, and what the frame does (moved off the stage). */
export function PlayerReadBar({ motion, frame, playing, durations, fps, narrow, onPlaying, onStep, intents = true }: {
  motion: MotionView; frame: number; playing: boolean; durations: number[]
  /** What the frame does; the effects tab leaves the room to the picked effect (AssetFx-Character). */
  intents?: boolean
  /** The FPS field of a motion without frame times (2차 질문 2); without onChange it is only said (the effects tab). */
  fps: { draft: string; onChange: ((text: string) => void) | null }
  narrow: boolean
  onPlaying: (playing: boolean) => void; onStep: (delta: number) => void
}) {
  const fpsId = useId()
  const count = motion.sheet.frameCount
  if (count < 2) return <><b>{characterMotionLabel(motion)}</b><span className="secondary">1프레임 · {motion.sheet.frameWidth}×{motion.sheet.frameHeight}</span></>
  const intent = intents ? motion.frameIntents?.[frame] : undefined
  const total = durations.reduce((sum, ms) => sum + ms, 0)
  const loop = motion.loop === false ? '한 번' : '반복'
  return <>
    <Button variant="icon" aria-label="이전 프레임" title="이전 프레임" icon={<Icon name="chevronLeft" size={16} />} onClick={() => onStep(-1)} />
    <Button className="as-play" aria-label="재생" pressed={playing} icon={<Icon name={playing ? 'pause' : 'play'} size={14} />} onClick={() => onPlaying(!playing)}>
      {playing ? '일시정지' : '재생'}<Keycap hidden>Space</Keycap>
    </Button>
    <Button variant="icon" aria-label="다음 프레임" title="다음 프레임" icon={<Icon name="chevronRight" size={16} />} onClick={() => onStep(1)} />
    <b>{frame + 1} / {count}</b>
    {motion.durations ? <span className="secondary">{durations[frame]}ms{narrow ? '' : ` · 전체 ${total}ms`} · {loop}</span>
      : fps.onChange === null ? <span className="secondary">{fps.draft} FPS · {loop}</span>
      : <span className="secondary as-fps"><label htmlFor={fpsId}>FPS</label>
        <input id={fpsId} type="number" min={1} max={60} className="fps-input" value={fps.draft} onChange={(e) => fps.onChange?.(e.target.value)} onKeyDown={blurOnEscape} /> · {loop}</span>}
    {intent && <>
      <span className="read-sep" aria-hidden="true" />
      <b className="read-shrink" title={intent.intent}>{intent.intent}</b>
      <span className="secondary read-shrink" title={`${frame === count - 1 && motion.loop === false ? '마무리' : '다음 변화'} · ${intent.next}`}>→ {intent.next}</span>
    </>}
  </>
}
