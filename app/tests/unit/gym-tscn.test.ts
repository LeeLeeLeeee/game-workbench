import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addonVersion,
  fingerprint,
  hasGymAutoload,
  hasEnabledGym,
  gymStateKeys,
  hasGymState,
  hasJudgeCode,
  parseItemScene,
  sceneDescription,
  sceneName,
  withSceneDisplayName
} from '../../src/main/gym/tscn'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'gym', name), 'utf8')

describe('parseItemScene', () => {
  it('reads root exports, script, map, markers and actors', () => {
    const s = parseItemScene(fixture('coyote_time.tscn'))
    expect(s.expect).toBe('점프를 누르고 3프레임 안에 위로 뜬다 (떨어진 뒤 5프레임까지 허용)')
    expect(s.usesInput).toBe(true)
    expect(s.maxFrames).toBe(300)
    expect(s.scriptPath).toBe('res://gym/coyote_time.gd')
    expect(s.mapPath).toBe('res://maps/ledge_small.tscn')
    expect(sceneName(s.mapPath ?? '')).toBe('ledge_small')
    expect(s.markers).toEqual(['hero_start'])
    expect(s.actors).toEqual([{ name: 'Hero', scene: 'res://actors/hero.tscn', marker: 'hero_start' }])
  })

  it('reads uses_input = false and multi-line strings with escaped quotes', () => {
    const s = parseItemScene(fixture('enemy_chase.tscn'))
    expect(s.usesInput).toBe(false)
    expect(s.maxFrames).toBe(600)
    expect(s.expect).toBe('10초 안에 적이 "주인공" 옆까지 온다\n두 번째 줄')
    expect(s.mapPath).toBe('res://maps/maze_small.tscn')
    expect(s.actors).toEqual([])
  })

  it('uses the parent marker, else the first marker, for actors', () => {
    const s = parseItemScene(fixture('maze_small.tscn'))
    expect(s.actors).toEqual([
      { name: 'Enemy', scene: 'res://actors/enemy.tscn', marker: 'enemy_start' },
      { name: 'Hero', scene: 'res://actors/hero.tscn', marker: 'enemy_start' }
    ])
  })

  it('treats a fresh template item as empty', () => {
    const s = parseItemScene(fixture('template_item.tscn'))
    expect(s).toEqual({
      displayName: null,
      expect: '',
      usesInput: true,
      maxFrames: 600,
      scriptPath: 'res://gym/wall_slide.gd',
      mapPath: null,
      actors: [],
      markers: []
    })
  })
})

describe('scripts and project', () => {
  it('detects judge code, ignoring comments', () => {
    expect(hasJudgeCode(fixture('coyote_time.gd'))).toBe(true)
    expect(hasJudgeCode(fixture('template_item.gd'))).toBe(false)
  })

  it('detects gym_state()', () => {
    expect(hasGymState('extends Node\n\nfunc gym_state() -> Dictionary:\n\treturn {}\n')).toBe(true)
    expect(hasGymState('# func gym_state():\n')).toBe(false)
    expect(
      gymStateKeys('func gym_state() -> Dictionary:\n\treturn {"is_on_floor": is_on_floor(), \'velocity_y\': vy}\n\nfunc other():\n\treturn {"x": 1}\n')
    ).toEqual(['is_on_floor', 'velocity_y'])
    expect(gymStateKeys('extends Node\n')).toEqual([])
  })

  it('reads the map description', () => {
    expect(sceneDescription(fixture('ledge_small.tscn'))).toBe('발판 끝이 있는 작은 맵')
    expect(sceneDescription(fixture('coyote_time.tscn'))).toBeNull()
  })

  it('fingerprints item + map text', () => {
    const a = fingerprint('item', 'map')
    expect(a).toMatch(/^[0-9a-f]{40}$/)
    expect(fingerprint('item', 'map')).toBe(a)
    expect(fingerprint('item', 'map2')).not.toBe(a)
  })

  it('stores a display name on the scene root without changing its fingerprint', () => {
    const scene = fixture('coyote_time.tscn')
    const name = '점프 "시험" \\ 첫 번째'
    const named = withSceneDisplayName(scene, name)
    expect(parseItemScene(named).displayName).toBe(name)
    expect(fingerprint(named, 'map')).toBe(fingerprint(scene, 'map'))
  })

  it('requires the exact Gym plugin path in the editor plugins list and the Gym autoload', () => {
    const project = fixture('project.godot')
    const list = (paths: string): string => `[editor_plugins]\nenabled=PackedStringArray(${paths})\n`
    const gym = '"res://addons/gym/plugin.cfg"'
    expect(hasEnabledGym(project)).toBe(false)
    expect(hasEnabledGym(project + list(''))).toBe(false)
    expect(hasEnabledGym(project + list('"res://addons/gym-extra/plugin.cfg"'))).toBe(false)
    expect(hasEnabledGym(project + `enabled=PackedStringArray(${gym})\n`)).toBe(false)
    expect(hasEnabledGym(project + `[editor_plugins]\nenabled=PackedStringArray() ; example (${gym})\n`)).toBe(false)
    expect(hasEnabledGym(list(gym))).toBe(false)
    expect(hasEnabledGym((project + list(`"res://addons/other/plugin.cfg", ${gym}`)).replaceAll('\n', '\r\n'))).toBe(true)
    expect(hasEnabledGym(project + list(`\n  ${gym}\n`))).toBe(true)
  })

  it('finds the Gym autoload and add-on version', () => {
    expect(hasGymAutoload(fixture('project.godot'))).toBe(true)
    expect(hasGymAutoload('[application]\nconfig/name="x"\n')).toBe(false)
    expect(hasGymAutoload('[autoload]\nOther="*res://o.gd"\n\n[input]\nGym=1\n')).toBe(false)
    expect(addonVersion('extends Node\nconst VERSION := "0.1.0"\n')).toBe('0.1.0')
    expect(addonVersion('extends Node\n')).toBeNull()
  })
})
