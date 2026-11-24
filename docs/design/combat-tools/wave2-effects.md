# 물결 2 이펙트 진행 기록

## 1. 파일 형식과 저장

- v2 파일은 층 목록을 저장합니다. v1은 기존 재료 그대로 층 하나로 읽습니다. 편집하려면 v2 복제본을 만듭니다.
- 층 ID, 시작 사건, 기준점, 세 점 곡선, 색 띠와 시트 크기를 검사합니다. 게임 팔레트 자리는 저장할 때 확인하고, 공격자·피격자 팔레트 자리는 캐릭터가 정해진 재생 시점에 확인합니다.
- `save_effect`는 v2 전체를 받습니다. 기존 단일 재료 요청도 받아 한 층으로 저장합니다. 저장 결과는 경로·버전·SHA-256·경고를 돌려줍니다.
- `save_attempt_result`도 실험 결과를 `gym.py`에 넘길 때 이펙트의 버전을 유지합니다. v2는 층 목록으로 전달합니다.
- 바꾼 파일은 `app/src/shared/playAssets.ts`, `app/src/main/assets/playAssets.ts`, `app/src/shared/mcpSchemas.ts`, `app/src/main/mcp/ops.ts`입니다.
- `tools/gym/gym.py`의 `check_bundle`은 옛 형식과 층 목록을 각각 검사합니다. v2 묶음은 최상위 `style` 없이도 전달할 수 있습니다.
- 같은 파일의 `staging_files`는 v2 층 중 시트 재료가 있으면 `sheet.png`를 포함합니다. v1은 단일 재료를 확인합니다.

## 2. 층 그리기

- `app/src/renderer/gym/playDraw.ts`에서 지연과 시작 사건, 그리기 순서, 기준점 추적, 크기·진하기 곡선, 팔레트 색 띠를 처리합니다. 동작 사건을 고른 층은 이 물결에서 스킬의 이펙트 호출 시점에 시작합니다.
- 기존 다섯 인자를 유지했습니다. `pass`, `events`, `untilEnd`, `layerOrigin`, `layerOffset`, `trailAt`, `palettes`는 호출부에서 선택해 넘깁니다. 시트는 기존 이펙트 ID로 찾습니다. StageView와 재생 담당자에게 옵션을 전달했습니다.
- 잔상은 호출부가 준 배우 배율에 층 배율을 곱합니다. 기존 Lane 잔상은 같은 색과 간격으로 재생합니다.
- `app/src/renderer/gym/effectsDraw.ts`에서 곡선으로 접힌 고리를 건너뛰고, 큰 배율의 고리는 그리기 횟수를 제한합니다.

## 3. 층 편집과 미리보기

- 층을 추가·삭제·재정렬하고, 고른 층의 재료·시작·지연·기준점·앞뒤·움직임을 편집합니다. 세 점으로 크기·진하기 곡선을 만들고 색 띠에서 직접 지정한 색이나 팔레트 자리를 고릅니다. 동작 사건 층의 재생은 현재 이펙트 호출 시점으로 대신한다고 표시합니다.
- 원본 1배, 실제 스킬의 공격자·피격자, 등록 맵 바닥을 같은 화면에서 봅니다. 게임 바닥에서는 고른 스킬이 이펙트를 붙일 때의 배율을 씁니다. 스킬이나 맵이 없어 열 수 없는 보기에는 이유를 표시합니다.
- 바꾼 파일은 `app/src/renderer/skills/EffectSheet.tsx`, `app/src/renderer/assets/play/EffectFields.tsx`, `app/src/renderer/gym/effects.css`, `app/src/renderer/gym/EffectsLab.tsx`입니다. StageView와 재생 호출부는 해당 담당자가 연결했습니다.

## 4. 기능 검사

- `app/tests/unit/play-assets.test.ts`의 두 테스트에 v2 임시 픽스처와 v1 덮어쓰기 거절 검사를 넣었습니다. `app/tests/e2e/skills.spec.ts`에서는 공유 이펙트 픽스처와 두 저장값의 읽기 경로를 v2로 바꿨습니다.
- 스킬 화면 이펙트 E2E 3건과 이펙트 실험실 E2E 3건이 통과했습니다. Python에서 v1·v2 묶음과 빈 층 거절 3건을 확인했습니다.
- 단위 검사 첫 실행은 93건 중 87건이 통과했습니다. 승인받은 범위에서 `app/tests/unit/codex-skills-renderer.test.ts`의 EffectSheet 2건과 `app/tests/unit/experiments.test.ts`의 채택 1건의 픽스처를 v2 층 목록으로 바꿨습니다.
- `staging_files` 수정 뒤 실패했던 단위 시험 6건이 모두 통과했습니다. MCP 결과 저장 3건, EffectSheet 2건, 실험 채택 1건입니다.
- MCP 실험 E2E 1건이 통과했습니다. 같은 직렬 묶음의 앱 연결과 스킬·이펙트 저장 2건도 준비 단계로 함께 실행해 통과했습니다.
- 첫 타입 검사에서는 `main/gym/ipc.ts`의 `GymPlayConnectionResult` 오류가 나왔습니다. 담당자가 수정한 뒤 Node·웹 타입 검사 모두 통과했습니다. 첫 EffectSheet 단위 검사에서 나온 `combatPlayback.ts`의 설정 모의 응답 예외 12건도 gym 담당자에게 전했습니다.
