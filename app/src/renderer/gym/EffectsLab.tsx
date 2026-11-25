import { isCharacter } from '../../shared/maker/kinds'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CharacterRow, CharacterView, MotionView, NewExperiment, PlayAssetList } from '../../shared/types'
import type { PlayBundle, SkillStaging } from '../../shared/playAssets'
import type { AssetLocation } from '../assets/AssetsTab'
import { errorText } from '../input'
import { useUnsaved } from '../control/appControl'
import { Button, Icon, Keycap, Spinner } from '../ui'
import {
  GROUPS, PARAMS, PRESETS, chooseActors, defaultHitFrame, defaultMotion, differingParams, formatValue, profileSummary, readLab,
  type ActorCandidate, type ActorPick, type EffectProfile, type GroupId, type LabState, type ParamSpec, type SavedExperiment, type Scene, type Slot
} from './effects'
import { freeBundle, profileToStaging, skillBundle, stagingToProfile, trialSkill } from './bundles'
import { NumberInput } from './NumberInput'
import { Playhead, useHitSound, usePlayhead } from './playback'
import { StageView, type StagePlay } from './StageView'
import './effects.css'

/** Assets inspected for the default pair; others load when picked. */
const CANDIDATES = 8
const DEFAULT_SEED = 4172
/** Values a skill stores; the fixed ring/dust/sparks/trail of the free lab do not apply to a skill. */
const STAGING_KEYS = new Set<string>(['hitstop', 'knockback', 'flash', 'shake', 'shakeMs', 'screenFlash', 'soundOffset', 'volume'])

export type PlayLocation = { kind: 'effect' | 'skill'; id: string }
/** A start for a new file-backed Gym experiment, built from what the lab shows now. */
export type ExperimentStart = Pick<NewExperiment, 'kind' | 'targetLabel' | 'staging' | 'importedFrom'> & { name: string }

const toCandidate = (kind: string, view: CharacterView): ActorCandidate => ({
  name: view.name, kind, motions: view.motions.map((m) => ({ name: m.name, frameCount: m.sheet.frameCount, frameIntents: m.frameIntents }))
})

function pickMotion(view: CharacterView | null, pick: ActorPick | null, role: 'attacker' | 'target'): MotionView | null {
  if (!view || !pick) return null
  const fallback = defaultMotion(toCandidate('', view), role)
  return view.motions.find((m) => m.name === pick.motion) ?? view.motions.find((m) => m.name === fallback) ?? null
}

const label = (rows: CharacterRow[], name: string): string => {
  const row = rows.find((item) => item.name === name)
  return row?.displayName ?? row?.name ?? name
}

interface SkillTrial { id: string; A: EffectProfile; B: EffectProfile; saved: string }

export function EffectsLab({ gameId, assetLocation, onAsset, playLocation, onPlayAsset, onExperiment }: {
  gameId: string; assetLocation: AssetLocation | null; onAsset: (location: AssetLocation) => void
  playLocation: PlayLocation | null; onPlayAsset: (location: PlayLocation) => void; onExperiment: (start: ExperimentStart) => void
}) {
  const labKey = `wb-effects-lab:${gameId}`
  const [initial] = useState(assetLocation)
  const [rows, setRows] = useState<CharacterRow[]>([])
  const [views, setViews] = useState<Record<string, CharacterView | null>>({})
  const [attacker, setAttacker] = useState<ActorPick | null>(null)
  const [target, setTarget] = useState<ActorPick | null>(null)
  const [hitChoice, setHitChoice] = useState<number | null>(assetLocation?.frame ?? null)
  const [scene, setScene] = useState<Scene>('hit')
  const [seed, setSeed] = useState(DEFAULT_SEED)
  const [lab, setLab] = useState<LabState>(() => readLab(localStorage.getItem(labKey), localStorage.getItem(`wb-effects:${gameId}`)))
  const [slot, setSlot] = useState<Slot>('B')
  const [alternate, setAlternate] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loadNonce, setLoadNonce] = useState(0)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [skillId, setSkillId] = useState<string | null>(playLocation?.kind === 'skill' ? playLocation.id : null)
  const [trialEffect, setTrialEffect] = useState<string | null>(playLocation?.kind === 'effect' ? playLocation.id : null)
  const [trial, setTrial] = useState<SkillTrial | null>(null)
  const sound = useHitSound()
  const [playhead] = useState(() => new Playhead())

  useEffect(() => {
    try {
      localStorage.setItem(labKey, JSON.stringify(lab))
    } catch {
      setNotice('연출 값을 이 앱에 저장하지 못했습니다.')
    }
  }, [labKey, lab])

  // Effect/skill assets; reloaded when their files change.
  useEffect(() => {
    let alive = true
    const load = (): void => { void window.wb.listPlayAssets(gameId).then((list) => { if (alive) setPlays(list) }, () => { if (alive) setPlays({ effects: [], skills: [] }) }) }
    load()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'effects') load() })
    return () => { alive = false; off() }
  }, [gameId])

  // Registered assets and the default pair. Results of an earlier game never land (alive flag).
  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      const list = await window.wb.listCharacters(gameId)
      if (!alive) return
      const all = list.characters.filter(isCharacter)
      const preferred = initial?.name ?? null
      const names = [...new Set([preferred, ...all.slice(0, CANDIDATES).map((row) => row.name)])]
        .filter((name): name is string => name !== null && all.some((row) => row.name === name))
      const fetched = await Promise.all(names.map((name) => window.wb.getCharacter(gameId, name).catch(() => null)))
      if (!alive) return
      const next: Record<string, CharacterView | null> = {}
      const candidates: ActorCandidate[] = []
      names.forEach((name, index) => {
        const view = fetched[index]
        next[name] = view
        const row = all.find((item) => item.name === name)
        if (view && row && view.motions.length) candidates.push(toCandidate(row.kind, view))
      })
      const pair = chooseActors(candidates, preferred)
      setRows(all)
      setViews(next)
      if (pair) {
        const a = candidates.find((item) => item.name === pair.attacker)
        const t = candidates.find((item) => item.name === pair.target)
        const keep = initial && initial.name === pair.attacker && a?.motions.some((m) => m.name === initial.motion)
        setAttacker({ name: pair.attacker, motion: keep && initial ? initial.motion : a ? defaultMotion(a, 'attacker') : '', facesLeft: false })
        setTarget({ name: pair.target, motion: t ? defaultMotion(t, 'target') : '', facesLeft: false })
        if (!keep) setHitChoice(null)
      }
      setLoaded(true)
    }
    load().catch((reason: unknown) => {
      if (!alive) return
      setError(errorText(reason))
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [gameId, initial])

  const effects = useMemo(() => new Map((plays?.effects ?? []).flatMap((entry) => entry.effect ? [[entry.id, entry.effect] as const] : [])), [plays])
  const sheets = useMemo(() => new Map((plays?.effects ?? []).flatMap((entry) => entry.sheetImage ? [[entry.id, entry.sheetImage] as const] : [])), [plays])
  const skillEntry = skillId ? plays?.skills.find((entry) => entry.id === skillId) ?? null : null
  const skill = skillEntry?.skill ?? null
  // A skill decides the attacker, its motion and the hit frame; the user's target stays.
  const actor: ActorPick | null = skill ? { name: skill.character, motion: skill.motion, facesLeft: attacker?.facesLeft ?? false } : attacker

  // Assets picked later (or named by a skill) are loaded on demand.
  const attackerName = actor?.name
  const targetName = target?.name
  useEffect(() => {
    const missing = [...new Set([attackerName, targetName])].filter((name): name is string => name !== undefined && !(name in views))
    if (missing.length === 0) return
    let alive = true
    void Promise.all(missing.map((name) => window.wb.getCharacter(gameId, name).catch(() => null))).then((list) => {
      if (!alive) return
      setViews((current) => ({ ...current, ...Object.fromEntries(missing.map((name, index) => [name, list[index]])) }))
    })
    return () => {
      alive = false
    }
  }, [gameId, attackerName, targetName, views])

  // A new skill or a changed skill file: the trial values start from the file unless the user has unsaved changes.
  const skillStaging = skill ? JSON.stringify(skill.staging) : ''
  useEffect(() => {
    if (!skill) { setTrial(null); return }
    setTrial((current) => {
      if (current && current.id === skill.id) {
        const dirty = JSON.stringify(profileToStaging(current.A)) !== current.saved || JSON.stringify(profileToStaging(current.B)) !== current.saved
        if (dirty || current.saved === skillStaging) return current
      }
      const profile = stagingToProfile(skill.staging)
      return { id: skill.id, A: profile, B: { ...profile }, saved: skillStaging }
    })
  }, [skill, skillStaging])

  const aView = actor ? views[actor.name] ?? null : null
  const tView = target ? views[target.name] ?? null : null
  const aMotion = skill ? aView?.motions.find((m) => m.name === skill.motion) ?? null : pickMotion(aView, actor, 'attacker')
  const tMotion = pickMotion(tView, target, 'target')
  const frameCount = aMotion?.sheet.frameCount ?? 1
  const hitFrame = skill ? Math.min(skill.hitFrame, frameCount - 1)
    : hitChoice === null ? defaultHitFrame(frameCount, aMotion?.frameIntents) : Math.max(0, Math.min(frameCount - 1, hitChoice))
  const inSkill = skill !== null && trial !== null && trial.id === skill.id
  const trialDirty = inSkill && trial !== null && (JSON.stringify(profileToStaging(trial.A)) !== trial.saved || JSON.stringify(profileToStaging(trial.B)) !== trial.saved)
  useUnsaved(`trial:${skill?.id ?? ''}`, `자유 실험의 스킬 ‘${skill?.name ?? ''}’ 시험 값(저장 안 함)`, trialDirty, { gameId, tab: 'skills', gymMode: 'effects' })
  const profile = inSkill ? trial[slot] : lab[slot]
  const trialEntry = !skill && trialEffect ? plays?.effects.find((entry) => entry.id === trialEffect) ?? null : null

  const play: StagePlay | null = useMemo(() => {
    if (skill) return { skill, effects, sheets }
    if (trialEntry?.effect && actor && aMotion) {
      return { skill: trialSkill(trialEntry.effect, actor.name, aMotion.name, frameCount, hitFrame, profileToStaging(lab[slot])), effects, sheets }
    }
    return null
  }, [skill, effects, sheets, trialEntry, actor, aMotion, frameCount, hitFrame, lab, slot])

  const setValue = (key: keyof EffectProfile, value: number | boolean): void => {
    if (inSkill) setTrial((current) => current ? { ...current, [slot]: { ...current[slot], [key]: value } } : current)
    else setLab((current) => ({ ...current, [slot]: { ...current[slot], [key]: value } }))
  }
  const applyProfile = (next: EffectProfile): void => {
    if (inSkill) setTrial((current) => current ? { ...current, [slot]: { ...stagingToProfile(profileToStaging(next)) } } : current)
    else setLab((current) => ({ ...current, [slot]: { ...next } }))
  }
  const copyOther = (): void => {
    const other = slot === 'A' ? 'B' : 'A'
    if (inSkill) setTrial((current) => current ? { ...current, [slot]: { ...current[other] } } : current)
    else setLab((current) => ({ ...current, [slot]: { ...current[other] } }))
  }
  const pickActor = (role: 'attacker' | 'target', next: ActorPick): void => {
    if (role === 'attacker') {
      setHitChoice(null)
      setAttacker(next)
    } else setTarget(next)
  }

  const save = (name: string, memo: string, pick: Slot): string | null => {
    const trimmed = name.trim()
    if (!trimmed) return '이름을 입력하세요.'
    if (lab.saved.some((item) => item.name === trimmed)) return '같은 이름의 실험이 있습니다. 다른 이름을 쓰세요.'
    if (!actor || !target || !aMotion || !tMotion) return '캐릭터를 불러온 뒤 저장할 수 있습니다.'
    setLab((current) => ({ ...current, saved: [{ name: trimmed, memo: memo.trim(), pick, A: { ...current.A }, B: { ...current.B }, scene, seed, hitFrame,
      attacker: { ...actor, motion: aMotion.name }, target: { ...target, motion: tMotion.name }, savedAt: new Date().toISOString() }, ...current.saved] }))
    setNotice(`“${trimmed}”을 이 앱에 저장했습니다. 게임 파일은 바뀌지 않았습니다.`)
    return null
  }
  const load = (name: string): void => {
    const item = lab.saved.find((entry) => entry.name === name)
    if (!item) return
    setSkillId(null)
    setTrialEffect(null)
    setLab((current) => ({ ...current, A: { ...item.A }, B: { ...item.B } }))
    setSlot(item.pick)
    setScene(item.scene)
    setSeed(item.seed)
    const exists = (pick: ActorPick): boolean => rows.some((row) => row.name === pick.name)
    const missing = [item.attacker, item.target].filter((pick) => !exists(pick)).map((pick) => pick.name)
    if (exists(item.attacker)) setAttacker({ ...item.attacker })
    if (exists(item.target)) setTarget({ ...item.target })
    setHitChoice(item.hitFrame)
    setLoadNonce((n) => n + 1)
    setNotice(missing.length ? `“${item.name}”의 연출 값을 불러왔습니다. ${missing.join(', ')} 에셋이 없어 지금 공격자·피격자를 그대로 둡니다.` : `“${item.name}”을 불러왔습니다.`)
  }
  const remove = (name: string): void => {
    setLab((current) => ({ ...current, saved: current.saved.filter((item) => item.name !== name) }))
    setNotice(`“${name}”을 목록에서 지웠습니다.`)
  }

  /** The current lab as an experiment start: the skill (with this side's staging) or the free values as a bundle. */
  const startBundle = (values: EffectProfile, name: string): PlayBundle | null => {
    if (!actor || !aMotion) return null
    if (skill) return skillBundle({ ...skill, staging: profileToStaging(values) }, effects)
    return freeBundle(values, actor.name, aMotion.name, frameCount, hitFrame, name, trialEntry?.effect ?? undefined)
  }
  const experimentFrom = (values: EffectProfile, name: string, importedFrom: ExperimentStart['importedFrom'], conditions?: SavedExperiment): void => {
    const bundle = conditions ? freeBundle(values, conditions.attacker.name, conditions.attacker.motion, Math.max(conditions.hitFrame + 1, frameCount), conditions.hitFrame, name) : startBundle(values, name)
    const goal = conditions?.target ?? (target && tMotion ? { ...target, motion: tMotion.name } : null)
    if (!bundle || !goal) { setNotice('캐릭터를 불러온 뒤 실험을 만들 수 있습니다.'); return }
    onExperiment({ name, kind: 'staging', targetLabel: skill ? `스킬 ${skill.name}` : `${bundle.skill.character} ${bundle.skill.motion}`, importedFrom,
      staging: { bundle, conditions: { target: goal, attackerFacesLeft: conditions?.attacker.facesLeft ?? actor?.facesLeft ?? false, scene: conditions?.scene ?? scene, seed: conditions?.seed ?? seed } } })
  }

  const saveSkillStaging = async (asNew: string | null): Promise<string> => {
    if (!skill || !trial) return '스킬을 고르세요.'
    const staging: SkillStaging = profileToStaging(trial[slot])
    if (skill.version === 1) return '스킬 편집에서 공격 방식을 골라 저장한 뒤 다시 시도하세요.'
    const result = asNew === null ? await window.wb.saveSkill(gameId, { ...skill, staging })
      : await window.wb.createSkill(gameId, { ...skill, name: asNew.trim() || `${skill.name} ${slot}`.slice(0, 40), staging })
    if (!result.ok) return `저장하지 못했습니다: ${result.message}`
    if (asNew === null) setTrial({ id: skill.id, A: trial.A, B: trial.B, saved: JSON.stringify(staging) })
    return asNew === null ? `${slot} 값을 스킬 “${skill.name}” 파일에 저장했습니다. 이펙트 에셋은 바뀌지 않았습니다.` : `새 스킬 ${result.id}로 저장했습니다.`
  }

  if (error) return <p role="alert" className="placeholder">{error}</p>
  if (!loaded) return <p role="status" className="placeholder"><Spinner />등록 에셋을 불러오는 중…</p>
  if (rows.length === 0) return <section className="effects-empty"><h2 className="h-section">먼저 캐릭터를 게임에 넣으세요</h2><p className="secondary">‘에셋’에서 캐릭터를 완성해 게임에 넣으면, 여기서 공격과 피격 연출을 함께 볼 수 있습니다.</p></section>

  const aTitle = actor ? label(rows, actor.name) : ''
  const tTitle = target ? label(rows, target.name) : ''
  const skillProblem = skillId && !skill ? (skillEntry?.problem ?? '스킬 파일이 없습니다.') : skill && !aMotion && actor && actor.name in views ? `스킬의 캐릭터·동작(${skill.character} ${skill.motion})을 찾을 수 없습니다.` : null
  const missingEffects = skillEntry?.missing ?? []
  const waiting = skillProblem ?? (aView === null && actor && actor.name in views ? `${aTitle}를 읽지 못했습니다.` : null)
  const validSkills = (plays?.skills ?? []).filter((entry) => entry.skill)

  return <section className="fx-lab" aria-label="연출 실험">
    <aside className="fx-setup" aria-label="공격자·피격자와 장면">
      <label className="fx-field"><span className="fx-lbl">스킬</span>
        <select aria-label="스킬" className="input" value={skillId ?? ''} onChange={(event) => { setSkillId(event.target.value || null); setTrialEffect(null); setLoadNonce((n) => n + 1) }}>
          <option value="">스킬 없이 시험</option>
          {validSkills.map((entry) => <option key={entry.id} value={entry.id}>{entry.skill?.name ?? entry.id}</option>)}
        </select></label>
      {skill && <p className="caption fx-skill-note">공격자·동작·맞는 프레임·이펙트는 스킬 파일에서 읽습니다. 조절 값은 저장 전까지 시험 값입니다.
        {' '}<Button variant="text" className="fx-asset-link" onClick={() => onPlayAsset({ kind: 'skill', id: skill.id })}>스킬 편집</Button></p>}
      {skillProblem && <p className="caption fx-problem" role="alert">{skillProblem}</p>}
      {missingEffects.length > 0 && <p className="caption fx-problem" role="alert">없는 이펙트: {missingEffects.join(', ')} — 스킬 편집에서 다시 고르거나 이펙트를 복구하세요.</p>}
      {!skill && <label className="fx-field"><span className="fx-lbl">이펙트 하나 시험</span>
        <select aria-label="시험할 이펙트" className="input" value={trialEffect ?? ''} onChange={(event) => setTrialEffect(event.target.value || null)}>
          <option value="">없음 (기본 고리·먼지·파편·잔상 사용)</option>
          {(plays?.effects ?? []).filter((entry) => entry.effect).map((entry) => <option key={entry.id} value={entry.id}>{entry.effect?.name ?? entry.id}</option>)}
        </select>
        {trialEntry && <span className="caption">기본 고리·먼지·파편·잔상 대신 이 이펙트만 재생합니다. <Button variant="text" className="fx-asset-link" onClick={() => onPlayAsset({ kind: 'effect', id: trialEntry.id })}>이펙트 편집</Button></span>}
      </label>}
      <div className="fx-field">
        <span className="fx-lbl" id="fx-scene-lbl">장면</span>
        <div className="fx-seg" role="group" aria-labelledby="fx-scene-lbl">
          <Button variant="segment" pressed={scene === 'hit'} onClick={() => setScene('hit')}>맞음</Button>
          <Button variant="segment" pressed={scene === 'miss'} onClick={() => setScene('miss')}>빗나감</Button>
        </div>
        <p className="caption">실제 충돌을 계산하지 않고, 맞았다고(또는 빗나갔다고) 치고 보여 줍니다. 빗나감은 닿기 전에 멈춥니다.</p>
      </div>
      {actor && !skill && <ActorFields role="attacker" title="공격자" rows={rows} pick={actor} view={aView} motion={aMotion} onPick={(next) => pickActor('attacker', next)}>
        {aMotion && <label className="fx-field"><span className="fx-lbl">맞는 프레임</span>
          <select aria-label="맞는 프레임" className="input" value={hitFrame} onChange={(event) => setHitChoice(Number(event.target.value))}>
            {Array.from({ length: frameCount }, (_, index) => <option key={index} value={index}>프레임 {index + 1}{aMotion.frameIntents?.[index]?.intent ? ` · ${aMotion.frameIntents[index].intent}` : ''}</option>)}
          </select></label>}
      </ActorFields>}
      {skill && <div className="fx-actor"><span className="fx-legend">공격자</span><span className="caption">{aTitle} · {skill.motion} · 맞는 프레임 {skill.hitFrame + 1} (스킬에서 정함)</span></div>}
      {target && <ActorFields role="target" title="피격자" rows={rows} pick={target} view={tView} motion={tMotion} onPick={(next) => pickActor('target', next)} />}
      <div className="fx-field">
        <label className="fx-lbl" htmlFor="fx-seed">시드</label>
        <div className="fx-seed">
          <NumberInput id="fx-seed" value={seed} min={0} max={99999} onCommit={setSeed} label="시드" />
          <Button onClick={() => setSeed((value) => (value * 48271 + 11) % 99991)}>다른 시드</Button>
        </div>
        <p className="caption">같은 시드면 파편·먼지 모양이 같습니다.</p>
      </div>
      {actor && aMotion && <AssetLink playhead={playhead} onOpen={(frame) => onAsset({ name: actor.name, motion: aMotion.name, frame })} />}
      <Button onClick={() => experimentFrom(profile, skill ? `${skill.name} 개선` : `${aTitle} 연출`, null)}>이 장면으로 에이전트와 다듬기</Button>
    </aside>

    <div className="fx-main">
      <StageView playhead={playhead}
        cast={{ attacker: actor && aMotion ? { title: aTitle, motion: aMotion, facesLeft: actor.facesLeft } : null,
          target: target && tMotion ? { title: tTitle, motion: tMotion, facesLeft: target.facesLeft } : null, waiting, hitFrame }}
        show={{ scene, seed, profile, play, seekKey: `${actor?.name}|${aMotion?.name}|${hitFrame}|${loadNonce}`, showHitbox: skill !== null }}
        sound={{ on: soundOn, onSound: sound.play }}
        extras={{ slot, alternate, onWrap: () => setSlot((current) => current === 'A' ? 'B' : 'A'), onSwap: () => setSlot((current) => current === 'A' ? 'B' : 'A'),
          keyHints: <p className="fx-keys caption"><Keycap>Space</Keycap> 재생·일시정지 <Keycap>←</Keycap><Keycap>→</Keycap> 프레임 <Keycap>Home</Keycap> 처음 <Keycap>X</Keycap> A/B 전환</p> }} />
    </div>

    <SidePanel singleEffect={Boolean(trialEntry?.effect)} lab={inSkill ? { version: 1, A: trial.A, B: trial.B, saved: lab.saved } : lab} slot={slot} alternate={alternate} soundOn={soundOn} soundProblem={sound.problem} notice={notice}
      context={{ scene, seed, hitFrame, attacker: actor && aMotion ? `${aTitle} ${aMotion.name}` : '', target: target && tMotion ? `${tTitle} ${tMotion.name}` : '' }}
      skill={inSkill && skill ? { name: skill.name, effects: skill.effects.map((item) => `${effects.get(item.effect)?.name ?? `없는 이펙트 ${item.effect}`}`),
        onEdit: () => onPlayAsset({ kind: 'skill', id: skill.id }), onSave: saveSkillStaging } : null}
      onSlot={setSlot} onAlternate={setAlternate} onValue={setValue} onProfile={applyProfile} onCopy={copyOther}
      onSound={(on) => { if (on) sound.unlock(); setSoundOn(on) }}
      onListen={() => { sound.unlock(); sound.play(profile.volume) }}
      onSave={save} onLoad={load} onRemove={remove}
      onImport={(item) => experimentFrom(item[item.pick], item.name, { local: item.name, savedAt: item.savedAt }, item)} />
  </section>
}

// ───────────────────────── Setup ─────────────────────────

function ActorFields({ role, title, rows, pick, view, motion, onPick, children }: {
  role: 'attacker' | 'target'; title: string; rows: CharacterRow[]; pick: ActorPick; view: CharacterView | null; motion: MotionView | null
  onPick: (next: ActorPick) => void; children?: ReactNode
}) {
  return <fieldset className="fx-actor">
    <legend className="fx-legend">{title}</legend>
    <label className="fx-field"><span className="fx-lbl">에셋</span>
      <select aria-label={`${title} 에셋`} className="input" value={pick.name} onChange={(event) => onPick({ name: event.target.value, motion: '', facesLeft: false })}>
        {rows.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}
      </select></label>
    <label className="fx-field"><span className="fx-lbl">동작{role === 'target' ? ' (서 있기 우선)' : ''}</span>
      <select aria-label={`${title} 동작`} className="input" value={motion?.name ?? ''} disabled={!view} onChange={(event) => onPick({ ...pick, motion: event.target.value })}>
        {!view && <option value="">불러오는 중…</option>}
        {view?.motions.map((item) => <option key={item.name} value={item.name}>{item.name} · {item.sheet.frameCount}프레임</option>)}
      </select></label>
    {children}
    <label className="fx-check"><input type="checkbox" checked={pick.facesLeft} onChange={(event) => onPick({ ...pick, facesLeft: event.target.checked })} />원본 그림이 왼쪽을 봄</label>
  </fieldset>
}

/** Opens the attacker frame shown now on the asset page. */
function AssetLink({ playhead, onOpen }: { playhead: Playhead; onOpen: (frame: number) => void }) {
  usePlayhead(playhead)
  return <Button variant="text" className="fx-asset-link" icon={<Icon name="external" size={14} />} onClick={() => onOpen(playhead.frame)}>이 프레임을 에셋에서 보기</Button>
}

// ───────────────────────── Side panel ─────────────────────────

function ParamRow({ spec, profile, other, slot, onValue }: {
  spec: ParamSpec; profile: EffectProfile; other: EffectProfile; slot: Slot; onValue: (key: keyof EffectProfile, value: number | boolean) => void
}) {
  const id = `fx-p-${spec.key}`
  const toggle = spec.toggle
  const enabled = toggle ? profile[toggle] : true
  const differs = profile[spec.key] !== other[spec.key] || (toggle !== undefined && profile[toggle] !== other[toggle])
  return <div className="fx-prm">
    {toggle
      ? <label className="fx-prm-lbl fx-check"><input type="checkbox" checked={enabled} onChange={(event) => onValue(toggle, event.target.checked)} aria-label={`${spec.label} 켜기`} />
        {differs && <span className="fx-dd" title="A와 B가 다릅니다" aria-hidden="true" />}{spec.label}</label>
      : <label className="fx-prm-lbl" htmlFor={id}>{differs && <span className="fx-dd" title="A와 B가 다릅니다" aria-hidden="true" />}{spec.label}</label>}
    <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={profile[spec.key]} disabled={!enabled}
      aria-label={spec.toggle ? `${spec.label} 강도` : undefined} aria-valuetext={`${slot} ${formatValue(spec, profile[spec.key])}`}
      onChange={(event) => onValue(spec.key, Number(event.target.value))} />
    <span className="fx-prm-val"><NumberInput value={profile[spec.key]} min={spec.min} max={spec.max} disabled={!enabled}
      label={`${spec.label} 값 (${spec.unit})`} onCommit={(value) => onValue(spec.key, value)} /><span className="fx-unit">{spec.unit}</span></span>
  </div>
}

interface SkillPanel { name: string; effects: string[]; onEdit: () => void; onSave: (asNew: string | null) => Promise<string> }

interface SideProps {
  singleEffect: boolean
  lab: LabState
  slot: Slot
  alternate: boolean
  soundOn: boolean
  soundProblem: string
  notice: string
  context: { scene: Scene; seed: number; hitFrame: number; attacker: string; target: string }
  /** A skill is playing: only its staging values are adjustable and saving writes the skill file explicitly. */
  skill: SkillPanel | null
  onSlot: (slot: Slot) => void
  onAlternate: (value: boolean) => void
  onValue: (key: keyof EffectProfile, value: number | boolean) => void
  onProfile: (profile: EffectProfile) => void
  onCopy: () => void
  onSound: (on: boolean) => void
  onListen: () => void
  onSave: (name: string, memo: string, pick: Slot) => string | null
  onLoad: (name: string) => void
  onRemove: (name: string) => void
  onImport: (item: SavedExperiment) => void
}

const slotSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 파편 ${profile.particles}개`
const skillSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 번쩍임 ${profile.flash}ms`
const shown = (spec: ParamSpec, profile: EffectProfile): string => spec.toggle && !profile[spec.toggle] ? '끔' : formatValue(spec, profile[spec.key])

function SidePanel(props: SideProps) {
  const { lab, slot, context, skill } = props
  const profile = lab[slot]
  const other = lab[slot === 'A' ? 'B' : 'A']
  const visible = (spec: ParamSpec): boolean => (!skill && !props.singleEffect) || STAGING_KEYS.has(spec.key)
  const diff = differingParams(lab.A, lab.B).filter(visible)
  const [open, setOpen] = useState<Record<GroupId, boolean>>({ hit: true, fx: true, screen: false, sound: false })
  const [name, setName] = useState('')
  const [memo, setMemo] = useState('')
  const [pick, setPick] = useState<Slot | null>(null)
  const [problem, setProblem] = useState('')
  const [skillName, setSkillName] = useState('')
  const [skillNotice, setSkillNotice] = useState('')
  const chosen = pick ?? slot
  const summary = skill || props.singleEffect ? skillSummary : slotSummary
  const sameAs = (preset: EffectProfile): boolean => PARAMS.filter(visible).every((spec) => preset[spec.key] === profile[spec.key] && (!spec.toggle || preset[spec.toggle] === profile[spec.toggle]))
  return <aside className="fx-side" aria-label="연출 조절">
    <section className="fx-panel" aria-label="A/B 비교">
      <div className="fx-panel-head"><h2 className="h-card">A/B 비교</h2><span className="caption"><Keycap>X</Keycap> 전환</span></div>
      <div className="fx-ab" role="group" aria-label="보고 고칠 쪽">
        {(['A', 'B'] as const).map((key) => <button key={key} type="button" className="fx-ab-btn" aria-pressed={slot === key} onClick={() => props.onSlot(key)}>
          <b>{key}</b><span>{summary(lab[key])}</span></button>)}
      </div>
      <p className="caption">같은 공격자·피격자·동작·장면·맞는 프레임·시드 <span className="mono">{context.seed}</span>. 연출 값만 다릅니다.{skill ? ' 둘 다 저장 전 시험 값입니다.' : ''}</p>
      <label className="fx-check"><input type="checkbox" checked={props.alternate} onChange={(event) => props.onAlternate(event.target.checked)} />한 번 끝날 때마다 A와 B 번갈아 보기</label>
      {diff.length ? <table className="fx-diff"><caption>다른 값 {diff.length}개</caption><tbody>
        {diff.map((spec) => <tr key={spec.key}><th scope="row">{spec.label}</th>
          <td className={slot === 'A' ? 'on' : ''}>A {shown(spec, lab.A)}</td><td className={slot === 'B' ? 'on' : ''}>B {shown(spec, lab.B)}</td></tr>)}
      </tbody></table> : <p className="caption">A와 B의 연출 값이 같습니다. 한쪽 값을 바꿔 차이를 만드세요.</p>}
      <Button onClick={props.onCopy}>{slot === 'A' ? 'B' : 'A'} 값을 {slot}로 가져오기</Button>
    </section>

    <section className="fx-panel" aria-label="연출 값">
      <div className="fx-panel-head"><h2 className="h-card">연출 값</h2><span className="caption"><b className="fx-slot-inline">{slot}</b> 수정 중</span></div>
      <div className="fx-seg" role="group" aria-label={`${slot}에 프리셋 적용`}>
        {PRESETS.map((preset) => <Button key={preset.name} variant="segment" pressed={sameAs(preset.profile)} onClick={() => props.onProfile(preset.profile)}>{preset.name}</Button>)}
      </div>
      {GROUPS.map((group) => <div key={group.id} className="fx-grp">
        <button type="button" className="fx-grp-head" aria-expanded={open[group.id]} aria-controls={`fx-grp-${group.id}`}
          onClick={() => setOpen((current) => ({ ...current, [group.id]: !current[group.id] }))}>
          <Icon name={open[group.id] ? 'chevronDown' : 'chevronRight'} size={14} /><span className="fx-grp-name">{group.label}</span>
          {!open[group.id] && <span className="fx-grp-sum">{(skill || props.singleEffect) && group.id === 'fx' ? `번쩍임 ${profile.flash}ms · 이펙트 ${skill?.effects.length ?? 1}개` : profileSummary(profile, group.id)}</span>}
        </button>
        <div className="fx-grp-body" id={`fx-grp-${group.id}`} hidden={!open[group.id]}>
          {group.id === 'sound' && <>
            <label className="fx-check"><input type="checkbox" checked={props.soundOn} onChange={(event) => props.onSound(event.target.checked)} />재생할 때 소리 내기</label>
            <p className="caption">앱이 만든 임시 타격음입니다. 내가 가져온 소리 파일이나 게임(Godot)의 소리는 여기서 나지 않습니다.</p>
          </>}
          {PARAMS.filter((spec) => spec.group === group.id && visible(spec)).map((spec) => <ParamRow key={spec.key} spec={spec} profile={profile} other={other} slot={slot} onValue={props.onValue} />)}
          {group.id === 'fx' && skill && <div className="fx-skill-effects">
            <span className="fx-lbl">스킬에 붙인 이펙트</span>
            {skill.effects.length ? <ul>{skill.effects.map((item, index) => <li key={index} className="caption">{item}</li>)}</ul> : <p className="caption">연결한 이펙트가 없습니다.</p>}
            <Button variant="text" className="fx-asset-link" onClick={skill.onEdit}>붙는 시점과 위치는 스킬 화면에서 고칩니다</Button>
          </div>}
          {group.id === 'sound' && <div><Button onClick={props.onListen}>임시 소리 듣기</Button>{props.soundProblem && <p className="caption" role="alert">{props.soundProblem}</p>}</div>}
        </div>
      </div>)}
    </section>

    {skill ? <section className="fx-panel" aria-label="스킬에 저장">
      <div className="fx-panel-head"><h2 className="h-card">스킬에 저장</h2></div>
      <p className="caption">시험 값({slot})을 스킬 “{skill.name}”의 연출 값으로 씁니다. 이펙트 에셋과 배치는 바뀌지 않습니다.</p>
      <div className="fx-save-acts"><Button variant="primary" onClick={() => void skill.onSave(null).then(setSkillNotice)}>{slot} 값을 스킬에 저장</Button></div>
      <label className="fx-row"><span className="fx-lbl">새 이름</span><input className="input" aria-label="새 스킬 이름" maxLength={40} value={skillName} placeholder={`${skill.name} ${slot}`} onChange={(event) => setSkillName(event.target.value)} /></label>
      <Button onClick={() => void skill.onSave(skillName).then(setSkillNotice)}>새 스킬로 저장</Button>
      <p className="caption" role="status">{skillNotice}</p>
    </section>
      : <section className="fx-panel" aria-label="값 저장">
        <div className="fx-panel-head"><h2 className="h-card">이 앱에 값 저장</h2></div>
        <div className="fx-row"><span className="fx-lbl" id="fx-pick-lbl">고른 쪽</span>
          <div className="fx-seg" role="group" aria-labelledby="fx-pick-lbl">
            {(['A', 'B'] as const).map((key) => <Button key={key} variant="segment" pressed={chosen === key} onClick={() => setPick(key)}>{key}</Button>)}
          </div></div>
        <label className="fx-row"><span className="fx-lbl">이름</span><input className="input" aria-label="실험 이름" maxLength={40} autoComplete="off" value={name}
          placeholder="예: 묵직한 물기" onChange={(event) => { setName(event.target.value); setProblem('') }} /></label>
        {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
        <label className="fx-col"><span className="fx-lbl">메모 (고른 이유)</span><textarea className="input" aria-label="실험 메모" rows={2} value={memo}
          placeholder="예: B는 정지가 길어 물기가 또렷하다" onChange={(event) => setMemo(event.target.value)} /></label>
        <p className="caption">저장되는 것: 이름, A·B 연출 값, 고른 쪽, 장면 {context.scene === 'hit' ? '맞음' : '빗나감'}, 공격자 {context.attacker} 프레임 {context.hitFrame + 1}, 피격자 {context.target}, 시드 {context.seed}, 메모</p>
        <div className="fx-save-acts">
          <Button variant="primary" onClick={() => {
            const reason = props.onSave(name, memo, chosen)
            setProblem(reason ?? '')
            if (!reason) { setName(''); setMemo('') }
          }}>값 저장</Button>
          <span className="caption">이 앱에만 저장 · 게임 파일은 바뀌지 않습니다</span>
        </div>
        <p className="caption" role="status">{props.notice}</p>
        {lab.saved.length > 0 && <div className="fx-saved"><h3 className="fx-lbl">저장한 값 {lab.saved.length}</h3>
          <ul>{lab.saved.map((item) => <li key={item.name} className="fx-saved-item">
            <div className="fx-saved-top"><b>{item.name}</b><span className="caption">고른 쪽 {item.pick}</span><span className="fx-grow" />
              <Button variant="text" onClick={() => props.onLoad(item.name)} aria-label={`${item.name} 불러오기`}>불러오기</Button>
              <Button variant="text" onClick={() => props.onRemove(item.name)} aria-label={`${item.name} 지우기`}>지우기</Button></div>
            <div className="caption">{item.scene === 'hit' ? '맞음' : '빗나감'} · {item.attacker.name} {item.attacker.motion} 프레임 {item.hitFrame + 1} → {item.target.name} {item.target.motion} · 시드 {item.seed}</div>
            <div className="caption">A {slotSummary(item.A)} / B {slotSummary(item.B)}</div>
            {item.memo && <div className="fx-saved-memo">{item.memo}</div>}
            <Button variant="text" className="fx-asset-link" onClick={() => props.onImport(item)} aria-label={`${item.name} 값으로 에이전트와 다듬기`}>이 값으로 에이전트와 다듬기 (저장한 값은 남음)</Button>
          </li>)}</ul></div>}
      </section>}
  </aside>
}
