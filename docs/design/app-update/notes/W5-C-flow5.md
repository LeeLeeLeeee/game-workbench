# 흐름 확인 5 · 등록 화면

[흐름 확인 5](../reviews/W5-flow5.md)의 1·2·4·5·6번을 `app/w5-c-flow5`에 반영했습니다. 기준 커밋은 `cff5d39`입니다.

- 등록 기록을 옮긴 뒤 파일 선택이 남으면 제작 화면에서 바로 고를 수 있습니다. 머리 줄에 이전이 끝났고 새 파일은 아직 게임에 들어가지 않았다고 적었습니다.
- 보관하고 교체한 파일은 결과에 ‘교체 · 옛 파일은 보관본으로’라고 표시합니다. 보관본 목록에는 파일 이름, 저장 위치, 열기 버튼이 남습니다.
- 같은 크기의 두 PNG는 색 또는 투명도가 달라진 픽셀 수를 보여줍니다. 크기가 다르거나 한쪽 그림을 읽을 수 없으면 그 이유를 표시합니다.
- 게임 그림을 유지하는 버튼과 옛 그림을 보관한 뒤 새 그림으로 바꾸는 버튼에 각각의 결과를 적었습니다. 마지막 제작 단계를 확정한 뒤 옛 기록을 옮겨야 하면 ‘등록 기록 이전’ 버튼을 누르라고 안내합니다.

## 수정한 파일

- `app/src/main/assets/transfer.ts`, `app/src/main/maker/finish.ts`
- `app/src/shared/contracts/api.ts`, `app/src/shared/contracts/maker.ts`
- `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/maker/progress/RegistrationBackups.tsx`, `app/src/renderer/todo/TodoTab.tsx`
- `app/tests/e2e/asset-registration.spec.ts`, `app/tests/e2e/maker-wall.spec.ts`, `app/tests/e2e/map-registration-notice.spec.ts`
- `docs/design/app-update/notes/W5-C-flow5.md`

## 시험 결과

Electron 화면 시험은 `WB_REGISTRATION_GAMES=1`로 실행했습니다. 이전 직후 게임 파일이 그대로인지 확인하고, 교체한 뒤에는 새 게임 파일과 보관본의 바이트를 확인했습니다. 벽 세트 화면에서는 86픽셀을 바꿔 표시 수를 확인했습니다.

| 시험 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| `asset-registration.spec.ts` | 9 | 0 | 0 |
| `maker-wall.spec.ts` | 1 | 0 | 0 |
| `map-registration-notice.spec.ts` | 5 | 0 | 0 |
| `todo.spec.ts` | 9 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |
| `npx electron-vite build` | 1 | 0 | 0 |
| 등록·할 일·에셋 목록 단위 시험(재실행 포함) | 298 | 0 | 1 |

단위 시험은 `WB_REGISTRATION_GAMES=1 npx vitest run registration todo codex-assets-overview --maxWorkers=2 --testTimeout=30000`로 실행했습니다. 이 실행에서 에셋 목록 조합 시험 한 건만 60초 제한에 걸렸고, 해당 시험을 단독으로 다시 돌려 47초에 통과했습니다. 옛 등록기를 실행하는 시험 한 건은 `WB_D1_OLD_TRANSFER`를 설정하지 않아 건너뛰었습니다.
