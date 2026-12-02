P1 0건, P2 2건, P3 4건

`app/w14-2b`의 `cfe80e00..cae48243`을 리뷰했습니다. 배포 제외 진단이 실행용 그림을 제외 필터에 넣는 경우를 재현했습니다. 등록 복구에서는 외부 편집기의 저장 시점에 따라 저장본을 잃거나 검사 파일이 남았습니다.

### P2 1. 스크립트가 다른 폴더를 기준으로 조합한 상대 경로를 잘못 판정합니다

`scripts/game.gd`에서 캐릭터의 `06-parts` 경로에 `../04-touch/base.png`를 붙여 읽으면 게임은 해당 캐릭터의 그림을 엽니다. 진단은 이 경로를 `scripts/` 기준으로 계산한 뒤 참조 검사를 끝내므로, 실제로 읽는 그림이 제외 필터에 들어갑니다. `rig.json`처럼 기준 폴더가 정해진 필드에서만 상대 경로를 확정하고, 스크립트에서 기준을 알 수 없으면 해당 그림을 배포에 남겨야 합니다. [exportExclusions.ts:123](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/exportExclusions.ts:123)

### P2 2. 게임이 읽는 JSON이나 CSV 안의 그림 경로를 놓칩니다

게임이 `04-touch/checks.json`을 읽고 그 안의 `res://…/04-touch/base.png`를 열도록 하면, 진단은 JSON만 배포에 남기고 그림은 제외하라고 제안합니다. `checks.json` 자체가 최초 제외 후보여서 진단이 그 내용을 읽지 않기 때문입니다. 같은 경로를 런타임 CSV에 넣어도 CSV가 검사 대상 확장자에 없어 그림을 놓칩니다. 배포에 남기는 데이터 파일의 참조까지 따라가고, 사용처를 확인할 수 없는 그림은 필터에서 빼야 합니다. [후보 파일을 건너뛰는 조건](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/exportExclusions.ts:108) · [확장자 조건](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/exportExclusions.ts:117)

### P3 1. 마지막 해시 확인 뒤에 편집기가 저장하면 그 내용이 사라집니다

편집기가 게임 폴더의 검사 링크를 열어 둔 채 복구가 시작되는 경우입니다. 복구가 파일을 비공개 폴더로 옮겨 해시를 확인한 직후, 편집기가 열린 파일에 쓰도록 했습니다. 복구는 변경을 감지하지 못하고 그 파일을 가리키는 링크를 모두 지웠습니다. 편집기가 닫힌 뒤 저장 내용을 다시 열 수 있는 경로는 0개였습니다. 이 저장까지 지원하려면 마지막 링크를 지우기 전에 외부 쓰기가 끝났음을 보장하거나, 늦은 쓰기도 남는 비공개 보관 링크가 필요합니다. [registrationTransaction.ts:443](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:443)

### P3 2. 검사 링크 한 곳에만 덮어써도 두 폴더에 파일이 남습니다

게임 폴더와 제작 폴더에 검사 링크가 모두 생긴 뒤 게임 쪽 링크에만 덮어쓰고 복구하면, 두 폴더 모두에 `.registration-probe-*`가 남습니다. 두 링크가 같은 파일을 가리켜 복구가 양쪽 모두를 외부 저장본으로 판정합니다. 검사할 폴더마다 독립된 원본을 쓰고, 두 번째 링크까지 만든 상태에서 한쪽만 수정하는 시험을 추가해야 합니다. [링크 생성](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:622) · [저장본 복원](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:429)

### P3 3. 첫 일지 기록 전과 `restored` 기록 직후에 종료하면 비공개 작업물이 남습니다

비공개 검사 원본을 만든 뒤 첫 일지를 쓰기 전에 종료하면, 다시 열 때 일지가 없어 검사 원본을 찾지 않습니다. 반대쪽 끝에서는 `restored`를 쓴 직후 작업 폴더 삭제를 끊어 보니, 폴더가 남아 있는데도 미완료 작업 조회 결과가 비었습니다. 두 경우 모두 공개 게임 파일은 보존되지만 비공개 작업물을 정리할 기회를 잃습니다. 시작 전 준비물과 삭제 대기 작업을 재시작 시 식별할 수 있게 하고, 외부 저장본을 일부러 보관한 경우와 구분해야 합니다. [첫 일지 기록 전](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:607) · [완료 기록과 삭제 순서](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:465) · [미완료 조회 조건](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationState.ts:190)

### P3 4. PCK 시험이 05·06단계 작업 JSON의 배포 누출을 놓칩니다

기준 커밋의 시험은 게임 복사본에서 `05-*`와 `06-parts`의 JSON을 찾아 PCK에 없는지 검사했습니다. 이번 변경은 `04-touch`만 수집합니다. 두 게임의 고정 커밋에 실제 05·06단계 제외 필터가 있으므로, 이 필터를 지워 작업 JSON이 배포되어도 현재 시험은 잡지 못합니다. 기존 프리셋으로 만든 PCK와 제안 필터를 적용한 PCK 양쪽에서 해당 JSON의 부재를 다시 검사해야 합니다. [registration-export.test.ts:170](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/tests/godot/registration-export.test.ts:170)

### 확인한 동작

- **배포 진단**은 실제 진단 함수를 메모리 파일시스템에서 실행해 5건 중 2건 통과, 3건 실패, 건너뜀 0건이었습니다. 참조가 없는 그림과 스크립트가 절대 경로로 직접 읽는 그림은 올바르게 판정했습니다. 실패는 위의 상대 경로, JSON 간접 참조, CSV 참조 각 1건입니다. 다섯 경우 모두 `export_presets.cfg`의 내용은 그대로였고, 화면의 복사 버튼도 클립보드에만 씁니다. [ExportExclusions.tsx:26](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/settings/ExportExclusions.tsx:26)
- **검사 링크 회수**는 같은 환경에서 4건 중 정상 정리 1건 통과, 외부 저장 및 중단 사례 3건 실패, 건너뜀 0건이었습니다. 코드상 첫 공개 링크는 `probing` 일지를 디스크에 반영한 뒤 만듭니다. 디스크 오류를 주입한 별도 3건에서는 `ENOTSUP`·`EOPNOTSUPP`를 하드 링크 미지원으로, `EXDEV`를 다른 볼륨으로 구분하고 대상 경로를 표시했습니다. 실제 ExFAT·FAT32·별도 APFS 시험 3건은 작업 노트에 통과로 기록돼 있습니다. [작업 노트](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/docs/design/app-update/notes/W14-fix-2B.md)
- **`override.cfg`**는 스냅숏을 찍은 뒤 `--import` 직전에 만들고 `finally`에서 지웁니다. 가져오기가 실패하면 내보내기에 도달하지 않고, 성공하면 파일이 사라졌는지 확인한 뒤 두 PCK를 만듭니다. [registration-export.test.ts:154](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/tests/godot/registration-export.test.ts:154)
- **`run-all`**은 시작할 때 표시하는 네 단계의 범위와 제외 조건이 실제 실행 인자와 일치합니다. 단계 실행기를 직접 돌려 단계별 시간과 결과 표를 확인했습니다. 첫 단계를 시간 초과시켜도 다음 단계를 실행했고 최종 종료 코드 `1`을 유지했습니다. `npm run typecheck`와 `git diff --check`도 통과했습니다. [run-all.mjs:146](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/tests/run-all.mjs:146)
- **2A 통합 사항**으로, 현재 다시 열기 경로는 `prepared`만 자동 복구합니다. `probing`까지 포함하는 변경은 요청대로 2B 건수에서 제외했습니다. [transfer.ts:222](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/transfer.ts:222)
- 이번 환경은 읽기 전용이어서 실제 디스크 이미지, Godot PCK, Electron E2E와 전체 시험은 재실행하지 않았습니다. 코드와 게임 복사본은 수정하지 않았으며, 리뷰는 이 답변으로 남깁니다.