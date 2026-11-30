# Wave 5 C · 벽 세트 등록

## 세 번째 리뷰 반영

- `app/src/main/assets/registrationState.ts`, `app/src/main/assets/staticRegistration.ts`. 벽 PNG의 유지 결정에 게임 파일과 제작 파일의 해시를 각각 기록한다. 한쪽이라도 바뀌고 두 파일이 서로 다르면 다시 고른다. 게임 PNG를 읽을 수 없어도 원래 바이트를 보관하고 제작본으로 교체할 수 있다. 게임 해시가 없는 이전 유지 기록은 현재 게임 파일과 제작본이 다를 때 다시 확인한다.
- `app/src/main/assets/registrationState.ts`. v1 이전 미리보기에서 파일 해시가 없어 인수 근거를 확인할 수 없는 벽 출력에 “옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다”를 표시한다.
- `app/src/main/assets/aseprite.ts`. 벽 세트의 이미지 목록에서 `walls`, `walls-low`, `alternate`를 선택하면 각각 같은 이름의 게임 PNG를 연다.
- `app/tests/unit/wall-registration.test.ts`, `app/tests/e2e/maker-wall.spec.ts`. 게임 PNG를 수정해 유지를 선택한 뒤 제작 PNG는 그대로 두고 게임 PNG만 손상시킨다. 교체를 승인하면 보관본에 손상된 바이트가 그대로 있고 게임 PNG가 제작본과 일치하는지 확인한다. 단위 시험은 두 번째 정상 편집에도 선택지가 다시 뜨는지, Aseprite가 선택한 PNG 경로를 받는지, v1 파일에 보존 이유가 나오는지 확인한다.
- `app/tests/e2e/map-registration-notice.spec.ts`. 맵을 다시 넣은 뒤 할 일 탭을 열고 목록이 보이는지 확인한다. 그 목록 안에서 게시한 방의 행이 사라졌는지 검사한다.

## 시험

`ea48baa`에 시험 변경만 얹었을 때 벽 단위 시험은 13건 통과, 3건 실패, 0건 건너뜀이다. Electron의 벽·맵 화면 시험은 5건 통과, 1건 실패, 0건 건너뜀이다. 벽 화면 시험은 유지한 게임 PNG를 손상시킨 뒤 할 일에 교체 항목이 나타나지 않아 실패했다.

| 수정 후 실행 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| 벽 등록 단위 시험 | 16 | 0 | 0 |
| 등록, 에셋 목록, 할 일 관련 단위 시험 10개 파일 | 257 | 1 | 1 |
| 에셋 목록 전수 검사 단독 재실행 | 1 | 0 | 10 |
| Electron `maker-wall`, `asset-registration`, `map-registration-notice`, `room-editor` 전체 재실행 | 21 | 0 | 0 |
| `npm run typecheck` | 1 | 0 | 0 |
| `npx electron-vite build` | 1 | 0 | 0 |

단위 시험 묶음과 Electron 화면 시험은 `WB_REGISTRATION_GAMES=1`로 실행했다. `codex-assets-overview.test.ts`의 조합 전수 검사는 묶음 실행과 첫 단독 실행에서 60초 제한을 넘겼고, 같은 시간 제한으로 다시 실행했을 때 통과했다. 위 표의 단독 실행에서 건너뛴 10건은 묶음 실행에서 이미 통과했다. 재실행을 합산하면 단위 시험은 258건 통과, 0건 실패, 1건 건너뜀이다. 건너뛴 1건은 `WB_D1_OLD_TRANSFER`가 필요한 옛 등록기 비교다.

첫 Electron 실행은 20건 통과, 1건 실패, 0건 건너뜀이다. 벽 제작 중 `touch.py` 호출이 실패했고, 벽 시험 단독 재실행과 전체 재실행은 통과했다.
