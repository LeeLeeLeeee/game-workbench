P1 1건, P2 2건, P3 1건

## P1. 정상 제작을 거치면 01 디자인과 02 변환 결과를 다시 비교할 수 없습니다

02 변환에 성공하면 제작 도구가 곧바로 03 정리를 실행합니다. 이후 `mouse_3` 저장본에서 ‘픽셀 그림’을 열면 화면은 04 손질을 선택합니다. 이때 비교할 수 있는 조합은 02↔04와 01↔04뿐이고, ‘자동 검사 주의’에서도 02에 기록된 밀도 경고가 빠집니다. 기존 E2E는 02를 수동으로 `needs_review`에 두고 03과 04를 비워서 이 경로를 놓칩니다. [pixel.py 1057행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/pixel.py:1057) · [Progress.tsx 321행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/Progress.tsx:321) · [maker-preview.spec.ts 150행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/maker-preview.spec.ts:150)

‘픽셀 그림’에서 완료된 02 변환 결과를 선택하면 01↔02 비교와 02 경고를 함께 보여 주세요. 02·03이 완료되고 04가 확정을 기다리는 상태에서 이 경로를 시험하면 됩니다.

## P2. 분할선에 초점이 있을 때 Enter를 누르면 손질본이 확정됩니다

확정 가능한 04 화면에서 Tab으로 분할선에 이동해 방향키로 위치를 조절한 뒤 Enter를 누르는 경로입니다. 분할선은 Enter를 처리하지 않고, 화면의 전역 단축키는 `div[role="slider"]`를 예외로 두지 않아 `makerConfirm`을 호출합니다. 분할선에 초점이 있는 동안 Enter가 확정 단축키로 전달되지 않게 하고, 같은 키 순서에서 확정 요청이 0건인지 검사해 주세요. [PixelComparison.tsx 83행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/PixelComparison.tsx:83) · [decisionKeys.ts 19행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/ui/decisionKeys.ts:19) · [Progress.tsx 608행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/Progress.tsx:608)

## P2. 그림을 읽는 동안 좌표가 있는 경고에도 ‘그림 위치 없음’이 표시됩니다

유효한 `cells`가 있는 04를 처음 열면, 세 PNG를 읽는 동안 기존 세 칸 비교 화면이 먼저 나타납니다. 이때 경고에는 ‘그림 위치 없음’이 표시됩니다. 읽기가 끝나면 본문은 분할 캔버스로, 같은 경고 행은 ‘위치 보기’ 버튼으로 바뀝니다. 로딩 중에도 분할 캔버스와 경고 행의 자리를 확보하고, 좌표 검사가 끝난 뒤 버튼이나 ‘그림 위치 없음’을 표시해 주세요. [comparisonImages.ts 45행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/comparisonImages.ts:45) · [Progress.tsx 340행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/Progress.tsx:340) · [Progress.tsx 792행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/maker/Progress.tsx:792)

## P3. 정렬 시험은 가로 중앙 대신 왼쪽 끝을 맞춰도 통과합니다

시험에 쓰는 실루엣은 01이 160×120, 02가 32×24입니다. 01의 높이를 5분의 1로 줄이면 폭도 정확히 32가 되므로, 왼쪽 끝만 맞추는 구현도 현재 좌표 검사를 통과합니다. 두 실루엣의 가로세로비를 다르게 두고, 높이를 맞춘 뒤에도 01의 비율이 유지되고 두 가로 중앙이 일치하는지 검사해 주세요. [maker-preview.spec.ts 141행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/maker-preview.spec.ts:141) · [좌표 단언 172행](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/maker-preview.spec.ts:172)

## 확인한 동작

- **직접 통과** — Node·렌더러 타입 검사 2개와 `git diff --check`가 통과했습니다. `mouse_3`의 01·02 PNG로 정렬 함수를 실행해 균일 축소와 가로 중앙 일치를 확인했습니다. 높이를 맞춘 같은 배치에서 아래쪽과 세로 중앙도 모두 일치했습니다.
- **경고 좌표** — 2×2 외곽선 경고에서 범위 밖 좌표 제외, 1×1 외톨이 칸 표시, 좌표 없는 옛 경고 제외, 위치를 제공하지 않는 밀도 검사 제외까지 4가지가 통과했습니다.
- **저장본과 화면 코드** — `mouse_3` 저장본에서 ‘픽셀 그림’이 04를 선택하고 02에는 밀도 경고가 남아 있음을 직접 확인했습니다. 코드상 02와 04는 같은 원점과 배율을 쓰고, 분할선 드래그는 가림 경계만 바꿉니다. 비교와 경고 표시 경로는 기존 PNG·검사 JSON을 읽기만 합니다. 리뷰 전후 작업 트리는 깨끗했습니다.
- **실행 제한** — Vitest는 임시 폴더 생성 권한이 없어 4개 파일 모두 수집 전에 중단됐습니다. 실행된 단위 시험은 0건입니다. Electron E2E도 실행하지 않아 드래그·1배 전환·밝고 어두운 배경 전환과 1440×960 화면 넘침은 직접 확인하지 못했습니다. 구현 노트의 별도 실행 결과는 단위 174개와 E2E 56개 통과, 실패·건너뜀 각 0개입니다. [W12-P1 구현 노트](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W12-P1.md)