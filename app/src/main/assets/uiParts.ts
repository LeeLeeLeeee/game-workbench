import { PNG } from 'pngjs'
import { partPicture, readUiParts, uiFiles, type UiParts, type UiSlice } from '../../shared/screenUi'

const middleLeft = ([left, top, right, bottom]: UiSlice, [width, height]: [number, number]): boolean =>
  left + right < width && top + bottom < height

/** A UI set's parts with every picture read and measured. Throws a sentence that says which picture is wrong. */
export function readUiSet(layout: Buffer, read: (file: string) => Buffer): { parts: UiParts; pictures: Map<string, Buffer> } {
  const parts = readUiParts(JSON.parse(layout.toString('utf8')))
  if (!parts) throw new Error('asset.json의 UI 부분을 확인하세요.')
  const pictures = new Map<string, Buffer>()
  const sizes = new Map<string, [number, number]>()
  for (const file of uiFiles(parts)) {
    const bytes = read(file)
    try {
      const { width, height } = PNG.sync.read(bytes)
      sizes.set(file, [width, height])
    } catch { throw new Error(`UI 그림을 PNG로 읽을 수 없습니다. ${file}`) }
    pictures.set(file, bytes)
  }
  const pictureParts = [parts.window, parts.dialog, parts.bar?.frame, parts.bar?.fill,
    ...parts.button ? (['normal', 'hover', 'pressed'] as const).map((state) => partPicture(parts, 'button', state)) : []]
  for (const picture of pictureParts) {
    if (picture && !middleLeft(picture.slice, sizes.get(picture.file)!)) throw new Error(`늘어나지 않는 모서리가 그림보다 큽니다. ${picture.file}`)
  }
  if (parts.bar && !middleLeft(parts.bar.inset, sizes.get(parts.bar.frame.file)!)) throw new Error('막대의 채움 자리가 틀보다 큽니다.')
  if (parts.button) {
    const [normal, ...others] = [parts.button.normal, parts.button.hover, parts.button.pressed].map(({ file }) => String(sizes.get(file)))
    if (others.some((size) => size !== normal)) throw new Error('단추 세 그림의 크기가 같아야 합니다.')
  }
  return { parts, pictures }
}
