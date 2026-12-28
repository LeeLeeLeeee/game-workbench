import { Bubble, bubblePlace, talkPlace, type Speaker } from './home/screenViews'
import type { GameScreen } from '../../shared/gameScreen'
import { ScreenLook, UiPiece, useGameFonts, useUiChoices } from './home/screenLook'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { PortraitInfo, SpriteSheet } from '../../shared/contracts/assets'
import './portrait.css'

export interface Expression { name: string; sheet: SpriteSheet; hold?: number; durations?: number[] }
export const calm = '기준그림'
export const faceName = (name: string) => name === calm ? '평온' : name

function Picture({ motion, frame, crop, flip = false, scale = 1 }: {
  motion: Expression; frame: number; crop?: PortraitInfo['face']; flip?: boolean; scale?: number
}) {
  const s = motion.sheet
  const [x, y, w, h] = crop ?? [0, 0, s.frameWidth, s.frameHeight]
  return <span className="pt-picture" style={{ imageRendering: s.display === 'smooth' ? 'auto' : undefined, width: w * scale, height: h * scale, transform: flip ? 'scaleX(-1)' : undefined,
    backgroundImage: 'url(' + s.image + ')', backgroundPosition: (-frame * s.frameWidth - x) * scale + 'px ' + -y * scale + 'px',
    backgroundSize: s.sheetWidth * scale + 'px ' + s.sheetHeight * scale + 'px' }} />
}

export function FaceThumb({ motion, info, size }: { motion: Expression; info?: PortraitInfo; size: number }) {
  const scale = Math.min(size / (info?.face[3] ?? motion.sheet.frameHeight), size * 1.65 / (info?.face[2] ?? motion.sheet.frameWidth))
  return <Picture motion={motion} frame={motion.hold ?? motion.sheet.frameCount - 1} crop={info?.face} scale={scale} />
}

export function Expressions({ motions, info, selected, choose, compact, disabled }: {
  motions: Expression[]; info?: PortraitInfo; selected: string; choose: (name: string) => void; compact?: boolean; disabled?: boolean
}) {
  const [page, setPage] = useState(0)
  useLayoutEffect(() => { setPage(Math.max(0, Math.floor(motions.findIndex(m => m.name === selected) / 8))) }, [selected, motions])
  return <div className={'pt-expressions' + (compact ? ' pt-compact' : '')} role="group" aria-label="표정">
    {motions.slice(page * 8, page * 8 + 8).map(m => <button type="button" key={m.name} disabled={disabled} aria-pressed={selected === m.name} onClick={() => choose(m.name)}>
      <FaceThumb motion={m} info={info} size={compact ? 31 : 56} /><b>{faceName(m.name)}</b></button>)}
    {motions.length > 8 && <div className="pt-pages"><button disabled={!page} aria-label="앞 표정" onClick={() => setPage(page - 1)}>‹</button>
      {page + 1} / {Math.ceil(motions.length / 8)}
      <button disabled={(page + 1) * 8 >= motions.length} aria-label="다음 표정" onClick={() => setPage(page + 1)}>›</button></div>}
  </div>
}

function TalkPage({ lines, limit, next, bubble }: { bubble?: (page: number, more: boolean, text: ReactNode) => ReactNode; lines: string[]; limit: number; next: () => void }) {
  const [page, turn] = useState(0)
  const count = Math.ceil(lines.length / limit)
  const shown = lines.slice(page * limit, (page + 1) * limit).join('\n')
  useEffect(() => {
    const advance = () => page + 1 < count ? turn(page + 1) : next()
    const key = (event: KeyboardEvent) => {
      if (event.code !== 'KeyZ' || event.repeat || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      advance()
    }
    window.addEventListener('keydown', key, true)
    const timer = window.setTimeout(advance, Math.max(2400, shown.length * 90))
    return () => {
      window.removeEventListener('keydown', key, true)
      clearTimeout(timer)
    }
  }, [page, count, shown, next])
  const text = <><span style={{ whiteSpace: 'pre' }}>{shown}</span>
    {count > 1 && <span className="pt-page">Z · {page + 1}/{count}</span>}</>
  return bubble ? bubble(page, page + 1 < count, text) : text
}

export function TalkScreen({ gameId, reading, bubble, info, motion, legacyFace, width, height, large, left = true, above = false, background, children, replay = 0 }: {
  gameId: string; info?: PortraitInfo; motion?: Expression; legacyFace?: { size: number; picture: ReactNode }; width: number; height: number; large: boolean; left?: boolean; above?: boolean
  bubble?: { speaker: Speaker; words: string; more: boolean }
  reading?: { words: string; index: number; space: number; next: () => void }
  background?: ReactNode; children: ReactNode; replay?: number
}) {
  const [layout, setLayout] = useState<GameScreen>({ version: 1 })
  const [choices, reload] = useUiChoices(gameId)
  const ready = useGameFonts()
  useEffect(() => {
    void window.wb.gameScreenLayout(gameId).then(saved => {
      setLayout(saved)
      if (saved.ui?.talk || saved.ui?.bubble) return reload()
    }).catch(error => console.warn('대화 상자를 읽지 못했습니다.', error))
  }, [gameId, reload])
  const look = new ScreenLook(ready ? layout : { ...layout, font: undefined }, choices)
  const used = look.used('talk')
  const color = look.ink('talk') ?? '#f4ead6'
  const [pixel, setPixel] = useState(true)
  useEffect(() => {
    if (reading) void window.wb.getSettings(gameId).then(s => setPixel(s.pixelScreen === 'available' || s.pixelScreen === 'enabled'))
  }, [gameId, !!reading])
  const host = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [frame, setFrame] = useState(0)
  const previous = useRef<{ motion?: Expression; replay: number } | null>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) => setZoom(Math.min(r.width / width, r.height / height)))
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [width, height])
  useLayoutEffect(() => {
    const last = motion?.hold ?? (motion?.sheet.frameCount ?? 1) - 1
    let i = previous.current?.motion && previous.current.motion !== motion && replay === previous.current.replay ? Math.min(1, last) : 0
    previous.current = { motion, replay }
    let timer: number
    const show = () => {
      setFrame(i)
      if (i < last) timer = window.setTimeout(() => { i++; show() }, motion?.durations?.[i] ?? 100)
    }
    show()
    return () => clearTimeout(timer)
  }, [motion, replay])
  if (bubble) {
    const place = (page?: number) => bubblePlace(look, [width, height], !reading || pixel, bubble.words, bubble.speaker, page)
    const first = place(reading ? 0 : undefined)
    return <div ref={host} className="pt-host"><div className="pt-screen" style={{ width, height, transform: 'scale(' + zoom + ')' }}>
      {background}
      {reading ? <TalkPage key={reading.index} lines={first.lines} limit={first.limit} next={reading.next}
        bubble={(page, more, text) => <Bubble look={look} place={page ? place(page) : first} more={bubble.more || more}>{text}</Bubble>} />
        : <Bubble look={look} place={first} more={bubble.more || first.lines.length > first.limit}>{children}</Bubble>}
    </div></div>
  }
  const side = large ? 0 : info?.face[2] ?? legacyFace?.size ?? (motion ? 56 : 0)
  const fixed = large ? 52 : Math.max(52, (info?.face[3] ?? side) + 16)
  const { box, lines, limit, padding, row, units, px } = talkPlace(look, [width, height], !reading || pixel,
    { words: reading?.words ?? '', space: reading?.space ?? height, side, fixed: info || !reading ? fixed : undefined })
  const boxW = box.width, boxH = box.height
  const y = !large && above ? box.top : height - box.top - boxH
  const top = info ? Math.min(y - info.face[1] - info.face[3], Math.max(0, y - info.bottom - 1)) : 0
  const flip = info?.facing === (!large || left ? 'left' : 'right')
  return <div ref={host} className="pt-host"><div className="pt-screen" style={{ width, height, transform: 'scale(' + zoom + ')' }}>
    {background}
    {large && motion && <div className="pt-large" style={{ left: left ? 0 : width - motion.sheet.frameWidth, top }}>
      <Picture motion={motion} frame={frame} flip={flip} /></div>}
    <div className={y === box.top ? "pt-box above" : "pt-box"} style={{ left: (width - boxW) / 2, top: y, width: boxW, height: boxH, color,
      fontSize: px, ...look.text(px, color, 0), lineHeight: `${row}px`, gap: padding, padding, paddingRight: padding * 2 }}>
      {used && <UiPiece used={used} art={look.art} size={[boxW / units, boxH / units]} zoom={units} />}
      {!large && motion && <Picture motion={motion} frame={frame} flip={flip} crop={info?.face} scale={info ? units : 56 / Math.max(motion.sheet.frameWidth, motion.sheet.frameHeight)} />}
      {legacyFace?.picture}
      {reading ? <TalkPage key={reading.index} lines={lines} limit={limit} next={reading.next} /> : children}
    </div>
  </div></div>
}

export function PortraitPreview({ gameId, motions, info, actor }: { gameId: string; motions: Expression[]; info?: PortraitInfo; actor?: SpriteSheet | null }) {
  const [selected, set] = useState(calm)
  const [replay, restart] = useState(0)
  return <div className="pt-preview">
    <TalkScreen gameId={gameId} width={480} height={270} info={info} motion={motions.find(m => m.name === selected) ?? motions[0]} large={!!info} replay={replay}
      background={<div className="pt-sample">{actor && <Picture motion={{ name: '', sheet: actor }} frame={0} />}</div>}>
      어서 와, 톨. 사막 여관에 온 걸 환영해.
    </TalkScreen>
    <Expressions compact motions={motions} info={info} selected={selected} choose={name => { set(name); restart(replay + 1) }} />
  </div>
}
