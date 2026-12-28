import { useGameLabel } from '../gameLabel'
import { GameConnectionSettings } from '../gym/PlayConnection'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { validPlannedHeight, SCREEN_SIZE } from '../../shared/validators'
import { GAME_GENRES, isGameGenre } from '../../shared/gameGenre'
import { CAMERA_VIEWS, DEFAULT_TILE_SIZE, MAX_HUMAN_HEIGHT, SMALL_CHARACTER_HEIGHT_NOTICE, TEMPLATE_HUMAN_HEIGHT, characterHeightProblem, evenCharacterHeight, formatHeightRatio, heightDifference, hasOddQuarterTileSize, QUARTER_TILE_SIZE_MESSAGE, validFloorThickness, validHumanHeight, validTileSize, type CameraView, type GameMakeFile } from '../../shared/maker/kinds'
import type { CharacterSizeReference } from '../../shared/contracts/maker'
import type { GameSettings, PalettePickResult, SettingsView } from '../../shared/types'
import { errorText } from '../input'
import { Button, Icon, Spinner } from '../ui'
import { PaletteColors } from '../ui/PaletteColors'
import { flushPendingSaves } from '../wb/pendingSaves'
import { useSaveQueue } from '../wb/useSaveQueue'
import { useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { AgentSettingsFields } from './AgentSettingsFields'
import { ExportExclusions } from './ExportExclusions'
import { GameExport } from './GameExport'
import { profileWriteText, useAixelSettings } from './AixelSettings'
import { AixelPaletteField } from './AixelPaletteField'
import { AixelStyleField } from './AixelStyleField'
import './settings.css'

/** Field texts as typed; empty → null / no entry when saved. */
interface Form {
  characterDir: string
  palette: string
}


function toForm(settings: GameSettings): Form {
  return {
    characterDir: settings.characterDir ?? '',
    palette: settings.palette ?? '',
  }
}

function toSettings(patch: Partial<Form>): Partial<GameSettings> {
  const settings: Partial<GameSettings> = {}
  if (patch.characterDir !== undefined) settings.characterDir = patch.characterDir.trim() || null
  if (patch.palette !== undefined) settings.palette = patch.palette.trim() || null
  return settings
}

type SettingsTab = 'export' | 'game' | 'agent' | 'palette' | 'style'
type MakeForm = { view: CameraView; tileSize: string; characterHeightRatio: string; smoothHeight: string; floorThickness: string }
type GenreMake = Pick<GameMakeFile, 'view' | 'tileSize' | 'characterHeightRatio'>

export function genreChanges(before: SettingsView, oldMake: GenreMake, after: SettingsView, newMake: GenreMake): string {
  const changes: string[] = []
  const oldTile = oldMake.tileSize ?? DEFAULT_TILE_SIZE
  const tile = newMake.tileSize ?? DEFAULT_TILE_SIZE
  if (tile !== oldTile) changes.push(`한 칸 ${oldTile}→${tile}px`)
  const height = (make: GenreMake, size: number) =>
    evenCharacterHeight(make.characterHeightRatio === undefined ? TEMPLATE_HUMAN_HEIGHT : make.characterHeightRatio * size)
  if (oldMake.characterHeightRatio !== newMake.characterHeightRatio || height(oldMake, oldTile) !== height(newMake, tile)) {
    changes.push(`기준 키 ${height(newMake, tile)}px`)
  }
  if (oldMake.view !== newMake.view) {
    const camera = CAMERA_VIEWS.find(view => view.id === newMake.view)
    if (camera) changes.push(`제작 시점 ${camera.label}`)
  }
  const screen = after.screen
  const oldScreen = before.screen
  // A game that says its own screen size keeps it.
  if (screen && !after.ownScreen && (!oldScreen || screen.width !== oldScreen.width || screen.height !== oldScreen.height || screen.scale !== oldScreen.scale)) {
    changes.push(`게임 화면 ${screen.width} × ${screen.height}px · ${screen.scale}배`)
  }
  return changes.length ? `바꾼 값: ${changes.join(', ')}` : ''
}

function tileSizeProblem({ view, tileSize }: MakeForm): string | null {
  if (!validTileSize(Number(tileSize))) return '한 칸 크기는 8–64px 정수로 정하세요.'
  return hasOddQuarterTileSize(view, Number(tileSize)) ? QUARTER_TILE_SIZE_MESSAGE : null
}

function thicknessProblem({ view, floorThickness }: MakeForm): boolean {
  return view === 'quarter' && (floorThickness === '' || !validFloorThickness(Number(floorThickness)))
}

function heightProblem({ tileSize, characterHeightRatio }: MakeForm): string | null {
  return characterHeightRatio === '' || !validTileSize(Number(tileSize)) ? null : characterHeightProblem(Number(tileSize), Number(characterHeightRatio))
}

/** 기준 키 help: a picked multiple says the height it gives first; the 64px sentence is only for the default. */
export function heightHelp(ratio: number | null, tile: number): string {
  if (ratio === null) return `기본 사람 ${TEMPLATE_HUMAN_HEIGHT}px은 한 칸 너비의 ${formatHeightRatio(TEMPLATE_HUMAN_HEIGHT, tile)}입니다. 배수는 새 두 발 템플릿에 적용합니다.`
  return `지금 사람 ${evenCharacterHeight(ratio * tile)}px · 한 칸 ${tile}px의 ${ratio}배입니다. 배수는 새 두 발 템플릿에 적용합니다.`
}

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [{ id: 'game', label: '게임' }, { id: 'export', label: '내보내기' }, { id: 'agent', label: '에이전트' }, { id: 'palette', label: '게임 팔레트' }, { id: 'style', label: '게임 화풍' }]
/** The sentences the window's "?" shows (Settings.dc.html). */
const SETTINGS_HELP: readonly string[] = [
  '프레임 크기와 개수는 에셋마다 따로 관리합니다. 소품·재질·타일셋·맵은 초안을 만들 때 게임의 한 칸 크기를 가져옵니다.',
  'Godot 실행 파일: C# 게임이면 .NET판을 고릅니다.',
  '에셋 폴더: 게임에 넣은 에셋이 있는 곳입니다. 에셋마다 폴더 하나, 동작마다 PNG 하나(<에셋>/<동작>.png)가 들어갑니다. PNG는 프레임을 가로로 이어 붙인 것입니다.',
  '게임 팔레트: aixel 팔레트를 고르면 게임 폴더의 palettes/aixel에 .gpl 사본을 씁니다. 「파일」은 예전 게임용으로, 게임 폴더에서 시작하는 .gpl 파일 경로를 적습니다. 앱에서 만든 에셋은 제작 팔레트로 검사하고 게임 팔레트와 색을 비교합니다.',
  '게임 화풍: 새 에셋부터 적용 · 만든 에셋 그대로 · aixel의 새 판은 「N판으로 갱신」을 누를 때 적용.',
  '에이전트: 기본 에이전트와 자동 실행, 알림은 모든 게임에 공통입니다. 계정, 실행 파일, 모델, 생각하는 깊이는 에이전트마다 정합니다.',
  '기본 에이전트: 에셋, 동작, 스킬 화면에서 “실행”을 누르면 이 에이전트가 일합니다. 실행할 때 다른 에이전트를 고를 수도 있습니다.',
  '확정하면 자동으로 이어서 실행: 확정, 후보 고르기, 다시 요청, 요청 저장 뒤 에이전트 차례가 되면 기본 에이전트를 바로 실행합니다. 끄면 “실행”을 직접 누릅니다.'
]

interface SettingsDialogProps {
  focusAgents?: boolean
  /** Opened from 게임 팔레트 설정 (an asset's palette card): its 게임 팔레트 tab first. */
  focusPalette?: boolean
  /** Opened from an asset folder notice: 「자세히」 opens on the asset folder field. */
  focusAssetFolder?: boolean
  gameId: string
  gameName: string
  /** App-wide Godot path. While it is unset the dialog sets it; otherwise it writes this game's override. */
  globalGodotPath: string | null
  godotImportNotice: ReactNode
  editingRoom: boolean
  onOpenRoom: (name: string, registered: boolean) => void
  onClose: () => void
}

/** Settings artboard: one modal dialog. Production fields save as you type. */
export function SettingsDialog({ focusAgents, focusPalette, focusAssetFolder, gameId, gameName, globalGodotPath, godotImportNotice, editingRoom, onOpenRoom, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const settingsHub = useAgentSettingsHub()
  const [view, setView] = useState<SettingsView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [characters, setCharacters] = useState<CharacterSizeReference[]>([])
  const [make, setMake] = useState<MakeForm | null>(null)
  const [paletteBusy, setPaletteBusy] = useState(false)
  const [paletteProblem, setPaletteProblem] = useState<string | null>(null)
  /** palettes.md 6절: an aixel palette (the default) or a .gpl file of the game, kept while games move over. */
  const [paletteSource, setPaletteSource] = useState<'aixel' | 'file'>('aixel')
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [gameBusy, setGameBusy] = useState(false)
  const [loadProblem, setLoadProblem] = useState<string | null>(null)
  const [gameProblem, setGameProblem] = useState<string | null>(null)
  const [genreNotice, setGenreNotice] = useState('')
  /** Raised when a library is linked in this window: the 게임 팔레트 tab, mounted since the window opened, reads again. */
  const [paletteRead, setPaletteRead] = useState(0)
  const displayName = useGameLabel() ?? view?.name ?? gameName
  const aixel = useAixelSettings({ gameId, gameName: displayName, onLinked: () => setPaletteRead((n) => n + 1) })
  const [godotPath, setGodotPath] = useState('')
  const moreRef = useRef<HTMLDetailsElement>(null)
  const assetFolderRef = useRef<HTMLInputElement>(null)
  const assetFolderShown = useRef(false)
  const savedGodotPath = useRef<string | null>(null)
  const unsaved = useRef<Partial<Form>>({})
  const save = useSaveQueue()
  const makeSave = useSaveQueue()
  const makeProblem = make === null ? null : tileSizeProblem(make)
  const sizeProblem = make === null ? null : heightProblem(make)
  const tile = make && validTileSize(Number(make.tileSize)) ? Number(make.tileSize) : DEFAULT_TILE_SIZE
  const ratios = Array.from({ length: Math.floor(MAX_HUMAN_HEIGHT / tile * 4) }, (_, i) => (i + 1) / 4)
    .filter((ratio) => validHumanHeight(ratio * tile))
  const ratio = make?.characterHeightRatio ? Number(make.characterHeightRatio) : null
  const rawHeight = ratio === null ? TEMPLATE_HUMAN_HEIGHT : tile * ratio
  const referenceHeight = make?.smoothHeight ? Number(make.smoothHeight) : evenCharacterHeight(rawHeight)
  const averageHeight = characters.length === 0 ? null
    : Math.round(characters.reduce((sum, character) => sum + character.height, 0) / characters.length * 10) / 10
  const showComparison = !makeProblem && !sizeProblem
  const ratioRange = `${ratios[0]}~${ratios.at(-1)}배`
  const tileHeightProblem = sizeProblem !== null && makeProblem === null
    ? `한 칸 ${tile}px에 기준 키 ${ratio}배를 쓰면 사람 키가 ${rawHeight}px입니다. 기준 키를 ${ratioRange}로 바꾸거나 기본값을 고르세요.`
    : null

  const load = useCallback(async () => {
    const [next, settings] = await Promise.all([window.wb.getSettings(gameId), window.wb.makerDefaults(gameId)])
    setView(next)
    setCharacters(settings.registeredCharacters ?? [])
    setForm(toForm(next.settings))
    setMake({ view: settings.view, smoothHeight: settings.smoothHeight?.toString() ?? '', floorThickness: String(settings.floorThickness ?? 0), tileSize: String(settings.tileSize ?? DEFAULT_TILE_SIZE), characterHeightRatio: settings.characterHeightRatio?.toString() ?? '' })
    setPaletteProblem(null)
    setPaletteSource(next.settings.palette !== null && !next.settings.aixelPalette ? 'file' : 'aixel')
    setGodotPath(next.godotPath ?? '')
    savedGodotPath.current = next.godotPath
    return [next, settings] as const
  }, [gameId])

  useEffect(() => {
    void load().catch((error: unknown) => setLoadProblem(errorText(error)))
  }, [load])

  useEffect(() => {
    const dialog = ref.current
    if (editingRoom) dialog?.close()
    else if (dialog && !dialog.open) dialog.showModal()
  }, [editingRoom])

  // Once the fields are there: open 「자세히」 and put the cursor in the asset folder field.
  const fieldsReady = view !== null && form !== null
  useEffect(() => {
    if (!focusAssetFolder || !fieldsReady || assetFolderShown.current || !moreRef.current) return
    assetFolderShown.current = true
    moreRef.current.open = true
    assetFolderRef.current?.focus()
  }, [focusAssetFolder, fieldsReady])

  /** What a second press does, once a save failed: that button pressed again goes on without saving. An edit takes it back. */
  const refused = useRef<string | null>(null)
  const edited = (): void => {
    if (refused.current === null) return
    refused.current = null
    setGameProblem(null)
  }

  const update = (patch: Partial<Form>): void => {
    if (!form) return
    edited()
    setForm(current => current && { ...current, ...patch })
    unsaved.current = { ...unsaved.current, ...patch }
    save.schedule(async () => {
      const fields = unsaved.current
      unsaved.current = {}
      if (!Object.keys(fields).length) return
      try {
        await window.wb.saveSettings(gameId, toSettings(fields))
      } catch (error) {
        unsaved.current = { ...fields, ...unsaved.current }
        throw error
      }
      setView(await window.wb.getSettings(gameId))
    })
  }

  const updateMake = (next: MakeForm): void => {
    edited()
    setMake(next)
    const height = next.smoothHeight === '' ? null : Number(next.smoothHeight)
    if (height !== null && !validPlannedHeight(height)) return
    if (tileSizeProblem(next) || heightProblem(next) || thicknessProblem(next)) return
    makeSave.schedule(async () => {
      const ratio = next.characterHeightRatio === '' ? null : Number(next.characterHeightRatio)
      const result = await window.wb.makerSaveGameSettings(gameId, next.view, Number(next.tileSize), ratio, next.view === 'quarter' ? Number(next.floorThickness) : undefined, height)
      if (!result.ok) throw new Error(result.problems.map((p) => p.message).join(' '))
    })
  }

  const setGamePalette = async (action: () => Promise<PalettePickResult | null>): Promise<void> => {
    setPaletteBusy(true)
    setPaletteProblem(null)
    try {
      const palette = await action()
      if (palette === null) return
      if (!palette.ok) {
        setPaletteProblem(palette.message)
        return
      }
      update({ palette: palette.file })
      await save.flush()
    } catch (e) {
      setPaletteProblem(errorText(e))
    } finally {
      setPaletteBusy(false)
    }
  }

  const acceptPalette = async (): Promise<void> => {
    setPaletteBusy(true)
    setPaletteProblem(null)
    try {
      await window.wb.saveSettings(gameId, {}, true)
      const next = await window.wb.getSettings(gameId)
      setView(next)
      setForm(current => current && { ...current, palette: next.settings.palette ?? '' })
    } catch (error) {
      setPaletteProblem(errorText(error))
    } finally {
      setPaletteBusy(false)
    }
  }

  const reloadPalette = async (): Promise<void> => {
    const next = await window.wb.getSettings(gameId)
    setView(next)
    setForm(current => current && { ...current, palette: next.settings.palette ?? '' })
  }

  // Godot path is written on blur / close, not per keystroke: a half-typed path must not become the global one.
  const pathWrite = useRef(Promise.resolve())
  const commitGodotPath = (): Promise<void> => {
    const path = godotPath.trim() || null
    // Blur and the next click can arrive before the first write settles.
    pathWrite.current = pathWrite.current.catch(() => undefined).then(async () => {
      if (path === savedGodotPath.current) return
      await window.wb.setGodotPath(globalGodotPath === null ? null : gameId, path === globalGodotPath ? null : path)
      savedGodotPath.current = path
    })
    return pathWrite.current
  }

  const pickGodotPath = async (): Promise<void> => {
    await commitGodotPath()
    const picked = await window.wb.pickGodotPath(globalGodotPath === null ? null : gameId)
    if (!picked) return
    setGodotPath(picked)
    savedGodotPath.current = picked
  }

  const settled = async (again: string): Promise<boolean> => {
    if (refused.current === again) {
      save.discard()
      makeSave.discard()
      return true
    }
    const results = await Promise.allSettled([commitGodotPath(), save.flush(), makeSave.flush()])
    const failure = results.find((result) => result.status === 'rejected')
    if (!failure) return true
    refused.current = again
    setGameProblem(`저장하지 못했습니다. ${errorText(failure.reason)} ${again}`)
    return false
  }

  const pickGamePath = (): Promise<void> => changeGame(async () => {
    if (!await settled('다시 누르면 저장하지 않고 폴더를 바꿉니다.')) return // pending edits belong to the current folder
    const picked = await window.wb.pickGamePath(gameId)
    if (!picked) return
    if ('problem' in picked) {
      setGameProblem(picked.problem)
      return
    }
    setGenreNotice('')
    unsaved.current = {}
    await load()
  })

  const changeGame = async (action: () => Promise<void>): Promise<void> => {
    setGameBusy(true)
    setGameProblem(null)
    try {
      await action()
    } catch (e) {
      setGameProblem(errorText(e))
    } finally {
      setGameBusy(false)
    }
  }

  const renameGame = async (name: string): Promise<void> => {
    await window.wb.renameGame(gameId, name)
    setView((current) => current && { ...current, name })
    setNameDraft(null)
  }

  const [visitedExport, setVisitedExport] = useState(false)
  const close = (): void => {
    void changeGame(async () => {
      if (await settled('다시 닫으면 저장하지 않고 닫습니다.')) onClose()
    })
  }
  const selectTab = (next: SettingsTab): void => {
    setHelp(false)
    if (next !== 'export') return setTab(next)
    void changeGame(async () => {
      await Promise.all([commitGodotPath(), save.flush(), makeSave.flush()])
      setVisitedExport(true)
      setTab(next)
    })
  }
  const [tab, setTab] = useState<SettingsTab>(focusAgents ? 'agent' : focusPalette ? 'palette' : 'game')
  const [help, setHelp] = useState(false)
  const paletteFields = form && view && <>
    {aixel.profileProblem && <p className="field-help" role="alert">{aixel.profileProblem}</p>}
    <div role="radiogroup" aria-label="게임 팔레트 출처" className="settings-agents">
      <label><input type="radio" name={`${id}-palette-source`} checked={paletteSource === 'aixel'} disabled={paletteBusy} onChange={() => setPaletteSource('aixel')} /> aixel 팔레트</label>
      <label><input type="radio" name={`${id}-palette-source`} checked={paletteSource === 'file'} disabled={paletteBusy} onChange={() => setPaletteSource('file')} /> 파일</label>
    </div>
    {paletteSource === 'aixel' ? <AixelPaletteField key={paletteRead} gameId={gameId} linked={view.settings.aixelPalette} disabled={paletteBusy} onUsed={reloadPalette} onLinkLibrary={aixel.pickLibrary}
      onWriteProfile={async () => profileWriteText(await window.wb.aixelWriteProfile(gameId), displayName)} /> : <>
    <label htmlFor={`${id}-palette`} className="field-label">게임 팔레트 파일</label>
    <input
      id={`${id}-palette`}
      type="text"
      className="input mono"
      value={form.palette}
      placeholder="palettes/game.gpl"
      disabled={paletteBusy}
      onChange={(e) => { setPaletteProblem(null); update({ palette: e.target.value }) }}
    />
    <div className="settings-agents">
      <Button disabled={paletteBusy} onClick={() => void setGamePalette(() => window.wb.makerPickPalette(gameId, true))}>팔레트 파일 고르기</Button>
    </div>
    </>}
  </>

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby={`${id}-title`}
      aria-describedby={help ? `${id}-desc` : undefined}
      onCancel={(e) => {
        e.preventDefault()
        if (!paletteBusy && !gameBusy) close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {godotImportNotice}
      <div className="settings-head">
        <div className="settings-title">
          <div className="eyebrow">게임 설정</div>
          <h2 id={`${id}-title`} className="h-section">
            {displayName}
          </h2>
        </div>
        <div className="settings-head-actions">
          <Button variant="icon" aria-label="설정 도움말" title="설정 도움말" pressed={help} icon={<Icon name="help" size={18} />} onClick={() => setHelp((open) => !open)} />
          <Button variant="icon" aria-label="닫기" title="닫기 (Esc)" icon={<Icon name="close" size={18} />} disabled={paletteBusy || gameBusy} onClick={close} />
        </div>
      </div>
      <div className="view-tabs settings-tabs" role="group" aria-label="설정 탭">
        {SETTINGS_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={!help && tab === item.id} disabled={gameBusy} onClick={() => selectTab(item.id)}>{item.label}</button>)}
      </div>
      {help && <section className="settings-help" aria-label="설정 도움말">
        <ul id={`${id}-desc`}>{SETTINGS_HELP.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>}

      {!help && !view && (loadProblem !== null
        ? <p className="settings-load" role="alert">게임 설정을 불러오지 못했습니다. {loadProblem}</p>
        : <p className="settings-load caption" role="status"><Spinner />게임 설정을 불러오는 중…</p>)}

      {view && form && (
        <div className="settings-grid" hidden={help || tab !== 'game'} inert={gameBusy}>
          <div className="field wide">
            <label htmlFor={`${id}-genre`} className="field-label">장르</label>
            <select id={`${id}-genre`} className="input" value={view.genre ?? ''} onChange={(e) => {
              const value = e.target.value
              setGenreNotice('')
              void changeGame(async () => {
                await Promise.allSettled([save.flush(), makeSave.flush()])
                if (!isGameGenre(value)) {
                  await window.wb.setGameGenre(gameId, null)
                  await load()
                  return
                }
                const [before, oldMake] = await Promise.all([window.wb.getSettings(gameId), window.wb.makerGameSettings(gameId)])
                await window.wb.setGameGenre(gameId, value)
                const [after, newMake] = await load()
                setGenreNotice(genreChanges(before, oldMake, after, newMake))
              })
            }}>
              <option value="">직접 정하기</option>
              {Object.entries(GAME_GENRES).map(([genre, preset]) => <option key={genre} value={genre}>{preset.label}</option>)}
            </select>
            {genreNotice && <p className="field-help" role="status">{genreNotice}</p>}
          </div>
          {/* 1-3: Godot and the aixel library are what a first run needs; they stay out of 「자세히」. */}
          <div className="field wide">
            <label htmlFor={`${id}-godot`} className="field-label">
              Godot 실행 파일
            </label>
            <div className="path-row">
              <input
                id={`${id}-godot`}
                type="text"
                className="input mono"
                value={godotPath}
                title={godotPath}
                onChange={(e) => { edited(); setGodotPath(e.target.value) }}
                onBlur={() => void commitGodotPath().catch((error: unknown) => setGameProblem(errorText(error)))}
              />
              <Button onClick={() => void changeGame(pickGodotPath)}>파일 고르기</Button>
            </div>
          </div>

          {view.pixelScreen && <div className="field wide">
            <span className="field-label">게임 화면 배율</span>
            {view.pixelScreen === 'available' && <Button disabled={gameBusy} onClick={() => void changeGame(async () => {
              await window.wb.alignPixelScreen(gameId, view.path)
              await load()
            })}>화면 배율 맞추기</Button>}
            {view.pixelScreen === 'enabled' && <>
              <label><input type="checkbox" checked={!!view.smoothScreen} disabled={gameBusy} onChange={event => {
                const smooth = event.currentTarget.checked
                void changeGame(async () => {
                  await window.wb.setSmoothScreen(gameId, view.path, smooth)
                  await load()
                })
              }} /> 매끄러운 그림 · 작은 창에도 화면 전체 맞추기</label>
              <label>글씨와 하트 <select disabled={gameBusy} value={view.hudSize ?? (view.smoothScreen ? 2 : 1)} onChange={event => {
                const size = Number(event.currentTarget.value)
                if (size !== 1 && size !== 2 && size !== 3) return
                void changeGame(async () => {
                  await window.wb.setHudSize(gameId, view.path, size)
                  await load()
                })
              }}>
                <option value={1}>작게</option><option value={2}>보통</option><option value={3}>크게</option>
              </select></label>
              <label><input type="checkbox" checked={!view.hideControls} disabled={gameBusy} onChange={event => {
                const hide = !event.currentTarget.checked
                void changeGame(async () => {
                  await window.wb.setHideControls(gameId, view.path, hide)
                  await load()
                })
              }} /> 조작 안내 계속 보이기</label>
              {view.hideControls && <p className="field-help">이동과 공격을 해 보면 안내가 사라집니다. F1로 다시 볼 수 있습니다.</p>}
              <p className="field-help">기준 화면 {(view.ownScreen ?? [480, 270]).join(' × ')}px · {view.smoothScreen ? '창에 맞춰 확대하거나 축소합니다.' : '창에 맞춰 정수 배율로 표시'}</p>
              {view.smoothAddonOld && <p className="field-help" role="alert">게임의 실행 애드온이 오래됐습니다. 화면 설정을 적용하려면 실행 애드온에서 「앱 것으로 바꾸기」를 누르세요.</p>}
            </>}
            {view.pixelScreen === 'custom' && <p className="field-help">project.godot에 지정된 화면 설정을 사용합니다.</p>}
          </div>}
          {aixel.library}
          <details ref={moreRef} className="wide">
            <summary>자세히</summary>
            <div className="settings-grid">
          <form className="field wide" onSubmit={(e) => {
            e.preventDefault()
            const name = nameDraft?.trim()
            if (name && name !== view.name) void changeGame(() => renameGame(name))
          }}>
            <label htmlFor={`${id}-game-name`} className="field-label">목록에 표시할 이름</label>
            <div className="path-row">
              <input id={`${id}-game-name`} className="input" type="text" value={nameDraft ?? view.name}
                onChange={(e) => setNameDraft(e.target.value)} required />
              <Button type="submit" disabled={!nameDraft?.trim() || nameDraft.trim() === view.name}>이름 바꾸기</Button>
            </div>
          </form>
          {view.ownScreen && view.ownScreen.join() !== [view.screen?.width, view.screen?.height].join()
            ? <p className="field-help wide">게임 화면 {view.ownScreen.join(' × ')}px</p>
            : view.screen && <p className="field-help wide">게임 화면 {view.screen.width} × {view.screen.height}px · {view.screen.scale}배</p>}
          {!help && tab === 'game' && <GameConnectionSettings key={gameId} gameId={gameId} />}
          <div className="field wide">
            <label htmlFor={`${id}-folder`} className="field-label">
              게임 폴더 <span className="field-required">필수</span>
            </label>
            <div className="path-row">
              <input
                id={`${id}-folder`}
                type="text"
                className="input mono"
                value={view.path.replace(/^\/(Users|home)\/[^/]+/, '~')}
                title={view.path}
                readOnly
                required
              />
              <Button icon={<Icon name="folder" />} disabled={gameBusy || paletteBusy} onClick={() => void pickGamePath()}>
                폴더 고르기
              </Button>
            </div>
          </div>


          {/* The profile writes by itself; its switch, writing by hand and the aixel app folder are details. */}
          {aixel.details}

          <div aria-hidden="true" className="settings-divider" />

          <div className="field">
            <label htmlFor={`${id}-chars`} className="field-label">
              에셋 폴더 (게임에 넣은 에셋이 있는 곳)
            </label>
            <input
              ref={assetFolderRef}
              id={`${id}-chars`}
              type="text"
              className="input mono"
              value={form.characterDir}
              onChange={(e) => update({ characterDir: e.target.value })}
            />
          </div>


          {make && <>
            <div className="field">
              <label htmlFor={`${id}-make-view`} className="field-label">제작 시점</label>
              <select id={`${id}-make-view`} aria-describedby={`${id}-make-view-help`} className="input" value={make.view} onChange={(e) => {
                const camera = CAMERA_VIEWS.find((v) => v.id === e.target.value)
                if (camera) updateMake({ ...make, view: camera.id })
              }}>
                {CAMERA_VIEWS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
              <p id={`${id}-make-view-help`} className="field-help">{view.genre === 'top-shooter' && make.view === 'top-down' ? '새 캐릭터는 정면으로 그립니다.' : '탑다운에서 캐릭터 제작 방향을 따로 정할 수 있습니다.'}</p>
            </div>
            <div className="field">
              <label htmlFor={`${id}-tile-size`} className="field-label">한 칸 크기 (px)</label>
              <input id={`${id}-tile-size`} className="input number" type="number" min={8} max={64} step={make.view === 'quarter' ? 2 : 1}
                aria-invalid={makeProblem !== null || tileHeightProblem !== null} aria-describedby={`${id}-tile-help`} value={make.tileSize}
                onChange={(e) => updateMake({ ...make, tileSize: e.target.value })} />
              <p id={`${id}-tile-help`} className="field-help" aria-live="polite">
                {makeProblem ?? tileHeightProblem ?? (makeSave.state.kind === 'error' ? makeSave.state.message : '')}
              </p>
            </div>
            {make.view === 'quarter' && <div className="field">
              <label htmlFor={`${id}-floor-thickness`} className="field-label">바닥 두께 (px)</label>
              <input id={`${id}-floor-thickness`} className="input number" type="number" min={0} max={64} step={1}
                aria-invalid={thicknessProblem(make)} aria-describedby={`${id}-floor-help`} value={make.floorThickness}
                onChange={(e) => updateMake({ ...make, floorThickness: e.target.value })} />
              <p id={`${id}-floor-help`} className="field-help" aria-live="polite">
                {thicknessProblem(make) ? '바닥 두께는 0–64px 정수로 정하세요.' : '옆면이 있는 타일셋의 바닥과 벽 밑단에 적용합니다. 0이면 두께가 사라집니다. 기존 방은 다시 게임에 넣어 주세요.'}
              </p>
            </div>}
            {make.view === 'quarter' && <div className="field wide">
              <label><input type="checkbox" checked={!!view.quarterWalk} disabled={gameBusy} onChange={event => {
                const quarterWalk = event.currentTarget.checked
                void changeGame(async () => {
                  await window.wb.setQuarterWalk(gameId, view.path, quarterWalk)
                  setView(current => current && { ...current, quarterWalk })
                })
              }} /> 비스듬히 걸을 때 바닥 선 따라가기</label>
              <svg width="184" height="84" viewBox="0 0 184 84" role="img" aria-label="오른쪽과 아래를 함께 누르면 켰을 때 바닥 선을 따라 걷고, 껐을 때 45도로 걷습니다.">
                <path d="M10 32 66 4 122 32 66 60Z M38 18 94 46 M38 46 94 18" fill="none" stroke="currentColor" opacity=".25" />
                <circle cx="10" cy="32" r="3" fill="currentColor" />
                <g fill="currentColor" fontSize="12">
                  <g opacity={view.quarterWalk ? 1 : 0.6}>
                    <path d="M10 32 66 60 M57 61 66 60 62 52" stroke="currentColor" strokeWidth="2" fill="none" />
                    <text x="74" y="63">켬 · 바닥 선</text>
                  </g>
                  <g opacity={view.quarterWalk ? 0.6 : 1}>
                    <path d="M10 32 54 76" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
                    <path d="M45 74 54 76 52 67" stroke="currentColor" strokeWidth="2" fill="none" />
                    <text x="62" y="81">끔 · 45°</text>
                  </g>
                </g>
              </svg>
              <p className="field-help">예전 방은 앱에서 다시 실행하세요. 옛 실행 코드로 열면 45도로 걷습니다.</p>
            </div>}
            {(view.smoothScreen || make.smoothHeight !== '') && <div className="field">
              <label htmlFor={`${id}-smooth-height`} className="field-label">캐릭터 기준 키 (px)</label>
              <input id={`${id}-smooth-height`} className="input" type="number" min={1} max={SCREEN_SIZE.max} value={make.smoothHeight} placeholder={String(referenceHeight)}
                aria-invalid={!validPlannedHeight(referenceHeight)} onChange={e => updateMake({ ...make, smoothHeight: e.target.value })} />
              <p className="field-help">{validPlannedHeight(referenceHeight) ? '방과 2D·3D 보관함에서 씁니다. 비우면 도트 aixel 기준 키를 함께 씁니다.' : `1~${SCREEN_SIZE.max}px의 정수로 정하세요.`}</p>
            </div>}
            <div className="field">
              <label htmlFor={`${id}-character-height`} className="field-label">{view.smoothScreen || make.smoothHeight !== '' ? '도트 aixel 기준 키' : '캐릭터 기준 키'}</label>
              <select id={`${id}-character-height`} className="input"
                aria-invalid={sizeProblem !== null} aria-describedby={`${id}-character-height-help`} value={make.characterHeightRatio}
                onChange={(e) => updateMake({ ...make, characterHeightRatio: e.target.value })}>
                <option value="">기본값 · 사람 {TEMPLATE_HUMAN_HEIGHT}px</option>
                {ratio !== null && !ratios.includes(ratio) && <option value={ratio} disabled>{ratio}배 · {rawHeight}px (범위 밖)</option>}
                {ratios.map((value) => <option key={value} value={value}>{value}배 · 사람 {evenCharacterHeight(value * tile)}px</option>)}
              </select>
              <div id={`${id}-character-height-help`} className="field-help" aria-live="polite">
                <p>{sizeProblem ?? heightHelp(ratio, tile)}</p>
                {showComparison && referenceHeight < TEMPLATE_HUMAN_HEIGHT &&
                  <p>{SMALL_CHARACTER_HEIGHT_NOTICE}</p>}
                {showComparison && averageHeight !== null &&
                  <p>등록 캐릭터 평균 {averageHeight}px · 사람 기준 키 {referenceHeight}px ({heightDifference(referenceHeight, averageHeight, '평균')})</p>}
                {characters.length > 0 && <details>
                  <summary>등록 캐릭터의 키 보기 ({characters.length})</summary>
                  <ul>{characters.map((character) => <li key={character.name}>
                    {character.title} · {character.height}px · {formatHeightRatio(character.height, tile)}
                    {showComparison && ` · ${heightDifference(character.height, referenceHeight, '기준')}`}
                  </li>)}</ul>
                </details>}
              </div>
            </div>
          </>}
            </div>
          </details>
        </div>
      )}
      {view && form && visitedExport && <div className="settings-grid" hidden={help || tab !== 'export'}>
        <GameExport key={gameId + ':' + view.path} gameId={gameId} active={tab === 'export' && !editingRoom}
          onOpenRoom={(name, registered) => void changeGame(async () => {
            await flushPendingSaves()
            onOpenRoom(name, registered)
          })} />
        <ExportExclusions key={view.path} gameId={gameId} />
      </div>}
      {view && form && <div className="settings-grid" hidden={help || tab !== 'agent'}>
        <AgentSettingsFields focusAgents={focusAgents} onSaved={settingsHub.saved} />
      </div>}
      {view && form && (
        <div className="settings-grid" hidden={help || tab !== 'palette'}>
          <section className="field wide" aria-label="게임 팔레트">
            {!view.suggestFirstPalette && paletteFields}
            {paletteProblem && <p className="field-help" role="alert">{paletteProblem}</p>}
            <div className="settings-palette" aria-live="polite">
              {!form.palette.trim() ? (
                view.paletteSuggestion ? <>
                  <p className="caption">첫 캐릭터 디자인에서 뽑은 {view.paletteSuggestion.length}색입니다.</p>
                  <PaletteColors colors={view.paletteSuggestion} />
                  <Button disabled={paletteBusy || save.state.kind === 'saving'} onClick={() => void acceptPalette()}>이 팔레트로</Button>
                </> : <p className="caption">{view.suggestFirstPalette
                  ? '첫 캐릭터 디자인을 확정하면 게임 팔레트를 제안합니다.'
                  : '게임 팔레트를 정하지 않았습니다.'}</p>
              ) : form.palette.trim() !== view.settings.palette ? (
                <p className="caption"><Spinner />팔레트를 읽는 중…</p>
              ) : view.paletteIssue ? (
                <p className="caption">{view.paletteIssue} · 파일 경로와 내용을 확인해 주세요.</p>
              ) : (
                <>
                  <p className="caption">{view.paletteSwatches.length}색</p>
                  <PaletteColors colors={view.paletteSwatches} />
                </>
              )}
            </div>
            {view.suggestFirstPalette && <details>
              <summary>직접 정하기</summary>
              <div className="field">{paletteFields}</div>
            </details>}
          </section>
        </div>
      )}

      {view && <div className="settings-grid" hidden={help || tab !== 'style'}>
        <section className="field wide" aria-label="게임 화풍">
          <AixelStyleField key={paletteRead} gameId={gameId} chosen={view.settings.aixelStyle} disabled={gameBusy}
            onUsed={async () => setView(await window.wb.getSettings(gameId))} onLinkLibrary={aixel.pickLibrary}
            onWriteProfile={async () => profileWriteText(await window.wb.aixelWriteProfile(gameId), displayName)} />
        </section>
      </div>}

      <div className="settings-foot">
        {gameProblem ? <p className="caption" role="alert">{gameProblem}</p>
          : save.state.kind === 'error' ? <p className="caption" role="alert">{save.state.message}</p>
          : <p className="caption">{tab === 'game' ? '' : '자동 저장'}</p>}
        <Button disabled={paletteBusy || gameBusy} onClick={close}>닫기</Button>
      </div>
    </dialog>
  )
}
