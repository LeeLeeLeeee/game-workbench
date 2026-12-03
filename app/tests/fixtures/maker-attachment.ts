import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { registerMake } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import type { CameraView } from '../../src/shared/maker/kinds'
import type { SpecStart } from '../../src/shared/maker/spec'
import { newStatus } from '../unit/fixtures/maker/v3'
import { emptyAseprite } from './aseprite'

export const attachmentTime = '2026-12-04T10:00:00.000Z'

function requireOk(result: { ok: boolean }) {
  if (!result.ok) throw new Error(JSON.stringify(result))
}

function registerFixture(game: string, char: string, title: string, draft: SpecStart, view: CameraView) {
  const store = createMakeStore(game)
  const maker = join(game, 'art/make', char)
  const destination = join(game, 'assets/characters', char)
  const load = (file: string) => readFileSync(join(maker, file))
  const save = (file: string, data: unknown) => writeFileSync(join(maker, file), JSON.stringify(data))
  requireOk(saveGameMake(store, view, 32))
  requireOk(createAsset(store, char, draft, attachmentTime, draft.kind === 'item' ? {} : { parts: false }))
  requireOk(saveCriteria(store, char, { description: 'A keeper.', palette: { file: null, colors: ['#221e31', '#e8cb87'] } }))
  requireOk(sendToAgent(store, char, attachmentTime))
  save('_display.json', { name: title })
  mkdirSync(join(maker, '04-touch'))
  const image = new PNG({ width: 16, height: 16 })
  const paint = (x: number, y: number) => image.data.set([34, 30, 49, 255], 4 * (y * image.width + x))
  const isItem = draft.kind === 'item'
  if (isItem) {
    for (let x = 3; x < 12; x++) paint(x, 8)
  } else {
    for (let y = 2; y < 14; y++) for (let x = 4; x < 12; x++) paint(x, y)
  }
  const png = PNG.sync.write(image)
  writeFileSync(join(maker, '04-touch/base.png'), png)
  writeFileSync(join(maker, '04-touch/base.aseprite'), emptyAseprite())
  const outputs: Record<string, string[]> = { '04-touch': ['04-touch/base.png', '04-touch/base.aseprite'] }
  if (isItem) {
    writeFileSync(join(maker, char + '.png'), png)
    writeFileSync(join(maker, char + '.aseprite'), emptyAseprite())
    save('item.json', { size: 16, grip: draft.item.held ? [3, 8] : null })
    outputs['05-item'] = [char + '.png', char + '.aseprite', 'item.json']
  }
  const status = newStatus('04-touch')
  const done = { ...status.steps['04-touch']!, state: 'done' as const }
  const manifest = store.readManifest(char)!
  const previousStatus = {
    ...status, char, manifestSha256: sha256(load('requests/manifest.json')),
    steps: Object.fromEntries(manifest.steps.map(({ id }) => [id, {
      ...done,
      outputs: (outputs[id] ?? []).map(file => ({ file, label: file })),
      original: 'preserve untouched step metadata'
    }]))
  }
  save('status.json', previousStatus)
  requireOk(registerMake(game, char))
  return { game, store, char, maker, destination, load, save, manifest, previousStatus }
}

export function makeRegisteredCharacter(game: string, view: CameraView = 'top-down') {
  return registerFixture(game, 'direction_actor', '숲의 기사', { kind: 'template', template: 'human' }, view)
}

export function makeRegisteredItem(game: string, held = true) {
  return registerFixture(game, 'attachment_sword', '연습용 검', { kind: 'item', item: { size: 16, held } }, 'top-down')
}

export function addAttachmentWalk(destination: string) {
  const layoutPath = join(destination, 'asset.json')
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
  layout.motions.walk = { frameWidth: 16, frameHeight: 16, frameCount: 2 }
  writeFileSync(layoutPath, JSON.stringify(layout))
  const walk = PNG.sync.write(new PNG({ width: 32, height: 16 }))
  writeFileSync(join(destination, 'walk.png'), walk)
  return walk
}

export function finishAttachedStage(maker: string, step: '07-directions' | '06-poses', inputs: string[], outputs: string[]) {
  const status = JSON.parse(readFileSync(join(maker, 'status.json'), 'utf8'))
  status.steps[step] = {
    ...status.steps[step], state: 'done',
    inputs: Object.fromEntries([...inputs, ...outputs].map(file => [file, sha256(readFileSync(join(maker, file)))])),
    outputs: outputs.map(file => ({ file, label: file }))
  }
  writeFileSync(join(maker, 'status.json'), JSON.stringify(status))
}

export function finishAttachedDirections(maker: string) {
  const outputs = ['n', 's'].flatMap(direction => ['png', 'aseprite'].map(extension => {
    const file = '07-directions/' + direction + '.' + extension
    writeFileSync(join(maker, file), readFileSync(join(maker, '04-touch/base.' + extension)))
    return file
  }))
  finishAttachedStage(maker, '07-directions', ['04-touch/base.png', '04-touch/base.aseprite'], outputs)
}
