import type { CharacterSizeReference } from '../../../shared/contracts/maker'
import type { ItemSettings } from '../../../shared/maker/files'

export function WeaponCharacterSelect({ item, characters, onChange }: {
  item: ItemSettings
  characters: readonly CharacterSizeReference[]
  onChange: (item: ItemSettings) => void
}) {
  if (!item.held) return null
  return <label className="mk-field">
    <span>무기를 들 캐릭터</span>
    <select className="input" value={item.madeFor ?? ''} onChange={(e) => onChange({ ...item, madeFor: e.target.value || undefined })}>
      <option value="">일반 아이템</option>
      {item.madeFor && !characters.some((character) => character.name === item.madeFor) &&
        <option value={item.madeFor}>{item.madeFor}</option>}
      {characters.map(({ name, title }) => <option key={name} value={name}>{title}</option>)}
    </select>
    <span className="caption">캐릭터를 고르면 이 아이템을 무기 네 자세로 만듭니다.</span>
  </label>
}
