// Loaded here, first and in this order: a class two of these share (.st-name, .fx-transport) takes the later one's rules.
import './combat.css'
import './effects.css'
import './experiments.css'
import './gym.css'
import '../assets/play/play.css'
import '../skills/skills.css'
import '../skills/sweep.css'
import '../skills/track.css'
import '../skills/skillAgentTools.css'
import '../skills/stage/skill-stage.css'
import { effectImageSources } from './playDraw'
import { isCharacter } from '../../shared/maker/kinds'
import type { RequestMotion } from '../assets/AssetsTab'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Pop, StageNumber } from '../assets/character/pointer'
import { PicturePop } from '../skills/stage/PicturePop'
import { EffectPop } from '../skills/stage/skillPops'
import { ActorPop, LabCounts, LabHandles } from './LabHandles'
import { SkillPick } from './OnceStage'
import { TimelineView } from './StageTimeline'
import type { CharacterRow, CharacterView, MotionView, NewExperiment, PlayAssetList } from '../../shared/types'
import { findSkillMotion, type PlayBundle, type SkillEffect, type SkillStaging } from '../../shared/playAssets'
import type { LabDraft, LabEntry } from '../../shared/lab'
import type { CombatScene } from '../../shared/combat'
import { targetReactions } from '../../shared/play/types'
import { ReactionPicks } from './ReactionPicks'
import type { AssetLocation } from '../assets/AssetsTab'
import { errorText, isEditableTarget } from '../input'
import { useUnsaved } from '../control/appControl'
import { Button, Icon, Keycap, ReviewLayout, ScreenHeader, Spinner, useHelp, useScreenHelp, type MoreItem, type ScreenHelp } from '../ui'
import { decisionKeyIgnored } from '../ui/decisionKeys'
import {
  PRESETS, chooseActors, defaultHitFrame, defaultMotion, differingParams, fitValue, formatValue, parseLabStorage, readLab, readLegacySaved, toCandidate,
  type ActorCandidate, type ActorPick, type EffectProfile, type LabEdit, type LabState, type ParamSpec, type Scene, type Slot
} from './effects'
import { freeBundle, profileToStaging, skillBundle, stagingToProfile, trialEffectRef, trialSkill } from './bundles'
import { Playhead, useHitSound } from './playback'
import { useAttackerItem } from './heldWeapon'
import { StageView, type StagePlay } from './StageView'
import { ignoreKey } from './keys'

/** Assets inspected for the default pair; others load when picked. */
const CANDIDATES = 8
const DEFAULT_SEED = 4172
/** Values a skill stores; the fixed ring/dust/sparks/trail of the free lab do not apply to a skill. */
const STAGING_KEYS = new Set<string>(['hitstop', 'knockback', 'flash', 'shake', 'shakeMs', 'screenFlash', 'soundOffset', 'volume'])

export type PlayLocation = { kind: 'effect' | 'skill'; id: string }
/** A start for a new file-backed Gym experiment, built from what the lab shows now. */
export type ExperimentStart = Pick<NewExperiment, 'kind' | 'targetLabel' | 'staging' | 'importedFrom'> & { name: string }

function pickMotion(view: CharacterView | null, pick: ActorPick | null, role: 'attacker' | 'target'): MotionView | null {
  if (!view || !pick) return null
  const fallback = defaultMotion(toCandidate('', view), role)
  return view.motions.find((m) => m.name === pick.motion) ?? view.motions.find((m) => m.name === fallback) ?? null
}

const label = (rows: CharacterRow[], name: string): string => {
  const row = rows.find((item) => item.name === name)
  return row?.displayName ?? row?.name ?? name
}

type LabPop = 'skill' | 'attacker' | 'target' | 'add' | { effect: number }
/** What one change was made from. */
interface LabStep { lab: LabState; trial: SkillTrial | null; refs: SkillEffect[] | null; hit: number | null; attacker: ActorPick | null; target: ActorPick | null; slot: Slot }
interface SkillTrial { id: string; A: EffectProfile; B: EffectProfile; saved: string }

/**
 * 자유 실험 (FX-Lab.dc.html): the same frame as 스킬 한 장. The scene, the A/B side and 번갈아 보기 in the 보기 줄, the
 * stage with its play line and timeline, and the side panel's tabs 장면, 연출 값, A/B and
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
  /** 비교 and 저장 open beside the stage; null leaves the stage alone. */
  const [sideTab, setSideTab] = useState<LabTab | null>(null)
  /** What is being pulled, shown but not kept yet. */
  const [draft, setDraft] = useState<LabEdit | null>(null)
  const [pop, setPop] = useState<{ what: LabPop; x: number; y: number } | null>(null)
  const [steps, setSteps] = useState<{ back: LabStep[]; forth: LabStep[] }>({ back: [], forth: [] })
  const [saveForm, setSaveForm] = useState<SaveForm>({ name: '', memo: '', pick: null, problem: '' })
  const [skillName, setSkillName] = useState('')
  const [skillNotice, setSkillNotice] = useState('')
  /** What the 화면 머리's actions (저장, 에이전트와 다듬기) said, at the side panel's top over any tab and the help (rule 4). */
  const [headNotice, setHeadNotice] = useState('')
  /** 값 저장's result at the top: what the 저장 tab does next (typing a name, 불러오기, 지우기) replaces it. */
  const [saveNotice, setSaveNotice] = useState('')
  /** The notice over the stage that was closed. */
  const [seenNotice, setSeenNotice] = useState('')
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
        if (alive && count) setMigrationNotice(`이 컴퓨터에만 있던 값 ${count}개를 게임 폴더(gym/lab)로 옮김`)
      } catch (error) {
        if (alive) setMigrationNotice(`브라우저에 저장한 값 옮기기 실패 · ${errorText(error)}`)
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
      const all = list.characters.filter(row => isCharacter(row) && row.role !== 'portrait')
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
  const skillsOpen = pop?.what === 'skill'
  useEffect(() => {
    const missing = [...new Set([attackerName, targetName, ...(skillsOpen ? (plays?.skills ?? []).map((entry) => entry.skill?.character).filter((name) => rows.some((row) => row.name === name)) : [])])].filter((name): name is string => name !== undefined && !(name in views))
    if (missing.length === 0) return
    let alive = true
    void Promise.all(missing.map((name) => window.wb.getCharacter(gameId, name).catch(() => null))).then((list) => {
      if (!alive) return
      setViews((current) => ({ ...current, ...Object.fromEntries(missing.map((name, index) => [name, list[index]])) }))
    })
    return () => {
      alive = false
    }
  }, [gameId, attackerName, targetName, views, skillsOpen, plays, rows])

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
  const aMotion = skill ? findSkillMotion(aView?.motions, skill.motion) ?? null : pickMotion(aView, actor, 'attacker')
  const tMotion = pickMotion(tView, target, 'target')
  const frameCount = aMotion?.sheet.frameCount ?? 1
  const hitFrame = skill ? Math.min(skill.hitFrame, frameCount - 1)
    : draft?.hit !== undefined ? draft.hit : hitChoice === null ? defaultHitFrame(frameCount, aMotion?.frameIntents) : Math.max(0, Math.min(frameCount - 1, hitChoice))
  const inSkill = skill !== null && trial !== null && trial.id === skill.id
  const trialDirty = inSkill && trial !== null && (JSON.stringify(profileToStaging(trial.A)) !== trial.saved || JSON.stringify(profileToStaging(trial.B)) !== trial.saved)
  useUnsaved(`trial:${skill?.id ?? ''}`, `자유 실험의 스킬 ‘${skill?.name ?? ''}’ 시험 값(저장 안 함)`, trialDirty, { gameId, tab: 'skills', gymMode: 'effects' })
  const profile = inSkill ? trial[slot] : lab[slot]
  const shownProfile = useMemo(() => draft?.values ? { ...profile, ...draft.values } : profile, [profile, draft])
  const initialEffect = playLocation?.kind === 'effect' ? effects.get(playLocation.id) : undefined
  const trialEffects = useMemo(() => effectDraft ?? (initialEffect ? [trialEffectRef(initialEffect, hitFrame)] : []), [effectDraft, initialEffect, hitFrame])
  const shownRefs = draft?.refs ?? trialEffects
  const reactionKey = skill?.combat?.reaction ?? 'light'
  const reactions = reactionDraft && reactionDraft.name === tView?.name ? reactionDraft.reactions : targetReactions(tView)
  const reactionMotion = tView?.motions.find((motion) => motion.name === reactions[showDeath ? 'death' : reactionKey])

  const play: StagePlay | null = useMemo(() => {
    if (skill) return { skill, effects, sheets }
    if (shownRefs.length && actor && aMotion) {
      return { skill: trialSkill(shownRefs, actor.name, aMotion.name, frameCount, hitFrame, profileToStaging(shownProfile)), effects, sheets }
    }
    return null
  }, [skill, effects, sheets, shownRefs, actor, aMotion, frameCount, hitFrame, shownProfile])

  const step: LabStep = { lab, trial, refs: effectDraft, hit: hitChoice, attacker, target, slot }
  const mark = (): void => setSteps(({ back }) => ({ back: [...back.slice(-99), step], forth: [] }))
  const walk = (from: 'back' | 'forth', to: 'back' | 'forth'): void => {
    const next = steps[from].at(-1)
    if (!next) return
    setSteps({ ...steps, [from]: steps[from].slice(0, -1), [to]: [...steps[to], step] })
    setLab(next.lab)
    // What the skill's file holds is not undone.
    setTrial((current) => next.trial && current?.id === next.trial.id ? { ...next.trial, saved: current.saved } : current)
    setEffectDraft(next.refs)
    setHitChoice(next.hit)
    setAttacker(next.attacker)
    setTarget(next.target)
    setSlot(next.slot)
  }
  const undoRef = useRef(walk)
  undoRef.current = walk
  useEffect(() => {
    const down = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== 'KeyZ' || isEditableTarget(event.target)) return
      event.preventDefault()
      if (event.shiftKey) undoRef.current('forth', 'back'); else undoRef.current('back', 'forth')
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  /** One pull, key or number: one step to undo. */
  const change = ({ values, refs, hit }: LabEdit): void => {
    if (!refs && (!values || Object.entries(values).every(([key, value]) => profile[key as keyof EffectProfile] === value)) && (hit === undefined || hit === hitFrame)) return
    mark()
    if (values && inSkill) setTrial((current) => current ? { ...current, [slot]: { ...current[slot], ...values } } : current)
    if (values && !inSkill) setLab((current) => ({ ...current, [slot]: { ...current[slot], ...values } }))
    if (refs) setEffectDraft(refs)
    if (hit !== undefined) setHitChoice(hit)
  }

  const applyProfile = (next: EffectProfile): void => {
    mark()
    if (inSkill) setTrial((current) => current ? { ...current, [slot]: { ...stagingToProfile(profileToStaging(next)) } } : current)
    else setLab((current) => ({ ...current, [slot]: { ...next } }))
  }
  const copyOther = (): void => {
    mark()
    const other = slot === 'A' ? 'B' : 'A'
    if (inSkill) setTrial((current) => current ? { ...current, [slot]: { ...current[other] } } : current)
    else setLab((current) => ({ ...current, [slot]: { ...current[other] } }))
  }
  const pickActor = (role: 'attacker' | 'target', next: ActorPick): void => {
    mark()
    if (role === 'attacker') {
      if (next.name !== actor?.name) setSavedWeapon(null)
      setHitChoice(null)
      setAttacker(next)
    } else setTarget(next)
  }

  const save = async (name: string, memo: string, pick: Slot): Promise<void> => {
    if (!actor || !target || !aMotion || !tMotion) throw new Error('캐릭터 읽기 전')
    if (equipmentLoading || equipmentError) throw new Error(equipmentError || '공격자 장비 읽는 중')
    const equipped = heldItem?.name ?? savedWeaponName
    const entry: LabDraft = { ...loadedEntry, equip: equipped ? { attacker: equipped } : undefined, name, memo: memo.trim(), pick, A: { ...lab.A }, B: { ...lab.B }, scene, seed, hitFrame,
      attacker: { ...actor, motion: aMotion.name }, target: { ...target, motion: tMotion.name }, savedAt: new Date().toISOString(), effects: trialEffects }
    const result = await window.wb.labSave(gameId, entry)
    if (!result.ok) throw new Error(result.message)
    setSaved((current) => [{ ...entry, version: 1, id: result.id }, ...current.filter((item) => item.id !== result.id)])
  }
  const load = (item: LabEntry): void => {
    setSteps({ back: [], forth: [] })
    setPop(null)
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
    setNotice(missing.length ? `“${item.name}” 연출 값 불러옴 · ${missing.join(', ')} 에셋 없음 · 공격자·피격자는 그대로` : `“${item.name}” 불러옴`)
  }
  const remove = async (item: LabEntry): Promise<void> => {
    setSaveNotice('')
    try {
      const result = await window.wb.labDelete(gameId, item.id)
      if (!result.ok) throw new Error(result.message)
      setSaved((current) => current.filter(({ id }) => id !== item.id))
      setNotice(`“${item.name}” 지움`)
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
    if (!bundle || !goal) { setHeadNotice('캐릭터 읽기 전 · 실험 만들기 안 됨'); return }
    setHeadNotice('')
    onExperiment({ name, kind: 'staging', targetLabel: skill ? `스킬 ${skill.name}` : `${label(rows, bundle.skill.character)} ${bundle.skill.motion}`, importedFrom,
      staging: { bundle, conditions: { target: goal, attackerFacesLeft: conditions?.attacker.facesLeft ?? actor?.facesLeft ?? false, scene: conditions?.scene ?? scene, seed: conditions?.seed ?? seed } } })
  }

  const saveSkillStaging = async (asNew: string | null): Promise<string> => {
    if (!skill || !trial) return '스킬 고르기 전'
    const staging: SkillStaging = profileToStaging(trial[slot])
    if (skill.version === 1) return '옛 형식 · 스킬 편집에서 공격 방식 고르기'
    const result = asNew === null ? await window.wb.saveSkill(gameId, { ...skill, staging })
      : await window.wb.createSkill(gameId, { ...skill, name: asNew.trim() || `${skill.name} ${slot}`.slice(0, 40), staging })
    if (!result.ok) return `저장 실패 · ${result.message}`
    if (asNew === null) setTrial({ id: skill.id, A: trial.A, B: trial.B, saved: JSON.stringify(staging) })
    return asNew === null ? `${slot} 값을 스킬 “${skill.name}”에 저장함 · 이펙트 에셋은 그대로` : `새 스킬 ${result.id}로 저장함`
  }

  // Enter = the 주 버튼 (저장 is a decision): not while typing, on a focused control, in an open menu,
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
  if (!loaded) return shell(<p role="status" className="caption"><Spinner />등록 에셋 읽는 중…</p>)
  if (rows.length === 0) return shell(<><h2 className="h-section">캐릭터 없음</h2><p className="secondary">에셋에서 캐릭터 완성 → 게임에 넣기</p></>)

  const aTitle = actor ? label(rows, actor.name) : ''
  const tTitle = target ? label(rows, target.name) : ''
  const skillProblem = skillId && !skill ? (skillEntry?.problem ?? '스킬 파일 없음') : skill && !aMotion && actor && actor.name in views ? `스킬의 캐릭터·동작(${label(rows, skill.character)} ${skill.motion}) 없음` : null
  const missingEffects = skillEntry?.missing ?? []
  const waiting = skillProblem ?? (aView === null && actor && actor.name in views ? `${aTitle} 읽기 실패` : null)
  const validSkills = (plays?.skills ?? []).filter((entry) => entry.skill)
  const shownLab: LabState = inSkill ? { version: 1, A: trial.A, B: trial.B } : lab
  const usesEffects = trialEffects.length > 0
  const visible = (spec: ParamSpec): boolean => (!inSkill && !usesEffects) || STAGING_KEYS.has(spec.key)
  const diffCount = differingParams(shownLab.A, shownLab.B).filter(visible).length
  /** What A and B start from, so 「A와 다른 값」 says what is compared: a preset's name, or 직접 고침 once changed. */
  const presetOf = (profile: EffectProfile): string => PRESETS.find((preset) => differingParams(preset.profile, profile).length === 0)?.name ?? '직접 고침'
  const switchSlot = (): void => setSlot((current) => current === 'A' ? 'B' : 'A')

  // FX-Lab.dc.html: the 주 버튼 saves (the values here, or B into the skill). It shows the 저장 tab, closing the help
  // that would hide it; its result is also at the side panel's top.
  const saveHere = (): void => {
    closeHelp?.()
    setSideTab('save')
    if (!libraryReady || saving) return
    const name = saveForm.name.trim()
    const problem = !name ? '이름 적기 전' : saved.some((item) => item.name === name) ? '같은 이름의 실험 있음' : ''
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
    ...(actor && aMotion ? [{ label: '에셋에서 컷 보기', onSelect: () => onAsset({ name: actor.name, motion: aMotion.name, frame: playhead.frame }) }] : []),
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
    <div className="view-seg" role="group" aria-label={`${slot}에 프리셋 적용`}>
      {PRESETS.map((preset) => <Button key={preset.name} variant="segment" pressed={differingParams(preset.profile, profile).filter(visible).length === 0} onClick={() => applyProfile(preset.profile)}>{preset.name}</Button>)}
    </div>
    <span className="view-gap" />
    <div className="view-seg" role="group" aria-label="보고 고칠 쪽">
      <span className="view-seg-label">보고 고칠 쪽</span>
      {(['A', 'B'] as const).map((key) => <Button key={key} variant="segment" pressed={slot === key} onClick={() => setSlot(key)}>{key}</Button>)}
      <Keycap>X</Keycap>
    </div>
    <label className="fx-check" title="한 번 끝날 때마다 A와 B 번갈아 보기"><input type="checkbox" checked={alternate} onChange={(event) => setAlternate(event.target.checked)} aria-label="한 번 끝날 때마다 A와 B 번갈아 보기" />번갈아 보기</label>
    <Button variant="icon" icon={<Icon name="undo" />} aria-label="되돌리기" title="되돌리기 ⌘Z" disabled={!steps.back.length} onClick={() => walk('back', 'forth')} />
    <Button variant="icon" icon={<Icon name="redo" />} aria-label="다시 하기" title="다시 하기 ⇧⌘Z" disabled={!steps.forth.length} onClick={() => walk('forth', 'back')} />
    <Button variant="text" aria-pressed={sideTab !== null} onClick={() => setSideTab(sideTab ? null : 'ab')}>비교·저장</Button>
  </>
  const other = shownLab[slot === 'A' ? 'B' : 'A']
  const press = (what: LabPop, node: Element): void => {
    const { left, right, top, bottom } = node.getBoundingClientRect()
    setPop({ what, x: (left + right) / 2, y: typeof what === 'object' ? top : Math.min(bottom, top + 60) })
  }
  const closePop = (): void => setPop(null)
  const pickSkill = (id: string | null): void => { closePop(); setSteps({ back: [], forth: [] }); setSkillId(id); setLoadNonce((n) => n + 1) }
  const addEffect = (id: string | undefined): void => {
    closePop()
    const effect = id && effects.get(id)
    if (effect && trialEffects.length < 16) change({ refs: [...trialEffects, trialEffectRef(effect, hitFrame)] })
  }
  const popTitle = (what: LabPop): string => typeof what === 'object' ? '이펙트' : { skill: '스킬 고르기', attacker: '공격자', target: '피격자', add: '이펙트 붙이기' }[what]
  const popBody = (what: LabPop): ReactNode => {
    if (typeof what === 'object') return play && plays && <EffectPop skill={play.skill} index={what.effect} plays={plays} effects={effects} motion={aMotion} change={(next) => change({ refs: next(play.skill).effects })} close={closePop} onOpen={(id) => onPlayAsset({ kind: 'effect', id })} />
    if (what === 'add') return plays && <PicturePop title="이펙트 붙이기" plays={plays} none={false} onPick={addEffect} />
    if (what === 'skill') return <div className="ss-pop-column" role="group" aria-label="스킬">
      <div className="ss-pop-row"><button type="button" aria-pressed={!skillId} onClick={() => pickSkill(null)}>스킬 없이 시험</button>
        {skill && <button type="button" onClick={() => onPlayAsset({ kind: 'skill', id: skill.id })}>스킬 편집</button>}</div>
      <div className="ss-pop-row">{validSkills.map((entry) => entry.skill && <SkillPick key={entry.id} skill={entry.skill} view={views[entry.skill.character] ?? null} on={entry.id === skillId} onPick={() => pickSkill(entry.id)} />)}</div></div>
    if (what === 'attacker') return skill
      ? <div className="ss-pop-row"><span className="cs-pop-text">{aTitle} · {skill.motion} · 맞는 컷 {skill.hitFrame + 1} · 스킬에서 읽음</span>
        {aView && !aMotion && <button type="button" onClick={() => onRequestMotion(aView.name, skill.motion)}>{skill.motion} 동작 만드는 곳 보기</button>}<button type="button" onClick={() => onPlayAsset({ kind: 'skill', id: skill.id })}>스킬 편집</button></div>
      : actor && <ActorPop title="공격자" rows={rows} pick={actor} view={aView} motion={aMotion} onPick={(next) => pickActor('attacker', next)} onRequestMotion={onRequestMotion} />
    return target && <ActorPop title="피격자" rows={rows} pick={target} view={tView} motion={tMotion} onRequestMotion={onRequestMotion} onPick={(next) => { if (next.name !== target.name) setReactionDraft(null); pickActor('target', next) }}>
      {tView && <ReactionPicks key={tView.name} gameId={gameId} target={tView} reactions={reactions} reaction={reactionKey}
        onChange={(value) => setReactionDraft({ name: tView.name, reactions: value })}
        onSaved={(name, value) => setViews((current) => current[name] ? { ...current, [name]: { ...current[name], reactions: value, reactionWarnings: [] } } : current)}
        onRequestMotion={onRequestMotion} />}
    </ActorPop>
  }
  const edit = { draft: setDraft, change }
  const keptRefs = skill ? null : trialEffects
  const tools = <div className="ss-statuses" role="group" aria-label="장면 고르기">
    <button type="button" aria-label={`스킬 ${skill?.name ?? '없이 시험'}`} onClick={(event) => press('skill', event.currentTarget)}><Tool d="M4 20 16 8M13 5l6 6M6 14l4 4" /><span>스킬</span></button>
    <button type="button" onClick={(event) => press('attacker', event.currentTarget)}><Tool d="M9 7a3 3 0 1 0 0-.1M4 20c0-5 2-8 5-8s5 3 5 8M15 12h6M18 9l3 3-3 3" /><span>공격자</span></button>
    <button type="button" onClick={(event) => press('target', event.currentTarget)}><Tool d="M15 7a3 3 0 1 0 0-.1M10 20c0-5 2-8 5-8s5 3 5 8M3 9l4 3-4 3" /><span>피격자</span></button>
    {!skill && <button type="button" disabled={trialEffects.length >= 16} onClick={(event) => press('add', event.currentTarget)}><Tool d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" /><span>이펙트</span></button>}
  </div>
  const warnings = [headNotice, saveNotice, migrationNotice, ...labProblems, storeFailed ? '연출 값 저장 실패' : null, frame.problem, skillProblem,
    missingEffects.length ? `없는 이펙트 · ${missingEffects.join(', ')} · 스킬 화면에서 다시 고르기` : null].filter((item): item is string => Boolean(item))
  const seen = seenNotice === warnings.join()
  const stage = <div className="sk-stage-col sk-stage-app fx-lab-stage ss-root" onKeyDown={(event) => { if (event.key === 'Escape') closePop() }}>
    <StageView playhead={playhead}
      cast={{ attacker: actor && aMotion ? { title: aTitle, motion: aMotion, facesLeft: actor.facesLeft, item: heldItem, gameId } : null,
        target: target && tMotion ? { title: tTitle, motion: tMotion, facesLeft: target.facesLeft } : null, waiting, hitFrame, reaction: { motion: reactionMotion, hold: showDeath } }}
      show={{ scene, seed, profile: shownProfile, play, seekKey: `${actor?.name}|${aMotion?.name}|${hitFrame}|${loadNonce}|${reactionMotion?.name}|${showDeath}`, showHitbox: skill !== null }}
      sound={{ on: soundOn, onSound: sound.play }}
      extras={{ slot, alternate, onWrap: switchSlot, onSwap: switchSlot,
        over: (context) => <LabHandles stage={context} playhead={playhead} attack={aMotion} item={heldItem} names={{ attacker: aTitle, target: tTitle }} kept={{ profile, refs: keptRefs }} shown={shownProfile} other={other}
          free={!skill && !trialEffects.length} edit={edit} onActor={press} onEffect={(index, node) => press({ effect: index }, node)} />,
        renderTimeline: ({ tl, profile: played, cursorRef, windows, sounds, phase, onSeek, onFrame }) => <TimelineView playhead={playhead} tl={tl} profile={played} cursorRef={cursorRef} play={play} windows={windows} phase={phase}
          sound={{ on: soundOn, windows: sounds, attachedOn: false }} nav={{ onSeek, onFrame }}
          edit={{ ...edit, kept: { profile, refs: keptRefs, hit: !skill }, other: { slot: slot === 'A' ? 'B' : 'A', profile: other }, press: (index, node) => press({ effect: index }, node) }} />,
        // The timeline is the strip under the play line (FX-Lab.dc.html): one tab, the legend at its right.
        under: (timeline) => <>
          <p className="caption fx-reaction-note" role="status">{scene === 'hit' && tView && !reactionMotion
            ? (showDeath ? '쓰러짐 동작 없음' : '피격 동작 없음') : ''}</p>
          <section className="sk-under" aria-label="무대 아래">
            <div className="sk-under-bar"><span className="view-tab" aria-current="true">타임라인</span><span className="view-gap" />
              {!skill && !trialEffects.length && <LabCounts profile={shownProfile} change={change} />}
              <StageNumber text={`모양 ${seed}`} value={seed} label="시드" onValue={(value) => setSeed(Math.max(0, Math.min(99999, Math.round(value))))} />
              <Button variant="text" title="파편과 먼지가 튀는 모양을 바꿉니다" onClick={() => setSeed((value) => (value * 48271 + 11) % 99991)}>다른 모양</Button>
              <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) sound.unlock(); setSoundOn(event.target.checked) }} />소리 내기</label>
              <Button variant="text" onClick={() => { sound.unlock(); sound.play(profile.volume) }}>소리 듣기</Button>
              {sound.problem && <span className="caption" role="alert">{sound.problem}</span>}</div>
            <div className="sk-under-panels"><div className="sk-under-body">{timeline}</div></div>
          </section>
        </> }} />
    {tools}
    {!sideTab && warnings.length > 0 && !seen && <div className="ss-notice" role="alert">{warnings.map((text) => <p key={text}>{text}</p>)}<Button variant="text" onClick={() => setSeenNotice(warnings.join())}>닫기</Button></div>}
    {pop && <Pop key={popTitle(pop.what)} pop={{ x: pop.x, y: pop.y, above: typeof pop.what === 'object', label: popTitle(pop.what), content: popBody(pop.what) }} onClose={closePop} />}
  </div>
  const sideHead = <div className="view-tabs" role="group" aria-label="옆 패널 탭">
    {LAB_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={sideTab === item.id} onClick={() => setSideTab(item.id)}>{item.label}</button>)}
  </div>
  const side = <div className="review-side fx-lab-side">
    {/* Both tabs stay mounted, so a name or memo being written survives a switch. */}
    <LabSide saved={saved} trialEffectCount={trialEffects.length} lab={shownLab} slot={slot} tab={sideTab} notice={notice}
      context={{ scene, seed, hitFrame, attacker: actor && aMotion ? `${aTitle} ${aMotion.name}` : '', target: target && tMotion ? `${tTitle} ${tMotion.name}` : '' }}
      skill={inSkill && skill ? { name: skill.name } : null}
      saveForm={saveForm} onSaveForm={(change) => {
        if (change.name !== undefined) setSaveNotice('')
        setSaveForm((form) => ({ ...form, ...change }))
      }} onSaveHere={saveHere}
      skillSave={{ name: skillName, notice: skillNotice, onName: setSkillName, onSaveNew: () => saveToSkill(skillName) }}
      onSlot={setSlot} onCopy={copyOther}
      onLoad={load} onRemove={(item) => void remove(item)}
      onImport={(item) => experimentFrom(item[item.pick], item.name, { local: item.name, savedAt: item.savedAt }, item)} />
  </div>
  return <ReviewLayout rootLabel="연출 실험" label="연출 무대" wide hideSide={sideTab === null} head={head} view={view} stage={stage} sideHead={sideHead} side={side}
    notice={sideTab && warnings.length ? <>{warnings.map((text) => <p key={text}>{text}</p>)}</> : undefined} />
}

const Tool = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

const savedText = (name: string): string => `“${name}” 저장함 · gym/lab`

// ───────────────────────── Side panel ─────────────────────────

interface SkillPanel { name: string }

/** What the 저장 tab is writing; the 화면 머리's 값 저장 reads it too. */
export interface SaveForm { name: string; memo: string; pick: Slot | null; problem: string }

type LabTab = 'ab' | 'save'
const LAB_TABS: readonly { id: LabTab; label: string }[] = [{ id: 'ab', label: 'A/B' }, { id: 'save', label: '저장' }]

/** The sentences 자유 실험 shows in "?" (FX-Lab.dc.html). */
export const LAB_HELP: ScreenHelp = { topic: 'skill', items: [
  '앱 미리보기 · 실제 충돌 계산 없이 맞음이나 빗나감으로 보여 줌 · 빗나감은 닿기 전에 멈춤',
  'A와 B는 연출 값만 다름 · X로 고칠 쪽 바꾸기',
  '스킬 고르기 → 공격자·동작·맞는 컷·이펙트를 스킬에서 읽음 → 값 바꿔 보기 → 스킬에 저장(이펙트 에셋과 배치는 그대로)',
  '붙인 이펙트 없으면 기본 고리·먼지·파편·잔상',
  '같은 시드 = 같은 파편과 먼지 모양',
  '소리 = 앱 임시 타격음 · 가져온 소리와 Godot 소리는 안 남',
  '그림의 화살표와 고리, 타임라인의 막대 끝과 점을 끌어 고치기 · 화살표 키로도 옮김 · 숫자를 누르면 적기 · Delete로 끄기',
  '타임라인 · 폭 = 실제 시간 · 빗금 = 타격 정지 · 점선 = 마지막 자세 유지',
  'Space 재생·일시정지 · ← → 프레임 · Home 처음 · X A/B 전환'
] }

interface SideProps {
  saved: LabEntry[]
  trialEffectCount: number
  lab: LabState
  slot: Slot
  tab: LabTab | null
  notice: string
  context: { scene: Scene; seed: number; hitFrame: number; attacker: string; target: string }
  /** A skill is playing: only its staging values are adjustable and saving writes the skill file explicitly. */
  skill: SkillPanel | null
  saveForm: SaveForm
  onSaveForm: (change: Partial<SaveForm>) => void
  onSaveHere: () => void
  skillSave: { name: string; notice: string; onName: (name: string) => void; onSaveNew: () => void }
  onSlot: (slot: Slot) => void
  onCopy: () => void
  onLoad: (item: LabEntry) => void
  onRemove: (item: LabEntry) => void
  onImport: (item: LabEntry) => void
}

const slotSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 파편 ${profile.particles}개`
const skillSummary = (profile: EffectProfile): string => `정지 ${profile.hitstop}ms · 밀림 ${profile.knockback}px · 번쩍임 ${profile.flash}ms`
const shown = (spec: ParamSpec, profile: EffectProfile): string => spec.toggle && !profile[spec.toggle] ? '끔' : formatValue(spec, profile[spec.key])

/** The side panel's tabs A/B and 저장. */
function LabSide(props: SideProps) {
  const { lab, slot, context, skill, tab, saveForm } = props
  const visible = (spec: ParamSpec): boolean => (!skill && props.trialEffectCount === 0) || STAGING_KEYS.has(spec.key)
  const diff = differingParams(lab.A, lab.B).filter(visible)
  const chosen = saveForm.pick ?? slot
  const summary = skill || props.trialEffectCount > 0 ? skillSummary : slotSummary
  return <>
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
      <p className="caption">화면 머리 「{slot} 값을 스킬에 저장」 → 스킬 “{skill.name}” 연출 값을 덮어씀</p>
      <label className="fx-row"><span className="fx-lbl">새 이름</span><input className="input" aria-label="새 스킬 이름" maxLength={40} value={props.skillSave.name} placeholder={`${skill.name} ${slot}`} onChange={(event) => props.skillSave.onName(event.target.value)} /></label>
      <div><Button onClick={props.skillSave.onSaveNew}>새 스킬로 저장</Button> <span className="caption">원본 스킬은 그대로</span></div>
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
        <p className="caption">저장되는 것: 이름, A·B 연출 값, 고른 쪽, 장면 {context.scene === 'hit' ? '맞음' : '빗나감'}, 공격자 {context.attacker} 맞는 컷 {context.hitFrame + 1}, 피격자 {context.target}, 시드 {context.seed}, 이펙트 목록, 메모 · 위치 gym/lab</p>
        <p className="caption" role="status">{props.notice}</p>
        {props.saved.length > 0 && <div className="fx-saved"><h3 className="fx-lbl">저장한 값 {props.saved.length}</h3>
          <ul>{props.saved.map((item) => <li key={item.id} className="fx-saved-item">
            <div className="fx-saved-top"><b>{item.name}</b><span className="caption">고른 쪽 {item.pick}</span><span className="fx-grow" />
              <Button variant="text" onClick={() => props.onLoad(item)} aria-label={`${item.name} 불러오기`}>불러오기</Button>
              <Button variant="text" onClick={() => props.onRemove(item)} aria-label={`${item.name} 지우기`}>지우기</Button></div>
            <div className="caption">{item.scene === 'hit' ? '맞음' : '빗나감'} · {item.attacker.name} {item.attacker.motion} 맞는 컷 {item.hitFrame + 1} → {item.target.name} {item.target.motion} · 시드 {item.seed}</div>
            <div className="caption">A {slotSummary(item.A)} / B {slotSummary(item.B)}</div>
            {item.memo && <div className="fx-saved-memo">{item.memo}</div>}
            <Button variant="text" className="fx-asset-link" onClick={() => props.onImport(item)} aria-label={`${item.name} 값으로 에이전트와 다듬기`}>이 값으로 에이전트와 다듬기</Button>
          </li>)}</ul></div>}
      </section>}
  </>
}
