# 26-3 최종 리뷰

합치기 전 꼭 고칠 것 0건, 넘길 것 1건. `main` `03273aa0`에 `app/w26-3` `a4eba28b`를 합친 t10의 `06e9de47`에서 확인했습니다.

## 합치기 전 꼭 고칠 것

없음.

## 넘길 것

1. 제작 아키텍처 문서가 사라진 설정 화면을 가리킵니다. `docs/character-maker-architecture.md:276`과 `:904`는 `KIND_SCREENS`가 설정 화면과 기준 정보를 그린다고 설명합니다. `:948`, `:966`, `:1003`에도 이전 설정 화면 설명이 남아 있습니다. 지금 상세 설정 화면은 캐릭터의 `SkeletonEditor`만 그립니다. 이미 작업 노트에서 넘긴 항목이며, 문서를 맞출 때 `:904`의 표도 함께 고치면 됩니다.

## 확인한 경로

- **화면과 CSS.** 삭제한 선택자를 렌더러의 클래스 문자열과 실행 중 조합하는 이름까지 대조했습니다. 삭제한 `.memo`는 메모 변수나 속성명으로만 검색됐습니다. 등록 에셋의 「이 방으로 새 방」은 `app/src/renderer/assets/AssetsTab.tsx:662`에서 넘기는 단추로 열리고, 제작 중인 방은 `app/src/renderer/assets/home/AssetPage.tsx:77`의 `onRoomCreated`로 엽니다. 지운 04 단계의 맵 갈래는 맵 작업 순서에 04가 없어 도달하지 않습니다. `app/src/shared/rules/workflowRules.json:10`, `app/src/renderer/assets/maker/Progress.tsx:417`.
- **IPC와 가짜 `window.wb`.** 실제 앱은 `makerReadRoomDoodle`을 preload에서 항상 제공하고 main에 같은 이름으로 처리기를 등록합니다. `app/src/preload/index.ts:133`, `app/src/shared/ipc.ts:125`, `app/src/main/maker/ipc.ts:173`. `943c2433`이 두 단위 시험에 더한 미완료 Promise는 낙서를 불러오기 전의 화면을 유지합니다. 겹쳐 보기와 늦은 응답은 `app/tests/e2e/room-doodle-review.spec.ts:198`과 `:242`에서 확인합니다. 삭제한 재질 등록 별칭 세 개는 같은 함수의 다른 이름이었고 시험도 같은 함수를 부릅니다.
- **도구 호출.** RUNBOOK과 현재 동작 지침에서 `rig2d.py build`를 쓰는 절차를 찾지 못했습니다. `rig-build`의 생산 코드 호출처는 그 명령뿐이었습니다. `motion_check.py`는 읽는 곳을 찾지 못한 `play.gif`만 생성하지 않으며 검사 결과, 피드백, 비교 시트를 계속 씁니다. `tools/animate/PART_RIG.md:93`, `tools/animate/motion_check.py:920`. partrig는 실제로 쓰는 `checks.run`, `colour.check`를 동적으로 불러오며 MCP의 `palette_reorder`도 그대로 연결됩니다. `tools/partrig/partrig/bridge.py:73`, `tools/partrig/partrig/tools.py:332`. 제작과 애니메이션의 사람 검토는 모두 단계 이름을 넘깁니다. `tools/make/status.py:1130`, `tools/animate/clip_pkg/review.py:368`.

## 시험

| 확인 | 결과 |
| --- | --- |
| `npm run typecheck` | 통과 |
| `npm run build` | 통과 |
| 관련 단위 시험 16파일 | 371건 통과, 3건 건너뜀 |
| 관련 Python 시험 16파일 | 443건 통과, 하위 시험 12건 통과 |

단위 시험은 제작 설정과 검토, 등록, 방 낙서, MCP, Aseprite 브리지 관련 파일을 골라 돌렸습니다. Python은 `tools/animate`, `tools/make`, `tools/partrig`에서 변경에 걸린 파일을 골랐습니다. 화면은 코드와 기존 시험의 확인 항목을 읽어 대조했습니다.
