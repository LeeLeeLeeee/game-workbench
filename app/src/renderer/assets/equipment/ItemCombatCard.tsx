import { useState } from 'react'
import type { WeaponItem } from '../../../shared/types'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { useWorkbenchQuery } from '../../wb/useWorkbenchQuery'

/** The game's own skill names this weapon can use. How hard it hits is set under its picture (WeaponStage.tsx). */
export function ItemCombatCard({ gameId, item }: { gameId: string; item: WeaponItem }) {
  const { data, loading, error } = useWorkbenchQuery((wb) => wb.skillNames(gameId), [gameId], { gameId, scopes: ['assets'] })
  const [edit, setEdit] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  const [problem, setProblem] = useState('')
  const skills = edit ?? item.combat?.skills ?? []
  const names = Object.keys(data?.table.skills ?? {}).sort()
  const save = async () => {
    if (!edit || busy) return
    setBusy(true)
    setProblem('')
    try {
      const now = (await window.wb.weaponItems(gameId)).find(({ name }) => name === item.name)
      const result = await window.wb.saveItemCombat(gameId, item.name, { damage: now?.combat?.damage ?? { add: 0, multiply: 1 }, skills: edit })
      if (!result.ok) { setProblem(result.message); return }
      setSaved('전투 값 저장됨')
    } catch (cause) {
      setProblem(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  return <section className="as-field" aria-label="전투">
    <h3 className="as-section-head">전투</h3>
    <div className="as-field" role="group" aria-label="게임 스킬 이름">
      <span>게임 스킬 이름</span>
      {names.map((name) => <label key={name}>
        <input type="checkbox" checked={skills.includes(name)} disabled={busy}
          onChange={(event) => { setEdit(event.target.checked ? [...skills, name] : skills.filter((key) => key !== name)); setSaved(''); setProblem('') }} /> {name}
      </label>)}
      {!names.length && <p className="caption">{loading ? '스킬 대응표 읽는 중' : error || '게임에서 부르는 이름이 붙은 스킬이 없습니다. 스킬 화면의 「코드에서 부를 이름 정하기」에서 이름을 붙이면 여기서 고를 수 있습니다.'}</p>}
    </div>
    <Button disabled={busy || !edit || !!saved} onClick={() => void save()}>전투 값 저장</Button>
    {saved && <p className="caption" role="status">{saved}</p>}
    {problem && <p className="animation-error" role="alert">{problem}</p>}
  </section>
}
