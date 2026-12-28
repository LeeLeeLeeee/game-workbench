import { RoomPicks } from '../assets/maker/RoomPicks'
import { effectImageSources } from '../gym/playDraw'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { errorText } from '../input'
import { deliveryOf, type Delivery } from '../../shared/arena'
import { DEFAULT_COMBAT } from '../../shared/combat'
import { findSkillMotion, AT_LABEL, ATTACH_LABEL, sameValue, STAGING_SPECS, WHEN_LABEL, type PlayBundle, type SkillEffect, type SkillSound } from '../../shared/playAssets'
import { feedbackDiff } from '../../shared/skillFeedback'
import type { AttemptView, CharacterView, ExperimentView, MotionView, StageTarget } from '../../shared/types'
import { useUnsaved } from '../control/appControl'
import { useSoundAudio } from '../assets/sound/useSoundAudio'
import { Button } from '../ui'
import { stagingToProfile } from '../gym/bundles'
import { CombatReplay } from '../gym/CombatReplay'
import type { PlayLocation } from '../gym/EffectsLab'
import { useAttackerItem } from '../gym/heldWeapon'
import { Playhead, usePlayhead, useHitSound } from '../gym/playback'
import { StageView, type StagePlay } from '../gym/StageView'
import '../gym/experiments.css'

// One attempt's own replay (its result, its start input or another attempt's result) with moment feedback, the stage
// Workbench MCP opens and captures (open_attempt, capture_attempt); and what differs between two bundles.

/** Workbench MCP asked to show an attempt (the show/compare it named), with a nonce for each request. */
export type ExperimentFocus = StageTarget & { nonce: number }

/** An app-control request to show one attempt (Workbench MCP open/capture); a new nonce re-applies it. */
/** What differs between two bundles, in the words of the time line. */
export function bundleDiff(before: PlayBundle, after: PlayBundle): string[] {
  const out: string[] = []
  for (const spec of STAGING_SPECS) {
    const a = before.skill.staging[spec.key]
    const b = after.skill.staging[spec.key]
    if (a !== b) out.push(`${spec.label} ${a}→${b}${spec.unit}`)
  }
  for (const key of ['damage', 'cooldownMs', 'activeStart', 'activeEnd'] as const) {
    const labels = { damage: '피해량', cooldownMs: '재사용 시간 (ms)', activeStart: '발동 시작 프레임', activeEnd: '발동 끝 프레임' }
    const offset = key === 'activeStart' || key === 'activeEnd' ? 1 : 0
    if (before.skill[key] !== after.skill[key]) out.push(`${labels[key]} ${before.skill[key] + offset}→${after.skill[key] + offset}`)
  }
  const box = (b: PlayBundle['skill']['hitbox']): string => `x ${b.x} · y ${b.y} · ${b.width}×${b.height}px`
  if (!sameValue(before.skill.hitbox, after.skill.hitbox)) out.push(`공격 영역 ${box(before.skill.hitbox)}→${box(after.skill.hitbox)}`)
  const combatLabels: Record<Exclude<keyof typeof DEFAULT_COMBAT, 'delivery' | 'launch'>, string> = {
    stand: '치는 동안 서 있기', tremor: '맞은 쪽 떨림 (px)', dashDistance: '돌진 거리 (px)', dashMs: '돌진 시간 (ms)', hitstopTarget: '정지 대상', stunMs: '피격 경직 (ms)',
    recoveryMs: '공격 회복 (ms)', knockMs: '밀림 시간 (ms)', knockEase: '감속', knockDirection: '밀림 방향',
    reaction: '피격 종류', flashColor: '번쩍임 색', flashStrength: '번쩍임 강도 (%)'
  }
  const valueLabels: Record<string, string> = { both: '양쪽', attacker: '공격자', target: '피격자', linear: '일정 속도', out: '점점 느리게', away: '공격에서 멀어짐', toward: '공격 쪽으로', light: '가벼운 피격', heavy: '강한 피격', down: '넘어짐' }
  const combatValue = (value: string | number | true | undefined): string => value === true ? '켬' : value === undefined ? '끔' : valueLabels[value] ?? String(value)
  for (const key of Object.keys(combatLabels) as (keyof typeof combatLabels)[]) {
    const a = (before.skill.combat ?? DEFAULT_COMBAT)[key], b = (after.skill.combat ?? DEFAULT_COMBAT)[key]
    if (a !== b) out.push(`${combatLabels[key]} ${combatValue(a)}→${combatValue(b)}`)
  }
  if (!sameValue(before.skill.combat?.launch, after.skill.combat?.launch)) {
    const show = (l: typeof DEFAULT_COMBAT.launch): string => l
      ? `${{ away: '멀리', keys: '누른 방향', up: '위로' }[l.to]} ${l.speed}px/초 · ${l.ms}ms · 충돌 피해 ${l.hit.damage} · 최대 ${l.hit.most}마리 · 전달 ${l.hit.pass}% · ${{ stop: '멈춤', bounce: '튕김', return: '돌아옴' }[l.wall]}${l.wall === 'return' ? ` · ${l.again?.returning === 'last' ? '마지막으로 친 하나' : '모두'}${l.again?.returning ? ' (동그라미)' : ''} · 놓치면 하트 ${l.again?.missHurts ?? 0}개` : ''}` : '끔'
    out.push(`맞은 적 날리기 ${show(before.skill.combat?.launch)}→${show(after.skill.combat?.launch)}`)
  }
  // In words, as 맵 전투 names it (2026-11-22: the list showed the JSON).
  const kinds: Record<Delivery['kind'], string> = { projectile: '날아가는 투사체', area: '조준 위치에 범위 공격', melee: '근접 공격', dash: '돌진 공격' }
  const delivery = (d: Delivery | null): string => d === null ? '미정' : d.kind === 'melee' || d.kind === 'dash' ? kinds[d.kind]
    : `${kinds[d.kind]} (속도 ${d.speed}px/s, 반경 ${d.radius}px, 수명 ${d.lifetimeMs}ms${d.pierce ? ', 관통' : ''}${d.maxHits > 1 ? `, 최대 ${d.maxHits}타 · 간격 ${d.intervalMs}ms` : ''})`
  if (!sameValue(deliveryOf(before.skill), deliveryOf(after.skill))) out.push(`공격 방식: ${delivery(deliveryOf(before.skill))} → ${delivery(deliveryOf(after.skill))}`)
  if (before.skill.hitFrame !== after.skill.hitFrame) out.push(`대표 컷 ${before.skill.hitFrame + 1}→${after.skill.hitFrame + 1}`)
  const name = (bundle: PlayBundle, id: string): string => bundle.effects.find((effect) => effect.id === id)?.name ?? id
  // Every field of a placement counts; two effects with one name are told apart by their IDs.
  const describe = (bundle: PlayBundle, item: SkillEffect, other: SkillEffect | undefined, otherBundle: PlayBundle): string => {
    const label = other && other.effect !== item.effect && name(bundle, item.effect) === name(otherBundle, other.effect) ? `${name(bundle, item.effect)}(${item.effect})` : name(bundle, item.effect)
    return `${label}: ${AT_LABEL[item.at]}${item.at === 'frame' ? ` 프레임 ${item.frame + 1}` : ''} · ${WHEN_LABEL[item.when]} · ${ATTACH_LABEL[item.attach]}`
      + ` · 위치 ${item.offsetX},${item.offsetY}px · ${item.scale}배${item.flip ? ' · 좌우 반전' : ''}`
  }
  const count = Math.max(before.skill.effects.length, after.skill.effects.length)
  for (let index = 0; index < count; index++) {
    const a = before.skill.effects[index]
    const b = after.skill.effects[index]
    if (a && b && sameValue(a, b)) continue
    if (a && b) out.push(`${describe(before, a, b, after)} → ${describe(after, b, a, before)}`)
    else if (a) out.push(`빠짐 · ${describe(before, a, undefined, after)}`)
    else if (b) out.push(`추가 · ${describe(after, b, undefined, before)}`)
  }
  const soundText = (item: SkillSound): string => `${item.sound} · ${AT_LABEL[item.at]}${item.at === 'frame' ? ` ${item.frame + 1}` : ''} · ${WHEN_LABEL[item.when]} · 크기 ${item.volume}`
  const beforeSounds = before.skill.sounds ?? [], afterSounds = after.skill.sounds ?? []
  for (let index = 0; index < Math.max(beforeSounds.length, afterSounds.length); index++) {
    const a = beforeSounds[index], b = afterSounds[index]
    if (sameValue(a, b)) continue
    out.push(`붙인 소리 · ${a ? soundText(a) : '없음'} → ${b ? soundText(b) : '없음'}`)
  }
  out.push(...feedbackDiff(before.skill, after.skill, (id) => [...after.effects, ...before.effects].find((effect) => effect.id === id)?.name || undefined))
  for (const effect of after.effects) {
    const old = before.effects.find((item) => item.id === effect.id)
    if (old && !sameValue(old, effect)) out.push(`${effect.name} 값이 바뀜(이 결과 안에서만, 원래 이펙트는 그대로)`)
  }
  return out
}

export function FeedbackBox({ gameId, experiment, attempt, playhead, onSaved, onMessage }: {
  gameId: string; experiment: string; attempt: AttemptView; playhead: Playhead | null; onSaved: () => void; onMessage: (text: string) => void
}) {
  const [text, setText] = useState('')
  const [linked, setLinked] = useState(playhead !== null)
  useUnsaved(`feedback:${experiment}/${attempt.record.id}`, `결과 ${attempt.record.n} 피드백 작성 중`, text.trim() !== '',
    { gameId, tab: 'skills', gymMode: 'experiments', experimentId: experiment, attemptId: attempt.record.id })
  return <section className="xp-feedback-box" aria-label="피드백 목록">
    <h3 className="h-card">피드백 {attempt.record.feedback.length}</h3>
    {attempt.record.feedback.length > 0 && <ul className="xp-feedback">{attempt.record.feedback.map((item) => <li key={item.id}>
      {item.source === 'agent' && <span className="xp-ai" title="AI 피드백">AI</span>}
      {item.frame !== null ? <span className="xp-at">프레임 {item.frame}{item.phase ? ` · ${item.phase}` : ''}{item.timeMs !== null ? ` · ${item.timeMs}ms` : ''}</span> : <span className="xp-at">전체</span>}{item.text}</li>)}</ul>}
    <textarea className="input" rows={2} aria-label="피드백" value={text} onChange={(event) => setText(event.target.value)} />
    <div className="xp-actions">
      {playhead && <MomentToggle playhead={playhead} linked={linked} onLinked={setLinked} />}
      <Button onClick={() => {
        const moment = linked && playhead ? { frame: playhead.frame + 1, timeMs: Math.round(playhead.t), phase: playhead.phase || null } : { frame: null, timeMs: null, phase: null }
        void window.wb.addExperimentFeedback(gameId, experiment, attempt.record.id, { text, ...moment }).then((result) => {
          if (result.ok) { setText(''); onSaved() } else onMessage(result.message)
        })
      }}>피드백 남기기</Button>
    </div>
  </section>
}

function MomentToggle({ playhead, linked, onLinked }: { playhead: Playhead; linked: boolean; onLinked: (value: boolean) => void }) {
  usePlayhead(playhead)
  return <label className="fx-check"><input type="checkbox" checked={linked} onChange={(event) => onLinked(event.target.checked)} />지금 보는 프레임({playhead.frame + 1})에 붙이기</label>
}

export function useCharacters(gameId: string, names: string[], revision = 0): Record<string, CharacterView | null> {
  const key = names.join('|')
  const [views, setViews] = useState<Record<string, CharacterView | null>>({})
  useEffect(() => {
    let alive = true
    void Promise.all(key.split('|').filter(Boolean).map(async (name) => [name, await window.wb.getCharacter(gameId, name).catch(() => null)] as const)).then((list) => {
      if (alive) setViews(Object.fromEntries(list))
    })
    return () => { alive = false }
  }, [gameId, key, revision])
  return views
}

/** A staging result's parts for a review frame (V3 lead decision: 보기 줄, 무대, 무대 아래 탭; no scrolling stage). */
export interface StagingParts { view: ReactNode; stage: ReactNode; read?: ReactNode; under?: ReactNode }

export function StagingReview({ gameId, view, attempt, playhead, onPlayAsset, focus, layout }: {
  gameId: string; view: ExperimentView; attempt: AttemptView; playhead: Playhead; onPlayAsset: (location: PlayLocation) => void; focus: ExperimentFocus | null
  /** The frame lays the parts out (할 일's experiment without a skill to write); without it they stack in one card. */
  layout?: (parts: StagingParts) => ReactNode
}) {
  const [underTab, setUnderTab] = useState<'play' | 'diff'>('play')
  const input = attempt.input?.staging ?? view.experiment.start.staging
  const mine = attempt.result?.bundle ?? null
  const others = view.attempts.filter((item) => item.record.id !== attempt.record.id && item.result?.bundle)
  const firstCompare = focus?.show === 'attempt' && focus.compareAttempt ? focus.compareAttempt : 'input'
  const firstSide = focus ? (focus.show === 'result' ? 'mine' : 'other') : mine ? 'mine' : 'other'
  const [compare, setCompare] = useState<string>(firstCompare)
  const [side, setSide] = useState<'mine' | 'other'>(firstSide)
  // A new result (or a replay Workbench MCP asked for) starts the stage over: in a frame only the stage
  // is keyed by it, so the side panel and the foot keep what is being written.
  const stageKey = `${attempt.record.id}:${attempt.result?.savedAt ?? 'waiting'}:${focus?.nonce ?? 0}`
  const seen = useRef(stageKey)
  useEffect(() => {
    if (seen.current === stageKey) return
    seen.current = stageKey
    setCompare(firstCompare)
    setSide(firstSide)
    setUnderTab('play')
  }, [stageKey, firstCompare, firstSide])
  const [sheetProblem, setSheetProblem] = useState('')
  const [sheets, setSheets] = useState<ReadonlyMap<string, string>>(new Map())
  const [soundOn, setSoundOn] = useState(false)
  const [attachedOn, setAttachedOn] = useState(false)
  const sound = useHitSound()
  const other = compare === 'input' ? input?.bundle ?? null : others.find((item) => item.record.id === compare)?.result?.bundle ?? null
  const bundle = side === 'mine' && mine ? mine : other
  const { item } = useAttackerItem(gameId, bundle?.skill.character ?? null)
  const attachedAudio = useSoundAudio(gameId, input?.conditions.combat ? [] : (bundle?.skill.sounds ?? []).map((item) => item.sound))
  const conditions = input?.conditions
  const assetNames = [bundle?.skill.character ?? '', conditions?.target.name ?? '', conditions?.combat?.map ?? '', conditions?.combat?.prop ?? '']
  const views = useCharacters(gameId, assetNames)
  useEffect(() => {
    let alive = true
    window.wb.listPlayAssets(gameId).then((list) => { if (alive) { setSheets(new Map(list.effects.flatMap(effectImageSources))); setSheetProblem('') } },
      (error: unknown) => { if (alive) setSheetProblem(errorText(error)) })
    return () => { alive = false }
  }, [gameId])
  const play: StagePlay | null = useMemo(() => bundle ? { skill: bundle.skill, effects: new Map(bundle.effects.map((effect) => [effect.id, effect])), sheets } : null, [bundle, sheets])
  const alone = (body: ReactNode): ReactNode => layout ? layout({ view: null, stage: body }) : body
  if (!input || !conditions) return alone(<p className="caption">시작 조건 없음 · 재생 불가</p>)
  if (conditions.combat && assetNames.some((name) => name && !(name in views))) return alone(<p className="caption" role="status">전투 장면 에셋 읽는 중</p>)
  const aView = bundle ? views[bundle.skill.character] ?? null : null
  const tView = views[conditions.target.name] ?? null
  const sheetNote = sheetProblem && <span className="caption fx-problem" role="alert">이펙트 그림을 읽지 못했습니다. {sheetProblem}</span>
  const weaponLabel = conditions.combat && item
    ? <span className="caption">{aView?.displayName ?? bundle?.skill.character} · 들고 있는 무기: {item.displayName ?? item.name}</span>
    : null
  const aMotion: MotionView | null = bundle ? findSkillMotion(aView?.motions, bundle.skill.motion) ?? null : null
  const tMotion: MotionView | null = tView?.motions.find((m) => m.name === conditions.target.motion) ?? null
  const diff = mine && other ? bundleDiff(other, mine) : []
  const missing = bundle && aView === null && bundle.skill.character in views ? `${bundle.skill.character} 없음 · 원본 캐릭터가 바뀌거나 사라짐` : null
  const control = { gameId, experimentId: view.experiment.id, attemptId: attempt.record.id, show: side === 'mine' && mine ? 'result' as const : compare === 'input' ? 'input' as const : 'attempt' as const,
    compareAttempt: side === 'mine' && mine ? null : compare === 'input' ? null : compare }
  const comparePicks = <RoomPicks label="비교할 것" value={compare} disabled={false} onPick={setCompare}
    picks={[{ value: 'input', label: '요청하기 전 값' }, ...others.map(({ record }) => ({ value: record.id, label: `결과 ${record.n}` }))]} />
  if (layout) {
    const choices = <>
      <div className="view-seg" role="group" aria-label="재생할 쪽">
        <Button variant="segment" pressed={side === 'mine' && mine !== null} disabled={!mine} onClick={() => setSide('mine')}>결과 {attempt.record.n}</Button>
        <Button variant="segment" pressed={side === 'other' || !mine} onClick={() => setSide('other')}>비교할 것</Button>
      </div>
      {comparePicks}
      <span className="view-gap" />
      {sheetNote}
      {!conditions.combat && <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) sound.unlock(); setSoundOn(event.target.checked) }} />합성 타격음</label>}
      {!conditions.combat && <label className="fx-check"><input type="checkbox" checked={attachedOn} onChange={(event) => { if (event.target.checked) attachedAudio.unlock(); setAttachedOn(event.target.checked) }} />붙인 소리 듣기</label>}
    </>
    const diffBody = mine && other ? <div className="xp-diff" aria-label="바뀐 점"><b>비교할 것 → 결과 {attempt.record.n}</b>
      {diff.length ? <ul>{diff.map((line, index) => <li key={index}>{line}</li>)}</ul> : <span className="caption">달라진 값 없음</span>}</div> : <p className="caption">결과 없음</p>
    const under = (play: ReactNode, label: string): ReactNode => <section className="sk-under" aria-label="무대 아래">
      <div className="sk-under-bar"><div className="view-tabs" role="group" aria-label="무대 아래 탭">
        <button type="button" className="view-tab" aria-pressed={underTab === 'play'} onClick={() => setUnderTab('play')}>{label}</button>
        <button type="button" className="view-tab" aria-pressed={underTab === 'diff'} onClick={() => setUnderTab('diff')}>바뀐 점{mine && other ? ` ${diff.length}` : ''}</button>
      </div>{label === '타임라인' && <><span className="view-gap" /><span className="caption">폭 = 실제 시간 · 빗금 = 타격 정지</span></>}</div>
      <div className="sk-under-panels">
        <div className="sk-under-body" hidden={underTab !== 'play'}>{play}</div>
        <div className="sk-under-body" hidden={underTab !== 'diff'}>{diffBody}</div>
      </div>
    </section>
    // A combat scene (from 스킬·피격 실험): its replay hands out the same parts (V4).
    if (conditions.combat && bundle) return <CombatReplay gameId={gameId} bundle={bundle} scene={conditions.combat} item={item} attacker={aView} target={tView} map={views[conditions.combat.map ?? ''] ?? null}
      prop={views[conditions.combat.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets} control={control}
      layout={(parts) => layout({ view: <>{choices}{weaponLabel}{parts.view}</>, stage: <div key={stageKey} className="sk-stage-col combat-stage-col">{parts.stage}</div>, read: parts.read, under: under(parts.events, '사건') })} />
    // As on 자유 실험 (FX-Lab): the timeline's legend is in its tab bar, the sentence it replaces in "?".
    return layout({ view: choices, stage: <div key={stageKey} className="sk-stage-col sk-stage-app fx-lab-stage"><StageView playhead={playhead}
      cast={{ attacker: aMotion && bundle ? { title: aView?.displayName ?? bundle.skill.character, motion: aMotion, facesLeft: conditions.attackerFacesLeft, item, gameId, scale: aView?.gameScale } : null,
        target: tMotion ? { title: tView?.displayName ?? conditions.target.name, motion: tMotion, facesLeft: conditions.target.facesLeft, scale: tView?.gameScale } : null,
        waiting: missing, hitFrame: bundle?.skill.hitFrame ?? 0 }}
      show={{ scene: conditions.scene, seed: conditions.seed, profile: stagingToProfile(bundle?.skill.staging ?? input.bundle.skill.staging), play,
        seekKey: `${bundle?.skill.character}|${bundle?.skill.motion}|${bundle?.skill.hitFrame}`, showHitbox: true }}
      sound={{ on: soundOn, onSound: sound.play, attachedAudio, attachedOn }}
      extras={{ slot: null, onSwap: () => setSide((current) => current === 'mine' ? 'other' : 'mine'),
        tag: side === 'mine' && mine ? `결과 ${attempt.record.n}` : compare === 'input' ? '요청하기 전 값' : `비교: 결과 ${compare.slice(1)}`,
        control, under: (timeline) => under(timeline, '타임라인') }} /></div> })
  }
  return <section className="xp-review" aria-label="결과 재생">
    <div className="xp-compare">
      <div className="fx-seg" role="group" aria-label="재생할 쪽">
        <Button variant="segment" pressed={side === 'mine' && mine !== null} disabled={!mine} onClick={() => setSide('mine')}>결과 {attempt.record.n}</Button>
        <Button variant="segment" pressed={side === 'other' || !mine} onClick={() => setSide('other')}>비교할 것</Button>
      </div>
      {comparePicks}
      {!conditions.combat && <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) sound.unlock(); setSoundOn(event.target.checked) }} />합성 타격음</label>}
      {!conditions.combat && <label className="fx-check"><input type="checkbox" checked={attachedOn} onChange={(event) => { if (event.target.checked) attachedAudio.unlock(); setAttachedOn(event.target.checked) }} />붙인 소리 듣기</label>}
      {view.experiment.target.skill && <Button variant="text" onClick={() => onPlayAsset({ kind: 'skill', id: view.experiment.target.skill ?? '' })}>대상 스킬 열기</Button>}
    </div>
    {attempt.changedFiles.length > 0 && <p className="caption fx-problem" role="alert">결과가 쓰던 그림이 바뀜 · {attempt.changedFiles.join(', ')} · 다시 요청</p>}
    {!mine && <p className="caption">결과 없음 · 요청하기 전 값</p>}
    {sheetNote}
    {weaponLabel}
    {conditions.combat && bundle ? <CombatReplay gameId={gameId} bundle={bundle} scene={conditions.combat} item={item} attacker={aView} target={tView} map={views[conditions.combat.map ?? ''] ?? null} prop={views[conditions.combat.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets}
      control={{ gameId, experimentId: view.experiment.id, attemptId: attempt.record.id, show: side === 'mine' && mine ? 'result' : compare === 'input' ? 'input' : 'attempt', compareAttempt: side === 'mine' && mine ? null : compare === 'input' ? null : compare }} /> : <StageView playhead={playhead}
      cast={{ attacker: aMotion && bundle ? { title: aView?.displayName ?? bundle.skill.character, motion: aMotion, facesLeft: conditions.attackerFacesLeft, item, gameId, scale: aView?.gameScale } : null,
        target: tMotion ? { title: tView?.displayName ?? conditions.target.name, motion: tMotion, facesLeft: conditions.target.facesLeft, scale: tView?.gameScale } : null,
        waiting: missing, hitFrame: bundle?.skill.hitFrame ?? 0 }}
      show={{ scene: conditions.scene, seed: conditions.seed, profile: stagingToProfile(bundle?.skill.staging ?? input.bundle.skill.staging), play,
        seekKey: `${bundle?.skill.character}|${bundle?.skill.motion}|${bundle?.skill.hitFrame}`, showHitbox: true }}
      sound={{ on: soundOn, onSound: sound.play, attachedAudio, attachedOn }}
      extras={{ slot: null, onSwap: () => setSide((current) => current === 'mine' ? 'other' : 'mine'),
        tag: side === 'mine' && mine ? `결과 ${attempt.record.n}` : compare === 'input' ? '요청하기 전 값' : `비교: 결과 ${compare.slice(1)}`,
        control: { gameId, experimentId: view.experiment.id, attemptId: attempt.record.id, show: side === 'mine' && mine ? 'result' : compare === 'input' ? 'input' : 'attempt',
          compareAttempt: side === 'mine' && mine ? null : compare === 'input' ? null : compare } }} />}
    {mine && other && <div className="xp-diff" aria-label="바뀐 점"><b>비교할 것 → 결과 {attempt.record.n}</b>
      {diff.length ? <ul>{diff.map((line, index) => <li key={index}>{line}</li>)}</ul> : <span className="caption">달라진 값 없음</span>}</div>}
  </section>
}
