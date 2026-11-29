import type { ComponentType } from 'react'
import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import { templateById } from '../../../shared/maker/templates'
import type { MakerViewOf } from '../../../shared/types'
import { WallSetup } from './WallSetup'
import { ItemSetup, type SetupProps } from './ItemSetup'
import { PropSetup } from './PropSetup'
import { MaterialSetup } from './MaterialSetup'
import { TilesetSetup, TilesetGuide } from './TilesetSetup'
import { MapSetup, MapGuide } from './MapSetup'
import { REPEAT_DIRECTIONS } from '../../../shared/maker/material'
import { propCanvas } from '../../../shared/maker/prop'
import { SkeletonEditor } from './editor/SkeletonEditor'
import { SkeletonFacts, StickCanvas } from './StickCanvas'

function CharacterSetup(props: SetupProps<'character'>) {
  const { view, gameId, ...rest } = props
  return <SkeletonEditor gameId={gameId} view={{ ...view, spec: view.spec }} {...rest} />
}

function CharacterFacts({ view }: { view: MakerViewOf<'character'> }) {
  const template = templateById(view.spec.skeleton.from.template)
  const { skeleton } = view
  return <section aria-label="뼈대에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">뼈대에서 정해진 것</span><span className="caption">{template?.label ?? view.spec.skeleton.from.template} 뼈대 · 오른쪽을 보는 옆모습</span></div>
    {skeleton && <>
      <StickCanvas skeleton={skeleton} box={200} label={`${view.char} 뼈대 그림`} />
      <p className="caption">{view.camera === 'quarter' ? '옆모습으로 높이와 자세를 확인합니다. 그림 AI에는 쿼터뷰 참조를 보냅니다.' : '이 그림을 그림 AI에게 함께 보냅니다.'} 회색은 몸 굵기, 검은 선은 뼈, {skeleton.bones.some((b) => b.group === 'weapon') ? '파란 선은 무기, ' : ''}빨간 점은 관절입니다.</p>
      <SkeletonFacts skeleton={skeleton} />
    </>}
  </section>
}

function ItemFacts({ view }: { view: MakerViewOf<'item'> }) {
  return <section aria-label="크기에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">크기에서 정해진 것</span></div>
    <p>아이콘 {view.spec.item.size}×{view.spec.item.size}px</p>
    <p className="caption">가장자리 1칸은 투명하게 남깁니다.</p>
    <p>{view.spec.item.held ? '손에 드는 물건 · 잡는 점을 정합니다' : '손에 들지 않는 물건'}</p>
  </section>
}

function PropFacts({ view }: { view: MakerViewOf<'prop'> }) {
  const { prop } = view.spec
  return <section aria-label="크기에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">크기에서 정해진 것</span></div>
    <p>차지하는 칸 {prop.footprint.join('×')} · 한 칸 {prop.tileSize}px</p>
    <p>높이 여유 {prop.heightAllowance}칸 · 그림 {propCanvas(prop).join('×')}px</p>
    <p>{prop.shadow ? '그림자 있음' : '그림자 없음'}</p>
  </section>
}

function MaterialFacts({ view }: { view: MakerViewOf<'material'> }) {
  const { material } = view.spec
  return <section aria-label="크기에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">크기에서 정해진 것</span></div>
    <p>한 칸 {material.tileSize}×{material.tileSize}px · {material.variants}종</p>
    <p>반복 방향 {REPEAT_DIRECTIONS.find((d) => d.id === material.repeat)?.label}</p>
    <p className="caption">빈 곳과 외곽선 없이 면을 채웁니다. 디자인은 한 칸의 두 배 크기로 그립니다.</p>
  </section>
}

function TilesetFacts({ view }: { view: MakerViewOf<'tileset'> }) {
  return <section aria-label="구성에서 정해진 것" className="panel mk-tileset-facts">
    <div className="panel-head"><span className="eyebrow">구성에서 정해진 것</span></div>
    <div className="mk-tileset-guide"><TilesetGuide settings={view.spec.tileset} /></div>
    <p className="caption">경계 {view.spec.tileset.layout}장 · 한 칸 {view.spec.tileset.tileSize}px{view.spec.tileset.view === 'quarter' ? ' · 마름모' : ''}</p>
  </section>
}

function WallFacts({ view: { spec: { wall } } }: { view: MakerViewOf<'wall'> }) {
  return <section aria-label="구성에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">구성에서 정해진 것</span></div>
    <p>쿼터뷰 · 한 칸 {wall.tileSize}px · 조각 {wall.layout}장</p>
    <p>높은 벽 {wall.height}칸 · 낮은 벽 ½칸</p>
  </section>
}

function MapFacts({ view }: { view: MakerViewOf<'map'> }) {
  return <section aria-label="구성에서 정해진 것" className="panel">
    <div className="panel-head"><span className="eyebrow">구성에서 정해진 것</span></div>
    <div className="mk-map-guide"><MapGuide settings={view.spec.map} /></div>
    <p className="caption">{view.spec.map.size.join('×')}칸 · 한 칸 {view.spec.map.tileSize}px</p>
    <p className="caption">그림과 Godot용 배치 초안을 만듭니다. Godot에서 직접 배치하세요.</p>
  </section>
}

interface KindScreen<K extends ReadyAssetKind = ReadyAssetKind> {
  label: string
  setup: ComponentType<SetupProps<K>>
  facts: ComponentType<{ view: MakerViewOf<K> }>
  summary: (view: MakerViewOf<K>) => string
  criteria: { description: string; placeholder: string; mustKeep: string; equipment: boolean; skeletonStyles: boolean }
}

/** 자세히 정하기 and 에셋 한 장 need only a kind's label, setup, facts, summary and 기준 wording. */
export const KIND_SCREENS: { [K in ReadyAssetKind]: KindScreen<K> } = {
  character: {
    label: '캐릭터', setup: CharacterSetup, facts: CharacterFacts,
    summary: ({ spec, skeleton }) => `${templateById(spec.skeleton.from.template)?.label ?? spec.skeleton.from.template} 뼈대${skeleton ? ` · ${skeleton.canvas[0]}×${skeleton.canvas[1]}` : ''}`,
    criteria: { description: '캐릭터 설명', placeholder: '예: 초록 피부 고블린 검사. 가죽 조끼, 앞손에 짧은 칼.', mustKeep: '예: 주황 눈과 검은 눈동자', equipment: true, skeletonStyles: true }
  },
  item: {
    label: '아이템', setup: ItemSetup, facts: ItemFacts,
    summary: ({ spec }) => `${spec.item.size}px`,
    criteria: { description: '아이템 설명', placeholder: '예: 붉은 보석이 박힌 짧은 철검.', mustKeep: '예: 붉은 보석과 손잡이의 금빛 징', equipment: false, skeletonStyles: false }
  },
  prop: {
    label: '프롭', setup: PropSetup, facts: PropFacts,
    summary: ({ spec }) => `${spec.prop.footprint.join('×')}칸`,
    criteria: { description: '프롭 설명', placeholder: '예: 넓은 잎과 굵은 줄기가 있는 참나무.', mustKeep: '예: 줄기에 난 둥근 옹이', equipment: false, skeletonStyles: false }
  },
  tileset: {
    label: '타일셋', setup: TilesetSetup, facts: TilesetFacts,
    summary: ({ spec }) => `${spec.tileset.layout}장 · ${spec.tileset.tileSize}px`,
    criteria: { description: '타일셋 설명', placeholder: '예: 초록 풀과 갈색 흙이 자연스럽게 이어지는 경계.', mustKeep: '예: 경계의 작은 풀잎', equipment: false, skeletonStyles: false }
  },
  wall: {
    label: '벽 세트', setup: WallSetup, facts: WallFacts,
    summary: ({ spec }) => `${spec.wall.layout}장 · 높이 ${spec.wall.height}칸`,
    criteria: { description: '벽 세트 설명', placeholder: '예: 따뜻한 숯빛 돌로 쌓은 벽. 윗면은 얕고 장식은 적게.', mustKeep: '예: 모서리에서도 이어지는 돌 줄눈', equipment: false, skeletonStyles: false }
  },
  map: {
    label: '맵', setup: MapSetup, facts: MapFacts,
    summary: ({ spec }) => `${spec.map.size.join('×')}칸`,
    criteria: { description: '맵 설명', placeholder: '예: 숲 가운데 작은 마을. 흙길이 광장으로 모입니다.', mustKeep: '예: 북쪽 연못과 중앙 광장', equipment: false, skeletonStyles: false }
  },
  material: {
    label: '재질', setup: MaterialSetup, facts: MaterialFacts,
    summary: ({ spec }) => `${spec.material.tileSize}px · ${spec.material.variants}종`,
    criteria: { description: '재질 설명', placeholder: '예: 작은 금이 난 회색 돌바닥. 고르게 반복되는 무늬.', mustKeep: '예: 돌 사이의 가는 틈', equipment: false, skeletonStyles: false }
  }
}

/** Callers select the screen with the same discriminator as the view they pass. */
export const screenOf = (kind: ReadyAssetKind): KindScreen => KIND_SCREENS[kind] as KindScreen
