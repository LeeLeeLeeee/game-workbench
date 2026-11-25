import { useEffect, useMemo, useState } from 'react'
import type { CharacterView, PlayAssetList } from '../../shared/types'
import { DEFAULT_COMBAT, DEFAULT_SCENE, combatPlacementProblems, combatSceneProblems, type CombatScene, type CombatSettings, type CombatRunResult } from '../../shared/combat'
import { attackBoxes, skillEffectIds, withDelivery, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import type { ExperimentStart, PlayLocation } from './EffectsLab'
import { NumberInput } from './NumberInput'
import { Playhead } from './playback'
import { CombatReplay, propCollider } from './CombatReplay'
import './combat.css'
import { DEFAULT_ARENA, deliveryOf, type ArenaScene, type Delivery } from '../../shared/arena'
import { ArenaLab } from './ArenaLab'

/** Box fields in words (the labels showed width and height). */
const AXIS = { x: 'x', y: 'y', width: '폭', height: '높이' } as const

function NumberField({ label, value, onChange, min = 0, max = 3000 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return <label className="combat-field"><span>{label}</span><NumberInput label={label} value={value} min={min} max={max} onCommit={onChange} /></label>
}
export function CombatSettingsFields({ value: c, onChange, showReaction = true }: { value: CombatSettings; showReaction?: boolean; onChange: (value: CombatSettings) => void }) {
  const number = (key: keyof Pick<CombatSettings, 'dashDistance' | 'dashMs' | 'stunMs' | 'recoveryMs' | 'knockMs' | 'flashStrength'>, label: string, max = 3000, min = 0) => <NumberField key={key} label={label} value={c[key]} min={min} max={max} onChange={(n) => onChange({ ...c, [key]: n })} />
  return <div className="combat-fields">
    {number('dashDistance', '돌진 거리 (px)', 256)}{number('dashMs', '돌진 시간 (ms)', 2000, 1)}
    {number('stunMs', '피격 경직 (ms)')}{number('recoveryMs', '공격 회복 (ms)')}{number('knockMs', '밀림 시간 (ms)', 2000, 1)}
    <label>정지 대상<select className="input" value={c.hitstopTarget} onChange={(e) => onChange({ ...c, hitstopTarget: e.target.value as CombatSettings['hitstopTarget'] })}><option value="both">양쪽</option><option value="attacker">공격자</option><option value="target">피격자</option></select></label>
    <label>밀림 방향<select className="input" value={c.knockDirection} onChange={(e) => onChange({ ...c, knockDirection: e.target.value as CombatSettings['knockDirection'] })}><option value="away">공격에서 멀어짐</option><option value="toward">공격 쪽으로</option></select></label>
    <label>감속<select className="input" value={c.knockEase} onChange={(e) => onChange({ ...c, knockEase: e.target.value as CombatSettings['knockEase'] })}><option value="out">점점 느리게</option><option value="linear">일정 속도</option></select></label>
    {showReaction && <label>피격 종류<select className="input" value={c.reaction} onChange={(e) => onChange({ ...c, reaction: e.target.value as CombatSettings['reaction'] })}><option value="light">가벼운 피격</option><option value="heavy">강한 피격</option><option value="down">넘어짐</option></select></label>}
    <label>번쩍임 색<input aria-label="번쩍임 색" type="color" value={c.flashColor} onChange={(e) => onChange({ ...c, flashColor: e.target.value })} /></label>
    {number('flashStrength', '번쩍임 강도 (%)', 100)}
  </div>
}

export function CombatLab({ gameId, playLocation, onPlayAsset, onExperiment }: { gameId: string; playLocation: PlayLocation | null; onPlayAsset: (value: PlayLocation) => void; onExperiment: (value: ExperimentStart) => void }) {
  const [assets, setAssets] = useState<Record<string, CharacterView>>({})
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [skill, setSkill] = useState<SkillFile | null>(null)
  const [targetName, setTargetName] = useState('')
  const [scene, setScene] = useState<CombatScene>({ ...DEFAULT_SCENE, targetX: 120 })
  const [playhead] = useState(() => new Playhead())
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState(false)
  const [report, setReport] = useState<Extract<CombatRunResult, { ok: true }> | null>(null)
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.listCharacters(gameId), window.wb.listPlayAssets(gameId)]).then(async ([list, playList]) => {
      const results = await Promise.allSettled(list.characters.map((row) => window.wb.getCharacter(gameId, row.name)))
      if (!alive) return
      const views = results.flatMap((r) => r.status === 'fulfilled' && r.value ? [r.value] : [])
      setAssets(Object.fromEntries(views.map((v) => [v.name, v])))
      setPlays(playList)
      const selected = playList.skills.find((s) => s.id === (playLocation?.kind === 'skill' ? playLocation.id : '')) ?? playList.skills.find((s) => s.skill?.character === 'knight') ?? playList.skills.find((s) => s.skill)
      if (selected?.skill) setSkill({ ...selected.skill, combat: selected.skill.combat ?? { ...DEFAULT_COMBAT } })
      const targets = views.filter((v) => (v.kind ?? 'character') === 'character')
      setTargetName(targets.find((v) => v.name === 'slime_lava')?.name ?? targets.find((v) => v.name !== selected?.skill?.character)?.name ?? targets[0]?.name ?? '')
      const failed = results.filter((r) => r.status === 'rejected').length
      if (failed) setMessage(`등록 에셋 ${failed}개를 읽지 못했습니다. 해당 에셋을 다시 확인하세요.`)
    }).catch((e: unknown) => { if (alive) setMessage(errorText(e)) })
    return () => { alive = false }
  }, [gameId, playLocation?.kind, playLocation?.id])
  const sheets = useMemo(() => new Map(plays?.effects.flatMap((e) => e.sheetImage ? [[e.id, e.sheetImage] as const] : []) ?? []), [plays])
  const bundle: PlayBundle | null = useMemo(() => skill ? { skill, effects: plays?.effects.flatMap((e) => e.effect && skillEffectIds(skill).includes(e.id) ? [e.effect] : []) ?? [] } : null, [skill, plays])
  const characters = Object.values(assets).filter((v) => (v.kind ?? 'character') === 'character')
  const target = assets[targetName] ?? null
  const patchScene = (patch: Partial<CombatScene>): void => { playhead.seek(0); setReport(null); setScene((s) => ({ ...s, ...patch })) }
  const patchSkill = (patch: Partial<SkillFile>): void => { playhead.seek(0); setReport(null); setSkill((s) => s ? { ...s, ...patch } : null) }
  const inspectGodot = async (): Promise<void> => {
    if (!bundle || !target || !skill || running) return
    const motion = assets[skill.character]?.motions.find((m) => m.name === skill.motion)
    if (!motion) return
    setRunning(true); setMessage('')
    try {
      const result = await window.wb.gymCombatRun(gameId, { bundle, scene, target: targetName })
      if (!result.ok) { setMessage(result.message); return }
      setReport(result)
    } catch (e) { setMessage(errorText(e)) } finally { setRunning(false) }
  }
  if (!plays) return <section className="combat-lab"><p role="status">{message || <><Spinner />등록 에셋을 불러오는 중…</>}</p></section>
  if (!skill || !bundle) return <section className="combat-lab"><h2>먼저 스킬을 만드세요</h2><p>‘스킬·이펙트’ → ‘새 스킬’에서 캐릭터와 동작을 골라 만든 뒤 다시 오세요.</p></section>
  const c = skill.combat ?? DEFAULT_COMBAT
  const motion = assets[skill.character]?.motions.find((m) => m.name === skill.motion)
  const selectedDelivery = deliveryOf(skill)
  const firstBox = attackBoxes(skill)[0]
  const setActiveWindow = (activeStart: number, activeEnd: number): void => {
    const clamp = (frame: number): number => Math.max(activeStart, Math.min(activeEnd, frame))
    patchSkill({ activeStart, activeEnd, hitFrame: clamp(skill.hitFrame),
      ...(skill.version === 2 && { hitboxes: attackBoxes(skill).map((box) => ({ ...box, from: clamp(box.from), to: clamp(box.to) })) }) })
  }
  const frameMax = Math.max(0, (motion?.sheet.frameCount ?? 1) - 1)
  const problems = [...combatSceneProblems(scene), ...(scene.arena ? [] : combatPlacementProblems(scene, propCollider(scene, assets[scene.prop ?? ''] ?? null)))]
  const chooseSkill = (id: string): void => { const s = plays.skills.find((row) => row.id === id)?.skill; if (s) { setSkill({ ...s, combat: s.combat ?? { ...DEFAULT_COMBAT } }); playhead.seek(0) } }
  return <section className="combat-lab" aria-label="스킬·피격 실험">
    <div className="combat-head"><div><h2 className="h-section">{scene.arena ? '맵 전투 장면' : '한 번 맞히기 장면'}</h2><p className="caption">여기서 바꾼 값은 저장되지 않습니다. 남기려면 ‘실험으로 남기기’를 누르세요. 스킬 화면이 열리면 에이전트에게 맡기고, 제안과 비교해 확정합니다.</p></div>
      <Button disabled={problems.length > 0 || !target} onClick={() => onExperiment({ name: `${skill.name} · 피격`, kind: 'staging', targetLabel: skill.name,
        staging: { bundle, conditions: { target: { name: targetName, motion: target?.motions.find((m) => m.name === 'idle')?.name ?? target?.motions[0]?.name ?? '', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 42, combat: scene } }, importedFrom: null })}>실험으로 남기기</Button></div>
    <div className="combat-mode"><Button pressed={!scene.arena} onClick={() => patchScene({ arena: undefined })}>한 번 맞히기</Button><Button pressed={!!scene.arena} onClick={() => { patchScene({ arena: structuredClone(DEFAULT_ARENA), map: scene.map ?? Object.values(assets).find((v) => v.kind === 'map')?.name ?? null }) }}>맵 전투</Button></div>
    {scene.arena ? <ArenaLab gameId={gameId} bundle={bundle} scene={scene as CombatScene & { arena: ArenaScene }} assets={assets} plays={plays} targetName={targetName} setTarget={setTargetName} patchScene={patchScene} patchSkill={patchSkill} chooseSkill={chooseSkill} sheets={sheets} playhead={playhead} /> : <div className="combat-layout"><aside className="combat-panel">
      <h3>스킬과 장면</h3>
      <label>스킬<select className="input" aria-label="판정 스킬" value={skill.id} onChange={(e) => { const s = plays.skills.find((item) => item.id === e.target.value)?.skill; if (s) { setSkill({ ...s, combat: s.combat ?? { ...DEFAULT_COMBAT } }); playhead.seek(0); setReport(null) } }}>{plays.skills.filter((s) => s.skill).map((s) => <option key={s.id} value={s.id}>{s.skill?.name}</option>)}</select></label>
      <label>공격 방식<select className="input" value={selectedDelivery?.kind ?? ''} onChange={(e) => patchSkill(withDelivery(skill, e.target.value as Delivery['kind']))}><option value="" disabled>미정</option><option value="melee">근접</option><option value="dash">돌진</option><option value="projectile">투사체</option><option value="area">범위</option></select></label>
      <Button variant="text" onClick={() => onPlayAsset({ kind: 'skill', id: skill.id })}>원본 스킬 편집</Button>
      <label>피격자<select className="input" aria-label="판정 피격자" value={targetName} onChange={(e) => { setTargetName(e.target.value); patchScene({ reactions: { ...DEFAULT_SCENE.reactions } }) }}>{characters.map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>등록 맵<select className="input" aria-label="등록 맵" value={scene.map ?? ''} onChange={(e) => patchScene({ map: e.target.value || null })}><option value="">기본 통로</option>{Object.values(assets).filter((v) => v.kind === 'map').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <label>충돌 프롭<select className="input" aria-label="충돌 프롭" value={scene.prop ?? ''} onChange={(e) => patchScene({ prop: e.target.value || null })}><option value="">없음</option>{Object.values(assets).filter((v) => v.kind === 'prop').map((v) => <option key={v.name} value={v.name}>{v.displayName ?? v.name}</option>)}</select></label>
      <div className="combat-fields">{(['attackerX', 'targetX', 'wallX', 'propX'] as const).map((key, i) => (key !== 'propX' || scene.prop) && <NumberField key={key} label={['공격자 위치 (px)', '피격자 위치 (px)', '벽 위치 (px)', '프롭 위치 (px)'][i]} value={scene[key]} min={8} max={312} onChange={(n) => patchScene({ [key]: n })} />)}
      <NumberField label="피격자 HP" value={scene.targetHp} min={1} max={9999} onChange={(n) => patchScene({ targetHp: n })} /><NumberField label="밀림 저항 (%)" value={scene.resistance} max={100} onChange={(n) => patchScene({ resistance: n })} /></div>
      <h3>피격 영역 (px · 발밑 가운데 기준)</h3><div className="combat-fields">{(['x', 'y', 'width', 'height'] as const).map((key) => <NumberField key={key} label={`피격 영역 ${AXIS[key]}`} value={scene.hurtbox[key]} min={key === 'x' || key === 'y' ? -256 : 1} max={256} onChange={(n) => patchScene({ hurtbox: { ...scene.hurtbox, [key]: n } })} />)}</div>
      <h3>맞았을 때 재생할 동작</h3>{([c.reaction, 'death'] as const).map((key) => <label key={key}>{key === 'death' ? '사망' : '피격'}<select className="input" aria-label={`${key === 'death' ? '사망' : '피격'} 동작`} value={scene.reactions[key] ?? ''} onChange={(e) => patchScene({ reactions: { ...scene.reactions, [key]: e.target.value || null } })}><option value="">미연결 · 원래 그림 유지</option>{target?.motions.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}</select></label>)}
    </aside>
    <div className="combat-center">{problems.length ? <p role="alert">{problems.join(' · ')}</p> : <CombatReplay gameId={gameId} bundle={bundle} scene={scene} attacker={assets[skill.character] ?? null} target={target} map={assets[scene.map ?? ''] ?? null} prop={assets[scene.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets} />}
      <div className="combat-panel"><h3>실제 Godot 물리 확인</h3><p className="caption">검사용 Godot 장면에서 내 스킬의 기대값과 공통 프로브 여섯 건을 확인합니다.</p><Button disabled={running || !target || problems.length > 0} icon={running ? <Spinner /> : undefined} onClick={() => void inspectGodot()}>{running ? 'Godot 실행 중…' : 'Godot에서 판정 검사'}</Button>
      {report && <div role="status"><b>{report.passed ? 'Godot 검사 통과' : '실패 항목 확인 필요'}</b>{report.checks.map((check) => <p className="caption" key={check.name}>{check.passed ? '✓' : '×'} {check.scope === 'common' ? '공통 · ' : check.scope === 'skill' ? '내 스킬 · ' : ''}{check.name} · {check.detail}</p>)}<Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, report.dir)}>검사 파일 보기</Button></div>}</div>
      {message && <p role="alert">{message}</p>}
    </div>
    <aside className="combat-panel"><h3>이동과 피격</h3><CombatSettingsFields value={c} onChange={(combat) => patchSkill({ combat })} />
      <h3>발동 구간 · 프레임</h3><div className="combat-fields"><NumberField label="발동 시작 프레임" value={skill.activeStart + 1} min={1} max={frameMax + 1} onChange={(n) => setActiveWindow(n - 1, Math.max(n - 1, skill.activeEnd))} /><NumberField label="발동 끝 프레임" value={skill.activeEnd + 1} min={skill.activeStart + 1} max={frameMax + 1} onChange={(n) => setActiveWindow(skill.activeStart, n - 1)} /></div>
      {firstBox && <><h3>공격 영역 (px · 발밑 가운데 기준)</h3><div className="combat-fields">{(['x', 'y', 'width', 'height'] as const).map((key) => <NumberField key={key} label={`공격 영역 ${AXIS[key]}`} value={firstBox.box[key]} min={key === 'x' || key === 'y' ? -256 : 1} max={256} onChange={(n) => {
        const box = { ...firstBox.box, [key]: n }
        patchSkill({ hitbox: box, ...(skill.version === 2 && { hitboxes: [{ ...firstBox, box }, ...attackBoxes(skill).slice(1)] }) })
      }} />)}</div></>}
      <h3>피해·연출</h3><div className="combat-fields"><NumberField label="피해량" value={skill.damage} max={9999} onChange={(n) => patchSkill({ damage: n })} /><NumberField label="재사용 시간 (ms)" value={skill.cooldownMs} max={60000} onChange={(n) => patchSkill({ cooldownMs: n })} />{(['hitstop', 'flash', 'knockback'] as const).map((key, i) => <NumberField key={key} label={['타격 정지 (ms)', '번쩍임 시간 (ms)', '밀림 거리 (px)'][i]} value={skill.staging[key]} max={[200, 240, 40][i]} onChange={(n) => patchSkill({ staging: { ...skill.staging, [key]: n } })} />)}</div>
      <p className="caption">다음 시전은 재사용 대기와 동작 회복이 모두 끝나면 가능합니다.</p>
    </aside></div>}
  </section>
}
