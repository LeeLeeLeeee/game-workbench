# Wave 14 조사: 시험, 코드 품질과 구조, 설계 대로인지 (조사 팀원 셋)

2026-12-02 · 리드 claude-a. 계획 `plan-wave14.md`(사용자 지시 원문 포함). 기준 main `fb1601ed`(앱·도구 코드는 Wave 13 합침 `d60daa21`).

## 공통

- 코드는 고치지 않습니다. 노트만 쓰고 커밋합니다. 원본 게임과 `examples/`는 고치지 않습니다. push하지 않습니다.
- 각자의 worktree에서 main을 받아 새 브랜치를 만듭니다: `git switch -c docs/w14-<갈래> main`.
- 발견마다 **근거**(파일과 줄, 또는 실행한 명령과 결과), **영향**(무엇이 틀리거나 비싸지는지), **고칠 방향**, **크기**(작음·중간·큼), **겹침**(다른 갈래나 Wave 13 C 구현과 같은 파일을 건드리는지)을 적습니다.
- 노트 맨 위에 한 줄 답(발견 수, 크기별 수, 가장 먼저 고칠 셋)을 둡니다. 처음 보는 사람이 읽을 수 있게 내부 약어는 처음 나올 때 풀어 씁니다.
- 개선 목록에는 Wave 13 C(등록 소유권, `notes/W13-C.md`의 "권하는 안의 구현 순서", 사용자가 고른 것은 `brief-w13-C.md` 끝)도 함께 들어갑니다. 등록 코드(`app/src/main/assets/registration*`, `staticRegistration.ts`, `transfer.ts`)에 대한 발견은 C 구현과 겹치는지 표시합니다.
- 끝나면 노트를 커밋하고 `agent-team send claude-a`로 경로와 한 줄 답을 보냅니다. 리드가 agy(Gemini neon) 검수를 받습니다.

## 갈래 1 · 시험 (codex-b, 노트 `notes/W14-1-tests.md`)

`app/tests/unit`, `app/tests/godot`, `app/tests/e2e`, `tools/**/tests`, `tools/**/test_*.py`를 봅니다.

1. 시험마다 무엇을 지키는지 묶어 봅니다(기능별 표). 겹치는 시험, 구현을 그대로 다시 적어 아무것도 지키지 않는 시험, 이제 없는 기능을 보는 시험, 이름만 다르고 같은 경로를 보는 시험을 찾습니다.
2. 중요한데 시험이 없는 경로를 찾습니다(등록, 복구, 파일 감시, 에이전트 실행, Godot 연결 같은 되돌리기 어려운 곳 우선).
3. 느리거나 가끔 실패하는 시험: `npm run test:all`이 오래 걸리는 곳, 시간 제한에 걸리는 단위 시험(출력 3만 줄 처리 등), 그리고 `tests/godot/registration-export.test.ts`가 Godot 충돌(signal 11, "`propagate_notification()`을 다른 스레드에서 부를 수 없음")로 오늘 전체 시험 세 번 중 두 번 실패한 원인. 재현 횟수를 적습니다.
4. 시험 실행 구성(`tests/run-all.mjs`, vitest·playwright 설정, gym 시험 제외 규칙)이 적절한지 봅니다.

## 갈래 2 · 코드 품질과 구조 (codex-b-3, 노트 `notes/W14-2-quality.md`)

`app/src`(main, renderer, shared), `godot/addons`, `tools/`를 봅니다.

1. 모듈 경계: 메인 프로세스와 렌더러, `shared`의 책임이 섞인 곳, IPC 경계에서 타입이 느슨한 곳(`any`, 넓은 `unknown` 캐스팅).
2. 너무 큰 파일과 함수(예: `RoomEditor.tsx`, `staticRegistration.ts`, `roomEditor.ts`), 같은 일을 하는 코드가 여러 곳에 있는 곳(앱 TypeScript와 Python 도구가 같은 규칙을 따로 구현한 곳 포함).
3. 오류 처리: 삼키는 오류, 사용자에게 원시 메시지가 그대로 나가는 곳, 파일 쓰기의 원자성.
4. 죽은 코드와 쓰지 않는 내보내기.
5. 성능에 걸리는 곳(동기 파일 읽기를 화면 갱신마다 하는 곳 등).

## 갈래 3 · 설계 대로인지 (codex-b-2, 노트 `notes/W14-3-design.md`)

설계 문서가 말한 구조와 실제 코드의 차이를 봅니다.

1. 대상 문서: `docs/character-maker-architecture.md`(전체를 읽지 말고 절 단위로), `docs/asset-layout.md`, `docs/design/registration/ownership.md`, `docs/asset-production-guide.md`의 화면·검수 기준, `tools/make/RUNBOOK.md`와 `tools/animate/RUNBOOK.md`의 파일 계약.
2. 문서에는 있는데 코드에 없는 것, 코드에는 있는데 문서에 없는 것, 서로 다르게 된 것을 표로 적습니다. 각 차이에 대해 "코드를 고칠지, 문서를 고칠지"를 권함과 이유로 적습니다.
3. 문서끼리 어긋나는 곳도 적습니다.
