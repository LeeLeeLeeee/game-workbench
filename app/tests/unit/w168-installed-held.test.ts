import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { installedRoomRuntime, previewScripts, refreshInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'

const addon = join(__dirname, '../../../godot/addons/workbench_play')

it('gives a room installed before weapons were held the script that draws them', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-installed-held-'))
  try {
    const runtime = join(game, installedRoomRuntime)
    mkdirSync(runtime, { recursive: true })
    for (const file of previewScripts.filter((name) => name !== 'held.gd')) cpSync(join(addon, file), join(runtime, file))
    refreshInstalledRoomRuntime(game, addon)
    expect(readFileSync(join(runtime, 'held.gd'), 'utf8')).toBe(readFileSync(join(addon, 'held.gd'), 'utf8'))
    expect(existsSync(join(game, '.workbench/room-runtime-backups'))).toBe(false)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
