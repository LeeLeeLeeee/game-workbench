import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  DEFAULT_PATH_PLACEMENT, normalizeMeaning, parsePath, parsePlacement, PATH_EXAMPLES, PATH_MAX_MS,
  PATH_VIEW_NOTICE, pathApplies, pathGameView, pathPointAt, pathScale, placePathPoint, retimeFolds, retimePath, reversePath, simplifyStroke,
  type PathAnchor, type PathDraft, type PathListing, type PathPlacement, type PathPreset, type PathRef, type PathRevision,
  type PathSnapshot, type PathView, type TimedPoint
} from '../../../shared/paths'
import { pathEffectPixels, planPathEffect, type PathEffectPlan } from '../../../shared/pathEffectPixels'
import { canonical } from '../../../shared/playAssets'
import type { CharacterView, WeaponItem } from '../../../shared/contracts/assets'
import { weaponTipTrack } from '../../../shared/tipTrack'
import type { CharacterRow, SpriteSheet } from '../../../shared/types'
import type { Equipment } from '../../../shared/weapon'
import { motionDurations } from '../../gym/effects'
import { decodeImage } from '../../gym/playDraw'
import { errorText } from '../../input'
import { Button, FloatingPanel } from '../../ui'
import './pathEditor.css'

const EMPTY: PathListing = { revisions: [], problems: [] }
const NO_BACKDROP = { width: 160, height: 128 }
const ANCHOR_LABEL = { actorFeet: '발 아래 가운데', canvasCenter: '캔버스 중앙' }
export const PATH_VIEW_LABEL = { side: '옆모습', quarter: '쿼터뷰', 'top-down': '탑뷰' }
const DEFAULT_DURATION = '250'

export const pathOption = (path: { id: string; revision: number }): string => path.id + ':' + path.revision

export function usePathGameView(gameId: string, enabled = true) {
  const [loaded, setLoaded] = useState<{ gameId: string; view: PathView | null; problem: string }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    let request = 0
    async function refresh() {
      const current = ++request
      try {
        const [{ settings }, make] = await Promise.all([window.wb.getSettings(gameId), window.wb.makerGameSettings(gameId)])
        if (active && current === request) setLoaded({ gameId, view: pathGameView(settings.view, make.view), problem: '' })
      } catch (error) {
        if (active && current === request) setLoaded({ gameId, view: null, problem: errorText(error) })
      }
    }
    void refresh()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && (event.scope === 'settings' || event.scope === 'maker')) void refresh()
    })
    return () => { active = false; off() }
  }, [enabled, gameId])
  return enabled && loaded?.gameId === gameId ? loaded : { view: null, problem: '' }
}

export function usePathListing(gameId: string, enabled = true) {
  const [loaded, setLoaded] = useState<{ gameId: string; listing: typeof EMPTY; problem: string }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    let request = 0
    const fail = (current: number, problem: string): void => {
      if (active && current === request) {
        setLoaded((previous) => ({ gameId, listing: previous?.gameId === gameId ? previous.listing : EMPTY, problem }))
      }
    }
    const refresh = async () => {
      const current = ++request
      try {
        const result = await window.wb.listPaths(gameId)
        if (!result.ok) return fail(current, result.message)
        if (active && current === request) setLoaded({ gameId, listing: result.value, problem: '' })
      } catch (error) { fail(current, errorText(error)) }
    }
    void refresh()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && event.scope === 'effects') void refresh()
    })
    return () => { active = false; off() }
  }, [enabled, gameId])
  const current = loaded?.gameId === gameId ? loaded : undefined
  return { listing: current?.listing ?? EMPTY, problem: current?.problem ?? '', reading: !current }
}

/** Frame 1 of the basic pose, with height measured from nontransparent pixels. */
async function measurePose(sheet: SpriteSheet) {
  const image = await decodeImage(sheet.image)
  if (!image) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = sheet.frameWidth
    canvas.height = sheet.frameHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let first = canvas.height
    let last = -1
    for (let i = 3; i < data.length; i += 4) {
      if (!data[i]) continue
      const y = Math.floor((i >> 2) / canvas.width)
      first = Math.min(first, y)
      last = y
    }
    return last < 0 ? null : {
      image: canvas.toDataURL(), width: canvas.width, height: canvas.height,
      heightPx: last - first + 1, feetY: last + 1
    }
  } finally { image.close() }
}

export function usePathPose(gameId: string, character: string) {
  const [loaded, setLoaded] = useState<{ key: string; pose: Awaited<ReturnType<typeof measurePose>> }>()
  const key = gameId + ':' + character
  useEffect(() => {
    if (!character) return
    let active = true
    void window.wb.getCharacter(gameId, character).then(async (view) => {
      const motion = view?.motions.find(({ name }) => name === 'idle') ?? view?.motions[0]
      const pose = motion ? await measurePose(motion.sheet) : null
      if (active) setLoaded({ key, pose })
    }).catch(() => { if (active) setLoaded({ key, pose: null }) })
    return () => { active = false }
  }, [gameId, character, key])
  return loaded?.key === key ? loaded.pose : null
}

export function PathPlacementFields({ path, placement, measuredHeightPx, waitingForHeight, blankHeightHelp, onChange }: {
  path: PathRevision; placement: PathPlacement; measuredHeightPx?: number; waitingForHeight: boolean
  blankHeightHelp?: string
  onChange: (placement: PathPlacement) => void
}) {
  const targetHeightPx = placement.targetHeightPx ?? measuredHeightPx
  const heightHelpId = useId()
  const heightHelp = targetHeightPx === undefined ? blankHeightHelp : undefined
  return <>
    <div className="path-fields">
      <label>대상 키 (px)<input type="number" min="1" max="4096" value={targetHeightPx ?? ''} aria-describedby={heightHelp ? heightHelpId : undefined} onChange={(e) =>
        onChange({ ...placement, targetHeightPx: e.target.value ? Number(e.target.value) : undefined })} /></label>
      <label>추가 배율<input type="number" min="0.01" max="16" step="0.01" value={placement.scale} onChange={(e) =>
        onChange({ ...placement, scale: Number(e.target.value) })} /></label>
      <label>위치 x (px)<input type="number" min="-4096" max="4096" step="any" value={placement.offsetX} onChange={(e) =>
        onChange({ ...placement, offsetX: Number(e.target.value) })} /></label>
      <label>위치 y (px)<input type="number" min="-4096" max="4096" step="any" value={placement.offsetY} onChange={(e) =>
        onChange({ ...placement, offsetY: Number(e.target.value) })} /></label>
    </div>
    {heightHelp && <p className="caption" id={heightHelpId}>{heightHelp}</p>}
    {waitingForHeight
      ? <p className="caption" role="status">대상 키를 읽을 때까지 기다리거나 직접 입력하세요.</p>
      : <p className="caption">원본 키 {path.backdrop.heightPx ? path.backdrop.heightPx + 'px' : '없음'} · 적용 배율 {pathScale(path, { ...placement, targetHeightPx }).toFixed(2)}배</p>}
  </>
}

function SlashPreview({ plan, pose, left }: {
  plan: PathEffectPlan; pose: Awaited<ReturnType<typeof measurePose>>; left: boolean
}) {
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { sheet, frames } = plan
  const selected = frames[Math.min(frame, frames.length - 1)]
  const x = left ? sheet.anchor.x - sheet.frameWidth : -sheet.anchor.x
  const y = -sheet.anchor.y
  const poseLeft = pose ? -Math.round(pose.width / 2) : 0
  const minX = Math.min(x, left && pose ? -pose.width - poseLeft : poseLeft, -8) - 4
  const minY = Math.min(y, -(pose?.feetY ?? 0), -8) - 4
  const maxX = Math.max(x + sheet.frameWidth, !left && pose ? pose.width + poseLeft : -poseLeft, 8) + 4
  const maxY = Math.max(y + sheet.frameHeight, pose ? pose.height - pose.feetY : 0, 8) + 4

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    ctx?.putImageData(new ImageData(pathEffectPixels(plan, frame, left), sheet.frameWidth, sheet.frameHeight), 0, 0)
  }, [plan, frame, left, sheet])
  useEffect(() => {
    if (!playing) return
    const next = window.setTimeout(() => {
      if (frame + 1 === frames.length) { setPlaying(false); return }
      setFrame(frame + 1)
    }, selected.duration)
    return () => window.clearTimeout(next)
  }, [frame, frames.length, playing, selected.duration])

  return <section aria-label="칼 베기 시트 미리보기" className="path-slash-preview">
    <div className="path-canvas-wrap">
      <svg className="path-slash" viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} role="img" aria-label="발 기준 칼 베기">
        <path d={`M ${minX} 0 H ${maxX} M 0 ${minY} V ${maxY}`} className="path-baseline" />
        {pose && <image href={pose.image} x={poseLeft} y={-pose.feetY} width={pose.width} height={pose.height}
          transform={left ? 'scale(-1 1)' : undefined} />}
        <foreignObject x={x} y={y} width={sheet.frameWidth} height={sheet.frameHeight}>
          <canvas ref={canvas} width={sheet.frameWidth} height={sheet.frameHeight} />
        </foreignObject>
      </svg>
    </div>
    <div className="path-actions">
      <Button onClick={() => { if (!playing) setFrame(0); setPlaying(!playing) }}>{playing ? '시트 멈춤' : '칼 베기 재생'}</Button>
      <label>시트 프레임<input type="range" min="0" max={frames.length - 1} value={frame} onChange={(e) => {
        setPlaying(false); setFrame(Number(e.target.value))
      }} /></label>
      <output>{frame + 1}/{frames.length}장 · 경로 {selected.tMs}ms</output>
    </div>
  </section>
}

export type PathEditorInitial = PathRef & { startFrame?: number }

export function WeaponTipButton({ gameId, characters, skill, disabled, className, onOpen }: {
  gameId: string; characters: CharacterRow[]; skill?: { character: string; motion: string }; disabled?: boolean
  className?: string; onOpen: (path: PathEditorInitial) => void
}) {
  const { view, problem: viewProblem } = usePathGameView(gameId)
  const [equipment, setEquipment] = useState<{ gameId: string; held: Equipment['held']; items: WeaponItem[] }>()
  const [character, setCharacter] = useState('')
  const [actor, setActor] = useState<{ name: string; view: CharacterView | null }>()
  const [motion, setMotion] = useState('')
  const [picking, setPicking] = useState(false)
  const [working, setWorking] = useState(false)
  const [problem, setProblem] = useState('')
  const choices = equipment?.gameId === gameId ? characters.flatMap((row) => {
    if ((skill && row.name !== skill.character) || !Object.hasOwn(equipment.held, row.name)) return []
    const item = equipment.items.find(({ name }) => name === equipment.held[row.name])
    return item ? [{ character: row, item }] : []
  }) : []
  const selected = choices.find((choice) => choice.character.name === character)
  const motions = actor?.name === character ? actor.view?.motions.filter(({ hand }) => hand && hand.frames.filter(Boolean).length >= 2) ?? [] : []
  const motionName = motions.some(({ name }) => name === motion) ? motion : motions[0]?.name

  useEffect(() => {
    let active = true
    let request = 0
    async function read() {
      const current = ++request
      try {
        const [{ held }, items] = await Promise.all([window.wb.equipment(gameId), window.wb.weaponItems(gameId)])
        if (active && current === request) setEquipment({ gameId, held, items })
      } catch {
        if (active && current === request) setEquipment(undefined)
      }
    }
    void read()
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && (event.scope === 'assets' || event.scope === 'settings')) void read()
    })
    window.addEventListener('focus', read)
    return () => {
      active = false
      off()
      window.removeEventListener('focus', read)
    }
  }, [gameId])

  useEffect(() => {
    if (!picking || !character) return
    let active = true
    void window.wb.getCharacter(gameId, character).then((view) => {
      if (active) setActor({ name: character, view })
    }).catch((error) => {
      if (active) { setActor({ name: character, view: null }); setProblem(errorText(error)) }
    })
    return () => { active = false }
  }, [gameId, picking, character])

  async function create(actor: CharacterView | null, motionName: string, item: WeaponItem) {
    if (view !== 'side') throw new Error(viewProblem || PATH_VIEW_NOTICE)
    const motion = actor?.motions.find(({ name }) => name === motionName)
    if (!actor || !motion?.hand) throw new Error('이 동작에 무기를 붙일 손 정보가 없습니다.')
    const { sheet } = motion
    const durations = motionDurations({ ...motion, frameCount: sheet.frameCount })
    const track = weaponTipTrack(motion.hand, item.poseSet, sheet, durations)
    if (track.length < 2 || track.every(({ x, y }) => x === track[0].x && y === track[0].y))
      throw new Error('무기 끝이 서로 다른 두 위치를 지나야 경로를 만들 수 있습니다.')
    // The path format starts at zero. Keep the timing between visible weapon poses.
    const offset = track[0].tMs
    const points = track.map((point) => ({ ...point, tMs: point.tMs - offset }))
    const startFrame = offset > 0 ? motion.hand.frames.findIndex(Boolean) + 1 : undefined
    const meaning = startFrame === undefined ? PATH_EXAMPLES.weaponTip.meaning
      : `${PATH_EXAMPLES.weaponTip.meaning}. 끝 길은 ${startFrame}번 프레임부터입니다.`
    const pose = actor.motions.find(({ name }) => name === 'idle') ?? actor.motions[0]
    const heightPx = (await measurePose(pose.sheet))?.heightPx
    const name = [...`${item.displayName ?? item.name} ${motion.name}`].slice(0, 38).join('').trimEnd() + ' 끝'
    const halfWidth = Math.max(...points.map(({ x }) => Math.abs(x)))
    const neededHeight = Math.max(...points.map(({ y }) => y < 0 ? (-y + 4) / 0.75 : (y + 4) / 0.25))
    const width = Math.min(4096, Math.max(NO_BACKDROP.width, sheet.frameWidth * 2, Math.ceil(halfWidth * 2 + 8)))
    const height = Math.min(4096, Math.max(NO_BACKDROP.height, sheet.frameHeight * 2, Math.ceil(neededHeight)))
    const result = await window.wb.savePath(gameId, null, { kind: 'timed', name, view, points, preset: 'weaponTip',
      meaning, anchor: 'actorFeet', backdrop: { width, height, characterId: actor.name, heightPx } })
    if (!result.ok) throw new Error(result.message)
    setPicking(false)
    onOpen({ id: result.value.path.id, revision: result.value.path.revision, startFrame })
  }

  async function run(action: () => Promise<void>) {
    setProblem('')
    setWorking(true)
    try { await action() }
    catch (error) { setProblem(errorText(error)) }
    finally { setWorking(false) }
  }

  async function start() {
    if (view !== 'side') throw new Error(viewProblem || PATH_VIEW_NOTICE)
    const choice = choices[0]
    if (!choice) return
    if (skill) {
      await create(await window.wb.getCharacter(gameId, skill.character), skill.motion, choice.item)
      return
    }
    setCharacter(choice.character.name)
    setActor(undefined)
    setMotion('')
    setPicking(true)
  }

  if (!choices.length) return null
  const controls = <>
    <Button disabled={disabled || working || picking} onClick={() => void run(start)}>무기 끝 길로 칼 베기</Button>
    {!picking && problem && <p className="caption" role="status">{problem}</p>}
    {picking && <FloatingPanel id="weapon-tip-source" title="무기 끝 길로 칼 베기" onClose={() => { if (!working) setPicking(false) }}
      size={{ width: 420, height: 300 }}>
      <div className="path-fields">
        <label>캐릭터<select value={character} disabled={working} onChange={(e) => {
          setCharacter(e.target.value); setMotion(''); setProblem('')
        }}>{choices.map(({ character, item }) =>
          <option key={character.name} value={character.name}>{character.displayName ?? character.name} · {item.displayName ?? item.name}</option>)}</select></label>
        <label>동작<select value={motionName ?? ''} disabled={working || !motions.length} onChange={(e) => setMotion(e.target.value)}>
          {!motions.length && <option value="">{actor?.name === character ? '무기를 든 프레임이 두 개 이상인 동작 없음' : '불러오는 중…'}</option>}
          {motions.map(({ name }) => <option key={name}>{name}</option>)}
        </select></label>
      </div>
      {problem && <p className="caption" role="status">{problem}</p>}
      <Button disabled={working || !actor || !motionName || !selected} onClick={() => {
        if (actor && motionName && selected) void run(() => create(actor.view, motionName, selected.item))
      }}>경로 만들기</Button>
    </FloatingPanel>}
  </>
  return className ? <div className={className}>{controls}</div> : controls
}

export function PathEditor({ gameId, characters, initialCharacter, initialAnchor, initialPath, onExported, onClose }: {
  gameId: string; characters: CharacterRow[]; initialCharacter: string; initialAnchor?: PathAnchor; initialPath?: PathEditorInitial
  onExported: (id: string) => void; onClose: () => void
}) {
  const { listing, problem: listingProblem } = usePathListing(gameId)
  const { view, problem: viewProblem } = usePathGameView(gameId)
  const [source, setSource] = useState<PathSnapshot | null>(null)
  const [latestRevision, setLatestRevision] = useState(0)
  const [name, setName] = useState('')
  const [meaning, setMeaning] = useState('')
  const [preset, setPreset] = useState<PathPreset>()
  const [character, setCharacter] = useState(initialCharacter)
  const [height, setHeight] = useState<number | null>()
  const [chosenAnchor, setChosenAnchor] = useState<PathAnchor>()
  const [points, setPoints] = useState<TimedPoint[]>([])
  const [length, setLength] = useState(DEFAULT_DURATION)
  const [inProgress, setInProgress] = useState<TimedPoint[]>([])
  const [working, setWorking] = useState(!!initialPath)
  // A string selects a revision ('' opens a new draft), while null closes the panel.
  const [pending, setPending] = useState<string | null>()
  const confirm = useRef<HTMLDialogElement>(null)
  const [exported, setExported] = useState<string>()
  const [notice, setNotice] = useState('')
  const [targetCharacter, setTargetCharacter] = useState<string>()
  const [placement, setPlacement] = useState(DEFAULT_PATH_PLACEMENT)
  const [left, setLeft] = useState(false)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const stroke = useRef<{ id: number; start: number; heldAt: number; samples: TimedPoint[] } | null>(null)
  const drawing = inProgress.length > 0
  useEffect(() => {
    if (!drawing) return
    let frame: number
    function trackHold(now: number) {
      const current = stroke.current
      if (!current) return
      // A stationary pointer sends no move event, so record where the wait ended.
      const last = current.samples.at(-1)!
      const elapsed = Math.min(PATH_MAX_MS, Math.floor(now - current.start))
      if (elapsed - last.tMs >= 32) current.heldAt = elapsed
      frame = requestAnimationFrame(trackHold)
    }
    frame = requestAnimationFrame(trackHold)
    return () => cancelAnimationFrame(frame)
  }, [drawing])
  const line = useRef<SVGGElement>(null)
  const pose = usePathPose(gameId, character)
  const targetPose = usePathPose(gameId, targetCharacter ?? '')
  const anchor = chosenAnchor ?? initialAnchor ?? (character ? 'actorFeet' : 'canvasCenter')
  const backdrop = source?.path.backdrop.characterId === (character || undefined) && source
    ? source.path.backdrop : { width: Math.max(NO_BACKDROP.width, (pose?.width ?? 0) * 2), height: Math.max(NO_BACKDROP.height, (pose?.height ?? 0) * 2) }
  const { width, height: canvasHeight } = backdrop
  const originY = anchor === 'actorFeet' ? Math.round(canvasHeight * 0.75) : Math.round(canvasHeight / 2)
  const durationMs = Number(length)
  const validDuration = Number.isInteger(durationMs) && durationMs >= 1 && durationMs <= PATH_MAX_MS
  // A clock that folds the line into one point keeps the line as drawn; the clock's note says how long it must be.
  const foldedAt = useMemo(() => validDuration ? retimeFolds(points, durationMs) : null, [durationMs, points, validDuration])
  const timedPoints = useMemo(() => validDuration && foldedAt === null ? retimePath(points, durationMs) : points, [durationMs, points, validDuration, foldedAt])
  const duration = validDuration ? timedPoints.at(-1)?.tMs ?? 0 : 0
  const ref = source ? pathOption(source.path) : ''
  const savedBackdrop = source?.path.backdrop
  const sameBackdrop = savedBackdrop && savedBackdrop.characterId === (character || undefined)
  const baseHeight = height === null ? undefined : height ?? (sameBackdrop ? savedBackdrop.heightPx : pose?.heightPx)
  const measuredHeightPx = targetCharacter === undefined ? baseHeight : targetPose?.heightPx
  const targetHeightPx = placement.targetHeightPx ?? measuredHeightPx
  const waitingForHeight = targetCharacter !== undefined && targetHeightPx === undefined
  const previewPlacement = useMemo(() => ({ ...placement, targetHeightPx }), [placement, targetHeightPx])
  const draft: PathDraft = {
    kind: 'timed', view: source?.path.view ?? view ?? 'side', name: name.trim(), meaning: normalizeMeaning(meaning), preset, anchor, points: timedPoints,
    backdrop: { width, height: canvasHeight, characterId: character || undefined, heightPx: baseHeight }
  }
  const savedPath = source?.path
  const revision = {
    ...draft, version: 1, id: savedPath?.id ?? 'draft', revision: savedPath?.revision ?? 1,
    createdAt: savedPath?.createdAt ?? '2026-12-02T00:00:00.000Z'
  }
  const parsed = validDuration ? parsePath(revision)
    : { ok: false as const, message: '전체 길이를 1–10,000ms 사이의 정수로 적어 주세요.' }
  const compatible = view !== null && pathApplies(view, draft)
  const positioned = parsePlacement(previewPlacement)
  // Omit optional properties in the same way as the revision file.
  const dirty = savedPath?.kind === 'timed'
    ? !validDuration || canonical(JSON.parse(JSON.stringify(revision))) !== canonical(JSON.parse(JSON.stringify(savedPath)))
    : !!(name || meaning || points.length || preset || height !== undefined || length !== DEFAULT_DURATION ||
      character !== (savedPath?.backdrop.characterId ?? (savedPath ? '' : initialCharacter)) ||
      anchor !== (savedPath?.anchor ?? initialAnchor ?? (initialCharacter ? 'actorFeet' : 'canvasCenter')))
  const savedDraft = parsed.ok && savedPath?.kind === 'timed' && !dirty
  const canSave = !working && compatible && !drawing && parsed.ok && dirty && foldedAt === null
  const slash = useMemo(() => savedPath && compatible && !waitingForHeight
    ? planPathEffect(savedPath, previewPlacement) : null, [savedPath, compatible, waitingForHeight, previewPlacement])

  useEffect(() => {
    if (pending !== undefined && !confirm.current?.open) confirm.current?.showModal()
  }, [pending])

  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    let frame: number
    const tick = (now: number) => {
      const next = Math.min(duration, now - start)
      setTime(next)
      if (next < duration) frame = requestAnimationFrame(tick)
      else setPlaying(false)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [duration, playing])

  const installRevision = useCallback((snapshot: PathSnapshot | null, latest: number, fallbackCharacter = '') => {
    const path = snapshot?.path
    setSource(snapshot)
    setLatestRevision(latest)
    setName(path?.name ?? '')
    setMeaning(path?.meaning ?? '')
    setPreset(path?.preset)
    setChosenAnchor(path?.anchor)
    setCharacter(path?.backdrop.characterId ?? (path ? '' : fallbackCharacter))
    setHeight(undefined)
    setPoints(path?.kind === 'timed' ? path.points : [])
    setLength(path?.kind === 'timed' ? String(path.points.at(-1)!.tMs) : DEFAULT_DURATION)
    setTargetCharacter(undefined)
    setPlacement(DEFAULT_PATH_PLACEMENT)
    setTime(0)
    setPlaying(false)
  }, [])

  const initialId = initialPath?.id
  const initialRevision = initialPath?.revision
  useEffect(() => {
    if (initialId === undefined || initialRevision === undefined) return
    let active = true
    setWorking(true)
    void window.wb.getPath(gameId, { id: initialId, revision: initialRevision }).then((result) => {
      if (!active) return
      if (result.ok) installRevision(result.value, initialRevision)
      else setNotice(result.message)
    }).catch((error) => {
      if (active) setNotice(errorText(error))
    }).finally(() => {
      if (active) setWorking(false)
    })
    return () => { active = false }
  }, [gameId, initialId, initialRevision, installRevision])

  async function open(value: string) {
    setExported(undefined)
    setNotice('')
    if (!value) { installRevision(null, 0, initialCharacter); return }
    const [id, number] = value.split(':')
    const revision = Number(number)
    const latest = Math.max(revision, listing.revisions.find((item) => item.id === id)?.revision ?? 0,
      source?.path.id === id ? latestRevision : 0)
    setWorking(true)
    try {
      const result = await window.wb.getPath(gameId, { id, revision })
      if (result.ok) installRevision(result.value, latest)
      else setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setWorking(false) }
  }

  async function save(): Promise<boolean> {
    if (!canSave) return false
    setWorking(true)
    setNotice('')
    try {
      const result = await window.wb.savePath(gameId, source ? { id: source.path.id, revision: source.path.revision, latestRevision } : null, draft)
      if (!result.ok) { setNotice(result.message); return false }
      setSource(result.value)
      setLatestRevision(result.value.path.revision)
      setNotice(`${result.value.path.revision}판을 저장했습니다.`)
      return true
    } catch (error) {
      setNotice(errorText(error))
      return false
    } finally { setWorking(false) }
  }

  function leave(next: string | null) {
    setPending(undefined)
    if (next === null) onClose()
    else void open(next)
  }

  function requestLeave(next: string | null) {
    if (working || pending !== undefined) return
    if (!dirty && !drawing) { leave(next); return }
    setNotice('')
    setPending(next)
  }

  async function exportSheet() {
    if (!source || !savedDraft || !positioned.ok || !slash?.ok) return
    setWorking(true)
    setNotice('')
    setExported(undefined)
    try {
      const { id, revision } = source.path
      const result = await window.wb.exportPathEffect(gameId, { id, revision }, source.sha256, previewPlacement)
      if (result.ok) {
        setExported(result.id)
        setNotice('칼 베기 시트를 새 이펙트로 저장했습니다.')
      } else setNotice(result.message)
    } catch (error) { setNotice(errorText(error)) } finally { setWorking(false) }
  }

  function sample(pointer: PointerEvent<SVGSVGElement>, start: number): TimedPoint {
    const matrix = line.current?.getScreenCTM()?.inverse()
    const p = new DOMPoint(pointer.clientX, pointer.clientY).matrixTransform(matrix)
    return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, tMs: Math.max(0, Math.round(pointer.timeStamp - start)) }
  }

  function down(event: PointerEvent<SVGSVGElement>) {
    if (!compatible || working || stroke.current || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    stroke.current = { id: event.pointerId, start: event.timeStamp, heldAt: 0, samples: [sample(event, event.timeStamp)] }
    setInProgress(stroke.current.samples)
    setNotice('')
    setPlaying(false)
    setTime(0)
    setLeft(false)
  }

  function finishHold(current: NonNullable<typeof stroke.current>, next: TimedPoint) {
    const last = current.samples.at(-1)!
    if (last.tMs < current.heldAt && current.heldAt < next.tMs)
      current.samples.push({ ...last, tMs: current.heldAt })
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = stroke.current
    if (!current || current.id !== event.pointerId) return
    const next = sample(event, current.start)
    if (next.tMs > PATH_MAX_MS) return
    finishHold(current, next)
    const last = current.samples.at(-1)!
    if (next.tMs > last.tMs) current.samples.push(next)
    else if (next.tMs === last.tMs && last.tMs !== 0) current.samples[current.samples.length - 1] = next
    setInProgress([...current.samples])
  }

  function up(event: PointerEvent<SVGSVGElement>) {
    const current = stroke.current
    if (!current || current.id !== event.pointerId) return
    const next = sample(event, current.start)
    finishHold(current, next)
    const result = simplifyStroke([...current.samples, next])
    stroke.current = null
    setInProgress([])
    if (result.ok) setPoints(result.value)
    else setNotice(result.message)
  }

  const shownPoints = drawing ? inProgress : timedPoints
  // Show the stroke at its original size while drawing, then apply the preview transform.
  const transform = (p: { x: number; y: number }) => !drawing && !waitingForHeight && parsed.ok && positioned.ok
    ? placePathPoint(p, parsed.value, previewPlacement, left) : p
  const tip = duration > 0 && !drawing ? transform(pathPointAt(timedPoints, time)) : null
  const options = source && !listing.revisions.some((item) => pathOption(item) === ref)
    ? [source.path, ...listing.revisions] : listing.revisions
  const startFrame = source?.path.id === initialId && source?.path.revision === initialRevision ? initialPath?.startFrame : undefined
  return <FloatingPanel id="effect-path-editor" title="경로 그리기" onClose={() => requestLeave(null)}
    size={{ width: 690, height: Math.min(790, window.innerHeight - 80), y: 48 }}>
  <section className="path-editor" aria-label="경로 그리기">
    {startFrame !== undefined && <p className="caption" role="status">끝 길은 {startFrame}번 프레임부터입니다. 이펙트를 {startFrame}번 프레임에 붙이세요</p>}
    <div className="path-fields">
      <label>경로 판<select disabled={working} value={ref} onChange={(e) => requestLeave(e.target.value)}>
        <option value="">새 경로</option>
        {options.map((item) => <option key={pathOption(item)} value={pathOption(item)}>{item.name} · {item.revision}판</option>)}
      </select></label>
      <label>기준 캐릭터<select value={character} onChange={(e) => { setCharacter(e.target.value); setHeight(undefined) }}>
        <option value="">빈 캔버스</option>
        {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}
        {character && !characters.some((row) => row.name === character) && <option value={character}>{character} (그림 없음)</option>}
      </select></label>
      <label>원본 키 (px)<input type="number" min="1" max="4096" value={baseHeight ?? ''} onChange={(e) => setHeight(e.target.value ? Number(e.target.value) : null)} /></label>
      <label>기준점<select value={anchor} onChange={(e) => {
        const next = e.target.value as PathAnchor
        const dy = originY - Math.round(canvasHeight * (next === 'actorFeet' ? 0.75 : 0.5))
        setPoints((current) => current.map((p) => ({ ...p, y: p.y + dy })))
        setChosenAnchor(next)
      }}>
        <option value="actorFeet">{ANCHOR_LABEL.actorFeet}</option><option value="canvasCenter">{ANCHOR_LABEL.canvasCenter}</option>
      </select></label>
    </div>
    {!compatible && <div role="status" className="path-view-note">
      {view !== null && <strong>현재 게임 시점 · {PATH_VIEW_LABEL[view]}</strong>}
      <span>{viewProblem || (view === null ? '게임 시점을 확인하는 중입니다.' : PATH_VIEW_NOTICE)}</span>
    </div>}
    <div className="path-canvas-wrap">
      <svg className="path-canvas" aria-label="경로 캔버스" aria-disabled={!compatible} viewBox={`0 0 ${width} ${canvasHeight}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onLostPointerCapture={() => { stroke.current = null; setInProgress([]) }}>
        <g ref={line} transform={`translate(${Math.round(width / 2)} ${originY})`}>
          <path d={`M ${-width / 2} 0 H ${width / 2} M 0 ${-originY} V ${canvasHeight - originY}`} className="path-baseline" />
          {pose && <image href={pose.image} x={-Math.round(pose.width / 2)} y={anchor === 'actorFeet' ? -pose.feetY : -Math.round(pose.height / 2)} width={pose.width} height={pose.height}
            transform={left && !drawing ? 'scale(-1 1)' : undefined} />}
          <polyline points={shownPoints.map((p) => { const q = transform(p); return q.x + ',' + q.y }).join(' ')} className="path-stroke" />
          {tip && <circle cx={tip.x} cy={tip.y} r="2" className="path-tip" />}
        </g>
      </svg>
    </div>
    <div className="path-fields">
      <label>전체 길이(ms)<input type="number" min="1" max={PATH_MAX_MS} value={length} aria-invalid={!validDuration || foldedAt !== null}
        onChange={(e) => { setLength(e.target.value); setTime(0); setPlaying(false) }} /></label>
      {/* Both notes share one cell and the hidden one keeps its room, so a narrow window does not move the rows below. */}
      <span className="caption path-time-note" role="status">
        <span style={{ visibility: foldedAt === null ? 'visible' : 'hidden' }}>그린 속도 비율은 유지됩니다. 칼 베기는 250ms부터 맞춰 보세요.</span>
        <span style={{ visibility: foldedAt === null ? 'hidden' : 'visible' }}>{`시간이 짧아 경로가 한 점으로 모입니다. ${foldedAt ?? PATH_MAX_MS}ms 이상으로 늘리세요.`}</span>
      </span>
    </div>
    <div className="path-actions">
      <Button disabled={!duration} onClick={() => { setPoints(reversePath(points)); setTime(0); setPlaying(false) }}>그린 순서 뒤집기</Button>
      <Button disabled={!duration} onClick={() => setPlaying(!playing)}>{playing ? '멈춤' : '경로 재생'}</Button>
      <label><input type="checkbox" checked={left} onChange={(e) => setLeft(e.target.checked)} /> 왼쪽 보기</label>
      <label>경로 시각 (ms)<input type="range" min="0" max={duration || 1} value={Math.round(time)} disabled={!duration}
        onChange={(e) => { setPlaying(false); setTime(Number(e.target.value)) }} /> {Math.round(time)} / {duration}</label>
    </div>
    {parsed.ok && <><label>대상 캐릭터<select value={targetCharacter ?? ''} onChange={(e) => {
      setTargetCharacter(e.target.value || undefined)
      setPlacement((current) => ({ ...current, targetHeightPx: undefined }))
    }}>
      <option value="">원본 캐릭터 키</option>
      {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}
    </select></label>
    <PathPlacementFields path={parsed.value} placement={placement} measuredHeightPx={measuredHeightPx}
      waitingForHeight={waitingForHeight} onChange={setPlacement} /></>}
    <div className="path-fields">
      <label>경로 이름<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>이 선은 무엇을 나타내나요?<textarea value={meaning} onChange={(e) => setMeaning(e.target.value)} /></label>
    </div>
    <div className="path-actions" aria-label="선의 뜻 예시">
      <span>예</span>
      {(Object.entries(PATH_EXAMPLES) as [PathPreset, typeof PATH_EXAMPLES[PathPreset]][]).map(([id, example]) =>
        <Button key={id} onClick={() => {
          if (!normalizeMeaning(meaning)) {
            setMeaning(example.meaning)
            if (!chosenAnchor && !points.length) setChosenAnchor(example.anchor)
          }
          setPreset(id)
        }}>{example.meaning}</Button>)}
    </div>
    {preset && <div className="path-actions"><span className="caption">계산 규칙 · {PATH_EXAMPLES[preset].meaning} · 추천 기준점 {ANCHOR_LABEL[PATH_EXAMPLES[preset].anchor]}</span>
      <Button variant="text" onClick={() => setPreset(undefined)}>계산 규칙 없음</Button></div>}
    {source && source.path.revision < latestRevision && <p className="caption">옛 판을 바탕으로 새 판을 저장합니다.</p>}
    <Button variant="primary" disabled={!canSave} onClick={() => void save()}>경로 판 저장</Button>
    {(points.length > 0 || !validDuration) && !parsed.ok && <p className="caption">{parsed.message}</p>}
    {source && <div className="path-slash-preview">
      {savedDraft && positioned.ok && slash?.ok && <SlashPreview key={canonical([ref, previewPlacement])}
        plan={slash.value} pose={targetCharacter === undefined ? pose : targetPose} left={left} />}
      {!savedDraft && <p className="caption">바꾼 선이나 뜻을 판으로 저장하면 시트를 미리 볼 수 있습니다.</p>}
      {savedDraft && !positioned.ok && <p className="caption" role="status">{positioned.message}</p>}
      {savedDraft && positioned.ok && slash && !slash.ok && <p className="caption" role="status">{slash.message}</p>}
      <div className="path-actions">
        <Button disabled={working || drawing || !savedDraft || !positioned.ok || !slash?.ok} onClick={() => void exportSheet()}>칼 베기 시트 내보내기</Button>
        {exported && <Button disabled={dirty || drawing || working} onClick={() => onExported(exported)}>내보낸 이펙트 열기</Button>}
      </div>
    </div>}
    {notice && pending === undefined && <p role="status">{notice}</p>}
    {listingProblem && <p role="alert">{listingProblem}</p>}
    {listing.problems.map((item) => <p key={item} className="caption" role="alert">{item}</p>)}
  </section>
  {pending !== undefined && <dialog ref={confirm} className="path-unsaved" aria-label="저장하지 않은 경로"
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={(event) => { event.preventDefault(); if (!working) setPending(undefined) }}>
    <p>저장하지 않은 경로를 어떻게 할까요?</p>
    {notice && <p role="alert">{notice}</p>}
    {!working && !compatible && <p className="caption">{viewProblem || PATH_VIEW_NOTICE}</p>}
    {!working && !parsed.ok && <p className="caption">{parsed.message}</p>}
    <div className="path-actions">
      <Button disabled={working} onClick={() => setPending(undefined)}>계속 편집</Button>
      <Button disabled={working} onClick={() => leave(pending)}>버리기</Button>
      <Button variant="primary" disabled={!canSave} onClick={async () => { if (await save()) leave(pending) }}>저장</Button>
    </div>
  </dialog>}
  </FloatingPanel>
}
