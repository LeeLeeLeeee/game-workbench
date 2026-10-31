import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { AutoCheck, CheckId, CharacterListView, CharacterRow, CharacterView, MotionView, PixelPos, Verdict } from '../../shared/types'
import { blurOnEscape, errorText, positiveInt } from '../input'
import { Badge, Button, Icon, Keycap } from '../ui'
import { useDebounced } from '../useDebounced'
import { FrameCanvas, findPixels, fitScale, useSheetBitmap } from './sprite'
import './assets.css'

/** 배율 steps; the stage offers the three largest that fit (4/6/8 for 32px frames on the Main artboard). */
const SCALE_STEPS = [1, 2, 3, 4, 6, 8]
/** .stage in assets.css: padding and the gaps around the canvas column. */
const STAGE_PAD = 16
const STAGE_GAP = 12
const NONE: PixelPos[] = []

/** What the stage outlines: every off-palette pixel (팔레트 check), semi-transparent pixels (투명 배경 check), or one color. */
type Highlight = { kind: 'off' } | { kind: 'semi' } | { kind: 'color'; hex: string } | null

interface AssetsTabProps {
  gameId: string
  gameName: string
  /** Character to open first (restored last location); falls back to the first one. */
  initialCharacter: string | null
  onOpenSettings: () => void
  /** A judgment was written; the sidebar count may change. */
  onJudged: () => void
}

function pickCharacter(list: CharacterListView, wanted: string | null): string | null {
  if (wanted && list.characters.some((c) => c.name === wanted)) return wanted
  return list.characters[0]?.name ?? null
}

/** plan-v1: after G/F move on to the next motion that still needs a verdict (unjudged or changed). */
function nextToJudge(motions: MotionView[], from: number): number | null {
  for (let step = 1; step < motions.length; step++) {
    const i = (from + step) % motions.length
    const { verdict, changed } = motions[i].judgment
    if (verdict === null || changed) return i
  }
  return null
}

function patchMotion(view: CharacterView | null, name: string, patch: (m: MotionView) => MotionView): CharacterView | null {
  if (!view) return view
  return { ...view, motions: view.motions.map((m) => (m.name === name ? patch(m) : m)) }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function highlightPixels(highlight: Highlight, motion: MotionView, bitmap: ImageBitmap | null): PixelPos[] {
  if (!highlight) return NONE
  if (highlight.kind === 'off') return motion.offPixels
  const off = highlight.kind === 'color' ? motion.offPalette.find((c) => c.hex === highlight.hex) : undefined
  if (off) return off.positions
  if (!bitmap) return NONE
  if (highlight.kind === 'semi') return findPixels(bitmap, motion.sheet, (_r, _g, _b, a) => a > 0 && a < 255)
  const n = parseInt(highlight.hex.slice(1), 16)
  const [R, G, B] = [n >> 16, (n >> 8) & 255, n & 255]
  return findPixels(bitmap, motion.sheet, (r, g, b, a) => a === 255 && r === R && g === G && b === B)
}

/** Scales whose canvas (frame plus 1px pad each side) fits in `room` CSS px; at least 1배. */
function scaleOptions(frameWidth: number, room: number): number[] {
  const fits = SCALE_STEPS.filter((s) => (frameWidth + 2) * s <= room).slice(-3)
  return fits.length > 0 ? fits : [1]
}

function highlightName(highlight: Highlight): string {
  if (!highlight) return ''
  if (highlight.kind === 'off') return '기준 밖 색'
  if (highlight.kind === 'semi') return '반투명'
  return `색 ${highlight.hex}`
}

/** Main artboard: character list column + character detail (player, motion table, checks, palette, judgment). */
export function AssetsTab({ gameId, gameName, initialCharacter, onOpenSettings, onJudged }: AssetsTabProps) {
  const [initial] = useState(initialCharacter)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [character, setCharacter] = useState<CharacterView | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [motionName, setMotionName] = useState<string | null>(null)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [scale, setScale] = useState(6)
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [memo, setMemo] = useState('')
  const [fpsDraft, setFpsDraft] = useState('')
  const memoRef = useRef<HTMLTextAreaElement>(null)
  const memoSave = useDebounced()

  const loadList = useCallback(async () => {
    try {
      const next = await window.wb.listCharacters(gameId)
      setList(next)
      setError(null)
      setSelected((current) => pickCharacter(next, current ?? initial))
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId, initial])

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(
    () =>
      window.wb.onChanged((event) => {
        if (event.gameId !== gameId) return
        if (event.scope !== 'assets' && event.scope !== 'settings') return
        void loadList()
        setRevision((r) => r + 1)
      }),
    [gameId, loadList]
  )

  useEffect(() => {
    if (!selected) return
    let alive = true
    window.wb.getCharacter(gameId, selected).then(
      (view) => {
        if (alive) setCharacter(view)
      },
      (e: unknown) => {
        if (alive) setError(errorText(e))
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, selected, revision])

  useEffect(() => {
    if (selected) void window.wb.setLast({ gameId, tab: 'assets', item: selected })
  }, [gameId, selected])

  const motions = character?.motions ?? []
  const motionIndex = Math.max(0, motions.findIndex((m) => m.name === motionName))
  const motion: MotionView | null = motions[motionIndex] ?? null
  const motionKey = character && motion ? `${character.name}/${motion.name}` : null
  const count = Math.max(1, motion?.sheet.frameCount ?? 1)
  const shown = frame % count
  const typedFps = positiveInt(fpsDraft)
  const fps = typedFps !== null && typedFps <= 60 ? typedFps : (motion?.fps ?? 12)

  // Another motion: show its memo and FPS. A pending memo save for the previous motion runs first.
  useEffect(() => {
    void memoSave.flush()
    setMemo(motion?.judgment.memo ?? '')
  }, [motionKey])

  useEffect(() => {
    setFpsDraft(motion ? String(motion.fps) : '')
  }, [motionKey, motion?.fps])

  useEffect(() => {
    if (!playing || !motionKey) return
    const id = window.setInterval(() => setFrame((f) => (f + 1) % count), 1000 / fps)
    return () => window.clearInterval(id)
  }, [playing, motionKey, fps, count])

  const bitmap = useSheetBitmap(motion?.sheet.image ?? null)
  const pixels = useMemo(() => (motion ? highlightPixels(highlight, motion, bitmap) : NONE), [highlight, motion, bitmap])
  const frameOutline = useMemo(() => pixels.filter((p) => p.frame === shown + 1), [pixels, shown])

  const selectCharacter = (name: string): void => {
    setSelected(name)
    setMotionName(null)
    setFrame(0)
    setPlaying(true)
  }

  const selectMotion = (index: number): void => {
    const next = motions[index]
    if (!next) return
    setMotionName(next.name)
    setFrame(0)
  }

  const step = (delta: number): void => {
    setPlaying(false)
    setFrame((shown + delta + count) % count)
  }

  const judge = (verdict: Verdict): void => {
    if (!character || !motion) return
    const name = motion.name
    // Save a pending memo first, so it cannot land after this verdict.
    void memoSave.flush().then(() => window.wb.setAssetJudgment(gameId, character.name, name, verdict, memo)).then(() => {
      setRevision((r) => r + 1)
      void loadList()
      onJudged()
    })
    setCharacter((view) => patchMotion(view, name, (m) => ({ ...m, judgment: { ...m.judgment, verdict, changed: false } })))
    const next = nextToJudge(motions, motionIndex)
    if (next !== null) selectMotion(next)
  }

  const changeMemo = (text: string): void => {
    if (!character || !motion) return
    setMemo(text)
    const [name, motionId] = [character.name, motion.name]
    memoSave.schedule(() => window.wb.setAssetMemo(gameId, name, motionId, text))
    // Memo saves bring no refetch: keep the loaded motion in step, so coming back to it shows this memo.
    setCharacter((view) => patchMotion(view, motionId, (m) => ({ ...m, judgment: { ...m.judgment, memo: text } })))
  }

  const changeFps = (text: string): void => {
    setFpsDraft(text)
    const n = positiveInt(text)
    if (!character || !motion || n === null || n > 60) return
    const name = motion.name
    void window.wb.setFps(gameId, character.name, name, n)
    setCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: n })))
  }

  // Keyboard per plan-v1 §3; never while typing in a field.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!motion || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isTyping(e.target)) return
      switch (e.code) {
        case 'ArrowUp':
          selectMotion(Math.max(0, motionIndex - 1))
          break
        case 'ArrowDown':
          selectMotion(Math.min(motions.length - 1, motionIndex + 1))
          break
        case 'Space':
          setPlaying((p) => !p)
          break
        case 'ArrowLeft':
          step(-1)
          break
        case 'ArrowRight':
          step(1)
          break
        case 'KeyG':
          if (!e.repeat) judge('good')
          break
        case 'KeyF':
          if (!e.repeat) judge('fix')
          break
        case 'KeyM':
          memoRef.current?.focus()
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const rows = list?.characters ?? []
  const listColumn = (
    <section aria-label="캐릭터 목록" className="list-col">
      <div className="list-head">
        <span className="eyebrow">캐릭터</span>
        <span className="caption">{rows.length}</span>
      </div>
      {rows.map((row) => (
        <CharacterButton key={row.name} row={row} current={row.name === selected} onSelect={() => selectCharacter(row.name)} />
      ))}
    </section>
  )

  if (error) {
    return (
      <>
        {listColumn}
        <main className="detail-col placeholder">{error}</main>
      </>
    )
  }

  if (list && rows.length === 0) {
    return (
      <>
        {listColumn}
        <main className="detail-col">
          <EmptyCharacters gameId={gameId} gameName={gameName} list={list} onOpenSettings={onOpenSettings} />
        </main>
      </>
    )
  }

  if (!character) {
    return (
      <>
        {listColumn}
        <main className="detail-col" />
      </>
    )
  }

  const offHexes = new Set(motion?.offPalette.map((c) => c.hex))
  const isColor = (hex: string): boolean => highlight?.kind === 'color' && highlight.hex === hex
  const palettePressed = highlight?.kind === 'off' || (highlight?.kind === 'color' && offHexes.has(highlight.hex))
  const semiPressed = highlight?.kind === 'semi'
  const toggleColor = (hex: string): void => setHighlight(isColor(hex) ? null : { kind: 'color', hex })
  const toggleCheck = (id: CheckId): void => {
    if (id === 'palette') {
      setHighlight(palettePressed ? null : { kind: 'off' })
      return
    }
    setHighlight(semiPressed ? null : { kind: 'semi' })
  }

  return (
    <>
      {listColumn}
      <main className="detail-col">
        <div className="detail-head">
          <div className="detail-title">
            <div className="eyebrow">{gameName} · 에셋</div>
            <h1 className="h-page">{character.name}</h1>
            <div className="secondary">{character.summary}</div>
          </div>
          <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, character.dir)}>
            파일 위치 열기
          </Button>
        </div>

        {!motion && <p className="secondary">동작 PNG가 없습니다.</p>}
        {motion && (
          <>
            <div className="pair">
              <Player
                characterName={character.name}
                motion={motion}
                bitmap={bitmap}
                frame={shown}
                count={count}
                fps={fps}
                fpsDraft={fpsDraft}
                scale={scale}
                playing={playing}
                outline={frameOutline}
                highlight={highlight}
                onFps={changeFps}
                onScale={setScale}
                onPlaying={setPlaying}
                onStep={step}
                onFrame={(i) => {
                  setPlaying(false)
                  setFrame(i)
                }}
              />

              <div className="side-stack">
                <section aria-label="동작" className="motion-card">
                  <table className="motion-table">
                    <thead>
                      <tr>
                        <th scope="col">동작</th>
                        <th scope="col">프레임</th>
                        <th scope="col">자동 검사</th>
                        <th scope="col">판단</th>
                      </tr>
                    </thead>
                    <tbody>
                      {motions.map((m, i) => (
                        <tr key={m.name} aria-selected={i === motionIndex ? true : undefined} onClick={() => selectMotion(i)}>
                          <td>{m.name}</td>
                          <td>{m.framesLabel}</td>
                          <td>
                            <Badge {...m.autoBadge} />
                          </td>
                          <td>
                            <Badge {...m.judgmentBadge} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                <section aria-label="자동 검사" className="panel checks">
                  <div className="panel-head">
                    <span className="eyebrow">자동 검사 · {motion.name}</span>
                    <span className="caption">{motion.file.split('/').pop()} 저장 직후 갱신</span>
                  </div>
                  {motion.checks.map((check) => (
                    <CheckRow
                      key={check.id}
                      check={check}
                      pressed={check.id === 'palette' ? palettePressed : semiPressed}
                      onToggle={() => toggleCheck(check.id)}
                      onOpenSettings={onOpenSettings}
                    />
                  ))}
                </section>
              </div>
            </div>

            <div className="pair">
              <section aria-label="팔레트" className="panel">
                <div className="panel-head">
                  <span className="eyebrow">{character.name}가 쓴 색</span>
                  {character.paletteName && (
                    <span className="caption">
                      기준 {character.paletteName}
                      {character.paletteIssue && ` (${character.paletteIssue})`}
                    </span>
                  )}
                </div>
                <div className="swatches">
                  {motion.colors
                    .filter((c) => !offHexes.has(c.hex))
                    .map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        className="swatch"
                        aria-label={c.hex}
                        aria-pressed={isColor(c.hex)}
                        style={{ background: c.hex }}
                        onClick={() => toggleColor(c.hex)}
                      />
                    ))}
                </div>
                {motion.offSummary && (
                  <>
                    <div className="eyebrow">{motion.offSummary}</div>
                    <div className="off-colors">
                      {motion.offPalette.map((c) => (
                        <button key={c.hex} type="button" className="off-color" aria-pressed={isColor(c.hex)} onClick={() => toggleColor(c.hex)}>
                          <span aria-hidden="true" className="off-dot" style={{ background: c.hex }} />
                          <span className="off-text">
                            <span className="mono off-hex">{c.hex}</span>
                            <span className="caption">{c.detail}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </section>

              <section aria-label="판단" className="panel">
                <div className="panel-head center">
                  <span className="eyebrow">판단 · {motion.name}</span>
                  <Badge {...motion.judgmentBadge} />
                </div>
                <div className="judge-buttons">
                  <Button keycap="G" bright pressed={motion.judgment.verdict === 'good'} onClick={() => judge('good')}>
                    좋음
                  </Button>
                  <Button keycap="F" bright pressed={motion.judgment.verdict === 'fix'} onClick={() => judge('fix')}>
                    수정 필요
                  </Button>
                </div>
                <Memo value={memo} inputRef={memoRef} onChange={changeMemo} onBlur={() => void memoSave.flush()} />
                <p className="caption">입력하면 바로 저장합니다. 판단하면 다음 미확인 동작으로 넘어갑니다.</p>
              </section>
            </div>
          </>
        )}
      </main>
    </>
  )
}

function CharacterButton({ row, current, onSelect }: { row: CharacterRow; current: boolean; onSelect: () => void }) {
  const bitmap = useSheetBitmap(row.thumb?.image ?? null)
  return (
    <button type="button" className="list-row" aria-current={current ? 'true' : undefined} onClick={onSelect}>
      <span className="thumb">{row.thumb && <FrameCanvas bitmap={bitmap} sheet={row.thumb} frame={0} scale={fitScale(row.thumb, 32)} />}</span>
      <span className="list-row-name">{row.name}</span>
      <Badge {...row.badge} />
    </button>
  )
}

/** Empty states keep plan-v1's rule: one next-step button. */
function EmptyCharacters(props: { gameId: string; gameName: string; list: CharacterListView; onOpenSettings: () => void }) {
  const { characterDir, dirExists } = props.list
  const settingsButton = (
    <div>
      <Button variant="primary" onClick={props.onOpenSettings}>
        게임 설정 열기
      </Button>
    </div>
  )
  return (
    <>
      <div className="detail-title">
        <div className="eyebrow">{props.gameName} · 에셋</div>
        {characterDir === null && <p className="secondary">캐릭터 폴더를 정하지 않았습니다.</p>}
        {characterDir !== null && !dirExists && (
          <p className="secondary">
            <span className="mono">{characterDir}</span> 폴더가 없습니다.
          </p>
        )}
        {characterDir !== null && dirExists && (
          <p className="secondary">
            <span className="mono">
              {characterDir}/&lt;캐릭터&gt;/&lt;동작&gt;.png
            </span>{' '}
            파일이 없습니다.
          </p>
        )}
      </div>
      {characterDir !== null && dirExists ? (
        <div>
          <Button variant="primary" icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(props.gameId, characterDir)}>
            파일 위치 열기
          </Button>
        </div>
      ) : (
        settingsButton
      )}
    </>
  )
}

interface PlayerProps {
  characterName: string
  motion: MotionView
  bitmap: ImageBitmap | null
  /** 0-based frame on the stage. */
  frame: number
  count: number
  fps: number
  fpsDraft: string
  /** Chosen 배율; when it does not fit this stage, the middle option is shown. */
  scale: number
  playing: boolean
  /** Outlined pixels of the shown frame. */
  outline: PixelPos[]
  highlight: Highlight
  onFps: (text: string) => void
  onScale: (scale: number) => void
  onPlaying: (playing: boolean) => void
  onStep: (delta: number) => void
  onFrame: (index: number) => void
}

function Player(props: PlayerProps) {
  const { motion, bitmap, frame, count } = props
  const fpsId = useId()
  const stageRef = useRef<HTMLDivElement>(null)
  const actualRef = useRef<HTMLDivElement>(null)
  const sepRef = useRef<HTMLSpanElement>(null)
  const scalesRef = useRef<HTMLDivElement>(null)
  /** Widest canvas the stage holds beside the 실제 크기 box. */
  const [room, setRoom] = useState(0)
  /** The 배율 segment wrapped to its own line, so its separator would trail the line above. */
  const [wrapped, setWrapped] = useState(false)
  useLayoutEffect(() => {
    const [stage, actual, sep, segment] = [stageRef.current, actualRef.current, sepRef.current, scalesRef.current]
    if (!stage || !actual || !sep || !segment) return
    const measure = (): void => {
      setRoom(stage.clientWidth - 2 * STAGE_PAD - 2 * STAGE_GAP - actual.offsetWidth)
      setWrapped(segment.getBoundingClientRect().top >= sep.getBoundingClientRect().bottom)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const el of [stage, actual, segment]) observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const scales = scaleOptions(motion.sheet.frameWidth, room)
  const scale = scales.includes(props.scale) ? props.scale : scales[Math.floor(scales.length / 2)]
  const offFrames = new Set(motion.offPixels.map((p) => p.frame))
  const thumbScale = fitScale(motion.sheet, 32)
  const stageLabel =
    `${props.characterName} ${motion.name} ${frame + 1}번 프레임` +
    (props.highlight ? `. ${highlightName(props.highlight)} 픽셀에 테두리 표시` : '')

  return (
    <section aria-label="재생" className="player">
      <div ref={stageRef} className="stage">
        <div className="stage-head">
          <div className="stage-title">
            <span className="stage-motion">{motion.name}</span>
            <span className="caption">
              프레임 {frame + 1} / {count}
            </span>
          </div>
          <span className="stage-meta">
            {scale}배 · {props.fps} FPS
          </span>
        </div>
        <div className="stage-sprite">
          <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={frame} scale={scale} pad={1} outline={props.outline} label={stageLabel} />
        </div>
        <div ref={actualRef} className="stage-actual">
          <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={frame} scale={1} />
          <span className="caption">실제 크기</span>
        </div>
      </div>

      <div className="controls">
        <Button variant="icon" aria-label="이전 프레임" icon={<Icon name="chevronLeft" size={18} />} onClick={() => props.onStep(-1)} />
        <Button
          variant="icon"
          aria-label="재생"
          pressed={props.playing}
          icon={<Icon name={props.playing ? 'pause' : 'play'} size={18} />}
          onClick={() => props.onPlaying(!props.playing)}
        />
        <Button variant="icon" aria-label="다음 프레임" icon={<Icon name="chevronRight" size={18} />} onClick={() => props.onStep(1)} />
        <span aria-hidden="true" className="controls-sep" />
        <label htmlFor={fpsId} className="fps-label">
          FPS
        </label>
        <input
          id={fpsId}
          type="number"
          min={1}
          max={60}
          className="fps-input"
          value={props.fpsDraft}
          onChange={(e) => props.onFps(e.target.value)}
          onKeyDown={blurOnEscape}
        />
        <span ref={sepRef} aria-hidden="true" className="controls-sep" style={wrapped ? { visibility: 'hidden' } : undefined} />
        <div ref={scalesRef} role="group" aria-label="배율" className="scales">
          {scales.map((s) => (
            <Button key={s} variant="segment" pressed={scale === s} onClick={() => props.onScale(s)}>
              {s}배
            </Button>
          ))}
        </div>
      </div>

      <div role="group" aria-label="프레임" className="frames">
        {Array.from({ length: count }, (_, i) => {
          const marked = offFrames.has(i + 1)
          const label = `프레임 ${i + 1}` + (i === frame ? ', 지금 보는 프레임' : '') + (marked ? ', 기준 밖 색 있음' : '')
          return (
            <button
              key={i}
              type="button"
              className="frame-btn"
              aria-label={label}
              aria-pressed={i === frame ? true : undefined}
              onClick={() => props.onFrame(i)}
            >
              <FrameCanvas bitmap={bitmap} sheet={motion.sheet} frame={i} scale={thumbScale} />
              {marked ? (
                <span className="frame-mark">
                  {i + 1}
                  <span aria-hidden="true" className="frame-dot" />
                </span>
              ) : (
                i + 1
              )}
            </button>
          )
        })}
      </div>

      <div className="key-hints">
        <span>
          <Keycap>Space</Keycap>재생
        </span>
        <span>
          <Keycap>←</Keycap>
          <Keycap>→</Keycap>프레임
        </span>
        <span>
          <Keycap>↑</Keycap>
          <Keycap>↓</Keycap>동작
        </span>
        <span>
          <Keycap>G</Keycap>
          <Keycap>F</Keycap>판단
        </span>
        <span>
          <Keycap>M</Keycap>메모
        </span>
      </div>
    </section>
  )
}

/** One 자동 검사 row. Failing palette / transparency rows toggle the pixel outline; 기준 없음 rows offer 기준 정하기. */
function CheckRow(props: { check: AutoCheck; pressed: boolean; onToggle: () => void; onOpenSettings: () => void }) {
  const { check } = props
  const cells = (
    <>
      <span className="check-label">{check.label}</span>
      <Badge {...check.badge} />
      <span className="check-detail">{check.detail}</span>
    </>
  )
  if (check.status === 'no_baseline') {
    return (
      <div className="check-row">
        <span className="check-label">{check.label}</span>
        <Badge {...check.badge} />
        <span className="check-detail with-action">
          {check.detail}
          <Button variant="text" onClick={props.onOpenSettings}>
            기준 정하기
          </Button>
        </span>
      </div>
    )
  }
  const outlinable = check.status === 'fail' && (check.id === 'palette' || check.id === 'transparency')
  if (!outlinable) return <div className="check-row">{cells}</div>
  return (
    <button type="button" className="check-row" aria-pressed={props.pressed} onClick={props.onToggle}>
      {cells}
    </button>
  )
}

function Memo(props: {
  value: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  onChange: (text: string) => void
  onBlur: () => void
}) {
  const id = useId()
  return (
    <div className="memo">
      <label htmlFor={id} className="memo-label">
        메모
        <Keycap>M</Keycap>
        선택
      </label>
      <textarea
        id={id}
        ref={props.inputRef}
        className="input"
        rows={3}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        onBlur={props.onBlur}
        onKeyDown={blurOnEscape}
      />
    </div>
  )
}
