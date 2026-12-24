// 게임 검사: everything the app already knows to be off in this game, as pictures, the most urgent first. It repairs
// nothing: a card opens the screen where the user does.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CHECK_GROUPS, isKept, type CheckFinding, type CheckPicture, type CheckPlace } from '../../shared/gameCheck'
import type { Point } from '../../shared/maker/projection'
import type { MotionView, SpriteSheet } from '../../shared/types'
import { EffectThumb } from '../assets/play/EffectThumb'
import { RoomPicture } from '../assets/home/GameMapScreen'
import { FrameCanvas, readPixels, useSheetBitmap } from '../assets/sprite'
import { errorText } from '../input'
import { Button, ScreenHeader, Spinner, useScreenHelp, type ScreenHelp } from '../ui'
import { useSessionSlot } from '../wb/SessionMemoryContext'
import { SizeRow } from './SizeRow'
import { useGameCheck, type GameChecked } from './useGameCheck'
import './check.css'

const HELP: ScreenHelp = { topic: 'gym', items: [
  '카드를 누르면 고칠 화면이 그 자리로 열립니다. 여기서 저절로 고치는 것은 없습니다.',
  '팔레트에 없는 색은 밝게, 나머지는 어둡게 보입니다. 카드에 마우스를 올리면 원래 그림이 보입니다.',
  '「그대로 둠」을 누르면 아래로 접힙니다. 그 뒤에 내용이 달라지면 다시 나옵니다. ⌘Z로 되돌립니다.',
  '게임 코드에서만 고친 것은 저절로 다시 보지 않습니다. 「다시 검사」를 누르세요.'
] }
const BOX: Point = [232, 168]
const WIDE: Point = [488, 292]

/** Whole steps up to six when enlarging. */
function fitBox({ frameWidth, frameHeight }: SpriteSheet, [width, height]: Point): number {
  const fit = Math.min(width / frameWidth, height / frameHeight)
  return fit < 1 ? fit : Math.min(6, Math.floor(fit))
}

/** The least a stray pixel is enlarged: a bigger picture shows its part with the most of them. */
const STRAY_SCALE = 3

/** One frame as it is, and with all but the `off` colours dark. */
function strayColors(bitmap: ImageBitmap, sheet: SpriteSheet, frame: number, off: string[], box: Point) {
  const data = readPixels(bitmap)
  if (!data) return null
  const bright = new Set(off.map((hex) => parseInt(hex.slice(1), 16)))
  const [width, height] = [Math.min(sheet.frameWidth, Math.floor(box[0] / STRAY_SCALE)), Math.min(sheet.frameHeight, Math.floor(box[1] / STRAY_SCALE))]
  const found: Point[] = []
  const dark = new Uint8ClampedArray(data)
  for (let y = 0; y < sheet.frameHeight; y++) for (let x = 0; x < sheet.frameWidth; x++) {
    const i = (y * bitmap.width + frame * sheet.frameWidth + x) * 4
    if (!data[i + 3]) continue
    if (bright.has(data[i] << 16 | data[i + 1] << 8 | data[i + 2])) { found.push([x, y]); continue }
    dark.fill((data[i] + data[i + 1] + data[i + 2]) / 12, i, i + 3)
  }
  let best: Point = [0, 0], most = -1
  for (let y = 0; y <= sheet.frameHeight - height; y += 8) for (let x = 0; x <= sheet.frameWidth - width; x += 8) {
    const count = found.filter(([a, b]) => a >= x && a < x + width && b >= y && b < y + height).length
    if (count > most) [best, most] = [[x, y], count]
  }
  const part = (pixels: Uint8ClampedArray): HTMLCanvasElement => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), bitmap.width, bitmap.height), -frame * sheet.frameWidth - best[0], -best[1])
    return canvas
  }
  return { sheet: { ...sheet, sheetWidth: width, sheetHeight: height, frameWidth: width, frameHeight: height, frameCount: 1 }, plain: part(data), dimmed: part(dark) }
}

/** One frame, with only `off` colours left bright; `play` runs the motion. */
function AssetPicture({ motion, frame, off, play, box }: { motion: MotionView; frame: number; off?: string[]; play?: true; box: Point }) {
  const { sheet, durations, fps } = motion
  const bitmap = useSheetBitmap(sheet.image)
  const [stray, setStray] = useState<{ sheet: SpriteSheet; plain: HTMLCanvasElement; dimmed: HTMLCanvasElement } | null>(null)
  const [cut, setCut] = useState(frame)
  const colors = off?.join()
  useEffect(() => setStray(bitmap && colors ? strayColors(bitmap, sheet, frame, colors.split(','), box) : null), [bitmap, sheet, frame, colors, box])
  useEffect(() => {
    if (!play || sheet.frameCount < 2) return
    const timer = setTimeout(() => setCut((now) => (now + 1) % sheet.frameCount), durations?.[cut] ?? 1000 / fps)
    return () => clearTimeout(timer)
  }, [play, cut, sheet.frameCount, durations, fps])
  if (stray) return <span className="gc-frames">
    <FrameCanvas bitmap={stray.plain} sheet={stray.sheet} frame={0} scale={fitBox(stray.sheet, box)} />
    <span className="gc-dimmed"><FrameCanvas bitmap={stray.dimmed} sheet={stray.sheet} frame={0} scale={fitBox(stray.sheet, box)} /></span>
  </span>
  return <span className="gc-frames"><FrameCanvas bitmap={bitmap} sheet={sheet} frame={cut} scale={fitBox(sheet, box)} /></span>
}

function Picture({ gameId, picture, checked, box }: { gameId: string; picture: CheckPicture | null; checked: GameChecked; box: Point }) {
  if (picture?.kind === 'asset') {
    const motion = checked.motions.get(picture.name)?.find(({ name }) => name === picture.motion)
    return motion ? <AssetPicture motion={motion} frame={picture.frame} off={picture.off} play={picture.play} box={box} /> : null
  }
  if (picture?.kind === 'effect') {
    const entry = checked.effects.find(({ id }) => id === picture.id)
    return entry?.effect ? <EffectThumb effect={entry.effect} sheet={entry.sheetImage} layerImages={entry.layerImages} size={box[1]} animate transparent /> : null
  }
  if (picture?.kind !== 'room') return null
  const room = checked.facts.map?.rooms.find(({ name }) => name === picture.room)
  if (!room) return null
  const [width, height] = room.size
  const scale = Math.min(box[0] / width, box[1] / height)
  return <span className="gc-room" style={{ width: width * scale, height: height * scale, background: room.backdrop ?? checked.facts.map?.clearColor }}>
    <RoomPicture gameId={gameId} room={room} />
    {picture.spots?.map(([x, y]) => <i key={`${x},${y}`} className="gc-spot" data-many={picture.spots!.length > 1 || undefined} style={{ left: `${x / width * 100}%`, top: `${y / height * 100}%` }} />)}
  </span>
}

function FindingCard({ gameId, finding, checked, kept, onOpen, onKeep }: {
  gameId: string; finding: CheckFinding; checked: GameChecked; kept?: true; onOpen: () => void; onKeep: () => void
}) {
  const { title, says, picture, rooms } = finding
  const wide = picture?.kind === 'room' || (picture?.kind === 'asset' && checked.facts.assets.find(({ name }) => name === picture.name)?.kind === 'map')
  return <article className="gc-card" data-wide={wide || undefined} data-check={finding.id}>
    <button type="button" className="gc-open" onClick={onOpen}>
      <span className="gc-picture"><Picture gameId={gameId} picture={picture} checked={checked} box={wide ? WIDE : BOX} /></span>
      <b>{title}</b>
      <span>{says}</span>
      {rooms && <span className="caption">이 색이 보이는 방 {rooms.length}개{rooms.length < 4 ? `: ${rooms.join(', ')}` : ''}</span>}
      {picture?.kind === 'asset' && picture.off && <span className="gc-colors" aria-hidden="true">{picture.off.slice(0, 16).map((hex) => <i key={hex} style={{ background: hex }} />)}</span>}
    </button>
    <Button variant="text" className="gc-keep" aria-label={`${title} ${kept ? '다시 알리기' : '그대로 둠'}`} onClick={onKeep}>{kept ? '다시 알리기' : '그대로 둠'}</Button>
  </article>
}

export function GameCheck({ gameId, onOpen }: { gameId: string; onOpen: (place: CheckPlace) => void }) {
  useScreenHelp(HELP)
  const { checked, findings, progress, again } = useGameCheck(gameId)
  const [kept, setKept] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const saved = checked?.base?.kept
  useEffect(() => { if (saved) setKept(saved) }, [saved])
  // Opening a card leaves this screen, so what ⌘Z takes back is kept for the way back.
  const undos = useSessionSlot(`game-check-undo:${gameId}`, (): { id: string; before: string | null }[] => [])
  const keep = async (id: string, mark: string | null, undone = false): Promise<void> => {
    const before = Object.hasOwn(kept, id) ? kept[id] : null
    try {
      await window.wb.setGameCheckKept(gameId, id, mark)
      if (!undone) undos.push({ id, before })
      const { [id]: _, ...others } = kept
      const next = mark === null ? others : { ...others, [id]: mark }
      setKept(next)
      // The look kept for coming back carries it too.
      if (checked?.base) checked.base.kept = next
      setProblem(null)
    } catch (error) { setProblem(errorText(error)) }
  }
  const undo = useRef<() => void>(() => undefined)
  undo.current = () => {
    const last = undos.pop()
    if (last) void keep(last.id, last.before, true)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code !== 'KeyZ' || !event.metaKey || event.shiftKey || event.repeat) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, dialog, [role="dialog"]')) return
      event.preventDefault()
      undo.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const scrolls = useSessionSlot('game-check-scroll', () => new Map<string, number>())
  const page = useRef<HTMLDivElement>(null)
  const ready = checked !== null
  useLayoutEffect(() => { if (page.current && ready) page.current.scrollTop = scrolls.get(gameId) ?? 0 }, [ready, gameId, scrolls])

  const open = findings.filter((finding) => !isKept(kept, finding))
  const put = findings.filter((finding) => isKept(kept, finding))
  const hero = useMemo(() => {
    if (!checked) return undefined
    const { map, unused } = checked.facts
    const placed = map?.rooms.flatMap(({ layout }) => layout?.heroes ?? [])[0]?.asset
    const away = new Set(unused.map(({ id }) => id))
    return placed ?? checked.base?.standing.find(({ name, role }) => role === 'player' && !away.has(name))?.name
  }, [checked])
  const reading = progress && (progress.total ? `${progress.done}/${progress.total} 보는 중` : '보는 중')
  const card = (finding: CheckFinding, isPut?: true) => <FindingCard key={finding.id} gameId={gameId} finding={finding} checked={checked!} kept={isPut}
    onOpen={() => onOpen(finding.open)} onKeep={() => void keep(finding.id, isPut ? null : finding.mark)} />
  return <div className="review-screen" role="region" aria-label="게임 검사">
    <ScreenHeader title="게임 전체" status={{ word: checked && (open.length || !progress) ? open.length ? `고칠 것 ${open.length}` : '고칠 것 없음' : '게임을 보는 중',
      rest: progress ? <><Spinner /> {reading}</> : put.length ? `그대로 둔 것 ${put.length}` : undefined, live: !progress }}
      actions={<Button disabled={progress !== null} onClick={() => void again()}>다시 검사</Button>} />
    <div ref={page} className="gc-page" onScroll={(event) => scrolls.set(gameId, event.currentTarget.scrollTop)}>
      {problem && <p role="alert" className="sk-problem">{problem}</p>}
      {checked?.problems.map((text) => <p key={text} role="alert" className="sk-problem">{text}</p>)}
      {checked?.base && <SizeRow base={checked.base} hero={hero} marked={new Set(open.filter(({ id }) => /^(?:size|scale):/.test(id)).map(({ id }) => id.slice(id.indexOf(':') + 1)))} onOpen={(name) => onOpen({ view: 'asset', name })} />}
      {CHECK_GROUPS.map(({ id, label }) => {
        const cards = open.filter(({ group }) => group === id)
        return cards.length > 0 && <section key={id} className="gc-group" data-group={id} aria-label={label}>
          <h2>{label} <span>{cards.length}</span></h2>
          <div className="gc-cards">{cards.map((finding) => card(finding))}</div>
        </section>
      })}
      {checked && !progress && !open.length && <p className="gc-clear">지금 고칠 것이 없습니다.</p>}
      {put.length > 0 && <details className="gc-group gc-put"><summary>그대로 둔 것 {put.length}</summary><div className="gc-cards">{put.map((finding) => card(finding, true))}</div></details>}
    </div>
  </div>
}
