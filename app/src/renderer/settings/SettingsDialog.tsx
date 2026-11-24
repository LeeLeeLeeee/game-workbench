import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { GameSettings, SettingsView } from '../../shared/types'
import { Button, Icon, Spinner } from '../ui'
import { PaletteColors } from '../ui/PaletteColors'
import { useSaveQueue } from '../wb/useSaveQueue'
import { useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { AgentSettingsFields } from './AgentSettingsFields'
import './settings.css'

/** Field texts as typed; empty → null / no entry when saved. */
interface Form {
  characterDir: string
  palette: string
  view: NonNullable<GameSettings['view']>
}


function toForm(settings: GameSettings): Form {
  return {
    characterDir: settings.characterDir ?? '',
    palette: settings.palette ?? '',
    view: settings.view ?? 'side',
  }
}

function toSettings(form: Form): GameSettings {
  return {
    characterDir: form.characterDir.trim() || null,
    palette: form.palette.trim() || null,
    view: form.view,
  }
}

interface SettingsDialogProps {
  focusAgents?: boolean
  gameId: string
  /** App-wide Godot path. While it is unset the dialog sets it; otherwise it writes this game's override. */
  globalGodotPath: string | null
  onClose: () => void
}

/** Settings artboard: one modal dialog, saved as you type (no save button). */
export function SettingsDialog({ focusAgents, gameId, globalGodotPath, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const settingsHub = useAgentSettingsHub()
  const [view, setView] = useState<SettingsView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [godotPath, setGodotPath] = useState('')
  const savedGodotPath = useRef<string | null>(null)
  const save = useSaveQueue()

  const load = useCallback(async () => {
    const next = await window.wb.getSettings(gameId)
    setView(next)
    setForm(toForm(next.settings))
    setGodotPath(next.godotPath ?? '')
    savedGodotPath.current = next.godotPath
  }, [gameId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const update = (patch: Partial<Form>): void => {
    if (!form) return
    const next = { ...form, ...patch }
    setForm(next)
    save.schedule(async () => {
      await window.wb.saveSettings(gameId, toSettings(next))
      setView(await window.wb.getSettings(gameId))
    })
  }

  // Godot path is written on blur / close, not per keystroke: a half-typed path must not become the global one.
  const commitGodotPath = (): void => {
    const path = godotPath.trim() || null
    if (path === savedGodotPath.current) return
    savedGodotPath.current = path
    if (globalGodotPath === null) {
      void window.wb.setGodotPath(null, path)
      return
    }
    void window.wb.setGodotPath(gameId, path === globalGodotPath ? null : path)
  }

  const pickGodotPath = async (): Promise<void> => {
    const picked = await window.wb.pickGodotPath(globalGodotPath === null ? null : gameId)
    if (!picked) return
    setGodotPath(picked)
    savedGodotPath.current = picked
  }

  const pickGamePath = async (): Promise<void> => {
    await save.flush() // pending edits belong to the current folder
    if (await window.wb.pickGamePath(gameId)) await load()
  }

  // Every way out (닫기, X, Esc) closes the native dialog; this runs once on its close event.
  const finish = (): void => {
    void save.flush()
    commitGodotPath()
    onClose()
  }

  const close = (): void => ref.current?.close()

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      onClose={finish}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="settings-head">
        <div className="settings-title">
          <div className="eyebrow">게임 설정</div>
          <h2 id={`${id}-title`} className="h-section">
            {view?.name}
          </h2>
        </div>
        <Button variant="icon" aria-label="닫기" icon={<Icon name="close" size={18} />} onClick={close} />
      </div>
      <p id={`${id}-desc`} className="settings-desc">
        프레임 크기와 개수는 에셋마다 따로 관리합니다. 프롭·재질·타일셋·맵은 초안을 만들 때 게임의 한 칸 크기를 가져옵니다.
      </p>

      {view && form && (
        <div className="settings-grid">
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
              <Button icon={<Icon name="folder" />} onClick={() => void pickGamePath()}>
                폴더 고르기
              </Button>
            </div>
          </div>

          <div aria-hidden="true" className="settings-divider" />

          <div className="field">
            <label htmlFor={`${id}-godot`} className="field-label">
              Godot 실행 파일
            </label>
            <div className="path-row">
              <input
                id={`${id}-godot`}
                type="text"
                className="input mono"
                value={godotPath}
                aria-describedby={`${id}-godot-help`}
                onChange={(e) => setGodotPath(e.target.value)}
                onBlur={commitGodotPath}
              />
              <Button onClick={() => void pickGodotPath()}>파일 고르기</Button>
            </div>
            <p id={`${id}-godot-help`} className="field-help">
              C# 게임이면 .NET판을 고릅니다.
            </p>
          </div>

          <div aria-hidden="true" className="settings-divider" />
          <AgentSettingsFields focusAgents={focusAgents} onSaved={settingsHub.saved} />
          <div aria-hidden="true" className="settings-divider" />

          <div className="field">
            <label htmlFor={`${id}-chars`} className="field-label">
              에셋 폴더 (게임에 넣은 에셋이 있는 곳)
            </label>
            <input
              id={`${id}-chars`}
              type="text"
              className="input mono"
              value={form.characterDir}
              aria-describedby={`${id}-chars-help`}
              onChange={(e) => update({ characterDir: e.target.value })}
            />
            <p id={`${id}-chars-help`} className="field-help">
              에셋마다 폴더 하나, 동작마다 PNG 하나(<span className="mono">&lt;에셋&gt;/&lt;동작&gt;.png</span>)가 들어갑니다. PNG는 프레임을 가로로 이어 붙인 것입니다.
            </p>
          </div>

          <div className="field">
            <label htmlFor={`${id}-view`} className="field-label">전투 시점</label>
            <select id={`${id}-view`} className="input" value={form.view} onChange={(e) => update({ view: e.target.value === 'top' ? 'top' : 'side' })}>
              <option value="side">옆보기</option>
              <option value="top">위보기</option>
            </select>
          </div>

          <section className="field wide" aria-label="게임 팔레트">
            <label htmlFor={`${id}-palette`} className="field-label">
              게임 팔레트
            </label>
            <input
              id={`${id}-palette`}
              type="text"
              className="input mono"
              value={form.palette}
              aria-describedby={`${id}-palette-help`}
              onChange={(e) => update({ palette: e.target.value })}
            />
            <p id={`${id}-palette-help`} className="field-help">
              게임 폴더에서 시작하는 .gpl 파일 경로를 적습니다. 앱에서 만든 에셋은 제작 팔레트로 검사하고 게임 팔레트와 색을 비교합니다. 제작 팔레트가 없는 에셋은 게임 팔레트로 검사합니다.
            </p>
            <div className="settings-palette" aria-live="polite">
              {!form.palette.trim() ? (
                <p className="caption">게임 팔레트를 정하지 않았습니다.</p>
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
          </section>
        </div>
      )}

      <div className="settings-foot">
        <p className="caption">입력하면 바로 저장합니다.</p>
        <Button onClick={close}>닫기</Button>
      </div>
    </dialog>
  )
}
