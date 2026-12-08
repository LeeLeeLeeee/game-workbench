export const aixelUuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
export const aixelAssetName = (id: string) => `aixel_${BigInt(`0x${id.replaceAll('-', '')}`).toString(32).padStart(26, '0')}`
export const aixelEffectName = (id: string) => aixelAssetName(id).replace('_', '-')
export const aixelMakerRoot = '.workbench/aixel-imports'
export const aixelMaker = (id: string) => `${aixelMakerRoot}/${id}`
export function aixelMakerAsset(maker: string) {
  const id = maker.slice(aixelMakerRoot.length + 1)
  return maker.startsWith(aixelMakerRoot + '/') && aixelUuid(id) ? id : undefined
}
