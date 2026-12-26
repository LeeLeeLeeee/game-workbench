import type { PlayAssetList } from '../../../shared/types'
import { EffectThumb } from '../../assets/play/EffectThumb'

/** The game's effects as pictures; `none` when there may be no picture. */
export function PicturePop({ title, plays, value, onPick, none = true }: { title: string; plays: PlayAssetList; value?: string | null; onPick: (id: string | undefined) => void; none?: boolean }) {
  const list = plays.effects.filter(({ effect }) => effect)
  return <div className="ss-pop-column" role="group" aria-label={title}><span className="cs-pop-text">{title}</span>
    <div className="ss-pictures">
      {none && <button type="button" aria-pressed={!value} onClick={() => onPick(undefined)}><i>없음</i></button>}
      {value && !list.some(({ id }) => id === value) && <button type="button" aria-pressed><i>파일 없음</i><span>{value}</span></button>}
      {list.map(({ id, effect, sheetImage, layerImages }) => effect && <button key={id} type="button" aria-pressed={id === value} title={effect.name} onClick={() => onPick(id)}>
        <EffectThumb effect={effect} sheet={sheetImage} layerImages={layerImages} size={58} transparent /><span>{effect.name}</span></button>)}
      {!list.length && <span className="cs-pop-text">게임에 이펙트가 없습니다. aixel에서 가져오세요</span>}
    </div></div>
}
