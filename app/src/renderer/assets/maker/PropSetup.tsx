import { useEffect, useId, useRef, useState } from 'react'
import { DEFAULT_TILE_SIZE, type CameraView } from '../../../shared/maker/kinds'
import { isPropSettings, propCanvas, propDiamond, type PropSettings } from '../../../shared/maker/prop'
import { imageRequestTooLarge } from '../../../shared/maker/requests'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { changedFields, settleKept, type KeptSetup, type SetupProps } from './ItemSetup'

export function PropSetup({ gameId, view, onSaved, onNext, saving, kept }: SetupProps<'prop'>) {
  const restored = kept.current?.kind === 'prop' ? kept.current : null
  const [prop, setProp] = useState<PropSettings>({ ...view.spec.prop, ...restored?.changes })
  const [camera, setCamera] = useState<CameraView>('side')
  const [loaded, setLoaded] = useState(false)
  const [gameTile, setGameTile] = useState(DEFAULT_TILE_SIZE)
  const [problems, setProblems] = useState<string[]>(restored?.problems ?? [])
  const saved = useRef(!restored?.problems.length)
  const id = useId()
  const locked = view.locked ?? false
  useEffect(() => {
    let alive = true
    window.wb.makerGameSettings(gameId).then((game) => {
      if (!alive) return
      setCamera(game.view)
      setGameTile(game.tileSize ?? DEFAULT_TILE_SIZE)
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId])
  const update = (next: PropSettings): void => {
    setProp(next)
    saved.current = isPropSettings(next)
    const changes = changedFields(next, view.spec.prop)
    if (!saved.current) {
      const why = ['차지하는 칸은 1–8칸, 위쪽 여유는 0–8칸으로 정하세요.']
      setProblems(why)
      kept.current = { kind: 'prop', changes, problems: why }
      // Not saved: 새 에셋's 만들기 시작 waits for this line and stops.
      saving.current = saving.current.then(() => false)
      return
    }
    setProblems([])
    saved.current = false
    const edit: KeptSetup = { kind: 'prop', changes, problems: [] }
    kept.current = edit
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'prop', prop: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      settleKept(kept, edit, result.ok ? null : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
      return result.ok
    }).catch((e: unknown) => { setProblems([errorText(e)]); settleKept(kept, edit, [errorText(e)]); return false })
  }
  const valid = isPropSettings(prop)
  const [width, height] = valid ? propCanvas(prop) : [0, 0]
  const quarter = (prop.view ?? camera) === 'quarter'
  return <>
    <div className="mk-bar">
      <p role="status">차지하는 칸과 위쪽 여유를 정하세요.</p>
      <Button variant="primary" disabled={!loaded || !valid} onClick={() => {
        void saving.current.then(() => { if (saved.current) onNext() })
      }}>닫기</Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
    <section className="panel mk-prop-setup" aria-label="프롭 크기">
      <div className="mk-prop-fields">
      <fieldset disabled={locked || !loaded} className="mk-fieldset">
        <div className="mk-field"><label htmlFor={`${id}-name`}>이름</label>
          <input id={`${id}-name`} className="input mono" value={view.char} disabled autoComplete="off" spellCheck={false} placeholder="oak_tree" />
          <span className="caption">영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자</span>
        </div>
        <div className="mk-options">{(['가로 칸 수', '세로 칸 수'] as const).map((label, index) => <label className="mk-field" key={label}>{label}
          <input className="input" type="number" min={1} max={8} step={1} value={prop.footprint[index]} onChange={(e) => update({ ...prop, footprint: index === 0 ? [Number(e.target.value), prop.footprint[1]] : [prop.footprint[0], Number(e.target.value)] })} />
        </label>)}</div>
        <div className="mk-field"><label htmlFor={`${id}-height`}>위쪽 여유 (칸)</label><input id={`${id}-height`} aria-describedby={`${id}-height-help`} className="input" type="number" min={0} max={8} step={1} value={prop.heightAllowance} onChange={(e) => update({ ...prop, heightAllowance: Number(e.target.value) })} /><span id={`${id}-height-help`} className="caption">나무처럼 바닥보다 높이 솟는 만큼 더합니다.</span></div>
        <div className="mk-field" role="radiogroup" aria-label="그림자"><span>그림자</span><div className="mk-options">{[true, false].map((shadow) => <label className="mk-option" key={String(shadow)}><input type="radio" name={`${id}-shadow`} checked={prop.shadow === shadow} onChange={() => update({ ...prop, shadow })} />{shadow ? '예' : '아니요'}</label>)}</div></div>
      </fieldset>
      {!locked && <Button disabled={!loaded || prop.tileSize === gameTile} onClick={() => update({ ...prop, tileSize: gameTile })}>게임의 한 칸 크기로 맞추기</Button>}
      {valid && imageRequestTooLarge({ cols: width, rows: height }) && <p role="alert" className="mk-message">한 번에 만들 수 있는 크기를 넘었습니다. 칸 수나 위쪽 여유를 줄이세요.</p>}
      </div>
      <div className="mk-prop-preview">
      <p>한 칸 {prop.tileSize}px · 그림 {valid ? `${width}×${height}px` : '—'}</p>
      {valid && <svg role="img" aria-label="차지하는 칸과 바닥선" viewBox={`-1 -1 ${width + 2} ${height + 2}`} width={240} height={240}>
        <defs><pattern id={`${id}-grid`} width={prop.tileSize} height={prop.tileSize} patternUnits="userSpaceOnUse"><path d={`M${prop.tileSize} 0H0V${prop.tileSize}`} fill="none" stroke="#8495a7" strokeWidth={0.25} /></pattern></defs>
        <rect width={width} height={height} fill="#fafafa" stroke="#888" />
        {quarter ? <polygon points={propDiamond(prop).map((p) => p.join(',')).join(' ')} fill="#dbeafe" /> : <rect y={prop.heightAllowance * prop.tileSize} width={width} height={height - prop.heightAllowance * prop.tileSize} fill="#dbeafe" />}
        <rect width={width} height={height} fill={`url(#${id}-grid)`} />
        {quarter && <polygon points={propDiamond(prop).map((p) => p.join(',')).join(' ')} fill="none" stroke="#2a6fdb" strokeWidth={0.5} />}
        <path d={`M0 ${height}H${width}`} stroke="#d02020" strokeWidth={0.5} />
      </svg>}
      <p className="caption">파란 부분은 차지하는 칸, 빨간 선은 바닥입니다.</p>
      </div>
    </section>
  </>
}
