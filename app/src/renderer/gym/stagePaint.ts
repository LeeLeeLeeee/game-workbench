// One stage picture at time t: both actors, the skill's effect layers behind and in front, v1 trails, and (판정 그림)
// the attack, body and ground boxes.
import type { CombatView, FrameBox } from '../../shared/combat'
import { boxActive } from '../../shared/play/combatPrimitives'
import { attackBoxes, type EffectAttach, type EffectPalettes, type PlayWindow, type SoundWindow } from '../../shared/playAssets'
import type { SoundAudio } from '../assets/sound/useSoundAudio'
import { attackerX, baseAt, frameAt, frameAtBase, sceneAt, type SceneInput } from './effects'
import { drawStage, sprite, spriteSize, type ActorSprite } from './effectsDraw'
import { drawEffect } from './playDraw'
import { drawCombatShapes } from './combatPlayback'
import { defaultHurtbox, facingBack } from '../skills/skillRange'
import type { RadiusCircle } from '../skills/skillSweep'
import type { StagePlay } from './StageView'
import { effectAttach, weaponTipPosition } from '../../shared/weapon'

/** What the paint loop reads: the latest render's inputs, kept outside React. */
export interface Live {
  input: SceneInput
  windows: PlayWindow[]
  play: StagePlay | null
  bitmaps: ReadonlyMap<string, ImageBitmap>
  attacker: ActorSprite
  target: ActorSprite
  reaction?: { sprite: ActorSprite; durations: number[]; hold: boolean; hurtboxes?: FrameBox[] }
  sparks: string[]
  reduced: boolean
  scale: number
  speed: number
  loop: boolean
  sound: number | null
  soundOn: boolean
  sounds: SoundWindow[]
  attachedAudio?: SoundAudio
  attachedOn: boolean
  alternate: boolean
  drawPathGuide?: (ctx: CanvasRenderingContext2D, time: number) => void
  showHitbox: boolean
  radiusView?: CombatView
  circle?: RadiusCircle | null
  /** The target motion's hurt boxes (undefined: the default box for the view). */
  hurtboxes?: FrameBox[]
  palettes?: EffectPalettes
}

/** Real time → animation time window lookup for the effect windows active at t. */
export function activeWindows(windows: PlayWindow[], t: number): PlayWindow[] {
  return windows.filter((w) => t >= w.t0 && t < w.t1)
}

export function drawLive(ctx: CanvasRenderingContext2D, current: Live, t: number): void {
  const { tl, layout: lay, scene: sc, seed: sd } = current.input
  const frame = sceneAt(current.input, t)
  const age = t - tl.hitAt - tl.hitstop
  const reaction = current.reaction
  const reacting = tl.contact && reaction && age >= 0 &&
    (reaction.hold || age < reaction.durations.reduce((total, ms) => total + ms, 0)) ? reaction : undefined
  const target = reacting?.sprite ?? current.target
  const reactionSize = spriteSize(target)
  const targetPose = reacting ? {
    ...lay.target, width: reactionSize.width, height: reactionSize.height,
    y: lay.target.y + lay.target.height - reactionSize.height
  } : lay.target
  const targetFrame = reacting ? {
    ...frame.target, x: frame.target.x + Math.round((lay.target.width - reactionSize.width) / 2),
    frame: frameAtBase(reacting.durations, age)
  } : frame.target
  const hurtboxes = reacting ? reacting.hurtboxes : current.hurtboxes
  const base = baseAt(tl, t)
  const active = activeWindows(current.windows, t)
  const effectAge = (w: PlayWindow) => w.ref.delayMs ? t - w.t0 : base - w.startBase
  const castEnd = tl.durations.reduce((total, ms) => total + ms, 0)
  const pointAt = (attach: EffectAttach, time: number): { x: number; y: number } => {
    if (attach === 'weapon') {
      const sample = Math.min(time, tl.motionEnd - 0.001)
      const at = sceneAt(current.input, sample)
      return weaponTipPosition(current.attacker.partRig, frameAt(tl, sample), {
        x: at.attacker.x, y: lay.attacker.y, width: current.attacker.frameWidth,
        scale: current.attacker.scale ?? 1, flip: lay.attacker.flip
      }, current.attacker.held, current.attacker.held?.hand) ?? { x: at.attacker.x + lay.attacker.width / 2, y: lay.floor }
    }
    const at = sceneAt(current.input, time)
    if (attach === 'ground' && current.play?.skill.anchors?.ground?.length) {
      // 동작의 바닥점(anchors.ground): 그 시각 공격자 그림에 걸린 키, 없으면 아래 기본값.
      const f = frameAt(tl, time)
      let key: { x: number; y: number } | null = null
      for (const k of current.play.skill.anchors.ground) if (k.frame <= f) key = k
      if (key) return { x: at.attacker.x + lay.attacker.width / 2 + key.x, y: lay.floor + key.y }
    }
    return attach === 'attacker' ? { x: at.attacker.x + lay.attacker.width / 2, y: lay.floor }
      : attach === 'target' ? { x: at.target.x + lay.target.width / 2, y: lay.floor }
        : attach === 'contact' ? lay.contact : { x: current.circle?.x ?? lay.contact.x, y: lay.floor }
  }
  const anchors = (w: PlayWindow): { x: number; y: number } => {
    const point = pointAt(w.ref.attach, w.t0)
    return { x: point.x + w.ref.offsetX, y: point.y + w.ref.offsetY }
  }
  // E1 층 재생 (playDraw.ts): 층마다 붙는 곳·뒤/앞·사건. 시간은 호출(w) 기준 ms, 맞음 사건은 실제 접촉일 때만.
  const layered = (c: CanvasRenderingContext2D, w: PlayWindow, pass: 'behind' | 'front'): void => {
    const offset = { x: w.ref.offsetX, y: w.ref.offsetY }
    drawEffect(c, w.effect, effectAge(w), anchors(w), { seed: sd * 1009 + w.index, scale: w.ref.scale, flip: false,
      targetColors: current.sparks, sheets: current.bitmaps, pass, untilEnd: w.endBase - w.startBase,
      castEnd: castEnd - w.startBase, palettes: current.palettes,
      // 호출 기준 사건: 0ms 호출이면 시전, 맞는 순간에는 접촉이면 맞음·아니면 빗나감. 호출보다 앞선 사건은 넘기지 않는다.
      events: [...(w.startBase === 0 ? [{ id: 'cast', kind: 'cast' as const, time: 0 }] : []),
        ...(tl.hitBase >= w.startBase ? [{ id: tl.contact ? 'hit' : 'miss', kind: tl.contact ? 'hit' as const : 'miss' as const, time: tl.hitBase - w.startBase }] : [])],
      layerOrigin: (layer, _event, time) => {
        const attach = effectAttach(layer.attach, w.ref.attach)
        // 빈 바닥(접촉 없음)에서는 v2 층의 피격자·닿은 점이 없다.
        if (!tl.contact && w.effect.version === 2 && (attach === 'target' || attach === 'contact')) return null
        const sampleBase = w.startBase + time
        const sampleTime = w.ref.delayMs ? w.t0 + time : sampleBase >= tl.hitBase ? sampleBase + tl.hitstop : sampleBase
        const p = pointAt(attach, attach === 'weapon' ? sampleTime : w.t0 + time)
        return { x: p.x + offset.x, y: p.y + offset.y }
      },
      layerFollows: layer => effectAttach(layer.attach, w.ref.attach) === 'weapon',
      trailAt: (time) => {
        const at = w.startBase + time
        return { actor: current.attacker, frame: frameAtBase(tl.durations, at), x: attackerX(lay, sc, at, tl.hitBase), y: lay.attacker.y, flip: lay.attacker.flip }
      } })
  }
  const v1Trail = (w: PlayWindow): boolean => w.effect.version === 1 && w.effect.style === 'trail'
  drawStage(ctx, current.scale * (window.devicePixelRatio || 1), {
    layout: { ...lay, target: targetPose }, attacker: current.attacker, target, frame: { ...frame, target: targetFrame }, sparks: current.sparks, reduced: current.reduced, top: current.radiusView === 'top',
    under: (c) => {
      for (const w of active) if (!v1Trail(w)) layered(c, w, 'behind')
      for (const w of active) {
        if (w.effect.version !== 1 || w.effect.style !== 'trail') continue
        const p = w.effect.params
        const age = effectAge(w)
        const fade = age > p.lifeMs * 0.7 ? 1 - (age - p.lifeMs * 0.7) / (p.lifeMs * 0.3) : 1
        const ax = attackerX(lay, sc, base, tl.hitBase)
        for (let k = 1; k <= p.count; k++) {
          const earlier = base - k * p.gapMs
          if (earlier < 0) break
          const x = attackerX(lay, sc, earlier, tl.hitBase)
          if (Math.abs(x - ax) < 2) continue
          const n = Number.parseInt(p.tint.slice(1), 16)
          sprite(c, current.attacker, frameAtBase(tl.durations, earlier), x + w.ref.offsetX, lay.attacker.y + w.ref.offsetY, lay.attacker.flip,
            p.tintAmount / 100, (p.alpha / 100) * (1 - (k - 1) / p.count) * fade, `${n >> 16},${(n >> 8) & 255},${n & 255}`)
        }
      }
    },
    over: (c) => {
      for (const w of active) if (!v1Trail(w)) layered(c, w, 'front')
      current.drawPathGuide?.(c, t)
      if (current.showHitbox && current.play) {
        // 판정 그림 (design.md 결정 1): 공격 = 흰 실선, 맞는 범위 = pearl 실선, 바닥점 = 흰 십자, 늘 글자.
        const skill = current.play.skill
        const f = frameAt(tl, t)
        const px = 1 / current.scale
        c.font = `${11 * px}px Inter, "Noto Sans KR", sans-serif`
        const outline = (x: number, y: number, w: number, h: number, color: string, label: string, below: boolean): void => {
          c.fillStyle = color
          c.fillRect(x, y, w, px); c.fillRect(x, y + h - px, w, px); c.fillRect(x, y, px, h); c.fillRect(x + w - px, y, px, h)
          c.textBaseline = below ? 'top' : 'bottom'
          c.fillText(label, x + px, below ? y + h + 2 * px : y - 2 * px)
        }
        const foot = frame.attacker.x + lay.attacker.width / 2
        const live = f >= skill.activeStart && f <= skill.activeEnd
        if (current.circle) drawCombatShapes(c, [current.circle], 'attack', '')
        const boxes = current.radiusView ? [] : attackBoxes(skill)
        if (live) boxes.forEach((b, index) => {
          if (!boxActive(b, f, base, tl.durations)) return
          const left = foot + b.box.x
          outline(left, lay.floor + b.box.y, b.box.width, b.box.height, '#ffffff', `공격 ${b.group} · 상자 ${index + 1}`, false)
        })
        const tFoot = frame.target.x + lay.target.width / 2
        const hurt = hurtboxes ? hurtboxes.filter((b) => targetFrame.frame >= b.from && targetFrame.frame <= b.to).map((b) => b.box) : [defaultHurtbox(current.radiusView)]
        for (const b of hurt) {
          const turned = facingBack(b, tFoot, current.radiusView)
          outline(turned.x, lay.floor + turned.y, b.width, b.height, '#d4d4d5', hurtboxes ? '몸' : '몸 · 기본값', true)
        }
        let ground: { x: number; y: number } | null = null
        for (const key of skill.anchors?.ground ?? []) if (key.frame <= f) ground = key
        if (ground) {
          const gx = foot + ground.x, gy = lay.floor + ground.y
          c.fillStyle = '#ffffff'; c.fillRect(gx - 5 * px, gy, 11 * px, px); c.fillRect(gx, gy - 5 * px, px, 11 * px)
          c.textBaseline = 'top'; c.fillText('바닥점', gx + 6 * px, gy + 3 * px)
        }
      }
    }
  })
}
