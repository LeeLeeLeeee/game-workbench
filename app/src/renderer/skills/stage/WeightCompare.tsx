import { useEffect, useMemo, useRef, useState } from 'react'
import { DIRECTION_LABELS } from '../../../shared/animation'
import { castLead, deliveryOf } from '../../../shared/play/combatPrimitives'
import { parseSkill, type MotionTiming, type SkillFile } from '../../../shared/playAssets'
import { cutStarts } from '../../../shared/skillStage'
import type { PlayAssetList } from '../../../shared/types'
import { MotionThumb } from '../../assets/character/characterArt'
import { drawGround, type Backdrop } from '../../assets/character/stagePicture'
import { Button } from '../../ui'
import { HOME, nextCastMs, runFight, timeOfClock } from './skillFight'
import { drawFight, type Cast } from './skillPicture'
import { weaponCuts, type WeaponCuts } from './weaponCuts'
import { alignPeaks, weighted, weights, type Weight } from './weight'

const seconds = (ms: number) => (ms / 1000).toFixed(2) + '초'
const touch = (cast: Cast) => cast.fight.events.find(e => e.kind === 'hit' || e.kind === 'block')?.time
function measures(cast: Cast, tips: WeaponCuts) {
  const { skill } = cast, cut = tips?.cuts[skill.hitFrame], hit = touch(cast)
  const step = deliveryOf(skill)?.kind === 'dash' ? skill.combat?.dashDistance : 0
  return [hit == null ? '빗나감' : seconds(hit), cut ? cut.travel + 'px' : '—',
    cut?.body ? cut.body.gap ? cut.body.gap + 'px' : '닿음' : '—', (step ?? 0) + 'px',
    skill.staging.knockback + 'px', skill.staging.hitstop + 'ms']
}

export function WeightCompare({ gameId, cast, tips, plays, options, room, cell, targetLeft, apply, close }: {
  gameId: string; cast: Cast; tips: WeaponCuts; plays: PlayAssetList; options: Omit<Parameters<typeof runFight>[0], 'skill' | 'durations'>
  room: Backdrop | null; cell: number; targetLeft: boolean
  apply: (skill: SkillFile, timing: MotionTiming) => void; close: () => void
}) {
  const [interval, setIntervalMs] = useState(0)
  const [weight, setWeight] = useState<Weight>('보통')
  const [choice, setChoice] = useState<'copy' | 'all' | null>(null)
  const [playing, setPlaying] = useState(true), [slow, setSlow] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null), clock = useRef(0)
  const { skill, attacker } = cast, { gap, rules, result, enemy, pointer, status, stopLimited, view } = options
  const [inRoom, setInRoom] = useState<boolean | null>(null)
  useEffect(() => {
    if (enemy) return
    let live = true
    void window.wb.characterIsEnemyInRoom(gameId, skill.character).then(value => { if (live) setInRoom(value) },
      () => { if (live) setInRoom(true) })
    return () => { live = false }
  }, [gameId, skill.character, enemy])
  const protect = enemy || !!inRoom
  const next = useMemo(() => {
    const hitTips = cast.fight.forPeaks ? weaponCuts({ ...cast, fight: cast.fight.forPeaks() }) : tips
    const plan = weighted(skill, cast.durations, hitTips, weight, protect)
    const fight = runFight({ ...plan, gap, rules, result, enemy, pointer, status, stopLimited, view })
    return { ...cast, ...plan, fight, ...alignPeaks(plan.skill, cast.effects, fight, plan.durations.length) }
  }, [cast, skill, tips, weight, protect, gap, rules, result, enemy, pointer, status, stopLimited, view])
  const after = useMemo(() => weaponCuts(next), [next])
  const nowValues = measures(cast, tips), newValues = measures(next, after)
  const motions = attacker.view.motions.filter(m => m.name === skill.motion || m.of === skill.motion)
  const others = plays.skills.flatMap(({ skill: other }) => other && other.id !== skill.id && other.character === skill.character &&
    (other.motion === skill.motion || motions.some(m => m.name === other.motion)) ? [other.name] : [])
  const parsed = parseSkill(next.skill)
  const problem = !parsed.ok ? parsed.problems.join(' · ') : motions.some(m => m.sheet.frameCount !== next.durations.length) ? '방향마다 컷 수가 달라 함께 바꿀 수 없습니다.' : null
  const change = () => {
    const source = skill.motion, before = Object.fromEntries(motions.map(m => [m.name, m.durations ?? null]))
    let copy: string | undefined
    if (others.length && choice === 'copy') {
      let n = 1
      do { copy = source + '-복사' + n++ } while (attacker.view.motions.some(m => m.name === copy || m.name.startsWith(copy + '-')))
    }
    apply({ ...next.skill, motion: copy ?? source }, { source, before, durations: next.durations, copy })
  }

  const duration = Math.max(cast.fight.length, next.fight.length)
  useEffect(() => {
    const node = canvas.current, ctx = node?.getContext('2d')
    if (!node || !ctx) return
    let last = performance.now(), id = 0
    const tick = (at: number) => {
      if (playing) clock.current = (clock.current + Math.min(50, at - last) * (slow ? 0.25 : 1)) % duration
      last = at
      const dpr = window.devicePixelRatio, width = node.clientWidth / 2, height = node.clientHeight
      if (node.width !== Math.round(width * 2 * dpr)) node.width = Math.round(width * 2 * dpr)
      if (node.height !== Math.round(height * dpr)) node.height = Math.round(height * dpr)
      const zoom = Math.max(0.25, Math.min(6, Math.floor((height - 72) / (Math.max(attacker.tall, cast.target.tall) + 10)), width / (Math.abs(gap) + 2 * Math.max(attacker.half, cast.target.half) + 36)))
      const home = Math.round((width - gap * zoom) / 2)
      const camera = { width, height, floor: height - (view === 'side' ? 42 : Math.round(height * 0.3)), zoom, home, origin: HOME }
      for (const [index, scene] of [cast, next].entries()) {
        ctx.save()
        ctx.setTransform(dpr, 0, 0, dpr, width * index * dpr, 0)
        ctx.beginPath()
        ctx.rect(0, 0, width, height)
        ctx.clip()
        drawGround(ctx, camera, cell, 0, room, home / zoom)
        drawFight(ctx, scene, Math.min(clock.current, scene.fight.length), camera, { flatShadows: room?.flatShadows, testAt: null, targetLeft, asGame: true })
        ctx.restore()
      }
      node.parentElement?.style.setProperty('--position', clock.current / duration * 100 + '%')
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [cast, next, playing, slow, duration, attacker, gap, view, cell, room, targetLeft])

  return <div className="ss-weight" role="dialog" aria-label="무게 비교">
    <canvas ref={canvas} />
    <b>지금</b><b>{weight}</b>
    <div className="sw-controls">
      <button type="button" className="st-plain" aria-label={playing ? '멈추기' : '재생'} onClick={() => setPlaying(!playing)}>{playing ? '❚❚' : '▶'}</button>
      <button type="button" className="st-plain" aria-pressed={slow} onClick={() => setSlow(!slow)}>느리게</button>
      무게 <span className="ss-group">{weights.map(w => <button type="button" key={w} aria-pressed={weight === w} onClick={() => { clock.current = 0; setWeight(w) }}>{w}</button>)}</span>
      <button className="st-plain" type="button" aria-pressed={!!interval} onClick={() => setIntervalMs(interval ? 0 : 250)}>연달아 누르기</button>
      <Button onClick={close}>지금 그대로 두기</Button>
      <Button variant="primary" disabled={(!enemy && inRoom === null) || !!problem || (!!others.length && !choice)} onClick={change}>{weight === '보통' ? '보통으로' : weight} 바꾸기</Button>
    </div>
    {protect && <div className="sw-controls">적도 쓰는 스킬이라 피할 시간을 줄이지 않습니다.</div>}
    {next.peaks.length > 0 && <div className="sw-controls">{next.peaks.map(({ name, delta }, index) =>
      <span key={index}>{name} 정점 · {delta == null ? '비교할 수 없음' : delta === 0 ? '0ms' : Math.abs(delta) + 'ms ' + (delta > 0 ? '늦음' : '빠름')}</span>)}</div>}
    {motions.length > 1 && <div className="sw-controls">방향별로 맞는 그림 · {next.skill.hitFrame + 1}번 컷
      {motions.map(m => <span key={m.name}>{m.dir ? DIRECTION_LABELS[m.dir] : '기본'}<MotionThumb art={attacker.all.get(m.name)} cut={next.skill.hitFrame} width={44} height={40} /></span>)}
      모든 방향에 같은 컷 시간 적용</div>}
    {problem && <p>{problem}</p>}
    {others.length > 0 && <div className="sw-controls">같은 동작을 쓰는 스킬 · {others.join(', ')}
      <span className="ss-group"><button type="button" aria-pressed={choice === 'all'} onClick={() => setChoice('all')}>컷 시간 함께 바꾸기</button>
        <button type="button" aria-pressed={choice === 'copy'} onClick={() => setChoice('copy')}>동작 복사</button></span></div>}
    {interval > 0 ? <PressRows interval={interval} change={setIntervalMs} weight={weight} current={nextCastMs(skill, cast.fight)} next={nextCastMs(next.skill, next.fight)} /> :
    [cast, next].map((scene, index) => {
      const starts = cutStarts(scene.durations), lead = castLead(scene.skill)
      const ready = nextCastMs(scene.skill, scene.fight)
      return <div className="sw-strip" key={index}><strong>{index ? weight : '지금'}</strong>
        <div>{scene.durations.map((_, frame) => {
          const time = timeOfClock(scene.fight, starts[frame])
          const end = timeOfClock(scene.fight, starts[frame + 1])
          return <button key={frame} type="button" title={`${frame + 1}번 컷 · ${seconds(starts[frame] + lead)}`} data-hit={frame === scene.skill.hitFrame}
            style={{ marginLeft: frame === 0 ? time / duration * 100 + '%' : undefined, width: (end - time) / duration * 100 + '%' }} onClick={() => { clock.current = time; setPlaying(false) }}>
            <MotionThumb art={scene.attack} cut={frame} width={32} height={36} /></button>
        })}</div><span>다시 칠 수 있음 <strong>{seconds(ready)}</strong></span></div>
    })}
    <div className="sw-metrics">{['누른 뒤 맞기까지', '무기 끝 이동', '상대까지', '내디딤', '맞고 밀림', '멈춤'].map((name, i) =>
      <div key={name}>{name}<div>{nowValues[i]} → <strong>{newValues[i]}</strong></div></div>)}</div>
  </div>
}

function PressRows({ interval, change, weight, current, next }: {
  interval: number; change: (ms: number) => void; weight: Weight; current: number; next: number
}) {
  const width = 23 * interval
  const percent = (ms: number) => ms / width * 100 + '%'
  return <div className="sw-press">
    <div className="sw-controls">23번 누르기 <span className="ss-group">{[150, 200, 250].map(ms =>
      <button key={ms} type="button" aria-pressed={ms === interval} onClick={() => change(ms)}>{ms / 1000}초마다</button>)}</span>
      <span>노랑 · 공격　주황 · 미리 받음　빨강 · 버림</span></div>
    {[current, next, next].map((duration, row) => {
      let ready = 0, total = 0
      const marks = Array.from({ length: 23 }, (_, index) => {
        const at = index * interval, start = Math.max(at, ready)
        const taken = start - at <= (row === 2 ? 100 : 0)
        if (taken) {
          ready = start + duration
          total++
        }
        const word = !taken ? '버림' : start === at ? '공격' : '미리 받음'
        return <span key={at} title={seconds(at) + ' · ' + word + (taken ? ' → ' + seconds(start) : '')}>
          {taken && <i style={{ left: percent(start), width: percent(duration) }} />}
          <b data-action={word} style={{ left: percent(at) }} /></span>
      })
      return <div className="sw-line" key={row}><strong>{['지금', weight, weight + ' + 미리 받기'][row]}</strong><div>{marks}</div><span>{total}번 공격</span></div>
    })}
    <div className="sw-controls">매번 같은 결과로 계산합니다. 미리 받기는 준비 0.1초 전부터 누른 키 하나를 기억합니다. 캐릭터 설정에서 켜고 끌 수 있습니다.</div>
  </div>
}
