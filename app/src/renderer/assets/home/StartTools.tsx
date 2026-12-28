import { useState, type ReactNode } from 'react'
import { startPicturePath, type StartScreen } from '../../../shared/gameScreen'
import { errorText } from '../../input'
import { Button } from '../../ui/Button'

type Picture = { title: string; path: string; hash?: string; image?: string | null }
type Slot = 'background' | 'logo'

export function StartTools({ gameId, start, saving, onChange, onError, children }: {
  gameId: string; start: StartScreen; saving: boolean; children: ReactNode
  onChange: (next: StartScreen, hash?: string) => void; onError: (message: string) => void
}) {
  const [picker, setPicker] = useState<Slot>()
  const [pictures, setPictures] = useState<Picture[]>([])
  async function open(slot: Slot) {
    if (picker === slot) return setPicker(undefined)
    setPicker(slot)
    try {
      const [backgrounds, icons] = await Promise.all([window.wb.makerRoomBackgrounds(gameId), window.wb.gameScreenIcons(gameId)])
      setPictures(await Promise.all([
        ...backgrounds.flatMap(({ path, name, hash }) => hash ? [window.wb.aixelImage(gameId,
          { path, frameWidth: 0, frameHeight: 0, frameCount: 1 }).then(sheet => ({
            title: name, path: startPicturePath(hash), hash, image: sheet?.image
          }))] : []),
        ...icons.map(async icon => ({ ...icon, image: await window.wb.gameScreenIcon(gameId, icon.path) }))
      ]))
    } catch (error) { onError(errorText(error)) }
  }
  function change<K extends keyof StartScreen>(field: K, value?: StartScreen[K], hash?: string) {
    const next = { ...start }
    if (value === undefined) delete next[field]
    else next[field] = value
    setPicker(undefined)
    onChange(next, hash)
  }
  const picture = (slot: Slot, label: string) => <div className="gs-icon-picker">
    <Button variant="segment" disabled={saving} aria-expanded={picker === slot} onClick={() => void open(slot)}>{label}</Button>
    {picker === slot && <div className="gs-icon-options">
      <Button variant="segment" onClick={() => change(slot)}>{slot === 'background' ? '시작 방 어둡게' : '글자로 쓰기'}</Button>
      {pictures.map(({ path, image, title, hash }, i) => <Button key={i} variant="segment" aria-pressed={start[slot] === path}
        onClick={() => change(slot, path, hash)}>{image && <img src={image} alt="" />}{title}</Button>)}
    </div>}
  </div>
  return <div className="gs-counters gs-start-tools" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPicker(undefined)
  }}>
    <label><input type="checkbox" checked={!start.disabled} disabled={saving}
      onChange={() => change('disabled', start.disabled ? undefined : true)} />시작 화면 켜기</label>
    {picture('background', '배경 그림')}
    {picture('logo', '제목 그림')}
    <span>그림 위의 제목과 시작 단추 글을 누르면 고칠 수 있습니다.</span>
    {children}
  </div>
}
