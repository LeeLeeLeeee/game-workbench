import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { GameSettings, SettingsView } from '../../shared/types'
import { positiveInt } from '../input'
import { Button, Icon } from '../ui'
import { useDebounced } from '../useDebounced'
import './settings.css'

interface FrameRow {
  name: string
  count: string
  /** Added with 동작 추가: the name is still editable. */
  isNew: boolean
}

/** Field texts as typed; empty → null / no entry when saved. */
interface Form {
  characterDir: string
  palette: string
  frameWidth: string
  frameHeight: string
  defaultFps: string
  frames: FrameRow[]
}

const numberText = (n: number | null): string => (n === null ? '' : String(n))

function toForm(settings: GameSettings): Form {
  return {
    characterDir: settings.characterDir ?? '',
    palette: settings.palette ?? '',
    frameWidth: numberText(settings.frameWidth),
    frameHeight: numberText(settings.frameHeight),
    defaultFps: numberText(settings.defaultFps),
    frames: Object.entries(settings.frameCounts).map(([name, count]) => ({ name, count: String(count), isNew: false }))
  }
}

function toSettings(form: Form): GameSettings {
  const frameCounts: Record<string, number> = {}
  for (const row of form.frames) {
    const count = positiveInt(row.count)
    if (row.name.trim() && count !== null) frameCounts[row.name.trim()] = count
  }
  return {
    characterDir: form.characterDir.trim() || null,
    frameWidth: positiveInt(form.frameWidth),
    frameHeight: positiveInt(form.frameHeight),
    frameCounts,
    palette: form.palette.trim() || null,
    defaultFps: positiveInt(form.defaultFps)
  }
}

interface SettingsDialogProps {
  gameId: string
  /** App-wide Godot path. While it is unset the dialog sets it; otherwise it writes this game's override. */
  globalGodotPath: string | null
  onClose: () => void
}

/** Settings artboard: one modal dialog, saved as you type (no save button). */
export function SettingsDialog({ gameId, globalGodotPath, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [view, setView] = useState<SettingsView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [godotPath, setGodotPath] = useState('')
  const savedGodotPath = useRef<string | null>(null)
  const save = useDebounced()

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
    save.schedule(() => window.wb.saveSettings(gameId, toSettings(next)))
  }

  const updateRow = (index: number, patch: Partial<FrameRow>): void => {
    if (!form) return
    update({ frames: form.frames.map((row, i) => (i === index ? { ...row, ...patch } : row)) })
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
        게임 폴더만 꼭 입력합니다. 비운 기준은 검사하지 않고 "기준 없음"으로 표시합니다.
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

          <div className="field">
            <div className="field-label">gym 애드온 버전</div>
            <div className="field-value mono">{view.addonVersion ?? '없음'}</div>
            <p className="field-help">게임마다 복사본이 있습니다. 갱신 버튼은 다음 버전에 넣습니다.</p>
          </div>

          <div className="field">
            <label htmlFor={`${id}-chars`} className="field-label">
              캐릭터 폴더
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
              <span className="mono">&lt;캐릭터&gt;/&lt;동작&gt;.png</span>, 프레임을 가로로 이어 붙인 PNG입니다.
            </p>
          </div>

          <div className="field">
            <label htmlFor={`${id}-palette`} className="field-label">
              기준 팔레트
            </label>
            <input
              id={`${id}-palette`}
              type="text"
              className="input mono"
              value={form.palette}
              onChange={(e) => update({ palette: e.target.value })}
            />
          </div>

          <div className="field stack">
            <div className="field">
              <label htmlFor={`${id}-frame-w`} className="field-label">
                프레임 크기
              </label>
              <div className="size-row">
                <input
                  id={`${id}-frame-w`}
                  type="number"
                  min={1}
                  aria-label="프레임 가로 픽셀"
                  className="input number"
                  value={form.frameWidth}
                  onChange={(e) => update({ frameWidth: e.target.value })}
                />
                <span aria-hidden="true" className="secondary">
                  ×
                </span>
                <input
                  type="number"
                  min={1}
                  aria-label="프레임 세로 픽셀"
                  className="input number"
                  value={form.frameHeight}
                  onChange={(e) => update({ frameHeight: e.target.value })}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${id}-fps`} className="field-label">
                기본 FPS
              </label>
              <input
                id={`${id}-fps`}
                type="number"
                min={1}
                max={60}
                className="input number"
                value={form.defaultFps}
                onChange={(e) => update({ defaultFps: e.target.value })}
              />
            </div>
          </div>

          <div role="group" aria-labelledby={`${id}-frames`} className="field">
            <div id={`${id}-frames`} className="field-label">
              동작별 프레임 수
            </div>
            <div className="frame-counts">
              {form.frames.map((row, i) => (
                <div key={i} className="frame-count">
                  {row.isNew ? (
                    <input
                      type="text"
                      aria-label="동작 이름"
                      className="input frame-count-name"
                      value={row.name}
                      onChange={(e) => updateRow(i, { name: e.target.value })}
                    />
                  ) : (
                    <label htmlFor={`${id}-frames-${i}`} className="frame-count-label">
                      {row.name}
                    </label>
                  )}
                  <input
                    id={`${id}-frames-${i}`}
                    type="number"
                    min={1}
                    aria-label={row.isNew ? `${row.name || '새 동작'} 프레임 수` : undefined}
                    className="input number"
                    value={row.count}
                    onChange={(e) => updateRow(i, { count: e.target.value })}
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              className="add-motion"
              onClick={() => setForm({ ...form, frames: [...form.frames, { name: '', count: '', isNew: true }] })}
            >
              <Icon name="plus" />
              동작 추가
            </button>
          </div>
        </div>
      )}

      <div className="settings-foot">
        <p className="caption">입력하면 바로 저장합니다.</p>
        <Button onClick={close}>닫기</Button>
      </div>
    </dialog>
  )
}
