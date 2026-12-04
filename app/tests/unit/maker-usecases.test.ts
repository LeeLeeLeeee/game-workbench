// Use cases on an in-memory MakeStore (architecture §6-2): which files each button writes, and that the app never
// writes status.json.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  changeSkeleton,
  confirmGate,
  createAsset,
  createCharacter,
  DIAGNOSIS_MAX,
  getGameMake,
  getMake,
  makeThumb,
  listPoses,
  listPresets,
  pickCandidate,
  requestRedo,
  requestFix,
  saveCriteria,
  saveGameMake,
  saveOptions,
  savePose,
  savePreset,
  saveSkeleton,
  sendToAgent,
  type MakeStore
} from '../../src/main/maker/usecases'
import {
  emptyDecisions,
  parseStatus,
  type CharacterSpecFile,
  type CheckIssue,
  type Criteria,
  type DecisionsFile,
  type ManifestFile,
  type PoseFile,
  type PresetFile,
  type SkeletonFile,
  type SpecFile,
  type StatusFile
} from '../../src/shared/maker/files'
import type { GameMakeFile } from '../../src/shared/maker/kinds'
import { scaleHeight, type Bone, type Skeleton } from '../../src/shared/maker/skeleton3d'
import type { Vec3 } from '../../src/shared/maker/vec3'
import type { MakerActionResult } from '../../src/shared/types'
import { newManifest, newStatus } from './fixtures/maker/v3'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const CHAR = 'goblin_sword'
const SENT_AT = '2026-11-03T05:10:00.000Z'
const AT = '2026-11-03T08:00:00.000Z'

const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')) as T
const text = (spec: SpecFile): string => `${JSON.stringify(spec, null, 2)}\n`

interface Memory {
  store: MakeStore
  /** Every write as `<char>/<file>` (or `_presets/<name>.json`), in order. */
  writes: string[]
  specs: Map<string, SpecFile>
  statuses: Map<string, StatusFile>
  decisions: Map<string, DecisionsFile>
  files: Map<string, string>
  /** A read that throws, e.g. `status.json` → an unreadable status; a palette file here cannot be read. */
  broken: Set<string>
  /** The game's registered assets with a confirmed picture: name → data URL. */
  registered: Map<string, string>
}

function memoryStore(): Memory {
  const m: Omit<Memory, 'store'> = {
    writes: [],
    specs: new Map(),
    statuses: new Map(),
    decisions: new Map(),
    files: new Map(),
    broken: new Set(),
    registered: new Map()
  }
  const manifests = new Map<string, ManifestFile>()
  const presets = new Map<string, PresetFile>()
  const poses = new Map<string, PoseFile>()
  let game: GameMakeFile | null = null
  const wrote = (char: string, file: string) => m.writes.push(`${char}/${file}`)
  const check = (name: string) => {
    if (m.broken.has(name)) throw new Error(`${name}: 이 앱보다 새 형식입니다. 앱을 새로 받습니다.`)
  }
  const doodleFiles = new Map<string, Buffer>()
  const store: MakeStore = {
    readRoomDoodleFile: (char, file) => {
      const bytes = doodleFiles.get(`${char}/${file}`)
      if (!bytes) throw new Error('Missing file')
      return bytes
    },
    writeRoomDoodleFile: (char, file, bytes) => { doodleFiles.set(`${char}/${file}`, bytes) },
    nextRoomDoodleRevision: (char) => [...doodleFiles.keys()].filter((key) => key.startsWith(`${char}/.room-doodle/`)).length + 1,
    listChars: () => [...m.specs.keys()].sort(),
    readSpec: (char) => m.specs.get(char) ?? null,
    writeSpec: (char, spec) => {
      wrote(char, 'spec.json')
      m.specs.set(char, spec)
    },
    specSha256: (char) => createHash('sha256').update(text(m.specs.get(char)!)).digest('hex'),
    writeSketch: (char, sha256) => wrote(char, `.sketch/${sha256}.png`),
    readSketch: () => null,
    writeSkeleton: (char, skeleton, _ref, scale) => {
      wrote(char, 'skeleton.json')
      wrote(char, 'skeleton-ref.png')
      m.files.set(`${char}/skeleton.json`, JSON.stringify(skeleton))
      m.files.set(`${char}/scale`, String(scale))
    },
    readManifest: (char) => manifests.get(char) ?? null,
    writeRequests: (char, manifest, markdown, sketch) => {
      for (const [file, md] of Object.entries(markdown)) {
        wrote(char, file)
        m.files.set(`${char}/${file}`, md)
      }
      if (sketch) wrote(char, 'sketch-ref.png')
      wrote(char, 'requests/manifest.json')
      manifests.set(char, manifest)
    },
    writeSkeletonChange(char, files) {
      store.writeSpec(char, JSON.parse(files.spec.toString('utf8')) as SpecFile)
      store.writeSkeleton(char, files.skeleton, files.reference, files.scale)
      store.writeStyleRef(char, files.styleImage)
      store.writeDirectionRefs(char, files.directions, files.scale)
      store.writeRequests(char, files.manifest, files.markdown, files.sketch)
      store.writeDecisions(char, files.decisions)
    },
    readMaterialTile: () => null,
    writeTileReferences: () => {},
    writeDirectionRefs: (char, refs) => {
      for (const { file } of refs) wrote(char, file)
    },
    readStatus: (char) => {
      check('status.json')
      return m.statuses.get(char) ?? null
    },
    readDecisions: (char) => m.decisions.get(char) ?? emptyDecisions(char),
    writeDecisions: (char, file) => {
      wrote(char, 'decisions.json')
      m.decisions.set(char, file)
    },
    listPresets: () => [...presets.values()].sort((a, b) => a.name.localeCompare(b.name)),
    writePreset: (preset) => {
      m.writes.push(`_presets/${preset.name}.json`)
      presets.set(preset.name, preset)
    },
    readGame: () => game,
    writeGame: (file) => {
      m.writes.push('_game.json')
      game = file
    },
    listPoses: () => [...poses.values()].sort((a, b) => a.name.localeCompare(b.name)),
    writePose: (pose) => {
      m.writes.push(`_presets/poses/${pose.name}.json`)
      poses.set(pose.name, pose)
    },
    readImage: () => null,
    readRegisteredMapMaterial: () => null,
    readJson: (char, file): unknown => JSON.parse(m.files.get(`${char}/${file}`) ?? 'null'),
    readPalette: (file) => (m.broken.has(file) ? { ok: false, message: '파일을 찾을 수 없습니다.' } : { ok: true, colors: ['#000000', '#ffffff'] }),
    listFiles: (char, dir) => [...m.files.keys()]
      .filter((key) => key.startsWith(`${char}/${dir}/`) && !key.slice(`${char}/${dir}/`.length).includes('/'))
      .map((key) => key.slice(char.length + 1))
      .sort(),
    readText: (char, file, max) => {
      const text = file.endsWith('.md') ? m.files.get(`${char}/${file}`) : undefined
      return text === undefined ? null : { text: text.slice(0, max), truncated: text.length > max }
    },
    listStyleRefs: () => [...m.registered.keys()].sort().map((name) => ({ name, title: name, kind: 'character' as const })),
    readStyleRef: (name) => m.registered.get(name) ?? null,
    writeStyleRef: (char, image) => {
      if (image === null) {
        m.files.delete(`${char}/style-ref.png`)
        return
      }
      wrote(char, 'style-ref.png')
      m.files.set(`${char}/style-ref.png`, image)
    }
  }
  return { ...m, store }
}

let mem: Memory

/** The goblin_sword fixture as sent; status / decisions as given. */
function sent(status: string | null, decisions: number): void {
  mem.specs.set(CHAR, fixture('spec.json'))
  expect(sendToAgent(mem.store, CHAR, SENT_AT)).toEqual({ ok: true })
  mem.store.writeRequests(CHAR, fixture('requests/manifest.json'), {})
  const all = fixture<DecisionsFile>('decisions.json')
  mem.decisions.set(CHAR, { ...all, decisions: all.decisions.slice(0, decisions) })
  if (status !== null) mem.statuses.set(CHAR, fixture(`status.${status}.json`))
  mem.writes.length = 0
}

const messages = (r: MakerActionResult): string[] => (r.ok ? [] : r.problems.map((p) => p.message))
function characterSpec(char: string): CharacterSpecFile {
  const spec = mem.specs.get(char)
  if (!spec || !('skeleton' in spec)) throw new Error('character spec')
  return spec
}
const goblinSkeleton = (): Skeleton => fixture<CharacterSpecFile>('spec.json').skeleton
function taller(sk: Skeleton): Skeleton {
  const r = scaleHeight(sk, 60 / 56)
  if (!r.ok) throw new Error('scale')
  return r.value
}

beforeEach(() => {
  mem = memoryStore()
})

describe('createCharacter', () => {
  it('writes spec.json from the template defaults', () => {
    expect(createCharacter(mem.store, 'bat', { kind: 'template', template: 'human' }, AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual(['bat/spec.json'])
    expect(characterSpec('bat').skeleton.from).toEqual({ template: 'human', preset: null })
  })

  it('refuses a taken or bad name', () => {
    createCharacter(mem.store, 'bat', { kind: 'template', template: 'human' }, AT)
    expect(messages(createCharacter(mem.store, 'bat', { kind: 'template', template: 'small' }, AT))).toEqual(['이미 있는 이름입니다.'])
    expect(createCharacter(mem.store, 'Bat', { kind: 'template', template: 'human' }, AT).ok).toBe(false)
    expect(mem.writes).toEqual(['bat/spec.json'])
  })
})

describe('saveSkeleton / saveCriteria', () => {
  it('save before the agent started', () => {
    mem.specs.set(CHAR, fixture('spec.json'))
    expect(saveSkeleton(mem.store, CHAR, taller(goblinSkeleton()))).toEqual({ ok: true })
    expect(characterSpec(CHAR).skeleton).toEqual(taller(goblinSkeleton()))
    expect(saveCriteria(mem.store, CHAR, { ...fixture<CharacterSpecFile>('spec.json').criteria, description: '  짧은 칼 고블린  ' })).toEqual({ ok: true })
    expect(mem.specs.get(CHAR)?.criteria.description).toBe('짧은 칼 고블린')
  })

  it('saves a concept into spec.json and the requests, then clears it without changing the subject', () => {
    const spec = fixture<CharacterSpecFile>('spec.json')
    mem.specs.set(CHAR, spec)
    expect(saveCriteria(mem.store, CHAR, { ...spec.criteria, artStyle: 'toon', artStyleOverrides: { shading: 'simple', mood: 'eerie' } })).toEqual({ ok: true })
    expect(mem.specs.get(CHAR)?.criteria).toEqual({ ...spec.criteria, artStyle: 'toon', artStyleOverrides: { shading: 'simple', mood: 'eerie' } })
    expect(sendToAgent(mem.store, CHAR, AT)).toEqual({ ok: true })
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).toContain('STYLE CONCEPT: Cel-animation pixel art')
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).toContain('Hard-edged cel shading')
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).not.toContain('Few broad light and shadow planes')
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).toContain('A lively, upbeat expression')
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).not.toContain('An eerie, uncanny expression')
    expect(saveCriteria(mem.store, CHAR, { ...spec.criteria, artStyle: null })).toEqual({ ok: true })
    expect(sendToAgent(mem.store, CHAR, AT)).toEqual({ ok: true })
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).not.toContain('STYLE CONCEPT:')
  })

  it('are refused once status.json exists', () => {
    sent('01-pick', 0)
    const spec = fixture<CharacterSpecFile>('spec.json')
    const locked = '에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.'
    expect(messages(saveSkeleton(mem.store, CHAR, taller(spec.skeleton)))).toEqual([locked])
    expect(messages(saveCriteria(mem.store, CHAR, { ...spec.criteria, description: 'x' }))).toEqual([locked])
    expect(mem.writes).toEqual([])
  })

  it('pass a broken skeleton problem through', () => {
    mem.specs.set(CHAR, fixture('spec.json'))
    const sk = goblinSkeleton()
    expect(messages(saveSkeleton(mem.store, CHAR, { ...sk, bones: [...sk.bones, sk.bones[1]] }))).toContain(
      `같은 이름의 뼈가 있습니다: ${sk.bones[1].name}`
    )
    expect(mem.writes).toEqual([])
  })

  it('keep flesh and part joins, and pass a bad join through', () => {
    mem.specs.set(CHAR, fixture('spec.json'))
    const sk = goblinSkeleton()
    const join = (radius: number, partOf: string | null): Skeleton => ({
      ...sk,
      bones: sk.bones.map((b) => (b.name === 'arm_near_up' ? { ...b, radius, partOf } : b))
    })
    expect(saveSkeleton(mem.store, CHAR, join(3, 'arm_near_lo'))).toEqual({ ok: true })
    expect(characterSpec(CHAR).skeleton.bones).toEqual(join(3, 'arm_near_lo').bones)
    mem.writes.length = 0
    expect(messages(saveSkeleton(mem.store, CHAR, join(3, 'arm_near_up')))).toEqual(['arm_near_up은 자기 부위에 붙을 수 없습니다.'])
    expect(messages(saveSkeleton(mem.store, CHAR, join(65, null)))).toEqual(['arm_near_up의 굵기는 0–128px입니다.'])
    expect(mem.writes).toEqual([])
  })

  it('refuse what spec.json could not read back', () => {
    mem.specs.set(CHAR, fixture('spec.json'))
    const sk = goblinSkeleton()
    // A side the renderer's types would not allow, as if sent over IPC.
    const bones = sk.bones.map((b, i) => (i === 0 ? { ...b, side: 'left' as unknown as Bone['side'] } : b))
    expect(messages(saveSkeleton(mem.store, CHAR, { ...sk, bones }))).toEqual(['skeleton 값이 없거나 형식이 틀립니다.'])
    // Parsed before the domain sees it: no engine TypeError.
    expect(messages(saveSkeleton(mem.store, CHAR, { ...sk, bones: null as unknown as Bone[] }))).toEqual(['skeleton 값이 없거나 형식이 틀립니다.'])
    const criteria = { ...fixture<CharacterSpecFile>('spec.json').criteria, light: 'left' as unknown as Criteria['light'] }
    expect(messages(saveCriteria(mem.store, CHAR, criteria))).toEqual(['criteria 값이 없거나 형식이 틀립니다.'])
    const invalidStyle = { ...fixture<CharacterSpecFile>('spec.json').criteria, artStyle: 'watercolor' as unknown as Criteria['artStyle'] }
    expect(messages(saveCriteria(mem.store, CHAR, invalidStyle))).toEqual(['criteria 값이 없거나 형식이 틀립니다.'])
    const invalidTraits = { ...fixture<CharacterSpecFile>('spec.json').criteria, artStyleOverrides: { mood: 'round' } as unknown as Criteria['artStyleOverrides'] }
    expect(messages(saveCriteria(mem.store, CHAR, invalidTraits))).toEqual(['criteria 값이 없거나 형식이 틀립니다.'])
    expect(mem.writes).toEqual([])
  })
})

describe('sendToAgent', () => {
  it('is refused while the spec has no description or palette', () => {
    createCharacter(mem.store, 'bat', { kind: 'template', template: 'human' }, AT)
    mem.writes.length = 0
    expect(messages(sendToAgent(mem.store, 'bat', AT))).toEqual(['캐릭터 설명을 한 줄 이상 적습니다.', '팔레트를 정합니다.'])
    expect(mem.writes).toEqual([])
  })

  it('is refused while the skeleton is not ready for a picture', () => {
    const spec = fixture<CharacterSpecFile>('spec.json')
    const lift = (v: Vec3): Vec3 => [v[0], v[1] + 5, v[2]]
    const bones = spec.skeleton.bones.map((b) => ({ ...b, head: lift(b.head), tail: lift(b.tail) }))
    mem.specs.set(CHAR, { ...spec, skeleton: { ...spec.skeleton, bones } })
    expect(messages(sendToAgent(mem.store, CHAR, AT))).toEqual(['땅에 닿은 발이 없습니다.'])
    expect(mem.writes).toEqual([])
  })

  it('writes only app files, manifest last, matching the fixture requests', () => {
    mem.specs.set(CHAR, fixture('spec.json'))
    expect(sendToAgent(mem.store, CHAR, SENT_AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([
      `${CHAR}/skeleton.json`,
      `${CHAR}/skeleton-ref.png`,
      `${CHAR}/decisions.json`,
      // No 8-direction pictures or markdown: nothing read them.
      ...['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'].map((s) => `${CHAR}/requests/${s}.md`),
      `${CHAR}/requests/manifest.json`
    ])
    expect(mem.store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
    expect(JSON.parse(mem.files.get(`${CHAR}/skeleton.json`)!)).toEqual(fixture('skeleton.json'))
    expect(mem.files.get(`${CHAR}/requests/04-touch.md`)).toContain('픽셀 그림')
    // 84×72 grid → 14×, the frame's scale on the 1536×1024 canvas.
    expect(mem.files.get(`${CHAR}/scale`)).toBe('14')
  })

  it('lists only the pixel picture steps for a character without parts, and copies the style reference', () => {
    const picture = 'data:image/png;base64,AAAA'
    mem.registered.set('old_knight', picture)
    mem.specs.set(CHAR, { ...fixture<CharacterSpecFile>('spec.json'), parts: false, styleRef: 'old_knight' })
    expect(sendToAgent(mem.store, CHAR, SENT_AT)).toEqual({ ok: true })
    expect(mem.store.readManifest(CHAR)?.steps.map((s) => [s.id, s.gate])).toEqual([['01-design', false], ['02-pixel', false], ['03-clean', false], ['04-touch', true]])
    expect(mem.writes).toContain(`${CHAR}/style-ref.png`)
    expect(mem.writes.indexOf(`${CHAR}/style-ref.png`)).toBeLessThan(mem.writes.indexOf(`${CHAR}/requests/manifest.json`))
    expect(mem.files.get(`${CHAR}/style-ref.png`)).toBe(picture)
    expect(mem.files.get(`${CHAR}/requests/01-design.md`)).toContain('STYLE REFERENCE: style-ref.png')
    expect(mem.files.has(`${CHAR}/requests/05-joints.md`)).toBe(false)
  })

  it('is refused while the style reference names no registered asset, and the view says so', () => {
    mem.specs.set(CHAR, { ...fixture<CharacterSpecFile>('spec.json'), styleRef: 'gone' })
    const problem = '그림체 참고로 고른 에셋(gone)의 확정 그림을 이 게임에서 찾을 수 없습니다. 다시 고르거나 비우세요.'
    expect(messages(sendToAgent(mem.store, CHAR, AT))).toEqual([problem])
    expect(mem.writes).toEqual([])
    expect(getMake(mem.store, CHAR, AT)?.sendProblems).toEqual([{ field: 'styleRef', message: problem }])
  })

  it('is refused while 팔레트 파일 names a file it cannot read (the view says so too)', () => {
    const spec = fixture<CharacterSpecFile>('spec.json')
    const file = spec.criteria.palette.file as string
    mem.specs.set(CHAR, spec)
    mem.broken.add(file)
    const problem = `팔레트 파일(${file}): 파일을 찾을 수 없습니다. 경로를 고치거나 비웁니다.`
    expect(messages(sendToAgent(mem.store, CHAR, AT))).toEqual([problem])
    expect(mem.writes).toEqual([])
    expect(getMake(mem.store, CHAR, AT)?.sendProblems.map((p) => p.message)).toEqual([problem])
  })

  it('is refused once the agent started', () => {
    sent('01-pick', 0)
    expect(sendToAgent(mem.store, CHAR, AT).ok).toBe(false)
    expect(mem.writes).toEqual([])
  })
})

describe('request options (부위로 움직일 캐릭터 · 그림체 참고)', () => {
  it('creates a character with the options given, and keeps old behaviour without them', () => {
    mem.registered.set('old_knight', 'data:image/png;base64,AAAA')
    expect(createAsset(mem.store, 'bat', { kind: 'template', template: 'human' }, AT, { parts: false, styleRef: 'old_knight' })).toEqual({ ok: true })
    expect(characterSpec('bat')).toMatchObject({ parts: false, styleRef: 'old_knight' })
    expect(createAsset(mem.store, 'cat', { kind: 'template', template: 'quadruped' }, AT)).toEqual({ ok: true })
    expect('parts' in characterSpec('cat') || 'styleRef' in characterSpec('cat')).toBe(false)
    expect(messages(createAsset(mem.store, 'dog', { kind: 'template', template: 'quadruped' }, AT, { styleRef: 'nobody' }))).toEqual([
      '그림체 참고로 고른 에셋(nobody)의 확정 그림을 이 게임에서 찾을 수 없습니다. 다시 고르거나 비우세요.'
    ])
    expect(messages(createAsset(mem.store, 'sword', { kind: 'item', item: { size: 32, held: true } }, AT, { parts: true }))).toEqual(['부위로 움직일지는 캐릭터만 고릅니다.'])
    expect(mem.writes).toEqual(['bat/spec.json', 'cat/spec.json'])
  })

  it('saves parts and styleRef over the spec, keeps what is left out, and makes a saved request stale', () => {
    mem.registered.set('old_knight', 'data:image/png;base64,AAAA')
    sent(null, 0)
    expect(saveOptions(mem.store, CHAR, { parts: false })).toEqual({ ok: true })
    expect(saveOptions(mem.store, CHAR, { styleRef: 'old_knight' })).toEqual({ ok: true })
    expect(characterSpec(CHAR)).toMatchObject({ parts: false, styleRef: 'old_knight', criteria: fixture<CharacterSpecFile>('spec.json').criteria })
    expect(getMake(mem.store, CHAR, AT)?.stale).toBe(true)
    expect(saveOptions(mem.store, CHAR, { styleRef: null })).toEqual({ ok: true })
    expect(characterSpec(CHAR)).toMatchObject({ parts: false, styleRef: null })
    expect(messages(saveOptions(mem.store, CHAR, { styleRef: '../x' }))).toEqual(['그림체 참고는 이 게임에 등록한 에셋에서 고르세요.'])
    expect(messages(saveOptions(mem.store, CHAR, { parts: 'yes' as unknown as boolean }))).toEqual(['부위로 움직일지 고르세요.'])
    expect(messages(saveOptions(mem.store, 'nobody', { parts: true }))).toEqual(['없는 에셋입니다.'])
  })

  it('are refused once the agent started', () => {
    sent('01-pick', 0)
    expect(messages(saveOptions(mem.store, CHAR, { parts: false }))).toEqual(['에이전트가 시작한 뒤에는 뼈대와 기준을 바꿀 수 없습니다.'])
    expect(mem.writes).toEqual([])
  })
})

describe('decisions', () => {
  it.each(['05-joints', '06-parts'] as const)('saves a %s fix without writing agent files', (step) => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    const status = newStatus(step)
    mem.statuses.set(CHAR, status)
    mem.files.set(`${CHAR}/06-parts/rig.json`, JSON.stringify({ slots: [{ part: 'head' }] }))
    mem.writes.length = 0
    const edits = step === '05-joints' ? { joints: { head: [30, 20] as [number, number] } } : { cells: [[30, 20] as [number, number]], part: 'head' }
    expect(requestFix(mem.store, CHAR, step, edits, '  여기로  ', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
    expect(mem.decisions.get(CHAR)?.decisions).toEqual([{ id: 'd1', step, kind: 'fix', edits, reason: '여기로', choice: null, at: AT }])
    expect(mem.statuses.get(CHAR)).toEqual(status)
    expect(getMake(mem.store, CHAR, AT)?.job.steps.find((s) => s.id === step)?.waiting?.kind).toBe('fix')
  })

  it.each(['arm_far.end', 'leg_far.end', 'head.tip', 'weapon.tip'])('saves an agent-editable end or tip: %s', (name) => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    mem.statuses.set(CHAR, newStatus())
    mem.writes.length = 0
    expect(requestFix(mem.store, CHAR, '05-joints', { joints: { [name]: [20, 20] } }, '', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
  })

  it('adds and removes joints: decisions.json keeps the steps, skeleton.json and the view follow, spec.json stays', () => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    mem.statuses.set(CHAR, newStatus())
    const spec = structuredClone(mem.specs.get(CHAR))
    mem.writes.length = 0
    const edits = { joints: { head_1: [30, 12] as [number, number] }, bones: [
      { op: 'add' as const, name: 'head_1', parent: 'head', pivot: [30, 12] as [number, number], end: [31, 8] as [number, number] },
      { op: 'remove' as const, name: 'weapon' }] }
    expect(requestFix(mem.store, CHAR, '05-joints', edits, '', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`, `${CHAR}/skeleton.json`, `${CHAR}/skeleton-ref.png`])
    const written = JSON.parse(mem.files.get(`${CHAR}/skeleton.json`) ?? '{}') as SkeletonFile
    expect(written.bones.map((b) => b.name)).toContain('head_1')
    expect(written.bones.map((b) => b.name)).not.toContain('weapon')
    expect(mem.specs.get(CHAR)).toEqual(spec)
    expect(getMake(mem.store, CHAR, AT)?.skeleton?.bones.find((b) => b.name === 'head_1')).toMatchObject({ parent: 'head', pivot: [30, 12] })
    // The next fix works on the changed joints: the removed one is gone, the new one can move.
    expect(requestFix(mem.store, CHAR, '05-joints', { joints: { weapon: [20, 20] } }, '', AT).ok).toBe(false)
  })

  it('refuses joint changes that do not fit the joints, without writes', () => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    mem.statuses.set(CHAR, newStatus())
    mem.writes.length = 0
    const add = { op: 'add' as const, name: 'head_1', parent: 'head', pivot: [30, 12] as [number, number], end: [31, 8] as [number, number] }
    for (const bones of [[{ op: 'remove' as const, name: 'root' }], [{ ...add, parent: 'missing' }], [{ ...add, name: 'torso' }], [{ ...add, end: [-1, 8] as [number, number] }]]) {
      expect(requestFix(mem.store, CHAR, '05-joints', { joints: {}, bones }, '', AT).ok).toBe(false)
    }
    expect(requestFix(mem.store, CHAR, '05-joints', { joints: { weapon: [1, 1] }, bones: [{ op: 'remove', name: 'weapon' }] }, '', AT).ok).toBe(false)
    expect(mem.writes).toEqual([])
  })

  it('refuses out-of-picture joints and parts outside the rig, without writes', () => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    mem.statuses.set(CHAR, newStatus())
    mem.writes.length = 0
    expect(requestFix(mem.store, CHAR, '05-joints', { joints: { head: [-1, 20] } }, '', AT).ok).toBe(false)
    expect(requestFix(mem.store, CHAR, '05-joints', { joints: { missing: [1, 20] } }, '', AT).ok).toBe(false)
    mem.statuses.set(CHAR, newStatus('06-parts'))
    mem.files.set(`${CHAR}/06-parts/rig.json`, JSON.stringify({ slots: [{ part: 'head' }] }))
    expect(requestFix(mem.store, CHAR, '06-parts', { cells: [[1, 2]], part: 'missing' }, '', AT).ok).toBe(false)
    expect(mem.writes).toEqual([])
  })

  it('confirmGate appends to decisions.json only', () => {
    sent('gate1', 1)
    expect(confirmGate(mem.store, CHAR, '04-touch', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
    expect(mem.decisions.get(CHAR)?.decisions.at(-1)).toEqual({
      id: 'd2',
      step: '04-touch',
      kind: 'confirm',
      reason: null,
      choice: null,
      at: AT
    })
    expect(mem.statuses.get(CHAR)).toEqual(fixture('status.gate1.json'))
  })

  it('confirms parts with a severe connection finding and no reason, writing only the decision', () => {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    const status = newStatus('06-parts')
    status.steps['06-parts'].checks = [{ id: 'joints', ok: false, severity: 'fail', detail: '큰 틈' }]
    mem.statuses.set(CHAR, status)
    mem.writes.length = 0
    expect(confirmGate(mem.store, CHAR, '06-parts', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
    expect(mem.decisions.get(CHAR)?.decisions.at(-1)).toMatchObject({ step: '06-parts', kind: 'confirm', reason: null })
    expect(mem.statuses.get(CHAR)).toEqual(status)
  })

  it('refuses what the job rules refuse, writing nothing', () => {
    sent('01-pick', 0)
    expect(messages(confirmGate(mem.store, CHAR, '04-touch', AT))).toEqual(['내 차례일 때만 확정할 수 있습니다.'])
    expect(messages(requestRedo(mem.store, CHAR, '01-design', '  ', AT))).toEqual(['다시 할 이유를 적습니다.'])
    expect(messages(pickCandidate(mem.store, CHAR, '01-design', '01-design/nope.png', AT))).toEqual(['후보 중에서 고릅니다.'])
    expect(mem.writes).toEqual([])
  })

  it('pick and redo append in order', () => {
    sent('01-pick', 0)
    expect(pickCandidate(mem.store, CHAR, '01-design', '01-design/design-v2.png', AT)).toEqual({ ok: true })
    expect(messages(requestRedo(mem.store, CHAR, '01-design', '눈을 키웁니다', AT))).toEqual([
      '저장한 결정이 아직 처리되지 않았습니다. 에이전트가 이어서 하면 처리됩니다.'
    ])
    expect(mem.decisions.get(CHAR)?.decisions.map((d) => [d.id, d.kind])).toEqual([['d1', 'pick']])
  })

  it('re-picks a design after 02 failed, writing only decisions.json', () => {
    sent('generated', 1)
    expect(pickCandidate(mem.store, CHAR, '01-design', '01-design/design-v1.png', AT)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
    expect(mem.decisions.get(CHAR)?.decisions.at(-1)).toEqual({ id: 'd2', step: '01-design', kind: 'pick', reason: null, choice: '01-design/design-v1.png', at: AT })
    expect(mem.statuses.get(CHAR)).toEqual(fixture('status.generated.json'))
  })

  it('an unreadable status.json is a problem, not a crash', () => {
    sent('gate1', 1)
    mem.broken.add('status.json')
    expect(messages(confirmGate(mem.store, CHAR, '04-touch', AT))).toEqual(['status.json: 이 앱보다 새 형식입니다. 앱을 새로 받습니다.'])
    expect(mem.writes).toEqual([])
  })
})

describe('getMake / makeThumb', () => {
  it('returns null for a missing character', () => {
    expect(getMake(mem.store, 'nobody', AT)).toBeNull()
  })

  it('shows each design candidate\'s dry run, null when missing or unreadable', () => {
    sent('01-pick', 0)
    const preview = { version: 1, ok: false, height: 30, targetHeight: 44, block: [7, 7], fits: false, problems: ['키 30px (기준 44px)'] }
    mem.files.set(`${CHAR}/01-design/design-v1.preview.json`, JSON.stringify(preview))
    mem.files.set(`${CHAR}/01-design/design-v2.preview.json`, JSON.stringify({ ...preview, version: 2 }))
    expect(getMake(mem.store, CHAR, AT)?.previews).toEqual({ '01-design/design-v1.png': preview, '01-design/design-v2.png': null })
    expect(getMake(mem.store, CHAR, AT)?.touchReview).toBeNull()
  })

  it('a malformed colour in a check leaves the record readable: the failure reason stays and 다시 요청 is offered (U2 review P2-2)', () => {
    sent('01-pick', 0)
    const status = mem.statuses.get(CHAR)!
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [], message: '견본이 검사에 떨어졌습니다.',
      checks: [{ id: 'alpha', ok: false, detail: '면은 불투명이 아님', issues: [{ tile: 4, color: 'brown' } as unknown as CheckIssue] }] }
    // As the file store reads it: through parseStatus, an unreadable file being a file problem.
    const parsed = parseStatus(JSON.parse(JSON.stringify(status)))
    if (parsed.ok) mem.statuses.set(CHAR, parsed.value)
    else mem.broken.add('status.json')
    const view = getMake(mem.store, CHAR, AT)
    expect(view?.fileProblem).toBeNull()
    const design = view?.job.steps.find((s) => s.id === '01-design')
    expect(design).toMatchObject({ state: 'failed', message: '견본이 검사에 떨어졌습니다.', canRedo: true, checks: [{ id: 'alpha', ok: false, detail: '면은 불투명이 아님', issues: [{ tile: 4 }] }] })
  })

  it('a failed design shows the pictures the agent kept off the candidates, with their dry runs (G-069)', () => {
    sent('01-pick', 0)
    const status = mem.statuses.get(CHAR)!
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [], message: '견본 두 장 모두 검사에 걸렸습니다.' }
    const preview = { version: 1, ok: false, height: null, targetHeight: null, block: [4.26, 4.26], fits: true, problems: ['견본 면에 빈 칸이 있습니다.'] }
    for (const file of ['design-v1.png', 'design-v2.png', 'design-v3.png', 'design-v1.prompt.txt']) mem.files.set(`${CHAR}/01-design/${file}`, '')
    mem.files.set(`${CHAR}/01-design/design-v1.preview.json`, JSON.stringify(preview))
    mem.files.set(`${CHAR}/01-design/design-v2.preview.json`, JSON.stringify(preview))
    mem.files.set(`${CHAR}/01-design/_attempt-1/design-v4.png`, '')
    mem.files.set(`${CHAR}/01-design/_attempt-1/design-v4.preview.json`, JSON.stringify(preview))
    const view = getMake(mem.store, CHAR, AT)
    expect(view?.rejected).toEqual(['01-design/design-v1.png', '01-design/design-v2.png'])
    expect(view?.previews['01-design/design-v1.png']).toEqual(preview)

    // Some failed, some listed (U2 review P2-1): the failed ones still show beside the candidates.
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', candidates: ['01-design/design-v3.png'], message: null }
    expect(getMake(mem.store, CHAR, AT)?.rejected).toEqual(['01-design/design-v1.png', '01-design/design-v2.png'])
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'done' }
    expect(getMake(mem.store, CHAR, AT)?.rejected).toEqual([])
  })

  it('counts a picture as failed only when its own record says so: a failed dry run or a failed check for it (U2 review P2-1)', () => {
    sent('01-pick', 0)
    const status = mem.statuses.get(CHAR)!
    const fail = { version: 1, ok: false, height: null, targetHeight: null, block: null, fits: true, problems: ['빈 칸'] }
    for (const n of [1, 2, 3, 4, 5]) mem.files.set(`${CHAR}/01-design/design-v${n}.png`, '')
    mem.files.set(`${CHAR}/01-design/design-v2.preview.json`, JSON.stringify(fail))
    mem.files.set(`${CHAR}/01-design/design-v3.preview.json`, JSON.stringify({ ...fail, ok: true, problems: [] }))
    mem.files.set(`${CHAR}/01-design/design-v4.preview.json`, JSON.stringify({ ...fail, ok: true, problems: [] }))
    mem.files.set(`${CHAR}/01-design/checks.json`, JSON.stringify([
      { id: 'alpha', ok: true, detail: '통과', candidate: '01-design/design-v3.png' },
      { id: 'alpha', ok: false, detail: '투명 칸', candidate: '01-design/design-v4.png', issues: [{ tile: 2 }] },
      { id: 'alpha', ok: false, detail: '투명 칸', candidate: '01-design/design-v5.png' }
    ]))
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', candidates: ['01-design/design-v1.png'], message: null }
    // v2: its dry run failed; v3 passed both (not marked failed even if the step fails for another reason); v4, v5: checks.json.
    expect(getMake(mem.store, CHAR, AT)?.rejected).toEqual(['01-design/design-v2.png', '01-design/design-v4.png', '01-design/design-v5.png'])
    // The reasons checks.json holds go with them (U2 last check): only the failed checks of a try kept off the list.
    expect(getMake(mem.store, CHAR, AT)?.rejectedChecks).toEqual({
      '01-design/design-v4.png': [{ id: 'alpha', ok: false, detail: '투명 칸', candidate: '01-design/design-v4.png', issues: [{ tile: 2 }] }],
      '01-design/design-v5.png': [{ id: 'alpha', ok: false, detail: '투명 칸', candidate: '01-design/design-v5.png' }]
    })
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [] }
    expect(getMake(mem.store, CHAR, AT)?.rejected).toEqual(['01-design/design-v2.png', '01-design/design-v4.png', '01-design/design-v5.png'])
  })


  it('keeps the last requested attempt and its reason until a new result arrives', () => {
    sent('redo-handled', 2)
    const file = '04-touch/_attempt-1/base.png'
    mem.files.set(`${CHAR}/${file}`, 'png')
    const view = getMake(mem.store, CHAR, AT)
    expect(view?.workingStage).toEqual({ step: '04-touch', picture: { file, caption: '지난 시도 · 2 픽셀 그림 1번째 · 고치기 전 그림' },
      redo: { label: '2 픽셀 그림', reason: view?.job.decisions.at(-1)?.reason } })
    mem.files.delete(`${CHAR}/${file}`)
    expect(getMake(mem.store, CHAR, AT)?.workingStage?.picture).toBeNull()
  })

  it('uses the second picked design before and after the agent records the pick', () => {
    for (const snapshot of ['01-pick', 'gate1']) {
      mem = memoryStore()
      sent(snapshot, 1)
      const status = mem.statuses.get(CHAR)!
      if (snapshot === 'gate1') {
        Object.assign(status.steps['04-touch']!, { state: 'running', outputs: [] })
        status.steps['01-design']!.outputs.unshift({ file: '01-design/design-v1.png', label: '옛 기록의 첫 후보' })
      }
      expect(getMake(mem.store, CHAR, AT)?.workingStage?.picture).toEqual({
        file: '01-design/design-v2.png', caption: '앞 단계에서 확정한 그림 · 1 디자인' })
    }
  })

  it('shows the clean picture during touch-up', () => {
    sent('gate1', 1)
    const status = mem.statuses.get(CHAR)!
    Object.assign(status.steps['04-touch']!, { state: 'running', outputs: [] })
    mem.files.set(`${CHAR}/03-clean/clean.png`, 'png')
    expect(getMake(mem.store, CHAR, AT)?.workingStage?.picture).toEqual({
      file: '03-clean/clean.png', caption: '진행 중 · 손질 전'
    })
  })

  it('shows the previous touched picture while a marked touch-up runs again', () => {
    sent('redo-handled', 2)
    const decision = mem.decisions.get(CHAR)!.decisions.at(-1)!
    decision.markup = { id: 'marked-touch', revision: 1, attempt: 1, sha256: 'a'.repeat(64) }
    const status = mem.statuses.get(CHAR)!
    Object.assign(status.steps['04-touch']!, { state: 'running', outputs: [] })
    const file = '04-touch/_attempt-1/base.png'
    mem.files.set(`${CHAR}/03-clean/clean.png`, 'clean')
    mem.files.set(`${CHAR}/${file}`, 'previous touch')
    expect(getMake(mem.store, CHAR, AT)?.workingStage?.picture).toEqual({
      file, caption: '지난 시도 · 2 픽셀 그림 1번째 · 고치기 전 손질본'
    })
  })

  it('shows the newly confirmed picture at a following stage even if the following stage has an archive', () => {
    sent('gate2', 5)
    const status = mem.statuses.get(CHAR)!
    Object.assign(status.steps['06-parts']!, { state: 'running', attempt: 2, outputs: [] })
    mem.files.set(`${CHAR}/06-parts/_attempt-1/recompose.png`, 'old')
    expect(getMake(mem.store, CHAR, AT)?.workingStage).toEqual({ step: '06-parts', redo: null,
      picture: { file: '05-joints/review/joints-8x.png', caption: '앞 단계에서 확정한 그림 · 3 관절' } })
  })

  it.each([
    { step: '06-poses', kind: 'item', label: '자세', total: 4, first: 'held', second: 'raised', unrelated: 'n' },
    { step: '07-directions', kind: 'character', label: '방향', total: 2, first: 's', second: 'n', unrelated: 'ne' }
  ] as const)('counts unique requested pictures from $step source records', ({ step, kind, label, total, first, second, unrelated }) => {
    sent('gate2', 0)
    const spec = characterSpec(CHAR)
    if (kind === 'item') {
      const created = createAsset(mem.store, 'weapon', { kind: 'item', item: { size: 24, held: true, madeFor: 'goblin_sword' } }, AT)
      expect(created.ok).toBe(true)
      mem.specs.set(CHAR, { ...mem.specs.get('weapon')!, char: CHAR })
    } else {
      mem.specs.set(CHAR, { ...spec, directions: { set: 'top-down' } })
      mem.files.set(`${CHAR}/requests/directions.json`, JSON.stringify({ s: 'south', n: 'north' }))
    }
    const manifest = mem.store.readManifest(CHAR)!
    const record = mem.statuses.get(CHAR)!
    const previousIds = kind === 'item'
      ? [...manifest.steps.slice(0, 4).map(s => s.id), '05-item' as const] : manifest.steps.map(s => s.id)
    const steps = [...previousIds, step]
    mem.store.writeRequests(CHAR, { ...manifest, steps: steps.map(id => ({ id, gate: true, file: `requests/${id}.md`, outDir: id })) }, {})
    const empty = { ...record.steps['04-touch']!, outputs: [], candidates: [], checks: [], handled: [] }
    record.steps = Object.fromEntries(steps.map(id => [id, { ...empty, state: id === step ? 'running' : 'done' }]))
    const dir = `${CHAR}/${step}`
    const progress = () => getMake(mem.store, CHAR, AT)?.workingStage?.progress
    expect(progress()).toBe(`${label} ${total}개 중 0개`)
    for (const file of [`sources/${first}-v1.json`, `sources/${first}-v2.json`, `sources/${second}-v1.png`,
      `sources/${unrelated}-v1.json`, `_attempt-1/sources/${second}-v1.json`]) mem.files.set(`${dir}/${file}`, '{}')
    expect(progress()).toBe(`${label} ${total}개 중 1개`)
    mem.files.set(`${dir}/sources/${second}-v1.json`, '{}')
    expect(progress()).toBe(`${label} ${total}개 중 2개`)
  })

  it('leaves the first stage empty on its first run and removes the working picture at a review gate', () => {
    sent(null, 0)
    expect(getMake(mem.store, CHAR, AT)?.workingStage?.picture).toBeNull()
    sent('gate1', 1)
    expect(getMake(mem.store, CHAR, AT)?.workingStage).toBeNull()
  })
  it('carries a failed step\'s cause and its diagnosis text, cut to a size', () => {
    sent('generated', 1)
    const status = mem.statuses.get(CHAR)!
    status.steps['02-pixel'] = { ...status.steps['02-pixel'], cause: 'size', diagnosis: '02-pixel/diagnosis.md' }
    mem.files.set(`${CHAR}/02-pixel/diagnosis.md`, `# 진단\n${'가'.repeat(DIAGNOSIS_MAX)}`)
    const view = getMake(mem.store, CHAR, AT)!
    expect(view.job.steps.find((s) => s.id === '02-pixel')).toMatchObject({ state: 'failed', cause: 'size', diagnosis: '02-pixel/diagnosis.md' })
    expect(view.diagnoses['02-pixel']).toEqual({ file: '02-pixel/diagnosis.md', text: `# 진단\n${'가'.repeat(DIAGNOSIS_MAX - 5)}`, truncated: true })
    mem.files.delete(`${CHAR}/02-pixel/diagnosis.md`)
    expect(getMake(mem.store, CHAR, AT)?.diagnoses).toEqual({ '02-pixel': { file: '02-pixel/diagnosis.md', text: null, truncated: false } })
  })

  it('lays out the pixel picture confirm: picked design (its main sprite), 02, 04, the comparisons, patches and what must survive', () => {
    sent('gate1', 1)
    for (const file of ['01-design/design-v2.png', '01-design/design-v2.main.png', '02-pixel/pixel.png', '04-touch/base.png',
      '04-touch/review/base-1x-dark.png', '04-touch/review/base-4x-light.png', '04-touch/review/grip.png']) mem.files.set(`${CHAR}/${file}`, 'png')
    mem.files.set(`${CHAR}/04-touch/patches.json`, JSON.stringify({ patches: [
      { x: 1, y: 2, before: '#000000', after: '#ffffff', reason: '눈을 2px로' },
      { x: 2, y: 2, before: '#000000', after: '#ffffff', reason: '눈을 2px로' },
      { x: 1, y: 2, before: '#000000', after: '.', reason: '' },
      { region: [1, 1, 2, 2], mask: '7w==', count: 3, before: '#000000', after: '#ffffff', reason: '눈을 2px로' }
    ] }))
    mem.files.set(`${CHAR}/02-pixel/resample.json`, JSON.stringify({ mustReview: ['작은 주황 눈'] }))
    expect(getMake(mem.store, CHAR, AT)?.touchReview).toEqual({
      design: '01-design/design-v2.main.png',
      pixel: '02-pixel/pixel.png',
      base: '04-touch/base.png',
      comparisons: ['04-touch/review/base-1x-dark.png', '04-touch/review/base-4x-light.png'],
      patches: { count: 4, reasons: [
        { reason: '눈을 2px로', count: 4, regions: [{ x: 1, y: 1, width: 2, height: 1 }, { x: 1, y: 2, width: 2, height: 1 }] },
        { reason: '이유 없음', count: 1, regions: [{ x: 1, y: 2, width: 1, height: 1 }] }
      ] },
      mustKeep: ['작은 주황 눈']
    })
    // Without 02's record of them, the request's must-keep details; without files, nothing to show.
    mem.files.clear()
    expect(getMake(mem.store, CHAR, AT)?.touchReview).toEqual({
      design: null, pixel: null, base: null, comparisons: [], patches: { count: 0, reasons: [] },
      mustKeep: ['small fierce orange eyes with a dark pupil (#a47b32)', 'one lower tusk', 'brass belt buckle (#d5b65a)']
    })
  })

  it('merges the job for the stage screens', () => {
    sent('gate1', 1)
    const view = getMake(mem.store, CHAR, AT)!
    expect([view.dir, view.locked, view.command, view.fileProblem]).toEqual(['art/make/goblin_sword', true, '/make goblin_sword', null])
    expect(view.skeleton?.canvas).toEqual(fixture<{ canvas: number[] }>('skeleton.json').canvas)
    expect(view.job.steps.find((s) => s.id === '04-touch')?.canConfirm).toBe(true)
  })

  it('says the sent request is out of date once the spec changes before the agent starts', () => {
    sent(null, 0)
    expect(getMake(mem.store, CHAR, AT)?.stale).toBe(false)
    expect(saveCriteria(mem.store, CHAR, { ...fixture<CharacterSpecFile>('spec.json').criteria, description: '다른 고블린' })).toEqual({ ok: true })
    const view = getMake(mem.store, CHAR, AT)!
    expect([view.stale, view.job.hint]).toEqual([true, '저장한 뒤 뼈대나 기준이 바뀌었습니다. 요청을 다시 저장하세요.'])
    expect(sendToAgent(mem.store, CHAR, AT)).toEqual({ ok: true })
    expect(getMake(mem.store, CHAR, AT)?.stale).toBe(false)
  })

  it('shows an unreadable status.json and locks', () => {
    sent('gate1', 1)
    mem.broken.add('status.json')
    const view = getMake(mem.store, CHAR, AT)!
    expect([view.fileProblem, view.locked]).toEqual(['status.json: 이 앱보다 새 형식입니다. 앱을 새로 받습니다.', true])
  })

  it('uses the latest readable result, skips review composites and bounds the thumbnail', () => {
    sent('gate1', 1)
    const png = new PNG({ width: 96, height: 84 })
    png.data.fill(255)
    const data = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`
    const step = mem.statuses.get(CHAR)!.steps['04-touch']
    step.outputs = [{ file: '04-touch/review/base-4x.png', label: '비교' }, { file: '04-touch/broken.png', label: '손상' }, { file: '04-touch/base.png', label: '그림' }]
    const reads: string[] = []
    mem.store.readImage = (_char, file) => {
      reads.push(file)
      if (file.endsWith('broken.png')) return 'data:image/png;base64,broken'
      return file === '04-touch/base.png' ? data : null
    }
    const thumb = makeThumb(mem.store, CHAR, AT)!
    expect([thumb.frameWidth, thumb.frameHeight, thumb.frameCount]).toEqual([64, 56, 1])
    expect(reads).toEqual(['04-touch/broken.png', '04-touch/base.png'])
    expect(PNG.sync.read(Buffer.from(thumb.image.split(',')[1], 'base64')).width).toBe(64)
  })
})

describe('presets', () => {
  const preset = { name: 'tall_goblin', label: ' 키 큰 고블린 ', skeleton: goblinSkeleton() }

  it('saves, replaces a save of the same name, and lists the skeletons', () => {
    expect(savePreset(mem.store, preset)).toEqual({ ok: true })
    expect(savePreset(mem.store, { ...preset, skeleton: taller(preset.skeleton) })).toEqual({ ok: true })
    expect(mem.writes).toEqual(['_presets/tall_goblin.json', '_presets/tall_goblin.json'])
    expect(listPresets(mem.store)).toEqual([
      { name: 'tall_goblin', label: '키 큰 고블린', body: 'biped', skeleton: taller(preset.skeleton), problems: [] }
    ])
  })

  it('lists a broken preset with its problem, and it cannot start a character', () => {
    mem.store.writePreset({ version: 1, name: 'broken', label: '깨짐', skeleton: { ...preset.skeleton, bones: [] } })
    expect(listPresets(mem.store)[0].problems.map((p) => p.message)).toContain('맨 위 뼈(부모 없는 뼈)는 하나여야 합니다.')
    expect(createCharacter(mem.store, 'from_broken', { kind: 'preset', name: 'broken' }, AT).ok).toBe(false)
  })

  it('starts a character from a saved skeleton', () => {
    savePreset(mem.store, preset)
    expect(createCharacter(mem.store, 'tall_one', { kind: 'preset', name: 'tall_goblin' }, AT)).toEqual({ ok: true })
    expect(mem.specs.get('tall_one')).toMatchObject({ skeleton: { from: { template: 'small', preset: 'tall_goblin' } } })
  })

  it('refuses a bad name, an empty label or a broken skeleton', () => {
    expect(savePreset(mem.store, { ...preset, name: '_x' }).ok).toBe(false)
    expect(messages(savePreset(mem.store, { ...preset, label: ' ' }))).toEqual(['뼈대 이름을 적습니다.'])
    expect(messages(savePreset(mem.store, { ...preset, skeleton: { ...preset.skeleton, bones: [] } }))).toContain(
      '맨 위 뼈(부모 없는 뼈)는 하나여야 합니다.'
    )
    // Shape as well, as if sent over IPC.
    const noPose = { ...preset.skeleton, pose: null as unknown as Skeleton['pose'] }
    expect(messages(savePreset(mem.store, { ...preset, skeleton: noPose }))).toEqual(['skeleton 값이 없거나 형식이 틀립니다.'])
    expect(mem.writes).toEqual([])
  })
})

describe('game view (이 게임의 시점)', () => {
  it('reads game settings with only the readGame port', () => {
    const saved: GameMakeFile = { version: 1, view: 'quarter', tileSize: 32 }
    expect(getGameMake({ readGame: () => saved })).toEqual(saved)
  })

  it('is the side view until set, then what was saved', () => {
    expect(getGameMake(mem.store)).toEqual({ version: 1, view: 'side' })
    expect(saveGameMake(mem.store, 'quarter')).toEqual({ ok: true })
    expect(getGameMake(mem.store)).toEqual({ version: 1, view: 'quarter' })
    expect(mem.writes).toEqual(['_game.json'])
  })

  it('refuses a view it does not know', () => {
    expect(saveGameMake(mem.store, 'fisheye' as unknown as 'side').ok).toBe(false)
    expect(mem.writes).toEqual([])
  })

  it('rejects odd quarter tile sizes on save and still opens legacy settings', () => {
    expect(saveGameMake(mem.store, 'side', 15).ok).toBe(true)
    expect(saveGameMake(mem.store, 'quarter').ok).toBe(false)
    expect(saveGameMake(mem.store, 'quarter', 17).ok).toBe(false)
    expect(getGameMake(mem.store)).toEqual({ version: 1, view: 'side', tileSize: 15 })
    mem.store.writeGame({ version: 1, view: 'quarter', tileSize: 15 })
    expect(getGameMake(mem.store)).toEqual({ version: 1, view: 'quarter', tileSize: 15 })
    expect(saveGameMake(mem.store, 'quarter', 24).ok).toBe(true)
  })
})

describe('poses (내 자세)', () => {
  const pose = { label: ' 칼 들고 달리기 ', body: 'biped' as const, pose: goblinSkeleton().pose }

  it('saves under a name from the label, replaces the same label, and lists them by label', () => {
    expect(savePose(mem.store, pose)).toEqual({ ok: true })
    expect(savePose(mem.store, { ...pose, label: '칼 들고 달리기' })).toEqual({ ok: true })
    expect(savePose(mem.store, { ...pose, label: '가만히' })).toEqual({ ok: true })
    expect(mem.writes).toHaveLength(3)
    expect(mem.writes[0]).toMatch(/^_presets\/poses\/pose_[0-9a-f]{8}\.json$/)
    expect(mem.writes[1]).toBe(mem.writes[0])
    expect(mem.writes[2]).not.toBe(mem.writes[0])
    expect(listPoses(mem.store).map((p) => [p.label, p.body])).toEqual([
      ['가만히', 'biped'],
      ['칼 들고 달리기', 'biped']
    ])
  })

  it('keeps poses of another body or another label apart, also when a name is already taken', () => {
    savePose(mem.store, pose)
    savePose(mem.store, { ...pose, body: 'quadruped' })
    expect(listPoses(mem.store).map((p) => p.body).sort()).toEqual(['biped', 'quadruped'])
    // Another pose already holds the name this label would get: the save takes the next free name.
    const held = listPoses(mem.store).find((p) => p.body === 'biped')!
    mem.store.writePose({ ...held, label: '다른 자세' })
    savePose(mem.store, pose)
    const listed = listPoses(mem.store).map((p) => `${p.label} ${p.body} ${p.name === held.name ? 'held' : p.name === `${held.name}_2` ? 'next' : 'own'}`)
    expect(listed.sort()).toEqual(['다른 자세 biped held', '칼 들고 달리기 biped next', '칼 들고 달리기 quadruped own'])
  })

  it('refuses an empty or long label and a pose of the wrong shape or a broken turn', () => {
    expect(messages(savePose(mem.store, { ...pose, label: ' ' }))).toEqual(['자세 이름을 1–40자로 적습니다.'])
    expect(messages(savePose(mem.store, { ...pose, label: 'x'.repeat(41) }))).toEqual(['자세 이름을 1–40자로 적습니다.'])
    expect(savePose(mem.store, { ...pose, pose: { arm: [0, 0] } as unknown as PoseFile['pose'] }).ok).toBe(false)
    expect(savePose(mem.store, { ...pose, pose: { head: [0, 0, 0, 0] } }).ok).toBe(false)
    expect(mem.writes).toEqual([])
  })
})


describe('changeSkeleton (뼈대 고치기 after the start)', () => {
  function started(review: Parameters<typeof newStatus>[0] = '05-joints'): void {
    sent(null, 0)
    mem.store.writeRequests(CHAR, newManifest(), {})
    mem.statuses.set(CHAR, newStatus(review))
    mem.writes.length = 0
  }

  it('saves the skeleton and the requests again, then a redo of the design naming the new spec.json', () => {
    started()
    const status = structuredClone(mem.statuses.get(CHAR))
    expect(changeSkeleton(mem.store, CHAR, taller(goblinSkeleton()), '  다리를 다시 놓음 ', AT)).toEqual({ ok: true })
    expect(characterSpec(CHAR).skeleton).toEqual(taller(goblinSkeleton()))
    expect(mem.writes).toContain(`${CHAR}/skeleton.json`)
    expect(mem.writes).toContain(`${CHAR}/requests/manifest.json`)
    expect(mem.writes.at(-1)).toBe(`${CHAR}/decisions.json`)
    const sha = mem.store.specSha256(CHAR)
    expect(mem.store.readManifest(CHAR)?.specSha256).toBe(sha)
    expect(mem.decisions.get(CHAR)?.decisions).toEqual([
      { id: 'd1', step: '01-design', kind: 'redo', reason: '다리를 다시 놓음', choice: null, at: AT, skeletonChange: { specSha256: sha } }])
    expect(mem.statuses.get(CHAR)).toEqual(status)
    const job = getMake(mem.store, CHAR, AT)?.job
    expect(job?.steps[0].waiting?.skeletonChange).toEqual({ specSha256: sha })
    expect(changeSkeleton(mem.store, CHAR, goblinSkeleton(), '', AT).ok).toBe(false)   // that redo waits for the agent
  })

  it('is refused before the start, while a step runs, and without writes', () => {
    sent(null, 0)
    expect(messages(changeSkeleton(mem.store, CHAR, taller(goblinSkeleton()), '', AT))).toEqual(['아직 시작하지 않았습니다. ‘뼈대 편집’에서 바로 고치면 됩니다.'])
    started()
    const running = newStatus('02-pixel')
    running.steps['02-pixel'].state = 'running'
    mem.statuses.set(CHAR, running)
    expect(messages(changeSkeleton(mem.store, CHAR, taller(goblinSkeleton()), '', AT))).toEqual(['에이전트가 작업하는 중입니다. 끝나거나 멈춘 뒤 뼈대를 고칩니다.'])
    expect(mem.writes).toEqual([])
  })

  it('leaves the joints added on the 관절 stage behind: the new skeleton is the base', () => {
    started()
    const edits = { joints: { head_1: [30, 12] as [number, number] }, bones: [
      { op: 'add' as const, name: 'head_1', parent: 'head', pivot: [30, 12] as [number, number], end: [31, 8] as [number, number] }] }
    expect(requestFix(mem.store, CHAR, '05-joints', edits, '', AT)).toEqual({ ok: true })
    mem.statuses.get(CHAR)!.steps['05-joints'].handled = ['d1']   // the agent handled it
    expect(getMake(mem.store, CHAR, AT)?.skeleton?.bones.map((b) => b.name)).toContain('head_1')
    expect(changeSkeleton(mem.store, CHAR, taller(goblinSkeleton()), '', AT)).toEqual({ ok: true })
    expect(mem.decisions.get(CHAR)?.decisions.at(-1)?.reason).toBe('뼈대를 고쳤습니다.')
    expect(getMake(mem.store, CHAR, AT)?.skeleton?.bones.map((b) => b.name)).not.toContain('head_1')
    const written = JSON.parse(mem.files.get(`${CHAR}/skeleton.json`) ?? '{}') as SkeletonFile
    expect(written.bones.map((b) => b.name)).not.toContain('head_1')
  })
})

describe('a visually excluded character design', () => {
  const choice = '01-design/design-v3.main.png'
  const reason = '망토가 팔을 가립니다.'
  const previewFile = '01-design/design-v3.main.preview.json'
  const checksFile = '01-design/checks.json'
  const sheet = '01-design/sheet-v1.png'
  const preview = { version: 1, ok: true, fits: true, height: 44, targetHeight: 44, block: null, problems: [] }
  const exclusion = { id: 'visualExclusion', ok: false, candidate: choice, detail: reason }

  beforeEach(() => {
    sent('01-pick', 0)
    const design = mem.statuses.get(CHAR)!.steps['01-design']
    Object.assign(design, { state: 'failed', candidates: [] })
    for (const file of [choice, sheet]) mem.files.set(`${CHAR}/${file}`, '')
    mem.files.set(`${CHAR}/${previewFile}`, JSON.stringify(preview))
    mem.files.set(`${CHAR}/${checksFile}`, JSON.stringify([exclusion]))
    mem.writes.length = 0
  })

  it('offers the current crop, then records its exact reason without writing agent files', () => {
    const view = getMake(mem.store, CHAR, AT)
    expect(view?.rejected).toEqual([choice])
    expect(view?.designSheet).toBeUndefined()
    expect(view?.rejectedPickReasons).toEqual({ [choice]: reason })
    expect(pickCandidate(mem.store, CHAR, '01-design', choice, AT).ok).toBe(false)
    expect(pickCandidate(mem.store, CHAR, '01-design', choice, AT, true)).toEqual({ ok: true })
    expect(mem.writes).toEqual([`${CHAR}/decisions.json`])
    expect(mem.decisions.get(CHAR)?.decisions).toEqual([{ id: 'd1', step: '01-design', kind: 'pick', choice, reason, fromRejected: true, at: AT }])
    expect(getMake(mem.store, CHAR, AT)?.job.steps[0].waiting).toMatchObject({ choice, fromRejected: true })
  })

  it.each(['missing', 'technical failure', 'unfitted', 'pixel already started'])('does not accept %s', (problem) => {
    if (problem === 'missing') mem.files.delete(`${CHAR}/${choice}`)
    if (problem === 'technical failure') mem.files.set(`${CHAR}/${checksFile}`, JSON.stringify([exclusion, { ...exclusion, id: 'alpha' }]))
    if (problem === 'unfitted') mem.files.set(`${CHAR}/${previewFile}`, JSON.stringify({ ...preview, fits: false }))
    if (problem === 'pixel already started') mem.statuses.get(CHAR)!.steps['02-pixel'].startedAt = AT
    expect(getMake(mem.store, CHAR, AT)?.rejectedPickReasons).toEqual({})
    expect(pickCandidate(mem.store, CHAR, '01-design', choice, AT, true).ok).toBe(false)
    expect(mem.writes).toEqual([])
  })

  it('shows the sheet only when there are no cropped candidates', () => {
    mem.files.delete(`${CHAR}/${previewFile}`)
    mem.files.delete(`${CHAR}/${checksFile}`)
    expect(getMake(mem.store, CHAR, AT)).toMatchObject({ rejected: [choice], rejectedPickReasons: {} })
    mem.files.delete(`${CHAR}/${choice}`)
    expect(getMake(mem.store, CHAR, AT)).toMatchObject({ rejected: [], designSheet: sheet })
  })
})
