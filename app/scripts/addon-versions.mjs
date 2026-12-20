// Writes src/main/gym/playAddonVersions.json: the SHA-256 of every committed and current version of each file in
// godot/addons/workbench_play. The app tells a game's old add-on files from edited ones with it, with or without git.
// Run after changing the add-on (npm run addon-versions); tests/unit/play-addon.test.ts checks the list is complete.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
// Standalone games and room previews ship GDScript without the app's JSON files.
const directions = join(app, '..', 'godot', 'addons', 'workbench_play', 'directions.gd')
const { idle } = JSON.parse(readFileSync(join(app, 'src/shared/motionNames.json'), 'utf8'))
const script = readFileSync(directions, 'utf8')
// Godot has no String.normalize(). Compose just the syllables used by the idle names.
const compose = Object.fromEntries([...new Set(idle.join(''))].flatMap(letter => {
  const parts = letter.normalize('NFD')
  if (parts === letter) return []
  const partial = parts.slice(0, -1).normalize('NFC') + parts.at(-1)
  return [[parts, letter], [partial, letter]]
}))
const updated = script.replace(/^const IDLE_NAMES := .*$/m, () => `const IDLE_NAMES := ${JSON.stringify(idle)}`)
  .replace(/^const IDLE_COMPOSE := .*$/m, () => 'const IDLE_COMPOSE := ' + JSON.stringify(compose))
if (updated !== script) writeFileSync(directions, updated)

const characterMotion = join(app, '..', 'godot', 'addons', 'workbench_play', 'character_motion.gd')
const defaults = JSON.parse(readFileSync(join(app, 'src/shared/characterMotionDefaults.json'), 'utf8'))
const characterScript = readFileSync(characterMotion, 'utf8')
const updatedCharacter = characterScript.replace(/^const DEFAULT_NAMES := .*$/m, () => 'const DEFAULT_NAMES := ' + JSON.stringify(defaults))
if (updatedCharacter !== characterScript) writeFileSync(characterMotion, updatedCharacter)

const sha = (content) => createHash('sha256').update(content).digest('hex')
for (const [name, output] of [['workbench_play', 'playAddonVersions.json'], ['gym', 'gymAddonVersions.json']]) {
  const addon = join(app, '..', 'godot', 'addons', name)
  const out = join(app, 'src', 'main', 'gym', output)
  const versions = {}
  const add = (file, hash) => { versions[file] = [...new Set([...(versions[file] ?? []), hash])].sort() }

  const log = execFileSync('git', ['-C', addon, 'log', '-m', '--format=', '--raw', '--no-abbrev', '--relative', '--', '.'], { encoding: 'utf8' })
  for (const [, before, after, file] of log.matchAll(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^\t\n]+)$/gm)) {
    for (const blob of [before, after]) {
      if (/^0+$/.test(blob)) continue
      add(file, sha(execFileSync('git', ['-C', addon, 'cat-file', 'blob', blob])))
    }
  }
  function addCurrent(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      const file = prefix + entry.name
      if (entry.isDirectory()) addCurrent(path, file + '/')
      if (entry.isFile()) add(file, sha(readFileSync(path)))
    }
  }
  addCurrent(addon)
  const sorted = Object.fromEntries(Object.keys(versions).sort().map((file) => [file, versions[file]]))
  writeFileSync(out, JSON.stringify(sorted, null, 2) + '\n')
  console.log(`wrote ${out}: ${Object.values(sorted).flat().length} versions of ${Object.keys(sorted).length} files`)
}
