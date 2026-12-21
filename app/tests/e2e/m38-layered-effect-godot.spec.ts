import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { expect, test } from '@playwright/test'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer, newSkill, skillDefinition, type SheetSpec } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

// M38 E6 (m38-effect-layers.md 2절, 6-4): Godot plays a layer effect the app baked. Each layer's lasts ends it at
// the lifetime formula, add layers get the additive material, a changed or misplaced layer file stops the effect, an
// imported texture stands in for a missing PNG (.pck), and a projectile slot keeps each layer's delay.
const godot = requirePrereqs('godot').godot ?? ''
const run = promisify(execFile)

type Drawn = { id: string; frame: number; add: boolean; z: number }
type Played = { layers: string[]; times: Drawn[][] }

function sheetPng(width: number, height: number, count: number): Buffer {
  const png = new PNG({ width: width * count, height })
  for (let i = 0; i < png.width * png.height; i++) png.data.set([255, 200 - Math.floor(i % png.width / width) * 40, 0, 255], i * 4)
  return PNG.sync.write(png)
}

function writeEffect(game: string, id: string): string {
  const dir = join(game, 'assets/effects', id)
  mkdirSync(join(dir, 'layers'), { recursive: true })
  const sheet = (file: `layers/${string}.png`, count: number, ms: number, loop: boolean): SheetSpec =>
    ({ file, frameWidth: 16, frameHeight: 16, frameCount: count, durations: Array(count).fill(ms), loop, anchor: { x: 8, y: 8 } })
  // 원 문양: 4컷 × 120 = 480ms, 정한 시간 960 = 바퀴 경계 딱 → 960ms. 폭발: 2 × 100, 한 번, 50ms 지연. 기운: 2 × 100, 시전 동안.
  const layers = [
    { ...newEffectLayer('boom', { style: 'sheet', sheet: sheet('layers/boom.png', 2, 100, false) }), order: 2, delayMs: 50, lasts: 'once' },
    { ...newEffectLayer('aura', { style: 'sheet', sheet: sheet('layers/aura.png', 2, 100, true) }), order: 1, lasts: 'cast' },
    { ...newEffectLayer('rune', { style: 'sheet', sheet: sheet('layers/rune.png', 4, 120, true) }), order: -1, lasts: { ms: 960 }, blend: 'add' }
  ]
  writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id, name: id, layers }))
  writeFileSync(join(dir, 'layers/boom.png'), sheetPng(16, 16, 2))
  writeFileSync(join(dir, 'layers/aura.png'), sheetPng(16, 16, 2))
  writeFileSync(join(dir, 'layers/rune.png'), sheetPng(16, 16, 4))
  const bake = bakeEffect(game, { effectId: id, seed: 1, sampleMs: 20 })
  expect(bake, JSON.stringify(bake)).toMatchObject({ ok: true })
  return dir
}

function editPointer(dir: string, change: (pointer: Record<string, unknown>) => void): void {
  const path = join(dir, 'baked/latest.json')
  const pointer = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  change(pointer)
  writeFileSync(path, JSON.stringify(pointer))
}

async function play(game: string, runs: unknown[]): Promise<Played[]> {
  const input = join(game, 'input.json')
  writeFileSync(input, JSON.stringify({ runs }))
  const { stdout, stderr } = await run(godot, ['--headless', '--path', game, '--script', 'res://layered-effect-play.gd', '--', input],
    { timeout: 20_000, env: { ...process.env, XDG_DATA_HOME: game } })
  expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  const line = stdout.split(/\r?\n/).find((text) => text.startsWith('{"runs":'))
  expect(line, stdout + stderr).toBeDefined()
  return (JSON.parse(line ?? '') as { runs: Played[] }).runs
}

const ids = (row: Drawn[]) => row.map(({ id }) => id).sort()

test('M38 E6: Godot이 레이어 이펙트를 수명 식대로 틀고, 더하기와 파일 검사를 지킴', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  test.setTimeout(90_000)
  const game = mkdtempSync(join(tmpdir(), 'wb-m38-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/layered-effect-play.gd'), join(game, 'layered-effect-play.gd'))
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    writeEffect(game, 'circle')
    editPointer(writeEffect(game, 'bad-hash'), (pointer) => {
      pointer.layerFileHashes = { ...(pointer.layerFileHashes as object), 'layers/rune.png': '0'.repeat(64) }
    })
    editPointer(writeEffect(game, 'bad-key'), (pointer) => {
      pointer.layerFileHashes = { ...(pointer.layerFileHashes as object), 'sheet.png': '0'.repeat(64) }
    })
    const imported = writeEffect(game, 'imported')
    const latest = JSON.parse(readFileSync(join(game, 'assets/effects/circle/baked/latest.json'), 'utf8'))
    expect(latest).toMatchObject({ nativeValues: true, layerFileHashes: { 'layers/rune.png': expect.any(String) } })

    // 가져오기(.import)를 만든 뒤 원본 PNG를 지웁니다: 내보낸 게임처럼 가져온 텍스처만 남습니다.
    await run(godot, ['--headless', '--path', game, '--import'], { timeout: 60_000, env: { ...process.env, XDG_DATA_HOME: game } })
    for (const file of ['boom', 'aura', 'rune']) rmSync(join(imported, `layers/${file}.png`))

    const times = [0, 40, 60, 130, 249, 250, 390, 400, 500, 940, 960]
    const [circle, badHash, badKey, fromImport, projectile] = await play(game, [
      { effect: 'circle', readyAt: 250, doneAt: 100000, times },
      { effect: 'bad-hash', readyAt: 250, doneAt: 100000, times: [0] },
      { effect: 'bad-key', readyAt: 250, doneAt: 100000, times: [0] },
      { effect: 'imported', readyAt: 250, doneAt: 100000, times: [60] },
      { effect: 'circle', projectile: true, readyAt: 250, doneAt: 100000, times: [20, 60] }
    ])
    expect(circle.layers.sort()).toEqual(['aura', 'boom', 'rune'])
    const at = (t: number) => circle.times[times.indexOf(t)]
    // 폭발: 50ms 지연 뒤 한 번(200ms) → 50–249에 보이고 250에 사라짐.
    expect(ids(at(0))).toEqual(['aura', 'rune'])
    expect(ids(at(60))).toEqual(['aura', 'boom', 'rune'])
    expect(ids(at(249))).toContain('boom')
    expect(ids(at(250))).not.toContain('boom')
    // 기운: 시전이 250에 끝나면 돌던 바퀴(200–400)를 마치고 사라짐 = 올림(250 ÷ 200) × 200 = 400.
    expect(ids(at(390))).toContain('aura')
    expect(ids(at(400))).not.toContain('aura')
    // 원 문양: 정한 시간 960, 한 바퀴 480 → 960ms(바퀴 경계에 딱 맞으면 더하지 않음). 시전 끝과 상관없이 돎.
    expect(at(130).find(({ id }) => id === 'rune')?.frame).toBe(1)
    expect(at(500).find(({ id }) => id === 'rune')?.frame).toBe(0)
    expect(ids(at(940))).toEqual(['rune'])
    expect(at(960)).toEqual([])
    // 더하기는 원 문양에만, 앞뒤는 order대로.
    expect(at(60).map(({ id, add, z }) => ({ id, add, z })).sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'aura', add: false, z: 1 }, { id: 'boom', add: false, z: 2 }, { id: 'rune', add: true, z: -1 }])
    // 레이어 파일이 바뀌었거나 키가 layers/ 밖이면 틀지 않음.
    expect(badHash.layers).toEqual([])
    expect(badKey.layers).toEqual([])
    // 원본 PNG 없이 가져온 텍스처만 있어도 틂(.pck).
    expect(ids(fromImport.times[0])).toEqual(['aura', 'boom', 'rune'])
    // 날아감 칸: nativeValues라 옛 그림 길로 가지 않고 층마다 지연(폭발 50ms)을 지킴.
    expect(ids(projectile.times[0])).not.toContain('boom')
    expect(ids(projectile.times[1])).toContain('boom')
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('Godot keeps native and legacy projectile pictures on the judgment shape until impact', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = mkdtempSync(join(tmpdir(), 'wb-projectile-picture-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/projectile-picture.gd'), join(game, 'projectile-picture.gd'))
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const hurtbox = { id: 'body', from: 0, to: 0, box: { x: -2, y: -2, width: 4, height: 4 } }
    writeFileSync(join(game, 'actor.json'), JSON.stringify({ motions: { attack: { durations: [100], hurtboxes: [hurtbox] } } }))
    const projectileEffects: Record<string, string> = {}
    for (const id of ['native', 'legacy']) {
      const dir = join(game, 'assets/effects', id)
      const file = id === 'native' ? 'layers/body.png' : 'sheet.png'
      const sheet: SheetSpec = { file, frameWidth: 16, frameHeight: 16, frameCount: 2, durations: [20, 20], loop: id === 'native', anchor: { x: 8, y: 8 } }
      const material = { style: 'sheet' as const, sheet }
      const effect = id === 'native'
        ? { version: 2, id, name: id, layers: [{ ...newEffectLayer('body', material), attach: 'attacker' }] }
        : { version: 1, id, name: id, ...material }
      mkdirSync(join(dir, id === 'native' ? 'layers' : ''), { recursive: true })
      writeFileSync(join(dir, file), sheetPng(16, 16, 2))
      writeFileSync(join(dir, 'effect.json'), JSON.stringify(effect))
      const baked = bakeEffect(game, { effectId: id, seed: 1, sampleMs: 20 })
      expect(baked, JSON.stringify(baked)).toMatchObject({ ok: true })
      for (const pierce of [false, true]) {
        const skillId = id + (pierce ? '-pierce' : '-stop')
        const skill = newSkill(skillId, skillId, 'actor', 'attack', 1, 0, 'projectile')
        if (!skill.combat) throw new Error('Expected projectile combat')
        skill.anchors = { shot: [{ frame: 0, x: 2, y: 0 }] }
        skill.combat.delivery = { kind: 'projectile', speed: 1000, radius: 1, lifetimeMs: 100, origin: 'shot', pierce }
        const path = join(game, 'assets/skills', skillId)
        mkdirSync(path, { recursive: true })
        writeFileSync(join(path, 'skill.json'), JSON.stringify(skillDefinition(skill)))
        projectileEffects[skillId] = id
      }
    }
    writeFileSync(join(game, 'workbench-skills.json'), JSON.stringify({ version: 1, projectileEffects }))

    const melee = newSkill('melee', 'melee', 'actor', 'attack', 1, 0, 'melee', 'top')
    melee.hitboxes = [{ id: 'front', from: 0, to: 0, group: 1, box: { x: 10, y: -3, width: 15, height: 6 } }]
    melee.effects = [{ effect: 'native', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: true }]
    const meleePath = join(game, 'assets/skills/melee')
    mkdirSync(meleePath, { recursive: true })
    writeFileSync(join(meleePath, 'skill.json'), JSON.stringify(skillDefinition(melee)))

    const { stdout, stderr } = await run(godot, ['--headless', '--path', game, '--script', 'res://projectile-picture.gd'],
      { timeout: 20_000, env: { ...process.env, XDG_DATA_HOME: game } })
    expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
    type Shape = { kind: string; x: number; y: number }
    type Frame = { shapes: Shape[]; sprites: [number, number][] }
    type Cast = { skill: string; view: string; hits: string[]; walls: Shape[]; frames: Frame[] }
    const line = stdout.split(/\r?\n/).find((text) => text.startsWith('{"runs":'))
    expect(line, stdout).toBeDefined()
    const { runs } = JSON.parse(line ?? '') as { runs: Cast[] }
    expect(runs).toHaveLength(13)
    for (const { skill, view, hits, walls, frames } of runs) {
      if (skill === 'melee') {
        expect(hits).toEqual(['0'])
        expect(frames[0].shapes[0]?.kind).toBe('rect')
        for (const frame of frames) expect(frame.sprites).toEqual([[320, 40]])
        continue
      }
      const pierce = skill.endsWith('-pierce')
      expect(hits, `${view} ${skill}`).toEqual(pierce ? ['0', '1'] : ['0'])
      expect(walls).toHaveLength(pierce ? 1 : 0)
      const flying = frames.filter(({ shapes }) => shapes.length)
      expect(flying.length).toBeGreaterThan(10)
      expect(flying[0].shapes[0].x).toBeGreaterThan(320)
      expect(flying.at(-1)?.shapes[0].x).toBeGreaterThan(330)
      if (view === 'side') expect(flying.at(-1)?.shapes[0].y).toBe(40)
      else expect(flying.at(-1)?.shapes[0].y).toBeGreaterThan(40)
      for (const [tick, { shapes, sprites }] of frames.entries()) {
        const label = `${view} ${skill} tick ${tick}`
        expect(sprites, label).toHaveLength(shapes.length)
        for (const [index, { x, y }] of shapes.entries()) {
          expect(sprites[index][0], label).toBeCloseTo(x, 4)
          expect(sprites[index][1], label).toBeCloseTo(y, 4)
        }
      }
      expect(frames.at(-1)).toEqual({ shapes: [], sprites: [] })
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
