import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { PNG } from 'pngjs'
import type { AnimationRequest, AnimationResult, AnimationSpec, AnimationView } from '../../shared/animation'
import { isRecord, writeJsonAtomic } from '../workbench'
import { makeDir } from '../maker/store'
import { readAssetLayout } from './layout'
import { getCharacter } from './scan'
import { assetFile, registeredDirectory } from './transfer'

const hash = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')
const quote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const failure = (error: unknown): AnimationResult => ({ ok: false, message: error instanceof Error ? error.message : String(error) })

function safe(game: string, path: string): string {
  let parent = path
  while (!existsSync(parent)) {
    const next = resolve(parent, '..')
    if (next === parent) throw new Error('제작 폴더를 찾을 수 없습니다.')
    parent = next
  }
  const realGame = realpathSync(game)
  if (realpathSync(parent) !== realGame && !realpathSync(parent).startsWith(realGame + sep)) throw new Error('게임 안의 일반 제작 폴더만 사용합니다.')
  return path
}

function root(game: string, asset: string): string {
  registeredDirectory(game, asset)
  return safe(game, join(makeDir(game), '.animations', hash(asset).slice(0, 16)))
}

function directory(game: string, asset: string, id: string): string {
  if (!uuid.test(id)) throw new Error('애니메이션 요청 ID가 올바르지 않습니다.')
  return safe(game, join(root(game, asset), id))
}

function json(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8')) as unknown
}

function specAt(dir: string): AnimationSpec {
  const s = json(join(dir, 'request.json'))
  if (!isRecord(s) || s.version !== 1 || typeof s.id !== 'string' || !uuid.test(s.id) || typeof s.asset !== 'string' ||
      typeof s.motion !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(s.motion) || typeof s.sourceMotion !== 'string' ||
      !Number.isSafeInteger(s.sourceFrame) || typeof s.sourceFrame !== 'number' || s.sourceFrame < 0 ||
      typeof s.direction !== 'string' || typeof s.brief !== 'string' || typeof s.createdAt !== 'string' ||
      (s.parent !== null && typeof s.parent !== 'string') || typeof s.loop !== 'boolean' || (s.route !== 'sheet' && s.route !== 'gif') ||
      !validNumber(s.frameWidth, 1, 1024) || !validNumber(s.frameHeight, 1, 1024) ||
      !validNumber(s.frameCount, 2, 16) || !validNumber(s.durationMs, 20, 60000) ||
      !isRecord(s.source) || typeof s.source.file !== 'string' || typeof s.source.sha256 !== 'string' ||
      typeof s.source.layout !== 'string' || typeof s.source.paletteSha256 !== 'string' ||
      !Array.isArray(s.source.palette) || !s.source.palette.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c))) {
    throw new Error('애니메이션 request.json 형식이 올바르지 않습니다.')
  }
  return s as unknown as AnimationSpec
}

function validNumber(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
}

function sourceInfo(game: string, asset: string, name: string) {
  const character = getCharacter(game, asset)
  const motion = character?.motions.find((m) => m.name === name)
  if (!character || !motion) throw new Error('기준 동작을 읽을 수 없습니다.')
  const file = assetFile(game, motion.file)
  if (!file) throw new Error('기준 PNG가 없습니다.')
  const bytes = readFileSync(file)
  // Game settings are a comparison palette, not permission to recolor an approved asset.
  const palette = motion.colors.map((c) => c.hex)
  if (palette.length === 0 || palette.length > 256) throw new Error('기준 그림의 색을 1~256색으로 정리해 주세요.')
  return { character, motion, bytes, palette, layout: JSON.stringify([motion.sheet.frameWidth, motion.sheet.frameHeight, motion.sheet.frameCount]) }
}

function targetFree(game: string, asset: string, motion: string): void {
  const dir = safe(game, registeredDirectory(game, asset))
  const names = readdirSync(dir).map((n) => n.toLowerCase())
  if (['_n', '_albedo'].some((suffix) => motion.endsWith(suffix)) ||
      ['.png', '.aseprite', '.ase'].some((ext) => names.includes(motion.toLowerCase() + ext)) ||
      Object.keys(readAssetLayout(dir).motions).some((n) => n.toLowerCase() === motion.toLowerCase())) {
    throw new Error('이미 있는 동작 이름입니다. 새 이름을 사용해 주세요. 기존 동작은 보존합니다.')
  }
}

function prompt(s: AnimationSpec, dir: string): string {
  const cli = `python3 tools/animate/clip.py`
  const d = quote(dir)
  return `# ${s.asset} · ${s.motion} 애니메이션 제작

먼저 AGENTS.md, docs/asset-production-guide.md, docs/asset-rules.md, tools/animate/RUNBOOK.md, tools/animate/VISUAL_REVIEW.md를 읽으세요.
작업 폴더: ${dir}
request.json이 기준입니다. 등록 원본과 다른 동작을 수정하지 말고 이 폴더에서만 작업하세요.
기준 그림 reference.png를 직접 보고 얼굴, 옷, 손, 장비, 외곽선, 색 덩어리를 유지하세요.

## 동작
- ${s.motion}, ${s.direction}, ${s.frameCount}프레임, 기본 ${s.durationMs}ms, ${s.loop ? '반복' : '한 번 재생 후 마지막 자세 유지'}.
- ${s.brief}
- 프레임 캔버스 ${s.frameWidth}×${s.frameHeight}. 몸체 크기와 캔버스 크기를 혼동하지 마세요.
- 기준 그림의 실제 사용 색: ${s.source.palette.join(', ')}. 게임 비교 팔레트로 임의 재색칠하지 마세요.
- 모든 프레임에 같은 논리 픽셀 크기·좌표·바닥 기준. 프레임마다 경계 상자에 맞춰 따로 확대하거나 가운데 정렬하지 마세요.
- 움직임은 제자리 기준이며 게임 내 이동 거리는 코드에서 처리합니다. 점프·찌그러짐·쓰러짐의 의도한 자세 변화는 허용합니다.

## 생성과 손질
1. ${cli} start ${d}
   draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. previous.json을 읽고 2~4를 건너뛰어 해당 프레임만 고치세요. 기존 작업본을 재생성하지 마세요.
   제작 전 plan.md에 프레임별 단계·목적, 지지 부위·힘의 방향, 다음 프레임까지 보여야 할 변화를 짧게 적으세요. 기존 작업은 실제 그림과 의도가 다른 곳부터 찾으세요. 기준과 참고가 준비된 한 방향 8프레임은 약 10분을 목표로 초안을 일찍 재생하고 기존 도구를 재사용하세요. 생성 대기를 포함한 실제 시간을 기록하며 결함을 시간에 맞춰 통과시키지 마세요.
2. image_gen으로 reference.png를 참조하여 plan.md의 단계·이동·다음 자세 준비가 읽히는 투명 배경의 연속 프레임 PNG 시트를 생성하세요. 같은 크기 칸을 좌→우, 위→아래 시간 순서로 채우고 격자선·글자·번호·그림자 배경은 넣지 마세요. 실제 배치와 크기를 확인하고 대표 컷을 분리해 원본과 비교하세요. 손가락·관절·좌우 교대 오류를 그대로 옮기지 말고 자를 영역과 열·행 수, 수정할 오류를 기록하세요.
3. 원본을 raw-v1.png로 보존하고 같은 이름의 .prompt.txt/.json에 RUNBOOK의 필수 생성 기록을 남기세요. 다른 도구를 사용했으면 그 사실을 적으세요.
4. ${cli} import ${d} <raw.png> --columns <열 수> [--box X Y W H]. 확대된 픽셀 그림이면 --pixel-scale <정수>로 공통 격자를 지정하세요. 잘라내기나 격자 축소가 필요하면 먼저 원본을 보고 결정하세요.
5. 나머지 프레임을 손질하기 전에 대표 자세 한 장을 실제 해상도로 먼저 완성하세요. 원본/Base·분리한 생성 참고 컷·실제 Aseprite 내보내기를 나란히 놓고 1배·정수 배율과 밝고 어두운 배경에서 가까운/먼 손·손목·팔꿈치·발·앞뒤 가림을 직접 보세요. 가려진 부위는 다른 컷도 확인하세요. 생성 컷은 동작 참고이며 외형 기준은 확정 원본입니다. VISUAL_REVIEW.md에 따라 비교 그림·컷 좌표·해시·부위별 관찰을 visual-review.md에 남기고 결함을 수정·재검수한 뒤 진행하세요. 확정 Base부터 잘못됐다면 해당 제작을 멈추고 보고하세요. 수정 요청도 문제 자세와 인접 프레임부터 확인하며 기존 손질을 지우지 마세요.
6. 기본 작업 순서는 핵심 자세를 먼저 그리고 검수한 뒤 사이 프레임을 채우는 방식입니다. 핵심 자세에서 양팔·양다리·손·발의 관절 연결과 굵기·부피를 원본과 같은 배율로 대조하세요. 특히 먼 다리가 가려져 작게 보이는 것과 실제로 가늘어진 것을 구분하고 손목→손바닥→발톱의 방향을 확인하세요. 비교 영역과 수정 전후를 visual-review.md에 남기세요. 영구 관절 리그는 필수가 아닙니다. Aseprite draft.aseprite에서 나머지 필요한 프레임을 손질하고 중간 그림에서도 같은 부위의 부피와 연결을 확인하세요. 검수 전의 결함을 전 프레임에 복제하지 마세요. 프레임 수는 유지하고 프레임 시간은 조절할 수 있습니다. 생성·분리 성공이나 대표 자세 한 장의 통과만으로 완성하지 마세요.
7. 초안을 먼저 재생하고 각 프레임의 단계·목적이 실루엣·지지·힘의 방향에서 읽히는지 plan.md와 대조하세요. 모든 인접 프레임에서 다음 단계를 준비하는 이동·가림·속도 변화가 보이는지 확인하세요. 걷기는 지지발 교대와 든 발의 다음 착지 준비, 공격은 준비→가속→타격→회수를 봅니다. 원래 속도로 리듬을 보고 느린 재생·정지·겹치기로 원인을 찾으세요. ${s.loop ? '마지막→첫 프레임 전환도' : '마지막 자세 유지도'} 확인하세요. 얼굴·손·장비 동일성, 부피·외곽선·몸통 떨림도 함께 보며 VFX로 본체 오류를 가리지 마세요. 프레임·의도·실제 차이·고칠 부위를 짚고 해당 프레임과 인접 전환만 수정하세요. 결과 그림에 맞춰 의도를 바꾸어 합격시키지 마세요.
8. 기존 프레임 역할표를 재사용하고 의도와 다른 전환만 visual-review.md에 실제 관찰·수정 전후·남은 한계로 짧게 기록한 뒤 review.md에서 링크하세요. 시각 수정이 끝난 최종 작업본에 ${cli} review ${d} --notes review.md를 한 번 실행해 구조 검사를 묶으세요. 같은 파일을 별도 경로로 중복 검사하지 말고 최종 검사 뒤 작업본이 바뀌었을 때만 다시 실행하세요. 이 명령은 손·발 형태나 동작 의도를 자동 판정하지 않습니다. 미해결 결함은 완료로 제출하지 말고 수정하거나 실패 지점을 보고하세요. 앱에서 사용자에게 재생 검토 후 등록하도록 안내하고 멈추세요.

5–10분마다 ${cli} heartbeat ${d}. 실패 시 ${cli} fail ${d} "원인과 재시도 방법".
앱에서 다시 요청하면 새 작업 폴더가 생깁니다. 예전 요청을 이어서 완료하지 마세요. 앱의 승인·등록 기록은 에이전트가 쓰지 않습니다.
부위·뼈대가 필요한 경우 등록 폴더의 rig/parts를 참고할 수 있지만 회전만 한 결과를 완성 애니메이션이라고 하지 마세요.
`
}

export function createAnimation(game: string, asset: string, request: AnimationRequest, parent: string | null = null): AnimationResult {
  let dir: string | null = null
  try {
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(request.motion) || !validNumber(request.frameCount, 2, 16) ||
        !validNumber(request.durationMs, 20, 60000) || !validNumber(request.sourceFrame, 0, 100000) ||
        typeof request.loop !== 'boolean' || !['sheet', 'gif'].includes(request.route) ||
        typeof request.direction !== 'string' || !request.direction.trim() || request.direction.length > 120 ||
        typeof request.brief !== 'string' || !request.brief.trim() || request.brief.length > 6000) throw new Error('동작 이름·설명·프레임 수·시간을 확인해 주세요.')
    const layout = readAssetLayout(safe(game, registeredDirectory(game, asset)))
    if (layout.issue) throw new Error(layout.issue)
    targetFree(game, asset, request.motion)
    const info = sourceInfo(game, asset, request.sourceMotion)
    const sheet = info.motion.sheet
    if (request.sourceFrame >= sheet.frameCount || sheet.frameWidth > 1024 || sheet.frameHeight > 1024) throw new Error('기준 프레임 범위 또는 크기를 확인해 주세요. 최대 1024×1024입니다.')
    const id = randomUUID()
    dir = directory(game, asset, id)
    const spec: AnimationSpec = { ...request, route: 'sheet', version: 1, id, asset, parent, createdAt: new Date().toISOString(),
      frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight,
      source: { file: info.motion.file, sha256: hash(info.bytes), layout: info.layout, palette: info.palette, paletteSha256: hash(JSON.stringify(info.palette)) } }
    mkdirSync(dir, { recursive: true })
    const reference = new PNG({ width: sheet.frameWidth, height: sheet.frameHeight })
    PNG.bitblt(PNG.sync.read(info.bytes), reference, request.sourceFrame * sheet.frameWidth, 0, sheet.frameWidth, sheet.frameHeight, 0, 0)
    writeFileSync(join(dir, 'reference.png'), PNG.sync.write(reference))
    writeJsonAtomic(join(dir, 'request.json'), spec)
    writeFileSync(join(dir, 'request.md'), prompt(spec, dir))
    return { ok: true, id }
  } catch (error) {
    if (dir) rmSync(dir, { recursive: true, force: true })
    return failure(error)
  }
}

function output(game: string, dir: string, s: AnimationSpec): { sheet: AnimationView['sheet']; durations: number[]; checks: string[]; review: string } {
  const result = json(join(dir, 'result.json'))
  const pngFile = assetFile(game, join(dir, 'sheet.png'))
  const aseFile = assetFile(game, join(dir, 'draft.aseprite'))
  if (!pngFile || !aseFile || !isRecord(result) || result.version !== 1 || result.requestSha256 !== hash(readFileSync(join(dir, 'request.json'))) ||
      result.pngSha256 !== hash(readFileSync(pngFile)) || result.asepriteSha256 !== hash(readFileSync(aseFile)) ||
      typeof result.review !== 'string' || !result.review.trim() || !Array.isArray(result.durations) ||
      result.durations.length !== s.frameCount || !result.durations.every((ms: unknown) => validNumber(ms, 20, 60000))) throw new Error('결과가 바뀌었거나 검토 기록이 없습니다. review 명령으로 다시 내보내고 검사해 주세요.')
  const bytes = readFileSync(pngFile)
  const png = PNG.sync.read(bytes)
  if (png.width !== s.frameWidth * s.frameCount || png.height !== s.frameHeight) throw new Error('결과 캔버스·프레임 수가 요청과 다릅니다.')
  const palette = new Set(s.source.palette)
  const counts = Array.from({ length: s.frameCount }, () => 0)
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const at = (y * png.width + x) * 4
    const a = png.data[at + 3]
    if (a === 0) continue
    if (a !== 255) throw new Error('반투명 픽셀이 있습니다. Aseprite에서 이진 투명도로 손질해 주세요.')
    const color = '#' + png.data.subarray(at, at + 3).toString('hex')
    if (!palette.has(color)) throw new Error('기준 팔레트 밖의 색이 있습니다. Aseprite에서 손질해 주세요.')
    counts[Math.floor(x / s.frameWidth)]++
  }
  if (counts.some((n) => n === 0 || n === s.frameWidth * s.frameHeight)) throw new Error('빈 프레임 또는 불투명 배경이 있습니다.')
  const unique = new Set<string>()
  for (let i = 0; i < s.frameCount; i++) {
    const frame = new PNG({ width: s.frameWidth, height: s.frameHeight })
    PNG.bitblt(png, frame, i * s.frameWidth, 0, s.frameWidth, s.frameHeight, 0, 0)
    unique.add(hash(frame.data))
  }
  if (unique.size < 2) throw new Error('모든 프레임이 같습니다. 실제 동작을 만들어 주세요.')
  return { sheet: { image: `data:image/png;base64,${bytes.toString('base64')}`, sheetWidth: png.width, sheetHeight: png.height,
    frameWidth: s.frameWidth, frameHeight: s.frameHeight, frameCount: s.frameCount },
  durations: result.durations as number[], checks: ['캔버스·프레임 수', '팔레트·투명도', '빈 그림·동일 프레임', 'Aseprite 내보내기 기록'], review: result.review }
}

export function listAnimations(game: string, asset: string, repo: string): AnimationView[] {
  const folder = root(game, asset)
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter((id) => uuid.test(id)).flatMap((id): AnimationView[] => {
    try {
      const dir = directory(game, asset, id)
      const s = specAt(dir)
      if (s.id !== id || s.asset !== asset) throw new Error('요청 소유자가 다릅니다.')
      let state: AnimationView['state'] = 'requested'
      let message = '요청을 저장했습니다. 실행 명령을 에이전트에게 전달하세요.'
      let stale = false
      try {
        const source = sourceInfo(game, asset, s.sourceMotion)
        stale = hash(source.bytes) !== s.source.sha256 || source.layout !== s.source.layout || hash(JSON.stringify(source.palette)) !== s.source.paletteSha256
      } catch { stale = true }
      let sheet: AnimationView['sheet'] = null
      let durations: number[] = []
      let checks: string[] = []
      let review = ''
      if (existsSync(join(dir, 'status.json'))) {
        const status = json(join(dir, 'status.json'))
        if (!isRecord(status) || !['working', 'failed', 'review'].includes(String(status.state))) throw new Error('제작 상태를 읽을 수 없습니다.')
        state = status.state as 'working' | 'failed' | 'review'
        message = typeof status.message === 'string' ? status.message : ''
        if (state === 'working' && (typeof status.updatedAt !== 'string' || Date.now() - Date.parse(status.updatedAt) > 20 * 60_000)) message = '20분 동안 갱신이 없습니다. 기존 에이전트가 실행 중인지 확인하세요.'
      }
      if (state === 'review') {
        try {
          const result = output(game, dir, s)
          ;({ sheet, durations, checks, review } = result)
          message = '재생·프레임 정지로 동작을 확인한 뒤 등록하세요.'
        } catch (error) { state = 'failed'; message = error instanceof Error ? error.message : String(error) }
      }
      if (existsSync(join(dir, 'published.json'))) { state = 'published'; message = '등록 에셋의 동작 목록에 추가했습니다.' }
      if (existsSync(join(dir, 'superseded.json')) && state !== 'published') {
        stale = true
        message = '새 수정 요청으로 대체했습니다. 최신 요청을 진행하세요.'
      } else if (stale && state !== 'published') message = '기준 그림·프레임 정보·팔레트가 바뀌었습니다. 새 기준으로 다시 요청하세요.'
      const instruction = `tools/animate/RUNBOOK.md를 읽고 ${JSON.stringify(join(dir, 'request.md'))}의 애니메이션 제작을 진행하세요. 사용자 승인·등록은 앱에 맡기고 재생 검토에서 멈추세요.`
      const label = { requested: '실행 대기', working: '제작 중', review: '재생 검토', failed: '수정 필요', published: '등록 완료' }[state]
      const reference = { image: `data:image/png;base64,${readFileSync(join(dir, 'reference.png')).toString('base64')}`,
        sheetWidth: s.frameWidth, sheetHeight: s.frameHeight, frameWidth: s.frameWidth, frameHeight: s.frameHeight, frameCount: 1 }
      return [{ spec: s, dir: relative(game, dir), state, label, message, stale, reference, sheet, durations, checks, review,
        canPublish: state === 'review' && !stale,
        commands: { codex: `codex exec -s workspace-write -C ${quote(repo)} --add-dir ${quote(dir)} --add-dir ${quote(join(makeDir(game), '.aseprite-bridge'))} ${quote(instruction)}`,
          claude: `cd ${quote(repo)} && claude --add-dir ${quote(dir)} --add-dir ${quote(join(makeDir(game), '.aseprite-bridge'))} ${quote(instruction)}`,
          prompt: readFileSync(join(dir, 'request.md'), 'utf8') } }]
    } catch (error) {
      // Keep malformed jobs visible through the caller's error, rather than allowing approval.
      throw new Error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }).sort((a, b) => b.spec.createdAt.localeCompare(a.spec.createdAt))
}

export function retryAnimation(game: string, asset: string, id: string, reason: string): AnimationResult {
  try {
    if (!reason.trim() || reason.length > 4000) throw new Error('수정할 점을 적어 주세요.')
    const spec = specAt(directory(game, asset, id))
    if (spec.asset !== asset || spec.id !== id) throw new Error('요청 소유자가 다릅니다.')
    const next = createAnimation(game, asset, { ...spec, brief: `${spec.brief}\n\n다시 요청: ${reason}` }, id)
    if (!next.ok) return next
    const oldDir = directory(game, asset, id)
    const nextDir = directory(game, asset, next.id)
    try {
      const current = specAt(nextDir)
      const draft = assetFile(game, join(oldDir, 'draft.aseprite'))
      if (draft && current.source.sha256 === spec.source.sha256 && current.source.layout === spec.source.layout &&
          current.source.paletteSha256 === spec.source.paletteSha256) {
        copyFileSync(draft, join(nextDir, 'draft.aseprite'), constants.COPYFILE_EXCL)
        writeJsonAtomic(join(nextDir, 'previous.json'), { folder: relative(game, oldDir), asepriteSha256: hash(readFileSync(join(nextDir, 'draft.aseprite'))) })
      }
      writeJsonAtomic(join(oldDir, 'superseded.json'), { id: next.id })
    } catch (error) {
      rmSync(nextDir, { recursive: true, force: true })
      throw error
    }
    return next
  } catch (error) { return failure(error) }
}

export function publishAnimation(game: string, asset: string, id: string, repo: string): AnimationResult {
  const created: string[] = []
  try {
    const view = listAnimations(game, asset, repo).find((v) => v.spec.id === id)
    if (!view?.canPublish || !view.sheet) throw new Error('기준과 결과가 유효한 재생 검토 단계에서만 등록할 수 있습니다.')
    targetFree(game, asset, view.spec.motion)
    const dir = directory(game, asset, id)
    const destination = safe(game, registeredDirectory(game, asset))
    const info = getCharacter(game, asset)!
    const file = join(destination, 'asset.json')
    const raw = existsSync(file) ? json(file) : { version: 1, motions: {} }
    if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) || readAssetLayout(destination).issue) throw new Error('asset.json을 먼저 복구해 주세요.')
    const motions = { ...raw.motions }
    // Existing PNGs without layout retain their current whole-image interpretation.
    for (const motion of info.motions) {
      if (motions[motion.name]) continue
      motions[motion.name] = { frameWidth: motion.sheet.frameWidth, frameHeight: motion.sheet.frameHeight, frameCount: motion.sheet.frameCount }
    }
    motions[view.spec.motion] = { frameWidth: view.spec.frameWidth, frameHeight: view.spec.frameHeight,
      frameCount: view.spec.frameCount, durations: view.durations, loop: view.spec.loop }
    const sealed = json(join(dir, 'result.json'))
    if (!isRecord(sealed)) throw new Error('검토 기록을 읽을 수 없습니다.')
    for (const [source, ext, key] of [['sheet.png', '.png', 'pngSha256'], ['draft.aseprite', '.aseprite', 'asepriteSha256']] as const) {
      const to = join(destination, view.spec.motion + ext)
      // Exclusive copy closes the overwrite race with an editor or another job.
      copyFileSync(join(dir, source), to, constants.COPYFILE_EXCL)
      created.push(to)
      if (hash(readFileSync(to)) !== sealed[key]) throw new Error('등록하는 동안 작업 파일이 바뀌었습니다. 다시 검토해 주세요.')
    }
    writeJsonAtomic(file, { ...raw, motions })
    // Manifest is the commit point. A failure to write the receipt must not remove a registered clip.
    created.length = 0
    try {
      writeJsonAtomic(join(dir, 'published.json'), { version: 1, at: new Date().toISOString(), motion: view.spec.motion })
    } catch {
      // Registration already succeeded. Report it accurately even if the history receipt cannot be written.
    }
    return { ok: true, id }
  } catch (error) {
    for (const file of created) rmSync(file, { force: true })
    return failure(error)
  }
}

export function animationWorkFile(game: string, asset: string, id: string): string {
  const dir = directory(game, asset, id)
  const spec = specAt(dir)
  if (spec.asset !== asset || spec.id !== id) throw new Error('요청 소유자가 다릅니다.')
  const file = assetFile(game, join(dir, 'draft.aseprite'))
  if (!file || !lstatSync(file).isFile()) throw new Error('아직 Aseprite 작업 파일이 없습니다.')
  return file
}
