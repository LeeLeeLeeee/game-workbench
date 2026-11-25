// shared/maker depends only on pure modules and data (architecture §2-3).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '..', '..', 'src')
const DIR = join(SRC, 'shared', 'maker')
const specifiersOf = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/(?:^|\s)(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])

it('shared/maker/*.ts import only sibling files, shared validators and workflow rules', () => {
  const validatorImports = specifiersOf(join(DIR, '..', 'validators.ts'))
  expect(validatorImports.filter((s) => s !== './rules/playRules.json')).toEqual([])
  const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    for (const s of specifiersOf(join(DIR, f))) {
      if (s === '../validators' || s === '../rules/workflowRules.json') continue
      expect(s, f).toMatch(/^\.\/[^/]+$/)
    }
  }
})

it('shared/maker has no runtime import cycle (type-only imports aside)', () => {
  const uses = new Map(
    readdirSync(DIR)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => {
        const runtime = [...readFileSync(join(DIR, f), 'utf8').matchAll(/^import (?!type )[^;]*?from '\.\/([^']+)'/gm)]
        return [f.replace(/\.ts$/, ''), runtime.map((m) => m[1])] as const
      })
  )
  const walk = (name: string, path: string[]): void => {
    expect(path, [...path, name].join(' → ')).not.toContain(name)
    for (const next of uses.get(name) ?? []) walk(next, [...path, name])
  }
  for (const name of uses.keys()) walk(name, [])
})

it('only renderer/assets/maker/viewport/ imports three', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
  const users = files.filter((f) => specifiersOf(join(SRC, f)).some((s) => s === 'three' || s.startsWith('three/')))
  expect(users.length).toBeGreaterThan(0)
  for (const f of users) expect(relative(SRC, join(SRC, f))).toMatch(new RegExp(`^${['renderer', 'assets', 'maker', 'viewport'].join('[\\\\/]')}[\\\\/]`))
})
