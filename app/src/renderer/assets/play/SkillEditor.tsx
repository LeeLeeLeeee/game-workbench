import { useEffect, useMemo, useState } from 'react'
import type { CharacterRow, CharacterView, PlayAssetList, SkillEntry } from '../../../shared/types'
import {
  allowedAttach, AT_LABEL, ATTACH_LABEL, canonical, defaultAttach, parseSkill, skillIssues, STAGING_SPECS, STYLE_LABEL, WHEN_LABEL,
  type EffectAt, type EffectAttach, type EffectWhen, type SkillEffect, type SkillFile
} from '../../../shared/playAssets'
import { Button, Icon } from '../../ui'
import { useUnsaved } from '../../control/appControl'
import { stagingToProfile } from '../../gym/bundles'
import { defaultMotion } from '../../gym/effects'
import { NumberInput, Playhead, StageView, useHitSound, type StagePlay } from '../../gym/StageView'
import { StatusLine } from './EffectEditor'
import './play.css'

type Status = { kind: 'saved' } | { kind: 'dirty' } | { kind: 'error'; message: string } | { kind: 'done'; message: string }
const SCALES = [0.5, 1, 1.5, 2, 3]

function useCharacter(gameId: string, name: string): CharacterView | null | undefined {
  const [view, setView] = useState<{ name: string; view: CharacterView | null } | null>(null)
  useEffect(() => {
    if (!name) return
    let alive = true
    void window.wb.getCharacter(gameId, name).then((next) => { if (alive) setView({ name, view: next }) }, () => { if (alive) setView({ name, view: null }) })
    return () => { alive = false }
  }, [gameId, name])
  return view?.name === name ? view.view : undefined
}

export function SkillEditor({ gameId, entry, plays, characters, onClose, onOpenEffect, onGym, onDuplicated, onDeleted }: {
  gameId: string; entry: SkillEntry; plays: PlayAssetList; characters: CharacterRow[]; onClose: () => void
  onOpenEffect: (id: string) => void; onGym: (id: string) => void; onDuplicated: (id: string) => void; onDeleted: () => void
}) {
  const [draft, setDraft] = useState<SkillFile | null>(entry.skill)
  const [saved, setSaved] = useState(entry.skill ? canonical(entry.skill) : '')
  const [status, setStatus] = useState<Status>({ kind: 'saved' })
  const [targetName, setTargetName] = useState(characters.find((row) => row.name !== entry.skill?.character)?.name ?? characters[0]?.name ?? '')
  const [targetFacesLeft, setTargetFacesLeft] = useState(false)
  const [scene, setScene] = useState<'hit' | 'miss'>('hit')
  const [picked, setPicked] = useState(0)
  const [adding, setAdding] = useState('')
  const [soundOn, setSoundOn] = useState(false)
  const sound = useHitSound()
  const [playhead] = useState(() => new Playhead())
  const fileVersion = entry.skill ? canonical(entry.skill) : entry.problem ?? ''
  const dirty = draft !== null && canonical(draft) !== saved
  const external = dirty && fileVersion !== saved && entry.skill !== null
  useUnsaved(`skill:${entry.id}`, `스킬 ‘${draft?.name ?? entry.id}’ 저장 안 한 변경`, dirty, { gameId, tab: 'assets' })

  useEffect(() => {
    if (dirty || !entry.skill) return
    setDraft(entry.skill)
    setSaved(canonical(entry.skill))
  }, [fileVersion]) // reacts to the file only; unsaved edits are kept
  useEffect(() => { setStatus(dirty ? { kind: 'dirty' } : (current) => current.kind === 'done' ? current : { kind: 'saved' }) }, [dirty])

  const aView = useCharacter(gameId, draft?.character ?? '')
  const tView = useCharacter(gameId, targetName)
  const effects = useMemo(() => new Map(plays.effects.flatMap((item) => item.effect ? [[item.id, item.effect] as const] : [])), [plays])
  const sheets = useMemo(() => new Map(plays.effects.flatMap((item) => item.sheetImage ? [[item.id, item.sheetImage] as const] : [])), [plays])
  const aMotion = draft && aView ? aView.motions.find((m) => m.name === draft.motion) ?? null : null
  const tMotion = tView ? tView.motions.find((m) => m.name === defaultMotion({ name: tView.name, kind: 'character', motions: tView.motions.map((m) => ({ name: m.name, frameCount: m.sheet.frameCount })) }, 'target')) ?? null : null
  const play: StagePlay | null = useMemo(() => draft ? { skill: draft, effects, sheets } : null, [draft, effects, sheets])
  const profile = useMemo(() => stagingToProfile(draft?.staging ?? STAGING_DEFAULT), [draft?.staging])

  const leave = (): void => { if (!dirty || window.confirm('저장하지 않은 변경이 있습니다. 버리고 나갈까요?')) onClose() }
  const reload = (): void => { if (entry.skill) { setDraft(entry.skill); setSaved(canonical(entry.skill)) } }

  if (!draft) {
    return <main className="detail-col pa-page" aria-label="스킬 편집">
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={onClose}>에셋 목록</Button>
      <h1 className="h-section">{entry.id}</h1>
      <p role="alert" className="fx-problem">이 스킬 파일을 읽을 수 없습니다: {entry.problem}</p>
      <p className="caption">파일을 자동으로 고치거나 기본값으로 덮어쓰지 않습니다.</p>
      <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`)}>파일 위치 열기</Button>
    </main>
  }

  const frameCount = aMotion?.sheet.frameCount ?? null
  const parsed = parseSkill(draft)
  const issues = [...(parsed.ok ? [] : parsed.problems), ...skillIssues(draft, frameCount, effects),
    ...(aView === null ? [`캐릭터 ${draft.character}를 찾을 수 없습니다. 다른 캐릭터를 고르세요.`] : aView && !aMotion ? [`${draft.character}에 ${draft.motion} 동작이 없습니다.`] : [])]
  const set = (patch: Partial<SkillFile>): void => setDraft({ ...draft, ...patch })
  const setItem = (index: number, patch: Partial<SkillEffect>): void => set({ effects: draft.effects.map((item, i) => i === index ? { ...item, ...patch } : item) })
  const frameOptions = (count: number | null) => Array.from({ length: count ?? 1 }, (_, index) =>
    <option key={index} value={index}>애니 {index + 1}{aMotion?.frameIntents?.[index]?.intent ? ` · ${aMotion.frameIntents[index].intent}` : ''}</option>)
  const save = async (): Promise<void> => {
    if (issues.length) { setStatus({ kind: 'error', message: '아래 문제를 먼저 고치세요.' }); return }
    const result = await window.wb.saveSkill(gameId, draft)
    if (!result.ok) { setStatus({ kind: 'error', message: result.message }); return }
    setSaved(canonical(draft))
    setStatus({ kind: 'done', message: `저장했습니다 · ${entry.dir}/skill.json` })
  }
  const pickMotion = (character: string, view: CharacterView | null | undefined, motion: string): void => {
    const count = view?.motions.find((m) => m.name === motion)?.sheet.frameCount ?? 1
    const clamp = (value: number): number => Math.max(0, Math.min(count - 1, value))
    set({ character, motion, hitFrame: clamp(draft.hitFrame), activeStart: clamp(draft.activeStart), activeEnd: clamp(draft.activeEnd),
      effects: draft.effects.map((item) => ({ ...item, frame: clamp(item.frame) })) })
  }

  return <main className="detail-col pa-page" aria-label="스킬 편집">
    <div className="pa-head">
      <Button variant="text" icon={<Icon name="chevronLeft" />} onClick={leave}>에셋 목록</Button>
      <div className="pa-title"><div className="eyebrow">스킬 · <span className="mono">{draft.id}</span></div><h1 className="h-section">{draft.name}</h1></div>
      <StatusLine status={status} external={external} onReload={reload} />
      <div className="pa-actions">
        <Button variant="primary" disabled={!dirty} onClick={() => void save()}>저장</Button>
        <Button disabled={!dirty} onClick={reload}>되돌리기</Button>
        <Button onClick={() => void window.wb.createSkill(gameId, { ...draft, name: `${draft.name} 복사`.slice(0, 40) }).then((result) => result.ok ? onDuplicated(result.id) : setStatus({ kind: 'error', message: result.message }))}>복제</Button>
        <Button onClick={() => { if (!window.confirm(`스킬 “${draft.name}”을 지울까요? 참조한 이펙트는 지우지 않습니다.`)) return; void window.wb.deleteSkill(gameId, draft.id).then((result) => result.ok ? onDeleted() : setStatus({ kind: 'error', message: result.message })) }}>삭제</Button>
        <Button onClick={() => void window.wb.revealInFinder(gameId, `${entry.dir}/skill.json`)}>파일 위치</Button>
        <Button onClick={() => { if (dirty) setStatus({ kind: 'error', message: 'Gym은 저장된 파일을 읽습니다. 먼저 저장하세요.' }); else onGym(draft.id) }}>Gym에서 시험</Button>
      </div>
    </div>
    <div className="pa-grid">
      <aside className="pa-settings" aria-label="스킬 정의">
        <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="스킬 이름" maxLength={40} value={draft.name} onChange={(event) => set({ name: event.target.value })} /></label>
        <label className="xp-field"><span className="fx-lbl">설명</span><textarea className="input" rows={2} aria-label="스킬 설명" maxLength={300} value={draft.description} onChange={(event) => set({ description: event.target.value })} /></label>
        <label className="xp-field"><span className="fx-lbl">캐릭터</span><select className="input" aria-label="스킬 캐릭터" value={draft.character} onChange={(event) => pickMotion(event.target.value, null, draft.motion)}>
          {!characters.some((row) => row.name === draft.character) && <option value={draft.character}>{draft.character} (없음)</option>}
          {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
        <label className="xp-field"><span className="fx-lbl">동작</span><select className="input" aria-label="스킬 동작" value={draft.motion} disabled={!aView} onChange={(event) => pickMotion(draft.character, aView, event.target.value)}>
          {aView && !aMotion && <option value={draft.motion}>{draft.motion} (없음)</option>}
          {aView?.motions.map((m) => <option key={m.name} value={m.name}>{m.name} · {m.sheet.frameCount}프레임</option>)}</select></label>
        <div className="pa-phases">
          <label className="xp-field"><span className="fx-lbl">발동 시작</span><select className="input" aria-label="발동 시작" value={draft.activeStart} onChange={(event) => set({ activeStart: Number(event.target.value) })}>{frameOptions(frameCount)}</select></label>
          <label className="xp-field"><span className="fx-lbl">맞는 프레임</span><select className="input" aria-label="스킬 맞는 프레임" value={draft.hitFrame} onChange={(event) => set({ hitFrame: Number(event.target.value) })}>{frameOptions(frameCount)}</select></label>
          <label className="xp-field"><span className="fx-lbl">발동 끝</span><select className="input" aria-label="발동 끝" value={draft.activeEnd} onChange={(event) => set({ activeEnd: Number(event.target.value) })}>{frameOptions(frameCount)}</select></label>
        </div>
        <p className="caption">애니 1부터 셉니다(파일에는 0부터). 발동 앞은 준비, 뒤는 회복입니다. 시간은 동작의 프레임별 시간을 그대로 씁니다.</p>
        <fieldset className="pa-box"><legend className="fx-lbl">타격 영역 (px · 발밑 가운데 기준, +x 앞, +y 아래)</legend>
          <div className="pa-quad">
            {(['x', 'y', 'width', 'height'] as const).map((key) => <label key={key} className="xp-field"><span className="fx-lbl">{key === 'x' ? 'x' : key === 'y' ? 'y' : key === 'width' ? '폭' : '높이'}</span>
              <NumberInput value={draft.hitbox[key]} min={key === 'width' || key === 'height' ? 1 : -256} max={256} label={`타격 영역 ${key}`} onCommit={(value) => set({ hitbox: { ...draft.hitbox, [key]: value } })} /></label>)}
          </div></fieldset>
        <div className="pa-trio">
          <label className="xp-field"><span className="fx-lbl">피해량</span><NumberInput value={draft.damage} min={0} max={9999} label="피해량" onCommit={(value) => set({ damage: value })} /></label>
          <label className="xp-field"><span className="fx-lbl">쿨다운 (ms)</span><NumberInput value={draft.cooldownMs} min={0} max={60000} label="쿨다운 (ms)" onCommit={(value) => set({ cooldownMs: value })} /></label>
        </div>
        <p className="caption">피해량·쿨다운·타격 영역은 저장된 정의입니다. 이 앱은 Godot 피해·충돌을 실행하지 않습니다.</p>
        {issues.length > 0 && <ul className="pa-problems" role="alert">{issues.map((item) => <li key={item}>{item}</li>)}</ul>}
      </aside>

      <section className="pa-center" aria-label="스킬 미리보기">
        <div className="pa-row">
          <label className="xp-field pa-inline"><span className="fx-lbl">미리보기 피격자</span><select className="input" aria-label="미리보기 피격자" value={targetName} onChange={(event) => setTargetName(event.target.value)}>
            {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
          <label className="fx-check"><input type="checkbox" checked={targetFacesLeft} onChange={(event) => setTargetFacesLeft(event.target.checked)} />원본이 왼쪽을 봄</label>
          <div className="fx-seg" role="group" aria-label="장면"><button type="button" className="btn btn-segment" aria-pressed={scene === 'hit'} onClick={() => setScene('hit')}>맞음</button><button type="button" className="btn btn-segment" aria-pressed={scene === 'miss'} onClick={() => setScene('miss')}>빗나감</button></div>
          <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) sound.unlock(); setSoundOn(event.target.checked) }} />합성 타격음</label>
        </div>
        <StageView playhead={playhead} attacker={aMotion ? { title: aView?.displayName ?? draft.character, motion: aMotion, facesLeft: false } : null}
          target={tMotion ? { title: tView?.displayName ?? targetName, motion: tMotion, facesLeft: targetFacesLeft } : null}
          waiting={aView === null ? `${draft.character}를 찾을 수 없습니다.` : aView && !aMotion ? `${draft.motion} 동작이 없습니다.` : null}
          hitFrame={Math.min(draft.hitFrame, (frameCount ?? 1) - 1)} scene={scene} seed={4172} profile={profile} play={play} slot={null}
          soundOn={soundOn} onSound={sound.play} seekKey={`${draft.character}|${draft.motion}|${draft.hitFrame}`} showHitbox />
      </section>

      <aside className="pa-side" aria-label="이펙트와 연출">
        <section className="fx-panel" aria-label="이펙트 참조">
          <div className="fx-panel-head"><h2 className="h-card">이펙트 {draft.effects.length}</h2></div>
          <div className="pa-row"><select className="input" aria-label="추가할 이펙트" value={adding} onChange={(event) => setAdding(event.target.value)}>
            <option value="">이펙트 고르기</option>{plays.effects.filter((item) => item.effect).map((item) => <option key={item.id} value={item.id}>{item.effect?.name} · {item.effect ? STYLE_LABEL[item.effect.style] : ''}</option>)}</select>
            <Button disabled={!adding} onClick={() => {
              const effect = effects.get(adding)
              if (!effect) return
              const trail = effect.style === 'trail'
              set({ effects: [...draft.effects, { effect: adding, at: trail ? 'start' : 'hit', frame: draft.hitFrame, when: trail ? 'always' : 'hit', attach: defaultAttach(effect.style), offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
              setPicked(draft.effects.length)
              setAdding('')
            }}>참조 추가</Button></div>
          <p className="caption">정의를 복사하지 않고 ID로 참조합니다. 아래 값은 이 스킬 안의 배치 보정이며 이펙트 원본은 바뀌지 않습니다.</p>
          <ol className="pa-refs">{draft.effects.map((item, index) => {
            const effect = effects.get(item.effect)
            const open = picked === index
            return <li key={index} className={`pa-ref${open ? ' open' : ''}`}>
              <button type="button" className="pa-ref-head" aria-expanded={open} onClick={() => setPicked(open ? -1 : index)}>
                <b>{effect?.name ?? `없는 이펙트 ${item.effect}`}</b><span className="caption">{AT_LABEL[item.at]}{item.at === 'frame' ? ` ${item.frame + 1}` : ''} · {WHEN_LABEL[item.when]} · {ATTACH_LABEL[item.attach]}</span></button>
              {open && <div className="pa-ref-body">
                {!effect && <p className="caption fx-problem">이 ID의 이펙트 파일이 없습니다. 다른 이펙트로 바꾸거나 이 항목을 지우세요.</p>}
                <label className="xp-field"><span className="fx-lbl">이펙트</span><select className="input" aria-label={`항목 ${index + 1} 이펙트`} value={item.effect} onChange={(event) => setItem(index, { effect: event.target.value })}>
                  {!effect && <option value={item.effect}>{item.effect} (없음)</option>}
                  {plays.effects.filter((e) => e.effect).map((e) => <option key={e.id} value={e.id}>{e.effect?.name}</option>)}</select></label>
                <div className="pa-quad">
                  <label className="xp-field"><span className="fx-lbl">시점</span><select className="input" aria-label={`항목 ${index + 1} 시점`} value={item.at} onChange={(event) => setItem(index, { at: event.target.value as EffectAt })}>
                    {(['start', 'frame', 'hit'] as const).map((value) => <option key={value} value={value}>{AT_LABEL[value]}</option>)}</select></label>
                  {item.at === 'frame' && <label className="xp-field"><span className="fx-lbl">프레임</span><select className="input" aria-label={`항목 ${index + 1} 프레임`} value={item.frame} onChange={(event) => setItem(index, { frame: Number(event.target.value) })}>{frameOptions(frameCount)}</select></label>}
                  <label className="xp-field"><span className="fx-lbl">조건</span><select className="input" aria-label={`항목 ${index + 1} 조건`} value={item.when} onChange={(event) => setItem(index, { when: event.target.value as EffectWhen })}>
                    {(['always', 'hit'] as const).map((value) => <option key={value} value={value}>{WHEN_LABEL[value]}</option>)}</select></label>
                </div>
                <label className="xp-field"><span className="fx-lbl">붙는 위치</span><select className="input" aria-label={`항목 ${index + 1} 위치`} value={item.attach} onChange={(event) => setItem(index, { attach: event.target.value as EffectAttach })}>
                  {(['attacker', 'target', 'contact', 'ground'] as const).map((value) => <option key={value} value={value} disabled={effect ? !allowedAttach(effect.style).includes(value) : false}>{ATTACH_LABEL[value]}{effect && !allowedAttach(effect.style).includes(value) ? ' (이 종류는 안 됨)' : ''}</option>)}</select></label>
                <div className="pa-quad">
                  <label className="xp-field"><span className="fx-lbl">오프셋 x</span><NumberInput value={item.offsetX} min={-128} max={128} label={`항목 ${index + 1} 오프셋 x`} onCommit={(value) => setItem(index, { offsetX: value })} /></label>
                  <label className="xp-field"><span className="fx-lbl">오프셋 y</span><NumberInput value={item.offsetY} min={-128} max={128} label={`항목 ${index + 1} 오프셋 y`} onCommit={(value) => setItem(index, { offsetY: value })} /></label>
                  <label className="xp-field"><span className="fx-lbl">크기</span><select className="input" aria-label={`항목 ${index + 1} 크기`} value={item.scale} onChange={(event) => setItem(index, { scale: Number(event.target.value) })}>{SCALES.map((value) => <option key={value} value={value}>{value}×</option>)}</select></label>
                  <label className="fx-check pa-flip"><input type="checkbox" checked={item.flip} onChange={(event) => setItem(index, { flip: event.target.checked })} />좌우 반전</label>
                </div>
                <div className="pa-row">{effect && <Button variant="text" onClick={() => onOpenEffect(item.effect)}>이펙트 원본 편집</Button>}
                  <Button variant="text" onClick={() => { set({ effects: draft.effects.filter((_, i) => i !== index) }); setPicked(-1) }}>이 항목 빼기</Button></div>
              </div>}
            </li>
          })}</ol>
        </section>
        <section className="fx-panel" aria-label="스킬 연출">
          <h2 className="h-card">연출</h2>
          {STAGING_SPECS.map((spec) => <div key={spec.key} className="fx-prm">
            <label className="fx-prm-lbl" htmlFor={`sk-${spec.key}`}>{spec.label}</label>
            <input id={`sk-${spec.key}`} type="range" min={spec.min} max={spec.max} step={spec.step} value={draft.staging[spec.key]} onChange={(event) => set({ staging: { ...draft.staging, [spec.key]: Number(event.target.value) } })} />
            <span className="fx-prm-val"><NumberInput value={draft.staging[spec.key]} min={spec.min} max={spec.max} label={`${spec.label} 값 (${spec.unit})`} onCommit={(value) => set({ staging: { ...draft.staging, [spec.key]: value } })} /><span className="fx-unit">{spec.unit}</span></span>
          </div>)}
          <p className="caption">타격 정지·번쩍임·밀림은 피격자, 흔들림·화면 번쩍임은 화면 전체입니다. 타격음은 합성 임시음이며 기본은 꺼짐입니다.</p>
        </section>
      </aside>
    </div>
  </main>
}

const STAGING_DEFAULT = { hitstop: 0, flash: 0, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 }
