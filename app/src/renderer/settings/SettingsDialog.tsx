import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CAMERA_VIEWS, DEFAULT_TILE_SIZE, characterHeightProblem, evenCharacterHeight, hasOddQuarterTileSize, QUARTER_TILE_SIZE_MESSAGE, validTileSize, type CameraView } from '../../shared/maker/kinds'
import type { GameSettings, PalettePickResult, SettingsView } from '../../shared/types'
import { errorText } from '../input'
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

type SettingsTab = 'game' | 'agent' | 'palette'
type MakeForm = { view: CameraView; tileSize: string; characterHeightRatio: string }

function tileSizeProblem({ view, tileSize }: MakeForm): string | null {
  if (!validTileSize(Number(tileSize))) return '한 칸 크기는 8–64px 정수로 정하세요.'
  return hasOddQuarterTileSize(view, Number(tileSize)) ? QUARTER_TILE_SIZE_MESSAGE : null
}

function heightProblem({ tileSize, characterHeightRatio }: MakeForm): string | null {
  return characterHeightRatio === '' || !validTileSize(Number(tileSize)) ? null : characterHeightProblem(Number(tileSize), Number(characterHeightRatio))
}

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [{ id: 'game', label: '게임' }, { id: 'agent', label: '에이전트' }, { id: 'palette', label: '게임 팔레트' }]
/** The sentences the fields used to carry, behind the window's "?" (Settings.dc.html). */
const SETTINGS_HELP: readonly string[] = [
  '프레임 크기와 개수는 에셋마다 따로 관리합니다. 프롭·재질·타일셋·맵은 초안을 만들 때 게임의 한 칸 크기를 가져옵니다.',
  'Godot 실행 파일: C# 게임이면 .NET판을 고릅니다.',
  '에셋 폴더: 게임에 넣은 에셋이 있는 곳입니다. 에셋마다 폴더 하나, 동작마다 PNG 하나(<에셋>/<동작>.png)가 들어갑니다. PNG는 프레임을 가로로 이어 붙인 것입니다.',
  '게임 팔레트: 게임 폴더에서 시작하는 .gpl 파일 경로를 적습니다. 앱에서 만든 에셋은 제작 팔레트로 검사하고 게임 팔레트와 색을 비교합니다. 제작 팔레트가 없는 에셋은 게임 팔레트로 검사합니다.',
  '에이전트: 기본 에이전트와 자동 실행, 알림은 모든 게임에 공통입니다. 계정, 실행 파일, 모델, 생각하는 깊이는 에이전트마다 정합니다.',
  '기본 에이전트: 에셋, 동작, 스킬 화면에서 “실행”을 누르면 이 에이전트가 일합니다. 실행할 때 다른 에이전트를 고를 수도 있습니다.',
  '확정하면 자동으로 이어서 실행: 확정, 후보 고르기, 다시 요청, 요청 저장 뒤 에이전트 차례가 되면 기본 에이전트를 바로 실행합니다. 끄면 “실행”을 직접 누릅니다.',
  '입력하면 바로 저장합니다.'
]

interface SettingsDialogProps {
  focusAgents?: boolean
  /** Opened from 게임 팔레트 설정 (an asset's palette card): its 게임 팔레트 tab first. */
  focusPalette?: boolean
  gameId: string
  /** App-wide Godot path. While it is unset the dialog sets it; otherwise it writes this game's override. */
  globalGodotPath: string | null
  onClose: () => void
}

/** Settings artboard: one modal dialog, saved as you type (no save button). */
export function SettingsDialog({ focusAgents, focusPalette, gameId, globalGodotPath, onClose }: SettingsDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const settingsHub = useAgentSettingsHub()
  const [view, setView] = useState<SettingsView | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [make, setMake] = useState<MakeForm | null>(null)
  const [paletteBusy, setPaletteBusy] = useState(false)
  const [paletteProblem, setPaletteProblem] = useState<string | null>(null)
  const [godotPath, setGodotPath] = useState('')
  const savedGodotPath = useRef<string | null>(null)
  const save = useSaveQueue()
  const makeSave = useSaveQueue()
  const makeProblem = make === null ? null : tileSizeProblem(make)
  const sizeProblem = make === null ? null : heightProblem(make)

  const load = useCallback(async () => {
    const [next, settings] = await Promise.all([window.wb.getSettings(gameId), window.wb.makerGameSettings(gameId)])
    setView(next)
    setForm(toForm(next.settings))
    setMake({ view: settings.view, tileSize: String(settings.tileSize ?? DEFAULT_TILE_SIZE), characterHeightRatio: settings.characterHeightRatio?.toString() ?? '' })
    setPaletteProblem(null)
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

  const updateMake = (next: MakeForm): void => {
    setMake(next)
    if (tileSizeProblem(next) || heightProblem(next)) return
    makeSave.schedule(async () => {
      const ratio = next.characterHeightRatio === '' ? null : Number(next.characterHeightRatio)
      const result = await window.wb.makerSaveGameSettings(gameId, next.view, Number(next.tileSize), ratio)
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
    await Promise.allSettled([save.flush(), makeSave.flush()]) // pending edits belong to the current folder
    if (await window.wb.pickGamePath(gameId)) await load()
  }

  // Every way out (닫기, X, Esc) closes the native dialog; this runs once on its close event.
  const finish = async (): Promise<void> => {
    commitGodotPath()
    await Promise.allSettled([save.flush(), makeSave.flush()])
    onClose()
  }

  const close = (): void => ref.current?.close()
  // Settings.dc.html (V4): three tabs and no scrolling; the field sentences are behind the window's own "?".
  const [tab, setTab] = useState<SettingsTab>(focusAgents ? 'agent' : focusPalette ? 'palette' : 'game')
  const [help, setHelp] = useState(false)

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      onClose={() => void finish()}
      onCancel={(e) => { if (paletteBusy) e.preventDefault() }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="settings-head">
        <div className="settings-title">
          <div className="eyebrow">게임 설정</div>
          <h2 id={`${id}-title`} className="h-section">
            {view?.name}
          </h2>
        </div>
        <div className="settings-head-actions">
          <Button variant="icon" aria-label="설정 도움말" title="설정 도움말" pressed={help} icon={<Icon name="help" size={18} />} onClick={() => setHelp((open) => !open)} />
          <Button variant="icon" aria-label="닫기" title="닫기 (Esc)" icon={<Icon name="close" size={18} />} disabled={paletteBusy} onClick={close} />
        </div>
      </div>
      <div className="view-tabs settings-tabs" role="group" aria-label="설정 탭">
        {SETTINGS_TABS.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={!help && tab === item.id} onClick={() => { setHelp(false); setTab(item.id) }}>{item.label}</button>)}
      </div>
      {help && <section className="settings-help" aria-label="설정 도움말">
        <ul id={`${id}-desc`}>{SETTINGS_HELP.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>}

      {view && form && (
        <div className="settings-grid" hidden={help || tab !== 'game'}>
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
              <Button icon={<Icon name="folder" />} disabled={paletteBusy} onClick={() => void pickGamePath()}>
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
                  onChange={(e) => setGodotPath(e.target.value)}
                onBlur={commitGodotPath}
              />
              <Button onClick={() => void pickGodotPath()}>파일 고르기</Button>
            </div>
          </div>

          <div className="field">
            <label htmlFor={`${id}-chars`} className="field-label">
              에셋 폴더 (게임에 넣은 에셋이 있는 곳)
            </label>
            <input
              id={`${id}-chars`}
              type="text"
              className="input mono"
              value={form.characterDir}
              onChange={(e) => update({ characterDir: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor={`${id}-view`} className="field-label">전투 시점</label>
            <select id={`${id}-view`} className="input" value={form.view} onChange={(e) => update({ view: e.target.value === 'top' ? 'top' : 'side' })}>
              <option value="side">옆보기</option>
              <option value="top">위보기</option>
            </select>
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
              <p id={`${id}-make-view-help`} className="field-help">탑다운을 선택하면 캐릭터 제작에는 옆모습을 씁니다.</p>
            </div>
            <div className="field">
              <label htmlFor={`${id}-tile-size`} className="field-label">한 칸 크기 (px)</label>
              <input id={`${id}-tile-size`} className="input number" type="number" min={8} max={64} step={make.view === 'quarter' ? 2 : 1}
                aria-invalid={makeProblem !== null} aria-describedby={`${id}-tile-help`} value={make.tileSize}
                onChange={(e) => updateMake({ ...make, tileSize: e.target.value })} />
              <p id={`${id}-tile-help`} className="field-help" aria-live="polite">
                {makeProblem ?? (makeSave.state.kind === 'error' ? makeSave.state.message : '새 프롭, 재질, 타일셋, 맵과 쿼터뷰 캐릭터 참조 그림에 적용합니다.')}
              </p>
            </div>
            <div className="field">
              <label htmlFor={`${id}-character-height`} className="field-label">캐릭터 기준 키</label>
              <div className="settings-height-input">
                <input id={`${id}-character-height`} className="input number" inputMode="decimal"
                  aria-invalid={sizeProblem !== null} aria-describedby={`${id}-character-height-help`} value={make.characterHeightRatio}
                  onChange={(e) => updateMake({ ...make, characterHeightRatio: e.target.value.trim() })} />
                <span aria-hidden="true">배</span>
              </div>
              <p id={`${id}-character-height-help`} className="field-help" aria-live="polite">
                {sizeProblem ?? (make.characterHeightRatio !== '' && makeProblem === null
                  ? `칸 가로의 ${Number(make.characterHeightRatio)}배 · 새 사람 뼈대 ${evenCharacterHeight(Number(make.tileSize) * Number(make.characterHeightRatio))}px`
                  : '새 캐릭터에 쓸 사람 키를 칸 가로의 0.25배 단위로 정합니다. 비워 두면 템플릿의 원래 키를 씁니다.')}
              </p>
            </div>
          </>}
        </div>
      )}
      {view && form && <div className="settings-grid" hidden={help || tab !== 'agent'}>
        <AgentSettingsFields focusAgents={focusAgents} onSaved={settingsHub.saved} />
      </div>}
      {view && form && (
        <div className="settings-grid" hidden={help || tab !== 'palette'}>
          <section className="field wide" aria-label="게임 팔레트">
            <label htmlFor={`${id}-palette`} className="field-label">
              게임 팔레트
            </label>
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
              <Button disabled={paletteBusy} onClick={() => void setGamePalette(() => window.wb.makerCreateDefaultPalette(gameId))}>기본 팔레트 만들기 (24색)</Button>
            </div>
            {paletteProblem && <p className="field-help" role="alert">{paletteProblem}</p>}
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
        <p className="caption">입력하면 바로 저장</p>
        <Button disabled={paletteBusy} onClick={close}>닫기</Button>
      </div>
    </dialog>
  )
}
