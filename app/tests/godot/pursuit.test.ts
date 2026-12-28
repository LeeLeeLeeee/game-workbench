import { it } from 'vitest'
import { playTestGame } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('follows footprints and shares lunge turns independently', async () => {
  const hero = (at: [number, number]) => ({ asset: 'hero', at, tag: 'player', override: { hp: 99 } })
  const crab = (x: number, y: number, more: object = {}) => ({
    asset: 'crab', at: [x, y] as [number, number], tag: 'enemy', lunge: { cells: 1, warnMs: 630 }, ...more
  })
  const pass = Array<string>(48).fill('.'.repeat(48))
  const independent = { lunge: { cells: 8, warnMs: 630 } }
  const crowd = (more: object) => Array.from({ length: 20 }, (_, i) => crab(260 + 16 * (i % 5), 170 + 16 * Math.floor(i / 5), more))
  const line = { trailCells: 1 }
  const turn = { lunge: { cells: 8, warnMs: 630, turnMs: 1140 } }
  const output = await playTestGame(godot, {
    characters: { hero: ['기준그림'], crab: ['기준그림'] },
    rooms: {
      trail: { view: 'top-down', pass, actors: [hero([120, 120]), crab(72, 120, line), crab(40, 120, line)] },
      queue: { view: 'top-down', pass, actors: [hero([120, 120]), crab(40, 120, turn), crab(168, 120, turn)] },
      floor: { view: 'side', pass: [...pass.slice(0, 8), '#'.repeat(48)], actors: [hero([120, 128]), crab(40, 128, line)] },
      direct: { view: 'quarter', pass, actors: [hero([384, 192]), ...crowd(independent)] },
      line: { view: 'quarter', pass, actors: [hero([384, 192]), ...crowd({ ...line, ...independent })] },
      water: { view: 'top-down', pass: pass.map((row, y) => y >= 6 && y <= 8 ? row.slice(0, 5) + '!' + row.slice(6) : row),
        actors: [hero([152, 120]), crab(40, 120, line)], more: { hazard: { hero: 1, enemy: 'fall' } } },
      both: { view: 'quarter', pass, actors: [hero([384, 192]), ...crowd({ ...line, ...turn })] }
    }
  }, 'pursuit.gd', 'PURSUIT_OK')
  console.log(output.split('\n').filter(row => row.startsWith('TIMING')).join('\n'))
})
