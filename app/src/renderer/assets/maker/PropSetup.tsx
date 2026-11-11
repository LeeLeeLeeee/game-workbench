import { useEffect, useId, useRef, useState } from 'react'
import { DEFAULT_TILE_SIZE, type CameraView } from '../../../shared/maker/kinds'
import { isPropSettings, propCanvas, propDiamond, type PropSettings } from '../../../shared/maker/prop'
import { imageRequestTooLarge } from '../../../shared/maker/requests'
import { ASSET_NAME } from '../../../shared/maker/spec'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import type { SetupProps } from './ItemSetup'

export function PropSetup({ gameId, view, onCreated, onSaved, onNext, saving }: SetupProps<'prop'>) {
  const [name, setName] = useState(view?.char ?? '')
  const [prop, setProp] = useState<PropSettings>(view?.spec.prop ?? { footprint: [1, 1], tileSize: DEFAULT_TILE_SIZE, heightAllowance: 2, shadow: false })
  const [camera, setCamera] = useState<CameraView>('side')
  const [loaded, setLoaded] = useState(false)
  const [gameTile, setGameTile] = useState(DEFAULT_TILE_SIZE)
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const saved = useRef(true)
  const id = useId()
  const locked = view?.locked ?? false
  useEffect(() => {
    let alive = true
    window.wb.makerGameSettings(gameId).then((game) => {
      if (!alive) return
      setCamera(game.view)
      setGameTile(game.tileSize ?? DEFAULT_TILE_SIZE)
      if (view === null) setProp((previous) => ({ ...previous, tileSize: game.tileSize ?? DEFAULT_TILE_SIZE, view: game.view }))
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, view === null])
  const update = (next: PropSettings): void => {
    setProp(next)
    saved.current = isPropSettings(next)
    if (!saved.current) { setProblems(['차지하는 칸은 1–8칸, 위쪽 여유는 0–8칸으로 정하세요.']); return }
    setProblems([])
    if (view === null) return
    saved.current = false
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'prop', prop: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
    }).catch((e: unknown) => setProblems([errorText(e)]))
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerCreate(gameId, name, { kind: 'prop', prop })
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) onCreated(name)
    } catch (e) { setProblems([errorText(e)]) } finally { setBusy(false) }
  }
  const valid = isPropSettings(prop)
  const [width, height] = valid ? propCanvas(prop) : [0, 0]
  const quarter = (prop.view ?? camera) === 'quarter'
  return <>
    <div className="mk-bar">
      <p role="status">차지하는 칸과 위쪽 여유를 정하세요.</p>
      <Button variant="primary" disabled={!loaded || busy || !valid || !ASSET_NAME.test(name)} onClick={() => {
        if (view === null) { void create(); return }
        void saving.current.then(() => { if (saved.current) onNext() })
      }}>{view === null ? '이 크기로 시작' : '기준 정하기'}<Icon name="chevronRight" /></Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
    <section className="panel mk-prop-setup" aria-label="프롭 크기">
      <div className="mk-prop-fields">
      <fieldset disabled={locked || busy || !loaded} className="mk-fieldset">
        <div className="mk-field"><label htmlFor={`${id}-name`}>이름</label>
          <input id={`${id}-name`} className="input mono" value={name} disabled={view !== null} autoComplete="off" spellCheck={false} placeholder="oak_tree" onChange={(e) => setName(e.target.value)} />
          <span className="caption">영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자</span>
        </div>
        <div className="mk-options">{(['가로 칸 수', '세로 칸 수'] as const).map((label, index) => <label className="mk-field" key={label}>{label}
          <input className="input" type="number" min={1} max={8} step={1} value={prop.footprint[index]} onChange={(e) => update({ ...prop, footprint: index === 0 ? [Number(e.target.value), prop.footprint[1]] : [prop.footprint[0], Number(e.target.value)] })} />
        </label>)}</div>
        <div className="mk-field"><label htmlFor={`${id}-height`}>위쪽 여유 (칸)</label><input id={`${id}-height`} aria-describedby={`${id}-height-help`} className="input" type="number" min={0} max={8} step={1} value={prop.heightAllowance} onChange={(e) => update({ ...prop, heightAllowance: Number(e.target.value) })} /><span id={`${id}-height-help`} className="caption">나무처럼 바닥보다 높이 솟는 만큼 더합니다.</span></div>
        <div className="mk-field" role="radiogroup" aria-label="그림자"><span>그림자</span><div className="mk-options">{[true, false].map((shadow) => <label className="mk-option" key={String(shadow)}><input type="radio" name={`${id}-shadow`} checked={prop.shadow === shadow} onChange={() => update({ ...prop, shadow })} />{shadow ? '예' : '아니요'}</label>)}</div></div>
      </fieldset>
      {!locked && view !== null && <Button disabled={!loaded || busy || prop.tileSize === gameTile} onClick={() => update({ ...prop, tileSize: gameTile })}>게임의 한 칸 크기로 맞추기</Button>}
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
