// shared/maker depends only on pure modules and data (architecture §2-3).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '..', '..', 'src')
const DIR = join(SRC, 'shared', 'maker')
const specifiersIn = (source: string): string[] =>
  [...source.matchAll(/(?:^|\s)(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])
const specifiersOf = (file: string): string[] => specifiersIn(readFileSync(file, 'utf8'))

it('shared/maker/*.ts import only sibling files, pure shared contracts and workflow rules', () => {
  const validatorImports = specifiersOf(join(DIR, '..', 'validators.ts'))
  expect(validatorImports.filter((s) => s !== './rules/playRules.json')).toEqual([])
  const weapon = readFileSync(join(DIR, '..', 'weapon.ts'), 'utf8')
  const weaponImports = specifiersIn(weapon.replace(/^import type \{[^}]+\} from '\.\/(?:contracts\/assets|play\/types)'$/gm, ''))
  expect(weaponImports.filter((s) => s !== './validators')).toEqual([])
  const characters = readFileSync(join(DIR, '..', 'characterSettings.ts'), 'utf8')
  const characterImports = specifiersIn(characters.replace(/^import type \{[^}]+\} from '\.\/characterMotions'$/gm, ''))
  expect(characterImports.filter((s) => s !== './validators' && s !== './jump')).toEqual([])
  expect(specifiersOf(join(DIR, '..', 'jump.ts')).filter((s) => s !== './validators' && s !== './jumpDefaults.json')).toEqual([])
  expect(specifiersOf(join(DIR, '..', 'motionSounds.ts')).filter((s) => s !== './validators')).toEqual([])
  expect(specifiersOf(join(DIR, '..', 'display.ts')).filter((s) => s !== './validators')).toEqual([])
  const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    for (const s of specifiersOf(join(DIR, f))) {
      if (s === '../validators' || s === '../display' || s === '../weapon' || s === '../characterSettings' || s === '../motionSounds' || s === '../rules/workflowRules.json') continue
      if (s === '../contracts/assets') {
        expect(readFileSync(join(DIR, f), 'utf8')).toMatch(/^import type \{[^}]+\} from '\.\.\/contracts\/assets'$/m)
        continue
      }
      expect(s, f).toMatch(/^\.\/[^/]+$/)
    }
  }
})
