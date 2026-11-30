import type { MakerRegistrationBackup } from '../../../../shared/contracts/maker'
import { Button } from '../../../ui'

export function RegistrationBackups({ gameId, backups, replacements = [] }: {
  gameId: string
  backups: MakerRegistrationBackup[]
  replacements?: MakerRegistrationBackup[]
}) {
  if (backups.length === 0) return null
  return <section className="review-section" aria-label="게임 원본 보관본">
    <h3>게임 원본 보관본</h3>
    <ul>{backups.map(({ path, backup }) => <li key={backup}>
      <p><code>{path}</code>{replacements.some(replacement => replacement.backup === backup) && ' · 교체 · 옛 파일은 보관본으로'}</p>
      <p><code>{backup}</code></p>
      <Button onClick={() => void window.wb.revealInFinder(gameId, backup)}>{path} 보관본 열기</Button>
    </li>)}</ul>
  </section>
}
