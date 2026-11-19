# 이펙트·스킬 에셋과 Gym 실험 구현 메모

요청: `claude-effect-skill-assets-request.md`, 추가 요청 `claude-gym-authoring-request.md`(충돌 시 Gym 실험 흐름 우선).

## 세 단위

| 단위 | 파일 | 소유 |
| --- | --- | --- |
| 이펙트 에셋 | `<game>/assets/effects/<id>/effect.json` (+ 프레임 방식이면 `sheet.png`) | 앱(에셋 편집) |
| 스킬 에셋 | `<game>/assets/skills/<id>/skill.json` | 앱(에셋 편집, Gym의 명시적 `스킬에 반영`) |
| Gym 실험 | `<game>/gym/experiments/<id>/` | 앱: `experiment.json`, 시도의 `request.*`·`input.json` / 에이전트: 시도의 `agent.json`·`result.json` |

- ID는 불변(`[a-z][a-z0-9-]*`), 표시 이름만 바뀐다. 스킬은 이펙트를 ID로 참조한다. 복제는 새 ID.
- 캐릭터 폴더(`characterDir`)가 `assets`이어도 `effects`·`skills` 폴더는 캐릭터로 스캔하지 않는다.
- `gym/experiments/`: Gym 장면 탐색은 `gym/*.tscn` 최상위만 보므로 겹치지 않는다. Godot가 실험 파일을 가져오지 않도록 `.gdignore`를 둔다.

## 이펙트 형식 (`effect.json`, version 1)

`style`: `ring`(충격파 고리) · `dust`(바닥 먼지) · `sparks`(반짝임·접촉 파편) · `trail`(이동 잔상) · `sheet`(프레임 이미지).
단위: 시간 ms, 거리 px(게임 픽셀). 기준점: 절차적 이펙트는 붙는 위치 자체가 원점(먼지는 바닥 위), 프레임 방식은 `sheet.anchor`(프레임 안 픽셀)가 붙는 위치에 놓인다. 잔상은 캐릭터 그림을 복제하지 않고 재생 시 공격자 그림을 사용한다.

## 스킬 형식 (`skill.json`, version 1)

`character`·`motion`(등록 에셋), 프레임은 내부 0부터(UI는 1부터): `activeStart ≤ hitFrame ≤ activeEnd < 프레임 수`. 준비 = 그 앞, 회복 = 그 뒤. `hitbox`는 공격자 프레임의 바닥 가운데 기준(+x = 앞, +y = 아래) px. `damage`, `cooldownMs`는 저장된 정의이며 Godot 피해·충돌이 아니다. `staging`: 타격 정지·피격 번쩍임·밀림·흔들림·화면 번쩍임·합성 타격음 보정·음량. `effects[]`: `{ effect, at: start|frame|hit, frame, when: always|hit, attach: attacker|target|contact|ground, offsetX, offsetY, scale, flip }`. 잔상은 공격자, 먼지는 바닥 계열(공격자·피격자 발밑·바닥)만 허용. `when: hit`은 맞는 순간 이후에만 둘 수 있다.

이펙트는 애니메이션 시간(타격 정지 동안 멈춤)으로 진행한다. 맞음 조건 항목은 빗나감에서 발생하지 않는다.

### 가져온 소리 (선택 필드)

`assets/sounds/<id>/sound.json`은 `{ version: 1, id, name, file: "source.wav" | "source.ogg", loop: false }`이며 원본 바이트를 같은 폴더에 복사한다. 이름·반복 여부만 편집하고 분석·파형은 디코딩한 PCM에서 계산한다. `sounds` 폴더도 캐릭터 스캔에서 제외한다.

스킬의 선택 필드 `sounds[]`는 `{ sound: <id>, at: start|frame|hit, frame, when: always|hit, volume: 0..100 }`이다. 프레임은 0부터다. 기존 파일에 빈 배열을 넣지 않는다. 기존 저장·실험 결과에서 생략하면 현재 연결을 보존하고 명시적 `sounds: []`만 제거한다. 연출 실험의 기존 `files`에 사용한 소리 JSON·원본의 SHA-256도 기록한다. 묶음 최상위 형식은 그대로다.

앱의 스킬 미리 보기에서만 재생한다. 이펙트와 같은 발동 시간을 사용하며 듣기는 기본 꺼짐이다. 탐색·MCP 캡처는 무음이고 Godot·맵 전투에는 연결하지 않는다.

## Gym 실험

상태 경계: 요청 저장(실행 대기) ≠ 에이전트 실행. 에이전트 완료(`result.json`, 검토 대기) ≠ 사용자 채택(`experiment.json`의 `adopted`). 실험 채택 ≠ 스킬 파일 반영.

```
gym/experiments/<id>/experiment.json    앱: 이름·종류·대상·보관·채택·시도 목록·피드백·판정
gym/experiments/<id>/attempts/<aN>/request.json, request.md, input.json   앱(저장 후 불변)
gym/experiments/<id>/attempts/<aN>/agent.json, result.json                에이전트(tools/gym/gym.py)
```

- 연출 시도의 입력·결과는 스킬+이펙트 정의 묶음(`bundle`)과 조건(피격자·맞음/빗나감·시드)이며 그림은 경로+sha256만 남긴다. 재생은 결과 묶음을 그대로 쓰고, 해시가 맞지 않으면 재현 불가로 표시하고 채택을 막는다.
- 결과는 실험 ID·시도 ID·입력 해시가 맞아야 그 시도의 결과로 읽는다. 늦게 온 이전 시도 결과는 그 시도에만 붙는다.
- 수정 요청은 새 시도를 만들고 이전 시도의 요청·결과·판정을 바꾸지 않는다.
- 로직 실험은 기존 `gym/<장면>.tscn`을 대상으로 하고, 검토는 기존 Godot 실행 기록(GymItemPage)으로 연결한다. 결과 이후 실제 실행 기록이 없으면 채택을 막는다. 과거 게임 코드는 저장하지 않으므로 과거 상태 재현을 주장하지 않는다.

### 버그 메모

`gym/bugs/<id>.json`은 `{ version: 1, id, item, input: <저장 입력 이름> | null, expected, actual, state: open|verified, createdAt, updatedAt, experiment?, verifiedRun? }`이다. 설명은 각각 500자까지이며 입력 이벤트·결과를 복사하지 않는다. 로직 실험의 `logic.bug?: { id, input }`과 기존 `files`의 입력 경로·해시로 연결한다. 실행 메타의 선택 필드 `inputSha256`은 사용한 저장 입력의 해시다.

고침 확인은 사용자가 누르며 같은 장면·입력의 최근 통과, 현재 fingerprint·입력 해시, 메모 수정·에이전트 결과 이후 실행을 검사한다. 고친 버그 다시 확인은 확인된 메모의 장면을 중복 없이 기존 일괄 실행으로 검사한다. 입력별 결과를 표시하고 확인 근거는 보존한다.

## 화면 흐름

에셋 라이브러리: `새 에셋` → 이펙트/스킬(이미지 제작 종류와 분리된 묶음) → 편집기(큰 미리보기, 저장/복제/삭제, 사용 중인 스킬, Gym에서 시험).
Gym: `실험`(목록·작업 화면) / `자유 실험`(기존 연출 실험 + 스킬 선택) / `로직 검사`(기존).

## 진행 기록 (2026-11-09)

### 변경 파일

- 공유: `app/src/shared/playAssets.ts`(형식·엄격 검증·시간 창·시드 모양), `shared/experiments.ts`(시도 상태·결과 검사·채택 차단), `shared/types.ts`·`shared/ipc.ts`(뷰·IPC 19개), `preload/index.ts`.
- main: `main/assets/playAssets.ts`(경로 검사·원자적 저장·참조 보호·PNG 가져오기), `main/gym/experiments.ts`(실험·시도·피드백·판정·스킬 반영), `main/assets/ipc.ts`·`main/gym/ipc.ts`, `main/watch.ts`(`effects` 감시 범위), `main/assets/scan.ts`(`assets`가 캐릭터 폴더여도 effects/skills 제외).
- 렌더러: `gym/StageView.tsx`(무대·재생·의도·타임라인을 자유 실험·스킬 편집·실험 검토가 공유), `gym/playDraw.ts`, `gym/bundles.ts`, `gym/EffectsLab.tsx`(스킬 선택·이펙트 하나 시험·스킬에 저장·실험 만들기/가져오기), `gym/ExperimentsPanel.tsx`, `gym/GymTab.tsx`(실험/자유 실험/로직 검사), `assets/play/{EffectEditor,SkillEditor,PlayNew,EffectThumb}.tsx`, `assets/AssetLibrary.tsx`·`AssetsTab.tsx`·`maker/{KindPicker,MakerPanel}.tsx`, `App.tsx`, CSS.
- 에이전트 도구: `tools/gym/gym.py`, `tools/gym/RUNBOOK.md`.
- 테스트: `tests/unit/{play-assets,experiments}.test.ts`, `tests/e2e/effect-skill-experiments.spec.ts`; 기존 `effects-lab`·`asset-intents` E2E는 모드 이름(`자유 실험`)만 갱신.

### 사용 동선

1. 에셋 → 새 에셋 → `움직임 연출`의 이펙트 → 시작 모양(고리/먼지/반짝임·파편/잔상/프레임 이미지) → 편집(큰 미리보기, 1×·맞춰 보기, 밝은/어두운 바탕, 시간 이동, 시드) → 저장.
2. 새 에셋 → 스킬 → 캐릭터·동작 → 편집(준비/발동/회복, 맞는 프레임, 타격 영역, 피해량·쿨다운, 이펙트 참조와 시점·조건·위치·오프셋·크기·반전, 연출) → 저장 → `Gym에서 시험`.
3. Gym `자유 실험`에서 스킬을 고르면 스킬 파일의 이펙트만 재생(고정 고리·먼지·파편·잔상은 끔). A/B는 시험 값이고 `B 값을 스킬에 저장`/`새 스킬로 저장`만 파일을 씀. `이 조건으로 Gym 실험 만들기`, 로컬 저장 기록의 `Gym 실험으로 가져오기`(원래 기록은 남음).
4. Gym `실험` → 새 실험(연출: 스킬·피격자 / 로직: 기존 gym 장면) → 요청 저장(실행 대기) → 전달 명령 복사 → 에이전트가 `gym.py start/result` → 앱이 자동으로 읽어 재생 → 지금 시점에 연결한 피드백 → 수정 요청(새 시도, 이전 시도 유지) → 비교 대상과 차이 확인 → 사용자 채택 → 필요하면 `스킬에 반영`/`새 스킬로 저장`(바뀐 이펙트 정의는 새 이펙트 에셋으로).

### 검증

- `npm run typecheck` 통과. 단위: `vitest`(gym-* 제외) 38파일·783개 통과. 새 단위 11개: 범위 밖 값 거부(자동 보정 없음), 누락 참조·위치/조건 규칙, 가변 프레임 시간+타격 정지의 이펙트 시간·빗나감 제외, 시드 재현(Math.random 없음), 원자적 저장·참조 삭제 차단·깨진 파일 표시·심볼릭 링크 이탈 거부, PNG 시트 크기 검사와 원본 보존, 실험: 실제 `gym.py`로 결과 저장 → 에이전트 완료 ≠ 채택, 수정 시도가 이전 결과·채택 보존, 늦은 결과는 자기 시도에만, 다른 시도/입력 결과·수정된 input.json 거부, 그림 해시 변경 시 채택 차단, 스킬 반영이 공용 이펙트를 바꾸지 않음, 도구에 채택 명령 없음.
- `npm run build` 통과. Electron E2E 10개 통과(새 4: 이펙트 파일 생성·수정·PNG 가져오기·복제·삭제 / 스킬 참조·공용 수정 반영·배치 보정 원본 유지·삭제 차단 / Gym 스킬 맞음·빗나감·이펙트 하나씩·A/B 저장 / 실험 요청→전달→도구 결과→재생→구간 피드백→새 시도→비교→채택→앱 재실행 복구·로직 실험 실행 전 차단·로직 검사 열기. 기존 6: 자유 실험·에셋 왕복). 복사한 등록 그림 해시가 끝까지 같음을 확인.
- 화면(직접 확인): `/tmp/wb-effect-skill-assets-claude/screenshots/` — `1440-effect-{ring,dust,sparks}-{start,spread,fade}`, `1100-effect-sparks`, `{1440,1100}-library-effects`, `{1440,1100}-skill-editor-hit`, `1440-gym-skill-{hit,after}`, `1100-gym-skill-after`, `1440-gym-only-{ring,dust,sparks}`, `1440-experiment-{new,handoff,review,compare,list}`, `1100-experiment-{handoff,review,list}`. 1100에서 스킬 편집의 구간 선택 잘림과 시드 입력 크기를 고친 뒤 다시 캡처했다.

### 남은 제한

- 실제 Godot 연결 없음: 스킬의 피해량·쿨다운·타격 영역은 저장된 정의이고, 무대의 경로·접촉은 앱 미리보기다. 로직 실험의 실행 기록 연결은 기존 `.workbench/runs`의 실행 메타를 읽는 방식이며, 이번에 Godot를 실제로 실행해 검증하지는 않았다(E2E는 실행 전 차단까지만 확인).
- 로직 실험은 과거 게임 코드를 보관하지 않는다. 실험 복제는 시작 조건만 복사한다(시도는 복사하지 않음). 실험 삭제 UI는 없고 보관만 있다.
- 자유 실험 로컬 기록 가져오기는 화면 동선만 구현했고 E2E로는 확인하지 않았다.
- 이펙트 하나 시험 중에는 오른쪽 패널의 고정 이펙트 값이 보이지만 재생에는 쓰이지 않는다(왼쪽 안내 문구로만 구분).

### 최종 검수 및 보완 (2026-11-09, Codex)

- 새 결과가 도착했을 때 시작 입력을 계속 보여 주던 상태를 수정했다. 결과 도착 시 해당 결과를 기본 재생하고, 시도를 바꾸면 검토 화면의 재생·피드백 상태를 새 시도에 맞춘다.
- `gym.py start/fail/result` 재실행으로 완료된 시도의 결과·상태를 덮어쓰지 못하게 했다. 다시 작업하려면 앱에서 새 시도를 만든다. 기존 채택 기록도 유지한다.
- 양쪽 캐릭터의 `asset.json`도 재생 파일 해시에 포함했다. 그림·프레임 시간 등 입력이 바뀌거나 필수 재생 파일 기록이 빠진 결과는 채택·스킬 반영을 막는다.
- `attempts` 상위 폴더와 참조 파일의 실제 경로를 확인해 심볼릭 링크로 게임 폴더 밖에 읽거나 쓰는 경우를 차단했다.
- 최종 검증: 타입 검사·빌드 통과, 관련 단위 테스트 2파일 14개 통과, 실제 Electron E2E 4개 통과. 요청→결과 자동 재생→시점 피드백→새 시도→비교→채택→앱 재실행 복구를 확인했다. 1100px 결과 화면에서 수정된 타격 정지 160ms가 재생 타임라인에도 표시되는지 직접 확인했다. 실제 Godot 실행은 위 제한과 같이 이번 검증 범위에 포함하지 않았다.
