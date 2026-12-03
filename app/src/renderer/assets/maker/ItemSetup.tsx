import { useEffect, useId, useRef, useState, type MutableRefObject } from 'react'
import type { CharacterSizeReference } from '../../../shared/contracts/maker'
import type { ItemSettings } from '../../../shared/maker/files'
import { ITEM_SIZES } from '../../../shared/maker/kinds'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import type { MapSettings } from '../../../shared/maker/map'
import type { MaterialSettings } from '../../../shared/maker/material'
import type { PropSettings } from '../../../shared/maker/prop'
import type { TilesetSettings } from '../../../shared/maker/tileset'
import type { WallSettings } from '../../../shared/maker/wall'
import type { MakerViewOf } from '../../../shared/types'
import { errorText } from '../../input'
import { Button } from '../../ui'

/** Each kind's setup values; a refused skeleton save starts over from spec.json at once (SkeletonEditor), so none kept. */
interface SetupValues { item: ItemSettings; prop: PropSettings; material: MaterialSettings; tileset: TilesetSettings; wall: WallSettings; map: MapSettings }

/**
 * A setup change not saved yet or refused, with why: kept by 자세히 정하기 (2026-11-15), so folding it away and opening it
 * again shows it over what is saved. Only the changed fields: what was saved since (a map's description from 기준) shows.
 */
export type KeptSetup = { [K in keyof SetupValues]: { kind: K; changes: Partial<SetupValues[K]>; problems: string[] } }[keyof SetupValues]

/** The fields of `next` that are not the saved ones. */
export function changedFields<T extends object>(next: T, saved: T): Partial<T> {
  const changes: Partial<T> = {}
  for (const key of Object.keys(next) as (keyof T)[]) if (JSON.stringify(next[key]) !== JSON.stringify(saved[key])) changes[key] = next[key]
  return changes
}

/** After a save of `edit` (`problems` null = it went through): a refusal stays kept with why; a newer change is left alone. */
export function settleKept(kept: MutableRefObject<KeptSetup | null>, edit: KeptSetup, problems: string[] | null): void {
  if (kept.current !== edit) return
  kept.current = problems === null ? null : { ...edit, problems }
}

export interface SetupProps<K extends ReadyAssetKind = ReadyAssetKind> {
  gameId: string
  view: MakerViewOf<K>
  onSaved: () => Promise<void>
  onNext: () => void
  /** The save line (DetailSettings): resolves to whether the last setup change was saved. */
  saving: MutableRefObject<Promise<boolean>>
  /** The change not saved yet (KeptSetup), held by DetailSettings. */
  kept: MutableRefObject<KeptSetup | null>
  /** A character only: a new number above 0 starts 뼈대 고치기 at once (에셋 페이지's 뼈대 고치기). */
  changeAsk?: number
  /** A character only: the bone to pick when `n` changes (a problem's bone pressed on 새 에셋), in 구조 with 선택한 뼈 open. */
  pickAsk?: { bone: string; n: number } | null
}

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

/** One square icon; existing drafts save each change before a tab can leave this screen. */
export function ItemSetup({ gameId, view, onSaved, onNext, saving, kept }: SetupProps<'item'>) {
  const restored = kept.current?.kind === 'item' ? kept.current : null
  const [item, setItem] = useState<ItemSettings>({ ...view.spec.item, ...restored?.changes })
  const [problems, setProblems] = useState<string[]>(restored?.problems ?? [])
  const [characters, setCharacters] = useState<CharacterSizeReference[]>([])
  useEffect(() => {
    let alive = true
    void window.wb.makerDefaults(gameId).then(({ registeredCharacters }) => {
      if (alive) setCharacters(registeredCharacters ?? [])
    }, (e: unknown) => { if (alive) setProblems([errorText(e)]) })
    return () => { alive = false }
  }, [gameId])
  const saved = useRef(!restored?.problems.length)
  const id = useId()
  const locked = view.locked ?? false
  const update = (next: ItemSettings): void => {
    setItem(next)
    saved.current = false
    const edit: KeptSetup = { kind: 'item', changes: changedFields(next, view.spec.item), problems: [] }
    kept.current = edit
    saving.current = saving.current.then(async () => {
      const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'item', item: next })
      saved.current = result.ok
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      settleKept(kept, edit, result.ok ? null : result.problems.map((p) => p.message))
      if (result.ok) await onSaved()
      return result.ok
    }).catch((e: unknown) => { setProblems([errorText(e)]); settleKept(kept, edit, [errorText(e)]); return false })
  }
  return <>
    <div className="mk-bar">
      <p role="status">아이콘 크기와 손에 드는지 정하세요.</p>
      <Button variant="primary" onClick={() => {
        void saving.current.then(() => { if (saved.current) onNext() })
      }}>닫기</Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mk-problems">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
    <section className="panel" aria-label="아이템 크기">
      <fieldset disabled={locked} className="mk-fieldset">
        <div className="mk-field" role="radiogroup" aria-label="아이콘 크기">
          <span>아이콘 크기</span><div className="mk-options">{ITEM_SIZES.map((size) => <label className="mk-option" key={size}>
            <input type="radio" name={`${id}-size`} checked={item.size === size} onChange={() => update({ ...item, size })} />{size}px
          </label>)}</div>
        </div>
        <div className="mk-field" role="radiogroup" aria-label="손에 드는 물건">
          <span>손에 드는 물건</span><div className="mk-options">{[true, false].map((held) => <label className="mk-option" key={String(held)}>
            <input type="radio" name={`${id}-held`} checked={item.held === held} onChange={() => update({ ...item, held, madeFor: held ? item.madeFor : undefined })} />{held ? '예' : '아니요'}
          </label>)}</div>
          <span className="caption">칼과 도구는 ‘예’를 고릅니다. 마무리할 때 잡는 점(손이 쥐는 자리)을 맞춥니다.</span>
        </div>
        <WeaponCharacterSelect item={item} characters={characters} onChange={update} />
      </fieldset>
    </section>
  </>
}
