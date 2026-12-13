import { effectImageSources } from './playDraw'
import { isCharacter } from '../../shared/maker/kinds'
import type { RequestMotion } from '../assets/AssetsTab'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CharacterRow, CharacterView, MotionView, NewExperiment, PlayAssetList } from '../../shared/types'
import type { PlayBundle, SkillEffect, SkillStaging } from '../../shared/playAssets'
import type { LabDraft, LabEntry } from '../../shared/lab'
import type { CombatScene } from '../../shared/combat'
import { EffectListFields } from '../assets/play/SkillFields'
import { targetReactions } from '../../shared/play/types'
import { ReactionFields } from './CombatLab'
import type { AssetLocation } from '../assets/AssetsTab'
import { errorText } from '../input'
import { useUnsaved } from '../control/appControl'
import { Button, Icon, Keycap, ReviewLayout, ScreenHeader, Spinner, useHelp, useScreenHelp, type MoreItem, type ScreenHelp } from '../ui'
import { decisionKeyIgnored } from '../ui/decisionKeys'
import {
  GROUPS, PARAMS, PRESETS, chooseActors, defaultHitFrame, defaultMotion, differingParams, formatValue, profileSummary, parseLabStorage, readLab, readLegacySaved,
  type ActorCandidate, type ActorPick, type EffectProfile, type GroupId, type LabState, type ParamSpec, type Scene, type Slot
} from './effects'
import { freeBundle, profileToStaging, skillBundle, stagingToProfile, trialEffectRef, trialSkill } from './bundles'
import { NumberInput } from './NumberInput'
import { Playhead, useHitSound } from './playback'
import { useAttackerItem } from './heldWeapon'
import { StageView, type StagePlay } from './StageView'
import { ignoreKey } from './keys'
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

/**
 * 자유 실험 (FX-Lab.dc.html): the same frame as 스킬 한 장. The scene, the A/B side and 번갈아 보기 in the 보기 줄, the
 * stage with its play line and timeline, and the side panel's tabs 장면 (what used to be the left column), 연출 값, A/B and
 * 저장. `frame` gives the way back (스킬·이펙트), where it was opened from, and what setting up an experiment said.
 */
export function EffectsLab({ gameId, assetLocation, onAsset, playLocation, onPlayAsset, onExperiment, onRequestMotion, frame }: {
  gameId: string; assetLocation: AssetLocation | null; onAsset: (location: AssetLocation) => void
  playLocation: PlayLocation | null; onPlayAsset: (location: PlayLocation) => void; onExperiment: (start: ExperimentStart) => void
  onRequestMotion: RequestMotion
  frame: { onList: () => void; returnTo: { label: string; onClick: () => void } | null; problem: string | null }
}) {
  const labKey = `wb-effects-lab:${gameId}`
  const legacyKey = `wb-effects:${gameId}`
  const [initial] = useState(assetLocation)
  const [rows, setRows] = useState<CharacterRow[]>([])
  const [views, setViews] = useState<Record<string, CharacterView | null>>({})
  const [attacker, setAttacker] = useState<ActorPick | null>(null)
  const [target, setTarget] = useState<ActorPick | null>(null)
  const [hitChoice, setHitChoice] = useState<number | null>(assetLocation?.frame ?? null)
  const [scene, setScene] = useState<Scene>('hit')
  const [showDeath, setShowDeath] = useState(false)
  const [reactionDraft, setReactionDraft] = useState<{ name: string; reactions: CombatScene['reactions'] } | null>(null)
  const [saved, setSaved] = useState<LabEntry[]>([])
  const [loadedEntry, setLoadedEntry] = useState<LabEntry | null>(null)
  const [savedWeapon, setSavedWeapon] = useState<{ actor: string; item: string } | null>(null)
  const [labProblems, setLabProblems] = useState<string[]>([])
  const [migrationNotice, setMigrationNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [libraryReady, setLibraryReady] = useState(false)
  const [seed, setSeed] = useState(DEFAULT_SEED)
  const [lab, setLab] = useState<LabState>(() => {
    const { version, A, B } = readLab(localStorage.getItem(labKey), localStorage.getItem(legacyKey))
    return { version, A, B }
  })
  const [slot, setSlot] = useState<Slot>('B')
  const [alternate, setAlternate] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loadNonce, setLoadNonce] = useState(0)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [skillId, setSkillId] = useState<string | null>(playLocation?.kind === 'skill' ? playLocation.id : null)
  const [effectDraft, setEffectDraft] = useState<SkillEffect[] | null>(null)
  const [trial, setTrial] = useState<SkillTrial | null>(null)
  const sound = useHitSound()
  const [playhead] = useState(() => new Playhead())
  const [sideTab, setSideTab] = useState<LabTab>('values')
  const [saveForm, setSaveForm] = useState<SaveForm>({ name: '', memo: '', pick: null, problem: '' })
  const [skillName, setSkillName] = useState('')
  const [skillNotice, setSkillNotice] = useState('')
  /** What the 화면 머리's actions (저장, 에이전트와 다듬기) said, at the side panel's top over any tab and the help (rule 4). */
  const [headNotice, setHeadNotice] = useState('')
  /** 값 저장's result at the top: what the 저장 tab does next (typing a name, 불러오기, 지우기) replaces it (V2 re-review P3-4). */
  const [saveNotice, setSaveNotice] = useState('')
  const [storeFailed, setStoreFailed] = useState(false)
  useScreenHelp(LAB_HELP)
  const closeHelp = useHelp()?.close

  useEffect(() => {
    try {
      localStorage.setItem(labKey, JSON.stringify({ ...parseLabStorage(localStorage.getItem(labKey)), ...lab }))
      setStoreFailed(false)
    } catch {
      setStoreFailed(true)
    }
  }, [labKey, lab])

  useEffect(() => {
    let alive = true
    const migrate = async (): Promise<number> => {
      const sources = [labKey, legacyKey].flatMap((key) => {
        const saved = parseLabStorage(localStorage.getItem(key))?.saved
        return Array.isArray(saved) && saved.length ? [{ key, saved }] : []
      })
      const migrated = new Set<string>()
      for (const entry of sources.flatMap(({ saved }) => readLegacySaved(saved))) {
        const result = await window.wb.labSave(gameId, entry)
        if (!result.ok) throw new Error(result.message)
        migrated.add(result.id)
      }
      if (!migrated.size) return 0
      for (const { key, saved } of sources) {
        const current = parseLabStorage(localStorage.getItem(key))
        if (!current || JSON.stringify(current.saved) !== JSON.stringify(saved)) continue
        delete current.saved
        localStorage.setItem(key, JSON.stringify(current))
      }
      return migrated.size
    }
    const initialize = async (): Promise<void> => {
      try {
        const count = await migrate()
        if (alive && count) setMigrationNotice(`이 컴퓨터에만 있던 값 ${count}개를 게임 폴더(gym/lab)로 옮겼습니다.`)
      } catch (error) {
        if (alive) setMigrationNotice(`브라우저에 저장한 값을 옮기지 못했습니다. ${errorText(error)}`)
      }
      try {
        const result = await window.wb.labList(gameId)
        if (alive) { setSaved(result.entries); setLabProblems(result.problems) }
      } catch (error) {
        if (alive) setLabProblems([errorText(error)])
      } finally {
        if (alive) setLibraryReady(true)
      }
    }
    void initialize()
    return () => { alive = false }
  }, [gameId, labKey, legacyKey])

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
  const sheets = useMemo(() => new Map((plays?.effects ?? []).flatMap(effectImageSources)), [plays])
  const skillEntry = skillId ? plays?.skills.find((entry) => entry.id === skillId) ?? null : null
  const skill = skillEntry?.skill ?? null
  // A skill decides the attacker, its motion and the hit frame; the user's target stays.
  const actor: ActorPick | null = skill ? { name: skill.character, motion: skill.motion, facesLeft: attacker?.facesLeft ?? false } : attacker
  const savedWeaponName = savedWeapon?.actor === actor?.name ? savedWeapon?.item : undefined
  const { item: heldItem, loading: equipmentLoading, error: equipmentError } = useAttackerItem(gameId, actor?.name ?? null, savedWeaponName)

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
  const initialEffect = playLocation?.kind === 'effect' ? effects.get(playLocation.id) : undefined
  const trialEffects = useMemo(() => effectDraft ?? (initialEffect ? [trialEffectRef(initialEffect, hitFrame)] : []), [effectDraft, initialEffect, hitFrame])
  const reactionKey = skill?.combat?.reaction ?? 'light'
  const reactions = reactionDraft && reactionDraft.name === tView?.name ? reactionDraft.reactions : targetReactions(tView)
  const reactionMotion = tView?.motions.find((motion) => motion.name === reactions[showDeath ? 'death' : reactionKey])

  const play: StagePlay | null = useMemo(() => {
    if (skill) return { skill, effects, sheets }
    if (trialEffects.length && actor && aMotion) {
      return { skill: trialSkill(trialEffects, actor.name, aMotion.name, frameCount, hitFrame, profileToStaging(lab[slot])), effects, sheets }
    }
    return null
  }, [skill, effects, sheets, trialEffects, actor, aMotion, frameCount, hitFrame, lab, slot])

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
      if (next.name !== actor?.name) setSavedWeapon(null)
      setHitChoice(null)
      setAttacker(next)
    } else setTarget(next)
  }

  const save = async (name: string, memo: string, pick: Slot): Promise<void> => {
    if (!actor || !target || !aMotion || !tMotion) throw new Error('캐릭터를 불러온 뒤 저장할 수 있습니다.')
    if (equipmentLoading || equipmentError) throw new Error(equipmentError || '공격자의 장비를 불러오는 중입니다.')
    const equipped = heldItem?.name ?? savedWeaponName
    const entry: LabDraft = { ...loadedEntry, equip: equipped ? { attacker: equipped } : undefined, name, memo: memo.trim(), pick, A: { ...lab.A }, B: { ...lab.B }, scene, seed, hitFrame,
      attacker: { ...actor, motion: aMotion.name }, target: { ...target, motion: tMotion.name }, savedAt: new Date().toISOString(), effects: trialEffects }
    const result = await window.wb.labSave(gameId, entry)
    if (!result.ok) throw new Error(result.message)
    setSaved((current) => [{ ...entry, version: 1, id: result.id }, ...current.filter((item) => item.id !== result.id)])
  }
  const load = (item: LabEntry): void => {
    setLoadedEntry(item)
    setSavedWeapon(item.equip?.attacker ? { actor: item.attacker.name, item: item.equip.attacker } : null)
    setSkillId(null)
    setEffectDraft(item.effects ?? [])
    setReactionDraft(null)
    setShowDeath(false)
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
    setSaveNotice('')
    setNotice(missing.length ? `“${item.name}”의 연출 값을 불러왔습니다. ${missing.join(', ')} 에셋이 없어 지금 공격자·피격자를 그대로 둡니다.` : `“${item.name}”을 불러왔습니다.`)
  }
  const remove = async (item: LabEntry): Promise<void> => {
    setSaveNotice('')
    try {
      const result = await window.wb.labDelete(gameId, item.id)
      if (!result.ok) throw new Error(result.message)
      setSaved((current) => current.filter(({ id }) => id !== item.id))
      setNotice(`“${item.name}”을 목록에서 지웠습니다.`)
    } catch (error) {
      setSaveNotice(errorText(error))
    }
  }

  /** The current lab as an experiment start: the skill (with this side's staging) or the free values as a bundle. */
  const startBundle = (values: EffectProfile, name: string): PlayBundle | null => {
    if (!actor || !aMotion) return null
    if (skill) return skillBundle({ ...skill, staging: profileToStaging(values) }, effects)
    return freeBundle(values, actor.name, aMotion.name, frameCount, hitFrame, name, trialEffects, effects)
  }
  const experimentFrom = (values: EffectProfile, name: string, importedFrom: ExperimentStart['importedFrom'], conditions?: LabEntry): void => {
    const bundle = conditions ? freeBundle(values, conditions.attacker.name, conditions.attacker.motion, Math.max(conditions.hitFrame + 1, frameCount), conditions.hitFrame, name, conditions.effects, effects) : startBundle(values, name)
    const goal = conditions?.target ?? (target && tMotion ? { ...target, motion: tMotion.name } : null)
    if (!bundle || !goal) { setHeadNotice('캐릭터를 불러온 뒤 실험을 만들 수 있습니다.'); return }
    setHeadNotice('')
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

  // Enter = the 주 버튼 (저장 is a decision, V2 review P2-4): not while typing, on a focused control, in an open menu,
  // with the help or a dialog open. Set before the screen's early returns; the 주 버튼 is assigned below.
  const enterRef = useRef<() => void>(() => undefined)
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || decisionKeyIgnored(event) || ignoreKey(event) || document.querySelector('[role="menu"]') !== null) return
      event.preventDefault()
      enterRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const back = { label: '스킬·이펙트', onClick: frame.onList }
  const shell = (body: ReactNode): ReactNode => <div className="review-screen" role="region" aria-label="연출 실험">
    <ScreenHeader back={back} title="자유 실험" />
    <div className="as-message">{body}</div>
  </div>
  if (error) return shell(<p role="alert">{error}</p>)
  if (!loaded) return shell(<p role="status" className="caption"><Spinner />등록 에셋을 불러오는 중…</p>)
  if (rows.length === 0) return shell(<><h2 className="h-section">먼저 캐릭터를 게임에 넣으세요</h2><p className="secondary">‘에셋’에서 캐릭터를 완성해 게임에 넣으면, 여기서 공격과 피격 연출을 함께 볼 수 있습니다.</p></>)

  const aTitle = actor ? label(rows, actor.name) : ''
  const tTitle = target ? label(rows, target.name) : ''
  const skillProblem = skillId && !skill ? (skillEntry?.problem ?? '스킬 파일이 없습니다.') : skill && !aMotion && actor && actor.name in views ? `스킬의 캐릭터·동작(${skill.character} ${skill.motion})을 찾을 수 없습니다.` : null
  const missingEffects = skillEntry?.missing ?? []
  const waiting = skillProblem ?? (aView === null && actor && actor.name in views ? `${aTitle}를 읽지 못했습니다.` : null)
  const validSkills = (plays?.skills ?? []).filter((entry) => entry.skill)
  const shownLab: LabState = inSkill ? { version: 1, A: trial.A, B: trial.B } : lab
  const usesEffects = trialEffects.length > 0
  const visible = (spec: ParamSpec): boolean => (!inSkill && !usesEffects) || STAGING_KEYS.has(spec.key)
  const diffCount = differingParams(shownLab.A, shownLab.B).filter(visible).length
  /** What A and B start from, so 「A와 다른 값」 says what is compared: a preset's name, or 직접 고침 once changed. */
  const presetOf = (profile: EffectProfile): string => PRESETS.find((preset) => differingParams(preset.profile, profile).length === 0)?.name ?? '직접 고침'
  const switchSlot = (): void => setSlot((current) => current === 'A' ? 'B' : 'A')

  // FX-Lab.dc.html: the 주 버튼 saves (the values here, or B into the skill). It shows the 저장 tab, closing the help
  // that would hide it (V2 review P2-3); its result is also at the side panel's top.
  const saveHere = (): void => {
    closeHelp?.()
    setSideTab('save')
    if (!libraryReady || saving) return
    const name = saveForm.name.trim()
    const problem = !name ? '이름을 입력하세요.' : saved.some((item) => item.name === name) ? '같은 이름의 실험이 있습니다. 다른 이름을 쓰세요.' : ''
    if (problem) {
      setSaveNotice(problem)
      setSaveForm((form) => ({ ...form, problem }))
      window.setTimeout(() => document.getElementById('fx-save-name')?.focus())
      return
    }
    setSaving(true)
    void save(name, saveForm.memo, saveForm.pick ?? slot).then(() => {
      setSaveForm({ name: '', memo: '', pick: null, problem: '' })
      setSaveNotice(savedText(name))
      setNotice(savedText(name))
    }, (error) => setSaveNotice(errorText(error))).finally(() => setSaving(false))
  }
  const saveToSkill = (asNew: string | null): void => {
    closeHelp?.()
    setSideTab('save')
    void saveSkillStaging(asNew).then((text) => { setSkillNotice(text); setHeadNotice(text) })
  }
  const savePrimary = (): void => { if (inSkill && skill) saveToSkill(null); else saveHere() }
  enterRef.current = savePrimary
  const more: MoreItem[] = [
    ...(actor && aMotion ? [{ label: '이 프레임을 에셋에서 보기', onSelect: () => onAsset({ name: actor.name, motion: aMotion.name, frame: playhead.frame }) }] : []),
    ...(frame.returnTo ? [{ label: frame.returnTo.label, onSelect: frame.returnTo.onClick }] : [])
  ]
  const head = <ScreenHeader back={back} title="자유 실험"
    meta={actor && target ? <>공격자 {aTitle} {aMotion?.name ?? ''} <span aria-hidden="true">→</span> 피격자 {tTitle} {tMotion?.name ?? ''}</> : undefined}
    status={{ word: `${slot} 수정 중`, rest: [skill ? `스킬 ${skill.name}` : '', `A ${presetOf(shownLab.A)} · B ${presetOf(shownLab.B)}`, diffCount ? `A와 다른 값 ${diffCount}개` : 'A와 B가 같음', `시드 ${seed}`].filter(Boolean).join(' · ') }}
    actions={<Button onClick={() => experimentFrom(profile, skill ? `${skill.name} 개선` : `${aTitle} 연출`, null)}>이 장면으로 에이전트와 다듬기</Button>}
    more={more}
    primary={<Button variant="primary" keycapAfter="Enter" onClick={savePrimary} disabled={!inSkill && (!libraryReady || saving || equipmentLoading)}>{inSkill && skill ? `${slot} 값을 스킬에 저장` : '값 저장'}</Button>} />
  const view = <>
    <div className="view-seg" role="group" aria-label="장면">
      <span className="view-seg-label">장면</span>
      <Button variant="segment" pressed={scene === 'hit'} onClick={() => setScene('hit')}>맞음</Button>
      <Button variant="segment" pressed={scene === 'miss'} onClick={() => { setScene('miss'); setShowDeath(false) }}>빗나감</Button>
      <label className="fx-check"><input type="checkbox" checked={showDeath} disabled={scene !== 'hit'} onChange={(event) => setShowDeath(event.target.checked)} />쓰러짐 보기</label>
    </div>
    <span className="view-gap" />
    <div className="view-seg" role="group" aria-label="보고 고칠 쪽">
      <span className="view-seg-label">보고 고칠 쪽</span>
      {(['A', 'B'] as const).map((key) => <Button key={key} variant="segment" pressed={slot === key} onClick={() => setSlot(key)}>{key}</Button>)}
      <Keycap>X</Keycap>
    </div>
    <label className="fx-check" title="한 번 끝날 때마다 A와 B 번갈아 보기"><input type="checkbox" checked={alternate} onChange={(event) => setAlternate(event.target.checked)} aria-label="한 번 끝날 때마다 A와 B 번갈아 보기" />번갈아 보기</label>
  </>
  const stage = <div className="sk-stage-col sk-stage-app fx-lab-stage">
    <StageView playhead={playhead}
      cast={{ attacker: actor && aMotion ? { title: aTitle, motion: aMotion, facesLeft: actor.facesLeft, item: heldItem, gameId } : null,
        target: target && tMotion ? { title: tTitle, motion: tMotion, facesLeft: target.facesLeft } : null, waiting, hitFrame, reaction: { motion: reactionMotion, hold: showDeath } }}
      show={{ scene, seed, profile, play, seekKey: `${actor?.name}|${aMotion?.name}|${hitFrame}|${loadNonce}|${reactionMotion?.name}|${showDeath}`, showHitbox: skill !== null }}
      sound={{ on: soundOn, onSound: sound.play }}
      extras={{ slot, alternate, onWrap: switchSlot, onSwap: switchSlot,
        // The timeline is the strip under the play line (FX-Lab.dc.html): one tab, the legend at its right.
        under: (timeline) => <>
          <p className="caption fx-reaction-note" role="status">{scene === 'hit' && tView && !reactionMotion
            ? (showDeath ? '쓰러짐 동작 없음' : '피격 동작 없음') : ''}</p>
          <section className="sk-under" aria-label="무대 아래">
            <div className="sk-under-bar"><span className="view-tab" aria-current="true">타임라인</span><span className="view-gap" /><span className="caption">폭 = 실제 시간 · 빗금 = 타격 정지</span></div>
            <div className="sk-under-panels"><div className="sk-under-body">{timeline}</div></div>
          </section>
        </> }} />
  </div>
  const sideHead = <div className="view-tabs" role="group" aria-label="옆 패널 탭">
    {LAB_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={sideTab === item.id} onClick={() => setSideTab(item.id)}>{item.label}</button>)}
  </div>
  const warnings = [headNotice, saveNotice, migrationNotice, ...labProblems, storeFailed ? '연출 값을 이 앱에 저장하지 못했습니다.' : null, frame.problem, skillProblem,
    missingEffects.length ? `없는 이펙트: ${missingEffects.join(', ')} — 스킬 화면에서 다시 고르거나 이펙트를 복구하세요.` : null].filter((item): item is string => Boolean(item))
  const side = <div className="review-side fx-lab-side">
    {/* All four tabs stay mounted (as on 스킬 한 장), so a name or memo being written survives a switch. */}
    <div className="sk-tab" hidden={sideTab !== 'scene'} role="region" aria-label="장면 고르기">
      <label className="fx-field"><span className="fx-lbl">스킬</span>
        <select aria-label="스킬" className="input" value={skillId ?? ''} onChange={(event) => { setSkillId(event.target.value || null); setLoadNonce((n) => n + 1) }}>
          <option value="">스킬 없이 시험</option>
          {validSkills.map((entry) => <option key={entry.id} value={entry.id}>{entry.skill?.name ?? entry.id}</option>)}
        </select></label>
      {skill && <p className="caption fx-skill-note">공격자, 동작, 맞는 프레임, 이펙트는 스킬 파일에서 읽음 · <Button variant="text" className="fx-asset-link" onClick={() => onPlayAsset({ kind: 'skill', id: skill.id })}>스킬 편집</Button></p>}
      {!skill && plays && <EffectListFields refs={trialEffects} onChange={setEffectDraft} hitFrame={hitFrame}
        plays={plays} effects={effects} aMotion={aMotion} frameCount={frameCount} onOpenEffect={(id) => onPlayAsset({ kind: 'effect', id })} />}
      {actor && !skill && <ActorFields role="attacker" title="공격자" rows={rows} pick={actor} view={aView} motion={aMotion} onRequestMotion={onRequestMotion} onPick={(next) => pickActor('attacker', next)}>
        {aMotion && <label className="fx-field"><span className="fx-lbl">맞는 프레임</span>
          <select aria-label="맞는 프레임" className="input" value={hitFrame} onChange={(event) => setHitChoice(Number(event.target.value))}>
            {Array.from({ length: frameCount }, (_, index) => <option key={index} value={index}>프레임 {index + 1}{aMotion.frameIntents?.[index]?.intent ? ` · ${aMotion.frameIntents[index].intent}` : ''}</option>)}
          </select></label>}
      </ActorFields>}
      {skill && <div className="fx-actor"><span className="fx-legend">공격자<FrameSize motion={aMotion} /></span><span className="caption">{aTitle} · {skill.motion} · 맞는 프레임 {skill.hitFrame + 1} (스킬에서 정함)</span>
        {aView && !aMotion && <Button variant="text" onClick={() => onRequestMotion(aView.name, skill.motion)}>{skill.motion} 동작 만드는 곳 보기</Button>}
      </div>}
      {target && <ActorFields role="target" title="피격자" rows={rows} pick={target} view={tView} motion={tMotion} onRequestMotion={onRequestMotion} onPick={(next) => { if (next.name !== target.name) setReactionDraft(null); pickActor('target', next) }}>
        {tView && <ReactionFields key={tView.name} gameId={gameId} target={tView} reactions={reactions} reaction={reactionKey}
          onChange={(value) => setReactionDraft({ name: tView.name, reactions: value })}
          onSaved={(name, value) => setViews((current) => current[name] ? { ...current, [name]: { ...current[name], reactions: value, reactionWarnings: [] } } : current)}
          onRequestMotion={onRequestMotion} />}
      </ActorFields>}
      <div className="fx-field">
        <label className="fx-lbl" htmlFor="fx-seed">시드</label>
        <div className="fx-seed">
          <NumberInput id="fx-seed" value={seed} min={0} max={99999} onCommit={setSeed} label="시드" />
          <Button onClick={() => setSeed((value) => (value * 48271 + 11) % 99991)}>다른 시드</Button>
        </div>
      </div>
    </div>
    <LabSide saved={saved} trialEffectCount={trialEffects.length} lab={shownLab} slot={slot} tab={sideTab} soundOn={soundOn} soundProblem={sound.problem} notice={notice}
      context={{ scene, seed, hitFrame, attacker: actor && aMotion ? `${aTitle} ${aMotion.name}` : '', target: target && tMotion ? `${tTitle} ${tMotion.name}` : '' }}
      skill={inSkill && skill ? { name: skill.name, effects: skill.effects.map((item) => `${effects.get(item.effect)?.name ?? `없는 이펙트 ${item.effect}`}`),
        onEdit: () => onPlayAsset({ kind: 'skill', id: skill.id }) } : null}
      saveForm={saveForm} onSaveForm={(change) => {
        if (change.name !== undefined) setSaveNotice('')
        setSaveForm((form) => ({ ...form, ...change }))
      }} onSaveHere={saveHere}
      skillSave={{ name: skillName, notice: skillNotice, onName: setSkillName, onSaveNew: () => saveToSkill(skillName) }}
      onSlot={setSlot} onValue={setValue} onProfile={applyProfile} onCopy={copyOther}
      onSound={(on) => { if (on) sound.unlock(); setSoundOn(on) }}
      onListen={() => { sound.unlock(); sound.play(profile.volume) }}
      onLoad={load} onRemove={(item) => void remove(item)}
      onImport={(item) => experimentFrom(item[item.pick], item.name, { local: item.name, savedAt: item.savedAt }, item)} />
  </div>
  return <ReviewLayout rootLabel="연출 실험" label="연출 무대" wide head={head} view={view} stage={stage} sideHead={sideHead} side={side}
    notice={warnings.length ? <>{warnings.map((text) => <p key={text}>{text}</p>)}</> : undefined} />
}

// ───────────────────────── Setup ─────────────────────────

function ActorFields({ role, title, rows, pick, view, motion, onPick, onRequestMotion, children }: {
  role: 'attacker' | 'target'; title: string; rows: CharacterRow[]; pick: ActorPick; view: CharacterView | null; motion: MotionView | null
  onPick: (next: ActorPick) => void; onRequestMotion: RequestMotion; children?: ReactNode
}) {
  const missing = view && pick.motion && !view.motions.some((item) => item.name === pick.motion)
  return <fieldset className="fx-actor">
    <legend className="fx-legend">{title}<FrameSize motion={motion} /></legend>
    <label className="fx-field"><span className="fx-lbl">에셋</span>
      <select aria-label={`${title} 에셋`} className="input" value={pick.name} onChange={(event) => onPick({ name: event.target.value, motion: '', facesLeft: false })}>
        {rows.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}
      </select></label>
    <label className="fx-field"><span className="fx-lbl">동작{role === 'target' ? ' (서 있기 우선)' : ''}</span>
      <select aria-label={`${title} 동작`} className="input" value={missing ? pick.motion : motion?.name ?? ''} disabled={!view} onChange={(event) => onPick({ ...pick, motion: event.target.value })}>
        {!view && <option value="">불러오는 중…</option>}
        {missing && <option value={pick.motion}>{pick.motion} (없음)</option>}
        {view?.motions.map((item) => <option key={item.name} value={item.name}>{item.name} · {item.sheet.frameCount}프레임</option>)}
      </select></label>
    <div className="fx-motion-fallback">
      {view && missing && <Button variant="text" onClick={() => onRequestMotion(view.name, pick.motion)}>{pick.motion} 동작 만드는 곳 보기</Button>}
      {missing && motion && <p className="caption" title={motion.name}>지금은 {motion.name}로 재생합니다</p>}
    </div>
    {children}
    <label className="fx-check"><input type="checkbox" checked={pick.facesLeft} onChange={(event) => onPick({ ...pick, facesLeft: event.target.checked })} />원본 그림이 왼쪽을 봄</label>
  </fieldset>
}

/** The actor's frame size beside its pick (impl-plan-r2: the stage's size row moved to the 장면 tab). */
function FrameSize({ motion }: { motion: MotionView | null }) {
  return motion ? <span className="caption fx-size">{motion.sheet.frameWidth}×{motion.sheet.frameHeight}</span> : null
}

const savedText = (name: string): string => `“${name}”을 게임 폴더(gym/lab)에 저장했습니다.`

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

interface SkillPanel { name: string; effects: string[]; onEdit: () => void }

/** What the 저장 tab is writing; the 화면 머리's 값 저장 reads it too. */
export interface SaveForm { name: string; memo: string; pick: Slot | null; problem: string }

type LabTab = 'scene' | 'values' | 'ab' | 'save'
const LAB_TABS: readonly { id: LabTab; label: string }[] = [{ id: 'scene', label: '장면' }, { id: 'values', label: '연출 값' }, { id: 'ab', label: 'A/B' }, { id: 'save', label: '저장' }]

/** The sentences 자유 실험 used to show, moved into "?" (FX-Lab.dc.html). */
export const LAB_HELP: ScreenHelp = { topic: 'skill', items: [
  '앱이 그린 미리보기입니다. 실제 충돌을 계산하지 않고, 맞았다고(또는 빗나갔다고) 치고 보여 줍니다. 빗나감은 닿기 전에 멈춥니다.',
  'A와 B는 같은 공격자, 피격자, 동작, 장면, 맞는 프레임, 시드에서 연출 값만 다릅니다. X로 보고 고칠 쪽을 바꿉니다.',
  '스킬을 고르면 공격자, 동작, 맞는 프레임, 이펙트를 스킬 파일에서 읽습니다. 조절 값은 저장 전까지 시험 값이고, 스킬에 저장해도 이펙트 에셋과 배치는 바뀌지 않습니다.',
  '이펙트를 붙이면 목록의 이펙트를 재생합니다. 목록이 비어 있으면 기본 고리, 먼지, 파편, 잔상을 사용합니다.',
  '같은 시드면 파편과 먼지 모양이 같습니다.',
  '소리는 앱이 만든 임시 타격음입니다. 가져온 소리 파일이나 게임(Godot)의 소리는 여기서 나지 않습니다.',
  '게임 폴더 gym/lab에 저장합니다.',
  '타임라인의 폭은 실제 시간에 비례합니다. 빗금은 타격 정지(시간이 멈춤), 점선은 효과가 끝날 때까지 마지막 자세를 유지하는 곳입니다.',
  'Space 재생·일시정지, ← → 프레임, Home 처음, X A/B 전환.'
] }

interface SideProps {
  saved: LabEntry[]
  trialEffectCount: number
  lab: LabState
  slot: Slot
  tab: LabTab
  soundOn: boolean
  soundProblem: string
  notice: string
  context: { scene: Scene; seed: number; hitFrame: number; attacker: string; target: string }
  /** A skill is playing: only its staging values are adjustable and saving writes the skill file explicitly. */
  skill: SkillPanel | null
  saveForm: SaveForm
  onSaveForm: (change: Partial<SaveForm>) => void
  onSaveHere: () => void
  skillSave: { name: string; notice: string; onName: (name: string) => void; onSaveNew: () => void }
  onSlot: (slot: Slot) => void
  onValue: (key: keyof EffectProfile, value: number | boolean) => void
  onProfile: (profile: EffectProfile) => void
  onCopy: () => void
  onSound: (on: boolean) => void
  onListen: () => void
  onLoad: (item: LabEntry) => void
  onRemove: (item: LabEntry) => void
  onImport: (item: LabEntry) => void
}

const slotSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 파편 ${profile.particles}개`
const skillSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 번쩍임 ${profile.flash}ms`
const shown = (spec: ParamSpec, profile: EffectProfile): string => spec.toggle && !profile[spec.toggle] ? '끔' : formatValue(spec, profile[spec.key])

/** The side panel's tabs 연출 값, A/B and 저장 (FX-Lab.dc.html); 장면 is drawn by the lab itself. */
function LabSide(props: SideProps) {
  const { lab, slot, context, skill, tab, saveForm } = props
  const profile = lab[slot]
  const other = lab[slot === 'A' ? 'B' : 'A']
  const visible = (spec: ParamSpec): boolean => (!skill && props.trialEffectCount === 0) || STAGING_KEYS.has(spec.key)
  const diff = differingParams(lab.A, lab.B).filter(visible)
  const [open, setOpen] = useState<Record<GroupId, boolean>>({ hit: true, fx: true, screen: false, sound: false })
  const chosen = saveForm.pick ?? slot
  const summary = skill || props.trialEffectCount > 0 ? skillSummary : slotSummary
  const sameAs = (preset: EffectProfile): boolean => PARAMS.filter(visible).every((spec) => preset[spec.key] === profile[spec.key] && (!spec.toggle || preset[spec.toggle] === profile[spec.toggle]))
  return <>
    <section className="sk-tab fx-panel" hidden={tab !== 'values'} aria-label="연출 값">
      <div className="fx-panel-head">
        <div className="view-seg" role="group" aria-label={`${slot}에 프리셋 적용`}>
          {PRESETS.map((preset) => <Button key={preset.name} variant="segment" pressed={sameAs(preset.profile)} onClick={() => props.onProfile(preset.profile)}>{preset.name}</Button>)}
        </div>
        <span className="caption"><b className="fx-slot-inline">{slot}</b> 수정 중</span>
      </div>
      {GROUPS.map((group) => <div key={group.id} className="fx-grp">
        <button type="button" className="fx-grp-head" aria-expanded={open[group.id]} aria-controls={`fx-grp-${group.id}`}
          onClick={() => setOpen((current) => ({ ...current, [group.id]: !current[group.id] }))}>
          <Icon name={open[group.id] ? 'chevronDown' : 'chevronRight'} size={14} /><span className="fx-grp-name">{group.label}</span>
          {!open[group.id] && <span className="fx-grp-sum">{(skill || props.trialEffectCount > 0) && group.id === 'fx' ? `번쩍임 ${profile.flash}ms · 이펙트 ${skill?.effects.length ?? props.trialEffectCount}개` : profileSummary(profile, group.id)}</span>}
        </button>
        <div className="fx-grp-body" id={`fx-grp-${group.id}`} hidden={!open[group.id]}>
          {group.id === 'sound' && <label className="fx-check"><input type="checkbox" checked={props.soundOn} onChange={(event) => props.onSound(event.target.checked)} />재생할 때 소리 내기</label>}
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

    <section className="sk-tab fx-panel" hidden={tab !== 'ab'} aria-label="A/B 비교">
      <div className="fx-ab" role="group" aria-label="보고 고칠 쪽 요약">
        {(['A', 'B'] as const).map((key) => <button key={key} type="button" className="fx-ab-btn" aria-pressed={slot === key} onClick={() => props.onSlot(key)}>
          <b>{key}</b><span>{summary(lab[key])}</span></button>)}
      </div>
      {diff.length ? <table className="fx-diff"><caption>다른 값 {diff.length}개</caption><tbody>
        {diff.map((spec) => <tr key={spec.key}><th scope="row">{spec.label}</th>
          <td className={slot === 'A' ? 'on' : ''}>A {shown(spec, lab.A)}</td><td className={slot === 'B' ? 'on' : ''}>B {shown(spec, lab.B)}</td></tr>)}
      </tbody></table> : <p className="caption">A와 B의 연출 값이 같음</p>}
      <div><Button onClick={props.onCopy}>{slot === 'A' ? 'B' : 'A'} 값을 {slot}로 가져오기</Button></div>
    </section>

    {skill ? <section className="sk-tab fx-panel" hidden={tab !== 'save'} aria-label="스킬에 저장">
      <p className="caption">시험 값({slot})을 스킬 “{skill.name}”의 연출 값으로 씁니다. 저장은 화면 머리의 ‘{slot} 값을 스킬에 저장’.</p>
      <label className="fx-row"><span className="fx-lbl">새 이름</span><input className="input" aria-label="새 스킬 이름" maxLength={40} value={props.skillSave.name} placeholder={`${skill.name} ${slot}`} onChange={(event) => props.skillSave.onName(event.target.value)} /></label>
      <div><Button onClick={props.skillSave.onSaveNew}>새 스킬로 저장</Button></div>
      <p className="caption" role="status">{props.skillSave.notice}</p>
    </section>
      : <section className="sk-tab fx-panel" hidden={tab !== 'save'} aria-label="값 저장">
        <div className="fx-row"><span className="fx-lbl" id="fx-pick-lbl">고른 쪽</span>
          <div className="view-seg" role="group" aria-labelledby="fx-pick-lbl">
            {(['A', 'B'] as const).map((key) => <Button key={key} variant="segment" pressed={chosen === key} onClick={() => props.onSaveForm({ pick: key })}>{key}</Button>)}
          </div></div>
        <label className="fx-row"><span className="fx-lbl">이름</span><input id="fx-save-name" className="input" aria-label="실험 이름" maxLength={40} autoComplete="off" value={saveForm.name}
          placeholder="예: 묵직한 물기" onChange={(event) => props.onSaveForm({ name: event.target.value, problem: '' })}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) props.onSaveHere() }} /></label>
        {saveForm.problem && <p className="caption fx-problem" role="alert">{saveForm.problem}</p>}
        <label className="fx-col"><span className="fx-lbl">메모 (고른 이유)</span><textarea className="input" aria-label="실험 메모" rows={2} value={saveForm.memo}
          placeholder="예: B는 정지가 길어 물기가 또렷하다" onChange={(event) => props.onSaveForm({ memo: event.target.value })} /></label>
        <p className="caption">게임 폴더 gym/lab에 저장합니다.</p>
        <p className="caption">저장되는 것: 이름, A·B 연출 값, 고른 쪽, 장면 {context.scene === 'hit' ? '맞음' : '빗나감'}, 공격자 {context.attacker} 프레임 {context.hitFrame + 1}, 피격자 {context.target}, 시드 {context.seed}, 이펙트 목록, 메모</p>
        <p className="caption" role="status">{props.notice}</p>
        {props.saved.length > 0 && <div className="fx-saved"><h3 className="fx-lbl">저장한 값 {props.saved.length}</h3>
          <ul>{props.saved.map((item) => <li key={item.id} className="fx-saved-item">
            <div className="fx-saved-top"><b>{item.name}</b><span className="caption">고른 쪽 {item.pick}</span><span className="fx-grow" />
              <Button variant="text" onClick={() => props.onLoad(item)} aria-label={`${item.name} 불러오기`}>불러오기</Button>
              <Button variant="text" onClick={() => props.onRemove(item)} aria-label={`${item.name} 지우기`}>지우기</Button></div>
            <div className="caption">{item.scene === 'hit' ? '맞음' : '빗나감'} · {item.attacker.name} {item.attacker.motion} 프레임 {item.hitFrame + 1} → {item.target.name} {item.target.motion} · 시드 {item.seed}</div>
            <div className="caption">A {slotSummary(item.A)} / B {slotSummary(item.B)}</div>
            {item.memo && <div className="fx-saved-memo">{item.memo}</div>}
            <Button variant="text" className="fx-asset-link" onClick={() => props.onImport(item)} aria-label={`${item.name} 값으로 에이전트와 다듬기`}>이 값으로 에이전트와 다듬기 (저장한 값은 남음)</Button>
          </li>)}</ul></div>}
      </section>}
  </>
}
