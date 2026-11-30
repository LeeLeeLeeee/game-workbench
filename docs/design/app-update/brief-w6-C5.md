# Wave 6 구현 C · 캐릭터 등록 v2(등록 설계 5–7단계)

worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w6-c`, 브랜치 `app/w6-c`(main에서 만듦). 먼저 `brief-common.md`를 읽고 따릅니다.

## 왜

맵, 타일셋, 소품, 아이템, 벽 세트는 Wave 3–5에서 v2 등록(원본 보관, 배타적 게시, 중단 복구, 고친 파일 지키기)으로 옮겼지만 캐릭터는 아직 옛 경로(`transfer.ts`의 `updateRegistered`)입니다. 그래서 먹물 서고의 `archive_hero`는 Godot이 게임 쪽 `04-touch/base.png.import`를 다시 써서 "손수정 충돌"로 다시 넣기가 막혀 있고(`docs/design/registration/ownership.md` 6절), 단계 폴더를 통째로 바꿀 때 게임에만 있는 파일이나 이미 만든 동작을 잃을 위험이 있습니다.

## 할 일

설계 `docs/design/registration/ownership.md` 7절 표의 5, 6, 7단계 그대로, 차례대로, 단계마다 따로 커밋하고 노트를 씁니다.
1. **5단계 부위 없는 캐릭터**: `04-touch` 기준 그림과 편집본, 기존 동작(`attack`, `idle`, `walk`), 동작 편집본, 효과, 기준 그림의 `hurtboxes` 보호. `archive_hero`가 이것들을 지키며 이전되고, 기준 그림이 같은 편집본의 재등록은 되고, 기준 그림이 바뀌면 영향받는 동작을 화면(할 일, 에셋 화면)에 알립니다.
2. **6단계 부위 있는 캐릭터와 새 동작 입력**: `06-parts` 재등록과 슬롯별 새 동작 입력. 7절 6단계 행의 검사 항목(부위 재제작, 팔 제거와 재추가, 참조용 레이어, `parts/patches.json`, 중첩 자세, 이미 빠진 자세)을 실제 등록과 동작 생성 진입점에서.
3. **7단계 두 게임 인수 검사(복사본)**: 7절 7단계 행 그대로. 두 게임의 실제 내보내기 프리셋으로 PCK를 만들어 확인합니다.

Wave 5의 정적 에셋 v2(`staticRegistration.ts`, `registrationState.ts`)에서 쓴 방식과 화면 문구(유지 또는 보관 후 교체, 보관본 열기, 옛 등록 방식 이유 줄, 바뀐 픽셀 수)를 캐릭터에도 같은 말로 씁니다. 사용자는 Wave 5 흐름 확인에서 이 문구들을 처음 쓰는 사람 기준으로 다듬었습니다.

## 하지 않는 것

방 편집과 타일셋 화면(구현 A), 등록 3c, 게임 원본과 `examples/` 수정(부위 캐릭터 시험에 `examples/sprite-lab`의 캐릭터가 필요하면 임시 폴더로 복사).

## 남길 것

단계마다 `notes/W6-C5.md`, `W6-C6.md`, `W6-C7.md`. 단계를 끝낼 때마다 `agent-team send claude-b`로 커밋과 시험 수만 보고하고 다음 단계로 갑니다(리뷰는 리드가 붙임). "원래부터 실패"는 작업 전 main 커밋에서 돌린 결과로 적습니다.
