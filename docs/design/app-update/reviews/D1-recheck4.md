P1 0건, P2 0건, P3 0건

리뷰 1(claude-a-2, Opus) · D1 마지막 수정 확인 · 브랜치 `app/w3-d1`, 커밋 eab50ad(기준 1f2a94c). 범위는 셋입니다. (1) 리드가 고른 astra의 네 건이 고쳐졌는지, (2) 방어 범위 안에서 게임 파일을 잘못 지우거나 덮는 새 경로가 생겼는지, (3) `any`. 3b로 넘긴 건은 보지 않았습니다. 시험은 두 게임을 임시 HOME에 복사해서만 했습니다.

## (1) 네 건: 모두 고쳐짐

| 건 | 확인 |
|---|---|
| 0바이트 폴더 식별 파일이 복원을 막음 | 빈 폴더 회수 단계에서 식별 파일을 읽지 못하면 폴더를 만든 증거로 쓰지 않습니다. 그 폴더는 남기고 다음으로 넘어갑니다(`recoverLocked`의 `try { registrationJson(...) } catch { continue }`). 시험 `re-registers after interruption creating a pose folder %s` 통과 |
| 재사용한 빈 하위 폴더가 사라지거나 교체되면 복원 실패 | 최상위 폴더에만 있던 `detached` 규칙을 하위 폴더에도 씁니다(`detachedChildren`, `inDetachedChild`). 시험 `recovers when a reused pose folder was %s once no published pose remains` 통과(사라짐, 교체, 게시 뒤 지움, 게시 파일과 함께 옮김) |
| 앱 전용 이름과 겹치는 계약 경로 | `contractPathProblem`이 경로의 각 조각을 NFC로 정규화하고 소문자로 바꿔 `.workbench-registration`, `.workbench`와 비교합니다. 계약의 목적지와 원본 양쪽에서 막아 미리보기와 등록이 쓰기 전에 `blocked`가 됩니다. 시험 `rejects the reserved contract path %s before writing` 통과 |
| `asset.json`을 읽은 바이트의 해시 | 포즈 목록을 해석한 바로 그 바이트를 계약(`outputContract`의 `readManifest`), v1 이전(`previewLegacyRegistration`), 최초 등록의 프레임 설정(`readAssetLayout(dir, bytes)`)에 같이 씁니다. 그 해시(`makerLayoutHash`)를 쓰기 시작 전과 v2 기록 확정 직전에 확인합니다. 시험 `stops before writing if the maker asset.json changes immediately after its pose list is read` 통과 |

## (2) 새 경로: 없음

**"증거 없음이면 폴더를 남기고 일지를 닫음".** 이 규칙은 마지막의 빈 폴더 회수(`rmdirSync`)에만 걸립니다. 증거가 없으면 지우지 않는 쪽으로만 바뀌었습니다. 게시 파일의 되돌리기는 그 앞의 파일 반복에서 끝나므로, 이 규칙으로 게시 파일을 놓치지 않습니다.

**"게시 파일이 없으면 이어 감".** 하위 폴더가 `detached`로 판정되려면 두 조건이 모두 필요합니다. 최초 등록이어야 하고, 그 폴더의 식별자가 일지와 달라야 합니다. 그리고 폴더가 없거나, 숨김 파일과 바로가기까지 없는 빈 폴더여야 합니다. 그 아래의 파일마다 다시 세 가지를 확인합니다.
- `before === null`이어야 합니다(최초 등록이라 원본이 없음).
- 게임 경로가 비어 있어야 합니다.
- 준비본의 링크 수가 앱의 비공개 링크 수와 같아야 합니다.

셋 중 하나라도 어긋나면 멈춥니다. 그래서 다음 세 경우가 모두 막힙니다.
- 게시 파일이 옮겨진 폴더에 살아 있는 경우: 링크 수가 하나 늘어 멈춥니다.
- 교체한 폴더에 무엇이 들어 있는 경우: 빈 폴더가 아니라 `detached`가 아니고, 보통 경로의 폴더 식별자 검사에서 멈춥니다.
- 다른 파일이 그 자리를 차지한 경우: 게임 경로가 비어 있지 않아 멈춥니다.

"게시 파일과 함께 옮김" 시험이 이 경우를 직접 봅니다. 옮긴 폴더에 게시 파일이 있는 동안에는 복원이 멈추고, 그 폴더가 없어진 뒤에만 복원과 재등록이 됩니다. `detached`로 본 하위 폴더 아래 파일은 되돌리기와 폴더 회수 모두에서 건너뛰므로, 이 경로에서 앱이 지우는 것은 없습니다.

## (3) `any`

커밋 eab50ad에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- 두 게임을 `.git`과 `.godot`를 빼고 scratchpad의 임시 HOME에 복사했습니다. `HOME=<복사본> WB_REGISTRATION_GAMES=1`, 시간대 KST, 실제 `/bin/ps`로 돌렸습니다.
- vitest 12개 파일 197개 중 196개 통과, 1개 건너뜀(worktree에 구버전 파일을 만들어야 하는 `WB_D1_OLD_TRANSFER` 비교라 돌리지 않음).
- `test_registration`은 `/usr/bin/python3`와 `python3` 모두 통과했습니다.
- 시험 전후로 복사본의 모든 파일 SHA-256이 같았습니다. worktree `git status`도 깨끗했습니다.
