# Wave 19-2 설계 노트 검토 (agy)

- 대상: `docs/design/app-update/notes/W19-2-design.md` (커밋 `aae0c272`, 리드 결정·순서 포함)
- 기준: `docs/design/app-update/guide-feedback/decisions.md` (결정 1, 3, 4, 9, 11), `docs/design/app-update/plan-wave19.md`, 현재 앱·도구 코드
- 요약: **틀린 곳 8건, 빠진 것 12건, 겹침·순서 7건, 제안 6건**

---

## 1. 틀린 곳

1. **`1-6 wiring`의 빈 요청 허용이 `saveRequest` 검증과 충돌한다.**
   - 설계(`W19-2-design.md:123, 639`)는 `gymWiringRequest`의 `want`에 빈 글자를 허용한다고 적었다.
   - 실제 `saveRequest`(`app/src/main/gym/experiments.ts:338`)는 `want`와 `problem`이 둘 다 비면 `'원하는 결과나 현재 문제를 한 줄 이상 적으세요.'`를 돌려보내며 저장을 막는다.
   - 또한 `createExperiment`(`experiments.ts:306-326`)와 `saveRequest`(`:356-357`)는 `staging`·`logic`만 기록하고, `listExperiments`(`:262`)도 `logic` 외의 종류를 `staging`으로 떨어뜨린다. `wiring` 전용 빈 요청 허용 분기와 `start.wiring`·`input.wiring` 직렬화를 함께 고쳐야 한다.

2. **`1-6 wiring`의 `result.json` `scene` 필드가 `checkResult`에서 버려진다.**
   - 설계(`W19-2-design.md:139, 621`)는 `gym.py result --scene`이 `result.json`에 `scene`을 적고 앱이 이를 읽는다고 했다.
   - 실제 `checkResult`(`app/src/shared/experiments.ts:144-161`)는 `AttemptResult`를 새로 만들 때 `summary`, `changed`, `check`, `remaining`, `createdAt`, `proposal`만 옮기고 나머지 필드를 버린다. `AttemptResult` 타입과 `checkResult`에서 `scene`을 검증·보존하도록 고쳐야 한다.

3. **`1-6`의 `ExperimentSheet.tsx:120` 2분기 구조에 `wiring`을 얹으면 화면과 확정 조건이 어긋난다.**
   - 설계(`W19-2-design.md:143`)는 `ExperimentSheet.tsx:120`의 `kind === 'logic'` 자리에 `wiring` 분기를 더한다고 적었다.
   - 실제 `ExperimentSheet.tsx`는 `const logic = experiment.kind === 'logic'` 하나로 2분기한다. `!logic`(`:143, 157, 161, 166, 172, 177-182`)이면 `StagingReview`, `playhead`, 「새 스킬로 저장」이 뜨고, `logic`(`:133, 148-154`)이면 「로직 검사에서 열기」(`onLogic(scene)`)와 `attempt.runsAfter`를 그린다. `wiring`은 어느 쪽도 아니므로 `staging` / `logic` / `wiring` 3분기로 나눠야 한다.
   - 함께 쓰이는 `adoptBlock`(`app/src/shared/experiments.ts:190-196`)은 `wiringCheck` 인자가 없고, `readAttempt`(`app/src/main/gym/experiments.ts:204-249`)도 `wiring-check.json` 읽기와 `input.wiring.files` 대비 변경·추가·삭제 파일 계산이 없다.

4. **`1-6`의 `afterRun`이 동기 함수 `runEnded`에 비동기 Godot 검사를 붙여 순서가 어긋난다.**
   - 설계(`W19-2-design.md:140-141`)는 `orchestrator.ts:263-272`의 `runEnded`에서 `afterRun?(target)`으로 `checkWiring`을 부른다고 했다.
   - 실제 `runEnded`는 동기 함수이며 바로 271줄에서 `notifyDecision(run)`을 호출한다. `checkWiring`은 headless Godot를 두 번(`--validate`와 `runCombat`) 실행하는 비동기 작업이므로, 동기 호출하면 `wiring-check.json`이 생기기 전에 완료 알림이 먼저 뜨고, 검사 종료 뒤 `EVENTS.changed`(`scope: 'gym'`)도 다시 쏘지 않아 `ExperimentSheet`·`PlayConnection`·`TodoTab`이 갱신되지 않는다. 사용자가 「멈추기」로 끊은 실행(`run.state === 'stopped'`)에서 불필요하게 돌지 않도록 조건도 정해야 한다.

5. **`3-2`의 `layout.ts` 줄 번호 인용이 틀렸다.**
   - 설계(`W19-2-design.md:297`)는 `asset.json`을 읽는 곳으로 `app/src/main/assets/layout.ts:60-90`을 적었다.
   - 실제 `:60-78`은 `hurtboxes()`, `:80-95`는 `parseMotionLayout()`이고, `asset.json`을 읽는 `readAssetLayout`은 `app/src/main/assets/layout.ts:98-110`이다.

6. **`4-4`의 `MakerView.humanCheck` 단일 필드는 `getMake` 구조와 맞지 않는다.**
   - 설계(`W19-2-design.md:437, 628`)는 `getMake`(`app/src/main/maker/usecases.ts:748-807`)가 "보이는 단계의 지금 시도 폴더"에서 `human-check.json`을 읽어 `MakerView.humanCheck` 한 개로 넘긴다고 적었다.
   - 실제 `getMake`는 main 프로세스에서 에셋 전체 상태를 돌려줄 뿐, 화면(`Progress.tsx`)에서 사용자가 어느 단계 탭을 열어 보고 있는지 모른다. 기존 `diagnoses: Partial<Record<StepId, MakerDiagnosis>>`(`usecases.ts:802`)처럼 단계별 맵(`Partial<Record<StepId, HumanCheckView>>`)으로 넘겨야 이전 확정 단계 탭을 볼 때도 어긋나지 않는다.

7. **`4-4`의 04 위치 표시 대상 컴포넌트 인용이 틀렸다.**
   - 설계(`W19-2-design.md:446`)는 `PixelComparison.tsx:151-178`(`PixelWarnings`)로 상자 칸을 칠한다고 적었다.
   - 실제 `PixelWarnings`(`app/src/renderer/assets/maker/PixelComparison.tsx:151-179`)는 자동 검사 경고 목록 UI이고, 그림 위에 사각형을 그리는 곳은 `PixelComparison`의 `selection` prop과 `.mk-split-marks` SVG(`PixelComparison.tsx:113-116`)다.

8. **`5-3`의 `agy` 검토자 제외 처리에서 `reviewBridge.ts`와 `skillLook.ts` 로직이 깨진다.**
   - 설계(`W19-2-design.md:541`)는 검토자 후보에서 `agy`를 빼고 작성자 값으로만 `agy`를 받으면 된다고 적었다.
   - 실제 `app/src/main/infra/reviewBridge.ts:20`은 `if (!isAgentId(by))`로 검사하고(`providers/index.ts:15`의 `AGENT_IDS.includes`), 11줄 타입은 `by: 'claude' | 'codex'`다. `AGENT_IDS`에 `'agy'`를 넣는 순간 `isAgentId('agy')`가 참이 되어 타입 오류와 잘못된 검토자 통과가 동시에 생긴다. `reviewBridge.ts:20`은 `by === 'claude' || by === 'codex'`로 따로 검사해야 한다.
   - `app/src/main/gym/skillLook.ts:17, 27, 61-65`도 `agent = z.enum(['codex', 'claude'])`를 작성자 검증(:61)과 `reportSchema.reviewer`(:27)에 같이 쓰고, 64줄은 `AGENT_IDS.find((id) => id !== by)`를 쓴다. 작성자 스키마(`author`)와 검토자 스키마·목록(`['claude', 'codex']`)을 분리해야 한다.
   - `app/src/main/agents/providers/types.ts:19, 27-30`은 `reviewModel`, `prepareReview`, `buildReviewArgs`, `readReviewOutput`을 필수 메서드로 요구하므로, `agy.ts`에서 이 네 항목을 어떻게 처리할지(선택 필드로 바꿀지 예외를 던질지) 정해야 한다.
   - 같은 줄의 `tools/make/split.py:3` 인용은 실제 argparse 코드가 아니라 파일 상단 주석(docstring)이다.

---

## 2. 빠진 것

1. **`1-2` `playAddon.ts` 저널 공유 충돌과 `gymEnable`의 수정 확인 `token` 누락**
   - `readStop`(`app/src/main/gym/playAddon.ts:152-158`)은 `.workbench/addon-update.json`에서 `workbench_play-` 경로 정규식을 고정 검사한다. `gym`과 `workbench_play`가 같은 저널 파일을 쓰면서 `addon` 필드로만 나누면(`W19-2-design.md:66, 617`), 한쪽 바꾸기가 중단됐을 때 다른 쪽 `readPlayAddon`이 그 저널을 읽고 잘못된 오류를 띄우지 않도록 `addon`별 필터링 규칙이 필요하다.
   - 또 기존 `updatePlayAddon(game, source, token)`(`playAddon.ts:228-235`)은 게임 안 파일을 사용자가 손수정(`edited`)했을 때 화면의 확인 `token`을 받아 덮어쓴다. 새 IPC `gymEnable(gameId)`(`W19-2-design.md:637`)에는 `token` 인자가 없어, `addons/gym`을 사용자가 수정한 경우 어떻게 확인하고 덮어쓸지 경로가 비어 있다.

2. **`1-3` `project.godot` 쓰기와 `hasGymAutoload`의 경계 조건**
   - `hasGymAutoload`(`app/src/main/gym/tscn.ts:199-201`)는 `/^[ \t]*Gym[ \t]*=/m`만 확인하고 값이 `*res://addons/gym/gym.gd`인지 검사하지 않는다. 게임이 다른 경로를 가리키는 `Gym=` 줄을 이미 갖고 있으면 `enableGymInProject`는 쓰기를 거부하는데(`W19-2-design.md:73`), `plugin.cfg`만 켜져 있으면 `hasEnabledGym`이 참을 돌려줄 수 있다.
   - `enableGymInProject`가 다뤄야 할 문법 경계도 명시돼 있지 않다: 빈 `enabled=PackedStringArray()`에 넣을 때 선행 쉼표 방지, 이미 `"res://addons/gym/plugin.cfg"`가 있을 때 중복 삽입 방지, 줄 끝 `;` 주석, `tscn.ts:207` 정규식이 허용하는 여러 줄 `PackedStringArray(...)` 처리.

3. **`1-6` `checkWiring` → `runCombat` 호출 인자와 동시 실행 충돌 처리 누락**
   - 설계(`W19-2-design.md:147`)는 `checkWiring`이 `runCombat(..., { scope: 'skill' })`을 불러 `defaultSkillCases`를 돌린다고 적었다.
   - 실제 `combatInput`(`app/src/main/gym/combat.ts:46-57`)은 `target`(피격자 캐릭터 이름)과 `bundle`(스킬이 참조하는 이펙트 정의를 포함한 `PlayBundle`)을 필수로 요구하며, `checks.json`이 이미 저장된 스킬은 `selection.defaultOnly: true`를 넘기지 않으면 저장된 케이스를 돌린다.
   - 피격자 캐릭터를 어떻게 고를지(캐릭터가 하나뿐이면 자기 자신으로 둘지), 스킬이 참조하는 이펙트가 빠져 있을 때 어떤 오류를 `wiring-check.json`에 남길지, 이미 전투 검사가 실행 중이라 `running.has(game.id)`(`combat.ts:119`)에 걸릴 때 대기할지 실패로 남길지가 빠져 있다.

4. **`1-1` `SkillViews.tsx`의 `[실험 열기]` 내비게이션 경로 누락**
   - 설계(`W19-2-design.md:32`)는 스킬 → Godot 검사의 「내 게임 준비」 칸에서 진행 중인 잇기 실험을 `[실험 열기]`로 열게 했다.
   - 현재 `SkillsTab`(`app/src/renderer/gym/GymTab.tsx:68-72`)은 `PlayLibrary`에 실험 열기 콜백을 내려주지 않는다(`PlayLibrary` → `SkillSheet` → `SkillViews` 전체에 `onOpenExperiment` prop이 없음).

5. **`3-2` `CharacterView`의 `reactions` 노출 경로와 `readAssetLayout` 오류 격리 누락**
   - 설계(`W19-2-design.md:297, 590, 593`)는 `AssetManifest.reactions`와 `layout.ts` 읽기만 적었다. 그러나 `EffectsLab.tsx:61, 115`와 `CombatLab.tsx:82`는 `AssetManifest`가 아니라 `window.wb.getCharacter`가 돌려주는 `CharacterView`를 읽는다. `CharacterView`(`app/src/shared/contracts/assets.ts:169-192`)와 `getCharacter`(`app/src/main/assets/scan.ts:310-353`)에 `reactions`를 싣는 작업이 빠져 있다.
   - 또한 `readAssetLayout`(`app/src/main/assets/layout.ts:98-110`)은 `try` 안에서 예외가 나면 캐릭터 전체 동작을 1프레임 시트로 떨어뜨린다(`:108`). `reactions` 값이 깨지거나 없는 동작을 가리킬 때(`W19-2-design.md:298`) 예외를 던지지 않고 별도 경고 목록으로 격리해야 기존 동작 표시가 깨지지 않는다. (참고: 재등록 시 `staticRegistration.ts:1283`, `transfer.ts:135-169`, `animation.ts:1275` 세 경로 모두 최상위 필드를 유지한다.)

6. **`3-3` `StageView`의 피격·죽음 동작 전환 구현 대상 누락**
   - 설계(`W19-2-design.md:309, 593`)는 `StageView.tsx`에서 맞음 시각 이후 피격자 동작을 `reactions[combat.reaction]` 또는 `death`로 바꿔 재생한다고 적었다.
   - 실제 `StageView.tsx:85-100, 180-290`은 피격자 동작 1개와 비트맵 1장(`tBitmap`)만 읽고, 그림은 `stagePaint.ts:15-91`(`Live`, `drawLive`)와 `effects.ts`(`sceneAt`)가 그린다. 반응 동작용 비트맵·재생 시간 전달과 `stagePaint.ts` 수정이 `19-2c` 파일 목록에서 빠져 있고, 자유 실험의 `Scene = 'hit' | 'miss'`(`effects.ts:176`)에 「쓰러짐 보기」 상태를 어떻게 얹을지도 구체화가 필요하다.

7. **`3-4` `SkillEffectFields` 어댑터 문제(추정 확인)와 A/B 슬롯·고정 효과 관계 미정의**
   - 설계(`W19-2-design.md:323`)가 `(추정)`으로 남긴 `SkillEffectFields`(`app/src/renderer/assets/play/SkillFields.tsx:157-162`)는 `draft: SkillFile`과 `set: (patch: Partial<SkillFile>) => void`를 받는다. `EffectsLab.tsx:67-78`은 자유 실험에서 `SkillFile`이 아니라 `EffectProfile`(`LabState`)을 쓰므로 그대로 끼워 넣을 수 없고 래퍼나 분리가 필요하다.
   - 또 `W19-2-design.md:625`는 저장 형식의 `effects?: SkillEffect[]`를 `A`/`B` 밖 최상위에 두었는데, A/B 비교에서 두 슬롯이 이펙트 목록을 공유하는지 따로 갖는지, 그리고 `SkillEffectFields`의 `onOpenEffect`를 눌렀을 때 팝오버(`EffectSheet`)를 띄울지 목록으로 이동(`onPlayAsset`)할지가 빠져 있다.

8. **`4-1` `status.py finish` 검사의 `state` 조건 누락 및 `clip_pkg` 임포트 `(추정)` 확인**
   - `status.py`의 `finish()`(`tools/make/status.py:1033-1073`)는 `needs_review`뿐 아니라 `failed`와 `done`(`tools/make/steps/01-design.md:71-72`, 후보 1장일 때)에도 호출된다. `W19-2-design.md:392`는 `state` 조건을 적지 않았는데, `failed`로 끝낼 때 이전 시도의 깨진 `human-check.json` 때문에 실패 보고 자체가 막히지 않도록 `state == "needs_review"`일 때만 검사해야 한다.
   - `W19-2-design.md:393`이 `(추정)`으로 남긴 `clip_pkg`의 `tools/make` 임포트는 이미 확인된다. `tools/animate/clip_pkg/review.py:13-14`가 `aseprite_io`, `quality`, `model_review`를 `tools/make`에서 바로 임포트하므로 `human_check.py`를 복제하지 않고 그대로 임포트하면 된다.

9. **`4-1` `01-design` 다중 후보에서 `subject` 해시와 `where` 검증 기준 보완**
   - 설계(`W19-2-design.md:355, 384, 389`)는 `subject`를 `{ path, sha256 }` 배열로 두고 01에서 후보마다 `where`를 적을 수 있다고 했다. 01에서 후보 3장이 남았을 때 `subject`에 세 후보 모두를 넣어야 하는지, `where.image`가 `subject` 목록 안에 있어야 하는지, `box` 좌표가 해당 PNG 크기 안에 들어가는지(`human_check.py` 검사 항목)를 정해 둬야 구현이 흔들리지 않는다.

10. **`4-4` 애니메이션 `HumanCheck`의 프레임 클릭 연동과 「이상함」 상태 전달 경로 누락**
    - 설계(`W19-2-design.md:442, 447`)는 `AnimationReview`의 `side`(`app/src/renderer/assets/AnimationPanel.tsx:668`)에 `HumanCheck`를 두고 프레임 번호 클릭 시 재생기를 멈춘다고 적었다.
    - 실제 `AnimationPanel.tsx:652-687, 751-777`에서는 `AnimationReview`가 `side`를 만든 뒤에 `AnimationClipReview`가 `useClip`(:755)을 생성하며, `PickedFrame` 컨텍스트(:687)는 선택된 프레임 번호(`number`)만 내려주고 `pick(frame)` 콜백은 넘기지 않는다. 또한 「이상함」 항목을 다시 요청 이유(`AnimationPanel.tsx:402`)에 붙이려면 `AnimationReview`에서 `AnimationJobView`로 상태를 끌어올리는 경로도 필요하다.

11. **`5-2` agy 확인 A에서 `partrig` MCP 전달, 대화형 명령(`-i`), `--disable-slash-commands` 확인이 빠짐**
    - `AgentLaunch`(`app/src/main/agents/launch.ts:128`)는 애니메이션 7단계 손질에 `partrig` MCP를 붙인다. 실제 `agy --help`에는 `--mcp-config` 옵션이 없고 `agy mcp` 하위 명령과 `--settings`만 있다. `--settings`로 세션 전용 MCP를 붙일 수 있는지, 아니면 `agy`에서 애니메이션 손질은 `runProblem`으로 막을지가 확인 A(5-2)와 5-3에 빠져 있다.
    - `agy --help`에는 대화형 시작용 `-i` / `--prompt-interactive`와 인쇄 모드 슬래시 명령 차단용 `--disable-slash-commands`가 있다. `buildManualCommand`(`5-3`, `launch.ts`)에서 `agy -i "<prompt>"`를 써야 하는지, 비대화형 실행에서 프롬프트가 `/`로 시작할 때 오작동하지 않게 `--disable-slash-commands`를 붙일지도 확인 A에 넣어야 한다.

12. **`1-8` v1 `play-connection.json`에 통과 기록이 없을 때의 사용자 안내 누락**
    - v1에서 `wiringConfirmed: true`와 `scene`을 저장했지만 통과한 `combat-runs` 보고서가 없는 게임은 v2로 읽힐 때 「장면 있음 · 검사 통과 전」으로 한 단계 내려간다(`W19-2-design.md:169`). 검사 실행 자체는 `ready`로 허용되지만, 기존에 「연결됨」으로 보던 사용자가 왜 바뀌었는지 알 수 있게 한 줄 안내를 둘지 정해 두는 편이 좋다.

---

## 3. 겹침과 순서 꼬임

1. **`19-2-0`이 `shared/gymPlayConnection.ts`를 새 모양으로 바꾸면 `19-2-0` 커밋에서 `npm run typecheck`가 즉시 실패한다.**
   - `W19-2-design.md:590`은 `19-2-0`에서 `shared/gymPlayConnection.ts`를 새 상태 모양(`gym: { copied, enabled, old }`, `verified`, `wiring`)으로 바꾸고 `npm run typecheck`를 통과시킨다고 적었다.
   - 그러나 그 타입을 소비하는 `main/gym/playConnection.ts`, `renderer/gym/PlayConnection.tsx`, `SkillViews.tsx`, `GymTab.tsx`는 모두 `19-2a`에 남아 있다(`:591`). 기존 필드(`gymInstalled`, `gymCopied`, `wiringConfirmed`, `step`)를 `19-2-0`에서 빼면 `19-2-0` 자체가 컴파일되지 않는다.

2. **`19-2a`와 `19-2b`의 `PlayLibrary.tsx`·`SkillSheet.tsx` 파일 범위가 어긋난다.**
   - `W19-2-design.md:603`은 `SkillSheet.tsx`를 `19-2b`만 고친다고 적었다.
   - 그러나 `19-2a`의 `[실험 열기]` 버튼(`:32`)을 `SkillViews.tsx`에서 동작시키려면 `GymTab.tsx` → `PlayLibrary.tsx` → `SkillSheet.tsx` → `SkillViews.tsx` 경로를 연결해야 한다. 둘 다 `codex-a` 차례라 병렬 충돌은 아니지만 `19-2a` 파일 목록에 `PlayLibrary.tsx`·`SkillSheet.tsx`를 명시해야 한다.

3. **`19-2a`의 `GymTab.tsx`와 `19-2c`의 `EffectsLab` `onRequestMotion`(E11) 연결이 겹친다.**
   - 리드 순서(`W19-2-design.md:668`)는 `19-2c`의 피격·쓰러짐 고르기에서 없는 동작을 요청할 때 `19-1b` E11의 `onRequestMotion`을 그대로 쓰라고 정했다.
   - `plan-wave19.md:107-108`에서 E11은 `CombatLab`과 `SkillFields`에 붙어 있고 `EffectsLab`에는 없을 수 있다. `19-2c`가 `EffectsLab`에도 피격 동작 고르기를 넣으므로(`W19-2-design.md:303`), `GymTab.tsx`에서 `EffectsLab`으로 `onRequestMotion`을 넘겨야 한다면 `19-2a`(codex-a)와 `19-2c`(codex-b)가 **`GymTab.tsx`에서 충돌**한다. `19-1b`에서 `EffectsLab`에 미리 내려주거나 `19-2-0`에서 prop 자리를 열어 둬야 한다.

4. **`19-2a`의 `checkWiring`이 `main/gym/combat.ts`를 고쳐야 하면 `19-2c`와 같은 파일에서 충돌한다.**
   - `19-2c`가 `main/gym/combat.ts`에 `reactions` 자동 채우기를 넣는다(`W19-2-design.md:593`).
   - `19-2a`의 `checkWiring`이 `runCombat` 호출 시 기본 케이스 강제(`defaultOnly`)나 `target` 기본값 처리 때문에 `combat.ts`를 수정해야 하면 `codex-a`와 `codex-b`가 `main/gym/combat.ts`에서 충돌한다. `19-2a`는 기존 `runCombat`의 `selection` 시그니처(`combat.ts:116`)만 쓰는지 먼저 확정해야 한다.

5. **`19-2d`의 `PixelComparison.tsx` 위치 보기와 `19-1a` E5의 「고친 칸 보기」 분홍 덧칠이 기능적으로 충돌한다.**
   - `19-2`는 `19-1a` 머지 뒤 시작하므로 텍스트 충돌은 피하지만(`W19-2-design.md:667`), 동작 상호작용이 빠져 있다.
   - `19-1a` E5는 「고친 칸 보기」 분홍 덧칠이 켜진 동안 `.mk-split-marks`(경고 사각형)를 숨기고 `PixelWarnings`를 「상세 보기」 안으로 옮긴다(`plan-wave19.md:80-82`). `19-2d`에서 사용자가 `HumanCheck`의 [위치 보기]를 눌렀을 때 「고친 칸 보기」가 켜져 있으면 사각형이 가려져 반응이 없어 보인다. [위치 보기] 클릭 시 「고친 칸 보기」를 자동으로 끄고 `selection`을 세우는 규칙이 필요하다.

6. **`19-2c`와 `19-3` 사이의 `gym/lab/<id>.json` 확장 필드 보존 계약**
   - `19-3`은 `19-2c` 머지 뒤 `EffectsLab.tsx`와 `StageView.tsx`를 고치므로 작업 순서는 맞다(`W19-2-design.md:669`).
   - 다만 `19-2c`의 `labSave`·`labList`가 `equip` 필드를 읽고 그대로 다시 쓰는 동작(`:329`)을 단위 시험에 명시해 두어야, `19-3`이 장비 필드를 붙일 때 `lab.ts` 검증에 걸리지 않는다.

7. **`19-2a`와 `19-2f`의 `SettingsDialog.tsx` 경계**
   - `W19-2-design.md:583`이 `19-2f`를 `19-2a` 합친 뒤로 잡았으므로 순서는 안전하다. 다만 `19-2f`의 `agy` 설정 추가가 `AgentSettingsFields.tsx`에만 닫히는지, `SettingsDialog.tsx`의 에이전트 상태 전달까지 건드리는지 착수 전에 파일 목록을 맞춰 두는 편이 좋다.

---

## 4. 제안

1. **`shared/gymPlayConnection.ts` 변경을 `19-2-0`에서 빼고 `19-2a`로 옮기고, `19-2-0`에 `CharacterView.reactions`를 넣는다.**
   - `GymPlayConnection`은 `19-2a`만 쓰므로 `19-2-0`에 두면 타입 오류만 만든다. `19-2-0`은 두 담당자가 실제로 공유하는 파일(`shared/ipc.ts`, `shared/contracts/api.ts`, `preload/index.ts`, `shared/contracts/assets.ts`(여기에 `CharacterView.reactions` 포함), `shared/contracts/gym.ts`, `shared/play/types.ts`, `shared/skillNames.ts`, `shared/lab.ts`)만 바꾸고, `shared/gymPlayConnection.ts`는 `19-2a`에서 구현과 함께 한 번에 바꾸면 `19-2-0`의 `npm run typecheck`가 깨끗하게 통과한다.

2. **애드온 업데이트 저널을 파일로 분리한다.**
   - `playAddon.ts`를 일반화할 때 `.workbench/addon-update.json` 하나에 `addon` 필드를 섞는 대신, `workbench_play`는 기존 `.workbench/addon-update.json`을 유지(하위 호환)하고 `gym`은 `.workbench/addon-update-gym.json`을 쓰면 두 애드온의 중단 복구가 서로 간섭하지 않고 `readStop` 로직도 단순해진다.

3. **`1-6 wiring`의 `input.json`에 `target` 캐릭터를 고정 기록하고, `afterRun`을 비동기 후처리로 분리한다.**
   - `requestWiring` 시점에 `target` 캐릭터를 정해 `input.json`의 `wiring.target`에 적어 두면 `request.md`에 안내한 피격자와 `checkWiring`이 `runCombat`에 넘기는 피격자가 항상 일치한다.
   - `orchestrator.ts`에서는 `runEnded`가 `run.state === 'succeeded'`일 때만 비동기 `afterRun(target)`을 예약하고, 끝난 뒤 `EVENTS.changed`와 `notifyDecision`을 이어 부르는 구조로 두면 알림·화면 갱신 순서가 어긋나지 않는다.

4. **`4-1` `status.py finish`의 `human-check.json` 검사는 `state == "needs_review"`로 한정하고, `clip_pkg`는 `tools/make/human_check.py`를 직접 임포트한다.**
   - `failed`와 `done`에서 검사를 건너뛰면 실패 보고나 단일 후보 완료가 막히지 않는다. `clip_pkg/review.py`는 이미 `tools/make` 모듈을 직접 임포트하므로 `human_check.py` 한 파일만 유지하면 형식 규칙이 두 군데로 갈라지지 않는다.

5. **`5-2` agy 확인 A에 `partrig` MCP(`--settings`), 대화형 시작(`-i`), `--disable-slash-commands`, `--json-schema`를 함께 넣는다.**
   - 리드가 확인 A를 돌릴 때 이 네 가지를 한 번에 확인해 두면, `19-2f`에서 애니메이션 손질 지원 여부와 복사용 명령 형식이 착수 전에 확정되어 되돌림이 없다.

6. **`3-4` 자유 실험 이펙트 편집은 `SkillFields.tsx`에서 `SkillFile`에 묶이지 않은 얇은 목록 컴포넌트를 뽑아 공유한다.**
   - `EffectsLab`에 가짜 `SkillFile`을 만들어 `SkillEffectFields`에 넘기기보다, `SkillEffect[]`와 `onChange`, `hitFrame`, `plays`, `effects`, `aMotion`, `frameCount`, `onOpenEffect`만 받는 목록 컴포넌트를 `SkillFields.tsx`에서 뽑아 두 화면이 공유하면 `19-3` 확장 때도 손대기 쉽다.
