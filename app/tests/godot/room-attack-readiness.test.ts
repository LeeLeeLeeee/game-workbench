import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createRoomPlayerAttack, readMotionNameRules, readSkill, roomPlayerAttack } from '../../src/main/assets/playAssets'
import { defaultAttackBox, newSkill } from '../../src/shared/playAssets'
import { fixturePng } from '../fixtures/png'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const rules = readMotionNameRules(join(__dirname, '../../src/shared/motionNames.json'))
const appearance = { frameWidth: 16, frameHeight: 16, frameCount: 6 }

function inProject(run: (project: string, write: (file: string, content: string | Buffer) => void) => void) {
  const project = mkdtempSync(join(tmpdir(), 'wb-room-attack-'))
  const { write } = projectFiles(project)
  try {
    write('project.godot', '[application]\nconfig/name="Room attack test"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    write('.workbench/settings.json', JSON.stringify({ characterDir: 'assets', defaultFps: 10 }))
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(project, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/room-attack-readiness.gd'), join(project, 'test.gd'))
    run(project, write)
  } finally {
    rmSync(project, { force: true, recursive: true })
  }
}

function runGodot(project: string, ...args: string[]) {
  const result = spawnSync(godot, ['--path', project, '--resolution', '128x96', '--script', 'res://test.gd', ...args], { encoding: 'utf8', timeout: 20_000 })
  const output = result.stdout + result.stderr
  expect(result.status, output).toBe(0)
  expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
  return output
}

it.each(['side', 'top'] as const)('uses the smooth striking cut and game scale for a new %s attack', view => inProject((project, write) => {
  const attack = { frameWidth: 160, frameHeight: 100, frameCount: 3, directionGroundY: 90 }
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', display: 'smooth', gameScale: 2, motions: { attack } }))
  write('assets/hero/attack.png', fixturePng(480, 100, data => {
    data.fill(0)
    data[(160 + 159) * 4 + 3] = 1 // Invisible fringe on the strike.
    data[159 * 4 + 3] = 255 // The backswing should not enlarge the hit.
    for (let y = 10; y < 90; y++) data.fill(255, (480 * y + 160 + 65) * 4, (480 * y + 160 + 155) * 4)
  }))
  expect(createRoomPlayerAttack(project, 'hero', view, rules)).toEqual({ ok: true, id: 'skill-1' })
  const box = view === 'side' ? { y: -156, height: 154 } : { y: -71, height: 142 }
  expect(readSkill(project, 'skill-1').skill?.hitboxes?.[0].box).toEqual({ x: 2, width: 178, ...box })
}))

it.each(['side', 'top'] as const)('starts a smooth %s shot halfway up the visible body', view => inProject((project, write) => {
  const shoot = { frameWidth: 16, frameHeight: 100, frameCount: 3, directionGroundY: 90 }
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', display: 'smooth', gameScale: 2, motions: { shoot } }))
  write('assets/hero/shoot.png', fixturePng(48, 100, data => {
    data.fill(0)
    data.fill(255, 48 * 10 * 4, 48 * 90 * 4)
  }))
  expect(createRoomPlayerAttack(project, 'hero', view, rules)).toEqual({ ok: true, id: 'skill-1' })
  const skill = readSkill(project, 'skill-1').skill
  if (view === 'top') return expect(skill?.combat?.shotHeight).toBe(80)
  expect(skill?.anchors?.muzzle).toEqual([{ frame: 0, x: 0, y: -80 }])
}))

it('starts a smooth side shot low enough for the shortest enemy in the game', () => inProject((project, write) => {
  const shoot = { frameWidth: 16, frameHeight: 100, frameCount: 3 }
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', display: 'smooth', motions: { shoot } }))
  write('assets/hero/shoot.png', fixturePng(48, 100, data => data.fill(255)))
  const hurtboxes = [{ id: 'body', from: 0, to: 0, box: { x: -8, y: -40, width: 16, height: 40 } }]
  write('assets/mouse/asset.json', JSON.stringify({ version: 1, kind: 'character', role: 'enemy', motions: { 기준그림: { ...shoot, frameCount: 1, hurtboxes } } }))
  write('assets/mouse/기준그림.png', fixturePng(16, 100, data => data.fill(255)))
  expect(createRoomPlayerAttack(project, 'hero', 'side', rules)).toEqual({ ok: true, id: 'skill-1' })
  expect(readSkill(project, 'skill-1').skill?.anchors?.muzzle).toEqual([{ frame: 0, x: 0, y: -20 }])
}))

it('does not offer a wholly transparent attack sheet, but accepts visible pixels', () => inProject((project, write) => {
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', motions: { attack: appearance } }))
  write('assets/hero/attack.png', fixturePng(96, 16, data => data.fill(0)))
  expect.soft(roomPlayerAttack(project, 'hero', rules)).toEqual({ hasSkill: false, motion: null })
  expect.soft(createRoomPlayerAttack(project, 'hero', 'top', rules).ok).toBe(false)
  write('assets/hero/attack.png', fixturePng(96, 16, data => { data[3] = 128 }))
  expect(roomPlayerAttack(project, 'hero', rules)).toEqual({ hasSkill: false, motion: '공격' })
}))

it('assigns Z to an available attack when older skills declare unusable sheets', () => inProject((project, write) => {
  const motions = { short: appearance, blank: appearance, attack: appearance }
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', motions }))
  write('assets/hero/short.png', fixturePng(80, 16, data => data.fill(255)))
  write('assets/hero/blank.png', fixturePng(96, 16, data => data.fill(0)))
  write('assets/hero/attack.png', fixturePng(96, 16, data => data.fill(255)))
  write('assets/skills/skill-1/skill.json', JSON.stringify(newSkill('skill-1', 'short', 'hero', 'short', 6, 4, 'melee', 'top')))
  expect(createRoomPlayerAttack(project, 'hero', 'top', rules)).toEqual({ ok: true, id: 'skill-2' })
  expect(readSkill(project, 'skill-2').skill?.hitboxes?.[0].box).toEqual(defaultAttackBox('top'))
  write('assets/skills/skill-0/skill.json', JSON.stringify(newSkill('skill-0', 'blank', 'hero', 'blank', 6, 4, 'melee', 'top')))
  const check = (output: string) => {
    expect.soft(output).toContain('Z_AFTER_SHORT skill-2')
    expect.soft(output).toContain('Z_AFTER_BLANK skill-2')
    expect(output).toContain('Z_WITH_VALID skill-1')
  }
  check(runGodot(project, '--headless', '--', 'skills'))
  write('export_presets.cfg', [
    '[preset.0]', 'name="macOS"', 'platform="macOS"', 'runnable=true',
    'export_filter="all_resources"', 'include_filter="*.json"', 'exclude_filter=""',
    '', '[preset.0.options]', ''
  ].join('\n'))
  const pack = join(project, 'room.pck')
  for (const args of [['--import'], ['--export-pack', 'macOS', pack]]) {
    const result = spawnSync(godot, ['--headless', '--path', project, ...args], { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
  }
  // W222: with the sheets imported, the check reads them as the exported game does.
  const imported = runGodot(project, '--headless', '--', 'skills')
  check(imported)
  expect(imported).not.toContain('will not work on export')
  const exportedGame = join(project, 'exported')
  mkdirSync(exportedGame)
  check(runGodot(exportedGame, '--main-pack', pack, '--', 'skills'))
}))

it('draws a grey projectile at the quarter room floor height without changing its shot position', () => inProject(project => {
  const output = runGodot(project)
  expect.soft(output).toContain('QUARTER_NATIVE_PICTURE (96.0, 32.0)')
  expect.soft(output).toContain('QUARTER_LEGACY_PICTURE (96.0, 32.0)')
  for (const view of ['TOP', 'SIDE']) {
    expect.soft(output).toContain(view + '_NATIVE_PICTURE (96.0, 48.0)')
    expect.soft(output).toContain(view + '_LEGACY_PICTURE (96.0, 48.0)')
  }
  expect.soft(output).toContain('QUARTER_FLAT true')
  expect.soft(output).toContain('QUARTER_RAISED true')
  expect.soft(output).toContain('QUARTER_PLANE_CLEAR true')
  expect.soft(output).toContain('QUARTER_SHOT_UNCHANGED true')
  expect(output).toContain('TOP_PLANE true')
  expect(output).toContain('SIDE_PLANE true')
}))


it('checks the timing of the same motion variant as the skill will play', () => inProject((project, write) => {
  const motions = { attack: { ...appearance, frameCount: 2 }, attack_e: { ...appearance, of: 'attack', dir: 'e' }, good: appearance }
  write('assets/hero/asset.json', JSON.stringify({ version: 1, kind: 'character', motions }))
  for (const [name, motion] of Object.entries(motions)) {
    write(`assets/hero/${name}.png`, fixturePng(motion.frameCount * 16, 16, data => data.fill(255)))
  }
  write('assets/skills/skill-1/skill.json', JSON.stringify(newSkill('skill-1', 'short direct', 'hero', 'attack', 6, 4, 'melee', 'top')))
  expect.soft(roomPlayerAttack(project, 'hero', rules)).toEqual({ hasSkill: false, motion: '공격' })
  write('assets/skills/skill-2/skill.json', JSON.stringify(newSkill('skill-2', 'valid', 'hero', 'good', 6, 4, 'melee', 'top')))
  const output = runGodot(project, '--headless', '--', 'variants')
  expect.soft(output).toContain('Z_AFTER_SHORT_DIRECT skill-2')
  write('assets/skills/skill-0/skill.json', JSON.stringify(newSkill('skill-0', 'configure failure', 'hero', 'good', 6, 4, 'melee', 'top')))
  expect(runGodot(project, '--headless', '--', 'variants')).toContain('Z_AFTER_CONFIGURE skill-2')
}))
