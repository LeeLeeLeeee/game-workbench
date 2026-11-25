import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CharacterListView, CharacterView, MotionView } from '../../shared/types'
import { errorText, isEditableTarget, positiveInt } from '../input'
import { Button, FloatingPanel, Icon, Spinner } from '../ui'
import { ASSET_KINDS } from '../../shared/maker/kinds'
import { AsepriteButton } from './AsepriteButton'
import { AnimationPanel, useAnimationJobs } from './AnimationPanel'
import { StaticAssetPreview } from './StaticAssetPreview'
import { useAssetOverview } from './home/AssetsHome'
import { useSheetBitmap } from './sprite'
import { AutoChecks } from './player/AutoChecks'
import { NONE, highlightPixels, type Highlight } from './player/highlight'
import { LightCard } from './player/LightCard'
import { PaletteCard } from './player/PaletteCard'
import { SpritePlayer } from './player/SpritePlayer'
import { useNormalLighting } from './player/useNormalLighting'
import './assets.css'

function isLightHandle(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.lightHandle !== undefined
}

/** Keys typed in the 애니메이션 만들기 panel (its buttons, checkboxes, review) belong to it, not to the workspace. */
function inAnimationPanel(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.animation-float') !== null
}

export interface AssetLocation { name: string; motion: string; frame: number }

interface AssetsTabProps {
  initialLocation?: AssetLocation | null
  onGym: (location: AssetLocation) => void
  gameId: string
  /** Character to open first (restored last location); falls back to the first one. */
  initialCharacter: string | null
  onOpenSettings: () => void
  onLibrary: () => void
  /** Opens the make page of an asset made in this game (관절·부위 다시 요청). */
  onMake?: (char: string) => void
}

function pickCharacter(list: CharacterListView, wanted: string | null): string | null {
  if (wanted && list.characters.some((c) => c.name === wanted)) return wanted
  return list.characters[0]?.name ?? null
}

function patchMotion(view: CharacterView | null, name: string, patch: (m: MotionView) => MotionView): CharacterView | null {
  if (!view) return view
  return { ...view, motions: view.motions.map((m) => (m.name === name ? patch(m) : m)) }
}

/** A registered asset (에셋 › 게임에 들어간 것): player, motion table, checks, palette and judgment. */
export function AssetsTab({ gameId, initialCharacter, initialLocation, onGym, onOpenSettings, onLibrary, onMake }: AssetsTabProps) {
  const { overview } = useAssetOverview(gameId)
  const [initial] = useState(initialCharacter)
  const [list, setList] = useState<CharacterListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [character, setCharacter] = useState<CharacterView | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [motionName, setMotionName] = useState<string | null>(initialLocation?.motion ?? null)
  const [frame, setFrame] = useState(initialLocation?.frame ?? 0)
  const [playing, setPlaying] = useState(true)
  const [animationOpen, setAnimationOpen] = useState(false)
  /** The request shown in 애니메이션 만들기 (null = 새 동작 요청); 보기 on the character screen opens one. */
  const [animationJob, setAnimationJob] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [lightOpen, setLightOpen] = useState(false)
  const [scale, setScale] = useState(6)
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [fpsDraft, setFpsDraft] = useState('')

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
  const primaryImage = character?.kind === 'tileset' || character?.kind === 'material' ? 'tiles' : null
  const requestedIndex = motions.findIndex((m) => m.name === motionName)
  const motionIndex = requestedIndex >= 0 ? requestedIndex : Math.max(0, motions.findIndex((m) => m.name === primaryImage))
  const motion: MotionView | null = motions[motionIndex] ?? null
  const motionKey = character && motion ? `${character.name}/${motion.name}` : null
  const isCharacter = (character?.kind ?? 'character') === 'character'
  const count = Math.max(1, motion?.sheet.frameCount ?? 1)
  const shown = frame % count
  const typedFps = positiveInt(fpsDraft)
  const fps = typedFps !== null && typedFps <= 60 ? typedFps : (motion?.fps ?? 12)
  const animations = useAnimationJobs(gameId, character !== null && isCharacter ? character.name : null)
  /** Requests not yet in the game and still on the current picture: shown under the name, the running ones turning. */
  const underway = animations.jobs.filter((j) => j.state !== 'published' && !j.stale)
  useEffect(() => { setAnimationOpen(false); setAnimationJob(null) }, [gameId, selected])

  useEffect(() => {
    setFpsDraft(motion ? String(motion.fps) : '')
  }, [motionKey, motion?.fps])

  useEffect(() => {
    if (!isCharacter || !playing || !motionKey) return
    const id = window.setTimeout(() => {
      if (shown === count - 1 && motion?.loop === false) { setPlaying(false); return }
      setFrame((f) => (f + 1) % count)
    }, motion?.durations?.[shown] ?? 1000 / fps)
    return () => window.clearTimeout(id)
  }, [isCharacter, playing, motionKey, fps, count, shown, motion?.durations, motion?.loop])

  // The workspace stays beside 애니메이션 만들기: opening it pauses on the shown frame, which becomes the 기준 프레임.
  const toggleAnimation = (): void => {
    if (!animationOpen) { setPlaying(false); setAnimationJob(null) }
    setAnimationOpen(!animationOpen)
  }
  const openAnimationJob = (id: string): void => {
    setAnimationJob(id)
    setAnimationOpen(true)
  }

  const bitmap = useSheetBitmap(motion?.sheet.image ?? null)
  const pixels = useMemo(() => (motion ? highlightPixels(highlight, motion, bitmap) : NONE), [highlight, motion, bitmap])
  const frameOutline = useMemo(() => pixels.filter((p) => p.frame === shown + 1), [pixels, shown])

  const normalMaps = isCharacter && (list?.normalMaps ?? false)
  const lighting = useNormalLighting({ gameId, motion, bitmap, shown, normalMaps, frameOutline })
  const { lit, litFrame, lightsShown } = lighting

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

  const changeFps = (text: string): void => {
    setFpsDraft(text)
    const n = positiveInt(text)
    if (!character || !motion || n === null || n > 60) return
    const name = motion.name
    void window.wb.setFps(gameId, character.name, name, n)
    setCharacter((view) => patchMotion(view, name, (m) => ({ ...m, fps: n })))
  }

  // Keyboard per plan-v1 §3; never while typing in a field or using the 애니메이션 만들기 panel.
  // Registered once per mount; the handler reads this render's state through the ref.
  const playerKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  playerKey.current = (e) => {
    if (!motion || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isEditableTarget(e.target) || inAnimationPanel(e.target)) return
    // A focused light circle uses the arrows to move the light.
    if (e.code.startsWith('Arrow') && isLightHandle(e.target)) return
    switch (e.code) {
      case 'ArrowUp':
        selectMotion(Math.max(0, motionIndex - 1))
        break
      case 'ArrowDown':
        selectMotion(Math.min(motions.length - 1, motionIndex + 1))
        break
      case 'Space':
        if (count < 2) return
        if (!isCharacter) return
        if (!playing && motion.loop === false && shown === count-1) setFrame(0)
        setPlaying((p) => !p)
        break
      case 'ArrowLeft':
        if (count < 2) return
        if (!isCharacter) return
        step(-1)
        break
      case 'ArrowRight':
        if (count < 2) return
        if (!isCharacter) return
        step(1)
        break
      case 'KeyL':
        if (!normalMaps) return
        if (!e.repeat) lighting.setView(lit ? 'drawn' : 'light')
        break
      default:
        return
    }
    e.preventDefault()
  }
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => playerKey.current(e)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const rows = list?.characters ?? []
  if (list && rows.length === 0) return <main className="detail-col" aria-label="게임에 넣은 에셋"><Button variant="text" icon={<Icon name="chevronLeft" />} className="ah-back" onClick={onLibrary}>에셋</Button><p className="caption">등록 에셋을 찾을 수 없습니다.</p></main>
  if (error) return <main className="detail-col" aria-label="게임에 넣은 에셋"><Button variant="text" icon={<Icon name="chevronLeft" />} className="ah-back" onClick={onLibrary}>에셋</Button><p role="alert">{error}</p></main>
  if (!character) return <main className="detail-col placeholder" role="status"><Spinner />에셋을 불러오는 중…</main>

  return (
    <main className="detail-col registered-asset" aria-label="게임에 넣은 에셋">
        <div className="detail-head">
          {/* The same head as 에셋 한 장: back to 에셋, the name, then its kind and what it holds. */}
          <div className="detail-title"><Button variant="text" icon={<Icon name="chevronLeft" />} className="ah-back" onClick={onLibrary}>에셋</Button>
            <h1 className="h-page">{character.displayName ?? character.name}</h1>
            <div className="caption">{ASSET_KINDS.find((k) => k.id === (character.kind ?? 'character'))?.label ?? '에셋'} · <span>{character.summary}</span></div>
          </div>
          <div className="asset-file-actions">
            {isCharacter && <Button pressed={animationOpen} disabled={!motion} onClick={toggleAnimation}>애니메이션 만들기</Button>}
            <AsepriteButton key={character.name} gameId={gameId} name={character.name} source="registered" motion={motion?.name} />
            <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, character.dir)}>파일 위치 열기</Button>
            {onMake && overview?.registered.some((r) => r.name === character.name && r.made) && <Button onClick={() => onMake(character.name)}>제작 화면 열기</Button>}
          </div>
        </div>
        {/* 2026-11-18: the requests under way show here too, not only in 애니메이션 만들기; 보기 opens one there. */}
        {isCharacter && underway.length > 0 && <div className="animation-underway" role="status" aria-label="만들고 있는 동작">
          {underway.map((j) => <div key={j.spec.id} className="animation-underway-row">
            {j.running && <Spinner />}
            <strong>{j.spec.motion}</strong>
            <span className="caption animation-underway-note">{j.label}{j.message && ` · ${j.message}`}</span>
            <Button variant="text" pressed={animationOpen && animationJob === j.spec.id} onClick={() => openAnimationJob(j.spec.id)}>보기</Button>
          </div>)}
        </div>}
        {/* The request follows the motion and frame shown in the workspace; what is typed stays until the panel closes. */}
        {animationOpen && motion && <FloatingPanel id="animation-request" title="애니메이션 만들기" className="animation-float"
          size={{ width: 640, height: Math.min(800, window.innerHeight - 88) }} onClose={() => setAnimationOpen(false)}>
          <AnimationPanel key={character.name} gameId={gameId} character={character} sourceMotion={motion.name} sourceFrame={shown}
            jobs={animations.jobs} loadError={animations.error} onReload={animations.reload} selected={animationJob} onSelect={setAnimationJob}
            onPublished={(name) => { setMotionName(name); setFrame(0); setPlaying(true); setRevision((r) => r+1); void loadList(); setAnimationOpen(false) }} />
        </FloatingPanel>}
        {!motion && <p className="secondary">보여 줄 그림 파일이 없습니다.</p>}

      {motion && <div className="asset-workspace">
        <aside className="motion-rail" aria-label={isCharacter ? '동작' : '이미지 파일'}>
          <div className="list-head"><span className="eyebrow">{isCharacter ? '동작' : '이미지 파일'}</span><span className="caption">{motions.length}</span></div>
          {motions.map((entry, index) => <button key={entry.name} type="button" className="motion-row" aria-current={index === motionIndex ? 'true' : undefined} onClick={() => selectMotion(index)}>
            <span className="motion-row-title">{entry.name}</span>
            <span className="caption motion-row-meta">{isCharacter ? `${entry.framesLabel} 프레임` : `${entry.sheet.sheetWidth}×${entry.sheet.sheetHeight}`} · 자동 {entry.autoBadge.text}</span>
            {normalMaps && <span className="caption motion-row-meta">노멀맵 {entry.light ? '있음' : '없음'}</span>}
          </button>)}
          {isCharacter && <div className="rail-footer"> <Button onClick={() => onGym({ name: character.name, motion: motion.name, frame: shown })}>검사 장면에서 시험</Button></div>}
        </aside>
        <section className="asset-artboard" aria-label="그림 작업 공간">
              {!isCharacter ? <StaticAssetPreview key={`${character.name}/${motion.name}`} kind={character.kind!} presentation={character.presentation} motion={motion} pixels={pixels} /> : <SpritePlayer
                asset={{
                  characterName: character.name,
                  motion,
                  reference: motions.find((entry) => entry.name !== motion.name && entry.sheet.frameCount === 1 &&
                    ['기준그림', 'base'].includes(entry.name.toLowerCase())) ?? null,
                  bitmap
                }}
                playback={{
                  frame: shown,
                  count,
                  fps,
                  fpsDraft,
                  scale,
                  playing,
                  onFps: changeFps,
                  onScale: setScale,
                  onPlaying: (play) => { if (play && motion.loop === false && shown === count-1) setFrame(0); setPlaying(play) },
                  onStep: step,
                  onFrame: (i) => {
                    setPlaying(false)
                    setFrame(i)
                  }
                }}
                lighting={{
                  stageImage: litFrame ?? bitmap,
                  stageFrame: litFrame ? 0 : shown,
                  lights: lightsShown ? lighting.state : null,
                  normalMaps,
                  onLightSelect: lighting.select,
                  onLightMove: (index, x, y) => lighting.patch(index, { x, y })
                }}
                overlay={{ stageOutline: lighting.stageOutline, highlight }}
              />}
        </section>
        <aside className="asset-inspector" aria-label="검수 패널">
          <AutoChecks motion={motion} isCharacter={isCharacter} highlight={highlight} onHighlight={setHighlight} onOpenSettings={onOpenSettings} />
          {/* Palette and light open beside the stage and stay open while frames and motions change. */}
          <Button className="inspector-toggle" aria-expanded={paletteOpen} onClick={() => setPaletteOpen(!paletteOpen)}>쓴 색과 팔레트</Button>
          {paletteOpen && <FloatingPanel id="asset-palette" title="쓴 색과 팔레트" onClose={() => setPaletteOpen(false)}
            size={{ width: 300, height: Math.min(560, window.innerHeight - 120), x: window.innerWidth - 308, y: 96 }}>
            <PaletteCard character={character} motion={motion} highlight={highlight} onHighlight={setHighlight} onOpenSettings={onOpenSettings} />
          </FloatingPanel>}
          {normalMaps && <Button className="inspector-toggle" aria-expanded={lightOpen} onClick={() => setLightOpen(!lightOpen)}>빛 미리보기</Button>}
          {/* Narrow and over the inspector, so the light circles on the stage stay free to drag. */}
          {normalMaps && lightOpen && <FloatingPanel id="asset-light" title="빛 미리보기" onClose={() => setLightOpen(false)} minWidth={260}
            size={{ width: 280, height: Math.min(480, window.innerHeight - 160), x: window.innerWidth - 288, y: 136 }}>
                  <LightCard motion={motion} lighting={lighting} />
          </FloatingPanel>}
        </aside>
      </div>}
    </main>
  )
}
