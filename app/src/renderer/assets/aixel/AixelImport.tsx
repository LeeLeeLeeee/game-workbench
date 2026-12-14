import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type {
  AixelFileCompare, AixelGameValues, AixelImageRef, AixelImportAnswer, AixelImportChoice, AixelImportPlan, AixelImportResult,
  AixelLibraryEntry, AixelNotices, AixelRoomMaterial, AixelRoomTarget
} from '../../../shared/aixelImport'
import type { AssetRole, SpriteSheet } from '../../../shared/types'
import type { AixelFolderSummary, AixelLibraryScreen } from '../../../shared/aixelScreen'
import { aixelSendNumber, usesAixelRoomFormat } from '../../../shared/aixelImport'
import { errorText } from '../../input'
import { answerAllowed, carryAnswers } from './carry'
import { AixelRecoveryNotice } from './entry'
import './aixel-import.css'
import { PlayAddonUpdate } from '../../gym/PlayAddonUpdate'
import { formatGameScale } from '../assetScale'
import { EffectThumb } from '../play/EffectThumb'
import { ComparisonDivider } from '../maker/ComparisonDivider'

const KIND_LABEL: Record<AixelLibraryEntry['kind'], string> = {
  character: '캐릭터', item: '아이템', prop: '소품', material: '재질', tileset: '타일셋', wall: '벽 세트', effect: '이펙트', 'effect-set': '스킬 그림 묶음'
}
const CHIP: Partial<Record<AixelLibraryEntry['status'], string>> = { newer: '새 판', new: '새로' }
type Filter = ImportFilter
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: '모두' }, { id: 'newer', label: '새 판' }, { id: 'new', label: '새로' }, { id: 'same', label: '같은 판' }]
const ROLES: { id: AssetRole | null; label: string }[] = [{ id: 'player', label: '주인공' }, { id: 'enemy', label: '적' }, { id: 'boss', label: '보스' }, { id: null, label: '안 정함' }]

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

/** 은 or 는 after `word` (the last syllable's final consonant); 은(는) after other letters. */
const topic = (word: string): string => {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00
  if (code < 0 || code > 11171) return '은(는)'
  return code % 28 === 0 ? '는' : '은'
}

/** `word` followed by 을 or 를 (the last syllable's final consonant). */
const withObject = (word: string): string => {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00
  if (code < 0 || code > 11171) return `${word}을(를)`
  return `${word}${code % 28 === 0 ? '를' : '을'}`
}

/**
 * The left list: entries with this game's profile first, an effect a listed 스킬 그림 묶음 carries right under that set
 * (1-6), then entries made without a profile under their own heading (1-2). `row: null` is that heading.
 */
export function listOrder(rows: AixelLibraryEntry[]): { row: AixelLibraryEntry | null; group?: 'no-profile' }[] {
  const listed = new Set(rows.map((row) => row.source.assetId))
  const child = (row: AixelLibraryEntry): boolean => !!row.partOf && listed.has(row.partOf.assetId)
  const out: { row: AixelLibraryEntry | null; group?: 'no-profile' }[] = []
  const add = (list: AixelLibraryEntry[]): void => {
    for (const row of list.filter((row) => !child(row))) {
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

/** The entry the right side shows after a filter is picked: the same one while the list still has it, else the list's first, else none. */
export function pickInFilter(entries: AixelLibraryEntry[], filter: ImportFilter, selected: string | null): string | null {
  const rows = entries.filter((row) => inFilter(row, filter))
  if (selected !== null && rows.some((row) => row.source.assetId === selected)) return selected
  return rows[0]?.source.assetId ?? null
}

function rowLine(entry: AixelLibraryEntry): { versions: string; note: string } {
  const v = `aixel ${aixelSendNumber(entry.source.exportVersion)}`
  if (!entry.installed) return { versions: `${v} · 게임에 없음`, note: entry.kind === 'character' ? '가져오면 방의 「놓을 것」에 나옵니다' : '가져오면 게임 폴더에 들어갑니다' }
  const versions = `${v} · 게임에 ${aixelSendNumber(entry.installed.exportVersion)}`
  if (entry.installed.pendingHandEdit && (entry.status === 'same' || entry.status === 'newer')) {
    return { versions, note: '게임은 등록 PNG · aixel에서 처음 보낸 묶음은 손질본' }
  }
  if (entry.status === 'newer') return { versions, note: '새 판을 가져올 수 있습니다' }
  if (entry.status === 'same') return { versions, note: '같은 판' }
  return { versions, note: entry.blockedWhy ?? '' }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key covers the image request
  }, [key])
  return loaded?.key === key ? loaded.sheet : null
}

const pixelScale = (fit: number): number => fit < 1 ? fit : Math.floor(fit)

/** One frame of a sheet, scaled to fit `box` px. */
function Frame({ sheet, index = 0, box, dim, scale }: { sheet: SpriteSheet | null; index?: number; box: number; dim?: boolean; scale?: number }) {
  if (!sheet) return <span className="ai-frame" style={{ width: box, height: box }} />
  const zoom = scale ?? pixelScale(box / Math.max(sheet.frameWidth, sheet.frameHeight))
  return <span className={`ai-frame${dim ? ' ai-dim' : ''}`} style={{ width: box, height: box }}>
    <span style={{ width: sheet.frameWidth * zoom, height: sheet.frameHeight * zoom, backgroundImage: `url(${sheet.image})`,
      backgroundSize: `${sheet.sheetWidth * zoom}px ${sheet.sheetHeight * zoom}px`, backgroundPosition: `${-index * sheet.frameWidth * zoom}px 0` }} />
  </span>
}

function Thumb({ gameId, entry, stamp }: { gameId: string; entry: AixelLibraryEntry; stamp: string }) {
  const sheet = useImage(gameId, entry.thumbnail, true, stamp)
  if (entry.effect) return <EffectRowThumb gameId={gameId} effect={entry.effect} stamp={stamp} />
  return <Frame sheet={sheet} box={64} />
}

/**
 * Effect thumbnails read their sheets one row at a time, so an import plan asked meanwhile waits behind one row at
 * most (M53 review: 24 big 스킬 그림 묶음 held a plan back for seconds).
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
 * M53: a value effect or a 스킬 그림 묶음 drawn like the asset list draws effects, in the same 64px box. Its sheets are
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key covers the sheet paths
  }, [gameId, key, stamp, seen])
  return <span ref={box} className="ai-frame ai-effect-thumb" style={{ width: 64, height: 64 }}>
    {images && <EffectThumb effect={effect.file} sheet={images.sheet} layerImages={images.layers} size={58} transparent />}
  </span>
}

/** Fallback play time per frame when a motion has no durations (the asset list's 12 fps). */
const DEFAULT_FRAME_MS = 83

function MotionPlayer({ gameId, plan, compare }: {
  gameId: string; plan: AixelImportPlan; compare: boolean
}) {
  const playable = useMemo(() => plan.bundleSummary.motions
    .filter((motion) => motion.sheet && (motion.frames > 1 || (compare && motion.name !== '기준그림')))
    .map((motion) => ({ ...motion, file: compare ? plan.files.find((file) => file.images?.bundle?.path === motion.sheet?.path) : undefined })),
  [plan.bundleSummary.motions, plan.files, compare])
  const [picked, setPicked] = useState<string | null>(null)
  const motion = playable.find((m) => m.name === picked) ?? playable[0]
  const sheet = useImage(gameId, motion?.sheet ?? null, false, plan.planHash)
  const gameRef = motion?.file?.images?.game ?? null
  const game = useImage(gameId, gameRef, false, motion?.file?.game ?? null)
  const reserveCompare = playable.some((entry) => entry.file?.images?.game)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(true)
  const frames = motion?.frames ?? 0
  const canPlay = Math.max(frames, gameRef?.frameCount ?? 0) > 1
  const index = frames > 0 ? frame % frames : 0
  const ms = motion?.durations?.[index] ?? DEFAULT_FRAME_MS
  useEffect(() => {
    if (!playing || !canPlay) return
    const timer = setTimeout(() => setFrame((at) => at + 1), ms)
    return () => clearTimeout(timer)
  }, [playing, canPlay, ms, frame, motion?.name])
  if (!motion) return null
  const pick = (name: string): void => { setPicked(name); setFrame(0) }
  return <section className="ai-card ai-play" aria-label="동작 재생">
    <header><b>동작 재생</b>{!gameRef && <span className="ai-sub">aixel {aixelSendNumber(plan.source.exportVersion)} 묶음의 그림입니다</span>}</header>
    <div className="ai-play-body">
      {reserveCompare ? <PictureComparison game={game} bundle={sheet} canCompare={!!gameRef} box={144}
        gameIndex={game ? frame % game.frameCount : 0} bundleIndex={index} /> : <Frame sheet={sheet} index={index} box={144} />}
      <div className="ai-play-side">
        <div className="ai-play-motions" role="group" aria-label="재생할 동작">
          {playable.map((m) => <button key={m.name} type="button" aria-pressed={m.name === motion.name} onClick={() => pick(m.name)}>{m.name} {m.frames}컷</button>)}
        </div>
        <div className="ai-play-controls">
          <button type="button" className="ai-small ai-play-toggle" disabled={!canPlay} onClick={() => setPlaying((on) => !on)}>{playing && canPlay ? '멈춤' : '재생'}</button>
          <span className="ai-sub ai-play-at" aria-live="off">{index + 1} / {frames}컷{canPlay && ` · ${ms}ms · ${playing ? '재생 중' : '멈춤'}`}</span>
        </div>
      </div>
    </div>
  </section>
}

function PictureComparison({ game, bundle, canCompare = true, box, gameIndex = 0, bundleIndex = 0 }: {
  game: SpriteSheet | null; bundle: SpriteSheet | null; canCompare?: boolean; box: number; gameIndex?: number; bundleIndex?: number
}) {
  const [split, setSplit] = useState(50)
  const [overlay, setOverlay] = useState(false)
  const [opacity, setOpacity] = useState(50)
  const zoom = pixelScale(box / Math.max(1, game?.frameWidth ?? 0, game?.frameHeight ?? 0, bundle?.frameWidth ?? 0, bundle?.frameHeight ?? 0))
  return <div className="ai-compare" style={{ width: box + 68 }}
    role={canCompare ? 'group' : undefined} aria-label={canCompare ? '게임에 든 것과 새 판 견주기' : undefined}>
    <div className="ai-compare-stage" style={{ height: box }}>
      {canCompare && <div className="ai-compare-layer" style={{ clipPath: overlay ? undefined : `inset(0 ${100 - split}% 0 0)` }}>
        <Frame sheet={game} index={gameIndex} box={box} scale={zoom} />
      </div>}
      <div className="ai-compare-layer" style={canCompare ? overlay ? { opacity: opacity / 100 } : { clipPath: `inset(0 0 0 ${split}%)` } : undefined}>
        <Frame sheet={bundle} index={bundleIndex} box={box} scale={zoom} />
      </div>
      {canCompare && <>
        <span className="ai-compare-tag ai-left">게임에 든 것</span><span className="ai-compare-tag ai-right">새 판</span>
        {!overlay && <ComparisonDivider split={split} setSplit={setSplit} leftLabel="게임에 든 것" />}
      </>}
    </div>
    <div className="ai-compare-controls" style={{ visibility: canCompare ? undefined : 'hidden' }}>
      <div className="ai-compare-modes" role="group" aria-label="견주기 방식">
        <button type="button" className="ai-small" aria-pressed={!overlay} onClick={() => setOverlay(false)}>
          밀어 보기<span className="ai-compare-mode-status" aria-hidden="true">보는 중</span>
        </button>
        <button type="button" className="ai-small" aria-pressed={overlay} onClick={() => setOverlay(true)}>
          겹쳐 보기<span className="ai-compare-mode-status" aria-hidden="true">보는 중</span>
        </button>
      </div>
      <label className="ai-compare-opacity" style={{ visibility: canCompare && overlay ? undefined : 'hidden' }}>새 판 불투명도
        <input type="range" min="0" max="100" value={opacity} onChange={(event) => setOpacity(event.currentTarget.valueAsNumber)} />
        <span aria-hidden="true">{opacity}%</span>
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
  return <button type="button" className="ai-option" aria-pressed={on} disabled={disabled} onClick={onPick}>
    <span className="ai-option-title">{title}{on && <span className="ai-picked">고름</span>}</span>
    <span className="ai-option-body">{body}</span>
  </button>
}

function FileChoice({ gameId, plan, choice, answer, onAnswer, n }: {
  gameId: string; plan: AixelImportPlan; choice: Extract<AixelImportChoice, { kind: 'file' }>
  answer: AixelImportAnswer | undefined; onAnswer: (a: AixelImportAnswer) => void; n: number
}) {
  const file = plan.files.find((f) => f.path === choice.path)
  const v = aixelSendNumber(plan.source.exportVersion)
  const tileMotion = choice.tileMotion
  const grouped = choice.propLayers || choice.effectLayers || tileMotion
  const pick = answer?.kind === 'file' ? answer.pick : grouped ? 'keep-game' : null
  const gameV = plan.installed ? `게임에 ${aixelSendNumber(plan.installed.exportVersion)}` : '게임에 든 것'
  const label = choice.propLayers ? '소품 첫 컷과 레이어' : choice.effectLayers ? '이펙트 정보와 레이어 그림' : tileMotion ? '타일 그림과 물결' : choice.motion ?? [choice.path, ...(choice.related ?? [])].join(' · ')
  const wallPair = plan.kind === 'wall' && choice.path === 'walls.png'
  const remove = plan.kind === 'tileset' && file?.state === 'bundle-removed'
  const noun = wallPair ? '벽 그림 두 장' : choice.related?.length ? '그림과 정보' : file?.images ? '그림' : '파일'
  const message = choice.propLayers
    ? (choice.propLayers.firstCutEdited ? '게임에서 첫 컷을 고쳤습니다. 소품 판을 통째로 고르세요.' : '게임에서 소품 정보나 레이어를 고쳤습니다. 소품 판을 통째로 고르세요.')
    : choice.effectLayers ? '게임에서 이펙트 정보나 레이어 그림을 고쳤습니다. 어느 판을 쓸지 고르세요.'
    : tileMotion ? (tileMotion.picturesEdited ? '게임에서 타일 그림을 고쳤습니다. 타일셋 판을 통째로 고르세요.' : '게임에서 타일 정보나 물결 그림을 고쳤습니다. 타일셋 판을 통째로 고르세요.')
    : wallPair ? '높은 벽과 낮은 벽 그림을 함께 고르세요.'
    : remove ? '게임에서 고친 변형 그림이 새 판에서 빠졌습니다.'
    : choice.related?.length ? '크기와 정보가 서로 맞도록 함께 고르세요.'
    : file?.state === 'game-changed' ? `게임에서 고친 파일입니다 · aixel ${v} 묶음과 다릅니다`
    : `게임에서도 고쳤고 aixel ${v} 묶음에서도 바뀐 파일입니다 · 한쪽만 쓸 수 있습니다`
  const nextLabel = grouped ? '묶음 판으로 바꾸기' : remove ? '변형 그림 지우기' : '새 판으로 바꾸기'
  const keepBody = choice.propLayers ? '게임의 첫 컷, 소품 정보와 레이어를 그대로 둡니다.' : choice.effectLayers ? '게임의 이펙트 정보와 레이어 그림을 그대로 둡니다.'
    : tileMotion ? `지금 게임의 타일 그림, 정보와 물결을 그대로 둡니다.${tileMotion.bundleMoves ? ' 움직임은 받지 않습니다.' : ''}` : remove ? '변형 그림을 남기려면 변형을 적은 tileset.json도 지켜야 합니다.'
    : `지금 게임 ${withObject(noun)} 그대로 둡니다. 새 묶음에서 고친 것은 들어오지 않습니다.`
  const nextBody = choice.propLayers ? `첫 컷, 소품 정보와 레이어를 모두 aixel ${v} 묶음에 맞춥니다.` : choice.effectLayers ? `이펙트 정보와 레이어 그림을 모두 aixel ${v} 묶음에 맞춥니다.`
    : tileMotion ? `${gameV} → aixel ${v} · 함께 바꿀 파일: ${[choice.path, ...(choice.related ?? [])].join(', ')} · 고친 그림은 게임 폴더 .workbench/registration 안 이번 등록의 originals에 보관합니다.` : remove ? '게임에서 고친 variants.png를 지웁니다.'
    : choice.pixels && !wallPair ? `게임에서 고친 ${choice.pixels.game}칸은 새 그림으로 덮입니다.`
    : `aixel ${v} 묶음의 ${noun}(으)로 바꿉니다. 게임에서 고친 것은 덮입니다.`
  const pictures = (wallPair || choice.effectLayers ? plan.files.filter(f => f.path === choice.path || choice.related?.includes(f.path)) : [file])
    .filter((file): file is AixelFileCompare => !!file?.images)
  return <section className="ai-card" aria-label={`${n}. ${label}`}>
    <header><span className="ai-num">{n}</span><b>{label}</b><span className="ai-sub">{message}</span>
      <span className={pick ? 'ai-state' : 'ai-state ai-warn'}>{pick ? `고름 · ${pick === 'keep-game' ? '게임 것 지키기' : nextLabel}` : '아직 안 고름'}</span></header>
    <div className="ai-file">
      {pictures[0] && <FilePictures gameId={gameId} plan={plan} file={pictures[0]} label={wallPair ? '높은 벽' : choice.effectLayers ? pictures[0].path : undefined} />}
      <div className="ai-options" style={pictures.length ? { gridColumn: 3 } : undefined}>
        <span className="ai-sub">{`어느 쪽 ${withObject(noun)} 쓸지 고르세요`}</span>
        <Option title="게임 것 지키기" body={choice.keepGameDisabledReason ?? keepBody} disabled={!!choice.keepGameDisabledReason} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'file', pick: 'keep-game' })} />
        <Option title={nextLabel} body={nextBody} on={pick === 'take-bundle'} onPick={() => onAnswer({ kind: 'file', pick: 'take-bundle' })} />
      </div>
    </div>
    {pictures.slice(1).map(picture => <div className="ai-file" key={picture.path}>
      <FilePictures gameId={gameId} plan={plan} file={picture} label={wallPair ? '낮은 벽' : picture.path} />
    </div>)}
  </section>
}

function FilePictures({ gameId, plan, file, label }: { gameId: string; plan: AixelImportPlan; file: AixelFileCompare; label?: string }) {
  const base = useImage(gameId, file.images?.base ?? null, true, file.base)
  const game = useImage(gameId, file.images?.game ?? null, true, file.game)
  const bundle = useImage(gameId, file.images?.bundle ?? null, true, file.bundle)
  const pixels = file.pixels
  return <>
    {file.images?.game && file.images.bundle ? <Compare gameId={gameId} file={file} /> : <div />}
    <div className="ai-threes">
      {label && <b>{label}</b>}
      <span className="ai-sub">세 그림을 견준 결과{pixels ? ` · 둘 다 고친 칸 ${pixels.overlap}칸` : ''}</span>
      <div className="ai-three"><Frame sheet={base} box={56} /><span><b>{plan.installed ? `게임에 ${aixelSendNumber(plan.installed.exportVersion)}` : '지난번 가져온 것'}</b><br />{day(plan.installed?.importedAt ?? null)}에 가져온 그림입니다</span></div>
      <div className="ai-three"><Frame sheet={game} box={56} /><span><b>게임에 지금 있는 것</b><br />{!file.images?.game ? '그림 없음' : pixels ? `게임에서 ${pixels.game}칸 고침` : '지금 게임 그림'}</span></div>
      <div className="ai-three"><Frame sheet={bundle} box={56} /><span><b>aixel {aixelSendNumber(plan.source.exportVersion)}</b><br />{!file.images?.bundle ? '새 판에 그림 없음' : pixels ? `지난 판에서 ${pixels.bundle}칸 고침` : '새 판 그림'}</span></div>
    </div>
  </>
}

type KindChoice = Extract<AixelImportChoice, { kind: 'item-made-for' | 'item-poses' | 'effect-sheet' }>

function skipChoice(choice: AixelImportChoice, answers: Record<string, AixelImportAnswer>) {
  return choice.kind === 'effect-sheet' && choice.withBundleOnly?.every(id => answers[id]?.pick === 'keep-game') === true
}

function KindChoiceCard({ choice, answers, onAnswer, n }: {
  choice: KindChoice; answers: Record<string, AixelImportAnswer>; onAnswer: (answer: AixelImportAnswer | undefined) => void; n: number
}) {
  const pick = answers[choice.id]?.pick
  const title = choice.kind === 'item-made-for' ? '아이템을 들 캐릭터' : choice.kind === 'item-poses' ? '빠진 아이템 자세' : '시트를 같이 쓰는 층'
  return <section className="ai-card">
    <header><span className="ai-num">{n}</span><b>{title}</b></header>
    <div className="ai-options">
      {choice.kind === 'item-made-for' && <>
        <Option title="게임에서 고른 캐릭터 유지" body={choice.gameName} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'item-made-for', pick: 'keep-game' })} />
        <Option title="aixel에서 자세를 맞춘 캐릭터로 바꾸기" body={choice.bundleName} on={pick === 'take-bundle'} onPick={() => onAnswer({ kind: 'item-made-for', pick: 'take-bundle' })} />
      </>}
      {choice.kind === 'item-poses' && <>
        <Option title="게임에 있는 자세 남기기" body={choice.keepGameDisabledReason ?? '지금 자세 그림과 잡는 점을 보관합니다.'} disabled={!!choice.keepGameDisabledReason} on={pick === 'keep'} onPick={() => onAnswer({ kind: 'item-poses', pick: 'keep' })} />
        <Option title="자세 지우기" body="새 판의 아이콘을 가져오고 게임에서 자세를 지웁니다." on={pick === 'delete'} onPick={() => onAnswer({ kind: 'item-poses', pick: 'delete' })} />
      </>}
      {choice.kind === 'effect-sheet' && <>
        {choice.layers.map(layer => <p className="ai-sub" key={layer}>{layer}</p>)}
        <label><input type="checkbox" checked={!skipChoice(choice, answers) && pick === 'update'} disabled={!!choice.disabledReason || skipChoice(choice, answers)}
          onChange={event => onAnswer(event.target.checked ? { kind: 'effect-sheet', pick: 'update' } : undefined)} /> 이 층들의 크기, 프레임 수와 시간을 새 시트에 맞춥니다</label>
        <p className="ai-sub">{skipChoice(choice, answers) ? '지금 게임 시트를 골라 층을 그대로 둡니다.' : choice.disabledReason ?? '이 층도 새 시트에 맞춰야 가져올 수 있습니다.'}</p>
      </>}
    </div>
  </section>
}

function KindPreview({ gameId, picture, compareFile, stamp, detail }: {
  gameId: string; picture: AixelImageRef | null; compareFile?: AixelFileCompare; stamp: string; detail?: string
}) {
  const sheet = useImage(gameId, picture, false, stamp)
  const gameRef = compareFile?.images?.game ?? null
  const game = useImage(gameId, gameRef, false, compareFile?.game ?? null)
  return <section className="ai-card" aria-label="그림 미리 보기">
    <header><b>{detail ?? '지금 게임에 있는 그림'}</b></header>
    <div>{gameRef ? <PictureComparison game={game} bundle={sheet} box={144} /> : <Frame sheet={sheet} box={112} />}</div>
  </section>
}

const cutRange = (value: { from: number; to: number }): string => value.from === value.to ? `${value.from + 1}번` : `${value.from + 1}–${value.to + 1}번`

function LostFramesChoice({ gameId, plan, choice, answer, onAnswer, n }: {
  gameId: string; plan: AixelImportPlan; choice: Extract<AixelImportChoice, { kind: 'lost-frames' }>
  answer: AixelImportAnswer | undefined; onAnswer: (a: AixelImportAnswer) => void; n: number
}) {
  const v = aixelSendNumber(plan.source.exportVersion)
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
    : `고름 · ${pick === 'keep-game' ? '게임 것 지키기' : pick === 'move' ? '새 판으로 바꾸고 범위 옮기기' : '새 판으로 바꾸고 범위 지우기'}`
  return <section className="ai-card" aria-label={`${n}. ${choice.gameName}`}>
    <header><span className="ai-num">{n}</span><b>{choice.gameName} 동작</b>
      <span className="ai-sub">aixel {v} 묶음에서 {choice.bundleFrames < choice.gameFrames ? `${choice.gameFrames}컷이 ${choice.bundleFrames}컷으로 줄었습니다` : lostNames ? `${lostNames} 컷이 빠졌습니다` : '컷 순서가 바뀌었습니다'} · {lostNames ? '빠지는 컷에 붙인 게임 값' : '컷이 흩어지는 게임 값'}: {valueLines}</span>
      <span className={pick && (pick !== 'move' || unmoved === 0) ? 'ai-state' : 'ai-state ai-warn'}>{state}</span></header>
    <div className="ai-cuts-row">
      <div className="ai-cuts-col">
        <span className="ai-sub">지금 게임의 {choice.gameName} {choice.gameFrames}컷</span>
        <div className="ai-cuts">
          {map.map((to, frame) => <div key={frame} className="ai-cut">
            <Frame sheet={old} index={frame} box={64} dim={to === null} />
            <span className="ai-cut-num">{frame + 1}번</span>
            <span className={lost.has(frame) || to === null ? 'ai-cut-new ai-warn' : 'ai-cut-new'}>{to === null ? '새 묶음에 없음' : to !== frame ? `새 ${to + 1}번` : ''}</span>
          </div>)}
        </div>
        {pick === 'move' && choice.values.map((value) => {
          const target = moves[value.id]
          return <div key={value.id} className="ai-move">
            <span className="ai-move-label"><b>「{value.label}」</b><span className="ai-sub">옛 {cutRange(value)} 컷 → {target === undefined ? '옮길 새 컷을 고르세요' : `새 ${target + 1}번 컷`}</span></span>
            <div className="ai-cuts">
              {Array.from({ length: choice.bundleFrames }, (_, frame) => <div key={frame} className="ai-cut">
                <button type="button" className="ai-cut-pick" aria-pressed={target === frame} aria-label={`「${value.label}」 → 새 ${frame + 1}번 컷`} onClick={() => moveTo(value.id, frame)}>
                  <Frame sheet={fresh} index={frame} box={48} /></button>
                <span className="ai-cut-num">새 {frame + 1}번{target === frame ? ' · 고름' : ''}</span>
              </div>)}
            </div>
          </div>
        })}
      </div>
      <div className="ai-options ai-narrow">
        <span className="ai-sub">{choice.gameName}{valueNames ? '과 범위를' : '을'} 어떻게 할지 고르세요</span>
        <Option title="게임 것 지키기" body={`${choice.gameFrames}컷 그대로 · ${valueNames || '게임 값'}도 그대로`} on={pick === 'keep-game'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'keep-game' })} />
        <Option title="새 판으로 바꾸고 범위 옮기기" body={`${choice.bundleFrames}컷 · 값마다 옮길 새 컷을 새 판 그림을 보고 고름`} on={pick === 'move'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'move', moves: pick === 'move' ? moves : {} })} />
        <Option title="새 판으로 바꾸고 범위 지우기" body={`${choice.bundleFrames}컷 · 범위는 가져온 뒤 게임에서 다시 붙임`} on={pick === 'drop'} onPick={() => onAnswer({ kind: 'lost-frames', pick: 'drop' })} />
      </div>
    </div>
    <p className={pick === 'move' && unmoved > 0 ? 'ai-foot ai-warn' : 'ai-foot'}>
      {pick === 'move' ? unmoved > 0 ? `값마다 옮길 새 컷을 누르세요 · ${unmoved}개 남음`
        : `${choice.values.map((value) => `「${value.label}」 → 새 ${(moves[value.id] ?? 0) + 1}번`).join(', ')} · 자리와 크기는 가져온 뒤 게임에서 다듬습니다`
        : pick === 'drop' ? choice.values.map((value) => value.label).join(' · ')
          : `지금 게임의 ${choice.gameName} ${choice.gameFrames}컷입니다 · ${lostNames ? `새 묶음에서는 ${lostNames}이 빠집니다` : `새 묶음에서 컷 순서가 바뀌어 범위의 컷이 이어지지 않습니다`}`}
    </p>
  </section>
}

type AskChoice = Extract<AixelImportChoice, { kind: 'removed-motion' | 'removed-direction' | 'hand' }>

function AskRows({ plan, choices, answers, onAnswer, n }: {
  plan: AixelImportPlan; choices: AskChoice[]
  answers: Record<string, AixelImportAnswer>; onAnswer: (id: string, a: AixelImportAnswer) => void; n: number
}) {
  const v = aixelSendNumber(plan.source.exportVersion)
  const left = choices.filter((choice) => !answers[choice.id]).length
  const picked = choices.map((choice) => {
    const a = answers[choice.id]
    if (!a) return null
    if (a.kind === 'removed-motion' || a.kind === 'removed-direction') return `${choice.gameName} ${a.pick === 'keep' ? '남김' : '지움'}`
    if (a.kind === 'hand') return `손 위치 ${a.pick === 'keep-game' ? '게임 것' : '새 판 값'}`
    return null
  }).filter(Boolean).join(', ')
  const title = choices.some(choice => choice.kind === 'removed-direction') ? '빠진 방향 그림과 동작, 손 위치' : '빠진 동작과 손 위치'
  return <section className="ai-card" aria-label={`${n}. ${title}`}>
    <header><span className="ai-num">{n}</span><b>{title}</b><span className="ai-sub">설치하기 전에 정합니다</span>
      <span className={left ? 'ai-state ai-warn' : 'ai-state'}>{left ? `고를 것 ${left}개 남음` : `고름 · ${picked}`}</span></header>
    {choices.map((choice) => {
      const a = answers[choice.id]
      const opts: { label: string; answer: AixelImportAnswer }[] = choice.kind === 'hand'
        ? [{ label: '게임 것 지키기', answer: { kind: 'hand', pick: 'keep-game' } }, { label: '새 판 값으로 바꾸기', answer: { kind: 'hand', pick: 'take-bundle' } }]
        : [{ label: '게임에 남기기', answer: { kind: choice.kind, pick: 'keep' } }, { label: '지우기', answer: { kind: choice.kind, pick: 'delete' } }]
      const text = choice.kind === 'hand'
        ? `${choice.gameChange ? `게임에서 ${choice.gameChange}` : '게임에서 고쳤고'} aixel ${v} 묶음도 손 위치가 바뀌었습니다 · 무기를 쥐는 점입니다`
        : `aixel ${v} 묶음에 없습니다${choice.kind === 'removed-motion' && choice.uses.length ? ` · 게임에서는 ${choice.uses.map((use) => use.label).join(', ')}에 씁니다` : ''}`
      // M3-merge: keep-game is off when the game's hand no longer fits the new motion; the reason sits beside it.
      const offWhy = choice.kind === 'hand' ? choice.keepGameDisabledReason ?? null : null
      return <div key={choice.id} className="ai-ask">
        <b>{choice.kind === 'hand' ? `손 위치 · ${choice.gameName}` : choice.gameName}</b>
        <span>{text}{offWhy && <span className="ai-warn ai-block">게임 것을 지킬 수 없습니다: {offWhy}</span>}</span>
        {opts.map((opt) => {
          const on = a !== undefined && JSON.stringify(a) === JSON.stringify(opt.answer)
          const off = offWhy !== null && opt.answer.kind === 'hand' && opt.answer.pick === 'keep-game'
          return <button key={opt.label} type="button" className="ai-ask-btn" aria-pressed={on} disabled={off} aria-description={off ? offWhy ?? undefined : undefined}
            onClick={() => onAnswer(choice.id, opt.answer)}>{opt.label}{on ? ' · 고름' : ''}</button>
        })}
      </div>
    })}
  </section>
}

/** Why 「안 정함」 is off for an installed asset: the asset IPC sets a role but cannot clear one. */
const ROLE_CLEAR_OFF = '게임에 넣은 뒤에는 역할을 비울 수 없습니다. 다른 역할로는 바꿀 수 있습니다.'

function GameValuesPanel({ values, onChange, onNameDone, saveNote, scaleNote, height, measure, roleClearOff, problem, disabled }: {
  values: AixelGameValues; onChange: (next: AixelGameValues) => void; onNameDone?: () => void
  saveNote: string; scaleNote: string | null; roleClearOff: boolean; problem: string | null; disabled: boolean
  /** Height in the room at this scale, as 방에서의 크기 measures it; null while unknown. */
  height: number | null
  /** W75real2-11: `height` is the body's length. */
  measure?: 'length'
}) {
  const nameMissing = !values.displayName.trim()
  return <section className="ai-values">
    <header><b>게임에서 쓸 값</b><span className="ai-sub">게임이 갖는 값입니다 · aixel의 새 판을 가져와도 그대로 둡니다</span>
      <span className={problem ? 'ai-note ai-warn' : 'ai-note'}>{problem ?? saveNote}</span></header>
    <div className="ai-values-row">
      <label className="ai-value"><span className="ai-sub">이름</span>
        <input disabled={disabled} value={values.displayName} onChange={(e) => onChange({ ...values, displayName: e.target.value })}
          onBlur={onNameDone} onKeyDown={(e) => { if (e.key === 'Enter') onNameDone?.() }} />
        <span className={nameMissing ? 'ai-warn' : 'ai-sub'}>{nameMissing ? '이름을 적어야 합니다.' : '게임에서 부르는 이름입니다. aixel에서 지은 이름과 달라도 됩니다.'}</span></label>
      <div className="ai-value"><span className="ai-sub">역할</span>
        <div className="ai-roles">{ROLES.map((role) => {
          const off = roleClearOff && role.id === null && values.role !== null
          return <button key={role.label} type="button" aria-pressed={values.role === role.id} disabled={off || disabled} aria-description={off ? ROLE_CLEAR_OFF : undefined}
            onClick={() => onChange({ ...values, role: role.id })}>{role.label}</button>
        })}</div>
        <span className="ai-sub">{values.role === null ? '처음 놓을 때 정해진 역할이 없습니다.' : `방에 처음 놓을 때는 역할이 「${roleLabel(values.role)}」입니다.`} {roleClearOff && values.role !== null ? ROLE_CLEAR_OFF : '놓은 뒤 방 편집기에서 바꿀 수 있습니다.'}</span></div>
      <div className="ai-value"><span className="ai-sub">게임 배율</span>
        <div className="ai-scale"><button type="button" aria-label="배율 줄이기" disabled={disabled || values.gameScale <= 0.25} onClick={() => onChange({ ...values, gameScale: Math.max(0.25, values.gameScale - 0.25) })}>–</button>
          {/* Fixed width, so the + button does not move when the height appears or grows a digit. */}
          <span style={{ minWidth: '8.5em' }}>{formatGameScale(values.gameScale)}{height !== null ? ` · ${sideText(measure, height)}` : ''}</span>
          <button type="button" aria-label="배율 늘리기" disabled={disabled} onClick={() => onChange({ ...values, gameScale: values.gameScale + 0.25 })}>+</button></div>
        <span className={scaleNote ? 'ai-warn' : 'ai-sub'}>{scaleNote ?? '방에 새로 놓을 때 이 배율을 씁니다.'}</span></div>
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
function SizeStage({ gameId, view, picture, measure, stamp, name, scale, onRatio, onHeight }: {
  gameId: string; view: Extract<AixelLibraryScreen, { state: 'ready' }>; picture: AixelImageRef | null; measure: 'length' | undefined; stamp: string; name: string; scale: number
  onRatio: (ratio: number | null) => void
  onHeight: (height: number | null) => void
}) {
  const ref = view.reference
  const mine = useImage(gameId, picture, false, stamp)
  const theirs = useImage(gameId, ref?.image ?? null)
  const myHeight = useOpaqueHeight(mine, measure)
  const theirHeight = useOpaqueHeight(theirs)
  const shown = myHeight === null ? null : Math.round(myHeight * scale)
  const theirShown = theirHeight === null || !ref ? null : Math.round(theirHeight * ref.gameScale)
  const base = ref?.referenceHeight ?? theirShown
  const ratio = shown !== null && base ? Math.round((shown / base) * 100) / 100 : null
  useEffect(() => { onRatio(ratio) }, [ratio, onRatio])
  useEffect(() => { onHeight(shown) }, [shown, onHeight])
  const tallest = Math.max(shown ?? 0, theirShown ?? 0, base ?? 0, 1)
  const zoom = Math.max(1, Math.min(3, Math.floor((STAGE_HEIGHT - FLOOR - 60) / tallest)))
  const sprite = (sheet: SpriteSheet | null, factor: number, left: string, tag: string) => sheet && <div className="ai-stage-actor" style={{ left, bottom: FLOOR }}>
    <span className="ai-stage-tag">{tag}</span>
    <span style={{ display: 'block', width: sheet.frameWidth * factor * zoom, height: sheet.frameHeight * factor * zoom, backgroundImage: `url(${sheet.image})`,
      backgroundSize: `${sheet.sheetWidth * factor * zoom}px ${sheet.sheetHeight * factor * zoom}px`, imageRendering: 'pixelated' }} />
  </div>
  return <div className="ai-stage" style={{ height: STAGE_HEIGHT }}>
    <span className="ai-stage-corner ai-left">방에서의 크기{ref ? ` · ${ref.name} 옆에 세워 본 모습` : ''}</span>
    <span className="ai-stage-corner ai-right">{view.profile?.summary ? `${view.profile.summary} · ` : ''}{zoom}배로 보는 중</span>
    <div className="ai-stage-floor" style={{ height: FLOOR }} />
    {base !== null && <div className="ai-stage-line" style={{ bottom: FLOOR + base * zoom }}><span>기준 키 {base}px</span></div>}
    {ref && sprite(theirs, ref.gameScale, '28%', `${ref.name} · 키 ${theirShown ?? '?'}px`)}
    {sprite(mine, scale, '62%', `${name} · 게임 배율 ${formatGameScale(scale)}${shown !== null ? ` · ${sideText(measure, shown)}` : ''}${ratio !== null ? ` · 기준의 ${ratio}배` : ''}`)}
  </div>
}

function choiceDone(choice: AixelImportChoice, answer: AixelImportAnswer | undefined): boolean {
  if (!answer && choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion)) return true
  if (!answer || !answerAllowed(choice, answer)) return false
  if (answer.kind === 'lost-frames' && answer.pick === 'move' && choice.kind === 'lost-frames') return choice.values.every((value) => answer.moves[value.id] !== undefined)
  return true
}

export interface AixelImportProps {
  gameId: string
  /** Where the screen was opened from, e.g. 「방 편집기에서 열었습니다」, and the way back. */
  from: { label: string; back: string; onBack: () => void }
  /** Opens this asset first (aixel assetId). */
  focus?: string | null
  /** 1-5: where an imported asset is used next, the 방 list or the skill library. */
  onRooms?: () => void
  onSkills?: () => void
}

type ValueField = keyof AixelGameValues
const FIELD_LABEL: Record<ValueField, string> = { displayName: '이름', role: '역할', gameScale: '게임 배율' }

export function AixelImport({ gameId, from, focus, onRooms, onSkills }: AixelImportProps) {
  const [view, setView] = useState<AixelLibraryScreen | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  /** The filter a re-read keeps the pick in (read() is made once per game). */
  const filterRef = useRef<Filter>('all')
  filterRef.current = filter
  const [selected, setSelected] = useState<string | null>(focus ?? null)
  const [plan, setPlan] = useState<AixelImportPlan | null>(null)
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
  const [batchProblems, setBatchProblems] = useState<string[]>([])
  const [roomTargets, setRoomTargets] = useState<AixelRoomTarget[]>([])
  const [roomNote, setRoomNote] = useState('')
  const [roomProblems, setRoomProblems] = useState<string[]>([])
  const [confirmRooms, setConfirmRooms] = useState(false)
  const [valueBusy, setValueBusy] = useState(false)
  /** `asset`: the character the question is about; it never carries over to another one. */
  const [scalePrompt, setScalePrompt] = useState<{ asset: string; next: AixelGameValues; targets: AixelRoomTarget[] } | null>(null)
  /** Registered folder of the installed asset as it is now (after an install or on the same version). */
  const [installedNow, setInstalledNow] = useState<AixelFolderSummary | null>(null)

  // Only the latest request of each kind may write state; an older answer arriving late is dropped.
  const libraryTicket = useRef(0)
  const planTicket = useRef(0)
  /** aixel asset the screen shows now; responses for any other asset are ignored. Plans name the bundle by its real path, so ids compare. */
  const shown = useRef<string | null>(null)
  /** Last plan and answers, kept across a reload so answers that still hold carry over. */
  const last = useRef<{ plan: AixelImportPlan | null; answers: Record<string, AixelImportAnswer> }>({ plan: null, answers: {} })
  last.current = { plan, answers }

  const read = useCallback(async () => {
    const ticket = ++libraryTicket.current
    try {
      const next = await window.wb.aixelLibrary(gameId, true)
      if (ticket !== libraryTicket.current) return
      setView(next)
      setProblem(null)
      if (next.state !== 'ready') return
      // The pick stays in what the list shows: a filter left empty shows nothing on the right either.
      setSelected((current) => pickInFilter(next.entries, filterRef.current, current))
      if (next.recovered.length || next.rolledBack.length) {
        setRecovery((all) => ({ done: [...all.done, ...next.recovered], undone: [...all.undone, ...next.rolledBack] }))
      }
    } catch (e) {
      if (ticket === libraryTicket.current) setProblem(errorText(e))
    }
  }, [gameId])
  useEffect(() => { void read() }, [read])

  const entries = view?.state === 'ready' ? view.entries : []
  const batch = batchPlan(entries)
  const entry = entries.find((e) => e.source.assetId === selected) ?? null
  shown.current = entry?.source.assetId ?? null

  const loadPlan = useCallback(async (bundle: string, assetId: string) => {
    const ticket = ++planTicket.current
    const fresh = (): boolean => ticket === planTicket.current && shown.current === assetId
    try {
      const asked = window.wb.aixelPlan(gameId, bundle)
      holdThumbs(asked)
      const next = await asked
      if (!fresh()) return
      const before = last.current
      setPlan(next)
      // Only answers whose files, values and motion did not change carry over (import-contract.md 계획 해시).
      const kept = carryAnswers(before.plan, next, before.answers)
      for (const choice of next.choices) {
        if (choice.kind === 'item-made-for') kept[choice.id] ??= { kind: 'item-made-for', pick: 'keep-game' }
      }
      setAnswers(kept)
      const start = next.suggested ?? (next.gameKeeps ? { displayName: next.gameKeeps.displayName, role: next.gameKeeps.role, gameScale: next.gameKeeps.gameScale } : null)
      setValues(start)
      setSaved(next.gameKeeps ? start : null)
      setSaveProblem(null)
      setProblem(null)
    } catch (e) {
      if (!fresh()) return
      setPlan(null)
      setProblem(errorText(e))
    }
  }, [gameId])
  useEffect(() => {
    setResult(null)
    // A scale question belongs to the character it was asked for.
    setScalePrompt(null)
    // A reload of the same bundle keeps the plan on screen (no layout shift); another bundle starts empty.
    if (last.current.plan?.source.assetId !== entry?.source.assetId) { setPlan(null); setAnswers({}) }
    if (entry) void loadPlan(entry.bundle, entry.source.assetId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the picked bundle or its version changes
  }, [entry?.bundle, entry?.source.exportVersion, loadPlan, reread])

  // The plan must be for the bundle and version the list shows; otherwise the list is read again first.
  const planOf = (p: AixelImportPlan | null, e: AixelLibraryEntry | null): boolean => p !== null && e !== null && p.source.assetId === e.source.assetId
  const planFits = planOf(plan, entry) && plan?.source.exportVersion === entry?.source.exportVersion
  useEffect(() => {
    if (planOf(plan, entry) && !planFits) void read()
  }, [plan, entry, planFits, read])

  const counts = useMemo(() => ({
    all: entries.length, newer: entries.filter((e) => e.status === 'newer').length,
    new: entries.filter((e) => e.status === 'new').length, same: entries.filter((e) => e.status === 'same').length
  }), [entries])
  const rows = entries.filter((e) => inFilter(e, filter))
  const pickFilter = (next: Filter): void => {
    filterRef.current = next
    setFilter(next)
    setSelected((current) => pickInFilter(entries, next, current))
  }

  const pickLibrary = async (): Promise<void> => {
    const picked = await window.wb.aixelPickLibrary(gameId)
    if (picked && 'problem' in picked) setProblem(picked.problem)
    else if (picked) await read()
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
      setRoomNote(done.updated ? `방 ${done.updated}개를 게임에 다시 넣었습니다.` : '')
      setRoomProblems(done.problems.map(({ name, message }) => `${roomTargets.find((room) => room.name === name)?.title ?? name} · ${message}`))
      setRoomTargets([])
    } catch (e) {
      setRoomProblems([errorText(e)])
    } finally {
      setBusy(null)
    }
  }

  const installBatch = async (): Promise<void> => {
    if (busy) return
    const { ordered, characters } = batch
    const installed = new Set<string>()
    const installedBySets = new Set<string>()
    const materials: AixelRoomMaterial[] = []
    const issues: string[] = []
    setBusy('batch')
    setBatchNote('')
    setBatchProblems([])
    try {
      for (const row of ordered) {
        try {
          const next = await window.wb.aixelPlan(gameId, row.bundle)
          const id = row.source.assetId
          const fromSet = installedBySets.has(id)
          const listedVersion = next.source.assetId === id && next.source.exportVersion === row.source.exportVersion
          if (listedVersion && next.status === 'same') {
            if (fromSet) installed.add(id)
            continue
          }
          const newerThanSet = fromSet && next.status === 'update' && next.installed &&
            next.installed.exportVersion < next.source.exportVersion
          const listedUpdate = row.status === 'newer' && next.status === 'update' && next.installed && row.installed &&
            next.installed.exportVersion === row.installed.exportVersion && next.installed.asset === row.installed.asset
          const firstInstall = row.status === 'new' && next.status === 'first-install'
          if (!listedVersion || !(firstInstall || newerThanSet || listedUpdate)) {
            issues.push(`${row.name} · 항목을 열어 가져올 판을 확인하세요.`)
            continue
          }
          const done = await window.wb.aixelApply(gameId, { bundle: row.bundle, planHash: next.planHash, answers: {} })
          if ('why' in done) { issues.push(`${row.name} · ${done.why}`); continue }
          if (done.status === 'kept-installed') { issues.push(`${row.name} · ${done.kept.join(' · ')}`); continue }
          if (done.status === 'already-installed') continue
          installed.add(id)
          if (row.formatWarning) issues.push(`「${row.name}」 ${row.formatWarning}`)
          for (const effect of done.installedEffects ?? []) installedBySets.add(effect)
          materials.push({ kind: row.kind, asset: done.asset })
        } catch (e) {
          issues.push(`${row.name} · ${errorText(e)}`)
        }
      }
      // Like 다시 읽기: the list, then the picked bundle's plan (its bundle and version did not change, only what is installed).
      await read()
      setReread((n) => n + 1)
      await locateRooms(materials)
      setBatchNote(installed.size ? `${installed.size}개를 가져왔습니다.` : '')
      setBatchProblems(issues)
      if (characters.length) {
        filterRef.current = 'new'
        setFilter('new')
        setSelected(characters[0])
      }
    } finally {
      setBusy(null)
    }
  }

  const install = async (roomApproval?: string): Promise<void> => {
    if (!plan || !planFits || busy) return
    const target = plan.source.assetId
    const folder = entry?.bundle ?? plan.bundle
    setBusy(target)
    try {
      const next = await window.wb.aixelApply(gameId, { bundle: folder, planHash: plan.planHash, answers, roomApproval, ...(plan.status === 'first-install' && values ? { gameValues: values } : {}) })
      const finished = next.status === 'installed' || next.status === 'updated' || next.status === 'already-installed'
      if (next.status === 'installed' || next.status === 'updated') await locateRooms([{ asset: next.asset, kind: plan.kind }])
      // A new character done: the next new one opens, with or without 한꺼번에 가져오기 before. The last one stays on
      // screen with its result, so a filter it leaves (새로, 새 판) goes back to 모두.
      const following = finished ? nextCharacter(entries, target) : null
      if (following && shown.current === target) setSelected(following)
      else if (finished && shown.current === target && (filterRef.current === 'new' || filterRef.current === 'newer')) {
        filterRef.current = 'all'
        setFilter('all')
      }
      // Another asset was picked meanwhile: its screen stays; only the list learns about the install.
      if (shown.current !== target) { if (finished) await read(); return }
      setResult(next)
      if (next.status === 'stale') { await loadPlan(folder, target); return }
      if (next.status === 'failed' && !next.unchanged) { await read(); await loadPlan(folder, target) }
      if (finished) {
        if (plan.status === 'first-install' && values) setSaved(values)
        await read()
      }
    } catch (e) {
      if (shown.current === target) setResult({ status: 'failed', why: errorText(e), unchanged: true })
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

  /** One value of an installed asset saves right away (4-1d 「바꾸면 바로 저장합니다」); a refused save shows the saved value and why. */
  const saveInstalled = async (next: AixelGameValues, field: ValueField, scaleTargets?: AixelRoomTarget[]): Promise<void> => {
    if (valueBusy) return
    const asset = plan?.installed?.asset ?? (result && 'asset' in result ? result.asset : null)
    setValues(next)
    if (!asset || !saved || next[field] === saved[field]) return
    if (scaleTargets !== undefined && scalePrompt?.asset !== asset) { setScalePrompt(null); return }
    if (field === 'displayName' && !next.displayName.trim()) return
    if (field === 'role' && next.role === null) return
    const undo = (why: string): void => {
      setValues((now) => now && { ...now, [field]: saved[field] })
      setSaveProblem(`${FIELD_LABEL[field]}을 저장하지 못했습니다: ${why}`)
    }
    setValueBusy(true)
    try {
      if (field === 'gameScale' && scaleTargets === undefined) {
        const targets = await window.wb.aixelPlacedActors(gameId, asset)
        if (targets.length) {
          setScalePrompt({ asset, next, targets })
          return
        }
      }
      setScalePrompt(null)
      const done = field === 'displayName' ? await window.wb.assetRename(gameId, asset, next.displayName)
        : field === 'role' && next.role !== null ? await window.wb.assetSetRole(gameId, asset, next.role)
          : await window.wb.assetSetGameScale(gameId, asset, next.gameScale)
      if (!done.ok) { undo('message' in done ? done.message : done.problems.map((p) => p.message).join(' ')); return }
      setSaved({ ...saved, [field]: next[field] })
      setSaveProblem(null)
      if (scaleTargets?.length) {
        try {
          const changed = await window.wb.aixelScalePlacedActors(gameId, asset, next.gameScale, scaleTargets)
          setRoomNote(changed.updated ? `방 ${changed.updated}개의 배율을 바꿨습니다.` : '')
          setRoomProblems(changed.problems.map(({ name, message }) => `${scaleTargets.find((room) => room.name === name)?.title ?? name} · ${message}`))
        } catch (e) {
          setRoomProblems([errorText(e)])
        }
      }
    } catch (e) {
      undo(errorText(e))
    } finally {
      setValueBusy(false)
    }
  }
  /** An emptied name goes back to the saved one when the field is left. */
  const nameDone = (): void => {
    if (!values || !saved) return
    if (!values.displayName.trim()) { setValues({ ...values, displayName: saved.displayName }); return }
    void saveInstalled(values, 'displayName')
  }

  const libraryLabel = view?.state === 'ready' ? `라이브러리 「${view.libraryName}」` : ''
  const profileLabel = view?.state === 'ready'
    ? `이 게임 프로필${view.profile?.summary ? `(${view.profile.summary})` : ''}로 만든 것 먼저 · 이름, 역할, 게임 배율은 게임이 갖습니다` : ''
  const crumbs = <header className="ai-top">
    <b>aixel에서 가져오기</b>
    {view?.state === 'ready' ? <>
      <span className="ai-top-info" title={libraryLabel}>{libraryLabel}</span>
      <span className="ai-sub ai-top-info ai-grow" title={profileLabel}>{profileLabel}</span>
      <span className="ai-sub">{when(view.readAt)}에 읽음</span>
      <button type="button" className="ai-small" disabled={!!busy || valueBusy || !!scalePrompt || confirmRooms} onClick={() => { void read().then(() => setReread((n) => n + 1)) }}>다시 읽기</button>
    </> : <span className="ai-sub">{view?.state === 'unreadable' ? '라이브러리를 읽을 수 없습니다' : '라이브러리를 아직 고르지 않았습니다'}</span>}
    {view?.state !== 'ready' && <span className="ai-grow" />}
    <span className="ai-sub ai-top-info" title={from.label}>{from.label}</span>
    <button type="button" className="ai-small" onClick={from.onBack}>{from.back}</button>
  </header>

  if (!view) return <div className="ai-screen">{crumbs}<p className="ai-empty-line">{problem ?? '라이브러리를 읽고 있습니다…'}</p></div>
  if (view.state !== 'ready') {
    return <div className="ai-screen">{crumbs}
      <div className="ai-empty"><section className="ai-empty-card">
        <span className="ai-chip ai-chip-warn">{view.state === 'no-library' ? '가져올 곳 없음' : '읽을 수 없음'}</span>
        <h2>{view.state === 'no-library' ? '이 게임에 이어 둔 aixel 라이브러리가 없습니다' : 'aixel 라이브러리를 읽을 수 없습니다'}</h2>
        <p>{view.state === 'no-library' ? 'aixel이 에셋을 모아 두는 폴더를 고르면, 그 안의 내보내기 폴더에서 가져올 수 있는 에셋을 보여 줍니다. 이 게임 프로필로 만든 것이 먼저 나옵니다. 게임에 이미 있는 캐릭터와 재료는 그대로 씁니다.' : view.why}</p>
        {problem && <p className="ai-warn">{problem}</p>}
        <button type="button" className="ai-go" onClick={() => void pickLibrary()}>{view.state === 'no-library' ? '라이브러리 고르기' : '다른 폴더 고르기'}</button>
      </section></div>
    </div>
  }

  const left = plan?.choices.filter(choice => !skipChoice(choice, answers) && !choiceDone(choice, answers[choice.id])).length ?? 0
  const asks = plan?.choices.filter((c): c is AskChoice => c.kind === 'removed-motion' || c.kind === 'removed-direction' || c.kind === 'hand') ?? []
  const keepingGame = plan?.choices.some(choice => choice.kind === 'file' && (choice.propLayers || choice.effectLayers || choice.tileMotion) && answers[choice.id]?.pick !== 'take-bundle')
  const imported = result && (result.status === 'installed' || result.status === 'updated') ? result : null
  const failed = result?.status === 'failed' || result?.status === 'needs-choices' ? result : null
  const v = plan ? aixelSendNumber(plan.source.exportVersion) : ''
  const nameMissing = plan?.kind === 'character' && plan.status === 'first-install' && !values?.displayName.trim()
  const beforeInstall = plan?.status === 'first-install' && !imported
  const compare = !imported && plan?.status === 'update' && !!plan.installed && plan.source.exportVersion > plan.installed.exportVersion
  const kindCompareFile = compare && plan?.bundleSummary.base && ['prop', 'material', 'tileset'].includes(plan.kind)
    ? plan.files.find((file) => file.images?.bundle?.path === plan.bundleSummary.base?.path) : undefined
  const summary = beforeInstall ? plan?.bundleSummary ?? null : installedNow
  const installing = busy !== null

  let n = 0
  return <div className="ai-screen">{crumbs}
    <div className="ai-body">
      <aside className="ai-list">
        <AixelRecoveryNotice recovered={recovery.done} rolledBack={recovery.undone} />
        <h3>가져올 수 있는 에셋</h3>
        <span className="ai-sub">{counts.all}개 · 새 판 {counts.newer} · 새로 {counts.new} · 같은 판 {counts.same}</span>
        {/* 7: the count is what one press takes (characters are checked one by one); once that is 0 a line keeps its place. */}
        {batch.ordered.length > 0 ? <button type="button" className="ai-small" disabled={installing || valueBusy || !!scalePrompt || confirmRooms || !!roomApproval} onClick={() => void installBatch()}>
          {busy === 'batch' ? '에셋을 가져오는 중…' : batch.updates > 0
            ? `${batch.fresh > 0 ? `새로 ${batch.fresh}개 · ` : ''}방 재료 새 판 ${batch.updates}개 한꺼번에 가져오기`
            : `새로 ${batch.fresh}개 한꺼번에 가져오기`}
        </button> : <span className="ai-sub" style={{ display: 'flex', alignItems: 'center', minHeight: 26 }}>{batch.characters.length > 0
          ? '한꺼번에 가져올 것을 다 가져왔습니다.' : '한꺼번에 가져올 것이 없습니다.'}</span>}
        {(batchNote || batch.characters.length > 0) && <span className="ai-sub" role="status">{batchNote}{batch.characters.length > 0 && <> 캐릭터 {batch.characters.length}개는 역할과 배율을 하나씩 확인하세요.</>}</span>}
        {batchProblems.map((line) => <span className="ai-warn" key={line}>{line}</span>)}
        {roomTargets.length > 0 && !confirmRooms && <button type="button" className="ai-small" disabled={installing || valueBusy || !!scalePrompt} onClick={() => void republishRooms()}>
          {busy === 'rooms' ? '방을 다시 넣는 중…' : `이 재료를 쓰는 방 ${roomTargets.length}개 · 다시 넣기`}
        </button>}
        {confirmRooms && <section className="ai-card" aria-label="방 다시 넣기 확인">
          <b>해 본 기록이 없거나 문제가 남은 방이 있습니다.</b>
          <span className="ai-sub">방 {roomTargets.length}개를 게임에 다시 넣을까요?</span>
          <div className="ai-confirm-actions">
            <button type="button" className="ai-small" onClick={() => setConfirmRooms(false)}>취소</button>
            <button type="button" className="ai-small" onClick={() => void republishRooms(true)}>다시 넣기</button>
          </div>
        </section>}
        {roomNote && <span className="ai-sub" role="status">{roomNote}</span>}
        {roomProblems.map((line) => <span className="ai-warn" key={line}>{line}</span>)}
        <div className="ai-filters">{FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} disabled={busy === 'batch' || valueBusy || !!scalePrompt || confirmRooms} onClick={() => pickFilter(f.id)}>{f.label} {counts[f.id]}</button>)}</div>
        <ul>
          {listOrder(rows).map(({ row, group }) => {
            if (!row) return <li key={`group:${group}`} className="ai-group"><b>프로필 기록 없이 만든 것</b><span className="ai-sub">aixel에서 게임 프로필을 고르지 않고 만들어, 이 게임 시점과 칸 크기에 맞는지 모릅니다</span></li>
            const line = rowLine(row)
            const on = row.source.assetId === selected
            const inSet = row.partOf && rows.some((other) => other.source.assetId === row.partOf?.assetId)
            return <li key={row.source.assetId} className={inSet ? 'ai-in-set' : undefined}><button type="button" aria-current={on ? 'true' : undefined} disabled={busy === 'batch' || valueBusy || !!scalePrompt || confirmRooms} onClick={() => setSelected(row.source.assetId)}>
              <Thumb gameId={gameId} entry={row} stamp={view.readAt} />
              <span className="ai-row-text">
                <span><b>{row.installed?.displayName ?? row.name}</b> <span className="ai-sub">{KIND_LABEL[row.kind]}</span>{CHIP[row.status] && <span className="ai-chip">{CHIP[row.status]}</span>}</span>
                <span className="ai-sub">{line.versions}</span><span className="ai-sub">{row.partOf && !row.installed ? `「${row.partOf.name}」 묶음을 가져오면 함께 들어갑니다` : line.note}</span>
                {row.formatWarning && <span className="ai-warn">{row.formatWarning}</span>}
              </span>
              <span className="ai-seeing">{on ? '보는 중' : ''}</span>
            </button></li>
          })}
          {rows.length === 0 && <li className="ai-sub ai-none">여기에 해당하는 것이 없습니다.</li>}
        </ul>
        <footer>
          {view.otherProfiles.length > 0 && <details className="ai-others">
            <summary><b>다른 게임 프로필로 만든 것 {view.otherProfiles.length}개는 넣지 않았습니다</b></summary>
            <span className="ai-sub">라이브러리를 같이 쓰는 다른 게임의 프로필로 만든 것입니다. 시점과 칸 크기가 같아도 넣지 않습니다. 이 게임에 쓰려면 aixel에서 이 게임 프로필을 골라 다시 만듭니다.</span>
            <ul>{view.otherProfiles.map((other) => <li key={other.assetId}>{other.name} <span className="ai-sub">{KIND_LABEL[other.kind]} · {other.profile} 프로필</span></li>)}</ul>
          </details>}
          {view.gameOnly.count > 0 && <><b>게임에만 있는 것 {view.gameOnly.count}개 · {view.gameOnly.names.slice(0, 3).join(', ')}{view.gameOnly.count > 3 ? ' 외' : ''}</b><span className="ai-sub">예전에 game-workbench에서 등록한 것이라 aixel에는 없습니다. 방에서는 그대로 씁니다.</span></>}
        </footer>
      </aside>

      <main className="ai-detail">
        {!entry && (entries.length === 0
          ? <p className="ai-empty-line">라이브러리의 내보내기 폴더에 가져올 수 있는 에셋이 없습니다. aixel에서 「게임에 보내기」를 하면 여기에 나옵니다.</p>
          : <p className="ai-empty-line">{rows.length === 0 ? '여기에 해당하는 것이 없습니다.' : '왼쪽 목록에서 하나를 고르세요.'}{' '}
            {filter !== 'all' && <button type="button" className="ai-small" onClick={() => pickFilter('all')}>모두 {counts.all} 보기</button>}</p>)}
        {entry && !planOf(plan, entry) && <p className="ai-empty-line">{problem ?? '견주고 있습니다…'}</p>}
        {entry && plan && planOf(plan, entry) && <>
          <header className="ai-title">
            <h2>{plan.installed?.displayName ?? plan.name}</h2>{!imported && CHIP[entry.status] && <span className="ai-chip">{CHIP[entry.status]}</span>}<span className="ai-sub">{KIND_LABEL[plan.kind]}</span>
          </header>
          <p className="ai-sub ai-lead">{imported
            ? imported.status === 'installed' ? `${day(new Date().toISOString())}에 aixel ${v} 묶음을 처음 가져왔습니다 · 이제 게임에 있습니다`
              : `${day(new Date().toISOString())}에 aixel ${v} 묶음을 가져왔습니다`
            : plan.status === 'first-install' ? `aixel ${v}${dated(plan.exportedAt, '내보냄')} · 게임에는 아직 없습니다`
              : plan.status === 'same' ? `aixel ${v} · 게임에 ${v}${entry.installed?.pendingHandEdit ? '' : ' · 같은 판입니다'}`
                : plan.status === 'blocked' ? plan.why
                  : plan.installed?.exportVersion === plan.source.exportVersion ? `aixel ${v} · 빠졌던 자세를 가져올 수 있습니다${left ? ` · 남은 선택 ${left}개` : ''}`
                    : `게임에 ${plan.installed ? aixelSendNumber(plan.installed.exportVersion) : '없음'}${dated(plan.installed?.importedAt ?? null, plan.installed?.base === 'migrate' ? '이전' : '가져옴')} · aixel ${v}${dated(plan.exportedAt, '내보냄')}${left ? ` · 남은 선택 ${left}개` : ' · 가져올 수 있습니다'}`}</p>

          {plan.kind === 'character' && (plan.status === 'first-install' || plan.status === 'same' || imported) && values && <>
            <GameValuesPanel values={values} height={stageHeight} measure={plan.bundleSummary.measure} saveNote={beforeInstall ? '가져올 때 함께 저장합니다' : '바꾸면 바로 저장합니다'} problem={beforeInstall ? null : saveProblem}
              roleClearOff={!beforeInstall} disabled={valueBusy || !!scalePrompt} scaleNote={ratio !== null && ratio > 1.5 ? '기준 키의 1.5배를 넘습니다. 방에서 다른 캐릭터보다 많이 크게 보입니다.' : null}
              onNameDone={beforeInstall ? undefined : nameDone}
              onChange={(next) => {
                if (beforeInstall) { setValues(next); return }
                const field = (['role', 'gameScale'] as const).find((f) => next[f] !== values[f])
                if (field) void saveInstalled(next, field)
                else setValues(next)
              }} />
            {scalePrompt && <section className="ai-card" aria-label="놓은 캐릭터 배율 변경">
              <b>이미 놓은 캐릭터의 배율도 바꿀까요?</b>
              <div className="ai-confirm-actions">
                <button type="button" className="ai-small" onClick={() => {
                  if (saved) setValues((now) => now && { ...now, gameScale: saved.gameScale })
                  setScalePrompt(null)
                }}>취소</button>
                <button type="button" className="ai-small" onClick={() => void saveInstalled(scalePrompt.next, 'gameScale', [])}>새로 놓을 것만</button>
                <button type="button" className="ai-small" onClick={() => void saveInstalled(scalePrompt.next, 'gameScale', scalePrompt.targets)}>
                  이미 놓은 {scalePrompt.targets.reduce((sum, target) => sum + target.count, 0)}개도 바꾸기
                </button>
              </div>
            </section>}
          </>}

          {imported?.status === 'updated' && <section className="ai-summary">
            <div><b>aixel {v} 묶음에서 받은 것</b>{imported.received.map((line) => <span key={line} className="ai-sub">{line}</span>)}</div>
            <div><b>게임에 남긴 것</b>{imported.kept.map((line) => <span key={line} className="ai-sub">{line}</span>)}</div>
          </section>}

          {!imported && plan.notes?.map(note => <p className="ai-sub" key={note}>{note}</p>)}
          {/* M38: a layer effect plays add blending and timed loops only with the new add-on. */}
          {imported && plan.kind === 'effect' && plan.bundleSummary.detail?.startsWith('레이어 이펙트') && <PlayAddonUpdate gameId={gameId} feature="effectLayers" featureOnly />}
          {plan.kind !== 'character' && plan.status !== 'blocked' && <KindPreview gameId={gameId}
            picture={imported || plan.status === 'same' ? installedNow?.base ?? null : plan.bundleSummary.base}
            compareFile={kindCompareFile} stamp={`${plan.planHash}:${result?.status ?? ''}`} detail={imported || plan.status === 'same' ? undefined : plan.bundleSummary.detail} />}
          {plan.kind === 'character' && plan.status !== 'blocked' && <MotionPlayer key={plan.source.assetId} gameId={gameId}
            plan={plan} compare={compare} />}
          {!imported && plan.status === 'update' && plan.motions.some((motion) => motion.state === 'game-only') &&
            <p className="ai-sub">게임에서 더한 동작 그대로 · {plan.motions.filter((motion) => motion.state === 'game-only').map((motion) => motion.gameName).join(', ')}</p>}
          {!imported && plan.status === 'update' && plan.choices.map((choice) => {
            if (choice.kind === 'file') return <FileChoice key={choice.id} gameId={gameId} plan={plan} choice={choice} answer={answers[choice.id]} n={++n} onAnswer={(a) => {
              if (roomApproval) setResult(null)
              setAnswers((all) => ({ ...all, [choice.id]: a }))
            }} />
            if (choice.kind === 'lost-frames') return <LostFramesChoice key={choice.id} gameId={gameId} plan={plan} choice={choice} answer={answers[choice.id]} n={++n} onAnswer={(a) => setAnswers((all) => ({ ...all, [choice.id]: a }))} />
            if (choice.kind === 'item-made-for' || choice.kind === 'item-poses' || choice.kind === 'effect-sheet') {
              return <KindChoiceCard key={choice.id} choice={choice} answers={answers} n={++n} onAnswer={answer => setAnswers(all => {
                const next = { ...all }
                if (answer) next[choice.id] = answer
                else delete next[choice.id]
                return next
              })} />
            }
            return null
          })}
          {!imported && plan.status === 'update' && asks.length > 0 && <AskRows plan={plan} choices={asks} answers={answers} n={++n} onAnswer={(id, a) => setAnswers((all) => ({ ...all, [id]: a }))} />}
          {roomApproval && <section ref={roomApprovalCard} className="ai-card" aria-label="이 에셋을 쓰는 방 확인" role="status">
            <b>새 판은 이 에셋을 쓰는 방과 규격이 다릅니다.</b>
            <span className="ai-sub">새 판을 가져오면 이 방을 다시 게임에 넣지 못할 수 있습니다.</span>
            {roomApproval.rooms.map(({ name, title, differences }) => <span className="ai-warn" key={name}>
              「{title}」 {differences.join(' · ')}
            </span>)}
          </section>}

          {plan.kind === 'character' && (plan.status === 'first-install' || plan.status === 'same' || imported) && values && <>
            {/* Before install: what the bundle brings. Installed or same version: the registered folder as it is in the game. */}
            <SizeStage gameId={gameId} view={view} picture={beforeInstall ? plan.bundleSummary.base : installedNow?.base ?? null} measure={plan.bundleSummary.measure} stamp={beforeInstall ? plan.planHash : `${plan.planHash}:${result?.status ?? ''}`}
              name={values.displayName || plan.name} scale={values.gameScale} onRatio={setRatio} onHeight={setStageHeight} />
            <p className="ai-sub">{beforeInstall ? 'aixel이 내놓은 것' : '지금 게임에 있는 것'} · {summary ? summary.motions.length
              ? summary.motions.map((m) => `${m.name} ${m.frames}컷`).join(', ') : '기준 그림' : '읽고 있습니다'}{summary?.colors ? ` · 색 ${summary.colors}가지` : ''}</p>

          </>}
        </>}
      </main>
    </div>

    {entry && plan && planOf(plan, entry) && <footer className="ai-bar">
      {failed && <span className="ai-chip ai-chip-warn">문제</span>}
      <div className="ai-bar-text">
        {failed ? <><b>{result?.status === 'failed' && !result.unchanged ? '설치가 중간에 멈췄습니다' : <>설치하지 못했습니다 · {plan.installed ? `게임에 ${aixelSendNumber(plan.installed.exportVersion)} 묶음이 남아 있습니다` : `${plan.name}${topic(plan.name)} 게임에 들어가지 않았습니다`}</>}</b>
          <span className="ai-sub">까닭: {failed.why} · 고른 것은 그대로 남아 있으니 다시 시도하세요</span></>
          : result?.status === 'kept-installed' ? <b role="status">{result.kept[0]}</b>
          : result?.status === 'stale' ? <><b>가져오기를 본 뒤 게임이나 aixel 묶음이 바뀌어 다시 견줬습니다</b><span className="ai-sub">{result.why} · 남은 고를 것을 확인하고 다시 누르세요</span></>
            : imported ? <><b>가져왔습니다{from.label.includes('방') && plan.kind !== 'effect' && plan.kind !== 'effect-set' ? ` · ${from.back.replace(/으로 돌아가기$/, '')}으로 돌아가면 「놓을 것」에서 고를 수 있습니다` : ''}</b>{plan.kind === 'character' && <span className="ai-sub">역할과 게임 배율은 그대로입니다</span>}</>
              : plan.status === 'same' || result?.status === 'already-installed' ? <><b>aixel과 같은 판입니다 · 가져올 것이 없습니다</b>{plan.gameKeeps && <span className="ai-sub">이름 「{plan.gameKeeps.displayName}」 · 게임 배율 {formatGameScale(plan.gameKeeps.gameScale)}</span>}</>
                : plan.status === 'first-install' ? <><b>{plan.kind === 'effect-set' ? '스킬에서 「묶음 붙이기」로 고를 수 있습니다' : plan.kind === 'effect' ? '가져오면 스킬·이펙트 목록에 나옵니다' : plan.kind === 'character' ? '가져오면 방 편집기의 「놓을 것 · 캐릭터」에 나옵니다' : '가져오면 에셋 목록에 나옵니다'}</b>{plan.kind === 'character' && <span className="ai-sub">그림은 게임 폴더에 들어갑니다 · 이름, 역할, 게임 배율은 가져온 뒤에도 여기서 바꿀 수 있습니다</span>}</>
                  : plan.status === 'blocked' ? <><b>가져올 수 없습니다</b><span className="ai-sub">{plan.why}</span></>
                    : <><b>게임에서 정한 값은 그대로 둡니다</b>{plan.gameKeeps && <span className="ai-sub">이름 「{plan.gameKeeps.displayName}」 · 역할 {roleLabel(plan.gameKeeps.role)} · 게임 배율 {formatGameScale(plan.gameKeeps.gameScale)}</span>}</>}
      </div>
      {imported ? (() => {
        // 1-5: the next step for what was imported; opened from a room, going back already places it there.
        const effect = plan.kind === 'effect' || plan.kind === 'effect-set'
        const fromRoom = from.back.startsWith('방')
        const next = effect ? onSkills && { label: '스킬에 붙이기', go: onSkills } : !fromRoom && onRooms ? { label: '방에 놓기', go: onRooms } : undefined
        return next ? <><button type="button" className="ai-small" onClick={from.onBack}>{from.back}</button>
          <button type="button" className="ai-go" onClick={next.go}>{next.label}</button></>
          : <button type="button" className="ai-go" onClick={from.onBack}>{from.back}</button>
      })()
        : plan.status !== 'same' && result?.status !== 'already-installed' && <>
          {!failed && (left > 0 || nameMissing) && <span className="ai-warn">{nameMissing ? '이름을 적어야 가져올 수 있습니다' : `고를 것이 ${left}개 남았습니다`}</span>}
          {!failed && !roomApproval && !keepingGame && left === 0 && !nameMissing && plan.status === 'update' && plan.choices.length > 0 && <span className="ai-sub">누르면 고른 대로 설치합니다</span>}
          {!planFits && <span className="ai-sub">목록과 묶음의 판이 달라 다시 읽고 있습니다</span>}
          {installing && busy !== plan.source.assetId && <span className="ai-sub">다른 에셋을 설치하고 있습니다</span>}
          {roomApproval && <button type="button" className="ai-small" disabled={installing} onClick={() => setResult(null)}>취소</button>}
          <button type="button" className={roomApproval ? 'ai-go ai-confirm' : 'ai-go'} disabled={installing || valueBusy || !!scalePrompt || confirmRooms || !planFits || left > 0 || nameMissing || plan.status === 'blocked'} onClick={() => void install(roomApproval?.roomApproval)}>
            {busy === plan.source.assetId ? '설치하는 중…' : roomApproval ? '확인하고 가져오기' : failed ? '다시 시도' : plan.status === 'first-install' ? '가져오기' : keepingGame ? '게임 판 유지' : `${v} 가져오기`}</button>
        </>}
    </footer>}
  </div>
}
