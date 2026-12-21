// Core gym loop against real Godot, headless (spec §7): a saved input reproduces the coyote-time bug,
// runs are deterministic, the fix turns it into a pass, and a no-input item judges on its own.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RunResult, SavedInput } from '../../src/shared/types'
import { requirePrereqs } from '../fixtures/test-prereqs'

const GODOT = requirePrereqs('godot').godot ?? ''
const EXAMPLE = fileURLToPath(new URL('../../../examples/pixel-knights', import.meta.url))

/** Walk right off the ledge (leaves the floor at frame 94), press jump 5 frames later (frame 98). */
const LATE_JUMP: SavedInput = {
  version: 1,
  item: 'coyote_time',
  fps: 60,
  seed: 1234,
  frames: 108,
  actions: ['move_left', 'move_right', 'jump'],
  presses: [
    ['move_right', 0, 96],
    ['jump', 98, 101]
  ],
  name: 'coyote_time-1',
  savedFrom: { session: 'test', attempt: 2 },
  fingerprint: 'test',
  savedAt: '2026-10-31T00:00:00.000Z'
}

function godot(args: string[], timeout: number): string {
  const r = spawnSync(GODOT, args, { encoding: 'utf8', timeout })
  const stderr = r.stderr ?? ''
  expect(stderr, 'Godot stderr').not.toMatch(/SCRIPT ERROR|Parse Error|^ERROR:/m)
  expect(r.status, `exit code, stderr:\n${stderr}`).toBe(0)
  return stderr
}

describe.skipIf(!existsSync(GODOT))('gym core loop (headless Godot)', () => {
  let game = ''
  let runs = 0

  function run(item: string, input: string | null): RunResult {
    const out = join(game, '.workbench', 'runs', item, `run-${++runs}.json`)
    const args = ['--path', game, '--headless', '--fixed-fps', '60', `res://gym/${item}.tscn`, '--']
    args.push('--gym-mode=run', `--gym-item=${item}`, `--gym-out=${out}`, '--gym-seed=1234')
    if (input) args.push(`--gym-input=${input}`)
    godot(args, 30_000)
    return JSON.parse(readFileSync(out, 'utf8')) as RunResult
  }

  beforeAll(() => {
    game = mkdtempSync(join(tmpdir(), 'gym-core-loop-'))
    cpSync(EXAMPLE, game, { recursive: true, filter: (src) => !src.includes(`${EXAMPLE}/.godot`) })
    // A fresh project needs one import for class_name scripts and textures.
    godot(['--headless', '--path', game, '--import'], 120_000)
    mkdirSync(join(game, 'gym', 'inputs'))
    writeFileSync(join(game, 'gym', 'inputs', 'coyote_time-1.json'), JSON.stringify(LATE_JUMP, null, 2))
  })

  afterAll(() => {
    if (game) rmSync(game, { recursive: true, force: true })
  })

  it('reproduces the coyote-time failure from a saved input', () => {
    const r = run('coyote_time', join(game, 'gym', 'inputs', 'coyote_time-1.json'))
    expect(r.verdict).toBe('fail')
    expect(r.input).toBe('coyote_time-1')
    expect(r.judgeFrame).toBe(101)
    expect(r.reason).toEqual({ whenFrame: 98, within: 3, judgeFrame: 101, values: { velocity_y: 160 } })
    expect(r.series.values.frames_since_floor[98]).toBe(5)
    expect(r.series.presses).toEqual(LATE_JUMP.presses)
    expect(r.frames).toBe(112)
  })

  it('gives the same verdict, judge frame and series for the same input', () => {
    const input = join(game, 'gym', 'inputs', 'coyote_time-1.json')
    const a = run('coyote_time', input)
    const b = run('coyote_time', input)
    expect(b.verdict).toBe(a.verdict)
    expect(b.judgeFrame).toBe(a.judgeFrame)
    expect(b.series).toEqual(a.series)
  })

  it('keeps the judge when the game adds a node under root, and seeds RNG before the scene is built', () => {
    const script = [
      'extends "res://gym/coyote_time.gd"',
      '',
      'var init_roll := Gym.rng.randi() % 1000',
      '',
      'func _ready() -> void:',
      '\tadd_to_group("gym_actor")',
      '',
      'func gym_state() -> Dictionary:',
      '\treturn {"init_roll": init_roll}',
      '',
      'func _physics_process(_delta: float) -> void:',
      '\tif Gym.frame == 5:',
      '\t\tget_tree().root.add_child(Node2D.new())',
      ''
    ]
    writeFileSync(join(game, 'gym', 'spawn_item.gd'), script.join('\n'))
    const scene = readFileSync(join(game, 'gym', 'coyote_time.tscn'), 'utf8')
    writeFileSync(join(game, 'gym', 'spawn_item.tscn'), scene.replace('res://gym/coyote_time.gd', 'res://gym/spawn_item.gd'))
    const input = join(game, 'gym', 'inputs', 'coyote_time-1.json')
    const a = run('spawn_item', input)
    expect(a.verdict).toBe('fail')
    expect(a.judgeFrame).toBe(101)
    expect(run('spawn_item', input).series.values.init_roll).toEqual(a.series.values.init_roll)
  })

  it('fails each open expectation at max_frames with its own last reads', () => {
    const script = [
      'extends GymItem',
      '',
      'func judge(g: GymJudge) -> void:',
      '\tg.expect_within(func(): return true, 600, func(): return g.value("velocity_y") == 12345)',
      '\tg.expect_within(func(): return true, 600, func(): return g.value("frames_since_floor") == 12345)',
      ''
    ]
    writeFileSync(join(game, 'gym', 'two_open.gd'), script.join('\n'))
    const scene = readFileSync(join(game, 'gym', 'coyote_time.tscn'), 'utf8')
      .replace('res://gym/coyote_time.gd', 'res://gym/two_open.gd')
      .replace('expect = ', 'uses_input = false\nmax_frames = 30\nexpect = ')
    writeFileSync(join(game, 'gym', 'two_open.tscn'), scene)
    const r = run('two_open', null)
    expect(r.verdict).toBe('fail')
    expect(r.judgeFrame).toBe(29)
    expect(Object.keys(r.reason?.values ?? {})).toEqual(['velocity_y'])
  })

  describe('windowed modes (driven headless by a probe item)', () => {
    // Prints the window title, optionally taps jump, then closes the window like the user (play) or reports where
    // the replay stopped (a child that keeps running while the tree is paused).
    const script = [
      'extends "res://gym/coyote_time.gd"',
      '',
      'var _ticks := 0',
      '',
      'func _ready() -> void:',
      '\tvar watcher := Node.new()',
      '\twatcher.process_mode = Node.PROCESS_MODE_ALWAYS',
      '\twatcher.set_process(true)',
      '\twatcher.set_script(_watcher())',
      '\tadd_child(watcher)',
      '',
      'func _watcher() -> GDScript:',
      '\tvar s := GDScript.new()',
      '\ts.source_code = "extends Node\\nvar ticks := 0\\nfunc _process(_d):\\n\\tticks += 1\\n\\tif ticks == 300:\\n\\t\\tprinterr(\\"probe end %d %s\\" % [Gym.frame, get_tree().paused])\\n\\t\\tget_tree().quit()\\n"',
      '\ts.reload()',
      '\treturn s',
      '',
      'func _physics_process(_delta: float) -> void:',
      '\tif Gym.frame == 1:',
      '\t\tprinterr("probe title: %s" % get_window().title)',
      '\tif Gym.mode != "play":',
      '\t\treturn',
      '\tvar jump := OS.get_cmdline_user_args().has("--probe-jump")',
      '\tif jump and Gym.frame == 5:',
      '\t\tInput.action_press("jump")',
      '\tif jump and Gym.frame == 8:',
      '\t\tInput.action_release("jump")',
      '\tif Gym.frame == 20:',
      '\t\tget_tree().root.propagate_notification(NOTIFICATION_WM_CLOSE_REQUEST)',
      ''
    ]

    beforeAll(() => {
      writeFileSync(join(game, 'gym', 'probe.gd'), script.join('\n'))
      const scene = readFileSync(join(game, 'gym', 'coyote_time.tscn'), 'utf8')
      writeFileSync(join(game, 'gym', 'probe.tscn'), scene.replace('res://gym/coyote_time.gd', 'res://gym/probe.gd'))
    })

    function windowed(mode: 'play' | 'replay', extra: string[]): string {
      const args = ['--path', game, '--headless', '--fixed-fps', '60', 'res://gym/probe.tscn', '--']
      args.push(`--gym-mode=${mode}`, '--gym-item=probe', ...extra)
      return godot(args, 30_000)
    }

    it('play: titles the window and writes an attempt only when it has input', () => {
      const empty = join(game, '.workbench', 'attempts', 'probe', 'empty')
      expect(windowed('play', [`--gym-out=${empty}`])).toContain('probe title: 입력 기록 중 · probe')
      expect(existsSync(join(empty, 'attempt-1.json'))).toBe(false)

      const tapped = join(game, '.workbench', 'attempts', 'probe', 'tapped')
      windowed('play', [`--gym-out=${tapped}`, '--probe-jump'])
      const a = JSON.parse(readFileSync(join(tapped, 'attempt-1.json'), 'utf8')) as { presses: unknown; frames: number }
      expect(a.presses).toEqual([['jump', 6, 9]])
      expect(a.frames).toBe(20)
    })

    it('replay: titles the window and pauses where the headless run stops', () => {
      const stderr = windowed('replay', [`--gym-input=${join(game, 'gym', 'inputs', 'coyote_time-1.json')}`])
      expect(stderr).toContain('probe title: 다시 보기 · coyote_time-1 (지금 코드)')
      // Same end as run(): judged at 101, so frame > 111.
      expect(stderr).toContain('probe end 112 true')
    })
  })

  it('passes with the same input once COYOTE_FRAMES allows 5 frames', () => {
    const hero = join(game, 'actors', 'hero.gd')
    const source = readFileSync(hero, 'utf8')
    expect(source).toContain('const COYOTE_FRAMES := 3')
    writeFileSync(hero, source.replace('const COYOTE_FRAMES := 3', 'const COYOTE_FRAMES := 6'))
    const r = run('coyote_time', join(game, 'gym', 'inputs', 'coyote_time-1.json'))
    expect(r.verdict).toBe('pass')
    expect(r.judgeFrame).toBe(99)
    expect(r.reason?.values).toEqual({ velocity_y: -280 })
  })

  it('judges enemy_chase without input', () => {
    const r = run('enemy_chase', null)
    expect(r.verdict).toBe('pass')
    expect(r.input).toBeNull()
    const distance = r.series.values.distance_to_hero
    expect(distance).toHaveLength(r.frames)
    expect(distance[0]).toBeGreaterThan(32)
    expect(distance[r.judgeFrame ?? -1]).toBeLessThanOrEqual(32)
  })
})
