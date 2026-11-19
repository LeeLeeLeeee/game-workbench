import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react'
import { patchCriteria, type Criteria, type CriteriaPatch, type MustKeep, type Outline } from '../../../shared/maker/files'
import { ART_STYLES, artStylePrompt } from '../../../shared/maker/artStyles'
import { kindOf } from '../../../shared/maker/kinds'
import type { Problem } from '../../../shared/maker/result'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText, positiveInt } from '../../input'
import { Button, Icon } from '../../ui'
import { useDebounced } from '../../useDebounced'
import { ArtStylePicker } from './ArtStylePicker'
import { ColorPopover } from './ColorPopover'
import { screenOf } from './kindScreens'

const OUTLINE_OPTIONS: { id: Outline; label: string; note: string }[] = [
  { id: 'darkest', label: '1px 어두운 색', note: '가장 어두운 한 색으로 두릅니다' },
  { id: 'hue-dark', label: '재질 색 외곽선', note: '재질마다 한 단계 어두운 색' },
  { id: 'none', label: '외곽선 없음', note: '명암만으로 모양을 나눕니다' }
]

interface CriteriaProps {
  gameId: string
  view: MakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  onNext: () => void
  onSkeleton: () => void
  /** Set to this form's flush: waits for the last change's save and says whether it went through. */
  saves?: MutableRefObject<() => Promise<boolean>>
  /** The setup's save line (DetailSettings): this form's saves wait in it, so a setup and a 기준 save never cross. */
  saving?: MutableRefObject<Promise<boolean>>
  /**
   * The fields changed here and not saved yet, kept by 자세히 정하기: folded away and opened again, the form shows them,
   * and the next save (or 만들기 시작) sends them. A save that went through empties it.
   */
  edits: MutableRefObject<CriteriaPatch>
}

/** `later` over `earlier`, grid side by side. */
const joinEdits = (earlier: CriteriaPatch, later: CriteriaPatch): CriteriaPatch =>
  ({ ...earlier, ...later, ...(earlier.grid || later.grid ? { grid: { ...earlier.grid, ...later.grid } } : {}) })

/** 기준: what the skeleton fixed (read only) + what the user decides. Every change is saved after a short pause (setCriteria). */
export function CriteriaForm({ gameId, view, onSaved, onNext, onSkeleton, saves, saving, edits }: CriteriaProps) {
  const [criteria, setCriteria] = useState<Criteria>(() => patchCriteria(view.spec.criteria, edits.current))
  const [gridText, setGridText] = useState({ cols: String(criteria.grid.cols), rows: String(criteria.grid.rows) })
  const [problems, setProblems] = useState<Problem[]>([])
  /** What picking a 팔레트 파일 gave: how many colours (and where it was copied), or why not. */
  const [fileNote, setFileNote] = useState<string | null>(null)
  const save = useDebounced()
  // Every render: the wait below sends a failed change again with this render's handlers.
  useEffect(() => {
    if (saves) saves.current = settle
  })
  const paletteField = useRef<HTMLDivElement>(null)
  const id = useId()
  const frozen = view.locked || view.fileProblem !== null
  const screen = screenOf(kindOf(view.spec))
  const Facts = screen.facts
  const fields = screen.criteria

  /** The criteria as last typed: a change that lands after an await (파일 고르기) goes on top of it, not on an old copy. */
  const latest = useRef(criteria)
  /** Whether the last save went through: 닫기 waits for it and goes on only then. */
  const savedOk = useRef(true)
  /** In the setup's line: a setup saved before this is on disk when this reads it; the line keeps the setup's own result. */
  const inLine = (job: () => Promise<boolean>): Promise<boolean> => {
    if (!saving) return job()
    const before = saving.current
    const run = before.then(job)
    saving.current = run.then(() => before, () => before)
    return run
  }
  /**
   * Sends only the fields not saved yet; main puts them over the 기준 it reads in the same call, so what another window
   * or an agent changed meanwhile stays. A failed save keeps its fields (under any newer change) for the next one.
   */
  const write = (): Promise<boolean> => inLine(async () => {
    const patch = edits.current
    if (Object.keys(patch).length === 0) return true
    edits.current = {}
    let result: MakerActionResult
    try {
      result = await window.wb.makerSaveCriteria(gameId, view.char, patch)
    } catch (e) {
      result = { ok: false, problems: [{ field: 'file', message: errorText(e) }] }
    }
    savedOk.current = result.ok
    setProblems(result.ok ? [] : result.problems)
    if (!result.ok) {
      edits.current = joinEdits(patch, edits.current)
      return false
    }
    await onSaved()
    return true
  })
  /** Waits for the last change's save; a change whose save failed is sent again (the button pressed again). */
  const settle = async (): Promise<boolean> => {
    if (Object.keys(edits.current).length > 0) save.schedule(write)
    await save.flush()
    return savedOk.current
  }
  const update = (patch: CriteriaPatch): void => {
    latest.current = patchCriteria(latest.current, patch)
    edits.current = joinEdits(edits.current, patch)
    setCriteria(latest.current)
    save.schedule(write)
  }

  const changeGrid = (key: 'cols' | 'rows', text: string): void => {
    setGridText({ ...gridText, [key]: text })
    // An unreadable number goes as 0, so setCriteria answers with the 16–256 message. Only this side is sent.
    const value = positiveInt(text) ?? 0
    update({ grid: key === 'cols' ? { cols: value } : { rows: value } })
  }

  const problemFor = (field: string): string | null => {
    const found = problems.filter((p) => p.field === field)
    return found.length > 0 ? found.map((p) => p.message).join(' ') : null
  }
  /** 파일 고르기: the picked file's colours replace 팔레트 색 (a file outside the game folder is copied into palettes/). */
  const pickPalette = async (): Promise<void> => {
    try {
      const result = await window.wb.makerPickPalette(gameId)
      if (result === null) return
      if (!result.ok) {
        setFileNote(result.message)
        return
      }
      update({ palette: { ...latest.current.palette, file: result.file, colors: result.colors } })
      setFileNote(`${result.copied ? `게임 폴더 밖 파일이라 ${result.file}로 복사했습니다. ` : ''}${result.colors.length}색을 읽어 팔레트 색에 넣었습니다.`)
    } catch (e) {
      setFileNote(errorText(e))
    }
  }

  const gridProblem = problemFor('criteria.grid')
  const paletteProblem = problemFor('criteria.palette')
  // A draft the save refused (a one-colour palette) keeps the button off too, not only the saved spec's problems.
  const ready = view.sendProblems.length === 0 && problems.length === 0

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {problems.length > 0 ? problems[0].message : !ready ? view.sendProblems[0].message : view.stale ? view.job.hint : '기준을 다 정했습니다.'}
        </p>
        <Button
          variant="primary"
          disabled={!ready}
          onClick={() =>
            void settle().then((ok) => {
              if (ok) onNext()
            })
          }
        >
          닫기
        </Button>
      </div>

      <div className="mk-criteria">
        {Facts && <Facts view={view} />}
        <div className="mk-criteria-fields">
      <section aria-label="그림체 선택" className="panel">
        {fields.skeletonStyles ? <ArtStylePicker
          value={criteria.artStyle}
          disabled={frozen}
          onChange={(artStyle) => update({ artStyle, artStyleOverrides: {} })}
          onSkeleton={() => void settle().then((ok) => {
            if (!ok) return
            onSkeleton()
          })}
          onPalette={() => {
            paletteField.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            paletteField.current?.querySelector('button')?.focus({ preventScroll: true })
          }}
        /> : <fieldset disabled={frozen} className="mk-fieldset">
          <legend className="h-card">그림체 · 컨셉</legend>
          <p className="caption">선택한 그림체는 디자인 요청에 들어갑니다.</p>
          <div className="mk-field">
            <label htmlFor={`${id}-style`}>그림체</label>
            <select id={`${id}-style`} className="input" value={criteria.artStyle ?? ''} onChange={(e) => {
              const style = ART_STYLES.find((s) => s.id === e.target.value)
              update({ artStyle: style?.id ?? null, artStyleOverrides: {} })
            }}>
              <option value="">스타일 지정 안 함</option>
              {ART_STYLES.map((style) => <option value={style.id} key={style.id}>{style.label}</option>)}
            </select>
          </div>
          <details><summary>자세히</summary><p className="mono">{artStylePrompt(criteria.artStyle) ?? '별도 스타일 문장을 추가하지 않습니다.'}</p></details>
        </fieldset>}
      </section>

        <section aria-label="직접 정할 것" className="panel">
          <div className="panel-head">
            <span className="eyebrow">직접 정할 것</span>
            <span className="caption">{view.locked ? '에이전트가 시작해서 바꿀 수 없습니다' : '입력하면 바로 저장합니다'}</span>
          </div>
          <fieldset disabled={frozen} className="mk-fieldset">
            <div className="mk-field">
              <label htmlFor={`${id}-desc`}>{fields.description}</label>
              <textarea
                id={`${id}-desc`}
                className="input"
                rows={3}
                maxLength={view.spec.kind === 'map' ? 2000 : undefined}
                value={criteria.description}
                placeholder={fields.placeholder}
                onChange={(e) => update({ description: e.target.value })}
              />
              <span className="caption">디자인 요청에 그대로 들어갑니다. 영어로 적으면 그림이 더 잘 맞습니다.</span>
            </div>

            {fields.equipment && <LineList
              label="장비"
              note="손에 든 것, 입은 것"
              placeholder="예: 앞손에 녹슨 짧은 칼"
              items={criteria.equipment}
              onChange={(equipment) => update({ equipment })}
            />}
            <KeepList
              placeholder={fields.mustKeep}
              items={criteria.mustKeep}
              colors={criteria.palette.colors}
              needsColor={kindOf(view.spec) === 'character'}
              problem={problemFor('criteria.mustKeep')}
              onChange={(mustKeep) => update({ mustKeep })}
            />

            <div ref={paletteField} className="mk-field" role="group" aria-labelledby={`${id}-palette`}>
              <span id={`${id}-palette`}>팔레트</span>
              <div className="mk-file-row">
                <Button icon={<Icon name="folder" />} onClick={() => void pickPalette()}>
                  {criteria.palette.file === null ? '파일 고르기' : '다른 파일 고르기'}
                </Button>
                {criteria.palette.file !== null && (
                  <>
                    <span className="mono mk-file-name" title={criteria.palette.file}>
                      {criteria.palette.file}
                    </span>
                    <Button
                      variant="text"
                      onClick={() => {
                        update({ palette: { ...criteria.palette, file: null } })
                        setFileNote(null)
                      }}
                    >
                      파일 빼기
                    </Button>
                  </>
                )}
              </div>
              <span role="status" className="caption">
                {fileNote ?? '.gpl 파일을 고르면 색을 읽어 옵니다. 게임 폴더 밖 파일은 palettes/에 복사해서 씁니다.'}
              </span>
              <PaletteSwatches colors={criteria.palette.colors} onChange={(colors) => update({ palette: { ...criteria.palette, colors } })} />
              <span className="caption">
                {paletteProblem ?? `${criteria.palette.colors.length}색 · 색을 누르면 바꾸고 ×로 뺍니다. 2–64색을 씁니다.`}
              </span>
            </div>

            <div className="mk-field">
              <span id={`${id}-grid`}>격자 칸 수</span>
              <div className="mk-grid" role="group" aria-labelledby={`${id}-grid`}>
                <input
                  className="input"
                  type="number"
                  min={view.spec.kind === 'prop' || view.spec.kind === 'map' ? 8 : 16}
                  max={view.spec.kind === 'map' ? 128 : view.spec.kind === 'prop' ? 512 : 256}
                  aria-label="가로 칸"
                  disabled={view.spec.kind === 'prop' || view.spec.kind === 'material' || view.spec.kind === 'tileset' || view.spec.kind === 'map'}
                  aria-invalid={gridProblem !== null}
                  value={gridText.cols}
                  onChange={(e) => changeGrid('cols', e.target.value)}
                />
                <span aria-hidden="true">×</span>
                <input
                  className="input"
                  type="number"
                  min={view.spec.kind === 'prop' || view.spec.kind === 'map' ? 8 : 16}
                  max={view.spec.kind === 'map' ? 128 : view.spec.kind === 'prop' ? 1024 : 256}
                  aria-label="세로 칸"
                  disabled={view.spec.kind === 'prop' || view.spec.kind === 'material' || view.spec.kind === 'tileset' || view.spec.kind === 'map'}
                  aria-invalid={gridProblem !== null}
                  value={gridText.rows}
                  onChange={(e) => changeGrid('rows', e.target.value)}
                />
              </div>
              <span className="caption">{gridProblem ?? (view.spec.kind === 'map' ? '한 칸을 한 픽셀로 줄여 색상표를 만듭니다. 1 구성에서 칸 수를 바꿀 수 있습니다.' : view.spec.kind === 'tileset' ? '모든 경계를 담은 견본 크기입니다. 1 구성에서 바꿀 수 있습니다.' : view.spec.kind === 'material' ? '디자인은 한 칸의 두 배로 그린 뒤 깨끗한 한 칸을 고릅니다.' : view.spec.kind === 'prop' ? '차지하는 칸과 위쪽 여유로 정한 크기입니다. 1 크기에서 바꿀 수 있습니다.' : '그림을 이 칸 수로 그리라고 요청합니다. 기본은 캔버스 크기입니다.')}</span>
            </div>

            {view.spec.kind === 'material' || view.spec.kind === 'tileset' || view.spec.kind === 'map' ? <p className="caption">외곽선 없음 · 고른 밝기로 면을 채웁니다.</p> : <div className="mk-field" role="radiogroup" aria-labelledby={`${id}-outline`}>
              <span id={`${id}-outline`}>외곽선</span>
              <div className="mk-options">
                {OUTLINE_OPTIONS.map((o) => (
                  <label key={o.id} className="mk-option">
                    <input type="radio" name={`${id}-outline`} checked={criteria.outline === o.id} onChange={() => update({ outline: o.id })} />
                    <span className="mk-option-text">
                      <span>{o.label}</span>
                      <span className="caption">{o.note}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>}
          </fieldset>
        </section>
        </div>
      </div>
    </>
  )
}

/** 색 추가's grey: one not in the palette yet (an unchanged new swatch is still a colour of its own), 50% first. */
function newGrey(colors: readonly string[]): string {
  const levels = [128, 160, 96, 192, 64, 224, 32, ...Array.from({ length: 256 }, (_, i) => i)]
  const greys = levels.map((n) => `#${n.toString(16).padStart(2, '0').repeat(3)}`)
  return greys.find((g) => !colors.includes(g)) ?? '#808080'
}

/**
 * 팔레트 색 as swatches: pressing one opens the app's colour picker under it (ColorPopover), × takes it out, 색 추가 adds a
 * grey one and opens its picker.
 */
function PaletteSwatches({ colors, onChange }: { colors: string[]; onChange: (colors: string[]) => void }) {
  /** The swatch whose picker is open. */
  const [open, setOpen] = useState<number | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const swatches = useRef(new Map<number, HTMLButtonElement>())
  // Esc gives the focus back to the swatch; a press or Tab elsewhere leaves it where the user put it.
  const close = useCallback((returnFocus: boolean): void => {
    const was = openRef.current
    setOpen(null)
    if (returnFocus && was !== null) swatches.current.get(was)?.focus()
  }, [])
  const doubled = new Set(colors).size < colors.length
  return (
    <div className="mk-palette">
      {colors.length > 0 && (
        <ul className="mk-palette-list" aria-label={`팔레트 ${colors.length}색`}>
          {colors.map((c, i) => (
            <li key={i}>
              <button
                ref={(el) => {
                  if (el === null) swatches.current.delete(i)
                  else swatches.current.set(i, el)
                }}
                type="button"
                className="mk-swatch"
                style={{ background: c }}
                aria-label={`${i + 1}번째 색 ${c} 바꾸기`}
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
              />
              <button
                type="button"
                className="mk-swatch-remove"
                aria-label={`${i + 1}번째 색 ${c} 빼기`}
                onClick={() => {
                  setOpen(null)
                  onChange(colors.filter((_, j) => j !== i))
                }}
              >
                <Icon name="close" size={14} />
              </button>
              {open === i && (
                <ColorPopover
                  color={c}
                  label={`${i + 1}번째 색`}
                  anchor={() => swatches.current.get(i) ?? null}
                  onChange={(next) => onChange(colors.map((x, j) => (j === i ? next : x)))}
                  onClose={close}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <Button
        icon={<Icon name="plus" />}
        disabled={colors.length >= 64}
        onClick={() => {
          onChange([...colors, newGrey(colors)])
          setOpen(colors.length)
        }}
      >
        색 추가
      </Button>
      {doubled && <p className="caption">같은 색이 두 칸 있습니다. 저장할 때 하나로 합칩니다.</p>}
    </div>
  )
}

interface KeepListProps {
  placeholder: string
  items: MustKeep[]
  /** The palette's colours: each detail's colour is one of them. */
  colors: string[]
  /** A character needs at least one detail with a palette colour (the save says so otherwise). */
  needsColor: boolean
  problem: string | null
  onChange: (items: MustKeep[]) => void
}

/**
 * 꼭 남길 디테일 as chips, each with its colour from the palette (pressing the dot opens the palette under the list, 색 없음
 * clears it). A new detail on a character with no coloured one yet opens its colour choice at once.
 */
function KeepList({ placeholder, items, colors, needsColor, problem, onChange }: KeepListProps) {
  const [draft, setDraft] = useState('')
  /** The detail whose colour choice is open. */
  const [open, setOpen] = useState<string | null>(null)
  const id = useId()
  const add = (): void => {
    const text = draft.trim()
    if (text === '' || items.some((x) => x.text === text)) return
    onChange([...items, { text, color: null }])
    setDraft('')
    if (needsColor && !items.some((x) => x.color !== null)) setOpen(text)
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    add()
  }
  const setColor = (text: string, color: string | null): void => {
    onChange(items.map((x) => (x.text === text ? { ...x, color } : x)))
    setOpen(null)
  }
  const choosing = items.find((x) => x.text === open) ?? null
  return (
    <div className="mk-field" role="group" aria-labelledby={id}>
      <span>
        <span id={id}>꼭 남길 디테일</span> <span className="caption">픽셀로 줄일 때도 남깁니다 · 색을 고르면 요청과 검사에 들어갑니다</span>
      </span>
      {items.length > 0 && (
        <ul className="mk-chips">
          {items.map((item) => (
            <li key={item.text}>
              <button type="button" className="mk-keep-color" data-empty={item.color === null} style={item.color === null ? undefined : { background: item.color }}
                aria-label={`${item.text} 색 고르기${item.color === null ? '' : ` (지금 ${item.color})`}`} aria-expanded={open === item.text}
                onClick={() => setOpen(open === item.text ? null : item.text)} />
              {item.text}
              <button type="button" aria-label={`${item.text} 지우기`} onClick={() => {
                if (open === item.text) setOpen(null)
                onChange(items.filter((x) => x.text !== item.text))
              }}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {choosing !== null && (
        <div className="mk-keep-colors" role="group" aria-label={`${choosing.text}의 색`}>
          {colors.length === 0 ? <span className="caption">팔레트를 먼저 정하세요.</span> : colors.map((c) => (
            <button key={c} type="button" className="mk-swatch" style={{ background: c }} aria-label={c} aria-pressed={choosing.color === c} onClick={() => setColor(choosing.text, c)} />
          ))}
          <Button variant="text" pressed={choosing.color === null} onClick={() => setColor(choosing.text, null)}>색 없음</Button>
        </div>
      )}
      <div className="mk-add">
        <input className="input" value={draft} placeholder={placeholder} aria-label="꼭 남길 디테일 추가" onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} />
        <Button icon={<Icon name="plus" />} disabled={draft.trim() === ''} onClick={add}>
          추가
        </Button>
      </div>
      {problem !== null ? <span className="caption">{problem}</span>
        : needsColor && !items.some((x) => x.color !== null && colors.includes(x.color)) && <span className="caption">캐릭터는 하나 이상에 팔레트 색을 고릅니다 (예: 노란 눈 → 그 노란색).</span>}
    </div>
  )
}

interface LineListProps {
  label: string
  note: string
  placeholder: string
  items: string[]
  onChange: (items: string[]) => void
}

/** Short lines as chips (장비, 꼭 남길 디테일): type + Enter or 추가, × removes. */
function LineList({ label, note, placeholder, items, onChange }: LineListProps) {
  const [draft, setDraft] = useState('')
  const id = useId()
  const add = (): void => {
    const text = draft.trim()
    if (text === '' || items.includes(text)) return
    onChange([...items, text])
    setDraft('')
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    add()
  }
  return (
    <div className="mk-field" role="group" aria-labelledby={id}>
      <span>
        <span id={id}>{label}</span> <span className="caption">{note}</span>
      </span>
      {items.length > 0 && (
        <ul className="mk-chips">
          {items.map((item) => (
            <li key={item}>
              {item}
              <button type="button" aria-label={`${item} 지우기`} onClick={() => onChange(items.filter((x) => x !== item))}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mk-add">
        <input className="input" value={draft} placeholder={placeholder} aria-label={`${label} 추가`} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} />
        <Button icon={<Icon name="plus" />} disabled={draft.trim() === ''} onClick={add}>
          추가
        </Button>
      </div>
    </div>
  )
}
