import { readdirSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'

const src = fileURLToPath(new URL('../../src/', import.meta.url))
const resolution: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

function runtimeSpecifier(node: ts.Node): ts.Expression | undefined {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause
    if (clause?.isTypeOnly) return
    const bindings = clause?.namedBindings
    if (!clause?.name && bindings && ts.isNamedImports(bindings) &&
        bindings.elements.length && bindings.elements.every((item) => item.isTypeOnly)) return
    return node.moduleSpecifier
  }
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return
    const clause = node.exportClause
    if (clause && ts.isNamedExports(clause) && clause.elements.length &&
        clause.elements.every((item) => item.isTypeOnly)) return
    return node.moduleSpecifier
  }
  if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
    return node.moduleReference.expression
  }
  if (!ts.isCallExpression(node)) return
  if (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require')) return node.arguments[0]
}

function runtimeDependencies(file: string, files: ReadonlySet<string>): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const dependencies = new Set<string>()
  function visit(node: ts.Node): void {
    const specifier = runtimeSpecifier(node)
    if (specifier && ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.')) {
      const dependency = ts.resolveModuleName(specifier.text, file, resolution, ts.sys).resolvedModule?.resolvedFileName
      if (dependency && files.has(dependency)) dependencies.add(dependency)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return [...dependencies]
}

test('shared and main have no runtime import cycles', () => {
  const files = new Set(['shared', 'main'].flatMap((dir) => sourceFiles(resolve(src, dir))).sort())
  const graph = new Map([...files].map((file) => [file, runtimeDependencies(file, files)]))
  const stack: string[] = []
  const active = new Set<string>()
  const visited = new Set<string>()
  const cycles: string[] = []

  function visit(file: string): void {
    if (active.has(file)) {
      cycles.push([...stack.slice(stack.indexOf(file)), file].map((path) => relative(src, path)).join(' → '))
      return
    }
    if (visited.has(file)) return
    active.add(file)
    stack.push(file)
    for (const dependency of graph.get(file) ?? []) visit(dependency)
    stack.pop()
    active.delete(file)
    visited.add(file)
  }

  for (const file of graph.keys()) visit(file)
  expect(cycles).toEqual([])
})

/** Every relative module a file names in an import or export, type-only ones included. */
function importedFiles(file: string, files: ReadonlySet<string>): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const found: string[] = []
  for (const node of source.statements) {
    const specifier = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier : undefined
    if (!specifier || !ts.isStringLiteralLike(specifier) || !specifier.text.startsWith('.')) continue
    const dependency = ts.resolveModuleName(specifier.text, file, resolution, ts.sys).resolvedModule?.resolvedFileName
    if (dependency && files.has(dependency)) found.push(dependency)
  }
  return found
}

// ③ (WP-1.3): the IPC modules are adapters that main/index.ts wires; none of main imports one of them. What they
// share (the agent orchestrator) is handed to them.
test('no main module but index.ts imports a */ipc.ts module', () => {
  const main = resolve(src, 'main')
  const files = new Set(sourceFiles(main))
  const isIpc = (file: string): boolean => /\/ipc\.ts$/.test(file) && relative(main, file).includes('/')
  const imports = [...files].filter((file) => file !== resolve(main, 'index.ts'))
    .flatMap((file) => importedFiles(file, files).filter(isIpc).map((ipc) => `${relative(src, file)} → ${relative(src, ipc)}`))
  expect(imports).toEqual([])
})

// ④ (WP-2.1): agents/ and todo.ts reach makes, animation requests and experiments only through the target adapters
// main/index.ts registers (agents/targetRegistry), never by importing maker/, assets/ or gym/ (type imports included).
test('agents/ and todo.ts import nothing from maker/, assets/ or gym/', () => {
  const main = resolve(src, 'main')
  const files = new Set(sourceFiles(main))
  const domain = ['maker', 'assets', 'gym'].map((dir) => resolve(main, dir) + '/')
  const checked = [...files].filter((file) => file.startsWith(resolve(main, 'agents') + '/') || file === resolve(main, 'todo.ts'))
  const imports = checked.flatMap((file) => importedFiles(file, files).filter((dep) => domain.some((dir) => dep.startsWith(dir)))
    .map((dep) => `${relative(src, file)} → ${relative(src, dep)}`))
  expect(imports).toEqual([])
})
