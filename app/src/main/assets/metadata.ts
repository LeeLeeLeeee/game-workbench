import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { AssetManifest, AssetPresentation } from '../../shared/types'
import { parseSpec } from '../../shared/maker/files'
import { validTileSize, type ReadyAssetKind } from '../../shared/maker/kinds'
import { isMapSettings, readMapOutput } from '../../shared/maker/map'
import { isMaterialSettings, readMaterialOutput } from '../../shared/maker/material'
import { isCollisionBox, propPoint } from '../../shared/maker/prop'
import { isTilesetSettings, readTilesetOutput } from '../../shared/maker/tileset'
import { isRecord } from '../workbench'
import { readAssetInfo } from './layout'

export interface ProductionPalette {
  palette: NonNullable<AssetManifest['palette']>
  origin: string
}

/** Old registrations can use their original request only while its recorded hash still matches. */
export function readProductionPalette(gamePath: string, dir: string, name: string): ProductionPalette | null {
  const saved = readAssetInfo(dir).palette
  if (saved) return { palette: saved, origin: '등록 시 저장한 제작 팔레트' }
  try {
    const source = join(gamePath, 'art/make', name)
    const bytes = readFileSync(join(source, 'spec.json'))
    const manifest: unknown = JSON.parse(readFileSync(join(source, 'requests/manifest.json'), 'utf8'))
    if (!isRecord(manifest) || manifest.specSha256 !== createHash('sha256').update(bytes).digest('hex')) return null
    const parsed = parseSpec(JSON.parse(bytes.toString('utf8')) as unknown)
    if (!parsed.ok || parsed.value.criteria.palette.colors.length < 2) return null
    return { palette: parsed.value.criteria.palette, origin: '제작 요청과 일치하는 팔레트' }
  } catch {
    return null
  }
}

/** Read registered metadata, never a symlink to a different folder. Missing/invalid metadata stays absent. */
export function readPresentation(dir: string, kind: ReadyAssetKind): AssetPresentation | undefined {
  if (!['material', 'tileset', 'map', 'prop'].includes(kind)) return undefined
  try {
    const file = join(dir, `${kind}.json`)
    if (!realpathSync(file).startsWith(realpathSync(dir) + sep)) return undefined
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(raw)) return undefined
    if (kind === 'material') {
      const data = isMaterialSettings(raw) ? readMaterialOutput(raw, raw) : null
      return data ? { kind, data } : undefined
    }
    if (kind === 'tileset') {
      const settings = { tileSize: raw.tileSize, view: raw.view, layout: raw.layout,
        upper: { source: 'words', description: '' }, lower: { source: 'words', description: '' } }
      const data = isTilesetSettings(settings) ? readTilesetOutput(raw, settings) : null
      return data ? { kind, data } : undefined
    }
    if (kind === 'map') {
      if (!Array.isArray(raw.props) || !raw.props.every((p: unknown) => isRecord(p) && typeof p.name === 'string')) return undefined
      const settings = { size: raw.size, tileSize: raw.tileSize, view: raw.view, tilesets: [],
        props: [...new Set(raw.props.map((p: { name: string }) => p.name))], description: '' }
      const data = isMapSettings(settings) ? readMapOutput(raw, settings) : null
      return data ? { kind, data } : undefined
    }
    if (!propPoint(raw.footprint) || !raw.footprint.every((n) => n > 0) || !validTileSize(raw.tileSize) ||
        !propPoint(raw.anchor) || !raw.anchor.every((n) => n >= 0) || !isCollisionBox(raw.collision) ||
        raw.collision.x < 0 || raw.collision.y < 0 || raw.collision.width < 1 || raw.collision.height < 1) return undefined
    return { kind: 'prop', data: { footprint: raw.footprint, tileSize: raw.tileSize, anchor: raw.anchor, collision: raw.collision } }
  } catch {
    return undefined
  }
}
