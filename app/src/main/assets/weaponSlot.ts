const weaponPattern = /(^|[_.-])(weapon|sword|blade|dagger|axe|spear|staff|bow|club|hammer|mace|gun|rifle|shield)([_.-]|$)/i

export function isWeaponSlot(value: unknown): value is { name: string; part: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const slot = value as Record<string, unknown>
  return typeof slot.name === 'string' && typeof slot.part === 'string' && !!slot.part && !slot.fx &&
    [slot.name, slot.bone, slot.part].some((name) => typeof name === 'string' && weaponPattern.test(name))
}
