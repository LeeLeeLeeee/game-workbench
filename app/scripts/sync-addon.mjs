// Copies godot/addons/gym (source of truth) into examples/pixel-knights/addons/gym, replacing the old copy.
import { cpSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const from = join(root, 'godot', 'addons', 'gym')
const to = join(root, 'examples', 'pixel-knights', 'addons', 'gym')

rmSync(to, { recursive: true, force: true })
cpSync(from, to, { recursive: true })
console.log(`synced ${from} -> ${to}`)
