import { useId, useState, type ReactNode } from 'react'
import type { CharacterSizeReference } from '../../../shared/contracts/maker'
import type { ItemSettings } from '../../../shared/maker/files'
import { ITEM_SIZES, SMALL_CHARACTER_HEIGHT_NOTICE, TEMPLATE_HUMAN_HEIGHT, formatHeightRatio, type CameraView, type ReadyAssetKind } from '../../../shared/maker/kinds'
import { MAP_ASSET_FIELDS, mapAssetChoices, type MapAssets, type MapSettings } from '../../../shared/maker/map'
import { REPEAT_DIRECTIONS, type MaterialSettings, type RepeatDirection } from '../../../shared/maker/material'
import type { SideSkeleton } from '../../../shared/maker/projection'
import { PROP_LIGHT_COLORS, PROP_LIGHT_RANGES, type PropLightColor, type PropLightRange, type PropSettings } from '../../../shared/maker/prop'
import type { ReferenceFigure } from '../../../shared/maker/stickFigure'
import { TEMPLATE_CARDS, templateById, type TemplateId } from '../../../shared/maker/templates'
import { TILESET_LAYOUT_NOTES, type FinishedMaterial, type TilesetMaterial, type TilesetSettings } from '../../../shared/maker/tileset'
import type { WallSettings } from '../../../shared/maker/wall'
import { WallFields } from '../maker/WallSetup'
import type { PresetView } from '../../../shared/types'
import { Button } from '../../ui'
import { MapGuide } from '../maker/MapSetup'
import { PropGuide } from '../maker/PropSetup'
import { TilesetGuide } from '../maker/TilesetSetup'
import { StickCanvas } from '../maker/StickCanvas'

const TEMPLATES = TEMPLATE_CARDS.filter((card) => card.id !== 'empty')

export type Template = { kind: 'template'; id: TemplateId } | { kind: 'preset'; preset: PresetView }

export interface Settings {
  template: Template
  item: ItemSettings
  prop: PropSettings
  material: MaterialSettings
  tileset: TilesetSettings
  wall: WallSettings
  map: MapSettings
}

/** What every kind's form gets; `id` names its radio groups. */
type FormProps = {
  kind: ReadyAssetKind; settings: Settings; update: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  presets: PresetView[]; materials: FinishedMaterial[]; mapAssets: MapAssets; camera: CameraView; side: SideSkeleton; locked: boolean
  reference?: ReferenceFigure
  quarterCharacter?: boolean
  tileSize: number
  humanHeight?: number
  registeredCharacters?: CharacterSizeReference[]
  /** A draft's skeleton was changed in the editor. */
  reshaped: boolean
  /** 뼈대 편집: opens 자세히 정하기 at the skeleton editor; null where it is not shown (여러 개 한꺼번에). */
  onEditSkeleton: (() => void) | null
  /** Why 뼈대 편집 is off (no draft yet and no usable name); null = on. */
  editReason: string | null
  mapDescription: ReactNode
} & { id: string }

/**
 * 종류별 설정 of 새로 만들기 and 자세히 정하기: one form per kind, looked up by kind. The forms are plain functions (called,
 * not mounted), so the page's element tree is what it was with one function.
 */
export function KindSettings(props: Omit<FormProps, 'id'>) {
  const id = useId()
  return FORMS[props.kind]({ ...props, id })
}

function characterForm({ settings, update, presets, side, locked, reference, quarterCharacter, tileSize, humanHeight, registeredCharacters, reshaped, onEditSkeleton, editReason }: FormProps) {
  const chosen = settings.template
  const name = chosen.kind === 'template' ? templateById(chosen.id)?.label ?? chosen.id : chosen.preset.label
  const usesGameHeight = chosen.kind === 'template' && side.body === 'biped'
  // 거미 · 다리 8개 · 머리가슴과 배 before it is made; 거미에서 고침 once the draft's skeleton was edited.
  const origin = reshaped ? `${name}에서 고침` : chosen.kind === 'template' ? `${name} · ${templateById(chosen.id)?.line ?? ''}` : `${name} · 내 뼈대`
  return <div className="na-field" role="group" aria-label="몸의 뼈대">
    <span className="na-label">몸의 뼈대</span>
    <div className="na-skeleton">
      <div className="na-skeleton-pick">
        <div className="na-cards">
          {TEMPLATES.map((t) => <button key={t.id} type="button" disabled={locked} aria-pressed={chosen.kind === 'template' && chosen.id === t.id} title={t.line} onClick={() => update('template', { kind: 'template', id: t.id })}>{t.label}</button>)}
          {presets.map((p) => <button key={p.name} type="button" disabled={locked} aria-pressed={chosen.kind === 'preset' && chosen.preset.name === p.name} onClick={() => update('template', { kind: 'preset', preset: p })}>{p.label}</button>)}
        </div>
        <div className="na-facts"><span>{origin}</span></div>
        <p className="caption">뼈대 키 {side.height}px{usesGameHeight && (humanHeight === undefined ? ' · 템플릿 기준' : ` · 사람 기준 키는 한 칸의 ${formatHeightRatio(humanHeight, tileSize)}`)}</p>
        {!usesGameHeight && <p className="caption">게임의 기준 키는 두 발 템플릿에만 적용됩니다. 저장한 뼈대는 원래 크기로 불러옵니다.</p>}
        {side.body === 'biped' && side.height < TEMPLATE_HUMAN_HEIGHT && <p className="caption">{SMALL_CHARACTER_HEIGHT_NOTICE}</p>}
        {onEditSkeleton && <Button className="na-skeleton-edit" disabled={editReason !== null} title={editReason ?? undefined} onClick={onEditSkeleton}>뼈대 편집</Button>}
        {onEditSkeleton && !locked && <span className="caption">편집을 열면 초안을 만들고 몸 종류가 ‘{name}’으로 정해집니다.</span>}
        {locked && <span className="caption">이 초안은 ‘{name}’ 뼈대를 씁니다. 모양은 ‘뼈대 편집’에서 고칩니다.</span>}
      </div>
      {(quarterCharacter || reference !== undefined) && <StickCanvas skeleton={side} box={176} label={`${quarterCharacter ? '쿼터뷰 참조 그림' : '참조 그림'}: ${name}`} reference={reference} />}
      <CharacterSizeComparison side={side} tileSize={tileSize} characters={registeredCharacters ?? []} />
    </div>
  </div>
}

function CharacterSizeComparison({ side, tileSize, characters }: { side: SideSkeleton; tileSize: number; characters: CharacterSizeReference[] }) {
  const [name, setName] = useState('')
  const registered = characters.find((character) => character.name === name) ?? characters[0]
  const width = side.canvas[0] + (registered?.width ?? 0)
  const height = Math.max(side.groundY + 1, registered?.height ?? 0)
  const scale = Math.min(2, 224 / width, 144 / height)
  return <figure className="na-height-comparison" aria-label="캐릭터 키 비교">
    <div className="na-height-figures" style={{ height: height * scale }}>
      <div style={{ transform: `translateY(${(side.canvas[1] - side.groundY - 1) * scale}px)` }}>
        <StickCanvas skeleton={side} box={176} displayScale={scale} label="키 비교용 옆모습" />
      </div>
      {registered && <img src={registered.image} style={{ width: registered.width * scale, height: registered.height * scale }} alt={registered.title} />}
    </div>
    <figcaption className="caption">
      <span className="na-height-tile" style={{ width: tileSize * scale }} aria-hidden="true" />
      <span>한 칸 너비 {tileSize}px</span>
      {registered
        ? <label className="na-field">비교할 등록 캐릭터
          <select className="input" value={registered.name} onChange={(e) => setName(e.target.value)}>
            {characters.map((character) => <option key={character.name} value={character.name}>
              {character.title} · {character.height}px · {formatHeightRatio(character.height, tileSize)}
            </option>)}
          </select>
        </label>
        : <span>비교할 등록 캐릭터가 없습니다.</span>}
    </figcaption>
  </figure>
}

function itemForm({ settings, update, id }: FormProps) {
  const item = settings.item
  return <section aria-label="아이템 크기" className="na-row">
    <div className="na-field" role="radiogroup" aria-label="아이콘 크기"><span className="na-label">아이콘 크기</span>
      <div className="na-options">{ITEM_SIZES.map((size) => <label key={size}><input type="radio" name={`${id}-size`} checked={item.size === size} onChange={() => update('item', { ...item, size })} />{size}px</label>)}</div>
    </div>
    <div className="na-field" role="radiogroup" aria-label="손에 드는 물건"><span className="na-label">손에 드는 물건</span>
      <div className="na-options">{[true, false].map((held) => <label key={String(held)}><input type="radio" name={`${id}-held`} checked={item.held === held} onChange={() => update('item', { ...item, held })} />{held ? '예' : '아니요'}</label>)}</div>
    </div>
  </section>
}

const LIGHT_COLOR_NAMES: Record<PropLightColor, string> = { warm: '따뜻한 색', white: '흰색' }
const LIGHT_RANGE_NAMES: Record<PropLightRange, string> = { small: '좁게', medium: '보통', large: '넓게' }

function propForm({ settings, update, camera }: FormProps) {
  const prop = settings.prop
  const { light, ...unlit } = prop
  return <section aria-label="프롭 크기"><div className="na-row">
    <label className="na-field"><span className="na-label">차지하는 칸 (가로)</span><input className="input" type="number" min={1} max={8} value={prop.footprint[0]} disabled={prop.exitFrame} onChange={(e) => update('prop', { ...prop, footprint: [Number(e.target.value), prop.footprint[1]] })} /></label>
    <label className="na-field"><span className="na-label">차지하는 칸 (세로)</span><input className="input" type="number" min={1} max={8} value={prop.footprint[1]} disabled={prop.exitFrame} onChange={(e) => update('prop', { ...prop, footprint: [prop.footprint[0], Number(e.target.value)] })} /></label>
    <label className="na-field"><span className="na-label">위로 솟는 높이 (칸)</span><input aria-label="위로 솟는 높이 (칸)" className="input" type="number" min={0} max={8} value={prop.heightAllowance} onChange={(e) => update('prop', { ...prop, heightAllowance: Number(e.target.value) })} /></label>
    <label className="na-field"><span className="na-label">그림자</span><span className="na-options"><input type="checkbox" checked={prop.shadow} onChange={(e) => update('prop', { ...prop, shadow: e.target.checked })} />바닥 그림자 그리기</span></label>
    {camera === 'quarter' && <label className="na-field"><span className="na-label">빛</span><span className="na-options"><input type="checkbox" checked={!!light}
      onChange={(e) => update('prop', e.target.checked ? { ...unlit, light: { color: 'warm', range: 'medium' } } : unlit)} />빛을 냄 (촛대, 횃불)</span></label>}
    {camera === 'quarter' && light && <>
      <label className="na-field"><span className="na-label">빛 색</span><select aria-label="빛 색" className="input" value={light.color}
        onChange={(e) => update('prop', { ...prop, light: { ...light, color: PROP_LIGHT_COLORS.find((color) => color === e.target.value) ?? light.color } })}>
        {PROP_LIGHT_COLORS.map((color) => <option key={color} value={color}>{LIGHT_COLOR_NAMES[color]}</option>)}</select></label>
      <label className="na-field"><span className="na-label">빛 범위</span><select aria-label="빛 범위" className="input" value={light.range}
        onChange={(e) => update('prop', { ...prop, light: { ...light, range: PROP_LIGHT_RANGES.find((range) => range === e.target.value) ?? light.range } })}>
        {PROP_LIGHT_RANGES.map((range) => <option key={range} value={range}>{LIGHT_RANGE_NAMES[range]}</option>)}</select></label>
    </>}
  </div><PropGuide prop={prop} camera={camera} /></section>
}

function materialForm({ settings, update, id }: FormProps) {
  const material = settings.material
  return <section aria-label="재질 크기" className="na-row">
    <div className="na-field" role="radiogroup" aria-label="반복 방향"><span className="na-label">반복 방향</span>
      <div className="na-options">{REPEAT_DIRECTIONS.map((d) => <label key={d.id}><input type="radio" name={`${id}-repeat`} checked={material.repeat === d.id} onChange={() => update('material', { ...material, repeat: d.id as RepeatDirection })} />{d.label}</label>)}</div>
    </div>
    <label className="na-field"><span className="na-label">변형 수</span><select aria-label="변형 수" className="input" value={material.variants} onChange={(e) => update('material', { ...material, variants: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}종</option>)}</select></label>
  </section>
}

function tilesetForm({ settings, update, materials, id }: FormProps) {
  const tileset = settings.tileset
  const available = materials.filter((material) => material.tileSize === tileset.tileSize)
  const side = (key: 'upper' | 'lower', label: string) => {
    const value = tileset[key]
    const selected = value.source === 'asset' ? available.find((material) => material.name === value.name) : null
    const set = (next: TilesetMaterial): void => update('tileset', { ...tileset, [key]: next })
    return <div className="na-field"><span className="na-label">{label}</span>
      <select className="input" aria-label={label} value={value.source === 'asset' ? value.name : ''} onChange={(e) => set(e.target.value === '' ? { source: 'words', description: '' } : { source: 'asset', name: e.target.value })}>
        <option value="">글로 적기</option>{value.source === 'asset' && !available.some((m) => m.name === value.name) && <option disabled value={value.name}>{value.name} · 다시 고르세요</option>}{available.map((m) => <option key={m.name} value={m.name}>완성한 재질 · {m.name}</option>)}
      </select>
      {value.source === 'words' && <input className="input" aria-label={`${label} 설명`} maxLength={200} value={value.description} placeholder={key === 'upper' ? '예: 작은 잎이 빽빽한 초록 풀' : '예: 따뜻한 갈색 흙'} onChange={(e) => set({ source: 'words', description: e.target.value })} />}
      {selected && <img className="mk-tileset-material" src={selected.image} alt={`${label} 첫 타일`} />}
    </div>
  }
  return <section aria-label="타일셋 구성"><div className="na-row">
    <div className="na-field" role="radiogroup" aria-label="경계 타일 수"><span className="na-label">경계 타일 수</span>
      <div className="na-options">{([16, 47] as const).map((n) => <label key={n}><input type="radio" name={`${id}-layout`} checked={tileset.layout === n} onChange={() => update('tileset', { ...tileset, layout: n })} />{n}장 ({TILESET_LAYOUT_NOTES[n]})</label>)}</div>
    </div>
    {side('upper', '위 재질')}
    {side('lower', '아래 재질')}
  </div>
  <div className="mk-tileset-guide"><TilesetGuide settings={tileset} /></div>
  </section>
}

function mapForm({ settings, update, mapAssets, mapDescription }: FormProps) {
  const map = settings.map
  const choices = mapAssetChoices(mapAssets, map)
  return <section className="na-field" aria-label="맵 구성">
    <div className="na-row">
      <label className="na-field"><span className="na-label">가로 칸</span><input className="input" type="number" min={8} max={128} value={map.size[0]} onChange={(e) => update('map', { ...map, size: [Number(e.target.value), map.size[1]] })} /></label>
      <label className="na-field"><span className="na-label">세로 칸</span><input className="input" type="number" min={8} max={128} value={map.size[1]} onChange={(e) => update('map', { ...map, size: [map.size[0], Number(e.target.value)] })} /></label>
    </div>
    <div role="group" aria-label="쓸 재료">{MAP_ASSET_FIELDS.map(({ key, label }) => {
      const selected = map[key] ?? []
      const available = choices[key]
      if (key === 'wallSets' && map.view !== 'quarter' && !selected.length) return null
      return <div className="na-field" role="group" aria-label={`쓸 ${label}`} key={key}>
        <span className="na-label">쓸 {label}</span>
        <div className="na-options">{[...new Set([...available.map((asset) => asset.name), ...selected])].map((name) => {
          const asset = available.find((entry) => entry.name === name)
          return <label key={name}><input type="checkbox" checked={selected.includes(name)} onChange={(event) =>
            update('map', { ...map, [key]: event.target.checked ? [...selected, name] : selected.filter((entry) => entry !== name) })} />
            {label} · {name}{!asset ? ' · 선택을 해제하세요' : 'pending' in asset && asset.pending ? ' · 확정 전' : ''}
          </label>
        })}</div>
        {available.length === 0 && <span className="caption">고를 에셋이 없습니다</span>}
      </div>
    })}</div>
    {(choices.tilesets.some((asset) => asset.pending) || choices.wallSets.some((asset) => asset.pending)) &&
      <p className="caption">확정 전 재료로 맵을 시작할 수 있습니다. 배치 초안을 확정하려면 먼저 재료를 확정하세요.</p>}
    {mapDescription}
    <div className="mk-map-guide"><MapGuide settings={map} /></div>
  </section>
}

/** The kind forms' sentences, moved into "?" (Asset-New.dc.html: names, values and state stay on screen). */
export function kindHelp(kind: ReadyAssetKind, settings: Settings): string[] {
  if (kind === 'item') return ['아이콘 크기: 가장자리 1칸은 투명하게 남깁니다.', '손에 드는 물건: 칼과 도구는 ‘예’를 고릅니다. 마무리할 때 잡는 점(손이 쥐는 자리)을 맞춥니다.']
  if (kind === 'prop') return ['위로 솟는 높이: 나무처럼 바닥보다 높이 솟는 만큼 더합니다.']
  if (kind === 'material') return ['변형 수: 가장자리는 같게 두고 안쪽 무늬만 조금 바꿉니다.', '빈 곳과 외곽선 없이 면을 채웁니다. 디자인은 한 칸의 두 배 크기로 그립니다.']
  if (kind === 'tileset') {
    const view = settings.tileset.view
    return ['같은 크기로 완성한 재질을 고르거나 ‘글로 적기’로 설명하세요.',
      `아래 재질 위에 섬을 그려 모든 경계를 만듭니다.${view === 'quarter' ? ' 쿼터뷰에서는 마름모 타일을 만듭니다.' : view === 'side' ? ' 옆에서 보는 게임에서는 지면과 그 경계를 만듭니다.' : ''}`]
  }
  if (kind === 'wall') return ['높은 벽 조각에서 낮은 앞벽을 만듭니다. 10장 구성은 왼쪽·오른쪽 모서리와 시작 마감 두 장을 더합니다.']
  if (kind === 'map') return ['쓸 타일셋과 프롭: 같은 크기와 시점으로 완성한 에셋입니다. 안 골라도 됩니다.', '그림과 Godot용 배치 초안을 만듭니다. Godot에서 직접 배치하세요.']
  return []
}

const FORMS: Record<ReadyAssetKind, (props: FormProps) => ReactNode> = { character: characterForm, item: itemForm, prop: propForm, material: materialForm, tileset: tilesetForm, wall: ({ settings, update }) => <WallFields wall={settings.wall} onChange={(wall) => update('wall', wall)} />, map: mapForm }
