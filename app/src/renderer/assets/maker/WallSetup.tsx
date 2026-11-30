import { useState } from 'react'
import type { WallSettings } from '../../../shared/maker/wall'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { changedFields, settleKept, type KeptSetup, type SetupProps } from './ItemSetup'

export function WallFields({ wall, onChange }: { wall: WallSettings; onChange: (wall: WallSettings) => void }) {
  return <div className="na-row">
    <label className="na-field"><span className="na-label">벽 높이</span>
      <select className="input" value={wall.height} onChange={(e) => onChange({ ...wall, height: Number(e.target.value) })}>
        {[1, 2, 3, 4].map((height) => <option value={height} key={height}>{height}칸</option>)}
      </select>
    </label>
    <label className="na-field"><span className="na-label">벽 조각</span>
      <select className="input" value={wall.layout} onChange={(e) => onChange({ ...wall, layout: e.target.value === '10' ? 10 : 6 })}>
        <option value={6}>6장</option><option value={10}>10장</option>
      </select>
    </label>
  </div>
}

export function WallSetup({ gameId, view, onSaved, onNext, saving, kept }: SetupProps<'wall'>) {
  const restored = kept.current?.kind === 'wall' ? kept.current : null
  const [wall, setWall] = useState({ ...view.spec.wall, ...restored?.changes })
  const [problems, setProblems] = useState<string[]>(restored?.problems ?? [])

  const update = (next: WallSettings): void => {
    setWall(next)
    const edit: KeptSetup = { kind: 'wall', changes: changedFields(next, view.spec.wall), problems: [] }
    kept.current = edit
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'wall', wall: next })
      const why = result.ok ? null : result.problems.map((problem) => problem.message)
      setProblems(why ?? [])
      settleKept(kept, edit, why)
      if (result.ok) await onSaved()
      return result.ok
    }).catch((e: unknown) => {
      const why = [errorText(e)]
      setProblems(why)
      settleKept(kept, edit, why)
      return false
    })
  }
  return <>
    <div className="mk-bar">
      <p role="status">높은 벽의 높이와 조각 수를 정하세요.</p>
      <Button variant="primary" onClick={() => { void saving.current.then((saved) => { if (saved && kept.current?.kind !== 'wall') onNext() }) }}>닫기</Button>
    </div>
    {problems.length > 0 && <ul role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    <fieldset className="mk-fieldset" disabled={view.locked}><WallFields wall={wall} onChange={update} /></fieldset>
  </>
}
