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
  variantSource?: 'swatch'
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
  mixedSeams?: MixedSeam[]
}

export interface MixedSeam {
  axis: 'horizontal' | 'vertical'
  from: number
  to: number
  score: number
  severity: 'pass' | 'warning' | 'fail'
}

export function isMaterialSettings(value: unknown): value is MaterialSettings {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return validTileSize(v.tileSize) && REPEAT_DIRECTIONS.some((d) => d.id === v.repeat)
    && typeof v.variants === 'number' && Number.isInteger(v.variants) && v.variants >= 1 && v.variants <= 5
    && (v.variantSource === undefined || v.variantSource === 'swatch')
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
  if (v.mixedSeams !== undefined) {
    const axes = REPEAT_DIRECTIONS.slice(0, 2).filter(({ id }) => settings.repeat === 'both' || settings.repeat === id)
    const indexes = Array.from({ length: settings.variants }, (_, i) => i + 1)
    const expected = new Set(axes.flatMap(({ id }) => indexes.flatMap((from) => indexes.filter((to) => from !== to).map((to) => `${id}:${from}:${to}`))))
    if (!Array.isArray(v.mixedSeams) || v.mixedSeams.length !== expected.size || !v.mixedSeams.every((item: unknown) => {
      if (typeof item !== 'object' || item === null) return false
      const { axis, from, to, score, severity } = item as Record<string, unknown>
      return typeof axis === 'string' && typeof from === 'number' && typeof to === 'number'
        && typeof score === 'number' && Number.isFinite(score) && score >= 0
        && (severity === 'pass' || severity === 'warning' || severity === 'fail') && expected.delete(`${axis}:${from}:${to}`)
    })) return null
  }
  return v as unknown as MaterialOutput
}
