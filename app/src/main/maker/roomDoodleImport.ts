import { parseManifest } from '../../shared/maker/files'
import type { RoomDoodleImport } from '../../shared/maker/roomDoodleImport'
import { registrationBytes } from '../assets/registrationOutput'
import { sha256 } from '../infra/jsonStore'
import { readRoomDoodleRequestFiles } from './roomDoodle'
import type { MakeStore } from './ports'

export function readRoomDoodleImport(game: string, store: MakeStore, name: string, maker: string): RoomDoodleImport | undefined {
  try {
    const bytes = registrationBytes(game, `${maker}/requests/manifest.json`)
    if (!bytes) return
    const parsed = parseManifest(JSON.parse(bytes.toString('utf8')))
    if (!parsed.ok) return { reason: '보낸 낙서 판을 확인할 수 없습니다. 요청 목록 파일을 확인하세요.' }
    const manifest = parsed.value
    const attachment = manifest.roomDoodle
    if (!attachment) return
    const revision = attachment.revision
    const status = store.readStatus(name)
    const manifestSha256 = sha256(bytes)
    if (manifest.char !== name || status?.char !== name || status.manifestSha256 !== manifestSha256) {
      return { revision, reason: '요청 목록이 05 배치 초안에 쓰인 요청과 다릅니다.' }
    }
    if (status.steps['05-map']?.state !== 'done') {
      return { revision, reason: '05 배치 초안을 확정한 뒤 보낸 판을 가져올 수 있습니다.' }
    }
    try {
      const { snapshot } = readRoomDoodleRequestFiles(store, name, attachment)
      return { snapshot, manifestSha256 }
    } catch {
      return { revision, reason: '보낸 낙서나 배치 참고 그림 파일이 없거나 저장한 내용과 다릅니다.' }
    }
  } catch {
    return { reason: '보낸 낙서 판을 확인할 수 없습니다. 요청 목록과 진행 기록을 확인하세요.' }
  }
}
