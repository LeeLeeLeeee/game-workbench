# 물결 3 스킬 화면 진행 기록

2026-11-24 · claude-a-2. 지시: 리드 claude-a. 근거: `design.md` 2부 S5, 시안 `proposal.html#list`·`#skill/app?sweep`.

## S5 (끝남)

### 스킬 표 (스킬·이펙트 목록의 `목록` 보기)

- `카드 | 목록` 중 `목록`에서 스킬 묶음이 표로 바뀐다. 이펙트 묶음과 카드 보기는 그대로다.
- 열: 캐릭터 · 스킬 · 방식 · 준비/판정/회복(게임 프레임) · 닿는 거리 · 피해 · 다음 공격까지 · 재사용 ms · 초당 피해 · 이펙트.
  - 계산 열은 앱이 계산한다(`skillRange.ts`의 `timingOf`·`reachOf`를 그대로 씀). 다음 공격까지는 `빗나감~맞음(정지 포함)`초, 초당 피해는 피해 ÷ 맞았을 때 다음 공격까지.
  - 닿는 거리: 직접 때림 `48px`, 돌진 `48px + 돌진 48`, 바닥 `반경 48px`, 날림 `날아감`.
  - 피해·재사용은 입력칸이고, 고치면 바로 `saveSkill`로 저장한다. 이름 옆에 `저장 중 / 저장됨 / 실패`를 쓰고, 실패 이유는 표 아래 고정 한 줄에 쓴다. 실패하면 칸은 파일 값으로 돌아간다.
  - 재사용 칸은 시안의 `초` 대신 `ms`로 둔다. 파일 값(`cooldownMs`, 정수)과 같은 단위라 고친 값이 반올림 없이 그대로 저장된다.
  - 옛 형식(공격 방식 미정)은 main의 `saveSkill`이 저장을 거절하므로 표에서 값을 글자로만 보이고, 표 아래에 "스킬 화면에서 공격 방식을 고르면 고칠 수 있습니다"를 쓴다.
- 캐릭터별로 묶기(기본 켬), 머리글을 눌러 정렬(↑↓ 글자). 줄 높이 40px 고정, `table-layout: fixed`라 가로 넘침이 없다. 줄이나 스킬 이름을 누르면 스킬 화면이 열린다.

### 조건 바꿔 돌리기 (스킬 화면 `앱에서 미리 보기` 맨 아래)

- 거리 0~96px(8px 간격, 13칸) × 피격자 HP 3단계 = 39번 앱 판정을 돌린다. 거리는 공격자 발밑 가운데에서 피격자 발밑 가운데까지다.
- HP 3단계: 한 번에 죽는 HP(=피해), 기본 장면 HP 30, 맵 시험 HP 60(피해가 크면 그보다 크게 올림).
- 계산은 `shared/combat.ts`의 `simulateCombat`과 `shared/arenaCombat.ts`의 `arenaRules`를 고치지 않고 그대로 부른다(게임 시점 `view`, 피격자 동작의 맞는 범위 반영). 칸마다 `맞음 / 빗나감 / 죽음`, 여러 번 맞으면 횟수를 붙인다. 색은 칠하지 않는다.
- 3칸씩 나눠 돌리며 버튼 자리에 스피너와 `돌리는 중 n/39`를 쓴다. 돌리기 전·중·후 표 자리 높이가 같다. 스킬·피격자·시점이 바뀌면 지난 결과를 비운다.
- 표 아래: `56px까지 맞음 · 64px부터 빗나감`(가장 높은 HP 줄 기준), 고른 거리.
- 칸을 누르면 그 거리로 미리 보기가 처음부터 재생된다. 빗나감 칸이면 빗나감 장면이 된다. 무대 태그는 `기사 자리 56px · 조건 바꿔 돌리기에서 고름`이다. `맞음·빗나감`을 누르거나 피격자를 바꾸면 원래 자동 배치로 돌아간다.
- 공격 방식이 미정이면 버튼이 꺼지고 `공격 방식을 정하면 돌릴 수 있습니다`를 쓴다.

### 바꾼 파일

| 파일 | 내용 |
|---|---|
| `app/src/shared/skillSweep.ts` (새 파일) | 거리·HP 목록, 칸 장면, 칸 계산, 요약 한 줄 |
| `app/src/renderer/skills/SweepTable.tsx`, `sweep.css` (새 파일) | 조건 반복표 |
| `app/src/renderer/assets/play/SkillTable.tsx` (새 파일) | 스킬 표 |
| `app/src/renderer/assets/play/play.css` | 스킬 표 스타일(`.st-*`) 덧붙임 |
| `app/src/renderer/assets/AssetLibrary.tsx` | 선택 prop `skillTable`: 목록 보기에서 스킬 묶음을 표로 바꿈(리드 승인) |
| `app/src/renderer/assets/play/PlayLibrary.tsx` | `SkillTable` 연결 |
| `app/src/renderer/gym/StageView.tsx` | prop `targetGap`과 `atGap()`: 피격자를 정한 거리에 둠. 이펙트 층 재생 연결은 건드리지 않음 |
| `app/src/renderer/skills/SkillSheet.tsx` | 반복표 끼움, 고른 거리 상태(`gap`), 무대 태그 |
| `app/tests/unit/skill-sweep.test.ts` (새 파일) | 39칸, 방식 필요, 거미 값으로 56px 맞음·64px 빗나감·HP 2 죽음, 요약, `atGap` |
| `app/tests/e2e/skills.spec.ts` | S5 시험 하나 덧붙임(표의 재사용 칸 저장, 39칸, 칸 눌러 그 거리 미리 보기) |

### 테스트 (기능만, 수정 끝난 뒤 한 번)

- 단위: `skill-sweep.test.ts`, `skill-range.test.ts` 15건 통과.
- e2e: `skills.spec.ts` 10건 통과(새 S5 시험 포함).
- 타입: `tsconfig.web.json` 통과. `tsconfig.node.json`은 `src/main/gym/ipc.ts:71`(`GymPlayConnectionResult` 타입) 한 건이 실패한다. 내 범위 밖 파일이고, 다른 팀원이 고치는 중인 것으로 보인다.

### 남은 것

- 1440·1100px 화면은 캡처로 확인하지 않았다(캡처용 실행 금지). 표 두 개 모두 `table-layout: fixed`라 가로 넘침은 생기지 않게 만들었다.
- 설계의 "이 칸을 기대값으로"(G1 기대값 초안)와 "에이전트 제안 줄"은 이번 범위에 넣지 않았다.
- 미리 보기의 거리는 앱 미리보기 배치(공격자가 맞는 순간 자리로 다가감)에서 잰다. 실제 판정 계산의 공격자 자리는 움직이지 않지만(직접 때림), 무대 머리에 이미 "실제 계산이 아님"이 적혀 있다.

## S4

형식(`shared/playAssets.ts`)이 codex-a 작업에서 풀린 뒤 리드가 따로 지시한다.

## S5 고침 (리드 확인 뒤, 2026-11-24)

- `wayOf`는 버전과 상관없이 `deliveryOf(skill)?.kind ?? null`로 읽는다. 파일에 방식이 적힌 v1(용암탄 투사체, 용암 폭발 장판)은 화면도 검사처럼 그 방식을 말한다.
- 스킬 화면: 방식이 정말 없을 때만 `공격 방식 미정` 카드가 나온다. v1에 방식이 있으면 `옛 형식 · 바닥에 깔림` 카드와 `새 형식으로 옮기기`(withDelivery) 버튼이 나온다. v1 투사체·장판의 반복 타격(maxHits > 1)은 옮길 수 없어서 버튼 대신 그 이유를 글로 쓴다(`legacyRepeat`).
- 스킬 표의 방식 열도 v1 방식을 쓰고, 안내 문구는 `옛 형식(v1) 스킬은 여기서 고칠 수 없습니다…`다.

## S4 (끝남)

### 형식 (`shared/skillFeedback.ts` 새 파일, `shared/playAssets.ts` 스킬 부분)

- 스킬 v2에 `motionEvents [{id,frame,anchor?}]`, `hits [{group,damage?,fromAgeMs?,toAgeMs?}]`, `feedbacks [{id,trigger,delayMs,kind,...}]`를 읽고 검증하고, 저장할 때 그대로 남긴다. 필드가 없는 파일은 계속 필드 없이 남는다.
- 조각 종류별 값: `effect`(effect·attach·offsetX/Y·scale·flip), `sound`(sound·volume), `hitstop`(target·ms), `shake`(amount·ms), `flash`(target·color·ms).
- 검증 항목:
  - 사건 이름 중복, 등록 기준점, 조각 ID 중복
  - 조각이 붙는 동작 사건이 있는지
  - 직접 때림·돌진: hits 번호를 쓰는 상자가 있는지, 나이 구간을 쓰지 않았는지
  - 투사체·장판: 나이 구간이 수명 안인지
  - 동작에 없는 프레임, 없는 이펙트(`skillIssues`)
- 이펙트 참조(`skillEffectIds`)와 소리 참조(`skillSoundIds`)에 조각을 넣었다. 소리 검사는 리드 승인으로 main 다섯 줄을 바꿨다: `main/assets/playAssets.ts` missingSounds·saveSkill, `main/mcp/ops.ts` save_skill·시도 결과, `main/gym/experiments.ts` 시도 묶음 소리 복사.
- MCP `save_skill` 스키마(`shared/mcpSchemas.ts`의 skillBody)에 세 필드를 더했다. 시도 묶음 스키마도 같은 skillBody라 함께 받는다.
- 계약 규칙:
  - 기본값 대체: 그 결과에서 일어나는 접촉 사건(맞음·막힘·죽임)에 같은 종류(hitstop·flash·shake·sound) 조각이 있으면 그 기본값을 대신한다(`replacedDefaults`).
  - HP 한 번: 죽임은 명중 뒤 사건이라 죽임 결과는 맞음 조각과 죽임 조각이 함께 일어난다. 조각은 판정 계산에 들어가지 않으므로 HP는 명중에서 한 번만 줄어든다(단위 테스트로 확인).

### 화면 (`renderer/skills/SkillTrack.tsx`, `track.css`)

- `앱에서 미리 보기`의 타임라인이 끄는 트랙으로 바뀌었다. 줄은 스킬 구간 · 프레임 · 동작 사건 · 명중 · 기본 연출(타격 정지 · 피격 번쩍임 · 밀림 · 흔들림 · 합성 타격음) · 옛 이펙트·소리 연결 · 연출 조각 순서다.
- 장면 전환이 `맞음 · 막힘 · 죽임 · 빗나감` 네 개가 되었다. 결과를 바꾸면 일어나지 않는 조각 줄에 `막힘에선 일어나지 않음`처럼 쓰고, 대체된 기본 줄에는 `조각이 대신함`을 쓴다. 줄 수는 그대로다.
- 조각 더하기: `+ 조각 더하기` 목록(이펙트·소리·타격 정지·흔들림·번쩍임). 붙는 사건은 지금 결과의 접촉(빗나감이면 빗나감)이다.
- 동작 사건 더하기: 프레임 칸을 오른쪽 누르거나 `+ 동작 사건 (n번)`. 첫 사건 이름은 `foot_down`이다.
- 끌기:
  - 조각 띠 몸통을 끌면 지연이, 오른쪽 손잡이를 끌면 길이(정지·흔들림·번쩍임)가 바뀐다.
  - 동작 사건 마름모는 끌면 프레임 칸에 붙는다.
  - 끄는 동안 머리 오른쪽 고정 자리에 `지연 120ms`를 쓴다.
  - 키보드로는 띠를 고르고 ←→(10ms, Shift 1ms)로 옮긴다.
- 고른 것의 값 칸(높이 고정 112px):
  - 조각: 붙는 사건, 지연, 종류별 값, 복제·지우기
  - 동작 사건: 코드 이름, 그림, 기준점, 지우기(조각이 붙어 있으면 막고 이유를 씀)
  - 공격 n: 피해(비우면 스킬 피해)
- 여러 타: 명중 줄에 공격 번호마다 `기사 맞음 · 공격 2 · 피해 3 · 5번부터`를 따로 놓는다.
- 에이전트 제안을 보는 중이거나 v1이면 고칠 수 없고 그 이유를 쓴다. `바뀐 곳` 카드에 `타격 정지 · 맞음 · 120ms → …`, `공격 1 피해 3 → 5`, `동작 사건 · …`처럼 사건 이름과 함께 쓴다(`feedbackDiff`).

### 앱 미리 보기 재생 (`renderer/skills/feedbackPlay.ts`, `StageView.tsx`)

- StageView에 `result`와 `renderTimeline` prop을 더했다. 스킬 화면만 SkillTrack을 넘기고, 다른 화면의 타임라인은 그대로다. 이펙트 층 재생 경로는 고치지 않았다.
- 이펙트·소리 조각은 사건 시각 + 지연에 기존 이펙트·소리 창과 같은 경로로 재생된다. `foot_down`에 붙인 고리는 맞음·빗나감 모두 5번 그림 시작에 한 번 나온다.
- 타격 정지·흔들림·번쩍임 조각은 대체한 기본값 대신 그 값으로 맞는 순간에 그린다. 합성 타격음을 대체하면 합성음을 끈다.

### 바꾼 파일

새 파일: `shared/skillFeedback.ts`, `renderer/skills/SkillTrack.tsx`, `renderer/skills/feedbackPlay.ts`, `renderer/skills/track.css`, `tests/unit/skill-feedback.test.ts`.
고친 파일: `shared/playAssets.ts`(스킬 부분 5곳), `shared/mcpSchemas.ts`(skillBody), `renderer/gym/StageView.tsx`, `renderer/skills/SkillSheet.tsx`, `renderer/skills/AttemptStage.tsx`(bundleDiff 한 줄), `renderer/skills/skillRange.ts`, `renderer/assets/play/SkillTable.tsx`, main 세 파일의 소리 검사 줄, `tests/e2e/skills.spec.ts`(S4 시험 1건, S5 시험에 v1 확인), `tests/unit/skill-range.test.ts`.

### 테스트 (수정 끝난 뒤)

- 단위: skill-feedback·skill-range·skill-sweep·skill-sounds·play-assets·workbench-mcp·experiments 7개 파일 51건 통과.
- e2e: `skills.spec.ts` 11건 통과. 처음 돌렸을 때 기존 시험 하나가 실패했다. 옛 타임라인의 정지 칸 title(`타격 정지 55ms (프레임이 늘지 않음)`)을 새 트랙이 빠뜨린 것이 원인이었고, title을 넣은 뒤 전체 통과했다.
- 타입: node·web 모두 통과.

### 남은 것 (다른 담당)

- 판정 계산(`arenaCombat`)은 아직 `hits[].damage`와 나이 구간을 쓰지 않는다. 파일에는 저장되지만 앱 판정·Godot 검사는 스킬 공통 피해로 돈다. 사건 기록에 `motion` 사건을 넣는 일과 조각 실행도 판정 쪽이다. 리드 지시대로 codex-b(G5)가 맞춘다.
- 앱 미리보기는 정지·흔들림·번쩍임 조각의 지연, 동작 사건·시전에 붙인 것, 공격자 번쩍임·정지 대상 구분을 그리지 않는다. 파일에는 저장되며 값 칸에 그렇게 적힌다. 막힘·죽임·빗나감은 미리보기에서 모두 맞는 프레임 시작에 일어난다.
- 1440·1100px 캡처는 하지 않았다. 트랙 줄 이름 폭은 132px다.
- 거미 스킬 파일(고리를 `foot_down`에 다시 붙이기)은 고치지 않았다.
