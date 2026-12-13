import type { ReadyAssetKind } from '../../../shared/maker/kinds'
import { templateById } from '../../../shared/maker/templates'
import type { MakerViewOf } from '../../../shared/types'

interface KindScreen<K extends ReadyAssetKind = ReadyAssetKind> {
  label: string
  summary: (view: MakerViewOf<K>) => string
  criteria: { placeholder: string; mustKeep: string; equipment: boolean }
}

/** 새 에셋, 자세히 정하기 and 에셋 한 장 need only a kind's label, summary and 기준 wording. */
export const KIND_SCREENS: { [K in ReadyAssetKind]: KindScreen<K> } = {
  character: {
    label: '캐릭터',
    summary: ({ spec, skeleton }) => `${templateById(spec.skeleton.from.template)?.label ?? spec.skeleton.from.template} 뼈대${skeleton ? ` · ${skeleton.canvas[0]}×${skeleton.canvas[1]}` : ''}`,
    criteria: { placeholder: '예: 초록 피부 고블린 검사. 가죽 조끼, 앞손에 짧은 칼.', mustKeep: '예: 주황 눈과 검은 눈동자', equipment: true }
  },
  item: {
    label: '아이템',
    summary: ({ spec }) => `${spec.item.size}px`,
    criteria: { placeholder: '예: 붉은 보석이 박힌 짧은 철검.', mustKeep: '예: 붉은 보석과 손잡이의 금빛 징', equipment: false }
  },
  prop: {
    label: '소품',
    summary: ({ spec }) => `${spec.prop.footprint.join('×')}칸`,
    criteria: { placeholder: '예: 넓은 잎과 굵은 줄기가 있는 참나무.', mustKeep: '예: 줄기에 난 둥근 옹이', equipment: false }
  },
  tileset: {
    label: '타일셋',
    summary: ({ spec }) => `${spec.tileset.layout}장 · ${spec.tileset.tileSize}px`,
    criteria: { placeholder: '예: 초록 풀과 갈색 흙이 자연스럽게 이어지는 경계.', mustKeep: '예: 경계의 작은 풀잎', equipment: false }
  },
  wall: {
    label: '벽 세트',
    summary: ({ spec }) => `${spec.wall.layout}장 · 높이 ${spec.wall.height}칸`,
    criteria: { placeholder: '예: 따뜻한 숯빛 돌로 쌓은 벽. 윗면은 얕고 장식은 적게.', mustKeep: '예: 모서리에서도 이어지는 돌 줄눈', equipment: false }
  },
  map: {
    label: '맵',
    summary: ({ spec }) => `${spec.map.size.join('×')}칸`,
    criteria: { placeholder: '예: 숲 가운데 작은 마을. 흙길이 광장으로 모입니다.', mustKeep: '예: 북쪽 연못과 중앙 광장', equipment: false }
  },
  material: {
    label: '재질',
    summary: ({ spec }) => `${spec.material.tileSize}px · ${spec.material.variants}종`,
    criteria: { placeholder: '예: 작은 금이 난 회색 돌바닥. 고르게 반복되는 무늬.', mustKeep: '예: 돌 사이의 가는 틈', equipment: false }
  }
}

/** Callers select the screen with the same discriminator as the view they pass. */
export const screenOf = (kind: ReadyAssetKind): KindScreen => KIND_SCREENS[kind] as KindScreen
