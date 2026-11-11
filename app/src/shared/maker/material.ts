import { CAMERA_VIEW_IDS, validTileSize, type CameraView } from './kinds'

export const REPEAT_DIRECTIONS = [
  { id: 'horizontal', label: '가로' },
  { id: 'vertical', label: '세로' },
  { id: 'both', label: '모두' }
] as const
export type RepeatDirection = (typeof REPEAT_DIRECTIONS)[number]['id']
export const MATERIAL_EDGES = ['left', 'right', 'top', 'bottom'] as const
export type MaterialEdge = (typeof MATERIAL_EDGES)[number]
export const EDGE_LABELS: Record<MaterialEdge, string> = { left: '왼쪽', right: '오른쪽', top: '위쪽', bottom: '아래쪽' }

export interface MaterialSettings {
  tileSize: number
  repeat: RepeatDirection
  variants: number
  view?: CameraView
}
export interface MaterialFix { edges: MaterialEdge[] }
export interface SeamEdge {
  edge: MaterialEdge
  difference: number
  inside: number
  threshold: number
  score: number
  ok: boolean
  severity?: 'pass' | 'warning' | 'fail'
  detail?: string
}
export interface MaterialOutput {
  version: 1
  tileSize: number
  repeat: RepeatDirection
  variants: number
  seams: SeamEdge[][]
}

export function isMaterialSettings(value: unknown): value is MaterialSettings {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return validTileSize(v.tileSize) && REPEAT_DIRECTIONS.some((d) => d.id === v.repeat)
    && typeof v.variants === 'number' && Number.isInteger(v.variants) && v.variants >= 1 && v.variants <= 4
    && (v.view === undefined || CAMERA_VIEW_IDS.some((id) => id === v.view))
}

export const materialEdges = (repeat: RepeatDirection): MaterialEdge[] => MATERIAL_EDGES.filter((edge) => repeat === 'both' || (repeat === 'horizontal' ? edge === 'left' || edge === 'right' : edge === 'top' || edge === 'bottom'))

export function isMaterialFix(value: unknown): value is MaterialFix {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return Object.keys(v).length === 1 && Array.isArray(v.edges) && v.edges.length > 0
    && new Set(v.edges).size === v.edges.length && v.edges.every((edge: unknown) => MATERIAL_EDGES.some((id) => id === edge))
}

export function readMaterialOutput(value: unknown, settings: MaterialSettings): MaterialOutput | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (v.version !== 1 || v.tileSize !== settings.tileSize || v.repeat !== settings.repeat || v.variants !== settings.variants || !Array.isArray(v.seams) || v.seams.length !== settings.variants) return null
  const edges = materialEdges(settings.repeat)
  if (!v.seams.every((row: unknown) => Array.isArray(row) && row.length === edges.length && row.every((item: unknown, i: number) => {
    if (typeof item !== 'object' || item === null) return false
    const edge = item as Record<string, unknown>
    return edge.edge === edges[i] && typeof edge.ok === 'boolean'
      && (edge.severity === undefined || ['pass', 'warning', 'fail'].includes(String(edge.severity)))
      && (edge.detail === undefined || typeof edge.detail === 'string')
      && ['difference', 'inside', 'threshold', 'score'].every((key) => typeof edge[key] === 'number' && Number.isFinite(edge[key]) && edge[key] >= 0)
  }))) return null
  return v as unknown as MaterialOutput
}
