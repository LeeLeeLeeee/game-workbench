// Writes src/main/gym/playAddonVersions.json: the SHA-256 of every committed and current version of each file in
// godot/addons/workbench_play. The app tells a game's old add-on files from edited ones with it, with or without git.
// Run after changing the add-on (npm run addon-versions); tests/unit/play-addon.test.ts checks the list is complete.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const addon = join(app, '..', 'godot', 'addons', 'workbench_play')
const out = join(app, 'src', 'main', 'gym', 'playAddonVersions.json')
const sha = (content) => createHash('sha256').update(content).digest('hex')
const versions = {}
const add = (file, hash) => { versions[file] = [...new Set([...(versions[file] ?? []), hash])].sort() }

const log = execFileSync('git', ['-C', addon, 'log', '-m', '--format=', '--raw', '--no-abbrev', '--relative', '--', '.'], { encoding: 'utf8' })
for (const [, before, after, file] of log.matchAll(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t([^\t\n]+)$/gm)) {
  for (const blob of [before, after]) {
    if (/^0+$/.test(blob)) continue
    add(file, sha(execFileSync('git', ['-C', addon, 'cat-file', 'blob', blob])))
  }
}
for (const entry of readdirSync(addon, { withFileTypes: true })) {
  if (entry.isFile() && !entry.name.startsWith('.')) add(entry.name, sha(readFileSync(join(addon, entry.name))))
}
const sorted = Object.fromEntries(Object.keys(versions).sort().map((file) => [file, versions[file]]))
writeFileSync(out, JSON.stringify(sorted, null, 2) + '\n')
console.log(`wrote ${out}: ${Object.values(sorted).flat().length} versions of ${Object.keys(sorted).length} files`)
