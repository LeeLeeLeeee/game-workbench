import { parseSpec, type CharacterSpecFile, type Criteria, type SpecByKind } from '../../src/shared/maker/files'
import { propCanvas } from '../../src/shared/maker/prop'
import { ok, type Result } from '../../src/shared/maker/result'
import type { StartByKind } from '../../src/shared/maker/spec'
import { tilesetSampleCanvas } from '../../src/shared/maker/tileset'
import { wallCanvas } from '../../src/shared/maker/wall'
import human from './legacy-human-spec.json'
import small from './legacy-small-spec.json'

export function legacyCharacterSpec(char: string, createdAt: string, template: 'human' | 'small' = 'human'): CharacterSpecFile {
  const fixture = template === 'human' ? human : small
  const spec = parseSpec({ ...structuredClone(fixture), char, createdAt })
  if (!spec.ok || !('skeleton' in spec.value)) throw new Error('Invalid character fixture')
  return spec.value
}

type StaticKind = Exclude<keyof StartByKind, 'character' | 'map'>

function criteria(cols: number, rows: number, outline: Criteria['outline'] = 'none'): Criteria {
  return { grid: { cols, rows }, palette: { file: null, colors: [] }, light: 'top-left', outline, artStyle: null,
    description: '', equipment: [], mustKeep: [] }
}

export function legacyStaticSpec<T extends StartByKind[StaticKind]>(
  char: string, start: T, createdAt: string
): Result<SpecByKind[T['kind']]>
export function legacyStaticSpec(
  char: string, start: StartByKind[StaticKind], createdAt: string
): Result<SpecByKind[StaticKind]> {
  const base = { version: 1 as const, char, createdAt }
  switch (start.kind) {
    case 'item': {
      const { size } = start.item
      return ok({ ...base, ...start, criteria: criteria(size, size, 'darkest') })
    }
    case 'prop':
      return ok({ ...base, ...start, criteria: criteria(...propCanvas(start.prop), 'darkest') })
    case 'material': {
      const { tileSize, variants } = start.material
      const material = variants > 1 ? { ...start.material, variantSource: 'swatch' as const } : start.material
      return ok({ ...base, ...start, material, criteria: criteria(tileSize * 2, tileSize * 2) })
    }
    case 'tileset': {
      const tileset = start.tileset.layout === 47 ? { ...start.tileset, variantPatch: true as const } : start.tileset
      return ok({ ...base, ...start, tileset, criteria: criteria(...tilesetSampleCanvas(tileset)) })
    }
    case 'wall':
      return ok({ ...base, ...start, criteria: criteria(...wallCanvas(start.wall)) })
  }
}
