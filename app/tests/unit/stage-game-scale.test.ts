import { expect, it, vi } from 'vitest'
import { layoutStage, shapeAtScale } from '../../src/renderer/gym/effects'
import { sprite, spriteSize, type ActorSprite } from '../../src/renderer/gym/effectsDraw'

// W56c: the skill preview draws each character at its game scale (asset.json gameScale), as rooms and the game do;
// boxes, effects and distances stay in world pixels. Guide data: 모험가 72×72 at 0.889, 들쥐 176×72 at 0.444.
const ADVENTURER = 8 / 9
const RAT = 4 / 9

function recorder() {
  const calls: { op: string; args: number[] }[] = []
  const ctx = {
    globalAlpha: 1,
    save: vi.fn(), restore: vi.fn(),
    translate: (...args: number[]) => calls.push({ op: 'translate', args }),
    scale: (...args: number[]) => calls.push({ op: 'scale', args }),
    drawImage: (_image: unknown, ...args: number[]) => calls.push({ op: 'drawImage', args })
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}

/** Where a draw lands: the 0,0 corner and size after translate and scale (no rotation in sprite()). */
function landed(calls: { op: string; args: number[] }[]) {
  let x = 0, y = 0, sx = 1, sy = 1
  for (const { op, args } of calls) {
    if (op === 'translate') { x += args[0] * sx; y += args[1] * sy }
    if (op === 'scale') { sx *= args[0]; sy *= args[1] }
    if (op === 'drawImage') {
      const [, , , , dx, dy, dw, dh] = args
      const x0 = x + dx * sx, x1 = x + (dx + dw) * sx
      return { left: Math.min(x0, x1), top: y + dy * sy, width: Math.abs(x1 - x0), height: dh * sy }
    }
  }
  return null
}

const rat = { bitmap: {} as ImageBitmap, frameWidth: 176, frameHeight: 72, scale: RAT } satisfies ActorSprite

it('draws a frame at its game scale from the given top-left, facing either way', () => {
  for (const flip of [false, true]) {
    const { ctx, calls } = recorder()
    sprite(ctx, rat, 0, 10, 20, flip, 0)
    const at = landed(calls)!
    expect(at.left).toBeCloseTo(10)
    expect(at.top).toBeCloseTo(20)
    expect(at.width).toBeCloseTo(176 * RAT)
    expect(at.height).toBeCloseTo(72 * RAT)
  }
  expect(spriteSize(rat)).toEqual({ width: 176 * RAT, height: 72 * RAT })
})

it('lays the rat out half the adventurer\'s height on one whole floor line', () => {
  const lay = layoutStage(
    shapeAtScale({ width: 72, height: 72, box: { x0: 14, y0: 7, x1: 60, y1: 71 }, facesLeft: false }, ADVENTURER),
    shapeAtScale({ width: 176, height: 72, box: { x0: 3, y0: 7, x1: 174, y1: 71 }, facesLeft: false }, RAT))
  expect(lay.target.height / lay.attacker.height).toBeCloseTo(0.5)
  expect(lay.attacker.y + lay.attacker.height).toBeCloseTo(lay.floor)
  expect(lay.target.y + lay.target.height).toBeCloseTo(lay.floor)
  expect(Number.isInteger(lay.floor) && Number.isInteger(lay.width)).toBe(true)
})
