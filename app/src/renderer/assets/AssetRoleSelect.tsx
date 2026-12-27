import { useState } from 'react'
import { ASSET_ROLES, isAssetRole, type AssetRole } from '../../shared/contracts/assets'
import { errorText } from '../input'

export function AssetRoleOptions({ character = false }: { character?: boolean }) {
  return Object.entries(ASSET_ROLES).filter(([role]) => character || role !== 'portrait').map(([role, label]) => <option key={role} value={role}>{label}</option>)
}

export function AssetRoleSelect({ gameId, name, role, onSaved, character }: {
  character?: boolean; gameId: string; name: string; role?: AssetRole; onSaved: (role: AssetRole) => void
}) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const save = async (next: string): Promise<void> => {
    if (!isAssetRole(next)) return
    setNotice('')
    setBusy(true)
    try {
      const result = await window.wb.assetSetRole(gameId, name, next)
      if (result.ok) onSaved(next)
      else setNotice(result.message)
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return <div>
    <label>게임 역할 <select className="input" value={role ?? ''} disabled={busy} onChange={event => void save(event.target.value)}>
      <option value="" disabled>고르기</option>
      <AssetRoleOptions character={character} />
    </select></label>
    {character && role !== 'portrait' && <span className="caption">대화 초상화로 바꾸면 맞는 범위를 지웁니다.</span>}
    {notice && <p role="alert">{notice}</p>}
  </div>
}
