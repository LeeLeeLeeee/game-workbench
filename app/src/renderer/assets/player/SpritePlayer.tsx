// 재생 on a registered character: the stage (with the 핵심 자세 or 기준 그림 beside it and 실제 크기), what the frame
// does, the controls, the frame timeline and thumbnails, and the key hints.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { MotionView, PixelPos } from '../../../shared/types'
import { blurOnEscape } from '../../input'
import { Button, Icon, Keycap } from '../../ui'
import type { Light } from '../light'
import { FrameCanvas, fitScale, useSheetBitmap } from '../sprite'
import { highlightName, type Highlight } from './highlight'
import { LightOverlay, STAGE_PAD } from './LightOverlay'

/** 배율 steps; the stage offers the three largest that fit (4/6/8 for 32px frames on the Main artboard). */
const SCALE_STEPS = [1, 2, 3, 4, 6, 8]
/** .stage in assets.css: the gaps around the canvas column. */
const STAGE_GAP = 8

/** Scales whose canvas (frame plus 1px pad each side) fits in `room` CSS px; at least 1배. */
function scaleOptions(frameWidth: number, room: number, frameHeight: number, height: number): number[] {
  const fits = SCALE_STEPS.filter((s) => (frameWidth + 2) * s <= room && (frameHeight + 2) * s <= height).slice(-3)
  return fits.length > 0 ? fits : [1]
}

interface PlayerProps {
  asset: {
    characterName: string
    motion: MotionView
    /** A one-frame 기준그림 / base motion to show beside the stage. */
    reference: MotionView | null
    bitmap: ImageBitmap | null
  }
  playback: {
    /** 0-based frame on the stage. */
    frame: number
    count: number
    fps: number
    fpsDraft: string
    /** Chosen 배율; when it does not fit this stage, the middle option is shown. */
    scale: number
    playing: boolean
    onFps: (text: string) => void
    onScale: (scale: number) => void
    onPlaying: (playing: boolean) => void
    onStep: (delta: number) => void
    onFrame: (index: number) => void
  }
  lighting: {
    /** What the stage and 실제 크기 show: the sheet, or the lit frame (then stageFrame is 0). */
    stageImage: CanvasImageSource | null
    stageFrame: number
    /** Lights on the stage while 빛 계산 is on; null otherwise. */
    lights: { lights: Light[]; selected: number } | null
    /** The game has normal maps: show the L hint. */
    normalMaps: boolean
    onLightSelect: (index: number) => void
    /** New position in sprite pixels, already kept inside the stage. */
    onLightMove: (index: number, x: number, y: number) => void
  }
  overlay: {
    /** Outlined pixels as drawn on the stage (mirrored with the lit, flipped frame). */
    stageOutline: PixelPos[]
    highlight: Highlight
  }
}

export function SpritePlayer({ asset, playback, lighting, overlay }: PlayerProps) {
  const { characterName, motion, reference, bitmap } = asset
  const { frame, count } = playback
  const [referenceMode, setReferenceMode] = useState<'poses' | 'base'>('poses')
  const poses = motion.keyPoses
  const showPoses = Boolean(poses && (referenceMode === 'poses' || !reference))
  const hasReference = showPoses || reference !== null
  const referenceBitmap = useSheetBitmap(showPoses ? poses!.image : reference?.sheet.image ?? null)
  const poseIndex = Math.max(0, poses?.frames.findLastIndex((at) => at <= frame + 1) ?? 0)
  const poseFrame = poses?.frames[poseIndex]
  const sourceRect = showPoses && referenceBitmap && poses ? {
    x: poseIndex % poses.columns * referenceBitmap.width / poses.columns,
    y: Math.floor(poseIndex / poses.columns) * referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns),
    width: referenceBitmap.width / poses.columns,
    height: referenceBitmap.height / Math.ceil(poses.frames.length / poses.columns)
  } : undefined
  const intent = motion.frameIntents?.[frame]
  const fpsId = useId()
  const stageRef = useRef<HTMLDivElement>(null)
  const actualRef = useRef<HTMLDivElement>(null)
  const sepRef = useRef<HTMLSpanElement>(null)
  const scalesRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<HTMLDivElement>(null)
  /** Widest canvas the stage holds beside the reference, or the 실제 크기 box. */
  const [room, setRoom] = useState(0)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  /** The sprite box's top-left in the stage; it moves with the 배율, the stage size and the title row. */
  const [spriteAt, setSpriteAt] = useState({ x: 0, y: 0 })
  /** The 배율 segment wrapped to its own line, so its separator would trail the line above. */
  const [wrapped, setWrapped] = useState(false)
  useLayoutEffect(() => {
    const [stage, actual, sep, segment] = [stageRef.current, actualRef.current, sepRef.current, scalesRef.current]
    if (!stage || !actual || !segment) return
    const measure = (): void => {
      const innerWidth = stage.clientWidth - 2 * STAGE_PAD
      setRoom(hasReference ? (innerWidth - STAGE_GAP) / 2 : innerWidth - 2 * STAGE_GAP - actual.offsetWidth)
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight })
      setWrapped(sep !== null && segment.getBoundingClientRect().top >= sep.getBoundingClientRect().bottom)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [stage, actual, segment]) observer.observe(el)
    return () => observer.disconnect()
  }, [hasReference, count])
  // The sprite's place in the stage grid follows the stage's and its grid items' sizes, so those are watched instead
  // of measuring after every render. The comparison row comes and goes with hasReference.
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
    for (const el of [stage, ...stage.children]) observer.observe(el)
    return () => observer.disconnect()
  }, [hasReference])
  const fittingScales = scaleOptions(Math.max(motion.sheet.frameWidth, showPoses ? 0 : reference?.sheet.frameWidth ?? 0), room, Math.max(motion.sheet.frameHeight, showPoses ? 0 : reference?.sheet.frameHeight ?? 0), Math.max(1, stageSize.height - 110))
  const scales = hasReference && !fittingScales.includes(1) ? [1, ...fittingScales.slice(-2)] : fittingScales
  const scale = scales.includes(playback.scale) ? playback.scale : scales[Math.floor(scales.length / 2)]
  // A new 배율 moves the sprite box: measured again in the same commit, so the light circles placed from spriteAt are
  // right before the next paint. The observer alone reports after that paint, when a circle can stand outside the stage.
  useLayoutEffect(() => measureSprite.current(), [scale])
  const offFrames = new Set(motion.offPixels.map((p) => p.frame))
  const thumbScale = fitScale(motion.sheet, 64)
  const lights = lighting.lights
  const stageLabel =
    `${characterName} ${motion.name} ${frame + 1}번 프레임` +
    (lights ? `. 그린 그림에 ${motion.light ? '노멀맵으로 ' : ''}빛 ${lights.lights.length}개를 계산한 모습` : '') +
    (overlay.highlight ? `. ${highlightName(overlay.highlight)} 픽셀에 테두리 표시` : '')
  const lightMeta = lights ? ` · 빛 계산${motion.light ? '' : ' · 노멀맵 없음 · 굴곡 없이 계산'}` : ''

  return (
    <section aria-label="재생" className="player">
      <div ref={stageRef} className={`stage${hasReference ? ' has-reference' : ''}`} tabIndex={-1}>
        <div className="stage-head">
          <div className="stage-title">
            <span className="stage-motion">{motion.name}</span>
            <span className="caption">
              프레임 {frame + 1} / {count}
            </span>
          </div>
          <span className="stage-meta">
            {scale}배{hasReference && scale === 1 ? ' · 실제 크기' : ''}{lightMeta}
          </span>
        </div>
        {hasReference && (
          <div className="stage-comparison-labels caption">
            <span>동작 그림</span>
            <div className="stage-reference-heading">
              {poses && reference ? (
                <div role="group" aria-label="비교 그림" className="reference-modes">
                  <Button variant="segment" pressed={showPoses} onClick={() => setReferenceMode('poses')}>핵심 자세</Button>
                  <Button variant="segment" pressed={!showPoses} onClick={() => setReferenceMode('base')}>기준 그림</Button>
                </div>
              ) : <span>{showPoses ? '핵심 자세' : '기준 그림'}</span>}
              <span>{showPoses ? `그림 AI가 그린 핵심 자세 ${poseIndex + 1}/${poses!.frames.length} · 프레임 ${poseFrame}의 바탕${poseFrame === frame + 1 ? '' : ' · 지금 프레임은 그 사이'}` : `${reference!.sheet.frameWidth}×${reference!.sheet.frameHeight}`}</span>
            </div>
          </div>
        )}
        <div ref={spriteRef} className="stage-sprite">
          <FrameCanvas
            bitmap={lighting.stageImage}
            sheet={motion.sheet}
            frame={lighting.stageFrame}
            scale={scale}
            pad={1}
            outline={overlay.stageOutline}
            label={stageLabel}
          />
          {lights && (
            <LightOverlay lights={lights} scale={scale} box={{ spriteAt, stageSize }} refs={{ stage: stageRef, sprite: spriteRef }} onSelect={lighting.onLightSelect} onMove={lighting.onLightMove} />
          )}
        </div>
        {hasReference && (
          <div className="stage-reference">
            <FrameCanvas bitmap={referenceBitmap} sheet={showPoses ? motion.sheet : reference!.sheet} frame={0} scale={scale} pad={1}
              sourceRect={sourceRect}
              label={showPoses ? `${characterName} ${motion.name} 핵심 자세 ${poseIndex + 1}, 프레임 ${poseFrame} 기준` : `${characterName} 기준 그림`} />
          </div>
        )}
        <div ref={actualRef} className="stage-actual">
          <FrameCanvas bitmap={lighting.stageImage} sheet={motion.sheet} frame={lighting.stageFrame} scale={1} />
          <span className="caption">실제 크기</span>
        </div>
      </div>

      {intent && (
        <div className="frame-intent" role="region" aria-label="프레임이 하는 일">
          <div className="frame-intent-current"><span className="caption">프레임 {frame + 1}이 하는 일</span><strong>{intent.intent}</strong></div>
          <div className="frame-intent-next"><span>{frame === count - 1 && motion.loop === false ? '마무리' : '다음 변화'}</span> · {intent.next}</div>
        </div>
      )}

      <div className="controls">
        {count > 1 && <><Button variant="icon" aria-label="이전 프레임" icon={<Icon name="chevronLeft" size={18} />} onClick={() => playback.onStep(-1)} />
        <Button
          variant="icon"
          aria-label="재생"
          pressed={playback.playing}
          icon={<Icon name={playback.playing ? 'pause' : 'play'} size={18} />}
          onClick={() => playback.onPlaying(!playback.playing)}
        />
        <Button variant="icon" aria-label="다음 프레임" icon={<Icon name="chevronRight" size={18} />} onClick={() => playback.onStep(1)} />
        <span aria-hidden="true" className="controls-sep" />
        <label htmlFor={fpsId} className="fps-label">
          {motion.durations ? '프레임 시간' : 'FPS'}
        </label>
        {motion.durations ? <span className="caption">{motion.durations[frame]}ms · {motion.loop === false ? '한 번' : '반복'}</span> : <input
          id={fpsId}
          type="number"
          min={1}
          max={60}
          className="fps-input"
          value={playback.fpsDraft}
          onChange={(e) => playback.onFps(e.target.value)}
          onKeyDown={blurOnEscape}
        />}
        <span ref={sepRef} aria-hidden="true" className="controls-sep" style={wrapped ? { visibility: 'hidden' } : undefined} /></>}
        <div ref={scalesRef} role="group" aria-label="배율" className="scales">
          {scales.map((s) => (
            <Button key={s} variant="segment" pressed={scale === s} onClick={() => playback.onScale(s)}>
              {s}배
            </Button>
          ))}
        </div>
      </div>

      {count > 1 && <><div className="duration-timeline" role="group" aria-label="프레임 시간표">
        {Array.from({ length: count }, (_, index) => {
          const duration = motion.durations?.[index] ?? Math.round(1000 / playback.fps)
          return <button key={index} type="button" style={{ flexGrow: duration }} aria-pressed={frame === index} aria-label={`${index + 1}번 프레임 · ${duration}ms`} title={`${index + 1}번 · ${duration}ms`} onClick={() => playback.onFrame(index)}>{index + 1}<small>{duration}ms</small></button>
        })}
      </div>
      <p className="caption timeline-total">전체 {Math.round(motion.durations?.reduce((sum, value) => sum + value, 0) ?? count * 1000 / playback.fps)}ms · 칸의 너비는 재생 시간입니다</p>

      <div role="group" aria-label="프레임" className={`frames${motion.frameIntents ? ' has-intents' : ''}`}>
        {Array.from({ length: count }, (_, i) => {
          const marked = offFrames.has(i + 1)
          const note = motion.frameIntents?.[i]
          const label = `프레임 ${i + 1}` + (note ? `, ${note.intent}` : '') +
            (i === frame ? ', 지금 보는 프레임' : '') + (marked ? ', 팔레트 밖 색 있음' : '')
          return (
            <button
              key={i}
              type="button"
              className="frame-btn"
              aria-label={label}
              aria-pressed={i === frame ? true : undefined}
              title={note ? `${i + 1}. ${note.intent} · ${note.next}` : undefined}
              onClick={() => playback.onFrame(i)}
            >
              <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={i} scale={thumbScale} />
              {marked ? (
                <span className="frame-mark">
                  {i + 1}
                  <span aria-hidden="true" className="frame-dot" />
                </span>
              ) : (
                i + 1
              )}
              {note && <span className="frame-intent-label">{note.intent}</span>}
            </button>
          )
        })}
      </div>

      </>}
      <div className="key-hints">
        {count > 1 && <><span>
          <Keycap>Space</Keycap>재생
        </span>
        <span>
          <Keycap>←</Keycap>
          <Keycap>→</Keycap>프레임
        </span></>}
        <span>
          <Keycap>↑</Keycap>
          <Keycap>↓</Keycap>동작
        </span>
        {lighting.normalMaps && (
          <span>
            <Keycap>L</Keycap>빛 계산
          </span>
        )}
      </div>
    </section>
  )
}
