# Wave 26 poteto-mode 검수 모음

기준 판 main 8cf990a1. pstack의 poteto-mode와 thermo-nuclear-code-quality-review 기준으로 네 구역을 동시에 읽었습니다. 코드는 고치지 않았습니다.

| 구역 | 맡은 이 | 보고서 | 꼭 고칠 것 | 리팩터링 | 죽은 코드 | 확인 방법 |
|---|---|---|---|---|---|---|
| `app/src/main` | codex-a | `w26-poteto-main.md` | 5 | 6 | 3 | 코드 경로를 읽어 확인, 관련 단위 367건 통과 |
| `app/src/shared`, preload, IPC 계약 | codex-b | `w26-poteto-shared.md` | 2 | 6 | 3 | 공용 함수를 불러 재현 |
| `app/src/renderer` | claude-a | `w26-poteto-renderer.md` | 10 | 10 | 8 | 코드 경로를 직접 따라감, 앱과 시험은 돌리지 않음 |
| `tools/` | 리드의 Claude 하위 에이전트 | `w26-poteto-tools.md` | 10 | 10 | 10 | 꼭 고칠 것 1–6 재현, make 922·animate 66·partrig 126 시험 통과 |

`tools/`는 처음에 agy에게 맡겼다가 사용자 지시로 멈췄습니다. agy가 남긴 판(86fb0135)은 쓰지 않고 Claude 결과로 바꿨습니다(5fac1e4f).

## 꼭 고칠 것 27건을 세 묶음으로

### 가. 평소 작업에서 바로 막히거나 틀리는 것 (모두 S, 한 건 M)

| 구역 | 항목 | 크기 | 동작 변경 |
|---|---|---|---|
| tools 1 | 앱 「실행」의 Claude Code가 벽 세트 마무리(`wall.py`)를 돌리지 못함. 허용 목록 두 곳(`tools/agent/run`, `launch.ts`)에 없음, exit 126 재현 | S | |
| tools 9 | `gen.sh`가 그림 생성 실패를 성공으로 보고 | S | |
| tools 5 | `motion_check`가 죽으면 `rigplan`·`rigbuild`가 지난번 검사 결과를 이번 것으로 돌려줌 | S | |
| main 5 | 해시 폴더의 첫 요청이 망가지면 같은 에셋의 다른 동작 요청이 할 일과 「모두 실행」에서 빠짐 | S | |
| renderer 1 | 깨진 스킬 파일을 고치고 돌아오면 창 전체가 빈 화면(훅 순서, `SkillSheet.tsx:287`·`:328`) | S | |
| renderer 2 | 방 편집기 「바닥 무늬 다시 섞기」만 잠금을 무시하고 저장 | S | |
| renderer 3 | 「여러 개 한꺼번에 만들기」 도중 줄을 고치면 끝날 때 엉뚱한 줄이 지워짐 | S | 예 (진행 중 입력 잠금) |
| renderer 4 | 값을 고친 직후 「이 값으로 확정」을 누르면 늦게 도는 자동 저장이 확정한 값을 덮어씀 | S | |
| renderer 8 | AI가 연 실험이 앱을 끌 때까지 모든 스킬 화면 입구를 가로챔 | S | |
| renderer 9 | 에셋 화면에서 다시 만들면 자동 실행 실패 알림이 사라짐 | S | |
| renderer 10 | 「붙일 수 있는지」 확인이 한 번 실패하면 오류 글이 계속 남음 | S | |
| shared 2 | 왕복 경로의 전체 시간을 1ms로 줄이면 경로가 제자리로 뭉쳐 「다시 그리라」 거절 | S | 예 (시간 입력에 이유) |
| shared 1 | 실험 중 근접 스킬을 투사체로 바꾸면 합친 값이 확정 단계에서야 거절 | M | 예 (충돌로 표시) |

### 나. 손수정과 확정한 결과가 사라지거나 반쯤 쓰이는 것

| 구역 | 항목 | 크기 |
|---|---|---|
| tools 2 | 재질 작업 그림(`05-material/tiles.png`)의 손수정이 두 경로로 사라짐(`material_tile.py:92`가 매번 다시 씀, `status.py:462` 보관 규칙이 타일셋에만) | S |
| tools 4 | `status.start`가 확정한 단계를 running으로 되돌려 확정한 결과를 덮을 수 있음 | S |
| tools 7 | 이어서 하기로 남긴 04 손질을 앞 단계 다시 요청이 보관하지 않음 | S |
| tools 8 | `touch.py` 외곽선 다듬기가 기록하지 않은 Aseprite 저장을 확인하지 않음 | S |
| tools 3 | 애니메이션 `--restart`가 새 작업본을 검증하기 전에 기존 `draft.aseprite`를 치움 | M |
| tools 6 | `apply_decisions`가 파일을 먼저 옮기고 상태는 끝에 한 번만 저장(중간에 멈추면 어긋남) | M |
| tools 10 | 사람이 고치는 파일과 다른 단계가 읽는 결과를 제자리에 직접 씀(원자적 쓰기 도우미는 JSON용 하나, 이미지 `.save(` 98곳) | M |
| main 2 | 뼈대 변경을 거절해도 `spec.json`이 먼저 바뀔 수 있음 | M |
| main 3 | 동작 등록 뒤 자동 정리가 그 사이 손으로 저장한 대안 작업본을 휴지통으로 보낼 수 있음 | M |
| main 4 | 방 초안 복구가 같은 색으로 다시 칠한 수동 지정 기록을 덮음 | M |
| main 1 | 동작 등록 중 앱이 닫히면 다음 등록이 막히거나 영수증이 사라짐 | L |
| renderer 5 | 고칠 곳 표시 창이 Esc나 「닫기」에 저장하지 않은 표시를 말없이 버림 | S, 동작 변경 |
| renderer 6 | 제작 단계 탭을 오가면 보내지 않은 관절·프롭·부위 수정이 사라짐 | M, 동작 변경 |

### 다. gym

| 구역 | 항목 | 크기 |
|---|---|---|
| renderer 7 | 스킬·피격 실험에서 피격자를 바꾸면 닫힌 그림을 그리다 예외 | S |

## 리팩터링과 죽은 코드에서 먼저 할 것

뺄셈부터 합니다(principle-subtract-before-you-add). 위험이 낮고 읽을 양이 바로 줄어듭니다.

- **죽은 코드:** renderer의 캐릭터 밖 `setup`과 종류별 `facts` 약 460줄, 쓰이지 않는 CSS 약 350줄, 자기 파일 안에서만 쓰는 export 약 45개. tools의 partrig colour Aseprite 모듈 497줄(시험만 씀), 부르는 곳 없는 `rig2d.py build` → `build.lua` 사슬, 호출자 0인 정의(`best_of`, `tile_bytes` 등). main의 안 쓰는 가져오기 5개와 시험만 부르는 옛 재질 등록 이름 3개.
- **한 곳으로 모으기:** 허용 도구 목록(tools R5, 가-tools 1을 다시 못 빠지게), tools의 공용 쓰기·해시·잠금 도우미(`tools/_common`, 지금 각각 5·5·4·3벌, 나-묶음 tools 3·6·10과 함께), renderer의 저장 큐 두 벌과 손으로 짠 읽기 훅(`useWorkbenchQuery`로).
- **큰 파일 나누기는 고칠 때 함께:** `status.py` 1273줄(커밋 45개로 tools에서 가장 자주 바뀜, 결정 처리를 계획 함수와 수정 종류 표로), `pixel.py` 1220줄, `RoomEditor.tsx` 2237줄, `AnimationPanel.tsx` 1277줄, `Progress.tsx` 1200줄, `skeleton3d.ts` 1122줄, `NewAsset.tsx` 1102줄. 따로 묶음을 만들지 않고, 나-묶음이나 다음 기능이 그 파일을 고칠 때 순수 모듈부터 뺍니다.

## 고칠 때의 공통 규칙

- 고치기 전에 보고서가 적은 재현을 실패하는 시험으로 먼저 고정합니다(principle-prove-it-works, refactoring 1단계).
- 「동작 변경」 표시 항목은 화면 글과 막는 방식을 계획에 적고 고칩니다.
- 큰 파일 나누기와 죽은 코드 지우기는 동작을 바꾸지 않습니다. 단위 전체와 바뀐 파일을 부르는 E2E 파일 전체를 돌립니다.
