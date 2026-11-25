// 장면 구성: what the scene is made of, and opening it in the editor.
import type { GymItemView } from '../../../shared/types'
import { Badge, Button, Icon, RichText, ValueChip } from '../../ui'

export function ConfigCard({ view, onOpenEditor }: { view: GymItemView; onOpenEditor: () => void }) {
  const { config } = view
  return (
    <div className="gym-config">
      <div className="gym-config-head">
        <span className="caption">
          <RichText value={config.summary} />
        </span>
        <Button icon={<Icon name="external" />} onClick={onOpenEditor}>
          Godot 에디터에서 장면 열기
        </Button>
      </div>
      <p className="caption">이 내용은 Godot 에디터와 코딩 에이전트에서 고칩니다. 저장하면 여기에 바로 반영됩니다.</p>
      <div>
        <table className="gym-config-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: 136 }}>
                구성
              </th>
              <th scope="col">내용</th>
              <th scope="col">상태</th>
            </tr>
          </thead>
          <tbody>
            {config.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td>
                  {row.content.length > 0 && (
                    <div>
                      <RichText value={row.content} />
                    </div>
                  )}
                  {row.chips.length > 0 && (
                    <ul className="gym-chips">
                      {row.chips.map((chip) => (
                        <li key={chip}>
                          <ValueChip>{chip}</ValueChip>
                        </li>
                      ))}
                    </ul>
                  )}
                  {row.note && (
                    <div className="caption" style={{ marginTop: row.chips.length > 0 ? 6 : 4 }}>
                      <RichText value={row.note} />
                    </div>
                  )}
                </td>
                <td>
                  {row.status && <Badge {...row.status} />}
                  {!row.status && row.statusText && <span className="caption gym-status-text-plain">{row.statusText}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
