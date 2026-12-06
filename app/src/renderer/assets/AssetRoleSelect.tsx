import { useState } from 'react'
import { ASSET_ROLES, isAssetRole, type AssetRole } from '../../shared/contracts/assets'
import { errorText } from '../input'

export function AssetRoleOptions() {
  return Object.entries(ASSET_ROLES).map(([role, label]) => <option key={role} value={role}>{label}</option>)
}

export function AssetRoleSelect({ gameId, name, role, onSaved }: {
  gameId: string; name: string; role?: AssetRole; onSaved: (role: AssetRole) => void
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
    <label>게임에서 쓰는 역할 <select className="input" value={role ?? ''} disabled={busy} onChange={event => void save(event.target.value)}>
      <option value="" disabled>고르기</option>
      <AssetRoleOptions />
    </select></label>
    {notice && <p role="alert">{notice}</p>}
  </div>
}
