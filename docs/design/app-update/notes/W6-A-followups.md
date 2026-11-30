# Wave 6 방 편집 후속

## 6장 벽 세트를 10장으로 바꾸기

`refreshRoomWalls`가 번호가 유효한 벽 조각을 모두 유지해서, 6장 세트로 그린 자동 대체 조각도 계속 남았습니다. 방을 다시 넣을 때 자동 조각을 새 세트로 고르고, 작업 배치의 `wallPieceOverrides`에 기록한 손수정은 조각이 남아 있으면 유지합니다.

손수정 기록이 없는 옛 방은 현재 조각이 기존 6장 세트의 자동 선택과 일치하면 자동으로 처리합니다. 그 번호를 사용자가 직접 골랐는지는 옛 파일에서 알 수 없습니다.

등록할 때 벽 조각 기록만 추가돼도 되돌리기 이력이 지워졌습니다. 등록 앞뒤에 실제 편집 내용이 같으면 이력을 유지하도록 고쳤습니다. 등록 뒤 벽과 통행 칸을 되돌리는 화면 시험으로 확인했습니다.

`cd app && npx vitest run tests/unit/{room-editor,maker-imports,maker-maps}.test.ts` 79 통과, 실패·건너뜀 각 0. 손수정 기록이 있는 방과 없는 방 모두 작업본·게임 파일에서 왼 모서리와 두 시작 조각이 바뀌고 손수정이 남는지 확인했습니다. `npm run typecheck` 통과.

변경 파일은 `app/src/shared/maker/{map,room,roomWalls}.ts`, `app/src/main/maker/roomEditor.ts`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `app/tests/unit/room-editor.test.ts`입니다.

## 두 창에서 같은 칸의 옛 출구를 정리하기

먼저 저장한 창이 남긴 출구와 나중 창의 초안이 남긴 출구가 다르면, 복구 화면이 두 출구를 한 항목에 표시합니다. 먼저 저장한 출구를 유지하면서 다른 칸의 편집을 복구하고, 사용자가 내 값을 적용하면 그 칸의 출구를 바꿉니다.

두 선택을 단위 시험으로 확인했습니다. `room-editor`와 `maker-maps` 78건, 화면 시험 1건, typecheck가 통과했습니다. 실패·건너뜀은 각 0건입니다.
