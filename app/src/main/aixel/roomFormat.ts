import { usesAixelRoomFormat, type AixelAssetKind } from '../../shared/aixelImport'
import { CAMERA_VIEWS, validTileSize, type CameraView } from '../../shared/maker/kinds'
import { isRecord } from '../../shared/validators'

export interface AixelRoomFormat {
  tileSize: number
  view?: CameraView
}

export function readAixelRoomFormat(kind: AixelAssetKind, raw: unknown): AixelRoomFormat | null {
  if (!usesAixelRoomFormat(kind) || !isRecord(raw) || !validTileSize(raw.tileSize)) return null
  if (kind === 'prop' || kind === 'material') return { tileSize: raw.tileSize }
  const view = CAMERA_VIEWS.find(({ id }) => id === raw.view)?.id
  return view ? { tileSize: raw.tileSize, view } : null
}

export function aixelRoomFormatDifferences(bundle: AixelRoomFormat, current: AixelRoomFormat, label: '게임' | '방'): string[] {
  const differences: string[] = []
  if (bundle.tileSize !== current.tileSize) {
    differences.push(`한 칸 크기(묶음 ${bundle.tileSize}px, ${label} ${current.tileSize}px)`)
  }
  if (bundle.view && current.view && bundle.view !== current.view) {
    const viewLabel = (view: CameraView) => CAMERA_VIEWS.find(({ id }) => id === view)?.label ?? view
    differences.push(`시점(묶음 ${viewLabel(bundle.view)}, ${label} ${viewLabel(current.view)})`)
  }
  return differences
}
