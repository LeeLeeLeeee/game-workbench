import { useCallback, useEffect, useId, useState } from 'react'
import type { AppStateView, TabId } from '../shared/types'
import { AssetsTab } from './assets/AssetsTab'
import { GymTab } from './gym/GymTab'
import { errorText } from './input'
import { SettingsDialog } from './settings/SettingsDialog'
import { StartScreen } from './start/StartScreen'
import { Button, Chip, Icon } from './ui'
import './shell.css'

/** Shell from Main.dc.html / Start.dc.html: top bar + game sidebar + the active tab (which renders its own list and detail columns). */
export function App() {
  const [state, setState] = useState<AppStateView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gameId, setGameId] = useState<string | null>(null)
  const [savedTab, setTab] = useState<TabId | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [godotMessage, setGodotMessage] = useState<string | null>(null)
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
    if (nextGameId === game?.id && nextTab === tab) return
    setGameId(nextGameId)
    setTab(nextTab)
    setGodotMessage(null)
    void window.wb.setLast({ gameId: nextGameId, tab: nextTab, item: null })
  }

  // A new game opens its settings right away (Start.dc.html → Settings.dc.html): only the folder is required.
  const addGame = async (): Promise<void> => {
    const added = await window.wb.addGame()
    if (!added) return
    await refresh()
    go(added.id, tab)
    setSettingsOpen(true)
  }

  const openGodot = async (gameIdToOpen: string): Promise<void> => {
    setGodotMessage(null)
    const result = await window.wb.openGodotEditor(gameIdToOpen)
    if (!result.ok) setGodotMessage(result.message)
  }

  const initialCharacter = game && state?.last.gameId === game.id && state.last.tab === 'assets' ? state.last.item : null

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
            gym
          </button>
          <button type="button" className="tab" disabled>
            어울림 (나중)
          </button>
        </nav>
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
          <Button
            variant="icon"
            aria-label="게임 설정"
            icon={<Icon name="gear" size={18} />}
            onClick={() => (game ? setSettingsOpen(true) : void addGame())}
          />
        </div>
      </header>

      <div className="body">
        <aside aria-label="게임 목록" className="sidebar">
          <div className="eyebrow">게임</div>
          {state && games.length === 0 && <p className="sidebar-empty">아직 게임이 없습니다.</p>}
          {games.map((g) => (
            <button
              key={g.id}
              type="button"
              className="side-row"
              aria-current={g.id === game?.id ? 'true' : undefined}
              onClick={() => go(g.id, tab)}
            >
              {g.name}
              {g.attention > 0 && <Chip count={g.attention} label={`남은 일 ${g.attention}개`} />}
            </button>
          ))}
          <Button variant="text" icon={<Icon name="plus" />} onClick={() => void addGame()}>
            게임 추가
          </Button>
          <div className="eyebrow later">공통 함수</div>
          <div className="side-row" aria-disabled="true">
            platform-core<span className="side-note">나중</span>
          </div>
        </aside>

        {error && <main className="detail-col placeholder">{error}</main>}
        {!error && state && !game && <StartScreen onAdd={() => void addGame()} />}
        {!error && game && tab === 'assets' && (
          <AssetsTab
            key={game.id}
            gameId={game.id}
            gameName={game.name}
            initialCharacter={initialCharacter}
            onOpenSettings={() => setSettingsOpen(true)}
            onJudged={() => void refresh()}
          />
        )}
        {!error && game && tab === 'gym' && <GymTab key={game.id} gameId={game.id} />}
      </div>

      {settingsOpen && game && (
        <SettingsDialog gameId={game.id} globalGodotPath={state?.godotPath ?? null} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  )
}
