import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react'
import { patchCriteria, type Criteria, type CriteriaPatch, type MustKeep } from '../../../shared/maker/files'
import { kindOf } from '../../../shared/maker/kinds'
import type { Problem } from '../../../shared/maker/result'
import type { MakerActionResult, MakerView } from '../../../shared/types'
import { errorText, positiveInt } from '../../input'
import { Button, Icon } from '../../ui'
import { useSaveQueue } from '../../wb/useSaveQueue'
import { ColorPopover } from './ColorPopover'
import { screenOf } from './kindScreens'

interface CriteriaProps {
  gameId: string
  view: MakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  onNext: () => void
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
export function CriteriaForm({ gameId, view, onSaved, onNext, saves, saving, edits }: CriteriaProps) {
  const [criteria, setCriteria] = useState<Criteria>(() => patchCriteria(view.spec.criteria, edits.current))
  const [gridText, setGridText] = useState({ cols: String(criteria.grid.cols), rows: String(criteria.grid.rows) })
  const [problems, setProblems] = useState<Problem[]>([])
  const save = useSaveQueue()
  // Every render: the wait below sends a failed change again with this render's handlers.
  useEffect(() => {
    if (saves) saves.current = settle
  })
  const id = useId()
  const frozen = view.locked || view.fileProblem !== null
  const kind = kindOf(view.spec)
  const screen = screenOf(kind)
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
  const gridProblem = problemFor('criteria.grid')
  // A draft the save refused (a one-colour palette) keeps the button off too, not only the saved spec's problems.
  const ready = view.sendProblems.length === 0 && problems.length === 0

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {problems.length > 0 ? problems[0].message : !ready ? view.sendProblems[0].message : view.stale ? view.job.hint : '다 정했습니다. 닫아도 됩니다.'}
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
        <div className="mk-criteria-fields">
        <section aria-label="직접 정할 것" className="panel">
          <div className="panel-head">
            <span className="eyebrow">직접 정할 것</span>
            <span className="caption">{view.locked ? '에이전트가 시작해서 바꿀 수 없습니다' : '입력하면 바로 저장합니다'}</span>
          </div>
          <fieldset disabled={frozen} className="mk-fieldset">
            {fields.equipment && <LineList
              label="장비"
              note="손에 든 것, 입은 것"
              placeholder="예: 가까운 쪽 손에 녹슨 짧은 칼"
              items={criteria.equipment}
              onChange={(equipment) => update({ equipment })}
            />}
            <KeepList
              placeholder={fields.mustKeep}
              items={criteria.mustKeep}
              colors={view.spec.criteria.palette.colors}
              needsColor={kind === 'character'}
              checksColor={kind === 'character' || kind === 'item' || kind === 'prop'}
              problem={problemFor('criteria.mustKeep')}
              onChange={(mustKeep) => update({ mustKeep })}
            />

            {kind === 'character' && <div className="mk-field">
              <span id={`${id}-grid`}>격자 칸 수</span>
              <div className="mk-grid" role="group" aria-labelledby={`${id}-grid`}>
                <input
                  className="input"
                  type="number"
                  min={16}
                  max={256}
                  aria-label="가로 칸"
                  aria-invalid={gridProblem !== null}
                  value={gridText.cols}
                  onChange={(e) => changeGrid('cols', e.target.value)}
                />
                <span aria-hidden="true">×</span>
                <input
                  className="input"
                  type="number"
                  min={16}
                  max={256}
                  aria-label="세로 칸"
                  aria-invalid={gridProblem !== null}
                  value={gridText.rows}
                  onChange={(e) => changeGrid('rows', e.target.value)}
                />
              </div>
              <span className="caption">{gridProblem ?? '그림을 이 칸 수로 그리라고 요청합니다. 기본은 캔버스 크기입니다.'}</span>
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
export function PaletteSwatches({ colors, onChange }: { colors: string[]; onChange: (colors: string[]) => void }) {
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
  checksColor: boolean
  needsColor: boolean
  problem: string | null
  onChange: (items: MustKeep[]) => void
}

/**
 * 꼭 남길 디테일 as chips, each with its colour from the palette (pressing the dot opens the palette under the list, 색 없음
 * clears it). A new detail on a character with no coloured one yet opens its colour choice at once.
 */
function KeepList({ placeholder, items, colors, needsColor, checksColor, problem, onChange }: KeepListProps) {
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
        <span id={id}>꼭 남길 디테일</span> <span className="caption">픽셀로 줄일 때도 남길 디테일입니다.{checksColor && ' 색을 고르면 에이전트가 그 색이 남았는지 검사합니다.'}</span>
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
