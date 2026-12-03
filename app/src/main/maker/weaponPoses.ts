import { mkdirSync } from 'node:fs'
import { PNG } from 'pngjs'
import { weaponPoseReferences } from '../../shared/maker/weaponPoses'
import { registrationBytes, registrationJson, registrationPath } from '../assets/registrationOutput'
import { writeBytesAtomic } from './store'
import { isRecord } from '../workbench'

export function writeWeaponPoseReferences(game: string, char: string, size: number) {
  const root = `art/make/${char}`
  const metadata = registrationJson(game, root + '/item.json')
  const grip: unknown = isRecord(metadata) ? metadata.grip : null
  const bytes = registrationBytes(game, root + '/04-touch/base.png')
  if (!bytes || !Array.isArray(grip) || grip.length !== 2 || !grip.every(n => Number.isInteger(n) && n >= 0 && n < size)) {
    throw new Error('확정할 아이콘과 잡는 점을 읽을 수 없습니다.')
  }
  const icon = PNG.sync.read(bytes)
  if (icon.width !== size || icon.height !== size) throw new Error('아이콘 크기가 요청과 다릅니다.')
  const references = weaponPoseReferences(size, icon.data, [grip[0], grip[1]])
  const sheet = new PNG({ width: size * references.length, height: size })
  const folder = root + '/06-poses'
  mkdirSync(registrationPath(game, folder).path, { recursive: true })
  for (const [cell, { pose, start, end }] of references.entries()) {
    const image = new PNG({ width: size, height: size })
    const dot = (x: number, y: number, rgb: readonly number[]) => image.data.set([...rgb, 255], (Math.round(y) * size + Math.round(x)) * 4)
    const count = size * 2
    for (let i = 0; i <= count; i++) {
      dot(start[0] + (end[0] - start[0]) * i / count, start[1] + (end[1] - start[1]) * i / count, [86, 136, 231])
    }
    dot(...start, [246, 62, 118])
    dot(...end, [245, 184, 68])
    PNG.bitblt(image, sheet, 0, 0, size, size, cell * size, 0)
    writeBytesAtomic(registrationPath(game, `${folder}/ref-${pose}.png`).path, PNG.sync.write(image))
  }
  writeBytesAtomic(registrationPath(game, folder + '/poses-ref.png').path, PNG.sync.write(sheet))
}
