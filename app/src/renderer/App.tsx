import { duplicateGameLabels } from '../shared/gameLabels'
import { GameLabel, useGameLabel } from './gameLabel'
import { queuePositionLabel } from '../shared/agents'
import { Activity, Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { readTab, type AddGameResult, type AppStateView, type GameView, type StageTarget, type TabId } from '../shared/types'
import type { AssetLocation } from './assets/AssetsTab'
import { FLUSH_SAVES_MS, type NewGameRequest, type OpenDelivery, type PlannedRooms } from '../shared/openRequest'
import { AssetsMenu, type AssetsRoute } from './assets/home/AssetsMenu'
import { RoomEditorActive } from './assets/maker/RoomEditor'
import type { ListMemory } from './assets/home/AssetsHome'
import type { NewAssetLeaveGuard } from './assets/home/NewAsset'
import type { PlayOpen } from './assets/play/PlayLibrary'
import { LogicTab, SkillsTab, type SkillsMode } from './gym/GymTab'
import type { ExperimentFocus } from './skills/AttemptStage'
import { installAppControl, registerNavigator, type Navigator } from './control/appControl'
import { GuideDialog, type MenuTarget } from './guide/GuideDialog'
import { errorText } from './input'
import { SettingsDialog } from './settings/SettingsDialog'
import { flushPendingSaves } from './wb/pendingSaves'
import { AgentSettingsContext, createAgentSettingsHub } from './wb/AgentSettingsContext'
import { SessionMemoryContext, createSessionMemory } from './wb/SessionMemoryContext'
import { PlannedGameDialog } from './start/PlannedGameDialog'
import { PlannedRoomsDialog } from './start/PlannedRoomsDialog'
import { StartScreen } from './start/StartScreen'
import { TodoContext } from './todo/TodoContext'
import { watchTodo } from './todo/watchTodo'
import { TodoTab, useTodo } from './todo/TodoTab'
import { CleanupTab } from './cleanup/CleanupTab'
import { AssetRemovalProvider } from './assets/removal/AssetRemoval'
import type { RemovalPlace } from '../shared/assetRemoval'
import type { CheckPlace } from '../shared/gameCheck'
import { Button, HelpPanel, HelpProvider, Icon, Spinner, useHelpState, type GuideTopic, type ScreenHelp } from './ui'
import { Dropdown } from './ui/Dropdown'
import { ShellNotices, type ShellNotice } from './ShellNotices'
import './shell.css'

const MENU: readonly { id: TabId; label: string }[] = [
  { id: 'todo', label: '할 일' },
  { id: 'assets', label: '에셋' },
  { id: 'skills', label: '스킬·이펙트' },
  { id: 'logic', label: '검사' },
  { id: 'cleanup', label: '정리' }
]

/** What "?" shows on a screen that gives no help of its own: where the full guide opens for that menu. */
const MENU_HELP: Record<TabId | 'start', ScreenHelp> = {
  // Before a game is added: what comes after 「게임 폴더 추가」 (the start screen already says what each folder gives).
  start: { items: [
    '게임 폴더 추가 → 게임 설정에서 aixel 보관함 고르기 → 「할 일」에서 aixel에서 가져오기 또는 새 방'
  ], topic: 'start' },
  todo: { items: [], topic: 'start' },
  assets: { items: [], topic: 'make' },
  skills: { items: [], topic: 'skill' },
  logic: { items: [], topic: 'gym' },
  cleanup: { items: [], topic: 'start' }
}

/** How a menu was entered from another screen; `key` remounts it with these values. */
interface SkillsEntry { key: number; mode: SkillsMode; play: PlayOpen | null; asset: AssetLocation | null; character: string | null }

/** One thin top bar (할 일 · 에셋 · 스킬·이펙트 · 로직 검사 · 정리); each menu owns its own navigation. */
export function App() {
  const [state, setState] = useState<AppStateView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gameId, setGameId] = useState<string | null>(null)
  const [savedTab, setTab] = useState<TabId | null>(null)
  /** 에셋 (2026-11-14): which of the new asset screens is open; `key` remounts it. */
  const [assetsRoute, setAssetsRoute] = useState<{ key: number; route: AssetsRoute }>({ key: 0, route: { view: 'home' } })
  /** The asset the app reopened on is a room, so it opens as part of 「방」. */
  const [launchRoom, setLaunchRoom] = useState(false)
  const showLaunchRoom = useCallback(() => setLaunchRoom(true), [])
  /** What screens keep across their remounts while the app is open. */
  const [memory] = useState(createSessionMemory)
  /** 에셋 목록's search, filter and last card per game, kept while its screens remount. */
  const listMemory = memory.slot('asset-list', () => new Map<string, ListMemory>())
  const memoryOf = (id: string): ListMemory => {
    const found = listMemory.get(id) ?? { query: '', filter: 'all', card: null }
    listMemory.set(id, found)
    return found
  }
  const [skillsEntry, setSkillsEntry] = useState<SkillsEntry>({ key: 0, mode: 'library', play: null, asset: null, character: null })
  const [logicFocus, setLogicFocus] = useState<{ key: number; scene: string | null }>({ key: 0, scene: null })
  const [managing, setManaging] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'agent' | 'palette' | 'assetFolder'>(false)
  // Keep the return route and settings form while the normal room screen is in use.
  const [exportRoute, setExportRoute] = useState<AssetsRoute | null>(null)
  const backToExport = () => void flushPendingSaves().then(() => setExportRoute(null))
  /** The full guide, opened from the help panel at that screen's topic. */
  const [guideOpen, setGuideOpen] = useState<{ topic: GuideTopic } | null>(null)
  /** Workbench MCP asked to show an experiment attempt. */
  const [experimentFocus, setExperimentFocus] = useState<ExperimentFocus | null>(null)
  /** Why the folder picked in 게임 추가 was not added. */
  const [addProblem, setAddProblem] = useState<string | null>(null)
  const hintId = useId()
  const stateRead = useRef(0)
  const [attention, setAttention] = useState<Record<string, number>>({})
  const newAssetLeaveGuard: NewAssetLeaveGuard = useRef(null)

  const leaveNewAsset = useCallback((action: () => void): void => {
    const guard = newAssetLeaveGuard.current
    if (guard) guard(action)
    else action()
  }, [])

  const refresh = useCallback(async () => {
    const read = ++stateRead.current
    try {
      const next = await window.wb.getState()
      if (read !== stateRead.current) return
      setState(next)
      setError(null)
      setGameId((current) => current ?? next.last.gameId)
      setTab((current) => current ?? readTab(next.last.tab))
    } catch (e) {
      if (read === stateRead.current) setError(errorText(e))
    }
  }, [])

  // Any change can move a sidebar count, so every event refetches the app state.
  useEffect(() => {
    void refresh()
    const off = window.wb.onChanged(() => void refresh())
    window.addEventListener('focus', refresh)
    return () => {
      off()
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  const [openRequest, setOpenRequest] = useState<OpenDelivery | null>(null)
  const [openProblem, setOpenProblem] = useState<string | null>(null)
  /** 기획판이 보낸 「새 게임」: nothing is made until its button is pressed. */
  const [plannedGame, setPlannedGame] = useState<NewGameRequest | null>(null)
  /** 기획판이 보낸 「빈 방」, asked over that game's map. */
  const [plannedRooms, setPlannedRooms] = useState<PlannedRooms | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  useEffect(() => {
    let active = true
    const take = (): void => {
      if (!active) return
      void window.wb.takeOpenRequest().then((request) => {
        if (active && request) setOpenRequest(request)
      }).catch((error: unknown) => {
        if (active) setOpenProblem(errorText(error))
      })
    }
    const off = window.wb.onOpenRequest(take)
    queueMicrotask(take)
    return () => { active = false; off() }
  }, [])

  const stateReady = state !== null
  useEffect(() => {
    if (!openRequest || !stateReady || importBusy) return
    if ('problem' in openRequest) {
      setOpenProblem(openRequest.problem)
      setOpenRequest(null)
      return
    }
    // A dialog over the screen in use: nothing there is left until the game is made.
    if ('screen' in openRequest && openRequest.screen === 'new-game') {
      setOpenProblem(null)
      setPlannedGame(openRequest)
      setOpenRequest(null)
      return
    }
    let active = true
    let timeout: ReturnType<typeof setTimeout>
    void Promise.race([
      flushPendingSaves(),
      new Promise((resolve) => { timeout = setTimeout(resolve, FLUSH_SAVES_MS) })
    ]).then(() => {
      clearTimeout(timeout)
      if (!active) return
      setOpenRequest(null)
      leaveNewAsset(() => {
        setOpenProblem(null)
        setExportRoute(null)
        setSettingsOpen(false)
        setExperimentFocus(null)
        setGameId(openRequest.gameId)
        if ('screen' in openRequest) {
          const { gameId } = openRequest
          const room = openRequest.screen === 'game' ? openRequest.room : undefined
          if (openRequest.screen === 'new-rooms') setPlannedRooms(openRequest)
          setTab('assets')
          setAssetsRoute((current) => ({ key: current.key + 1, route: !room ? { view: 'rooms' }
            : room.registered ? { view: 'registered', name: room.name, location: null, roomList: true } : { view: 'make', char: room.name, roomList: true } }))
          void window.wb.setLast({ gameId, tab: 'assets', item: null })
          return
        }
        setTab('assets')
        setAssetsRoute((current) => ({ key: current.key + 1, route: {
          view: 'aixel-import', focus: openRequest.assetId, requestedVersion: openRequest.exportVersion, library: openRequest.library,
          returnTo: { view: 'home' }, fromLabel: 'aixel에서 열었습니다', backLabel: '에셋으로 돌아가기'
        } }))
        void window.wb.setLast({ gameId: openRequest.gameId, tab: 'assets', item: null })
      })
    })
    return () => { active = false; clearTimeout(timeout) }
  }, [openRequest, stateReady, importBusy, leaveNewAsset])

  const tab = savedTab ?? 'todo'
  const games = state?.games ?? []
  const gameLabels = duplicateGameLabels(games)
  const game = games.find((g) => g.id === gameId) ?? games[0] ?? null
  const openGameId = game?.id ?? null
  useLayoutEffect(() => {
    void window.wb.setOpenGame(openGameId).catch((error: unknown) => console.warn('게임 파일을 감시하지 못했습니다.', error))
  }, [openGameId])
  useEffect(() => {
    if (openGameId !== null) void refresh()
  }, [openGameId, refresh])
  useEffect(() => {
    if (game?.pathExists !== false) return
    setExportRoute(null)
    setSettingsOpen(false)
  }, [game?.pathExists])
  useEffect(() => {
    setAttention({})
    const readers = state?.games.filter((project) => project.pathExists && project.id !== openGameId)
      .map(({ id }) => watchTodo(() => window.wb.attentionCount(id), (count) => {
        setAttention((current) => ({ ...current, [id]: count ?? 0 }))
      }))
    return () => readers?.forEach((reader) => reader.stop())
  }, [state, openGameId])
  const { todo, reviewCount, refresh: refreshTodo } = useTodo(game?.pathExists ? game.id : null, tab === 'todo')

  const go = (nextGameId: string, nextTab: TabId): void => {
    // A menu opens at its start (the asset or skill library), as the asset tab always did.
    if (nextTab === 'assets') setAssetsRoute((r) => ({ key: r.key + 1, route: { view: 'home' } }))
    if (nextTab === 'skills') setSkillsEntry((e) => ({ key: e.key + 1, mode: 'library', play: null, asset: null, character: null }))
    if (nextTab === 'logic') setLogicFocus((f) => ({ key: f.key + 1, scene: null }))
    // The attempt the AI opened was shown once; a menu opens its own start.
    setExperimentFocus(null)
    setGameId(nextGameId)
    setTab(nextTab)
    void window.wb.setLast({ gameId: nextGameId, tab: nextTab, item: null })
  }

  const [returnReview, setReturnReview] = useState<{ gameId: string; key: string } | null>(null)
  const openFullRoom = (char: string, key: string): void => {
    if (!game) return
    setReturnReview({ gameId: game.id, key })
    setAssetsRoute((current) => ({ key: current.key + 1, route: { view: 'make', char, fromTodo: true } }))
    setTab('assets')
  }
  const toAssets = (location: AssetLocation | null, make: string | null = null, newRequest = 0): void => {
    const route: AssetsRoute = newRequest > 0 ? { view: 'aixel-import', focus: null, returnTo: { view: 'home' }, fromLabel: '그림과 동작 가져오기', backLabel: '에셋 목록으로 돌아가기' } : make !== null ? { view: 'make', char: make } : location ? { view: 'registered', name: location.name, location } : { view: 'home' }
    setAssetsRoute((r) => ({ key: r.key + 1, route }))
    setTab('assets')
  }
  // 「… 동작 만드는 곳 보기」 opens the character's motions in aixel; a character without an aixel ID goes to its
  // asset screen, which says to move it to aixel first.
  const [aixelNotice, setAixelNotice] = useState<{ text: string; problem: boolean } | null>(null)
  const [godotImportProblems, setGodotImportProblems] = useState<Record<string, string | null>>({})
  const godotImportProblem = game ? godotImportProblems[game.id] : null
  useEffect(() => window.wb.onAixelGodotImportFailed(({ gameId, message }) => {
    setGodotImportProblems((current) => ({ ...current, [gameId]: message }))
  }), [])
  const [godotImportWaits, setGodotImportWaits] = useState<Record<string, number>>({})
  useEffect(() => window.wb.onGodotImportWait(({ gameId, waiting }) => {
    setGodotImportWaits((current) => ({ ...current, [gameId]: Math.max(0, (current[gameId] ?? 0) + (waiting ? 1 : -1)) }))
  }), [])
  const godotImportNotice = game?.pathExists && godotImportWaits[game.id] > 0
    ? <p role="status" className="shell-import-wait">새 그림 Godot에 가져오는 중</p>
    : null
  const aixelNoticeTimer = useRef<number | undefined>(undefined)
  const toCharacter = (name: string, newSkill = false): void => {
    setAssetsRoute((r) => ({ key: r.key + 1, route: { view: 'registered', name, location: null, ...(newSkill && { newSkill: { current: true } }) } }))
    setTab('assets')
  }
  const onRequestMotion = (character: string, motion: string): void => {
    const toAsset = (): void => toCharacter(character)
    if (!game) return toAsset()
    window.clearTimeout(aixelNoticeTimer.current)
    setAixelNotice({ text: 'aixel을 여는 중…', problem: false })
    void window.wb.aixelOpen(game.id, { screen: 'motions', character, motion }).then((result) => {
      if (result.status === 'not-managed') { setAixelNotice(null); return toAsset() }
      const problem = result.status === 'problem'
      setAixelNotice({ text: result.message, problem })
      if (!problem) aixelNoticeTimer.current = window.setTimeout(() => setAixelNotice(null), 6000)
    }, (e: unknown) => setAixelNotice({ text: errorText(e), problem: true }))
  }
  const toSkills = (mode: SkillsMode, play: PlayOpen | null, asset: AssetLocation | null = null, character: string | null = null): void => {
    setSkillsEntry((e) => ({ key: e.key + 1, mode, play, asset, character }))
    // navigation.open sets the focus again right after this, for the attempt it opens.
    setExperimentFocus(null)
    setTab('skills')
  }
  /** 게임에서 빼기: the screen where a use is cleared. */
  const toUse = (place: RemovalPlace): void => {
    if (place.view === 'asset') toCharacter(place.name)
    if (place.view === 'skill') toSkills('library', { kind: 'skill', id: place.id })
    if (place.view !== 'room' && place.view !== 'game-screen') return
    const route: AssetsRoute = place.view === 'game-screen' ? { view: 'game-screen', roomList: true }
      : place.registered ? { view: 'registered', name: place.name, location: null, roomList: true, initialRoomTool: 'place' }
        : { view: 'make', char: place.name, roomList: true, initialRoomTool: 'place' }
    setAssetsRoute((r) => ({ key: r.key + 1, route }))
    setTab('assets')
  }
  const toLogic = (scene: string | null): void => {
    setLogicFocus((f) => ({ key: f.key + 1, scene }))
    setTab('logic')
  }

  /** 게임 검사: the screen where a finding is put right. */
  const toFinding = (place: CheckPlace): void => {
    if (place.view === 'palette') return setSettingsOpen('palette')
    if (place.view === 'effect') return toSkills('library', { kind: 'effect', id: place.id })
    const route: AssetsRoute = place.view === 'map' ? { view: 'rooms', at: place }
      : place.view === 'import' ? { view: 'aixel-import', focus: place.assetId, returnTo: { view: 'check' }, fromLabel: '게임 검사에서 열었습니다', backLabel: '게임 검사로 돌아가기' }
        : place.view === 'sound' ? { view: 'sound', id: place.id }
          : place.view === 'room' && !place.registered ? { view: 'make', char: place.name, fromCheck: true }
            : { view: 'registered', name: place.name, fromCheck: true, location: place.view === 'asset' && place.motion !== undefined ? { name: place.name, motion: place.motion, frame: place.frame ?? 0, side: 'checks', gamePalette: place.gamePalette } : null }
    setAssetsRoute((r) => ({ key: r.key + 1, route }))
    setTab('assets')
  }

  // A new game opens its settings right away (Settings.dc.html): only the folder is required.
  const addGame = async (): Promise<void> => {
    setAddProblem(null)
    let added: AddGameResult
    try {
      added = await window.wb.addGame()
    } catch (e) {
      setAddProblem(errorText(e))
      return
    }
    if (added === null) return
    if ('problem' in added) {
      setAddProblem(added.problem)
      return
    }
    await showAdded(added)
  }

  const showAdded = async (added: { game: GameView; warning?: string }): Promise<void> => {
    await refresh()
    go(added.game.id, tab)
    setAddProblem(added.warning ?? null)
    setSettingsOpen(true)
  }

  const removeGame = async (id: string, listOnly?: true): Promise<void> => {
    if (await window.wb.removeGame(id, listOnly) === false) return
    setManaging(false)
    setAddProblem(null)
    const next = games.find((entry) => entry.id !== id)
    if (next) go(next.id, tab)
    else setGameId(null)
    await refresh()
  }

  const initialCharacter = game && state?.last.gameId === game.id && state.last.tab === 'assets' ? state.last.item : null
  const launchRoute: AssetsRoute | null = assetsRoute.key === 0 && initialCharacter
    ? { view: 'registered', name: initialCharacter, location: null, ...(launchRoom ? { roomList: true as const } : {}) } : null

  // Workbench MCP: app-control commands reach the same navigation a person uses (see control/appControl.ts).
  const screen = (): ReturnType<Navigator['screen']> =>
    ({ tab: game ? tab : null, gameId: game?.id ?? null })
  const navigation = useRef<Navigator>({ screen, open: () => undefined, closeGuide: () => undefined })
  navigation.current = {
    screen,
    open: (target: StageTarget) => leaveNewAsset(() => {
      if (game?.id !== target.gameId || tab !== 'skills') {
        setGameId(target.gameId)
        toSkills('experiments', null)
        void window.wb.setLast({ gameId: target.gameId, tab: 'skills', item: null })
      }
      setExperimentFocus({ ...target, nonce: Date.now() })
    }),
    // The help panel the guide was opened from closes with it: an attempt shown by the AI gets the whole width.
    closeGuide: () => { setGuideOpen(null); help.close() }
  }
  useEffect(() => registerNavigator({ screen: () => navigation.current.screen(), open: (target) => navigation.current.open(target), closeGuide: () => navigation.current.closeGuide() }), [])
  // 바꾸기 beside where a run goes opens 설정 on its 에이전트 part.
  const [agentSettings] = useState(() => createAgentSettingsHub(() => setSettingsOpen('agent')))
  useEffect(() => installAppControl(), [])

  const running = todo?.items.filter((item) => item.group === 'running' && item.queued === undefined).length ?? 0
  const queued = todo?.items.flatMap((item) => item.queued !== undefined ? [item.queued] : []) ?? []
  const waiting = queued.length
  const firstQueued = queued.find((position) => position.game === 1)
  const otherRunning = games.reduce((count, project) => count + (project.id === game?.id ? 0 : project.runningAgentCount), 0)
  const onlyOtherRunning = running === 0 && otherRunning > 0
  const counts = game ? { ...attention, [game.id]: reviewCount } : attention
  const openGuide = useCallback((topic: GuideTopic) => setGuideOpen({ topic }), [])
  const shownRoute = launchRoute ?? assetsRoute.route
  /** A top menu, or 방 (the asset tab's room list); the guide's 「… 열기」 buttons open them the same way. */
  const openMenu = (next: MenuTarget): void => {
    if (!game || (next === 'rooms' && tab === 'assets' && shownRoute.view === 'rooms')) return
    leaveNewAsset(() => {
      go(game.id, next === 'rooms' ? 'assets' : next)
      if (next === 'rooms') setAssetsRoute((current) => ({ key: current.key + 1, route: { view: 'rooms' } }))
    })
  }
  const roomMenuActive = game && tab === 'assets' && (shownRoute.view === 'rooms' ||
    ('roomList' in shownRoute && shownRoute.roomList))
  const help = useHelpState(MENU_HELP[game ? tab : 'start'], openGuide)
  const assets = (route: AssetsRoute, fromExport: boolean) => game && <AssetsMenu
    key={fromExport ? 'export' : `${game.id}-${assetsRoute.key}`} gameId={game.id} route={route} onImportBusy={setImportBusy}
    leaveGuard={newAssetLeaveGuard} onRoomShown={fromExport ? undefined : showLaunchRoom} memory={memoryOf(game.id)}
    onBackToExport={fromExport ? backToExport : undefined} onBackToTodo={() => go(game.id, 'todo')}
    onRoute={fromExport ? setExportRoute : (next) => next.view === 'check' ? toLogic(null) : setAssetsRoute((r) => ({ key: r.key + 1, route: next }))}
    onGym={(location) => toSkills('effects', null, location)} onSkills={fromExport ? undefined : () => toSkills('library', null)}
    onOpenSkill={fromExport ? undefined : (id, character) => toSkills('library', { kind: 'skill', id }, null, character)} onRequestMotion={onRequestMotion}
    onOpenSettings={fromExport ? backToExport : (tab) => setSettingsOpen(tab ?? true)} />

  // One of the game's own notices at a time, under what was asked from outside.
  const gameNotice: ShellNotice | null = game && addProblem ? { id: 'add', text: addProblem, role: 'alert', onClose: () => setAddProblem(null) }
    : !game?.pathExists ? null
      : godotImportProblem ? { id: 'import', text: godotImportProblem, role: 'alert', onClose: () => setGodotImportProblems((current) => ({ ...current, [game.id]: null })) }
        : aixelNotice ? { id: 'aixel', text: aixelNotice.text, role: aixelNotice.problem ? 'alert' : 'status', onClose: () => setAixelNotice(null) } : null
  const notices: ShellNotice[] = [
    ...openProblem ? [{ id: 'open', text: openProblem, role: 'alert' as const, onClose: () => setOpenProblem(null) }] : [],
    ...gameNotice ? [gameNotice] : []
  ]

  return (
    <AgentSettingsContext.Provider value={agentSettings}><SessionMemoryContext.Provider value={memory}><HelpProvider value={help}><GameLabel.Provider value={game ? gameLabels.get(game.id) : undefined}><div className="app">
      {exportRoute ? <header className="topbar">게임 설정 · 내보내기</header> : <header className="topbar">
        <div className="wordmark">Workbench</div>
        <nav aria-label="주 메뉴" className="tabs">
          {/* 3-12: 방 right after 에셋, the way a first game is made; 검사 and 정리 last. */}
          {MENU.map((item) => <Fragment key={item.id}>
            <button type="button" className="tab" aria-current={game && tab === item.id && (item.id !== 'assets' || !roomMenuActive) ? 'page' : undefined} disabled={!game}
              onClick={() => game && leaveNewAsset(() => go(game.id, item.id))}>
              {item.label}
              {item.id === 'todo' && reviewCount > 0 && <span className="tab-count" aria-label={`내가 확인할 것 ${reviewCount}건`}>{reviewCount}</span>}
            </button>
            {item.id === 'assets' && <button type="button" className="tab" aria-current={roomMenuActive ? 'page' : undefined} disabled={!game}
              onClick={() => openMenu('rooms')}>방</button>}
          </Fragment>)}
        </nav>
        <div className="topbar-actions">
          {!game && (
            <span id={hintId} className="topbar-hint">
              게임을 추가하면 켜집니다
            </span>
          )}
          {game && running + waiting + otherRunning > 0 && <span className="topbar-hint" role="status">
            {running + otherRunning > 0 && <Spinner />}
            {onlyOtherRunning ? `다른 게임에서 에이전트 ${otherRunning}건 작업 중` : `에이전트 ${running}건 작업 중`}
            {waiting > 0 ? ` · 대기 ${waiting}건${firstQueued ? ` · ${queuePositionLabel(firstQueued)}` : ''}` : ''}
            {otherRunning > 0 && !onlyOtherRunning ? ` · 다른 게임 ${otherRunning}건` : ''}
          </span>}
          {game && <div className="project-switcher">
            <label htmlFor="project-select" className="caption">게임</label>
            <Dropdown id="project-select" aria-label="게임" variant="game" value={game.id} onOpen={refresh} onChange={(id) => leaveNewAsset(() => go(id, tab))}
              options={[...games.map((project) => ({
                value: project.id, label: gameLabels.get(project.id) ?? project.name,
                detail: counts[project.id] > 0 ? `확인할 것 ${counts[project.id]}` : undefined,
                listDetail: project.pathExists ? undefined : '폴더 없음'
              })), { value: 'manage-game', label: '게임 관리…', action: () => leaveNewAsset(() => setManaging(true)) },
              { value: '', label: '게임 추가…', action: () => leaveNewAsset(() => void addGame()) }]} />
          </div>}
          <Button variant="icon" aria-label="이 화면 도움말" pressed={help.open} icon={<Icon name="help" size={18} />}
            // Pressed with Enter or Space (no pointer): the focus goes into the help.
            onClick={(e) => help.toggle(e.detail === 0)}
            // Opened from the keyboard the focus stays here: Esc closes it from here too.
            onKeyDown={(e) => { if (e.key === 'Escape' && help.open) { e.stopPropagation(); help.close() } }} />
          <Button
            variant="icon"
            aria-label="게임 설정"
            icon={<Icon name="gear" size={18} />}
            // Without a game it is off like the menus (「게임을 추가하면 켜집니다」), rather than adding a game by itself.
            disabled={!game?.pathExists}
            aria-describedby={game ? undefined : hintId}
            onClick={() => setSettingsOpen(true)}
          />
        </div>
      </header>}

      <ShellNotices notices={notices} />
      <TodoContext.Provider value={todo}><div className="body">
        {!settingsOpen && godotImportNotice}
        {error && <main className="detail-col placeholder">{error}</main>}
        {!error && state && !game && <StartScreen problem={addProblem} onAdd={() => void addGame()} />}
        {!error && game && !game.pathExists && <MissingGame key={game.id} game={game} onPicked={refresh} />}
        {!error && game?.pathExists && exportRoute && assets(exportRoute, true)}
        <Activity mode={exportRoute ? 'hidden' : 'visible'}>
        <AssetRemovalProvider key={game?.id} gameId={game?.id ?? ''} onOpen={toUse}>
        {!error && game?.pathExists && tab === 'todo' && <TodoTab key={game.id} gameId={game.id} todo={todo} refresh={refreshTodo}
          onOpenMake={(char) => toAssets(null, char)} onOpenFullRoom={openFullRoom} initialReview={returnReview?.gameId === game.id ? returnReview.key : undefined}
          onRestoredReview={() => setReturnReview(null)} onOpenAsset={toAssets} onLogic={toLogic} onPlayAsset={(location) => toSkills('library', location)} onOpenSettings={() => setSettingsOpen(true)}
          go={{ assets: () => toAssets(null), skills: () => toSkills('library', null), newAsset: () => toAssets(null, null, Date.now()) }} />}
        {!error && game?.pathExists && tab === 'assets' && <RoomEditorActive.Provider value={!exportRoute}>
          {assets(shownRoute, false)}
        </RoomEditorActive.Provider>}
        {!error && game?.pathExists && tab === 'skills' && <SkillsTab key={`${game.id}-${skillsEntry.key}`} gameId={game.id}
          initialMode={skillsEntry.mode} initialPlay={skillsEntry.play} assetLocation={skillsEntry.asset} character={skillsEntry.character} onCharacter={toCharacter} onNewSkill={(name) => name === null ? toAssets(null, null, Date.now()) : toCharacter(name, true)} experimentFocus={experimentFocus}
          onAsset={(location) => toAssets(location)} onRequestMotion={onRequestMotion} onLogic={toLogic} onOpenSettings={(tab) => setSettingsOpen(tab === 'assetFolder' ? tab : true)} />}
        {!error && game?.pathExists && tab === 'logic' && <LogicTab key={`${game.id}-${logicFocus.key}`} gameId={game.id} focus={logicFocus.scene}
          scenes={logicFocus.scene !== null || (logicFocus.key === 0 && state?.last.item != null)} onOpen={toFinding} />}
        {!error && game?.pathExists && tab === 'cleanup' && <CleanupTab key={game.id} gameId={game.id} />}
        </AssetRemovalProvider>
        </Activity>
        {help.open && help.hosts === 0 && <HelpPanel />}
      </div></TodoContext.Provider>

      {guideOpen && <GuideDialog request={guideOpen} onClose={() => setGuideOpen(null)} onOpen={game ? openMenu : undefined} />}
      {plannedGame && <PlannedGameDialog key={plannedGame.folder} request={plannedGame} onClose={() => setPlannedGame(null)}
        onMade={(added) => { setPlannedGame(null); leaveNewAsset(() => void showAdded(added)) }} />}
      {plannedRooms && <PlannedRoomsDialog key={JSON.stringify(plannedRooms.request)} planned={plannedRooms} onClose={() => setPlannedRooms(null)}
        onMade={({ notes }) => { setPlannedRooms(null); setOpenProblem(notes.join(' ') || null) }} />}
      {managing && game && <GameManagement key={game.id} game={game} onClose={() => setManaging(false)}
        onRemove={() => removeGame(game.id, game.pathExists ? undefined : true)} />}
      {settingsOpen && game?.pathExists && (
        <SettingsDialog key={game.id} focusAgents={settingsOpen === 'agent'} focusPalette={settingsOpen === 'palette'} focusAssetFolder={settingsOpen === 'assetFolder'} gameId={game.id} gameName={game.name}
          editingRoom={!!exportRoute} onOpenRoom={(name, registered) => setExportRoute(registered
            ? { view: 'registered', name, location: null, initialRoomTool: 'place' }
            : { view: 'make', char: name, initialRoomTool: 'place' })}
          globalGodotPath={state?.godotPath ?? null} godotImportNotice={godotImportNotice}
          onClose={() => setSettingsOpen(false)} />
      )}
    </div></GameLabel.Provider></HelpProvider></SessionMemoryContext.Provider></AgentSettingsContext.Provider>
  )
}

function GameManagement({ game, onRemove, onClose }: {
  game: GameView; onRemove: () => Promise<void>; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const label = useGameLabel()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  const activeJobs = game.activeAgentTargets.map((target) => {
    if (target.kind === 'make') return target.char
    if (target.kind === 'animation') return `${target.asset} · ${target.id}`
    return `${target.experiment} · ${target.attempt}`
  })
  const removeBlockId = activeJobs.length ? `${id}-remove-block` : undefined
  const remove = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      await onRemove()
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return <dialog className="settings game-management" aria-label="게임 관리" ref={ref}
    onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose} onKeyDown={(e) => e.stopPropagation()}>
    <div className="eyebrow">게임 관리</div>
    <h2>{label ?? game.name}</h2>
    <p className="caption">{game.pathExists ? game.path : '게임 폴더를 찾을 수 없습니다'}</p>
    <div inert={busy}>
      <div className="settings-agents">
        {confirmRemove ? <>
          <p className="field-help">이 게임을 Workbench 목록에서 뺄까요? 게임 폴더와 파일은 그대로 남습니다.</p>
          <Button disabled={!!removeBlockId} aria-describedby={removeBlockId}
            onClick={() => void remove()}>목록에서 빼기</Button>
          <Button onClick={() => setConfirmRemove(false)}>취소</Button>
        </> : <Button disabled={!!removeBlockId} aria-describedby={removeBlockId}
          onClick={() => game.pathExists ? setConfirmRemove(true) : void remove()}>게임 목록에서 빼기</Button>}
      </div>
      {removeBlockId && <p className="field-help" role="status" id={removeBlockId}>
        에이전트 작업이 남아 있습니다 ({activeJobs.join(', ')}). 작업 화면에서 멈추거나 끝날 때까지 기다리세요.
      </p>}
    </div>
    {problem && <p role="alert">{problem}</p>}
    <div className="settings-foot"><Button disabled={busy} onClick={onClose}>닫기</Button></div>
  </dialog>
}

function MissingGame({ game, onPicked }: {
  game: GameView
  onPicked: () => Promise<void>
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void>): Promise<void> => {
    setProblem(null)
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const pick = async (): Promise<void> => {
    const result = await window.wb.pickGamePath(game.id)
    if (result && 'problem' in result) {
      setProblem(result.problem)
      return
    }
    await onPicked()
  }
  return (
    <main className="start">
      <div className="start-inner">
        <h1 className="h-sheet start-title">게임 폴더를 찾을 수 없습니다</h1>
        <p className="start-lead mono missing-game-path">· {game.path}</p>
        <div className="start-cta missing-game-actions">
          <Button variant="primary" disabled={busy} onClick={() => void run(pick)}>다른 폴더 고르기</Button>
          <p className="caption">목록에서 빼려면 위 게임 선택에서 「게임 관리…」를 여세요.</p>
        </div>
        <p role={problem ? 'alert' : undefined} className="start-problem missing-game-problem">{problem}</p>
      </div>
    </main>
  )
}
