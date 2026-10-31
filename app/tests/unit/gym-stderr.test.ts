import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRunError, readRunStderr, tailLines } from '../../src/main/gym/stderr'

const lines = (name: string) => readFileSync(join(__dirname, 'fixtures', 'gym', name), 'utf8').split('\n')

describe('findRunError', () => {
  it('joins the res:// location from the at: line with the message', () => {
    expect(findRunError(lines('stderr-script-error.txt'))?.line).toBe("res://actors/hero.gd:42 · Invalid get index 'velocity' (on base: 'Nil')")
  })

  it('keeps a message that already names the res:// file', () => {
    expect(findRunError(lines('stderr-load-error.txt'))?.line).toBe('Failed to load script "res://gym/coyote_time.gd" with error "Parse error"')
  })

  it('ignores engine errors and warnings that do not reference res://', () => {
    expect(findRunError(lines('stderr-engine-only.txt'))).toBeNull()
  })

  it('ignores errors that came after the result was written', () => {
    const l = lines('stderr-script-error.txt')
    expect(findRunError(l, 2)).toBeNull()
    expect(findRunError(l, 3)).not.toBeNull()
  })
})

describe('readRunStderr', () => {
  it('drops the add-on markers, cuts at `gym: result` and keeps the error frame', () => {
    const err = lines('stderr-script-error.txt')
    const out = readRunStderr(['gym: frame 0', 'gym: frame 1', ...err, 'gym: frame 2', 'gym: result', ...err])
    expect(out.lines).toEqual([...err, ...err])
    expect(out.error).toEqual({ line: "res://actors/hero.gd:42 · Invalid get index 'velocity' (on base: 'Nil')", frame: 1 })
    expect(out.lastFrame).toBe(2)
    expect(readRunStderr(['gym: frame 0', 'gym: result', ...err]).error).toBeNull()
  })
})

describe('tailLines', () => {
  it('keeps the last 20 lines without trailing blanks', () => {
    const many = Array.from({ length: 30 }, (_, i) => `line ${i}  `).concat(['', ''])
    const tail = tailLines(many)
    expect(tail).toHaveLength(20)
    expect(tail[0]).toBe('line 10')
    expect(tail[19]).toBe('line 29')
  })
})
