import { describe, expect, it } from 'vitest'
import { containPanel, fitPanel, resizePanel } from '../../src/renderer/ui/FloatingPanel'

const view = { width: 1440, height: 960 }
const min = { width: 300, height: 180 }

describe('fitPanel', () => {
  it('keeps a panel inside the window as it is', () => {
    expect(fitPanel({ x: 100, y: 80, width: 500, height: 400 }, view, min)).toEqual({ x: 100, y: 80, width: 500, height: 400 })
  })
  it('keeps the title bar reachable when dragged past an edge', () => {
    expect(fitPanel({ x: 2000, y: -50, width: 500, height: 400 }, view, min)).toMatchObject({ x: 1360, y: 0 })
    expect(fitPanel({ x: -900, y: 2000, width: 500, height: 400 }, view, min)).toMatchObject({ x: -420, y: 920 })
  })
  it('shrinks a remembered size to a smaller window but not below the minimum', () => {
    expect(fitPanel({ x: 0, y: 0, width: 3000, height: 3000 }, view, min)).toMatchObject({ width: 1424, height: 944 })
    expect(fitPanel({ x: 0, y: 0, width: 10, height: 10 }, view, min)).toMatchObject({ width: 300, height: 180 })
  })
})

describe('containPanel', () => {
  it('brings a panel left at the right edge of a wide window fully back into a narrower one', () => {
    expect(containPanel({ x: 540, y: 64, width: 880, height: 640 }, { width: 1100, height: 720 }, min)).toEqual({ x: 212, y: 64, width: 880, height: 640 })
  })
  it('pins a panel wider than the window to the left edge', () => {
    expect(containPanel({ x: 500, y: 10, width: 1500, height: 600 }, { width: 1100, height: 720 }, min)).toMatchObject({ x: 8, width: 1084 })
  })
})

describe('resizePanel', () => {
  const from = { x: 100, y: 80, width: 500, height: 400 }
  it('grows both ways from a corner, keeping the opposite corner in place', () => {
    expect(resizePanel(from, 'se', 40, 30, view, min)).toEqual({ x: 100, y: 80, width: 540, height: 430 })
    expect(resizePanel(from, 'nw', -40, -30, view, min)).toEqual({ x: 60, y: 50, width: 540, height: 430 })
    expect(resizePanel(from, 'ne', 40, -30, view, min)).toEqual({ x: 100, y: 50, width: 540, height: 430 })
    expect(resizePanel(from, 'sw', -40, 30, view, min)).toEqual({ x: 60, y: 80, width: 540, height: 430 })
  })
  it('moves only one side from an edge', () => {
    expect(resizePanel(from, 'n', 99, -20, view, min)).toEqual({ x: 100, y: 60, width: 500, height: 420 })
    expect(resizePanel(from, 'e', 20, 99, view, min)).toEqual({ x: 100, y: 80, width: 520, height: 400 })
  })
  it('stops at the minimum and at the top of the window', () => {
    expect(resizePanel(from, 'n', 0, 1000, view, min)).toEqual({ x: 100, y: 300, width: 500, height: 180 })
    expect(resizePanel(from, 'n', 0, -500, view, min)).toEqual({ x: 100, y: 0, width: 500, height: 480 })
    expect(resizePanel(from, 'nw', 1000, 0, view, min)).toMatchObject({ x: 300, width: 300 })
  })
})
