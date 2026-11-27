P1 0건, P2 0건, P3 2건

리뷰 1(claude-a-2, Opus) · D1 회귀 수정 확인 · 브랜치 `app/w3-d1`, 커밋 04a4e82(기준 eab50ad). 범위는 셋입니다. (1) "게임 폴더가 아예 없고 표식이 다른 곳에도 없음" 판정(`removed`)이 남의 폴더나 옮긴 등록본을 잘못 "다시 넣기"로 보내지 않는지, (2) 다시 넣기가 최초 등록과 같은 안전 장치를 쓰는지와 등록 ID를 이어 쓰는 판단, (3) `any`. 시험은 두 게임을 임시 HOME에 복사해서만 했습니다.

## 결론

maker.spec:2791의 회귀(게임 폴더를 통째로 지운 뒤 다시 넣을 길이 없음)는 풀렸습니다. 폴더가 있는데 표식이 없거나 다르면 여전히 `link-check`로 막고, 설정 경로로 판정하는 옮김과 복사(`moved`, `copied`)는 `removed`보다 먼저 걸러집니다. 다시 넣기는 최초 등록과 같은 일지와 배타적 게시를 씁니다. 게임 파일을 지우거나 덮는 새 경로는 없습니다. 다만 가까운 두 경우가 남습니다. 같은 루트 안에서 폴더 이름만 바꾸면 같은 ID의 등록본이 둘 생기고(P3-1), 폴더를 지우지 않고 안만 비우면 이번 회귀와 같은 막다른 길이 남습니다(P3-2).

## (1) `removed` 판정

`readRegistration`(`registrationState.ts`)은 순서대로 봅니다.
1. 미완료 일지가 있으면 `recovery-needed`.
2. 기록의 `dir`이 설정 경로와 다르면 기존처럼 `link-check`, `moved`, `copied`로 끝냅니다.
3. 같으면, 표식이 맞으면 `v2`입니다.
4. **경로에 아무것도 없을 때만** `removed`입니다.
5. 폴더(또는 파일)가 있으면 `link-check`입니다.

| 경우 | 결과 | 근거 |
|---|---|---|
| 폴더째 지움(회귀 사례) | `removed` → 미리보기 `reinstall`, 할 일 "등록본이 게임에서 빠졌습니다. 다시 넣으세요" | 커밋된 시험 `reinstalls a deleted…` 통과 |
| 폴더는 있고 표식이 없거나 다름(남의 폴더) | `link-check`로 막힘 | 커밋된 시험 `missing marker…` 통과 |
| 설정을 바꿔 옮김·복사 | 2단계에서 `moved`·`copied`·`link-check`. `removed`에 오지 않음 | 코드 순서 |
| 경로나 부모가 바로가기 | `registrationPath`가 예외를 내고 `recovery-needed`(일지 없음) → 미리보기 `blocked` | 코드 |
| 같은 루트 안에서 이름만 바꿈 | `removed` → 다시 넣기 | P3-1 |
| 폴더를 남기고 안만 비움 | `link-check`로 막힘, 화면에 동작 없음 | P3-2 |

## (2) 안전 장치와 등록 ID

- **안전 장치.** 다시 넣기(`destination: 'absent'`)는 미리보기, 쓰기 시작, 게시 직전 세 번 "경로에 아무것도 없음"을 확인합니다(`checkDestination`). 폴더는 `createTargetFolder`가 재귀 없는 `mkdirSync`로 만들고 만든 증거를 일지 폴더에 남깁니다. 파일은 배타적 링크로만 게시합니다. 그 사이 누가 폴더를 만들면 `EEXIST`로 멈추고 덮지 않습니다. 일지는 `previousRevision = 이전 세대`, `previousHash = 기존 기록 해시`라서 복원과 확정 판정이 보통 재등록과 같습니다. 끊긴 다시 넣기의 복원은 시험 `interrupted publication of a reinstalled…`가 봅니다. 기록의 `files`와 `assetJsonFields`는 비우고 이번 게시 결과로 다시 채웁니다.
- **등록 ID.** 설계 3.1절은 `registrationId`를 "해당 게임 등록"으로, 4.1절은 "별도 에셋은 새 등록 ID"로 정합니다. 같은 제작 에셋을 같은 게임 경로에 다시 넣는 것은 별도 에셋이 아니므로, `sourceId`, `registrationId`, 최초 시각을 잇고 세대만 올리는 판단은 설계와 맞습니다. 다만 그 전제는 "옛 등록본이 어디에도 없음"이고, 지금 판정은 설정 경로 한 곳만 봅니다(P3-1).

## P3-1 · 같은 루트 안에서 이름만 바꾼 등록본이 있어도 다시 넣어 같은 ID의 표식이 둘이 됩니다

[registrationState.ts `readRegistration`의 `removed`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationState.ts) · 이번 변경

**재현.** scratchpad 시험(worktree 밖)으로 했습니다.
1. 먹물 서고 복사본의 `archive_floor`를 v2로 이전합니다.
2. 게임의 `assets/characters/archive_floor`를 `archive_floor_old`로 이름만 바꿉니다. 표식은 따라갑니다.
3. 미리보기는 `reinstall`, 할 일은 "다시 넣으세요"입니다.
4. 등록하면 `{ ok: true }`이고, 두 폴더의 `.workbench-registration`이 같은 `sourceId`와 `registrationId`를 갖습니다.

**영향.** 지우거나 덮는 것은 없습니다. 하지만 설계 2·4절은 "표식은 폴더를 따라간다"와 "한 등록 = 한 표식"을 전제로 옮김과 복사를 가립니다. 같은 ID가 둘이 되면, 나중에 설정 경로가 `_old` 쪽을 가리킬 때 `copied`로 둘 다 막히는 등 이후 단계(4.1의 "옮긴 등록본 연결", 7단계 인수 검사)의 판단이 흐려집니다.

**고칠 방향.** `removed`로 보내기 전에 설정의 에셋 루트(`characterDir`) 바로 아래 폴더들에서 같은 `registrationId`의 표식을 찾으세요. 있으면 `link-check`("옮긴 등록본이 있습니다: <경로>")로 멈추세요. 비용은 폴더 수만큼 파일 하나씩 읽는 정도입니다.

## P3-2 · 게임 폴더를 남기고 안만 비우면 이번 회귀와 같은 막다른 길이 남습니다

[registrationState.ts `readRegistration`](/Users/iyeonghyeon/agent-lab/game-workbench-w1-bugs/app/src/main/assets/registrationState.ts) · 이번 변경(가까운 경우가 남음)

**재현.** 같은 시험에서 이전 뒤 `assets/characters/archive_floor` 안의 파일과 폴더만 모두 지웠습니다. 미리보기는 `blocked · 등록 표식이 없거나 제작 기록과 다릅니다`, 할 일은 "막힘"입니다. 화면에 할 수 있는 동작이 없습니다. 문구는 빈 폴더를 지우면 풀린다는 것을 말하지 않습니다.

**왜 낮게 봤나.** 남은 것은 빈 폴더뿐이라 데이터 문제는 없고, Finder에서 빈 폴더를 지우면 풀립니다.

**고칠 방향.** 최초 등록이 빈 폴더(빈 하위 폴더만 있는 경우 포함, `emptyRegistrationDirectory`)를 다시 쓰는 것과 맞춰, 기록 경로가 그런 빈 폴더이면 `removed`와 같이 다시 넣기로 보내세요(`destination: 'empty'`로 게시). 아니면 `link-check` 문구에 "폴더가 비어 있으면 지운 뒤 다시 넣을 수 있습니다"를 더하세요.

## (3) `any`

커밋 04a4e82에서 새로 더한 줄 가운데 `: any`, `as any`, `<any>`, `any[]`는 0개입니다. `npm run typecheck` 오류도 0입니다.

## 확인한 동작

- 두 게임을 `.git`과 `.godot`를 빼고 scratchpad의 임시 HOME에 복사했습니다. `HOME=<복사본> WB_REGISTRATION_GAMES=1`, 시간대 KST, 실제 `/bin/ps`로 돌렸습니다.
- 노트의 표적 시험 4개 통과. vitest 12개 파일 201개 중 200개 통과, 1개 건너뜀(worktree에 구버전 파일을 만들어야 하는 `WB_D1_OLD_TRANSFER` 비교라 돌리지 않음).
- P3-1과 P3-2는 scratchpad의 별도 시험 파일로 재현했습니다(worktree는 고치지 않음).
- 시험 전후로 복사본의 모든 파일 SHA-256이 같았습니다. worktree `git status`도 깨끗했습니다.
