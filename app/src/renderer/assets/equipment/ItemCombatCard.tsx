import { useState } from 'react'
import type { WeaponItem } from '../../../shared/types'
import { isItemCombat } from '../../../shared/weapon'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'

export function ItemCombatCard({ gameId, item }: { gameId: string; item: WeaponItem }) {
  const { data, loading, error } = useWorkbenchQuery((wb) => wb.skillNames(gameId), [gameId], { gameId, scopes: ['assets'] })
  const [edit, setEdit] = useState<{ add: string; multiply: string; skills: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  const [problem, setProblem] = useState('')
  const draft = edit ?? {
    add: String(item.combat?.damage.add ?? 0),
    multiply: String(item.combat?.damage.multiply ?? 1),
    skills: item.combat?.skills ?? [],
  }
  const names = Object.keys(data?.table.skills ?? {}).sort()
  const combat = { damage: { add: Number(draft.add), multiply: Number(draft.multiply) }, skills: draft.skills }
  const valid = draft.add !== '' && draft.multiply !== '' && isItemCombat(combat)
  const patch = (next: Partial<typeof draft>) => {
    setEdit({ ...draft, ...next })
    setSaved('')
    setProblem('')
  }
  const save = async () => {
    if (!valid || !edit || busy) return
    setBusy(true)
    setProblem('')
    try {
      const result = await window.wb.saveItemCombat(gameId, item.name, combat)
      if (!result.ok) { setProblem(result.message); return }
      setSaved('전투 값을 저장했습니다.')
    } catch (cause) {
      setProblem(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  return <section className="as-field" aria-label="전투">
    <h3 className="as-section-head">전투</h3>
    <label className="as-field">피해 더하기
      <input className="input" type="number" step="any" value={draft.add} disabled={busy}
        onChange={(event) => patch({ add: event.target.value })} />
    </label>
    <label className="as-field">피해 곱하기
      <input className="input" type="number" step="any" min={0} value={draft.multiply} disabled={busy}
        onChange={(event) => patch({ multiply: event.target.value })} />
    </label>
    <div className="as-field" role="group" aria-label="게임에서 부르는 스킬 이름">
      <span>게임에서 부르는 스킬 이름</span>
      {names.map((name) => <label key={name}>
        <input type="checkbox" checked={draft.skills.includes(name)} disabled={busy}
          onChange={(event) => patch({ skills: event.target.checked ? [...draft.skills, name] : draft.skills.filter((key) => key !== name) })} /> {name}
      </label>)}
      {!names.length && <p className="caption">{loading ? '스킬 대응표 읽는 중' : error || '스킬 대응표에 등록된 이름이 없습니다.'}</p>}
    </div>
    <Button disabled={busy || !edit || !valid || !!saved} onClick={() => void save()}>전투 값 저장</Button>
    {saved && <p className="caption" role="status">{saved}</p>}
    {problem && <p className="animation-error" role="alert">{problem}</p>}
  </section>
}
