import { useGameLabel } from '../../gameLabel'
import type { RejoinAnswers, RejoinMotion, RejoinPrompt } from '../../../shared/aixelImport'
import { rejoinProblem } from '../../../shared/aixelRejoin'
import { frameAt } from '../../../shared/combat'
import type { GameMapRoom } from '../../../shared/maker/gameMap'
import { PortraitPreview, type Expression } from '../Portrait'
import { createContext, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type {
  AixelStrike, AixelStrikePicks, AixelFileCompare, AixelGameValues, AixelImageRef, AixelImportAnswer, AixelImportChoice, AixelImportPlan, AixelImportResult, AixelMotionPair,
  AixelLibraryEntry, AixelNotices, AixelRoomMaterial, AixelRoomTarget, AixelSource
} from '../../../shared/aixelImport'
import { statePick, setMotion } from '../../../shared/characterStage'
import { directionChoice, idleMotion } from '../../../shared/motionUse'
import { DIRECTION_LABELS, directionPicture, isBasePicture } from '../../../shared/animation'
import { useCombatView } from '../../gym/combatPlayback'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'
import { useCharacterGame } from '../character/useCharacterGame'
import type { AssetRole, DirectionId, SpriteSheet } from '../../../shared/types'
import type { AixelFolderSummary, AixelLibraryScreen } from '../../../shared/aixelScreen'
import { findMotionFor, MOTION_USE_LABEL, motionUse } from '../../motionUse'
import { STRIKE_ACTION, aixelBundleLabel, TRAIL_KIND_LABEL, TRAIL_PART_LABEL, trailPartName, usesAixelRoomFormat, WALK_PART_LABEL } from '../../../shared/aixelImport'
import { fitBodyBoxes } from '../../../shared/bodyBox'
import type { FrameBox } from '../../../shared/combat'
import { errorText } from '../../input'
import { playerCuts } from './playerClock'
import { answerAllowed, carryAnswers } from './carry'
import { AixelOpenButton, AixelRecoveryNotice } from './entry'
import './aixel-import.css'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { formatGameScale } from '../assetScale'
import { EffectThumb } from '../play/EffectThumb'
import { ComparisonDivider } from '../maker/ComparisonDivider'

const KIND_LABEL: Record<AixelLibraryEntry['kind'], string> = {
  character: '캐릭터', item: '아이템', prop: '소품', material: '재질', tileset: '타일셋', wall: '벽 세트', effect: '이펙트', 'effect-set': '스킬 그림 묶음', background: '배경', ui: 'UI'
}
const CHIP: Partial<Record<AixelLibraryEntry['status'], string>> = { newer: '새 묶음', new: '새로' }
type Filter = ImportFilter
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: '모두' }, { id: 'newer', label: '새 묶음' }, { id: 'new', label: '새로' }, { id: 'same', label: '같은 묶음' }]
const ROLES: { id: AssetRole | null; label: string }[] = [{ id: 'player', label: '주인공' }, { id: 'enemy', label: '적' }, { id: 'boss', label: '보스' }, { id: 'portrait', label: '대화 초상화' }, { id: null, label: '안 정함' }]

const when = (iso: string | null): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hour = d.getHours()
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}시 ${d.getMinutes()}분`
}
const day = (iso: string | null): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`
}

const roleLabel = (role: AssetRole | null): string => ROLES.find((option) => option.id === role)?.label ?? '안 정함'
const dated = (iso: string | null, action: string): string => {
  const date = day(iso)
  return date ? ` (${date} ${action})` : ''
}

/**
 * The left list: entries with this game's profile first, an effect a listed 스킬 그림 묶음 carries right under that set
 * (1-6), then entries made without a profile under their own heading (1-2). `row: null` is that heading. The cells of a
 * 문틀 벌 sit together under a line for the set (`doorSet`, B08), where the first of them would be.
 */
export function listOrder(rows: AixelLibraryEntry[]): { row: AixelLibraryEntry | null; group?: 'no-profile'; doorSet?: { assetId: string; name: string } }[] {
  const listed = new Set(rows.map((row) => row.source.assetId))
  const child = (row: AixelLibraryEntry): boolean => !!row.partOf && listed.has(row.partOf.assetId)
  const out: { row: AixelLibraryEntry | null; group?: 'no-profile'; doorSet?: { assetId: string; name: string } }[] = []
  const add = (list: AixelLibraryEntry[]): void => {
    const sets = new Set<string>()
    for (const row of list.filter((row) => !child(row))) {
      if (row.doorSet) {
        if (sets.has(row.doorSet.assetId)) continue
        sets.add(row.doorSet.assetId)
        out.push({ row: null, doorSet: row.doorSet })
        for (const cell of list.filter((other) => other.doorSet?.assetId === row.doorSet?.assetId)) out.push({ row: cell })
        continue
      }
      out.push({ row })
      for (const inner of rows.filter((other) => other.partOf?.assetId === row.source.assetId)) out.push({ row: inner })
    }
  }
  add(rows.filter((row) => row.profile !== null))
  const none = rows.filter((row) => row.profile === null)
  if (none.length) out.push({ row: null, group: 'no-profile' })
  add(none)
  return out
}

/** How many cells of a 문틀 벌 the game has, of those the library holds, and the new ones still to bring in. */
export function doorSetCount(entries: AixelLibraryEntry[], set: string): { installed: number; total: number; missing: AixelLibraryEntry[] } {
  const cells = entries.filter((row) => row.doorSet?.assetId === set)
  return { installed: cells.filter((row) => row.installed).length, total: cells.length, missing: cells.filter((row) => row.status === 'new') }
}

/**
 * What 「한꺼번에 가져오기」 takes, in order: new 스킬 그림 묶음 first (they carry their effects), the other new bundles,
 * then newer room materials. New characters stay out: their role and scale are checked one by one.
 */
export function batchPlan(entries: AixelLibraryEntry[]): { ordered: AixelLibraryEntry[]; fresh: number; updates: number; characters: string[] } {
  const fresh = entries.filter((row) => row.status === 'new')
  const updates = entries.filter((row) => row.status === 'newer' && usesAixelRoomFormat(row.kind))
  const sets = fresh.filter((row) => row.kind === 'effect-set')
  const others = fresh.filter((row) => row.kind !== 'effect-set' && row.kind !== 'character')
  return {
    ordered: [...sets, ...others, ...updates], fresh: sets.length + others.length, updates: updates.length,
    characters: fresh.filter((row) => row.kind === 'character').map((row) => row.source.assetId)
  }
}

/** After a new character is imported, the next new character to check (its role and scale are set one by one), or none. */
export function nextCharacter(entries: AixelLibraryEntry[], imported: string): string | null {
  if (!entries.some((row) => row.source.assetId === imported && row.status === 'new' && row.kind === 'character')) return null
  return entries.find((row) => row.status === 'new' && row.kind === 'character' && row.source.assetId !== imported)?.source.assetId ?? null
}

export type ImportFilter = 'all' | 'newer' | 'new' | 'same'
const inFilter = (row: AixelLibraryEntry, filter: ImportFilter): boolean => filter === 'all' || row.status === filter

/**
 * The entry the right side shows after a filter is picked: the one last picked on purpose when the list has it (s2-F09, W99:
 * an empty filter or a filter's own pick in between does not lose it, review b3), else the one shown while the list still
 * has it, else the list's first, else none.
 */
export function pickInFilter(entries: AixelLibraryEntry[], filter: ImportFilter, selected: string | null, remembered: string | null = null): string | null {
  const rows = entries.filter((row) => inFilter(row, filter))
  const has = (id: string | null): id is string => id !== null && rows.some((row) => row.source.assetId === id)
  if (has(remembered)) return remembered
  if (has(selected)) return selected
  return rows[0]?.source.assetId ?? null
}

/** s2-F15: when every bundle was made with another game's profile, the games they were sent for. */
export function otherProfilesLine(others: Extract<AixelLibraryScreen, { state: 'ready' }>['otherProfiles']): string {
  const counts = new Map<string, number>()
  for (const { profile } of others) counts.set(profile, (counts.get(profile) ?? 0) + 1)
  return ['다른 게임 프로필로 보낸 묶음만 있음', ...[...counts].map(([game, n]) => `「${game}」 ${n}개`)].join(' · ')
}

/**
 * 구성안 4: one warning stays open; two or more fold under their count. A bundle not brought in (blocked, failed,
 * a version to pick) is never a `warning` and stays open (review b2).
 */
export function warningsFold(problems: Pick<BatchProblem, 'text' | 'warning'>[]): { open: string[]; folded: string[] } {
  const warnings = problems.filter(({ warning }) => warning).map(({ text }) => text)
  const others = problems.filter(({ warning }) => !warning).map(({ text }) => text)
  return warnings.length >= 2 ? { open: others, folded: warnings } : { open: [...others, ...warnings], folded: [] }
}

/** The batch's problems under its button: open lines, then folded warnings, one per line (review b5). */
export function BatchWarnings({ problems }: { problems: Pick<BatchProblem, 'text' | 'warning'>[] }) {
  const { open, folded } = warningsFold(problems)
  return <>
    {open.map((text) => <span className="ai-warn" key={text}>{text}</span>)}
    {folded.length > 0 && <details className="ai-others">
      <summary className="ai-warn">경고 {folded.length}개</summary>
      <ul>{folded.map((text) => <li className="ai-warn" key={text}>{text}</li>)}</ul>
    </details>}
  </>
}

function ErrorDetails({ reason }: { reason: string }) {
  return <details className="ai-sub"><summary>오류 자세히</summary>{reason}</details>
}

const unreadablePlan = (plan: AixelImportPlan): boolean => plan.unreadableBundle === true
const sameSource = (a: AixelImportPlan['source'], b: AixelLibraryEntry['source']): boolean =>
  a.assetId === b.assetId && a.libraryId === b.libraryId

const planForEdition = (plan: AixelImportPlan | null, entry: AixelLibraryEntry | null): boolean =>
  plan !== null && entry !== null && sameSource(plan.source, entry.source) &&
  plan.source.exportVersion === entry.source.exportVersion

function blockedPlanText(plan: AixelImportPlan): string {
  const why = plan.why || '묶음을 가져올 수 없습니다.'
  const next = unreadablePlan(plan) ? 'aixel에서 고쳐 다시 보내기' : '문제를 해결한 뒤 다시 읽기'
  return `${why} · ${next}`
}

const rowName = (row: AixelLibraryEntry): string => row.installed?.displayName ?? row.name

/** `warning`: brought in, with something to know (a format warning); otherwise the bundle was not brought in. */
type BatchProblem = { text: string; blockedSource?: string; blockedVersion?: number; warning?: boolean }

const BundleSender = createContext('aixel')

function rowLine(entry: AixelLibraryEntry, sender: string): { versions: string; note: string } {
  const versions = `${sender} ${aixelBundleLabel(entry.source.exportVersion)} · ${entry.installed ? `게임 ${aixelBundleLabel(entry.installed.exportVersion)}` : '게임에 없음'}`
  if (entry.installed?.pendingHandEdit && (entry.status === 'same' || entry.status === 'newer')) {
    return { versions, note: `게임은 등록 그림 · ${sender} 묶음은 손질 그림` }
  }
  return { versions, note: entry.status === 'same' ? '같은 묶음' : entry.blockedWhy ?? '' }
}

/**
 * Loads a picture of the game or the library through the main process. `stamp` names the content (a file hash or a
 * read time): the same path saved again is loaded again.
 */
function useImage(gameId: string, ref: AixelImageRef | null, thumb = false, stamp: string | null = null): SpriteSheet | null {
  const [loaded, setLoaded] = useState<{ key: string; sheet: SpriteSheet | null } | null>(null)
  const key = ref ? JSON.stringify([gameId, ref, thumb, stamp]) : ''
  useEffect(() => {
    if (!ref) { setLoaded(null); return }
    let live = true
    window.wb.aixelImage(gameId, ref, thumb).then((sheet) => { if (live) setLoaded({ key, sheet }) },
      () => { if (live) setLoaded(null) })
    return () => { live = false }
    // The key covers the image request
  }, [key])
  return loaded?.key === key ? loaded.sheet : null
}

const pixelScale = (fit: number): number => fit < 1 ? fit : Math.floor(fit)

/** One frame of a sheet, scaled to fit `box` px. */
function Frame({ sheet, index = 0, box, dim, scale, smooth }: { sheet: SpriteSheet | null; index?: number; box: number; dim?: boolean; scale?: number; smooth?: boolean }) {
  if (!sheet) return <span className="ai-frame" style={{ width: box, height: box }} />
  const zoom = scale ?? pixelScale(box / Math.max(sheet.frameWidth, sheet.frameHeight))
  return <span className={`ai-frame${dim ? ' ai-dim' : ''}`} style={{ width: box, height: box }}>
    <span style={{ imageRendering: smooth || sheet.display === 'smooth' ? 'auto' : undefined, width: sheet.frameWidth * zoom, height: sheet.frameHeight * zoom, backgroundImage: `url(${sheet.image})`,
      backgroundSize: `${sheet.sheetWidth * zoom}px ${sheet.sheetHeight * zoom}px`, backgroundPosition: `${-index * sheet.frameWidth * zoom}px 0` }} />
  </span>
}

function Thumb({ gameId, entry, stamp }: { gameId: string; entry: AixelLibraryEntry; stamp: string }) {
  const sheet = useImage(gameId, entry.thumbnail, true, stamp)
  if (entry.effect) return <EffectRowThumb gameId={gameId} effect={entry.effect} stamp={stamp} />
  return <Frame sheet={sheet} box={64} smooth={entry.thumbnail?.smooth} />
}

/**
 * Effect thumbnails read their sheets one row at a time, so an import plan asked meanwhile waits behind one row at
 * most (24 big 스킬 그림 묶음 held a plan back for seconds).
 */
let thumbTurn: Promise<unknown> = Promise.resolve()
/** An import plan being read, and a moment after it to draw it: thumbnail turns wait for it. */
let planShown: Promise<unknown> = Promise.resolve()
function inTurn<T>(load: () => Promise<T>): Promise<T> {
  const next = thumbTurn.then(async () => {
    for (let waited = planShown; ; waited = planShown) {
      await waited
      if (waited === planShown) break
    }
    return load()
  })
  thumbTurn = next.catch(() => undefined)
  return next
}
function holdThumbs(plan: Promise<unknown>): void {
  planShown = Promise.all([planShown, plan.catch(() => undefined)]).then(() => new Promise((done) => setTimeout(done, 100)))
}

/** True once the element has come into view, and from then on. */
function useSeen(ref: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || seen) return
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setSeen(true) })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, seen])
  return seen
}

/**
 * A value effect or a 스킬 그림 묶음 drawn like the asset list draws effects, in the same 64px box. Its sheets are
 * read only once the row is in view, in turn with the other rows.
 */
function EffectRowThumb({ gameId, effect, stamp }: { gameId: string; effect: NonNullable<AixelLibraryEntry['effect']>; stamp: string }) {
  const [images, setImages] = useState<{ sheet: string | null; layers: Record<string, string> } | null>(null)
  const box = useRef<HTMLSpanElement>(null)
  const seen = useSeen(box)
  const key = Object.entries(effect.sheets).flat().join('|')
  useEffect(() => {
    if (!seen) return
    let live = true
    const whole = (path: string) => window.wb.aixelImage(gameId, { path, frameWidth: 0, frameHeight: 0, frameCount: 1 }, false).catch(() => null)
    void inTurn(() => live
      ? Promise.all(Object.entries(effect.sheets).map(async ([file, path]) => [file, (await whole(path))?.image ?? null] as const))
      : Promise.resolve(null)).then((loaded) => {
      if (!live || !loaded) return
      const layers: Record<string, string> = {}
      for (const [file, image] of loaded) if (image && file !== 'sheet.png') layers[file] = image
      setImages({ sheet: loaded.find(([file]) => file === 'sheet.png')?.[1] ?? null, layers })
    })
    return () => { live = false }
    // The key covers the sheet paths
  }, [gameId, key, stamp, seen])
  return <span ref={box} className="ai-frame ai-effect-thumb" style={{ width: 64, height: 64 }}>
    {images && <EffectThumb effect={effect.file} sheet={images.sheet} layerImages={images.layers} size={58} transparent />}
  </span>
}

/** Fallback play time per frame when a motion has no durations (the asset list's 12 fps). */
const DEFAULT_FRAME_MS = 83

function RejoinPictures({ gameId, row }: { gameId: string; row: RejoinMotion }) {
  const game = useImage(gameId, row.game.image, false, row.id)
  const incoming = useImage(gameId, row.incoming.image, false, row.id)
  const [time, setTime] = useState(0)
  const times = (side: RejoinMotion['game']): number[] => side.times.length ? side.times :
    Array.from({ length: side.image?.frameCount ?? 1 }, () => DEFAULT_FRAME_MS)
  const left = times(row.game), right = times(row.incoming)
  const sum = (list: number[]) => list.reduce((a, b) => a + b)
  const period = Math.max(sum(left), sum(right))
  useEffect(() => {
    if (!game || !incoming || (game.frameCount === 1 && incoming.frameCount === 1)) return
    const start = performance.now()
    const timer = setInterval(() => setTime((performance.now() - start) % period), 33)
    return () => clearInterval(timer)
  }, [game, incoming, period])
  const show = (label: string, sheet: SpriteSheet | null, durations: number[], smooth: boolean) => <div>
    <span>{label}</span>
    <Frame sheet={sheet} smooth={smooth} box={138} index={frameAt(time * sum(durations) / period, durations)} />
    <span className="ai-sub">{durations.length}컷 · {sum(durations) / 1000}초</span>
  </div>
  const frames = right.length - left.length, ms = sum(right) - sum(left)
  const difference = [frames && Math.abs(frames) + '컷 ' + (frames > 0 ? '많음' : '적음'),
    ms && (Math.abs(ms) / 1000) + '초 ' + (ms > 0 ? '김' : '짧음')].filter(Boolean).join(' · ')
  return <div><div className="ai-rejoin-pictures">
    {show('게임 · ' + row.game.name, game, left, row.game.smooth)}
    {show('새 묶음 · ' + row.incoming.name, incoming, right, row.incoming.smooth)}
  </div>
    {difference && <span className="ai-sub">새 묶음이 {difference}</span>}
  </div>
}

function Rejoin({ gameId, prompt, given, onNext }: { gameId: string; prompt: RejoinPrompt; given: RejoinAnswers; onNext: (answers: RejoinAnswers) => void }) {
  // A motion that stays can hold a name the next one wanted. What was picked before that question stays picked.
  const [answers, setAnswers] = useState<RejoinAnswers>(() => Object.fromEntries(prompt.motions.flatMap(({ id }) => given[id] ? [[id, given[id]]] : [])))
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(answers)
    .flatMap(([id, answer]) => answer.pick === 'rename' ? [[id, answer.name]] : [])))
  const left = prompt.motions.filter(row => !answers[row.id] || rejoinProblem(prompt, row, answers)).length
  return <>
    <p className="ai-sub">같은 동작인지 확인할 기록이 없습니다. 두 그림을 보고 어떻게 받을지 고르세요.</p>
    {prompt.motions.map(row => {
      const { id } = row
      const name = names[id] ?? row.suggested
      const choose = (answer: RejoinAnswers[string]) => setAnswers(all => ({ ...all, [id]: answer }))
      const problem = rejoinProblem(prompt, row, answers)
      return <section className="ai-card" key={id}>
        <header><b>게임에 같은 이름이 있습니다 · {row.name}</b>
          {row.suffixes.length > 1 && <span className="ai-sub">{row.suffixes.length}방향 함께</span>}</header>
        <div className="ai-rejoin">
          <RejoinPictures gameId={gameId} row={row} />
          <div className="ai-rejoin-answers">
            <label><input type="radio" name={id} disabled={!!row.linkProblem} checked={answers[id]?.pick === 'link'} onChange={() => choose({ pick: 'link' })} />
              게임 것과 잇기<small>{row.linkProblem ?? '게임에서 고친 부분과 스킬을 다음 단계에서 확인합니다.'}</small></label>
            <label><input type="radio" name={id} checked={answers[id]?.pick === 'rename'} onChange={() => choose({ pick: 'rename', name })} />
              다른 이름으로 받기<small>두 동작을 모두 남깁니다.</small></label>
            {answers[id]?.pick === 'rename' && <input aria-label={row.name + ' 새 이름'} type="text" value={name} aria-invalid={!!problem}
              onChange={e => {
                const value = e.currentTarget.value
                setNames({ ...names, [id]: value })
                choose({ pick: 'rename', name: value })
              }} />}
            {problem && <span role="alert" className="ai-warn">{problem}</span>}
            <label><input type="radio" name={id} checked={answers[id]?.pick === 'skip'} onChange={() => choose({ pick: 'skip' })} />
              이번에는 받지 않기<small>{row.skipped && '지난번 선택 · '}다음 묶음에서 다시 묻습니다.</small></label>
          </div>
        </div>
      </section>
    })}
    <div className="ai-rejoin-next"><span className="ai-sub">{left ? left + '개 더 고르세요' : '아직 게임에는 반영되지 않았습니다.'}</span>
      <button className="ai-go" type="button" disabled={left > 0} onClick={() => onNext(answers)}>다음 단계에서 확인</button></div>
  </>
}

function motionLabel(name: string | null): string {
  const use = motionUse(name)
  return use ? MOTION_USE_LABEL[use] : name ?? ''
}

/** A choice's title also names the motion as the bundle does when the two differ: `idle` and `대기` can both be in one bundle. */
function choiceMotionLabel(name: string | null): string {
  const label = motionLabel(name)
  return name && name !== label ? `${label} · ${name}` : label
}

function Picked({ on }: { on: boolean }) {
  return <span aria-hidden="true" style={{ visibility: on ? undefined : 'hidden', whiteSpace: 'nowrap' }}> · 고름</span>
}

function MotionPlayer({ gameId, plan, compare }: {
  gameId: string; plan: AixelImportPlan; compare: boolean
}) {
  const sender = useContext(BundleSender)
  const playable = useMemo(() => plan.bundleSummary.motions
    .filter((motion) => motion.sheet && (motion.frames > 1 || findMotionFor([motion], 'idle') || (compare && motion.name !== '기준그림')))
    .map((motion) => ({ ...motion, file: compare ? plan.files.find((file) => file.images?.bundle?.path === motion.sheet?.path) : undefined })),
  [plan.bundleSummary.motions, plan.files, compare])
  const [picked, setPicked] = useState<string | null>(null)
  // A 모형 that comes in or gives way is what there is to look at first.
  const motion = playable.find((m) => m.name === picked)
    ?? playable.find((m) => m.model || plan.motions.some((pair) => pair.gameModel && pair.bundleName === m.name)) ?? findMotionFor(playable, 'idle') ?? playable[0]
  const sheet = useImage(gameId, motion?.sheet ?? null, false, plan.planHash)
  const gameRef = motion?.file?.images?.game ?? null
  const game = useImage(gameId, gameRef, false, motion?.file?.game ?? null)
  const reserveCompare = playable.some((entry) => entry.file?.images?.game)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(true)
  const frames = motion?.frames ?? 0
  const canPlay = Math.max(frames, gameRef?.frameCount ?? 0) > 1
  const durations = Array.from({ length: Math.max(1, frames) }, (_, i) => motion?.durations?.[i] ?? DEFAULT_FRAME_MS)
  const gameDurations = plan.motions.find((pair) => pair.bundleName === motion?.name)?.gameDurations ?? null
  const { bundle: index, game: gameIndex, next } = playerCuts(time, durations, gameDurations, gameRef?.frameCount ?? 1)
  const ms = durations[index]
  const once = !!motion?.once
  useEffect(() => {
    if (!playing || !canPlay) return
    if (once && index === frames - 1) {
      const timer = setTimeout(() => setPlaying(false), ms)
      return () => clearTimeout(timer)
    }
    const timer = setTimeout(() => setTime(next), next - time)
    return () => clearTimeout(timer)
  }, [playing, canPlay, time, next, motion?.name])
  if (!motion) return null
  const pick = (name: string): void => { setPicked(name); setTime(0) }
  return <section className="ai-card ai-play" aria-label="동작 재생">
    <header><b>동작 재생</b>{!gameRef && <span className="ai-sub">{sender} {aixelBundleLabel(plan.source.exportVersion)}</span>}</header>
    <div className="ai-play-body">
      {reserveCompare ? <PictureComparison game={game} bundle={sheet} canCompare={!!gameRef} box={144}
        gameIndex={gameIndex} bundleIndex={index} /> : <Frame sheet={sheet} index={index} box={144} />}
      <div className="ai-play-side">
        <div className="ai-play-motions" role="group" aria-label="재생할 동작">
          {playable.map((m) => <button key={m.name} type="button" aria-pressed={m.name === motion.name} onClick={() => pick(m.name)}>{motionLabel(m.name)} {m.frames}컷{m.model && ' · 모형'}<Picked on={m.name === motion.name} /></button>)}
        </div>
        <div className="ai-play-controls">
          <button type="button" className="ai-small ai-play-toggle" style={{ minHeight: 36 }} disabled={!canPlay} onClick={() => {
            if (!playing && once && index === frames - 1) setTime(0)
            setPlaying((on) => !on)
          }}>{playing && canPlay ? '멈춤' : '재생'}</button>
          <span className="ai-sub ai-play-at" aria-live="off">{index + 1} / {frames}컷{canPlay && ` · ${ms}ms · ${playing ? '재생 중' : '멈춤'}`}</span>
        </div>
      </div>
    </div>
  </section>
}

function PictureComparison({ game, bundle, canCompare = true, box, gameIndex = 0, bundleIndex = 0 }: {
  game: SpriteSheet | null; bundle: SpriteSheet | null; canCompare?: boolean; box: number; gameIndex?: number; bundleIndex?: number
}) {
  const sender = useContext(BundleSender)
  const [split, setSplit] = useState(50)
  const [overlay, setOverlay] = useState(false)
  const [transparency, setTransparency] = useState(50)
  const zoom = pixelScale(box / Math.max(1, game?.frameWidth ?? 0, game?.frameHeight ?? 0, bundle?.frameWidth ?? 0, bundle?.frameHeight ?? 0))
  return <div className="ai-compare" style={{ width: box + 68 }}
    role={canCompare ? 'group' : undefined} aria-label={canCompare ? `게임 쪽과 ${sender} 묶음 비교` : undefined}>
    <div className="ai-compare-stage" style={{ height: box }}>
      {canCompare && <div className="ai-compare-layer" style={{ clipPath: overlay ? undefined : `inset(0 ${100 - split}% 0 0)` }}>
        <Frame sheet={game} index={gameIndex} box={box} scale={zoom} />
      </div>}
      <div className="ai-compare-layer" style={canCompare ? overlay ? { opacity: 1 - transparency / 100 } : { clipPath: `inset(0 0 0 ${split}%)` } : undefined}>
        <Frame sheet={bundle} index={bundleIndex} box={box} scale={zoom} />
      </div>
      {canCompare && <>
        <span className="ai-compare-tag ai-left">게임 쪽</span><span className="ai-compare-tag ai-right">{sender} 묶음</span>
        {!overlay && <ComparisonDivider split={split} setSplit={setSplit} leftLabel="게임 쪽" />}
      </>}
    </div>
    <div className="ai-compare-controls" style={{ visibility: canCompare ? undefined : 'hidden' }}>
      <div className="ai-compare-modes" role="group" aria-label="비교 방식">
        <button type="button" className="ai-small" style={{ minHeight: 36 }} aria-pressed={!overlay} onClick={() => setOverlay(false)}>
          밀어 보기<span className="ai-compare-mode-status" aria-hidden="true">보는 중</span>
        </button>
        <button type="button" className="ai-small" style={{ minHeight: 36 }} aria-pressed={overlay} onClick={() => setOverlay(true)}>
          겹쳐 보기<span className="ai-compare-mode-status" aria-hidden="true">보는 중</span>
        </button>
      </div>
      <label className="ai-compare-opacity" style={{ visibility: canCompare && overlay ? undefined : 'hidden' }}>{sender} 묶음 투명도
        <input type="range" min="0" max="100" value={transparency} onChange={(event) => setTransparency(event.currentTarget.valueAsNumber)} />
        <span aria-hidden="true">{transparency}%</span>
      </label>
    </div>
  </div>
}

function Compare({ gameId, file }: { gameId: string; file: AixelFileCompare }) {
  const game = useImage(gameId, file.images?.game ?? null, false, file.game)
  const bundle = useImage(gameId, file.images?.bundle ?? null, false, file.bundle)
  return <PictureComparison game={game} bundle={bundle} box={236} />
}

function Option({ title, body, on, onPick, disabled }: { title: string; body: string; on: boolean; onPick: () => void; disabled?: boolean }) {
  return <button type="button" className="ai-option" aria-pressed={on} disabled={disabled} onClick={onPick} style={{ minHeight: 36 }}>
    <span className="ai-option-title">{title}<Picked on={on} /></span>
    {body && <span className="ai-option-body">{body}</span>}
  </button>
}

/** The head and tail slots under a body that moves another way: a snake's head beside a walker's thigh. */
function trailSlotLabel({ game, bundle }: NonNullable<Extract<AixelImportChoice, { kind: 'file' }>['trailKinds']>, index: number) {
  const part = index === 0 ? 'head' : 'tail'
  const name = (kind: typeof game) => (kind === 'walk' ? WALK_PART_LABEL : TRAIL_PART_LABEL)[part]
  return `${name(game)} → ${name(bundle)}`
}

function FileChoice({ gameId, plan, choice, answer, onAnswer }: {
  gameId: string; plan: AixelImportPlan; choice: Extract<AixelImportChoice, { kind: 'file' }>
  answer: AixelImportAnswer | undefined; onAnswer: (a: AixelImportAnswer) => void
}) {
  const sender = useContext(BundleSender)
  const file = plan.files.find((f) => f.path === choice.path)
  const tileMotion = choice.tileMotion
  const grouped = choice.propLayers || choice.effectLayers || tileMotion
  const pick = answer?.kind === 'file' ? answer.pick : grouped ? 'keep-game' : null
  const wallPair = plan.kind === 'wall' && choice.related?.includes('walls-low.png')
  const wallSet = choice.wallSet
  const remove = plan.kind === 'tileset' && file?.state === 'bundle-removed'
  const itemRemove = !!choice.itemAnimation && !file?.bundle
  const kinds = choice.trailKinds
  const label = kinds ? '몸통과 움직임 부위' : choice.trail ? trailPartName(choice.trail.kind, choice.trail.part) : choice.propLayers ? choice.propLayers.states ? '소품 그림과 상태 그림' : '소품 첫 컷과 레이어' : choice.effectLayers ? '이펙트 정보와 레이어 그림'
    : tileMotion ? '타일 그림과 물결' : choice.itemAnimation ? plan.kind === 'prop' ? '소품의 성공 연출' : '아이템 움직임' : wallSet ? '벽 규격과 그림' : wallPair ? '높은 벽과 낮은 벽' : remove ? '변형 그림' : choice.motion ? choiceMotionLabel(choice.motion) : file?.images ? '기준 그림' : '에셋 정보'
  const message = wallSet ? `게임에서 수정 · ${sender} 묶음의 벽 규격 변경` : choice.propLayers?.firstCutEdited ? choice.propLayers.states ? '게임에서 소품 그림 수정' : '게임에서 첫 컷 수정'
    : tileMotion?.picturesEdited ? '게임에서 타일 그림 수정'
    : remove ? `${sender} 묶음에 변형 그림 없음`
    : itemRemove ? plan.kind === 'prop' ? `${sender} 묶음에 성공 연출 없음` : `${sender} 묶음에 움직임 없음`
    : kinds ? `게임은 ${TRAIL_KIND_LABEL[kinds.game]} · ${sender} 묶음은 ${TRAIL_KIND_LABEL[kinds.bundle]}`
    : choice.trail && choice.keepGameDisabledReason ? '게임 쪽 그림 사용 불가' : file?.state === 'game-changed' ? '게임에서 수정' : '양쪽 모두 변경'
  const nextLabel = remove ? '변형 그림 지우기' : itemRemove ? plan.kind === 'prop' ? '성공 연출 지우기' : '움직임 지우기' : `${sender} 묶음으로 바꾸기`
  const keepBody = kinds ? `게임의 ${TRAIL_KIND_LABEL[kinds.game]} 그림 세 장과 연결점을 함께 유지합니다.` : choice.trail ? '게임의 그림과 연결점을 함께 유지합니다.' : wallSet ? '게임의 벽 규격과 손수정 그림을 함께 유지합니다.' : tileMotion?.bundleMoves ? `${sender} 묶음의 물결 움직임은 가져오지 않습니다.`
    : remove ? '변형 그림을 남기려면 게임의 타일셋 정보도 유지해야 합니다.' : ''
  const pixelsChanged = !!choice.pixels?.game && `고친 픽셀 ${choice.pixels.game}개 덮음`
  const nextBody = kinds ? `게임에서 고친 내용이 덮이고, 그림 세 장과 연결점이 모두 ${TRAIL_KIND_LABEL[kinds.bundle]}으로 바뀝니다.`
    : choice.trail ? [pixelsChanged, choice.trail.pointsDiffer && (choice.trail.kind === 'walk' && choice.trail.part === 'body' ? '다리 위치 바뀜' : '연결점 바뀜')].filter(Boolean).join(' · ') || '게임에서 고친 내용이 덮입니다.'
    : choice.propLayers ? [
    choice.propLayers.metadataChanged && '소품 정보 바뀜',
    choice.propLayers.deletedLayers > 0 && `레이어 ${choice.propLayers.deletedLayers}개 지움`,
    choice.propLayers.animation && `성공 연출 ${choice.propLayers.animation === 'removed' ? '지움' : '바뀜'}`,
    pixelsChanged
  ].filter(Boolean).join(' · ') || (choice.propLayers.states ? '상태 그림 바뀜' : '레이어 그림 바뀜')
    : tileMotion ? [
      tileMotion.metadataChanged && '타일 정보 바뀜',
      tileMotion.deletedMotionFiles > 0 && `물결 파일 ${tileMotion.deletedMotionFiles}개 지움`,
      tileMotion.deletesVariants && '변형 그림 1개 지움',
      pixelsChanged,
      '고친 그림 원본 보관'
    ].filter(Boolean).join(' · ')
      : wallSet ? '벽 규격과 그림을 함께 바꿉니다. 기존 규격과 손수정 원본은 등록 기록에 보관합니다.'
      : remove ? '게임에서 고친 변형 그림을 지웁니다.'
      : itemRemove ? plan.kind === 'prop' ? '게임에서 고친 성공 연출을 지우고 정지 그림만 남깁니다.' : '게임에서 고친 움직임을 지우고 아이콘만 보입니다.'
        : choice.pixels && !wallPair ? `게임에서 고친 ${choice.pixels.game}픽셀이 덮입니다.`
          : '게임에서 고친 내용이 덮입니다.'
  const pictures = (wallPair || wallSet || kinds || choice.effectLayers
    ? [file, ...choice.related?.map(path => plan.files.find(f => f.path === path)) ?? []] : [file])
    .filter((file): file is AixelFileCompare => !!file?.images)
  return <section className="ai-card" aria-label={`${label}`}>
    <header><b>{label}</b><span className="ai-sub">{message}</span>
      <span className={pick ? 'ai-state' : 'ai-state ai-warn'}>{pick ? pick === 'keep-game' ? '게임 쪽 선택됨' : `${sender} 묶음 선택됨` : '묶음 선택 필요'}</span></header>
    <div className="ai-file">
      {pictures[0] && <FilePictures gameId={gameId} plan={plan} file={pictures[0]} label={wallPair ? '높은 벽' : kinds ? '몸통' : choice.effectLayers ? '레이어 그림 1' : undefined} />}
      <div className="ai-options" style={pictures.length ? { gridColumn: 3 } : undefined}>
        <Option title="게임 쪽 선택" body={choice.keepGameDisabledReason ?? keepBody} disabled={!!choice.keepGameDisabledReason} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'file', pick: 'keep-game' })} />
        <Option title={nextLabel} body={nextBody} on={pick === 'take-bundle'} onPick={() => onAnswer({ kind: 'file', pick: 'take-bundle' })} />
        {(tileMotion || wallSet || (!choice.motion && !wallPair && !grouped)) && <details className="ai-sub">
          <summary>함께 비교한 파일</summary>
          <ul>{[choice.path, ...(choice.related ?? [])].map(path => <li key={path}>{path}</li>)}</ul>
        </details>}
      </div>
    </div>
    {pictures.slice(1).map((picture, index) => <div className="ai-file" key={picture.path}>
      <FilePictures gameId={gameId} plan={plan} file={picture} label={wallPair ? '낮은 벽' : wallSet ? '그늘 그림' : kinds ? trailSlotLabel(kinds, index) : `레이어 그림 ${index + 2}`} />
    </div>)}
  </section>
}

function FilePictures({ gameId, plan, file, label }: { gameId: string; plan: AixelImportPlan; file: AixelFileCompare; label?: string }) {
  const sender = useContext(BundleSender)
  const base = useImage(gameId, file.images?.base ?? null, true, file.base)
  const game = useImage(gameId, file.images?.game ?? null, true, file.game)
  const bundle = useImage(gameId, file.images?.bundle ?? null, true, file.bundle)
  const pixels = file.pixels
  return <>
    {file.images?.game && file.images.bundle ? <Compare gameId={gameId} file={file} /> : <div />}
    <div className="ai-threes">
      {label && <b>{label}</b>}
      {pixels && <span className="ai-sub">양쪽에서 수정한 픽셀 {pixels.overlap}</span>}
      <div className="ai-three"><Frame sheet={base} box={56} /><span><b>지난번 가져온 그림</b>{dated(plan.installed?.importedAt ?? null, '가져옴')}</span></div>
      <div className="ai-three"><Frame sheet={game} box={56} /><span><b>게임 쪽</b><br />{!file.images?.game ? '그림 없음' : pixels ? `${pixels.game}픽셀 수정` : ''}</span></div>
      <div className="ai-three"><Frame sheet={bundle} box={56} /><span><b>{sender} {aixelBundleLabel(plan.source.exportVersion)}</b><br />{!file.images?.bundle ? '그림 없음' : pixels ? `${pixels.bundle}픽셀 수정` : ''}</span></div>
    </div>
  </>
}

type KindChoice = Extract<AixelImportChoice, { kind: 'item-made-for' | 'item-poses' | 'effect-sheet' }>

function skipChoice(choice: AixelImportChoice, answers: Record<string, AixelImportAnswer>) {
  return choice.kind === 'effect-sheet' && choice.withBundleOnly?.every(id => answers[id]?.pick === 'keep-game') === true
}

function KindChoiceCard({ choice, answers, onAnswer }: {
  choice: KindChoice; answers: Record<string, AixelImportAnswer>; onAnswer: (answer: AixelImportAnswer | undefined) => void
}) {
  const sender = useContext(BundleSender)
  const pick = answers[choice.id]?.pick
  const title = choice.kind === 'item-made-for' ? '아이템을 들 캐릭터' : choice.kind === 'item-poses' ? '빠진 아이템 자세' : '시트를 공유하는 레이어'
  return <section className="ai-card">
    <header><b>{title}</b></header>
    <div className="ai-options">
      {choice.kind === 'item-made-for' && <>
        <Option title="게임에서 고른 캐릭터 유지" body={choice.gameName} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'item-made-for', pick: 'keep-game' })} />
        <Option title="aixel에서 자세를 맞춘 캐릭터로 바꾸기" body={choice.bundleName} on={pick === 'take-bundle'} onPick={() => onAnswer({ kind: 'item-made-for', pick: 'take-bundle' })} />
      </>}
      {choice.kind === 'item-poses' && <>
        <Option title="게임에 있는 자세 남기기" body={choice.keepGameDisabledReason ?? '자세 그림과 잡는 점 보관'} disabled={!!choice.keepGameDisabledReason} on={pick === 'keep'} onPick={() => onAnswer({ kind: 'item-poses', pick: 'keep' })} />
        <Option title="자세 지우기" body="아이콘을 바꾸고 게임에서 자세를 지웁니다." on={pick === 'delete'} onPick={() => onAnswer({ kind: 'item-poses', pick: 'delete' })} />
      </>}
      {choice.kind === 'effect-sheet' && <>
        {choice.layers.map(layer => <p className="ai-sub" key={layer}>{layer}</p>)}
        <label><input type="checkbox" checked={!skipChoice(choice, answers) && pick === 'update'} disabled={!!choice.disabledReason || skipChoice(choice, answers)}
          onChange={event => onAnswer(event.target.checked ? { kind: 'effect-sheet', pick: 'update' } : undefined)} /> {sender} 묶음 시트에 레이어 맞추기</label>
        <p className="ai-sub">{skipChoice(choice, answers) ? '게임 시트 유지' : choice.disabledReason ?? (pick === 'update' ? '레이어 맞춤 선택됨' : '레이어 맞춤 필요')}</p>
      </>}
    </div>
  </section>
}

function TrailPicture({ gameId, label, picture, stamp }: { gameId: string; label: string; picture: AixelImageRef; stamp: string }) {
  return <div className="ai-three"><Frame sheet={useImage(gameId, picture, false, stamp)} box={72} /><b>{label}</b></div>
}

/** What a v4 bundle brings besides its motions. */
function TrailPreview({ gameId, plan, trail }: { gameId: string; plan: AixelImportPlan; trail: NonNullable<AixelImportPlan['bundleSummary']['trail']> }) {
  const walk = trail.kind === 'walk', title = walk ? '보행 부위' : '뱀의 몸통', labels = walk ? WALK_PART_LABEL : TRAIL_PART_LABEL
  return <section className="ai-card" aria-label={title}>
    <header><b>{title}</b><span className="ai-sub">{walk ? `다리 ${trail.count}개 · 기본 보폭 ${trail.stride}px` : `기본 ${trail.count}마디`}{plan.status === 'first-install' && ' · 가져온 뒤 켜기 전에는 기본 동작으로 움직입니다'}</span></header>
    <div className="ai-trail">{trail.parts.map(({ part, picture }) => <TrailPicture key={part} gameId={gameId} label={labels[part]} picture={picture} stamp={plan.planHash} />)}</div>
  </section>
}

function EffectCuts({ sheet, durations }: { sheet: SpriteSheet; durations: number[] }) {
  const [cut, setCut] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (cut + 1 === durations.length) return setPlaying(false)
      setCut(cut + 1)
    }, durations[cut])
    return () => clearTimeout(timer)
  }, [playing, cut, durations])
  return <>
    <div className="ai-play-controls">
      <Frame sheet={sheet} index={cut} box={144} />
      <button type="button" className="ai-small" style={{ minWidth: 92 }} onClick={() => {
        if (!playing) setCut(0)
        setPlaying(!playing)
      }}>{playing ? '멈춤' : '한 번 재생'}</button>
      <span className="ai-sub ai-play-at">{cut + 1} / {durations.length}컷 · {durations[cut]}ms</span>
    </div>
    <div className="ai-play-motions" role="group" aria-label="이펙트 컷">
      {durations.map((ms, index) => <button key={index} type="button" aria-pressed={cut === index}
        aria-label={`${index + 1}번 컷 · ${ms}ms`} onClick={() => { setPlaying(false); setCut(index) }}>
        <Frame sheet={sheet} index={index} box={48} />
      </button>)}
    </div>
  </>
}

function KindPreview({ gameId, picture, compareFile, stamp, detail, effectDurations }: {
  effectDurations?: number[]
  gameId: string; picture: AixelImageRef | null; compareFile?: AixelFileCompare; stamp: string; detail?: string
}) {
  const sheet = useImage(gameId, picture, false, stamp)
  const gameRef = compareFile?.images?.game ?? null
  const game = useImage(gameId, gameRef, false, compareFile?.game ?? null)
  return <section className="ai-card" aria-label="그림 미리 보기">
    <header><b>{detail ?? '게임 쪽 그림'}</b></header>
    {sheet && effectDurations ? <EffectCuts key={stamp} sheet={sheet} durations={effectDurations} />
      : <div>{gameRef ? <PictureComparison game={game} bundle={sheet} box={144} /> : <Frame sheet={sheet} box={112} />}</div>}
  </section>
}

const cutRange = (value: { from: number; to: number }): string => value.from === value.to ? `${value.from + 1}번` : `${value.from + 1}–${value.to + 1}번`

function StrikeChoice({ gameId, file, skills, keepPicture, picks, onChange }: {
  gameId: string; file: AixelFileCompare; skills: AixelStrike[]; keepPicture?: boolean
  picks: AixelStrikePicks; onChange: (changes: AixelStrikePicks) => void
}) {
  const [selected, setSelected] = useState<string>()
  const strike = skills.find(item => item.id === selected) ?? skills[0]
  const pick = picks[strike.id]
  const onPick = (value: AixelStrikePicks[string]) => onChange({ [strike.id]: value })
  function matchAll() {
    const changes: AixelStrikePicks = {}
    for (const item of skills) {
      changes[item.id] = { timing: item.skillFrame !== item.after.frame, warning: !!item.warning,
        range: item.range?.custom ? picks[item.id]?.range : !!item.range }
    }
    onChange(changes)
  }
  const old = useImage(gameId, file.images?.game ?? null, false, file.game)
  const fresh = useImage(gameId, file.images?.bundle ?? null, false, file.bundle)
  const { name, kind, before, after, skillFrame, follows, scale, boxes, range, departure, warning } = strike
  const retimed = before.ms !== undefined && after.ms !== undefined && before.ms !== after.ms
  const action = STRIKE_ACTION[kind]
  const labelKind = { melee: '근접', dash: '돌진', projectile: '투사체', area: '장판' }
  const needsTiming = skillFrame !== after.frame
  const label = (cut: AixelStrike['before']) => <span>{cut.frame + 1}컷{cut.ms !== undefined && ` · ${cut.ms}ms`}</span>
  // Both poses share the same foot origin and scale, even when the box reaches beyond the image.
  // Use the same vertical origin as the skill range editor for side-view attacks.
  const place = ({ height, feet }: AixelStrike['before'], areas: AixelStrike['boxes']) =>
    height === undefined ? areas : areas.map(b => ({ ...b, y: b.y + ((b.groundY ?? height) - feet) * scale }))
  const original = place(before, boxes)
  const kept = place(after, boxes)
  const changed = place(after, range?.boxes ?? [])
  const bounds = original.concat(kept, changed)
  const half = Math.max(old?.frameWidth ?? 0, fresh?.frameWidth ?? 0) * scale / 2
  const left = Math.min(-half, ...bounds.map(b => b.x)) - 2
  const right = Math.max(half, ...bounds.map(b => b.x + b.width)) + 2
  const top = Math.min(-Math.max(before.feet, after.feet) * scale, ...bounds.map(b => b.y)) - 2
  const bottom = Math.max(((old?.frameHeight ?? 0) - before.feet) * scale, ((fresh?.frameHeight ?? 0) - after.feet) * scale,
    ...bounds.map(b => b.y + b.height)) + 2
  const pose = (sheet: SpriteSheet | null, cut: AixelStrike['before'], areas: AixelStrike['boxes']) =>
    <svg width={148} height={140} viewBox={`${left} ${top} ${right - left} ${bottom - top}`}>
      {sheet && <svg x={-sheet.frameWidth * scale / 2} y={-cut.feet * scale} width={sheet.frameWidth * scale} height={sheet.frameHeight * scale}>
        <image href={sheet.image} x={-cut.frame * sheet.frameWidth * scale} width={sheet.sheetWidth * scale} height={sheet.sheetHeight * scale} />
      </svg>}
      {areas.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.width} height={b.height} vectorEffect="non-scaling-stroke" />)}
    </svg>
  return <section className="ai-card" aria-label={`${name} 스킬 맞추기`}>
    <header><b>{choiceMotionLabel(file.motion)} · {skills.length > 1 ? '스킬 ' + skills.length + '개' : name}</b>
      {skills.length === 1 && <span className="ai-sub">{labelKind[kind]}</span>}
      <span className="ai-state ai-warn">{before.frame !== after.frame ? '타격 컷이 바뀜' : retimed ? '타격 시각이 바뀜' : '닿는 거리가 바뀜'}</span></header>
    {skills.length > 1 && <div className="ai-compare-modes ai-strike-skills">
      {skills.map(item => <button className="ai-small" key={item.id} aria-pressed={strike === item}
        onClick={() => setSelected(item.id)}>{item.name} · {labelKind[item.kind]}{Object.values(picks[item.id] ?? {}).some(Boolean) && ' ✓'}</button>)}
      <button className="ai-small" onClick={matchAll}>모두 맞추기</button>
    </div>}
    <div className="ai-strike">
      <div className="ai-cut"><span className="ai-sub">게임</span>{pose(old, before, original)}{label(before)}</div>
      <span aria-hidden>→</span>
      <div className="ai-cut"><span className="ai-sub">{keepPicture ? '게임 그림 · 새 컷' : '새 묶음'}</span>{pose(keepPicture ? old : fresh, after, pick?.range && range ? changed : kept)}{label(after)}</div>
      <div className="ai-cuts-col">
        {needsTiming ? <label><input type="checkbox" checked={!!pick?.timing}
          onChange={e => onPick({ ...pick, timing: e.target.checked, warning: false })} /> 스킬도 새 컷에 맞추기 · {action} {skillFrame + 1} → {after.frame + 1}컷</label>
          : <span>{action}{kind === 'projectile' ? '는' : '은'} {follows ? `같은 그림을 따라 ${skillFrame + 1}컷으로 옮겨집니다.` : `이미 ${skillFrame + 1}컷입니다.`}{retimed && ' 시각은 새 컷 길이를 따릅니다.'}</span>}
        {departure && needsTiming && <span className="ai-sub">돌진 출발도 {departure.before + 1} → {departure.after + 1}컷으로 맞춥니다.</span>}
        {warning && <label><input type="checkbox" disabled={needsTiming && !pick?.timing} checked={!!pick?.warning}
          onChange={e => onPick({ ...pick, warning: e.target.checked })} /> 적의 공격 예고 시간 맞추기 · {warning.before - warning.start} → {warning.after - warning.start}ms</label>}
        {strike.delay && <span className="ai-sub">주인공 스킬 · {needsTiming && '새 컷에 맞추면 '}버튼을 누른 뒤 {action}까지 {strike.delay.before} → {strike.delay.after}ms</span>}
        {follows && needsTiming && <span className="ai-sub">고르지 않아도 같은 그림을 따라 {skillFrame + 1}컷으로 옮겨집니다.</span>}
        {range && <label><input type="checkbox" checked={!!pick?.range}
          onChange={e => onPick({ ...pick, range: e.target.checked })} /> 공격 범위 맞추기 · {range.before} → {range.after}px</label>}
        {range?.custom && <span className="ai-sub">게임에서 조정한 범위입니다. 고르지 않으면 그대로 둡니다.</span>}
      </div>
    </div>
  </section>
}

function LostFramesChoice({ gameId, plan, choice, answer, onAnswer }: {
  gameId: string; plan: AixelImportPlan; choice: Extract<AixelImportChoice, { kind: 'lost-frames' }>
  answer: AixelImportAnswer | undefined; onAnswer: (a: AixelImportAnswer) => void
}) {
  const sender = useContext(BundleSender)
  const v = aixelBundleLabel(plan.source.exportVersion)
  const label = choiceMotionLabel(choice.gameName)
  const pair = plan.motions.find((m) => m.motionId === choice.motionId)
  const sheetFile = plan.files.find((f) => f.motion !== null && (f.motion === pair?.gameName || f.motion === choice.gameName) && f.images)
  // Old cuts come from the game's sheet; the cuts to move to come from the new version's sheet.
  const old = useImage(gameId, sheetFile?.images?.game ?? sheetFile?.images?.base ?? null, false, sheetFile?.game ?? sheetFile?.base ?? null)
  const fresh = useImage(gameId, sheetFile?.images?.bundle ?? null, false, sheetFile?.bundle ?? null)
  const map = pair?.frameMap ?? Array.from({ length: choice.gameFrames }, (_, i) => i < choice.bundleFrames ? i : null)
  const lost = new Set(choice.lostFrames)
  const pick = answer?.kind === 'lost-frames' ? answer.pick : null
  const moves = answer?.kind === 'lost-frames' && answer.pick === 'move' ? answer.moves : {}
  const unmoved = choice.values.filter((value) => moves[value.id] === undefined).length
  const valueLines = choice.values.map((value) => `「${value.label}」 ${cutRange(value)} 컷`).join(', ')
  const valueNames = [...new Set(choice.values.map((value) => `「${value.label}」`))].join(', ')
  const lostNames = choice.lostFrames.map((frame) => `${frame + 1}번`).join(', ')
  const moveTo = (id: string, frame: number): void => onAnswer({ kind: 'lost-frames', pick: 'move', moves: { ...moves, [id]: frame } })
  const state = !pick ? '아직 안 고름' : pick === 'move' && unmoved > 0 ? `옮길 곳 ${unmoved}개 남음`
    : `고름 · ${pick === 'keep-game' ? '게임 쪽 유지' : pick === 'move' ? `${sender} 묶음으로 바꾸고 범위 옮기기` : `${sender} 묶음으로 바꾸고 범위 지우기`}`
  return <section className="ai-card" aria-label={label}>
    <header><b>{label} 동작</b>
      <span className="ai-sub">{sender} {v}에서 {choice.bundleFrames < choice.gameFrames ? `${choice.gameFrames}컷이 ${choice.bundleFrames}컷으로 줄었습니다` : lostNames ? `${lostNames} 컷이 빠졌습니다` : '컷 순서가 바뀌었습니다'} · {lostNames ? '빠지는 컷에 붙인 게임 값' : '컷이 흩어지는 게임 값'}: {valueLines}</span>
      <span className={pick && (pick !== 'move' || unmoved === 0) ? 'ai-state' : 'ai-state ai-warn'}>{state}</span></header>
    <div className="ai-cuts-row">
      <div className="ai-cuts-col">
        <span className="ai-sub">게임 · {label} {choice.gameFrames}컷</span>
        <div className="ai-cuts">
          {map.map((to, frame) => <div key={frame} className="ai-cut">
            <Frame sheet={old} index={frame} box={64} dim={to === null} />
            <span className="ai-cut-num">{frame + 1}번</span>
            <span className={lost.has(frame) || to === null ? 'ai-cut-new ai-warn' : 'ai-cut-new'}>{to === null ? `${sender} 묶음에 없음` : to !== frame ? `${sender} 묶음 ${to + 1}번` : ''}</span>
          </div>)}
        </div>
        {pick === 'move' && choice.values.map((value) => {
          const target = moves[value.id]
          return <div key={value.id} className="ai-move">
            <span className="ai-move-label"><b>「{value.label}」</b><span className="ai-sub">게임 {cutRange(value)} 컷 → {target === undefined ? '옮길 컷 선택 필요' : `${sender} 묶음 ${target + 1}번 컷`}</span></span>
            <div className="ai-cuts">
              {Array.from({ length: choice.bundleFrames }, (_, frame) => <div key={frame} className="ai-cut">
                <button type="button" className="ai-cut-pick" aria-pressed={target === frame} aria-label={`「${value.label}」 → ${sender} 묶음 ${frame + 1}번 컷`} onClick={() => moveTo(value.id, frame)}>
                  <Frame sheet={fresh} index={frame} box={48} /></button>
                <span className="ai-cut-num">{frame + 1}번<Picked on={target === frame} /></span>
              </div>)}
            </div>
          </div>
        })}
      </div>
      <div className="ai-options ai-narrow">
        <span className="ai-sub">{label}{valueNames ? '과 범위를' : '을'} 어떻게 할지 고르세요</span>
        <Option title="게임 쪽 유지" body={choice.keepGameDisabledReason ?? `${choice.gameFrames}컷 그대로 · ${valueNames || '게임 값'}도 그대로`} disabled={!!choice.keepGameDisabledReason} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'keep-game' })} />
        <Option title={`${sender} 묶음으로 바꾸고 범위 옮기기`} body={`${choice.bundleFrames}컷 · 값마다 옮길 ${sender} 묶음 컷을 고름`} on={pick === 'move'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'move', moves: pick === 'move' ? moves : {} })} />
        <Option title={`${sender} 묶음으로 바꾸고 범위 지우기`} body={`${choice.bundleFrames}컷 · 범위는 가져온 뒤 게임에서 다시 붙임`} on={pick === 'drop'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'drop' })} />
      </div>
    </div>
    <p className={pick === 'move' && unmoved > 0 ? 'ai-foot ai-warn' : 'ai-foot'}>
      {pick === 'move' ? unmoved > 0 ? `옮길 컷 ${unmoved}개 미선택`
        : `${choice.values.map((value) => `「${value.label}」 → ${sender} 묶음 ${(moves[value.id] ?? 0) + 1}번`).join(', ')} · 가져온 뒤 자리와 크기 편집 가능`
        : pick === 'drop' ? choice.values.map((value) => value.label).join(' · ')
          : `게임 ${label} ${choice.gameFrames}컷 · ${lostNames ? `${sender} 묶음에서는 ${lostNames}이 빠집니다` : `${sender} 묶음에서 컷 순서가 바뀌어 범위의 컷이 이어지지 않습니다`}`}
    </p>
  </section>
}

const span = ([from, to]: [number, number]): string => `${from}–${to}ms`

/** The game's 모형 motions the bundle replaces; a direction with the same cuts and times goes with its motion. */
function modelChanges(plan: AixelImportPlan): AixelMotionPair[] {
  const pairs = plan.motions.filter((pair) => pair.gameModel && pair.bundleName)
  const key = (pair: AixelMotionPair): string => JSON.stringify([pair.gameDurations, pair.frameMap, pair.reshaped,
    plan.bundleSummary.motions.find(({ name }) => name === pair.bundleName)?.durations])
  return pairs.filter((pair) => {
    const of = plan.bundleSummary.motions.find(({ name }) => name === pair.bundleName)?.of
    const main = pairs.find(({ bundleName }) => bundleName === of)
    return !main || key(main) !== key(pair)
  })
}

/** Before a 모형 gives way to the next sheet: its cuts and times, and what they change for the skills set in the game. */
function ModelChange({ plan, pair }: { plan: AixelImportPlan; pair: AixelMotionPair }) {
  const before = pair.gameDurations ?? []
  const after = plan.bundleSummary.motions.find(({ name }) => name === pair.bundleName)?.durations ?? []
  const map = pair.frameMap ?? []
  const lost = map.flatMap((to, frame) => to === null ? [frame] : [])
  const cuts = after.map((ms, frame) => {
    const from = map.indexOf(frame)
    if (from < 0) return { text: `새 ${frame + 1}번 ${ms}ms`, changed: true }
    const moved = from !== frame, timed = before[from] !== ms
    return { text: `${moved ? `${from + 1}번 → ` : ''}${frame + 1}번 ${timed ? `${before[from]} → ` : ''}${ms}ms`, changed: moved || timed }
  })
  const total = (ms: number[]): number => ms.reduce((sum, value) => sum + value, 0)
  const changed = lost.length > 0 || cuts.some((cut) => cut.changed)
  const { reshaped } = pair
  const label = choiceMotionLabel(pair.gameName)
  return <section className="ai-card" aria-label={`${label} 모형`}>
    <header><b>{label} 동작</b><span className="ai-sub">{pair.bundleModel ? '새 모형이 왔습니다' : '모형 자리에 그림이 들어갑니다'}</span>
      <span className={changed ? 'ai-state ai-warn' : 'ai-state'}>{changed ? '컷이나 시간이 바뀜' : '컷과 시간 그대로'}</span></header>
    {changed && <div className="ai-model-cuts">
      {cuts.map((cut) => <span key={cut.text} className={cut.changed ? 'ai-warn' : 'ai-sub'}>{cut.text}</span>)}
      {lost.map((frame) => <span key={`lost-${frame}`} className="ai-warn">모형 {frame + 1}번 빠짐</span>)}
      <span className="ai-sub">전체 {total(before) === total(after) ? '' : `${total(before)} → `}{total(after)}ms</span>
    </div>}
    {pair.times?.map(({ label: name, game, bundle }) => <span key={name} className="ai-warn">{name} · {span(game)} → {span(bundle)}</span>)}
    {reshaped && <span className="ai-warn">그림 칸 {reshaped.game.width}×{reshaped.game.height} → {reshaped.bundle.width}×{reshaped.bundle.height}
      {reshaped.game.groundY !== reshaped.bundle.groundY && ` · 발 줄 ${reshaped.game.groundY ?? '없음'} → ${reshaped.bundle.groundY ?? '없음'}`} · 가져온 뒤 무기 자리와 때리는 범위를 확인하세요</span>}
  </section>
}

type AskChoice = Extract<AixelImportChoice, { kind: 'removed-motion' | 'removed-direction' | 'removed-trail' | 'hand' }>

function AskRows({ plan, choices, answers, onAnswer }: {
  plan: AixelImportPlan; choices: AskChoice[]
  answers: Record<string, AixelImportAnswer>; onAnswer: (id: string, a: AixelImportAnswer) => void
}) {
  const sender = useContext(BundleSender)
  const v = aixelBundleLabel(plan.source.exportVersion)
  const answerOf = (choice: AskChoice): AixelImportAnswer | undefined =>
    answers[choice.id] ?? (choice.kind === 'removed-motion' && choice.model ? { kind: 'removed-motion', pick: 'keep' } : undefined)
  const left = choices.filter((choice) => !answerOf(choice)).length
  const title = choices.every(choice => choice.kind === 'removed-trail') ? choices.some(choice => choice.kind === 'removed-trail' && choice.walk) ? '빠진 보행 부위' : '빠진 뱀 몸통' : choices.some(choice => choice.kind === 'removed-trail') ? '빠진 그림과 동작, 손 위치'
    : choices.some(choice => choice.kind === 'removed-direction') ? '빠진 방향 그림과 동작, 손 위치' : '빠진 동작과 손 위치'
  return <section className="ai-card" aria-label={`${title}`}>
    <header><b>{title}</b>
      <span className={left ? 'ai-state ai-warn' : 'ai-state'}>{left ? `선택 ${left}개 남음` : '선택 완료'}</span></header>
    {choices.map((choice) => {
      const a = answerOf(choice)
      const opts: { label: string; answer: AixelImportAnswer }[] = choice.kind === 'hand'
        ? [{ label: '게임 쪽 유지', answer: { kind: 'hand', pick: 'keep-game' } }, { label: `${sender} 묶음 값으로 바꾸기`, answer: { kind: 'hand', pick: 'take-bundle' } }]
        : [{ label: '게임에 남기기', answer: { kind: choice.kind, pick: 'keep' } }, { label: '지우기', answer: { kind: choice.kind, pick: 'delete' } }]
      const text = choice.kind === 'hand'
        ? `${choice.gameChange ? `게임에서 ${choice.gameChange}` : '게임에서 고쳤고'} ${sender} ${v}도 손 위치가 바뀌었습니다`
        : choice.kind === 'removed-motion' && choice.model ? `아직 그림이 없는 모형 · ${sender} ${v}은 확정한 그림만 담아 게임의 모형을 남깁니다`
        : choice.kind === 'removed-trail' ? `${sender} ${v}에는 기본 동작만 있습니다 · ${choice.uses.length
          ? `게임에서 「${choice.uses[0].label}」를 켜 두었습니다 · 지우면 ${choice.walk ? '몸통·윗다리·아랫다리' : '머리·몸통·꼬리'} 그림이 사라지고 기본 동작으로 움직입니다` : `지우면 ${choice.walk ? '몸통·윗다리·아랫다리' : '머리·몸통·꼬리'} 그림이 사라집니다`}`
        : `${sender} ${v}에 없습니다`
      const missing = choice.kind === 'removed-motion' && choice.directions?.map(d => DIRECTION_LABELS[d.dir]).join('·')
      const uses = choice.kind === 'removed-motion' && choice.uses.map(use => use.label).join(', ')
      const lostKeys = choice.kind === 'removed-motion' && a?.kind === 'removed-motion' && a.pick === 'delete'
        ? [...new Set(choice.uses.flatMap(use => use.lostKeys ?? []))] : []
      // M3-merge: keep-game is off when the game's hand no longer fits the new motion; the reason sits beside it.
      const offWhy = choice.kind === 'hand' ? choice.keepGameDisabledReason ?? null : null
      return <div key={choice.id} className="ai-ask">
        <b>{choice.kind === 'removed-direction' ? `${DIRECTION_LABELS[choice.direction]} 기준 그림` : choice.kind === 'removed-trail' ? choice.walk ? '보행 부위' : '뱀의 몸통' : choice.kind === 'hand' ? `손 위치 · ${choiceMotionLabel(choice.gameName)}` : choiceMotionLabel(choice.gameName)}</b>
        <span>{missing && <strong>{missing} · </strong>}{text}{uses && ` · 게임에서는 ${uses}에 씁니다`}
          {lostKeys.length > 0 && <strong className="ai-warn ai-block">지우면 {lostKeys.join(' · ')} 키로 공격할 수 없어요</strong>}
          {offWhy && <span className="ai-warn ai-block">게임 쪽 유지 불가 · {offWhy}</span>}</span>
        {opts.map((opt) => {
          const on = a !== undefined && JSON.stringify(a) === JSON.stringify(opt.answer)
          const off = offWhy !== null && opt.answer.kind === 'hand' && opt.answer.pick === 'keep-game'
          return <button key={opt.label} type="button" className="ai-ask-btn" style={{ minHeight: 36 }} aria-pressed={on} disabled={off} aria-description={off ? offWhy ?? undefined : undefined}
            onClick={() => onAnswer(choice.id, opt.answer)}>{opt.label}<Picked on={on} /></button>
        })}
      </div>
    })}
  </section>
}

/** Why 「안 정함」 is off for an installed asset: the asset IPC sets a role but cannot clear one. */
const ROLE_CLEAR_OFF = '가져온 뒤에는 역할을 비울 수 없습니다.'

function ImportPortrait({ gameId, plan, view }: {
  gameId: string; plan: AixelImportPlan; view: Extract<AixelLibraryScreen, { state: 'ready' }>
}) {
  const actor = useImage(gameId, view.reference?.image ?? null)
  const [motions, set] = useState<Expression[]>([])
  useEffect(() => {
    let live = true
    void Promise.all(plan.bundleSummary.motions.map(async ({ name, durations, hold, sheet }) => {
      const picture = sheet && await window.wb.aixelImage(gameId, sheet, false).catch(() => null)
      return picture ? [{ name, durations, hold, sheet: picture }] : []
    })).then(rows => { if (live) set(rows.flat()) })
    return () => { live = false }
  }, [gameId, plan])
  return <PortraitPreview gameId={gameId} key={plan.planHash} info={plan.bundleSummary.portrait} motions={motions} actor={actor} />
}

function MotionConnection({ gameId, asset, onNewSkill }: { gameId: string; asset: string; onNewSkill?: (asset: string) => void }) {
  const save = useCharacterGame(gameId, asset)
  const side = useCombatView(gameId) === 'side'
  const { data: actor, error } = useWorkbenchQuery(wb => wb.getCharacter(gameId, asset), [gameId, asset], { gameId, scopes: ['assets', 'settings'] })
  if (error || save.problem) return <p className="ai-warn">{error || save.problem}</p>
  if (!actor || !save.game) return null
  const motions = actor.motions.filter(m => !m.unregistered)
  const choices = motions.filter(m => !m.of && !isBasePicture(m.name) && !directionPicture(m))
  const names = save.game.motionNames
  const tag = actor.role === 'player' ? 'player' : 'enemy'
  const move = statePick('move', motions, save.settings, names, tag, side)
  const idle = statePick('idle', motions, save.settings, names, tag, side).motion ?? idleMotion(motions)
  const attack = motions.find(m => m.name === names.attack || m.of === names.attack)
  const dirs = actor.directions
  const rows: DirectionId[] = dirs?.set === 'quarter' ? ['se', 'ne', 'sw', 'nw'] : ['s', 'e', 'n', 'w']
  const picture = (motion: typeof move.motion | undefined, direction: DirectionId, still = false): string => {
    if (!motion || !dirs) return '기준 그림'
    const choice = directionChoice(motions, { ...motion, name: motion.of ?? motion.name }, dirs, direction, still)
    const from = choice.source === direction ? '' : ' · ' + DIRECTION_LABELS[choice.source]
    const label = directionPicture(choice.motion) || isBasePicture(choice.motion.name) ? '기준 그림' : choice.motion.name
    return label + from + (choice.flip ? ' 뒤집기' : '')
  }
  return <section className="ai-card">
    <header><b>게임 연결</b>
      {!attack && choices.length > 0 && onNewSkill &&
        <button type="button" className="ai-small" onClick={() => onNewSkill(asset)}>공격 동작으로 새 스킬</button>}
    </header>
    {(!move.motion || move.own) && (choices.length ? <label>이동할 때 어떤 동작을 쓸까요? <select value={move.own ? save.settings.motions?.move : ''}
      onChange={event => {
        const name = event.target.value
        save.commit(current => setMotion(current, 'move', name || null))
      }}>
      <option value="">게임 기본값</option>
      {choices.map(m => <option key={m.name}>{m.name}</option>)}
    </select></label> : <span>이동에 쓸 동작이 없습니다.</span>)}
    {dirs && !side ? <table><thead><tr><th>방향</th><th>대기</th><th>이동</th><th>공격</th></tr></thead>
      <tbody>{rows.map(d => <tr key={d}><th>{DIRECTION_LABELS[d]}</th><td>{picture(idle, d, true)}</td>
        <td>{picture(move.motion, d)}</td><td>{attack ? picture(attack, d) : '스킬에서 정함'}</td></tr>)}</tbody>
    </table> : <span>대기 {idle?.name ?? '기준 그림'} · 이동 {move.motion?.name ?? '기준 그림'} · 공격 {attack?.name ?? '스킬에서 정함'}</span>}
  </section>
}

function GameValuesPanel({ values, onChange, onNameDone, saveNote, scaleNote, height, measure, roleClearOff, problem, disabled, naming, suggestion, roleWhy, scaleWhy }: {
  values: AixelGameValues; onChange: (next: AixelGameValues, field: ValueField) => void; onNameDone?: () => void
  suggestion?: AssetRole | null; roleWhy?: string; scaleWhy?: string
  saveNote: string; scaleNote: string | null; roleClearOff: boolean; problem: string | null; disabled: boolean; naming: boolean
  /** Height in the room at this scale, as 방에서의 크기 measures it; null while unknown. */
  height: number | null
  /** W75real2-11: `height` is the body's length. */
  measure?: 'length'
}) {
  const nameMissing = !values.displayName.trim()
  return <section className="ai-values">
    <header><b>게임 값</b>
      <span className={problem ? 'ai-note ai-warn' : 'ai-note'}>{problem ?? saveNote}</span></header>
    <div className="ai-values-row">
      <label className="ai-value"><span className="ai-sub">이름</span>
        <input disabled={disabled || naming} value={values.displayName} onChange={(e) => onChange({ ...values, displayName: e.target.value }, 'displayName')}
          onBlur={onNameDone} onKeyDown={(e) => { if (e.key === 'Enter') onNameDone?.() }} />
        <span className={nameMissing ? 'ai-warn' : 'ai-sub'}>{nameMissing ? '이름 필요' : ''}</span></label>
      <div className="ai-value"><span className="ai-sub">역할</span>
        <div className="ai-roles">{ROLES.map((role) => {
          const off = roleClearOff && role.id === null && values.role !== null
          return <button key={role.label} type="button" aria-label={role.label} aria-pressed={values.role === role.id} disabled={off || disabled} aria-description={off ? ROLE_CLEAR_OFF : suggestion === role.id ? '제안' : undefined}
            onClick={() => onChange({ ...values, role: role.id }, 'role')}>{role.label}{suggestion === role.id && <small aria-hidden className="ai-sub"> · 제안</small>}<Picked on={values.role === role.id} /></button>
        })}</div>
        <span className="ai-sub">{roleClearOff ? ROLE_CLEAR_OFF : roleWhy}</span></div>
      {values.role !== 'portrait' && <div className="ai-value"><span className="ai-sub">게임 배율</span>
        <div className="ai-scale"><button type="button" aria-label="배율 줄이기" disabled={disabled || values.gameScale <= 0.25} onClick={() => onChange({ ...values, gameScale: Math.max(0.25, values.gameScale - 0.25) }, 'gameScale')}>–</button>
          {/* Fixed width, so the + button does not move when the height appears or grows a digit. */}
          <span style={{ minWidth: '8.5em' }}>{formatGameScale(values.gameScale)}{height !== null ? ` · ${sideText(measure, height)}` : ''}</span>
          <button type="button" aria-label="배율 늘리기" disabled={disabled} onClick={() => onChange({ ...values, gameScale: values.gameScale + 0.25 }, 'gameScale')}>+</button></div>
        {scaleWhy && <span className="ai-sub">{scaleWhy}</span>}
        <span className={scaleNote ? 'ai-warn' : 'ai-sub'}>{scaleNote}</span></div>}
    </div>
  </section>
}

/** W75real2-11: the opaque rows of a frame, or for a body sized by its length its longer opaque side; null when empty. */
export function opaqueSide(data: Uint8ClampedArray, width: number, height: number, measure: 'length' | undefined): number | null {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
  }
  if (right < 0) return null
  return measure === 'length' ? Math.max(right - left + 1, bottom - top + 1) : bottom - top + 1
}

/** 「키 17px」, or 「몸길이 49px」 for a body sized by its length. */
export const sideText = (measure: 'length' | undefined, px: number): string => `${measure === 'length' ? '몸길이' : '키'} ${px}px`

/** Rows from the top of the first opaque pixel to the bottom of the last one, in the first frame (the long side for a length body). */
function useOpaqueHeight(sheet: SpriteSheet | null, measure?: 'length'): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    if (!sheet) { setHeight(null); return }
    let live = true
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = sheet.frameWidth
      canvas.height = sheet.frameHeight
      const g = canvas.getContext('2d')
      if (!g) return
      g.drawImage(img, 0, 0)
      const data = g.getImageData(0, 0, sheet.frameWidth, sheet.frameHeight).data
      if (live) setHeight(opaqueSide(data, sheet.frameWidth, sheet.frameHeight, measure))
    }
    img.src = sheet.image
    return () => { live = false }
  }, [sheet, measure])
  return height
}

const STAGE_HEIGHT = 400
const FLOOR = 70

/** 방에서의 크기: the asset next to a character already in the game, both at their game scale (4-2, 4-1d). */
function SizeStage({ gameId, view, picture, pose, body, measure, bodyHeight, stamp, name, scale, onRatio, onHeight, onOriginalScale, disabled }: {
  gameId: string; view: Extract<AixelLibraryScreen, { state: 'ready' }>; picture: AixelImageRef | null; pose?: AixelImageRef; body?: FrameBox['box']; measure: 'length' | undefined; bodyHeight?: number; stamp: string; name: string; scale: number
  onRatio: (ratio: number | null) => void
  onHeight: (height: number | null) => void
  onOriginalScale: () => void
  disabled: boolean
}) {
  const ref = view.reference
  const mine = useImage(gameId, picture, false, stamp)
  const standing = useImage(gameId, pose ?? null, false, stamp)
  const theirs = useImage(gameId, ref?.image ?? null)
  const measuredHeight = useOpaqueHeight(mine, measure)
  const myHeight = measure === undefined ? bodyHeight ?? measuredHeight : measuredHeight
  const theirHeight = useOpaqueHeight(theirs)
  const shown = myHeight === null ? null : Math.round(myHeight * scale)
  const theirShown = theirHeight === null || !ref ? null : Math.round(theirHeight * ref.gameScale)
  const base = ref?.referenceHeight ?? theirShown
  const ratio = shown !== null && base ? Math.round((shown / base) * 100) / 100 : null
  useEffect(() => { onRatio(ratio) }, [ratio, onRatio])
  useEffect(() => { onHeight(shown) }, [shown, onHeight])
  const tallest = Math.max(shown ?? 0, theirShown ?? 0, base ?? 0, 1)
  const zoom = Math.max(1, Math.min(3, Math.floor((STAGE_HEIGHT - FLOOR - 60) / tallest)))
  const sprite = (sheet: SpriteSheet | null, factor: number, left: string, tag: string, box?: FrameBox['box']) => sheet && <div className="ai-stage-actor" style={{ left, bottom: FLOOR }}>
    <span className="ai-stage-tag">{tag}</span>
    <span style={{ display: 'block', position: 'relative', width: sheet.frameWidth * factor * zoom, height: sheet.frameHeight * factor * zoom, backgroundImage: `url(${sheet.image})`,
      backgroundSize: `${sheet.sheetWidth * factor * zoom}px ${sheet.sheetHeight * factor * zoom}px`, imageRendering: sheet.display === 'smooth' ? 'auto' : 'pixelated' }}>
      {box && <span className="ai-stage-body" role="img" aria-label="맞는 범위" title="게임에서 맞는 범위 · 스킬 화면에서 끌어 고칩니다" style={{ left: (sheet.frameWidth * factor / 2 + box.x) * zoom,
        top: ((box.groundY ?? sheet.frameHeight) * factor + box.y) * zoom, width: box.width * zoom, height: box.height * zoom }} />}
    </span>
  </div>
  return <div className="ai-stage" style={{ height: STAGE_HEIGHT }}>
    <div className="ai-stage-controls">
      <span className="ai-stage-corner">방에서의 크기{ref ? ` · ${ref.name}` : ''}</span>
      <button type="button" className="ai-small" disabled={disabled} onClick={onOriginalScale}>원래 크기(1배)</button>
    </div>
    <span className="ai-stage-corner ai-right">{view.profile?.summary ? `${view.profile.summary} · ` : ''}{zoom}배로 보는 중</span>
    <div className="ai-stage-floor" style={{ height: FLOOR }} />
    {base !== null && <div className="ai-stage-line" style={{ bottom: FLOOR + base * zoom }}><span>기준 키 {base}px</span></div>}
    {ref && sprite(theirs, ref.gameScale, '28%', `${ref.name} · 키 ${theirShown ?? '?'}px`)}
    {sprite(standing ?? mine, scale, '62%', `${name} · 게임 배율 ${formatGameScale(scale)}${shown !== null ? ` · ${sideText(measure, shown)}` : ''}${ratio !== null ? ` · 기준의 ${ratio}배` : ''}`, body)}
  </div>
}

function choiceDone(choice: AixelImportChoice, answer: AixelImportAnswer | undefined): boolean {
  if (!answer && choice.kind === 'removed-motion' && choice.model) return true
  if (!answer && choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion)) return true
  if (!answer || !answerAllowed(choice, answer)) return false
  if (answer.kind === 'lost-frames' && answer.pick === 'move' && choice.kind === 'lost-frames') return choice.values.every((value) => answer.moves[value.id] !== undefined)
  return true
}

export interface AixelImportProps {
  onGameScreen: (source: AixelSource) => void
  onBackground: (room: GameMapRoom, background: string) => void
  gameId: string
  /** Where the screen was opened from, e.g. 「방 편집기에서 열었습니다」, and the way back. */
  from: { label: string; back: string; onBack: () => void }
  /** Opens this asset first (aixel assetId). */
  focus?: string | null
  requestedVersion?: number
  library?: string
  onBusy?: (busy: boolean) => void
  /** 1-5: where an imported asset is used next, the 방 list or the skill library. */
  onRooms?: () => void
  onSkills?: () => void
  onNewSkill?: (asset: string) => void
}

type ValueField = keyof AixelGameValues
const FIELD_LABEL: Record<ValueField, string> = { displayName: '이름', role: '역할', gameScale: '게임 배율' }
const scaleFor = (plan: AixelImportPlan, role: AssetRole | null) =>
  role === 'portrait' ? { gameScale: 1, why: undefined } : plan.roleScales?.[role === 'player' ? 'player' : 'other'] ?? { gameScale: plan.suggested?.gameScale ?? 1, why: plan.scaleWhy }
const sourceKey = (gameId: string, source: AixelSource): string => JSON.stringify([gameId, source.libraryId, source.assetId])

export function AixelImport(props: AixelImportProps) {
  const [picked, setPicked] = useState<string>()
  return <LibraryImport key={picked ?? ''} {...props} library={picked ?? props.library} focus={picked ? null : props.focus} switchTo={setPicked} />
}

function LibraryImport({ gameId, from, focus, requestedVersion, onBusy, onRooms, onSkills, onNewSkill, onGameScreen, onBackground, library, switchTo }:
  AixelImportProps & { switchTo: (path: string) => void }) {
  const targetGame = useGameLabel()
  const [view, setView] = useState<AixelLibraryScreen | null>(null)
  const openedLibrary = useRef<string | undefined>(undefined)
  const [libraryProblem, setLibraryProblem] = useState<string | null>(null)
  const [planProblem, setPlanProblem] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  /** The filter a re-read keeps the pick in (read() is made once per game). */
  const filterRef = useRef<Filter>('all')
  filterRef.current = filter
  const [selected, setSelected] = useState<string | null>(focus ?? null)
  /** s2-F09: the asset last picked on purpose (not by a filter), shown again when a filter lists it. */
  const lastPicked = useRef<string | null>(focus ?? null)
  const requested = useRef(focus && requestedVersion ? { assetId: focus, version: requestedVersion, retry: true } : null)
  const [openNotice, setOpenNotice] = useState<string | null>(null)
  const choose = (id: string | null): void => {
    if (id === null) ++libraryTicket.current
    requested.current = null
    setOpenNotice(null)
    lastPicked.current = id
    setSelected(id)
  }
  /** s2-F08: the list is brought to the shown row when the screen opens and when a filter shows it again. */
  const listRef = useRef<HTMLUListElement>(null)
  const listScrolled = useRef(false)
  const [plan, setPlan] = useState<AixelImportPlan | null>(null)
  const [strikes, setStrikes] = useState<AixelStrikePicks>({})
  const [answers, setAnswers] = useState<Record<string, AixelImportAnswer>>({})
  const [values, setValues] = useState<AixelGameValues | null>(null)
  /** Values as last saved in the game (installed assets), to fall back to when a save is refused. */
  const [saved, setSaved] = useState<AixelGameValues | null>(null)
  const [saveProblem, setSaveProblem] = useState<string | null>(null)
  /** Bundle being installed; another pick does not take over its result. */
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<AixelImportResult | null>(null)
  const roomApproval = result?.status === 'needs-room-approval' ? result : null
  const roomApprovalCard = useRef<HTMLElement>(null)
  useEffect(() => {
    if (roomApproval) roomApprovalCard.current?.scrollIntoView({ block: 'start' })
  }, [roomApproval])
  /** 다시 읽기 also compares the picked bundle again. */
  const [reread, setReread] = useState(0)
  const [ratio, setRatio] = useState<number | null>(null)
  const [stageHeight, setStageHeight] = useState<number | null>(null)
  /** Interrupted imports recovery finished or rolled back while this screen was open. */
  const [recovery, setRecovery] = useState<{ done: NonNullable<AixelNotices['recovered']>; undone: NonNullable<AixelNotices['rolledBack']> }>({ done: [], undone: [] })
  const [batchNote, setBatchNote] = useState('')
  const [batchProblems, setBatchProblems] = useState<BatchProblem[]>([])
  const rejoinGiven = useRef<RejoinAnswers>({})
  const [roomTargets, setRoomTargets] = useState<AixelRoomTarget[]>([])
  const [roomNote, setRoomNote] = useState('')
  const [roomProblems, setRoomProblems] = useState<string[]>([])
  const [confirmRooms, setConfirmRooms] = useState(false)
  const [valueBusy, setValueBusy] = useState(false)
  /** The name saves when its field is left, so the press that left it starts the save: that button stays on and waits. */
  const [naming, setNaming] = useState(false)
  const nameSave = useRef<Promise<boolean> | null>(null)
  const pressed = useRef<(() => void) | null>(null)
  const afterName = (act: () => void): void => {
    if (!nameSave.current) return act()
    const waiting = pressed.current !== null
    pressed.current = act
    if (waiting) return
    void nameSave.current.then((ok) => {
      const next = pressed.current
      pressed.current = null
      if (ok) next?.()
    })
  }
  useLayoutEffect(() => {
    onBusy?.(busy !== null || valueBusy || naming)
    return () => onBusy?.(false)
  }, [busy, valueBusy, naming, onBusy])
  /** `asset`: the character the question is about; it never carries over to another one. */
  const [scalePrompt, setScalePrompt] = useState<{ asset: string; next: AixelGameValues; targets: AixelRoomTarget[] } | null>(null)
  /** Registered folder of the installed asset as it is now (after an install or on the same version). */
  const [installedNow, setInstalledNow] = useState<AixelFolderSummary | null>(null)

  // Only the latest request of each kind may write state; an older answer arriving late is dropped.
  const libraryTicket = useRef(0)
  const planTicket = useRef(0)
  /** Responses belong to the selected game, library and asset. A new edition keeps the same key. */
  const shown = useRef<string | null>(null)
  const editedValues = useRef(new Map<string, Partial<AixelGameValues>>())
  /** Last plan and answers, kept across a reload so answers that still hold carry over. */
  const last = useRef<{ plan: AixelImportPlan | null; answers: Record<string, AixelImportAnswer> }>({ plan: null, answers: {} })
  last.current = { plan, answers }

  const madeFor = useRef<string | undefined>(undefined)
  const read = useCallback(async (recheck?: BatchProblem[], returning = false) => {
    const ticket = ++libraryTicket.current
    try {
      const selectedLibrary = library ?? openedLibrary.current
      let next = await window.wb.aixelLibrary(gameId, true, selectedLibrary, focus ?? undefined)
      if (ticket !== libraryTicket.current) return
      const target = requested.current
      const editionIn = (screen: AixelLibraryScreen): number =>
        screen.state === 'ready' ? screen.entries.find(row => row.source.assetId === target?.assetId)?.source.exportVersion ?? 0 : 0
      if (target?.retry && editionIn(next) < target.version) {
        target.retry = false
        next = await window.wb.aixelLibrary(gameId, true, selectedLibrary, focus ?? undefined)
        if (ticket !== libraryTicket.current) return
      }
      if (target && requested.current === target) {
        const edition = editionIn(next)
        const found = edition >= target.version
        lastPicked.current = found ? target.assetId : null
        setSelected(lastPicked.current)
        setOpenNotice(found
          ? edition > target.version ? `요청한 ${target.version}번째보다 새 묶음이 있음` : null
          : `${target.version}번째 묶음을 아직 찾지 못함 · 다시 읽기`)
      }
      if (next.state === 'ready' && recheck?.length) {
        const rows = new Map(next.entries.map((row) => [sourceKey(gameId, row.source), row]))
        const resolved = new Set<BatchProblem>()
        await Promise.allSettled(recheck.map(async (issue) => {
          const row = issue.blockedSource && rows.get(issue.blockedSource)
          if (!row || issue.blockedVersion !== row.source.exportVersion) { resolved.add(issue); return }
          const checked = await window.wb.aixelPlan(gameId, row.bundle)
          if (checked.status !== 'blocked' || !planForEdition(checked, row)) resolved.add(issue)
        }))
        if (ticket !== libraryTicket.current) return
        if (resolved.size) setBatchProblems((current) => current.filter((issue) => !resolved.has(issue)))
      }
      // After an install the tab may no longer have new bundles. Keep its result in view.
      if (next.state === 'ready') openedLibrary.current = next.library
      setView(next)
      // Sizes were compared with the game's settings of the last read.
      const summary = next.state === 'ready' ? next.profile?.summary : undefined
      if (recheck || (madeFor.current && summary !== madeFor.current)) setReread((n) => n + 1)
      madeFor.current = summary
      setLibraryProblem(null)
      if (next.state !== 'ready') return
      // The pick stays in what the list shows: a filter left empty shows nothing on the right either.
      if (!requested.current) setSelected((current) => pickInFilter(next.entries, filterRef.current, current, returning ? null : lastPicked.current))
      if (next.recovered.length || next.rolledBack.length) {
        setRecovery((all) => ({ done: [...all.done, ...next.recovered], undone: [...all.undone, ...next.rolledBack] }))
      }
    } catch (e) {
      if (ticket === libraryTicket.current) setLibraryProblem(errorText(e))
    }
  }, [gameId, library, focus])
  useEffect(() => { void read() }, [read])
  useEffect(() => {
    if (busy || valueBusy || naming || scalePrompt || confirmRooms || roomApproval) return
    const refresh = () => {
      if (!nameSave.current) void read(undefined, true)
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [read, busy, valueBusy, naming, scalePrompt, confirmRooms, roomApproval])
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId === gameId && event.scope === 'settings') void read()
  }), [gameId, read])

  const entries = view?.state === 'ready' ? view.entries : []
  const hasBackground = view?.state === 'ready' && view.direct.some(row => row.kind === 'background')
  const [rooms, setRooms] = useState<GameMapRoom[] | null>(null)
  const [roomName, setRoomName] = useState('')
  const room = rooms?.find(row => row.name === roomName) ?? rooms?.[0]
  useEffect(() => {
    if (!hasBackground) return
    let current = true
    window.wb.makerMap(gameId).then(map => {
      if (current) setRooms(map.rooms.filter(row => row.layout))
    }, error => { if (current) setLibraryProblem(errorText(error)) })
    return () => { current = false }
  }, [gameId, hasBackground])
  const batch = batchPlan(entries)
  const entry = entries.find((e) => e.source.assetId === selected) ?? null
  const selectedSource = entry ? sourceKey(gameId, entry.source) : null
  shown.current = selectedSource

  const loadPlan = useCallback(async (row: AixelLibraryEntry, rejoins?: RejoinAnswers) => {
    const key = sourceKey(gameId, row.source)
    const ticket = ++planTicket.current
    const fresh = (): boolean => ticket === planTicket.current && shown.current === key
    setPlanProblem(null)
    try {
      const asked = window.wb.aixelPlan(gameId, row.bundle, rejoins)
      holdThumbs(asked)
      const next = await asked
      if (!fresh()) return
      if (!planForEdition(next, row)) {
        setPlan(null)
        setPlanProblem(next.source.assetId
          ? '묶음이 바뀌었습니다. 목록을 다시 읽으세요.'
          : '검사한 묶음 번호를 확인할 수 없습니다. 목록을 다시 읽으세요.')
        await read()
        return
      }
      const before = last.current
      setPlan(next)
      // Only answers whose files, values and motion did not change carry over (import-contract.md 계획 해시).
      const kept = carryAnswers(before.plan, next, before.answers)
      for (const choice of next.choices) {
        if (choice.kind === 'item-made-for') kept[choice.id] ??= { kind: 'item-made-for', pick: 'keep-game' }
        if (choice.kind === 'removed-motion') kept[choice.id] ??= { kind: 'removed-motion', pick: 'keep' }
      }
      setStrikes({})
      setAnswers(kept)
      const nextKey = sourceKey(gameId, next.source)
      const chosen = next.status === 'first-install' ? editedValues.current.get(nextKey) : undefined
      if (next.installed) editedValues.current.delete(nextKey)
      const start = next.suggested ? { ...next.suggested, gameScale: scaleFor(next, chosen?.role === undefined ? next.suggested.role : chosen.role).gameScale, ...chosen }
        : next.gameKeeps ? { displayName: next.gameKeeps.displayName, role: next.gameKeeps.role, gameScale: next.gameKeeps.gameScale } : null
      setValues(start)
      setSaved(next.gameKeeps ? start : null)
      setSaveProblem(null)
    } catch (e) {
      if (!fresh()) return
      setPlan(null)
      setPlanProblem(errorText(e))
    }
  }, [gameId, read])
  useEffect(() => { setResult(null) }, [selectedSource, reread])
  useEffect(() => {
    // A scale question belongs to the character it was asked for.
    setScalePrompt(null)
    // A reload of the same bundle keeps the plan on screen (no layout shift); another bundle starts empty.
    const previous = last.current.plan
    if (previous && (!entry || !sameSource(previous.source, entry.source))) { setPlan(null); setAnswers({}) }
    if (entry) void loadPlan(entry, previous && sameSource(previous.source, entry.source) ? previous.rejoins : undefined)
    // Reload when the picked bundle or its version changes
  }, [entry?.bundle, entry?.source.exportVersion, gameId, loadPlan, reread, selectedSource])

  const planFits = planForEdition(plan, entry)

  const counts = useMemo(() => ({
    all: entries.length, newer: entries.filter((e) => e.status === 'newer').length,
    new: entries.filter((e) => e.status === 'new').length, same: entries.filter((e) => e.status === 'same').length
  }), [entries])
  const rows = entries.filter((e) => inFilter(e, filter))
  const pickFilter = (next: Filter): void => {
    requested.current = null
    setOpenNotice(null)
    filterRef.current = next
    setFilter(next)
    listScrolled.current = false
    setSelected((current) => pickInFilter(entries, next, current, lastPicked.current))
  }
  useEffect(() => {
    if (listScrolled.current || selected === null) return
    const list = listRef.current
    const row = list?.querySelector('[aria-current="true"]')
    if (!list || !row) return
    listScrolled.current = true
    // A row already in view stays where it is; one out of view comes only to the nearest edge, so the filters above move
    // no more than needed (review b4). Thumbnails above it and the panel's own height can still change: the row is kept in
    // view while they settle, until the person scrolls.
    const bring = (): void => row.scrollIntoView({ block: 'nearest' })
    const frame = requestAnimationFrame(bring)
    const settling = new ResizeObserver(bring)
    const scroller = list.closest('.ai-list')
    settling.observe(list)
    if (scroller) settling.observe(scroller)
    const stop = (): void => settling.disconnect()
    const timer = setTimeout(stop, 1500)
    scroller?.addEventListener('wheel', stop, { once: true })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      stop()
      scroller?.removeEventListener('wheel', stop)
    }
  }, [selected, view, filter])

  const pickLibrary = async (): Promise<void> => {
    try {
      const picked = await window.wb.aixelPickLibrary(gameId, 'replace', view?.state === 'unreadable' ? view.library : undefined)
      if (picked && 'problem' in picked) setLibraryProblem(picked.problem)
      else if (picked && view?.links) switchTo(picked.library)
      else if (picked) await read()
    } catch (e) { setLibraryProblem(errorText(e)) }
  }

  const locateRooms = async (materials: AixelRoomMaterial[]): Promise<void> => {
    try {
      const targets = await window.wb.aixelAffectedRooms(gameId, materials)
      if (!targets.length) return
      setRoomTargets((current) => [...new Map([...current, ...targets].map((target) => [target.name, target])).values()])
      setRoomNote('')
      setRoomProblems([])
    } catch (e) {
      setRoomProblems([errorText(e)])
    }
  }

  const republishRooms = async (confirmed = false): Promise<void> => {
    if (busy) return
    if (!confirmed && roomTargets.some(({ unchecked }) => unchecked)) {
      setConfirmRooms(true)
      return
    }
    setConfirmRooms(false)
    setBusy('rooms')
    try {
      const done = await window.wb.aixelRepublishRooms(gameId, roomTargets, confirmed)
      setRoomNote(done.updated ? `방 ${done.updated}개 다시 넣음` : '')
      setRoomProblems(done.problems.map(({ name, message }) => `${roomTargets.find((room) => room.name === name)?.title ?? name} · ${message}`))
      setRoomTargets([])
    } catch (e) {
      setRoomProblems([errorText(e)])
    } finally {
      setBusy(null)
    }
  }

  /** `only`: the rows to take instead of the whole 한꺼번에 가져오기 (a 문틀 벌's missing cells, B08). */
  const installBatch = async (only?: AixelLibraryEntry[]): Promise<void> => {
    if (busy) return
    const { ordered, characters } = only ? { ordered: only, characters: [] } : batch
    const installed = new Set<string>()
    const installedBySets = new Set<string>()
    const materials: AixelRoomMaterial[] = []
    const issues: BatchProblem[] = []
    setBusy('batch')
    setBatchNote('')
    setBatchProblems([])
    try {
      for (const row of ordered) {
        const name = rowName(row)
        try {
          const next = await window.wb.aixelPlan(gameId, row.bundle)
          if (!planForEdition(next, row)) {
            issues.push({ text: `${name} · 묶음 다시 확인 필요` })
            continue
          }
          if (next.status === 'blocked') {
            issues.push({ text: `${name} · 가져오기 불가 · ${blockedPlanText(next)}`,
              blockedSource: sourceKey(gameId, row.source), blockedVersion: row.source.exportVersion })
            continue
          }
          const id = row.source.assetId
          const fromSet = installedBySets.has(id)
          if (next.status === 'same') {
            if (fromSet) installed.add(id)
            continue
          }
          const newerThanSet = fromSet && next.status === 'update' && next.installed &&
            next.installed.exportVersion < next.source.exportVersion
          const listedUpdate = row.status === 'newer' && next.status === 'update' && next.installed && row.installed &&
            next.installed.exportVersion === row.installed.exportVersion && next.installed.asset === row.installed.asset
          const firstInstall = row.status === 'new' && next.status === 'first-install'
          if (next.rejoin || !(firstInstall || newerThanSet || listedUpdate)) {
            issues.push({ text: `${name} · 묶음 선택 필요` })
            continue
          }
          const done = await window.wb.aixelApply(gameId, { bundle: row.bundle, planHash: next.planHash, comparison: next.comparison, answers: {} })
          if ('why' in done) { issues.push({ text: `${name} · ${done.why}` }); continue }
          if (done.status === 'kept-installed') { issues.push({ text: `${name} · ${done.kept.join(' · ')}` }); continue }
          if (done.status === 'already-installed') continue
          installed.add(id)
          if (row.formatWarning) issues.push({ text: `「${name}」 ${row.formatWarning}`, warning: true })
          for (const effect of done.installedEffects ?? []) installedBySets.add(effect)
          materials.push({ kind: row.kind, asset: done.asset })
        } catch (e) {
          issues.push({ text: `${name} · ${errorText(e)}` })
        }
      }
      // Like 다시 읽기: the list, then the picked bundle's plan (its bundle and version did not change, only what is installed).
      await read()
      setReread((n) => n + 1)
      await locateRooms(materials)
      setBatchNote(installed.size ? `${installed.size}개 가져옴` : '')
      setBatchProblems(issues)
      if (characters.length) {
        filterRef.current = 'new'
        setFilter('new')
        choose(characters[0])
      }
    } finally {
      setBusy(null)
    }
  }

  const install = async (roomApproval?: string): Promise<void> => {
    if (!plan || !entry || plan.rejoin || plan.status === 'blocked' || !selectedSource || !planFits || busy) return
    const target = plan.source.assetId
    const folder = entry.bundle
    setBusy(target)
    // The count of an earlier 한꺼번에 가져오기 is not this install's result.
    setBatchNote('')
    try {
      const next = await window.wb.aixelApply(gameId, { bundle: folder, planHash: plan.planHash, comparison: plan.comparison, rejoins: plan.rejoins, answers, strikes, roomApproval, ...((plan.status === 'first-install' || offerPortrait) && values ? { gameValues: values } : {}) })
      const finished = next.status === 'installed' || next.status === 'updated' || next.status === 'already-installed'
      if (finished) {
        editedValues.current.delete(selectedSource)
        setBatchProblems((current) => current.filter((issue) => issue.blockedSource !== selectedSource))
      }
      if (next.status === 'installed' || next.status === 'updated') await locateRooms([{ asset: next.asset, kind: plan.kind }])
      // Leave the movement picker visible before advancing to the next character.
      const motions = plan.bundleSummary.motions
      const askMove = next.status === 'installed' && plan.kind === 'character' && values?.role !== 'portrait' && !findMotionFor(motions, 'walk') &&
        motions.some(m => !m.of && !isBasePicture(m.name))
      const following = finished && !askMove ? nextCharacter(entries, target) : null
      if (following && shown.current === selectedSource) choose(following)
      else if (finished && shown.current === selectedSource && (filterRef.current === 'new' || filterRef.current === 'newer')) {
        filterRef.current = 'all'
        setFilter('all')
      }
      // Another asset was picked meanwhile: its screen stays; only the list learns about the install.
      if (shown.current !== selectedSource) { if (finished) await read(); return }
      setResult(next)
      if (next.status === 'stale') { await loadPlan(entry, plan.rejoins); return }
      if (next.status === 'failed' && !next.unchanged) { await read(); await loadPlan(entry) }
      if (finished) {
        if ((plan.status === 'first-install' || offerPortrait) && values) setSaved(values)
        await read()
      }
    } catch (e) {
      if (shown.current === selectedSource) setResult({ status: 'failed', why: errorText(e), unchanged: true })
    } finally {
      setBusy(null)
    }
  }

  const installedDir = result && 'dir' in result && (result.status === 'installed' || result.status === 'updated' || result.status === 'already-installed')
    ? result.dir : plan?.status === 'same' ? plan.installed?.dir ?? null : null
  useEffect(() => {
    setInstalledNow(null)
    if (!installedDir) return
    let live = true
    window.wb.aixelInstalledSummary(gameId, installedDir).then((next) => { if (live) setInstalledNow(next) }, () => { if (live) setInstalledNow(null) })
    return () => { live = false }
  }, [gameId, installedDir, result, plan?.planHash])

  /** One value of an installed asset saves right away (4-1d 「변경 즉시 저장」); a refused save shows the saved value and why. */
  const saveInstalled = async (next: AixelGameValues, field: ValueField, scaleTargets?: AixelRoomTarget[]): Promise<boolean> => {
    if (valueBusy || (field === 'displayName' && naming)) return false
    const asset = plan?.installed?.asset ?? (result && 'asset' in result ? result.asset : null)
    setValues(next)
    if (!asset || !saved || next[field] === saved[field]) return true
    if (scaleTargets !== undefined && scalePrompt?.asset !== asset) { setScalePrompt(null); return false }
    if (field === 'displayName' && !next.displayName.trim()) return false
    if (field === 'role' && next.role === null) return false
    const undo = (why: string): void => {
      setValues((now) => now && { ...now, [field]: saved[field], gameScale: saved.gameScale })
      setSaveProblem(`${FIELD_LABEL[field]} 저장 실패 · ${why}`)
    }
    const setSaving = field === 'displayName' ? setNaming : setValueBusy
    setSaving(true)
    try {
      if (field === 'gameScale' && scaleTargets === undefined) {
        const targets = await window.wb.aixelPlacedActors(gameId, asset)
        if (targets.length) {
          setScalePrompt({ asset, next, targets })
          return false
        }
      }
      setScalePrompt(null)
      const done = field === 'displayName' ? await window.wb.assetRename(gameId, asset, next.displayName)
        : field === 'role' && next.role !== null ? await window.wb.assetSetRole(gameId, asset, next.role)
          : await window.wb.assetSetGameScale(gameId, asset, next.gameScale)
      if (!done.ok) { undo('message' in done ? done.message : done.problems.map((p) => p.message).join(' ')); return false }
      setSaved((now) => now && { ...now, [field]: next[field], ...(next.role === 'portrait' && { gameScale: 1 }) })
      setSaveProblem(null)
      if (scaleTargets?.length) {
        try {
          const changed = await window.wb.aixelScalePlacedActors(gameId, asset, next.gameScale, scaleTargets)
          setRoomNote(changed.updated ? `방 ${changed.updated}개 · 배율 변경됨` : '')
          setRoomProblems(changed.problems.map(({ name, message }) => `${scaleTargets.find((room) => room.name === name)?.title ?? name} · ${message}`))
        } catch (e) {
          setRoomProblems([errorText(e)])
        }
      }
      return true
    } catch (e) {
      undo(errorText(e))
      return false
    } finally {
      setSaving(false)
    }
  }
  /** An emptied name goes back to the saved one when the field is left. */
  const nameDone = (): void => {
    if (!values || !saved) return
    if (!values.displayName.trim()) { setValues({ ...values, displayName: saved.displayName }); return }
    const task = saveInstalled(values, 'displayName')
    nameSave.current = task
    void task.finally(() => { if (nameSave.current === task) nameSave.current = null })
  }

  const libraryLabel = view?.state === 'ready' ? `보관함 「${view.libraryName}」` : ''
  const profileSummary = view?.state === 'ready' && view.profile?.summary ? `게임 프로필 · ${view.profile.summary}` : ''
  const profileLabel = [targetGame && `받는 게임 ${targetGame}`, profileSummary].filter(Boolean).join(' · ')
  const crumbs = <><header className="ai-top">
    <b>aixel에서 가져오기</b>
    {view?.state === 'ready' ? <>
      {!view.links && <span className="ai-top-info" title={libraryLabel}>{libraryLabel}</span>}
      <span className="ai-sub ai-top-info ai-grow" title={profileLabel}>{profileLabel}</span>
      <span className="ai-sub">{when(view.readAt)}에 읽음</span>
      <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={!!busy || valueBusy || !!scalePrompt || confirmRooms} onClick={() => afterName(() => { setBatchNote(''); void read(batchProblems) })}>다시 읽기</button>
    </> : <span className="ai-grow" />}
    <span className="ai-sub ai-top-info" title={from.label}>{from.label}</span>
    <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={from.onBack}>{from.back}</button>
  </header>
    {view?.links && view.state !== 'no-library' && <nav className="ai-libraries" aria-label="연결한 보관함">
      {view.links.map(link => <button type="button" key={link.path} title={link.path}
        aria-pressed={link.path === view.library} disabled={!!busy || valueBusy || !!scalePrompt || confirmRooms}
        onClick={() => link.path !== view.library && afterName(() => switchTo(link.path))}>
        {link.label}{link.why ? <span className="ai-warn"> · 연결 확인</span> : !!link.updates && <span className="ai-chip">새 묶음 {link.updates}</span>}
      </button>)}
    </nav>}
  </>

  if (view?.state !== 'ready') {
    const missing = view?.state === 'no-library'
    const reason = libraryProblem ?? (view?.state === 'unreadable' ? view.why : null)
    return <div className="ai-screen">{crumbs}
      <div className="ai-empty"><section className="ai-empty-card">
        <h2 role="status">{missing ? 'aixel 보관함 없음' : reason !== null ? '보관함 읽기 실패' : '보관함 읽는 중'}</h2>
        {reason !== null && <ErrorDetails reason={reason} />}
        {reason !== null && <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => void read()}>다시 시도</button>}
        {view && <button type="button" className="ai-go" onClick={() => void pickLibrary()}>{missing ? 'aixel 보관함 고르기' : '다른 폴더 고르기'}</button>}
      </section></div>
    </div>
  }

  const left = plan?.choices.filter(choice => !skipChoice(choice, answers) && !choiceDone(choice, answers[choice.id])).length ?? 0
  const asks = plan?.choices.filter((c): c is AskChoice => c.kind === 'removed-motion' || c.kind === 'removed-direction' || c.kind === 'removed-trail' || c.kind === 'hand') ?? []
  const keepingGame = plan?.choices.some(choice => choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion) && answers[choice.id]?.pick !== 'take-bundle')
  const imported = result && (result.status === 'installed' || result.status === 'updated') ? result : null
  const connected = plan?.kind === 'character' && values && values.role !== 'portrait'
    ? imported?.asset ?? (plan.status === 'same' ? plan.installed?.asset : null) : null
  const failed = result?.status === 'failed' || result?.status === 'needs-choices' ? result : null
  const edition = plan?.source.exportVersion
  const v = edition === undefined ? '' : aixelBundleLabel(edition)
  const listedInstall = plan?.status === 'blocked' || plan?.rejoin || imported ? entry?.installed : plan?.installed
  const nameMissing = plan?.kind === 'character' && plan.status === 'first-install' && !values?.displayName.trim()
  const offerPortrait = !imported && plan?.status === 'update' && plan.bundleSummary.portrait && plan.gameKeeps && plan.gameKeeps.role !== 'portrait'
  const beforeInstall = plan?.status === 'first-install' && !imported
  const compare = !imported && plan?.status === 'update' && !!plan.installed && plan.source.exportVersion > plan.installed.exportVersion
  const kindCompareFile = compare && plan?.bundleSummary.base && (plan.bundleSummary.itemPictureChanged || ['prop', 'material', 'tileset'].includes(plan.kind))
    ? plan.files.find((file) => file.images?.bundle?.path === plan.bundleSummary.base?.path) : undefined
  const summary = beforeInstall ? plan?.bundleSummary ?? null : installedNow
  const installing = busy !== null
  const valuesDisabled = installing || valueBusy || !!scalePrompt
  const changeValues = (next: AixelGameValues, field: ValueField): void => {
    if (next.role === 'portrait') next = { ...next, gameScale: 1 }
    if (beforeInstall && selectedSource) {
      const prior = editedValues.current.get(selectedSource)
      editedValues.current.set(selectedSource, { ...prior, [field]: next[field] })
      // The suggested scale follows the role until the person sets one.
      if (field === 'role' && plan && prior?.gameScale === undefined) next = { ...next, gameScale: scaleFor(plan, next.role).gameScale }
    } else if (field !== 'displayName' && next[field] !== values?.[field]) {
      afterName(() => { void saveInstalled(next, field) })
      return
    }
    setValues(next)
  }

  const strikeCards = !imported && plan?.status === 'update' ? plan.motions.flatMap(pair => {
    if (!pair.strikes || answers['frames:' + pair.motionId]?.pick === 'keep-game') return []
    const file = plan.files.find(f => f.path === pair.bundleName + '.png')
    if (!file || answers['file:' + file.path]?.pick === 'keep-game') return []
    return [{ file, skills: pair.strikes, keepPicture: pair.keepsStrikePicture }]
  }) : []
  const skillChanges = strikeCards.flatMap(card => card.skills).reduce((count, strike) => {
    const pick = strikes[strike.id]
    return count + Number(!!pick?.timing) + Number(!!pick?.range) + Number(!!pick?.warning)
  }, 0)
  const standsAs = findMotionFor(summary?.motions.filter(m => m.sheet) ?? [], 'idle')
  const standBody = plan?.bodyBoxes?.[standsAs?.name ?? '기준그림']
  const directOnly = !entries.length && view.direct.length > 0
  const showList = !directOnly || view.otherProfiles.length > 0 || view.gameOnly.count > 0 || recovery.done.length > 0 || recovery.undone.length > 0
  const locked = installing || valueBusy || !!scalePrompt || confirmRooms || !!roomApproval
  const shortcuts = view.direct.length > 0 && <section className="ai-direct" aria-label="바로 쓰는 묶음">
    {view.direct.map(({ kind, name, source, conflict }) => <div key={source.assetId}>
      {conflict ? <span className="ai-warn">〈{name}〉과 ID가 같은 묶음이 다른 보관함에도 있습니다. 한 곳만 연결하세요.</span> : kind === 'ui' ? <>
        <span>UI 한 벌 〈{name}〉은 게임 화면에서 씁니다.</span>
        <button className="ai-small" disabled={locked} onClick={() => afterName(() => onGameScreen(source))}>게임 화면에서 열기</button>
      </> : <>
        <span>배경 〈{name}〉은 방 그림에서 씁니다.</span>
        {rooms && room && <select aria-label="배경을 쓸 방" value={room.name} onChange={event => setRoomName(event.target.value)}>
          {rooms.map(row => <option key={row.name} value={row.name}>{row.title || row.name}</option>)}
        </select>}
        {room ? <button className="ai-small" disabled={locked} onClick={() => afterName(() => onBackground(room, source.assetId))}>방 그림에서 열기</button>
          : rooms && onRooms && <button className="ai-small" disabled={locked} onClick={() => afterName(onRooms)}>방 만들러 가기</button>}
      </>}
    </div>)}
  </section>
  const sender = view.app === 'aixel-paint' ? 'Paint' : view.app === 'aixel-3d' ? '3D' : 'aixel'
  const resend = sender === 'Paint' ? 'Paint에서 작업 열기 → 보내기 설정 → 받는 게임에서 이 게임 선택 → 게임에 보내기'
    : sender === '3D' ? '3D에서 작업 열기 → 게임에 보내기 → 보낼 게임에서 이 게임 선택 후 보내기'
    : 'aixel에서 이 게임으로 보내면 가져올 수 있습니다.'
  return <BundleSender.Provider value={sender}><div className="ai-screen">{crumbs}
    {openNotice && <p role="status" className="ai-sub">{openNotice}</p>}
    {!directOnly && shortcuts}
    <div className="ai-body">
      {showList && <aside className="ai-list">
        <AixelRecoveryNotice recovered={recovery.done} rolledBack={recovery.undone} />
        {/* 구성안 4: the counts are on the filter buttons below, not in a second line here. */}
        {!directOnly && <h3>가져올 수 있는 에셋</h3>}
        {/* 7: the count is what one press takes (characters are checked one by one); once that is 0 a line keeps its place. */}
        {batch.ordered.length > 0 ? <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={installing || valueBusy || !!scalePrompt || confirmRooms || !!roomApproval} onClick={() => afterName(() => { void installBatch() })}>
          {busy === 'batch' ? '에셋을 가져오는 중…' : batch.updates > 0
            ? `${batch.fresh > 0 ? `새로 ${batch.fresh}개 · ` : ''}방 재료 새 묶음 ${batch.updates}개 한꺼번에 가져오기`
            : `새로 ${batch.fresh}개 한꺼번에 가져오기`}
        </button> : !directOnly && <span className="ai-sub" style={{ display: 'flex', alignItems: 'center', minHeight: 26 }}>{batch.characters.length > 0
          ? '캐릭터는 하나씩 가져옵니다' : '일괄 가져올 에셋 없음'}</span>}
        {(batchNote || batch.characters.length > 0) && <span className="ai-sub" role="status">{batchNote}{batch.characters.length > 0 && <>{batchNote && ' · '}캐릭터 {batch.characters.length}개 · 역할·배율 확인</>}</span>}
        <BatchWarnings problems={batchProblems.filter(issue => !issue.blockedSource || entries.some(row =>
          issue.blockedSource === sourceKey(gameId, row.source) && issue.blockedVersion === row.source.exportVersion))} />
        {roomTargets.some(room => room.renamedMotions) && <span className="ai-sub">
          방을 다시 넣기 전까지 게임에서 이름이 바뀐 동작이 나오지 않거나 다른 동작이 나올 수 있습니다.
        </span>}
        {roomTargets.length > 0 && !confirmRooms && <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={installing || valueBusy || !!scalePrompt} onClick={() => afterName(() => { void republishRooms() })}>
          {busy === 'rooms' ? '방을 다시 넣는 중…' : `이 재료를 쓰는 방 ${roomTargets.length}개 · 다시 넣기`}
        </button>}
        {confirmRooms && <section className="ai-card" aria-label="방 다시 넣기 확인">
          <b>미검사 또는 해결할 문제가 있는 방</b>
          <span className="ai-sub">방 {roomTargets.length}개를 다시 넣습니다.</span>
          <div className="ai-confirm-actions">
            <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => setConfirmRooms(false)}>취소</button>
            <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => void republishRooms(true)}>다시 넣기</button>
          </div>
        </section>}
        {roomNote && <span className="ai-sub" role="status">{roomNote}</span>}
        {roomProblems.map((line) => <span className="ai-warn" key={line}>{line}</span>)}
        {!directOnly && <div className="ai-filters">{FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} disabled={busy === 'batch' || valueBusy || !!scalePrompt || confirmRooms} onClick={() => afterName(() => pickFilter(f.id))}>{f.label} {counts[f.id]}<Picked on={filter === f.id} /></button>)}</div>}
        <ul ref={listRef}>
          {listOrder(rows).map(({ row, group, doorSet }) => {
            if (!row && doorSet) {
              const count = doorSetCount(entries, doorSet.assetId)
              return <li key={`door:${doorSet.assetId}`} className="ai-group"><b>{doorSet.name}</b>
                <span className="ai-sub">문틀 벌 · {count.installed}/{count.total} 설치</span>
                {count.missing.length > 0 && <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={installing || valueBusy || !!scalePrompt || confirmRooms || !!roomApproval}
                  onClick={() => afterName(() => { void installBatch(count.missing) })}>{busy === 'batch' ? '에셋을 가져오는 중…' : `빠진 ${count.missing.length}개 가져오기`}</button>}
              </li>
            }
            if (!row) return <li key={`group:${group}`} className="ai-group"><b>게임 프로필 없음</b><span className="ai-sub">시점·칸 크기 미확인</span></li>
            const line = rowLine(row, sender)
            const on = row.source.assetId === selected
            const inSet = (row.partOf && rows.some((other) => other.source.assetId === row.partOf?.assetId)) || !!row.doorSet
            return <li key={row.source.assetId} className={inSet ? 'ai-in-set' : undefined}><button type="button" aria-current={on ? 'true' : undefined} disabled={busy === 'batch' || valueBusy || !!scalePrompt || confirmRooms} onClick={() => afterName(() => choose(row.source.assetId))}>
              <Thumb gameId={gameId} entry={row} stamp={view.readAt} />
              <span className="ai-row-text">
                <span><b>{rowName(row)}</b> <span className="ai-sub">{KIND_LABEL[row.kind]}</span>{CHIP[row.status] && <span className="ai-chip">{CHIP[row.status]}</span>}</span>
                <span className="ai-sub">{line.versions}</span><span className="ai-sub">{row.partOf && !row.installed ? `「${row.partOf.name}」 묶음에 포함` : line.note}</span>
                {row.kind === 'character' && row.profile === null && <span className="ai-sub">이전 방식 묶음 · 받는 게임 미지정</span>}
                {row.formatWarning && <span className="ai-warn">{row.formatWarning}</span>}
                {row.heightFaces && <span className="ai-sub">{row.heightFaces}</span>}
              </span>
              <span className="ai-seeing">{on ? '보는 중' : ''}</span>
            </button></li>
          })}
          {!directOnly && rows.length === 0 && <li className="ai-sub ai-none">해당 에셋 없음</li>}
        </ul>
        <footer>
          {view.otherProfiles.length > 0 && <details className="ai-others">
            <summary><b>다른 게임 프로필 · {view.otherProfiles.length}개</b></summary>
            <span className="ai-sub">{resend}</span>
            <ul>{view.otherProfiles.map((other) => <li key={other.assetId}>{other.name} <span className="ai-sub">{KIND_LABEL[other.kind]} · {other.profile} 프로필</span>
              {sender === 'aixel' && other.sendable && <AixelOpenButton gameId={gameId} target={{ screen: 'asset', assetId: other.assetId, sendHere: true, library: view.library }} label="aixel에서 열어 이 게임으로 보내기" />}</li>)}</ul>
          </details>}
          {view.gameOnly.count > 0 && <><b>게임에만 있는 것 {view.gameOnly.count}개 · {view.gameOnly.names.slice(0, 3).join(', ')}{view.gameOnly.count > 3 ? ' 외' : ''}</b></>}
        </footer>
      </aside>}

      <main className="ai-detail">
        {directOnly && <><h3>바로 쓰는 묶음 {view.direct.length}개</h3>{shortcuts}</>}
        {!directOnly && !entry && (entries.length === 0
          ? view?.state === 'ready' && view.otherProfiles.length > 0
            ? <p className="ai-empty-line">{otherProfilesLine(view.otherProfiles)}
              <span className="ai-sub" style={{ display: 'block' }}>{sender === 'aixel' ? '그 게임에서 쓰려면 위 「게임」에서 바꾸기 · 이 게임에 쓰려면 왼쪽 「다른 게임 프로필」에서 「aixel에서 열어 이 게임으로 보내기」' : resend}</span></p>
            : <p className="ai-empty-line">가져올 에셋 없음 · {sender}에서 「게임에 보내기」</p>
          : <p className="ai-empty-line">{rows.length === 0 ? '해당 에셋 없음' : '에셋 선택 필요'}{' '}
            {filter !== 'all' && <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => pickFilter('all')}>모두 {counts.all} 보기</button>}</p>)}
        {libraryProblem !== null && <div className="ai-empty-line">
          <b role="status">보관함 읽기 실패</b><ErrorDetails reason={libraryProblem} />
        </div>}
        {entry && !planFits && (planProblem !== null ? <section className="ai-empty-line">
          <b role="status">묶음 읽기 실패</b>
          <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => void loadPlan(entry)}>다시 시도</button>
          <ErrorDetails reason={planProblem} />
        </section> : <p className="ai-empty-line" role="status">묶음 읽는 중</p>)}
        {entry && plan && planFits && <>
          <header className="ai-title">
            <h2>{listedInstall?.displayName ?? (plan.status === 'blocked' ? entry.name : plan.name)}</h2>{!imported && CHIP[entry.status] && <span className="ai-chip">{CHIP[entry.status]}</span>}<span className="ai-sub">{KIND_LABEL[entry.kind]}</span>
          </header>
          <p className="ai-sub ai-lead">
            {sender} {v}{dated(plan.exportedAt, '보냄')}
            {listedInstall && <> · 게임 {aixelBundleLabel(listedInstall.exportVersion)}{dated(listedInstall.importedAt, listedInstall.base === 'migrate' ? '이전' : '가져옴')}</>}
            {!listedInstall && !imported && ' · 게임에 없음'}
            {plan.status === 'update' && plan.installed?.exportVersion === plan.source.exportVersion && ' · 새로 찾은 자세 있음'}
          </p>

          {plan.rejoin && result?.status === 'stale' && <p className="ai-warn" role="status">{result.why}</p>}
          {plan.rejoins && !imported && <p><button type="button" className="ai-small" disabled={installing} onClick={() => void loadPlan(entry)}>이름이 같은 동작 다시 고르기</button></p>}
          {plan.rejoin ? <Rejoin key={plan.rejoin.motions.map(row => row.id).join()} gameId={gameId} prompt={plan.rejoin} given={rejoinGiven.current}
            onNext={answers => { rejoinGiven.current = answers; void loadPlan(entry, answers) }} /> : <>
          {offerPortrait && saved && values && <section className="ai-card">
            <div className="ai-roles">
              <button type="button" disabled={valuesDisabled} aria-pressed={values.role === saved.role} onClick={() => setValues(saved)}>{roleLabel(saved.role)} · 현재</button>
              <button type="button" disabled={valuesDisabled} aria-pressed={values.role === 'portrait'} onClick={() => setValues({ ...saved, role: 'portrait', gameScale: 1 })}>대화 초상화 · 제안</button>
            </div>
            {plan.hasHurtboxes && <p className="ai-warn">대화 초상화로 바꾸면 손으로 고친 맞는 범위도 지웁니다.</p>}
          </section>}
          {plan.kind === 'character' && (plan.status === 'first-install' || plan.status === 'same' || imported) && values && <>
            <GameValuesPanel values={values} naming={naming} suggestion={beforeInstall ? plan.suggested?.role : undefined} roleWhy={beforeInstall ? plan.roleWhy : undefined}
              scaleWhy={beforeInstall && values.gameScale === scaleFor(plan, values.role).gameScale ? scaleFor(plan, values.role).why : undefined} height={stageHeight} measure={plan.bundleSummary.measure} saveNote={beforeInstall ? '가져올 때 저장' : '변경 즉시 저장'} problem={beforeInstall ? null : saveProblem}
              roleClearOff={!beforeInstall} disabled={valuesDisabled} scaleNote={values.role !== 'portrait' && ratio !== null && ratio > 1.5 && values.role !== 'enemy' && values.role !== 'boss' ? '기준 키의 1.5배 초과' : null}
              onNameDone={beforeInstall ? undefined : nameDone} onChange={changeValues} />
            {connected && <MotionConnection key={connected} gameId={gameId} asset={connected} onNewSkill={valuesDisabled ? undefined : onNewSkill} />}
            {plan.hasHurtboxes && values.role !== 'portrait' && <p className="ai-warn">대화 초상화로 바꾸면 손으로 고친 맞는 범위도 지웁니다.</p>}
            {scalePrompt && <section className="ai-card" aria-label="놓은 캐릭터 배율 변경">
              <b>이미 놓은 캐릭터의 배율도 바꿀까요?</b>
              <div className="ai-confirm-actions">
                <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => {
                  if (saved) setValues((now) => now && { ...now, gameScale: saved.gameScale })
                  setScalePrompt(null)
                }}>취소</button>
                <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => void saveInstalled(scalePrompt.next, 'gameScale', [])}>새로 놓을 것만</button>
                <button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={() => void saveInstalled(scalePrompt.next, 'gameScale', scalePrompt.targets)}>
                  이미 놓은 {scalePrompt.targets.reduce((sum, target) => sum + target.count, 0)}개도 바꾸기
                </button>
              </div>
            </section>}
          </>}

          {imported?.status === 'updated' && <section className="ai-summary">
            <div><b>{sender} {v} 에서 가져온 것</b>{imported.received.map((line) => <span key={line} className="ai-sub">{line}</span>)}</div>
            <div><b>게임에 남긴 것</b>{imported.kept.map((line) => <span key={line} className="ai-sub">{line}</span>)}</div>
          </section>}

          {!imported && plan.shadowChange && <p className="ai-warn">{plan.shadowChange}</p>}
          {!imported && plan.notes?.map(note => <p className="ai-sub" key={note}>{note}</p>)}
          {/* A layer effect plays add blending and timed loops only with the new add-on. */}
          {imported && plan.kind === 'effect' && plan.bundleSummary.detail?.startsWith('레이어 이펙트') && <PlayAddonUpdate gameId={gameId} feature="effectLayers" />}
          {plan.kind !== 'character' && plan.status !== 'blocked' && <KindPreview gameId={gameId}
            picture={imported || plan.status === 'same' ? installedNow?.base ?? null : plan.bundleSummary.base}
            effectDurations={imported || plan.status === 'same' ? undefined : plan.bundleSummary.effectDurations}
            compareFile={kindCompareFile} stamp={`${plan.planHash}:${result?.status ?? ''}`} detail={imported || plan.status === 'same' ? undefined : plan.bundleSummary.detail} />}
          {!imported && plan.status === 'update' && values?.role === 'portrait' && <ImportPortrait gameId={gameId} plan={plan} view={view} />}
          {['character', 'item', 'prop'].includes(plan.kind) && plan.status !== 'blocked' && values?.role !== 'portrait' && <MotionPlayer key={plan.source.assetId} gameId={gameId}
            plan={plan} compare={compare} />}
          {!imported && plan.bundleSummary.trail && <TrailPreview gameId={gameId} plan={plan} trail={plan.bundleSummary.trail} />}
          {!imported && plan.status === 'update' && plan.motions.some((motion) => motion.state === 'game-only') &&
            <p className="ai-sub">게임에서 더한 동작 · {plan.motions.filter((motion) => motion.state === 'game-only').map((motion) => motionLabel(motion.gameName)).join(', ')}</p>}
          {strikeCards.map(card => <StrikeChoice key={card.file.path} gameId={gameId} {...card}
            picks={strikes} onChange={changes => setStrikes(all => ({ ...all, ...changes }))} />)}
          {!imported && plan.status === 'update' && modelChanges(plan)
            .map((pair) => <ModelChange key={pair.motionId} plan={plan} pair={pair} />)}
          {!imported && plan.status === 'update' && plan.choices.map((choice) => {
            if (choice.kind === 'file') return <FileChoice key={choice.id} gameId={gameId} plan={plan} choice={choice} answer={answers[choice.id]} onAnswer={(a) => {
              if (roomApproval) setResult(null)
              setAnswers((all) => ({ ...all, [choice.id]: a }))
            }} />
            if (choice.kind === 'lost-frames') return <LostFramesChoice key={choice.id} gameId={gameId} plan={plan} choice={choice} answer={answers[choice.id]} onAnswer={(a) => setAnswers((all) => ({ ...all, [choice.id]: a }))} />
            if (choice.kind === 'item-made-for' || choice.kind === 'item-poses' || choice.kind === 'effect-sheet') {
              return <KindChoiceCard key={choice.id} choice={choice} answers={answers} onAnswer={answer => setAnswers(all => {
                const next = { ...all }
                if (answer) next[choice.id] = answer
                else delete next[choice.id]
                return next
              })} />
            }
            return null
          })}
          {!imported && plan.status === 'update' && asks.length > 0 && <AskRows plan={plan} choices={asks} answers={answers} onAnswer={(id, a) => setAnswers((all) => ({ ...all, [id]: a }))} />}
          {roomApproval && <section ref={roomApprovalCard} className="ai-card" aria-label="이 에셋을 쓰는 방 확인" role="status">
            <b>{sender} 묶음 · 방 규격 차이</b>
            <span className="ai-sub">가져온 뒤 이 방을 다시 게임에 넣지 못할 수 있습니다.</span>
            {roomApproval.rooms.map(({ name, title, differences }) => <span className="ai-warn" key={name}>
              「{title}」 {differences.join(' · ')}
            </span>)}
          </section>}

          {plan.kind === 'character' && (plan.status === 'first-install' || plan.status === 'same' || imported) && values && <>
            {/* Before install: what the bundle brings. Installed or same version: the registered folder as it is in the game. */}
            {values.role === 'portrait' ? <ImportPortrait gameId={gameId} plan={plan} view={view} /> : <>
            <SizeStage body={beforeInstall && standBody ? fitBodyBoxes(standBody.slice(0, 1), values.role, values.gameScale, plan.bodyView ?? 'side')[0].box : undefined} gameId={gameId} view={view} picture={summary?.base ?? null}
              pose={standsAs?.sheet} measure={plan.bundleSummary.measure}
              bodyHeight={plan.bundleSummary.bodyHeight} stamp={beforeInstall ? plan.planHash : `${plan.planHash}:${result?.status ?? ''}`}
              name={values.displayName || plan.name} scale={values.gameScale} onRatio={setRatio} onHeight={setStageHeight} disabled={valuesDisabled}
              onOriginalScale={() => changeValues({ ...values, gameScale: 1 }, 'gameScale')} />
            <p className="ai-sub">{beforeInstall ? `${sender} 묶음` : '게임 쪽'} · {summary ? summary.motions.length
              ? summary.motions.map((m) => `${motionLabel(m.name)} ${m.frames}컷${'model' in m && m.model ? '(모형)' : ''}`).join(', ') : '기준 그림' : '읽고 있습니다'}{summary?.colors ? ` · 색 ${summary.colors}가지` : ''}</p></>}

          </>}
          {!connected && values?.role !== 'portrait' && (imported?.gameConnection ?? plan.bundleSummary.gameConnection) && <p className="ai-sub">{!imported && '묶음의 '}게임 연결 · {imported?.gameConnection ?? plan.bundleSummary.gameConnection}</p>}
          </>}
        </>}
      </main>
    </div>

    {entry && plan && planFits && !plan.rejoin && <footer className="ai-bar">
      <div className="ai-bar-text" role="status">
        {busy === plan.source.assetId ? <b>가져오는 중</b>
          : plan.status === 'blocked' ? <><b>가져오기 불가</b><span className="ai-warn">{blockedPlanText(plan)}</span></>
          : failed ? <>
            <b>{result?.status === 'failed' && !result.unchanged ? '가져오기 중단' : '가져오기 실패'}</b>
            {result?.status === 'failed' && result.unchanged && <span className="ai-sub">{plan.installed ? `게임 ${aixelBundleLabel(plan.installed.exportVersion)} 유지` : '게임에 없음'}</span>}
            {failed.why && <ErrorDetails reason={failed.why} />}
          </>
            : result?.status === 'kept-installed' ? <b>{result.kept[0]}</b>
            : result?.status === 'stale' ? <><b>{result.gameChanged ? '게임 파일이 바뀜 · 다시 비교함' : '묶음이 바뀜 · 다시 비교함'}</b><span className="ai-sub">{result.why}</span></>
            : imported ? <b>가져옴</b>
            : plan.status === 'same' || result?.status === 'already-installed' ? <b>같은 묶음</b>
            : left > 0 ? <b>선택 {left}개 남음</b>
            : offerPortrait && values?.role === 'portrait' ? <span className="ai-sub">대화 초상화 · 배율 1배 · 맞는 범위 없음</span>
            : plan.status === 'update' && plan.gameKeeps ? <span className="ai-sub">{skillChanges > 0 && `스킬 ${skillChanges}곳 바꿈 · `}배율 {formatGameScale(plan.gameKeeps.gameScale)} 유지</span>
            : null}
      </div>
      {imported ? (() => {
        // 1-5: the next step for what was imported; opened from a room, going back already places it there.
        const effect = plan.kind === 'effect' || plan.kind === 'effect-set'
        const fromRoom = from.back.startsWith('방')
        const next = values?.role === 'portrait' ? undefined : effect ? onSkills && { label: '스킬에 붙이기', go: onSkills } : !fromRoom && onRooms ? { label: '방에 놓기', go: onRooms } : undefined
        // W93 #7: a wall set that fits neither the make settings nor any room cannot be placed; the list's reason says what to do.
        const wallProblem = next && plan.kind === 'wall' && !entry?.fitsRoom ? entry?.formatWarning : undefined
        if (wallProblem) return <><span className="ai-sub">{wallProblem}</span>
          <button type="button" className="ai-go" onClick={from.onBack}>{from.back}</button></>
        return next ? <><button type="button" className="ai-small" style={{ minHeight: 36 }} onClick={from.onBack}>{from.back}</button>
          <button type="button" className="ai-go" onClick={next.go}>{next.label}</button></>
          : <button type="button" className="ai-go" onClick={from.onBack}>{from.back}</button>
      })()
        : (plan.status !== 'same' || plan.refreshDoorSet) && result?.status !== 'already-installed' && <>
          {installing && busy !== plan.source.assetId && <span className="ai-sub">다른 에셋 가져오는 중</span>}
          {plan.shadowChange && !roomApproval && <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={installing} onClick={() => choose(null)}>취소</button>}
          {roomApproval && <button type="button" className="ai-small" style={{ minHeight: 36 }} disabled={installing} onClick={() => setResult(null)}>취소</button>}
          {plan.kind === 'character' && values && <span className="ai-sub ai-import-role">{values.displayName.trim() || plan.name} · {roleLabel(values.role)}</span>}
          <button type="button" className={roomApproval ? 'ai-go ai-confirm' : 'ai-go'} disabled={installing || valueBusy || !!scalePrompt || confirmRooms || !planFits || (!plan.refreshDoorSet && left > 0) || nameMissing || plan.status === 'blocked'} onClick={() => afterName(() => { void install(roomApproval?.roomApproval) })}>
            {busy === plan.source.assetId ? '가져오는 중' : roomApproval ? '확인하고 가져오기' : failed ? '다시 시도' : plan.refreshDoorSet ? '문틀 벌 기록 갱신' : keepingGame ? '게임 쪽 유지' : '가져오기'}</button>
        </>}
    </footer>}
  </div></BundleSender.Provider>
}
