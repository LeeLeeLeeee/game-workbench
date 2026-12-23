import { legacyStaticSpec } from '../fixtures/maker'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSpec, type MaterialSpecFile } from '../../src/shared/maker/files'
import { ASSET_KINDS } from '../../src/shared/maker/kinds'
import { isMaterialFix, isMaterialSettings, materialEdges, readMaterialOutput, type MaterialOutput, type MaterialSettings } from '../../src/shared/maker/material'
import { replaceMaterial, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'stone_floor'
const SETTINGS: MaterialSettings = { tileSize: 16, repeat: 'both', variants: 3 }

function materialSpec(material: MaterialSettings = SETTINGS): MaterialSpecFile {
  const result = legacyStaticSpec(CHAR, { kind: 'material', material }, NOW)
  if (!result.ok) throw new Error('material spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A worn stone floor', mustKeep: [{ text: 'small cracks', color: null }], palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null } }
}
function output(settings = SETTINGS): MaterialOutput {
  return { version: 1, ...settings, seams: Array.from({ length: settings.variants }, () => materialEdges(settings.repeat).map((edge) => ({ edge, difference: 0, inside: 0, threshold: 8, score: 0, ok: true }))) }
}

describe('material settings and output contract', () => {
  it.each<[number, number]>([[8, 1], [16, 3], [64, 4], [16, 5]])('derives a twice-tile swatch for %ipx and %i variants', (tileSize, variants) => {
    const spec = materialSpec({ ...SETTINGS, tileSize, variants })
    expect(spec.criteria.grid).toEqual({ cols: tileSize * 2, rows: tileSize * 2 })
    expect(spec.criteria.outline).toBe('none')
    expect(spec).not.toHaveProperty('skeleton')
    expect(parseSpec(spec)).toEqual({ ok: true, value: spec })
    expect(setCriteria(spec, spec.criteria).ok).toBe(true)
    expect(sendProblems(spec)).toEqual([])
    expect(ASSET_KINDS.find((kind) => kind.id === 'material')?.ready).toBe(true)
  })

  it.each<unknown>([null, {}, { ...SETTINGS, tileSize: 7 }, { ...SETTINGS, tileSize: 65 },
    { ...SETTINGS, tileSize: 16.5 }, { ...SETTINGS, tileSize: true }, { ...SETTINGS, variants: 0 },
    { ...SETTINGS, variants: 6 }, { ...SETTINGS, variants: 2.5 }, { ...SETTINGS, variants: true },
    { ...SETTINGS, repeat: 'diagonal' }, { ...SETTINGS, view: 'front' }, { ...SETTINGS, view: null }])('rejects invalid settings in both languages: %j', (settings) => {
    expect(isMaterialSettings(settings)).toBe(false)
    expect(parseSpec({ ...materialSpec(), material: settings }).ok).toBe(false)
    const python = spawnSync('python3', ['-c', 'import json,sys,material_geometry as m; print(json.dumps(m.valid_settings(json.load(sys.stdin))))'], {
      timeout: 30_000, killSignal: 'SIGKILL',
      cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8'
    })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toBe(false)
  })

  it('accepts a fifth variant in both languages', () => {
    const settings = { ...SETTINGS, variants: 5 }
    expect(isMaterialSettings(settings)).toBe(true)
    expect(readMaterialOutput(output(settings), settings)).toEqual(output(settings))
    const python = spawnSync('python3', ['-c', 'import json,sys,material_geometry as m; print(json.dumps(m.valid_settings(json.load(sys.stdin))))'], {
      timeout: 30_000, killSignal: 'SIGKILL',
      cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8'
    })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toBe(true)
  })

  it('preserves the game snapshot, locks the grid and outline, and clears equipment', () => {
    const spec = materialSpec({ ...SETTINGS, view: 'quarter' })
    expect(replaceMaterial(spec, { tileSize: 32, repeat: 'vertical', variants: 4, view: 'side' })).toMatchObject({ ok: true, value: {
      material: { tileSize: 16, repeat: 'vertical', variants: 4, view: 'quarter' }, criteria: { grid: { cols: 32, rows: 32 } }
    } })
    expect(setCriteria(spec, { ...spec.criteria, grid: { cols: 16, rows: 16 } })).toMatchObject({ ok: false, problems: [{ field: 'criteria.grid' }] })
    expect(setCriteria(spec, { ...spec.criteria, outline: 'darkest' })).toMatchObject({ ok: false, problems: [{ field: 'criteria.outline' }] })
    expect(setCriteria(spec, { ...spec.criteria, equipment: ['sword'] })).toMatchObject({ ok: true, value: { criteria: { equipment: [] } } })
    expect(sendProblems({ ...spec, criteria: { ...spec.criteria, description: '' } })[0].message).toBe('재질 설명을 한 줄 이상 적습니다.')
  })

  it('reads only matching, finite, ordered edge scores and valid edge selections', () => {
    expect(materialEdges('horizontal')).toEqual(['left', 'right'])
    expect(materialEdges('vertical')).toEqual(['top', 'bottom'])
    expect(readMaterialOutput(output(), SETTINGS)).toEqual(output())
    const warning = { ...output(), seams: output().seams.map((row) => row.map((edge) => ({ ...edge, severity: 'warning', detail: '가장자리 줄이 겹쳐 보일 수 있습니다' }))) }
    expect(readMaterialOutput(warning, SETTINGS)).toEqual(warning)
    expect(readMaterialOutput({ ...warning, seams: warning.seams.map((row) => row.map((edge) => ({ ...edge, severity: 'unknown' }))) }, SETTINGS)).toBeNull()
    for (const value of [null, {}, { ...output(), tileSize: 32 }, { ...output(), variants: 4 }, { ...output(), seams: [] },
      { ...output(), seams: output().seams.map((row) => row.slice().reverse()) },
      { ...output(), seams: output().seams.map((row) => row.map((edge) => ({ ...edge, score: NaN }))) }]) expect(readMaterialOutput(value, SETTINGS)).toBeNull()
    expect(isMaterialFix({ edges: ['left', 'bottom'] })).toBe(true)
    for (const value of [{}, { edges: [] }, { edges: ['left', 'left'] }, { edges: ['centre'] }, { edges: ['left'], grip: [0, 0] }]) expect(isMaterialFix(value)).toBe(false)
  })

})
