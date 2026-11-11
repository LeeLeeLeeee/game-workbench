import { useId, useRef, useState, type MutableRefObject } from 'react'
import type { ItemSettings } from '../../../shared/maker/files'
import { ITEM_SIZES } from '../../../shared/maker/kinds'
import { ASSET_NAME } from '../../../shared/maker/spec'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { MakerViewOf } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'

export interface SetupProps<K extends ReadyAssetKind = ReadyAssetKind> {
  gameId: string
  view: MakerViewOf<K> | null
  onCreated: (char: string) => void
  onSaved: () => Promise<void>
  onNext: () => void
  saving: MutableRefObject<Promise<void>>
}

/** One square icon; existing drafts save each change before a tab can leave this screen. */
export function ItemSetup({ gameId, view, onCreated, onSaved, onNext, saving }: SetupProps<'item'>) {
  const [name, setName] = useState(view?.char ?? '')
  const [item, setItem] = useState<ItemSettings>(view?.spec.item ?? { size: 32, held: false })
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const saved = useRef(true)
  const id = useId()
  const locked = view?.locked ?? false
  const update = (next: ItemSettings): void => {
    setItem(next)
    if (view === null) return
    saved.current = false
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'item', item: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
    }).catch((e: unknown) => setProblems([errorText(e)]))
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerCreate(gameId, name, { kind: 'item', item })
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
      <p role="status">아이콘 크기와 손에 드는지 정하세요.</p>
      <Button variant="primary" disabled={busy || !ASSET_NAME.test(name)} onClick={() => {
        if (view === null) { void create(); return }
        void saving.current.then(() => { if (saved.current) onNext() })
      }}>{view === null ? '이 크기로 시작' : '기준 정하기'}<Icon name="chevronRight" /></Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
    <section className="panel" aria-label="아이템 크기">
      <fieldset disabled={locked || busy} className="mk-fieldset">
        <div className="mk-field">
          <label htmlFor={`${id}-name`}>이름</label>
          <input id={`${id}-name`} className="input mono" value={name} disabled={view !== null} autoComplete="off" spellCheck={false} placeholder="iron_sword" onChange={(e) => setName(e.target.value)} />
          <span className="caption">영어 소문자로 시작하고 소문자·숫자·밑줄로 2–32자</span>
        </div>
        <div className="mk-field" role="radiogroup" aria-label="아이콘 크기">
          <span>아이콘 크기</span><div className="mk-options">{ITEM_SIZES.map((size) => <label className="mk-option" key={size}>
            <input type="radio" name={`${id}-size`} checked={item.size === size} onChange={() => update({ ...item, size })} />{size}px
          </label>)}</div>
        </div>
        <div className="mk-field" role="radiogroup" aria-label="손에 드는 물건">
          <span>손에 드는 물건</span><div className="mk-options">{[true, false].map((held) => <label className="mk-option" key={String(held)}>
            <input type="radio" name={`${id}-held`} checked={item.held === held} onChange={() => update({ ...item, held })} />{held ? '예' : '아니요'}
          </label>)}</div>
          <span className="caption">칼과 도구는 ‘예’를 고릅니다. 마무리할 때 잡는 점을 맞춥니다.</span>
        </div>
      </fieldset>
    </section>
  </>
}
