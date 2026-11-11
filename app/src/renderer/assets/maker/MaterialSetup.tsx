import { useEffect, useId, useRef, useState } from 'react'
import { DEFAULT_TILE_SIZE } from '../../../shared/maker/kinds'
import { REPEAT_DIRECTIONS, type MaterialSettings } from '../../../shared/maker/material'
import { ASSET_NAME } from '../../../shared/maker/spec'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import type { SetupProps } from './ItemSetup'

export function MaterialSetup({ gameId, view, onCreated, onSaved, onNext, saving }: SetupProps<'material'>) {
  const [name, setName] = useState(view?.char ?? '')
  const [material, setMaterial] = useState<MaterialSettings>(view?.spec.material ?? { tileSize: DEFAULT_TILE_SIZE, repeat: 'both', variants: 1 })
  const [loaded, setLoaded] = useState(view !== null)
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const saved = useRef(true)
  const id = useId()
  useEffect(() => {
    if (view !== null) return
    let alive = true
    void window.wb.makerGameSettings(gameId).then((game) => {
      if (!alive) return
      setMaterial((current) => ({ ...current, tileSize: game.tileSize ?? DEFAULT_TILE_SIZE, view: game.view }))
      setLoaded(true)
    }).catch((e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId, view])

  const update = (next: MaterialSettings): void => {
    setMaterial(next)
    if (view === null) return
    saved.current = false
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'material', material: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
    }).catch((e: unknown) => setProblems([errorText(e)]))
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerCreate(gameId, name, { kind: 'material', material })
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) onCreated(name)
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }
  return <>
    <div className="mk-bar">
      <p role="status">반복 방향과 변형 수를 정하세요.</p>
      <Button variant="primary" disabled={!loaded || busy || !ASSET_NAME.test(name)} onClick={() => {
        if (view === null) { void create(); return }
        void saving.current.then(() => { if (saved.current) onNext() })
      }}>{view === null ? '이 크기로 시작' : '기준 정하기'}<Icon name="chevronRight" /></Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
    <section className="panel mk-material-setup" aria-label="재질 크기">
      <fieldset disabled={!loaded || view?.locked || busy} className="mk-fieldset">
        <div className="mk-field"><label htmlFor={`${id}-name`}>이름</label>
          <input id={`${id}-name`} className="input mono" value={name} disabled={view !== null} autoComplete="off" spellCheck={false} placeholder="stone_floor" onChange={(e) => setName(e.target.value)} />
          <span className="caption">영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자</span>
        </div>
        <div className="mk-field"><label htmlFor={`${id}-tile`}>한 칸 크기 (px)</label>
          <input id={`${id}-tile`} className="input" type="number" value={material.tileSize} readOnly />
          <span className="caption">게임 시점 옆에서 정한 크기입니다. 이미 만든 재질의 크기는 바뀌지 않습니다.</span>
        </div>
        <div className="mk-field" role="radiogroup" aria-label="반복 방향"><span>반복 방향</span><div className="mk-options">
          {REPEAT_DIRECTIONS.map((direction) => <label className="mk-option" key={direction.id}><input type="radio" name={`${id}-repeat`} checked={material.repeat === direction.id} onChange={() => update({ ...material, repeat: direction.id })} />{direction.label}</label>)}
        </div></div>
        <div className="mk-field"><label htmlFor={`${id}-variants`}>변형 수</label>
          <select id={`${id}-variants`} className="input" value={material.variants} onChange={(e) => update({ ...material, variants: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}종</option>)}
          </select>
          <span className="caption">가장자리는 같게 두고 안쪽 무늬만 조금 바꿉니다.</span>
        </div>
      </fieldset>
      <div className="mk-material-sample" aria-label="반복 배치 예시"><div className="mk-material-sample-grid">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div><p className="caption">타일을 이어 붙여 넓은 면을 만듭니다.</p></div>
    </section>
  </>
}
