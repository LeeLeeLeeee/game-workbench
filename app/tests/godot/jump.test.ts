import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EASY_JUMP } from '../../src/shared/jump'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import cases from '../fixtures/jump-cases.json'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W202: tests/unit/jump.test.ts asks the app the same. Cases without a value were answered by the add-on of before.
describe.concurrent('주인공의 점프', () => {
  it('jumps as the shared cases say, at every frame rate', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-jump-'))
    try {
      cpSync(join(__dirname, '../../../godot/addons/workbench_play'), root, { recursive: true })
      projectFiles(root).write('project.godot', '[application]\nconfig/name="Jump test"\n')
      copyFileSync(join(__dirname, '../fixtures/jump.gd'), join(root, 'test.gd'))
      copyFileSync(join(__dirname, '../fixtures/jump-cases.json'), join(root, 'cases.json'))
      const output = await new Promise<string>((done) => {
        const run = spawn(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { timeout: 60_000 })
        let text = ''
        for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
        run.on('close', () => done(text))
      })
      expect(output).not.toContain('SCRIPT ERROR')
      const answers = JSON.parse(/^JUMP (.*)$/m.exec(output)?.[1] ?? 'null')
      expect(answers, output).not.toBeNull()
      for (const part of ['jumps', 'rooms'] as const) {
        cases[part].forEach(({ name, fps, answer }, i) => expect(answers[part][i], `${name} · ${fps}fps`).toEqual(answer))
      }
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('takes the hero\'s own jump in a room, and drops a press meant for something else', async () => {
    const picture = (name: string): object => ({ file: `res://assets/characters/${name}/${name}.png`, size: [16, 16], anchor: [8, 16] })
    const pass = [...Array<string>(11).fill('.'.repeat(40)), '#'.repeat(40)]
    const room = (hero: string): TestRoom => ({ view: 'side', pass, actors: [{ asset: hero, at: [200, 176], tag: 'player' }, { asset: 'slime', at: [600, 176], tag: 'enemy' }],
      more: { itemAssets: { sword: picture('sword'), pistol: picture('pistol') }, items: [{ asset: 'sword', at: [48, 176], order: 1 }, { asset: 'pistol', at: [112, 176], order: 2 }] } })
    await playTestGame(godot, {
      characters: { hero: ['기준그림', '점프', '공격'], tall: ['기준그림'], slime: ['기준그림'] }, weapons: ['sword', 'pistol'],
      skills: [testSkill('slash', 'hero')], arms: { sword: { skill: 'slash' }, pistol: { skill: 'slash' } },
      settings: { hero: { jump: EASY_JUMP }, tall: { jump: { cells: 5, riseMs: 500 } }, slime: { sight: 0.5, jump: EASY_JUMP } },
      rooms: { easy: room('hero'), high: room('tall') }
    }, 'jump-room.gd', 'JUMP ROOM OK')
  })
})
