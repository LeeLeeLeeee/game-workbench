import { describe, expect, it } from 'vitest'
import { drawnBox, hiddenCells, partColour, partOrder, partRing, partTransformAttr, partTransforms, readPartChecks, readPartRig, rotatePoint, topLayer, type ReviewPart } from '../../src/renderer/assets/maker/progress/partReview'

const rig = {
  canvas: [20, 20], symbols: { '.': null, s: '#785028', m: '#505a6e' },
  bones: [
    { name: 'root', parent: null, pivot: [8, 10] },
    { name: 'band', parent: 'root', pivot: [10, 10] },
    { name: 'elbow', parent: 'band', pivot: [10, 10] },
    { name: 'wrist', parent: 'elbow', pivot: [15, 10] }
  ],
  slots: [{ part: 'weapon', bone: 'wrist' }, { part: 'body', bone: 'root', bones: ['root', 'band'] }, { part: 'arm', bone: 'elbow' }]
}

describe('part picture geometry and colours', () => {
  it('rotates points about the joint counter-clockwise in picture coordinates', () => {
    expect(rotatePoint([11, 10], [10, 10], 90)).toEqual([10, 9])
    expect(rotatePoint([11, 10], [10, 10], -90)).toEqual([10, 11])
    expect(rotatePoint([7, 4], [7, 4], 15)).toEqual([7, 4])
    const moved = rotatePoint([17, 12], [10, 10], 15)
    const rest = rotatePoint(moved, [10, 10], -15)
    expect(rest[0]).toBeCloseTo(17)
    expect(rest[1]).toBeCloseTo(12)
    expect(Math.hypot(moved[0] - 10, moved[1] - 10)).toBeCloseTo(Math.hypot(7, 2))
  })

  it('preserves back-to-front slots, omitting hidden and repeated attachments', () => {
    expect(partOrder([{ part: 'weapon' }, { part: null }, { part: 'body' }, { part: 'weapon' }, { part: 'arm' }])).toEqual(['weapon', 'body', 'arm'])
    const read = readPartRig(rig, [1, 1])
    expect(read?.parts).toEqual([
      { name: 'weapon', bone: 'wrist', pivot: [15, 10], parent: 'arm' },
      { name: 'body', bone: 'root', pivot: [8, 10], parent: null },
      { name: 'arm', bone: 'elbow', pivot: [10, 10], parent: 'body' }
    ])
  })

  it('makes child pivots follow their parent even when drawn behind it', () => {
    const parts = readPartRig(rig, [1, 1])!.parts
    const poses = partTransforms(parts, 90)
    expect(poses.get('body')).toEqual({ pivot: [8, 10], degrees: 0 })
    expect(poses.get('arm')).toEqual({ pivot: [10, 10], degrees: 90 })
    expect(poses.get('weapon')?.pivot[0]).toBeCloseTo(10)
    expect(poses.get('weapon')?.pivot[1]).toBeCloseTo(5)
    expect(poses.get('weapon')?.degrees).toBe(180)
    for (const p of parts) expect(partTransforms(parts, 0).get(p.name)).toEqual({ pivot: p.pivot, degrees: 0 })
  })

  it('keeps unattached roots still and stops on malformed cycles', () => {
    const parts: ReviewPart[] = [
      { name: 'a', bone: 'a', parent: 'b', pivot: [1, 2] },
      { name: 'b', bone: 'b', parent: 'a', pivot: [3, 4] },
      { name: 'loose', bone: 'loose', parent: null, pivot: [6, 7] }
    ]
    expect(partTransforms(parts, 15).size).toBe(3)
    expect(partTransforms(parts, 15).get('loose')).toEqual({ pivot: [6, 7], degrees: 0 })
  })

  it('maps SVG pixel centres to the same signed rotation and parent translation as rotatePoint', () => {
    expect(partTransformAttr([10, 10], { pivot: [10, 10], degrees: 90 })).toBe('translate(10.5 10.5) rotate(-90) translate(-10.5 -10.5)')
    for (const degrees of [-15, 15, 90]) {
      const rest: [number, number] = [10, 10], pivot: [number, number] = [12, 7]
      const [tx, ty, angle, dx, dy] = partTransformAttr(rest, { pivot, degrees }).match(/-?\d+(?:\.\d+)?/g)!.map(Number)
      const x = 17.5 + dx, y = 12.5 + dy, r = angle * Math.PI / 180
      const expected = rotatePoint([17, 12], rest, degrees)
      expect(tx + x * Math.cos(r) - y * Math.sin(r)).toBeCloseTo(expected[0] + pivot[0] - rest[0] + 0.5)
      expect(ty + x * Math.sin(r) + y * Math.cos(r)).toBeCloseTo(expected[1] + pivot[1] - rest[1] + 0.5)
    }
  })

  it('assigns stable colours with lightness bands and at least 32 RGB units between 24 parts', () => {
    const colours = Array.from({ length: 24 }, (_, i) => partColour(i))
    expect(new Set(colours).size).toBe(24)
    expect(colours[0]).toBe('hsl(12 78% 64%)')
    expect(colours).toEqual(Array.from({ length: 24 }, (_, i) => partColour(i)))
    const rgb = colours.map((colour) => {
      const [hue, saturation, lightness] = colour.match(/\d+/g)!.map(Number)
      const h = hue / 60, l = lightness / 100, c = (1 - Math.abs(2 * l - 1)) * saturation / 100
      const x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2
      const channels = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x]
      return channels.map((v) => (v + m) * 255)
    })
    for (let i = 0; i < rgb.length; i++) for (let j = 0; j < i; j++) {
      expect(Math.hypot(...rgb[i].map((v, c) => v - rgb[j][c]))).toBeGreaterThanOrEqual(32)
    }
  })
})

describe('old or missing part review files', () => {
  it('uses a legacy canvas fallback and ignores invalid symbol colours', () => {
    expect(readPartRig({ ...rig, canvas: undefined, symbols: { '.': null, a: '#123456', b: 'url(bad)' } }, [84, 72])).toMatchObject({ canvas: [84, 72], symbols: { '.': null, a: '#123456' } })
    for (const value of [null, {}, { ...rig, canvas: [0, 20] }, { ...rig, slots: [{ part: '../arm', bone: 'elbow' }] }, { ...rig, bones: [{ name: 'root', parent: null, pivot: [NaN, 1] }] }]) expect(readPartRig(value, [20, 20])).toBeNull()
  })

  it('reads checked joints and suggestions, rejecting paths, unknown parts and out-of-bounds cells', () => {
    const parsed = readPartRig(rig, [20, 20])!
    const joint = { joint: 'elbow', part: 'arm', parent: 'body', pivot: [10, 10], ok: false, gap: 2, detached: 3 }
    const suspect = { part: 'arm', suggestedPart: 'weapon', material: 'steel', cells: [[10, 9], [10, 10]] }
    expect(readPartChecks([{ id: 'joints', joints: [joint] }, { id: 'misassigned', suspects: [suspect] }], parsed)).toEqual({ joints: [{ ...joint, severity: 'fail', poses: [] }], suspects: [suspect], hasJointCheck: true, hasSuspectCheck: true, angle: 15 })
    expect(readPartChecks([{ id: 'joints', joints: [{ ...joint, joint: '../elbow' }, { ...joint, gap: NaN }, { ...joint, parent: 'absent' }] },
      { id: 'misassigned', suspects: [{ ...suspect, cells: [[20, 1]] }, { ...suspect, cells: [[1.5, 1]] }, { ...suspect, suggestedPart: 'absent' }] }], parsed)).toEqual({ joints: [], suspects: [], hasJointCheck: true, hasSuspectCheck: true, angle: 15 })
    for (const value of [null, {}, [{ id: 'joints', ok: true, detail: 'old check' }]]) expect(readPartChecks(value, parsed)).toEqual({ joints: [], suspects: [], hasJointCheck: false, hasSuspectCheck: false, angle: 15 })
  })

  it('distinguishes absent from checked-empty results and reads warning poses and the configured angle', () => {
    const parsed = readPartRig(rig, [20, 20])!
    expect(readPartChecks([{ id: 'joints', joints: [] }, { id: 'misassigned', suspects: [] }], parsed)).toMatchObject({ hasJointCheck: true, hasSuspectCheck: true })
    const pose = { angle: -12, gap: 2, detached: 0 }
    const joint = { joint: 'elbow', part: 'arm', parent: 'body', pivot: [10, 10], ok: true, severity: 'warning', gap: 2, detached: 0, poses: [pose, { ...pose, gap: -1 }] }
    const read = readPartChecks([{ id: 'joints', angle: 12, joints: [joint] }], parsed)
    expect(read.angle).toBe(12)
    expect(read.joints).toEqual([{ ...joint, poses: [pose] }])
    for (const angle of [0, -15, NaN, 181, '12']) expect(readPartChecks([{ id: 'joints', angle }], parsed).angle).toBe(15)
  })
})

describe('lighting one part on the whole picture', () => {
  // 4×3 masks, row-major: the body fills the middle row, the arm covers the body's right end and the cell below it.
  const body = Uint8Array.from([0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0])
  const arm = Uint8Array.from([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0])

  it('outlines a part with the cells around it, diagonals included', () => {
    expect([...partRing(Uint8Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0]), 3, 3)]).toEqual([1, 1, 1, 1, 0, 1, 1, 1, 1])
    expect([...partRing(body, 4, 3)]).toEqual([1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1])
  })

  it('marks as hidden fill only the cells a later part covers', () => {
    const [behind, front] = hiddenCells([body, arm])
    expect([...behind]).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0])
    expect([...front]).toEqual(new Array(12).fill(0))
    expect(hiddenCells([])).toEqual([])
  })

  it('picks the front-most part under the pointer', () => {
    expect(topLayer([body, arm], 6)).toBe(1)
    expect(topLayer([body, arm], 4)).toBe(0)
    expect(topLayer([body, arm], 0)).toBe(-1)
  })
})

describe('drawnBox', () => {
  it('frames the drawn cells of every part with a margin kept on the canvas', () => {
    const w = 10
    const h = 6
    const body = new Uint8Array(w * h)
    const arm = new Uint8Array(w * h)
    body[2 * w + 4] = 1
    arm[3 * w + 7] = 1
    expect(drawnBox([body, arm], w, h, 0)).toEqual([4, 2, 8, 4])
    expect(drawnBox([body, arm], w, h, 1)).toEqual([3, 1, 9, 5])
    expect(drawnBox([body, arm], w, h, 5)).toEqual([0, 0, 10, 6])
    expect(drawnBox([new Uint8Array(w * h)], w, h, 2)).toBeNull()
  })
})
