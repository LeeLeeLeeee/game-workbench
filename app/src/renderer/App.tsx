import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { AddGameResult, AppStateView, StageTarget, TabId } from '../shared/types'
import { AssetsTab } from './assets/AssetsTab'
import { GymTab } from './gym/GymTab'
import type { ExperimentFocus } from './gym/ExperimentsPanel'
import { installAppControl, registerNavigator, type Navigator } from './control/appControl'
import { GuideDialog } from './guide/GuideDialog'
import type { PlayLocation } from './gym/EffectsLab'
import { errorText } from './input'
import { SettingsDialog } from './settings/SettingsDialog'
import { StartScreen } from './start/StartScreen'
import { Button, Icon } from './ui'
import './shell.css'

/** Shared project navigation; each workspace owns its task navigation. */
export function App() {
  const [state, setState] = useState<AppStateView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gameId, setGameId] = useState<string | null>(null)
  const [assetLocation, setAssetLocation] = useState<{ name: string; motion: string; frame: number } | null>(null)
  /** An effect/skill asset the Gym was opened from (and returns to). */
  const [playLocation, setPlayLocation] = useState<PlayLocation | null>(null)
  const [assetVisit, setAssetVisit] = useState(0)
  const [savedTab, setTab] = useState<TabId | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  /** Workbench MCP asked to show an experiment attempt. */
  const [experimentFocus, setExperimentFocus] = useState<ExperimentFocus | null>(null)
  const [godotMessage, setGodotMessage] = useState<string | null>(null)
  /** Why the folder picked in 게임 추가 was not added. */
  const [addProblem, setAddProblem] = useState<string | null>(null)
  const hintId = useId()

  const refresh = useCallback(async () => {
    try {
      const next = await window.wb.getState()
      setState(next)
      setError(null)
      setGameId((current) => current ?? next.last.gameId)
      setTab((current) => current ?? next.last.tab)
    } catch (e) {
      setError(errorText(e))
    }
  }, [])

  // Any change can move a sidebar count, so every event refetches the app state.
  useEffect(() => {
    void refresh()
    return window.wb.onChanged(() => void refresh())
  }, [refresh])

  const tab = savedTab ?? 'assets'
  const games = state?.games ?? []
  const game = games.find((g) => g.id === gameId) ?? games[0] ?? null

  const go = (nextGameId: string, nextTab: TabId): void => {
    if (nextGameId !== game?.id || nextTab === 'assets') { setAssetLocation(null); setPlayLocation(null) }
    if (nextTab === 'assets') setAssetVisit((value) => value + 1)
    setGameId(nextGameId)
    setTab(nextTab)
    setGodotMessage(null)
    void window.wb.setLast({ gameId: nextGameId, tab: nextTab, item: null })
  }

  // A new game opens its settings right away (Start.dc.html → Settings.dc.html): only the folder is required.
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
    await refresh()
    go(added.game.id, tab)
    setSettingsOpen(true)
  }

  const openGodot = async (gameIdToOpen: string): Promise<void> => {
    setGodotMessage(null)
    const result = await window.wb.openGodotEditor(gameIdToOpen)
    if (!result.ok) setGodotMessage(result.message)
  }

  const initialCharacter = game && state?.last.gameId === game.id && state.last.tab === 'assets' ? state.last.item : null

  // Workbench MCP: app-control commands reach the same navigation a person uses (see control/appControl.ts).
  const screen = (): ReturnType<Navigator['screen']> =>
    ({ tab: game ? tab : null, gameId: game?.id ?? null })
  const navigation = useRef<Navigator>({ screen, open: () => undefined, closeGuide: () => undefined })
  navigation.current = {
    screen,
    open: (target: StageTarget) => {
      if (game?.id !== target.gameId || tab !== 'gym') go(target.gameId, 'gym')
      setExperimentFocus({ ...target, nonce: Date.now() })
    },
    closeGuide: () => setGuideOpen(false)
  }
  useEffect(() => registerNavigator({ screen: () => navigation.current.screen(), open: (target) => navigation.current.open(target), closeGuide: () => navigation.current.closeGuide() }), [])
  useEffect(() => installAppControl(), [])

  return (
    <div className="app">
      <header className="topbar">
        <div className="wordmark">Workbench</div>
        <nav aria-label="탭" className="tabs">
          <button
            type="button"
            className="tab"
            aria-current={game && tab === 'assets' ? 'page' : undefined}
            disabled={!game}
            onClick={() => game && go(game.id, 'assets')}
          >
            에셋
          </button>
          <button
            type="button"
            className="tab"
            aria-current={game && tab === 'gym' ? 'page' : undefined}
            disabled={!game}
            onClick={() => game && go(game.id, 'gym')}
          >
            Gym
          </button>
        </nav>
        {game && <div className="project-switcher">
          <label htmlFor="project-select" className="caption">게임</label>
          <select id="project-select" className="input" value={game.id} onChange={(event) => go(event.target.value, tab)}>
            {games.map((project) => <option key={project.id} value={project.id}>{project.name}{project.attention > 0 ? ` · 확인 ${project.attention}` : ''}</option>)}
          </select>
          <Button variant="icon" aria-label="게임 추가" icon={<Icon name="plus" />} onClick={() => void addGame()} />
        </div>}
        <div className="topbar-actions">
          {!game && (
            <span id={hintId} className="topbar-hint">
              게임을 추가하면 켜집니다
            </span>
          )}
          {game && godotMessage && (
            <span role="status" className="topbar-hint">
              {godotMessage}
            </span>
          )}
          <Button
            icon={<Icon name="external" />}
            disabled={!game}
            aria-describedby={game ? undefined : hintId}
            onClick={() => game && void openGodot(game.id)}
          >
            Godot에서 열기
          </Button>
          <Button icon={<Icon name="help" />} onClick={() => setGuideOpen(true)}>사용자 가이드</Button>
          <Button
            variant="icon"
            aria-label="게임 설정"
            icon={<Icon name="gear" size={18} />}
            onClick={() => (game ? setSettingsOpen(true) : void addGame())}
          />
        </div>
      </header>

      <div className="body">
        {game && addProblem && <p role="alert" className="shell-notice">{addProblem}</p>}
        {error && <main className="detail-col placeholder">{error}</main>}
        {!error && state && !game && <StartScreen problem={addProblem} onAdd={() => void addGame()} />}
        {!error && game && tab === 'assets' && (
          <AssetsTab
            key={`${game.id}-${assetVisit}`}
            gameId={game.id}
            gameName={game.name}
            initialCharacter={assetLocation?.name ?? (assetVisit === 0 ? initialCharacter : null)}
            initialLocation={assetLocation}
            onGym={(location) => { setAssetLocation(location); setPlayLocation(null); setTab('gym') }}
            initialPlay={playLocation}
            onGymPlay={(location) => { setPlayLocation(location); setAssetLocation(null); setTab('gym') }}
            onOpenSettings={() => setSettingsOpen(true)}
            onJudged={() => void refresh()}
          />
        )}
        {!error && game && tab === 'gym' && <GymTab key={game.id} gameId={game.id} assetLocation={assetLocation} playLocation={playLocation} experimentFocus={experimentFocus}
          onAsset={(location) => { setAssetLocation(location); setPlayLocation(null); setTab('assets'); setAssetVisit((value) => value + 1) }}
          onPlayAsset={(location) => { setPlayLocation(location); setAssetLocation(null); setTab('assets'); setAssetVisit((value) => value + 1) }} />}
      </div>

      {guideOpen && <GuideDialog onClose={() => setGuideOpen(false)} />}
      {settingsOpen && game && (
        <SettingsDialog gameId={game.id} globalGodotPath={state?.godotPath ?? null} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  )
}
