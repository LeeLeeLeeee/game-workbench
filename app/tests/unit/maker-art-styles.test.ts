import { describe, expect, it } from 'vitest'
import { ART_STYLE_AXES, ART_STYLE_AXIS_IDS, ART_STYLES, artStylePrompt, resolveArtStyle } from '../../src/shared/maker/artStyles'

describe('style resolution', () => {
  it.each(ART_STYLES)('$id compiles each preset trait once without conflicting instructions or mutating the preset', (preset) => {
    const before = JSON.stringify(preset)
    const resolved = resolveArtStyle(preset.id)!
    expect(resolved.traits).toEqual(preset.traits)
    const prompt = artStylePrompt(preset.id)!
    for (const axis of ART_STYLE_AXIS_IDS) {
      const selected = ART_STYLE_AXES[axis].options.find((option) => option.id === resolved.traits[axis])!
      expect(prompt.split(selected.prompt)).toHaveLength(2)
      for (const other of ART_STYLE_AXES[axis].options.filter((option) => option.id !== selected.id)) {
        expect(prompt).not.toContain(other.prompt)
      }
    }
    expect(JSON.stringify(preset)).toBe(before)
  })

  it('reads old IDs without changing body proportions or adding equipment', () => {
    expect(resolveArtStyle('cute-sd')?.preset.id).toBe('rounded-cartoon')
    expect(resolveArtStyle('toon')?.traits.shape).toBe('round')
    expect(resolveArtStyle('dark-fantasy')?.traits).toMatchObject({ shape: 'angular', surface: 'worn', mood: 'somber' })
    expect(artStylePrompt('cute-sd')).toContain('the specified skeleton proportions, pose, logical grid, palette, lighting and outline take priority')
    for (const preset of ART_STYLES) {
      const prompt = artStylePrompt(preset.id)!
      expect(prompt).toContain("Preserve the subject's identity, outfit, equipment and required details")
    }
  })

  it('omits every style instruction when no style is selected', () => {
    expect(resolveArtStyle(null)).toBeNull()
    expect(artStylePrompt(undefined)).toBeNull()
  })
})
