// What the 3D screen and its previews share: the views, the colours and sizes, and the props both draw from.
import { Vector3 } from 'three'
import type { BoneEnd, BoneSide, Skeleton } from '../../../../shared/maker/skeleton3d'
import type { Quat, Vec3 } from '../../../../shared/maker/vec3'
import type { EditMode, JointRef } from '../helpers'

/** A 2D preview beside the 3D screen: one side, looked at straight on, editing nothing. */
export type PreviewView = 'front' | 'side' | 'back'

export type ViewId = 'side' | 'front' | 'back' | 'top' | 'tq' | 'free'

/** Where the camera looks from; the top view leans a hair towards +z so +x stays right and the near side down. */
export const VIEWS: { id: ViewId; label: string; from: Vec3 | null }[] = [
  { id: 'side', label: '옆', from: [0, 0, 1] },
  { id: 'front', label: '앞', from: [1, 0, 0] },
  { id: 'back', label: '뒤', from: [-1, 0, 0] },
  { id: 'top', label: '위', from: [0, 1, 0.001] },
  { id: 'tq', label: '비스듬히', from: [0.57, 0.34, 0.82] },
  { id: 'free', label: '자유', from: null }
]
export const presetFrom = (view: ViewId): Vec3 | null => VIEWS.find((v) => v.id === view)?.from ?? null
export const viewLabel = (view: ViewId): string => VIEWS.find((v) => v.id === view)?.label ?? ''

/** styles.css tokens: midnight stage; pearl near, fog center, ash far, light blue weapons, white for the picked bone (pale blue for a weapon). */
export const STAGE = 0x0b0f15
export const SIDE_COLOURS: Record<BoneSide, number> = { near: 0xd4d4d5, center: 0xa3a3a3, far: 0x737373 }
const WEAPON = 0x6aa8ff
const PICKED = 0xffffff
const WEAPON_PICKED = 0xcfe3ff
/** A weapon stays blue when picked (the note says so); everything else turns white. */
export const tint = (weapon: boolean, lit: boolean, side: BoneSide): number => (weapon ? (lit ? WEAPON_PICKED : WEAPON) : lit ? PICKED : SIDE_COLOURS[side])
/** Flesh: see-through, so the bones inside stay visible; the picked bone's much stronger, a hovered one lighter. */
export const FLESH_OPACITY = 0.3
export const FLESH_PICKED_OPACITY = 0.6
export const HOVER_LIGHTEN = 0.3
/** 뼈 추가 놓기: the start dot and the new bone, yellow. */
export const ADD_AT = 0xffd84a
/** Sizes in target pixels. */
export const BONE_R = 0.45
export const JOINT_R = 1.1
export const PICKED_R = 1.6
export const DISTANCE = 1000
/** Screen px: how near the pointer must be to take a joint or a bone, and how far it moves before a press is a drag. */
export const JOINT_REACH = 14
export const BONE_REACH = 7
export const DRAG_START = 3

export const DEG = Math.PI / 180
export const UP = new Vector3(0, 1, 0)

/** What a pane shows besides the skeleton: the view, the flesh, the axis handle. */
export interface Looks {
  view: ViewId
  flesh: boolean
  axes: boolean
}

/** What the 3D screen and every preview draw: one skeleton, as the editor has it now. */
export interface PaneProps {
  /** 살 보기 and 정밀 축, shared by the 3D screen and the previews. */
  flesh: boolean
  axes: boolean
  skeleton: Skeleton
  /** Flesh and bone colour per bone name (boneColours); a bone left out keeps its side's grey. */
  colours: ReadonlyMap<string, number>
  /**
   * 뼈 추가 놓기 (2026-11-22), in the 3D screen and the side preview: null = off. Without `from` the pointer on a bone
   * shows the start (nearest point on its axis) and a click takes it; with it the new bone follows the pointer (on the
   * plane through the start facing the camera) and a click ends it. A right click cancels.
   */
  placing: { from: { parent: string; head: Vec3 } | null } | null
  onPlaceStart: (parent: string, head: Vec3) => void
  onPlaceEnd: (tail: Vec3) => void
  onPlaceCancel: () => void
  mode: EditMode
  selected: JointRef
  /** An edit is being dragged somewhere (any pane, a slider): no pane refits until it is let go. */
  drafting: boolean
}

/** The 3D screen's edits: reported as domain requests, then onCommit when the pointer lets go. */
export interface EditProps extends PaneProps {
  readOnly: boolean
  onSelect: (bone: string, end: BoneEnd) => void
  /** 구조, while dragging a joint (or on an arrow key), on every whole-pixel step. */
  onMoveJoint: (bone: string, end: BoneEnd, to: Vec3) => void
  /** 자세, while dragging a bone's end: the bone turns to point at `to`; reach = a hand or ankle takes its two-bone limb along. */
  onAim: (bone: string, to: Vec3, reach: boolean) => void
  /** 자세 with 정밀 축, on every whole-degree step: the bone's own turn (on top of its parent's). */
  onRotate: (bone: string, q: Quat) => void
  onCommit: () => void
}
