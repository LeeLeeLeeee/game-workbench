import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { testSkill } from '../fixtures/character-game'
import { projectFiles } from '../fixtures/project-files'
import { writeSnakeGame, type SnakeGame } from '../fixtures/snake-game'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { writeWalkGame } from '../fixtures/walk-game'

const godot = requirePrereqs('godot').godot ?? ''

async function play(what: string, write: (root: string) => void, window = false): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'wb-carries-'))
  try {
    write(root)
    copyFileSync(join(__dirname, '../fixtures/trail-carries.gd'), join(root, 'test.gd'))
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, [...(window ? [] : ['--headless']), '--path', root, '--fixed-fps', '60', '--quit-after', '20000', '--script', 'res://test.gd', '--', what], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('CARRIES_OK')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W222: a snake's head and a walker's body turn all the way round, and what is on them goes with them.
describe.each([
  ['snake', (root: string, game: SnakeGame) => writeSnakeGame(root, game)],
  ['walker', (root: string, game: SnakeGame) => writeWalkGame(root, { ...game, asset: undefined })]
] as const)('a %s', (_, write) => {
  it.concurrent.each([1, 1.5])('turns the weapon in its mouth and the hands on it (scale %s)', async (scale) => {
    const parts = [{ character: 'fist', at: [6, -20] }, { character: 'fist', at: [6, 20], facing: 'left' }]
    await play('turn', (root) => write(root, { rooms: ['open'], scale, settings: { weapon: 'sword', shadow: true, parts } }))
  })

  it.concurrent('lets a hand go to strike and takes it back', async () => {
    await play('strike', (root) => {
      write(root, { rooms: ['open'], settings: { hp: 9, parts: [{ character: 'fist', at: [6, -20] }] } })
      const { write: put, png } = projectFiles(root)
      const cut = { frameWidth: 16, frameHeight: 16, durations: [100, 100, 100], loop: false }
      put('assets/characters/fist/asset.json', JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { ...cut, frameCount: 1, durations: [100] }, 공격: { ...cut, frameCount: 3 } } }))
      png('assets/characters/fist/공격.png', 48, 16)
      put('assets/skills/punch/skill.json', JSON.stringify(testSkill('punch', 'fist')))
      const file = join(root, 'workbench-characters.json'), settings = JSON.parse(readFileSync(file, 'utf8'))
      settings.characters.fist = { speed: 200, sight: 4, attacks: [{ skill: 'punch', to: 1.5 }] }
      writeFileSync(file, JSON.stringify(settings))
    })
  })

  it('shows its shape on the high wall that hides it, and nowhere else', async () => {
    await play('hidden', (root) => write(root, { rooms: ['tight', 'open'] }), true)
  })
})

it('leaves an enemy that is neither unseen behind a wall, as before', async () => {
  await play('plain', (root) => writeSnakeGame(root, { rooms: ['tight'], trail: { enabled: false } }))
})
