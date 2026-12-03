# Wave 19-3 설계 노트 검토 (agy)

- 대상: `docs/design/app-update/notes/W19-3-design.md` (커밋 `69fbf3f5`, 리드 결정 포함)
- 기준: `docs/design/app-update/guide-feedback/decisions.md` (결정 2, 3의 「무기와 전투」, 5), `docs/design/app-update/notes/W19-2-design.md` (커밋 `2fce6423`), 현재 앱·도구·Godot 애드온 코드
- 요약: **틀린 곳 9건, 빠진 것 11건, 겹침·순서 7건, 제안 6건**

---

## 1. 틀린 곳

1. **`7절` `quarterCharacterReference`에 `turnedSkeleton(sk, +90)`만 넘기면 `ne` 참고 그림이 깨진다.**
   - `W19-3-design.md:203`이 `(추정)`으로 남긴 `yaw = +90` 부호 자체는 맞다. `app/src/shared/maker/vec3.ts:32-37, 95-101`에서 `quatFromAxisAngle([0, 1, 0], +90)`은 앞방향 `[1, 0, 0]`을 `[0, 0, -1]`로 돌리고, `stickFigure.ts:322`의 쿼터 투영 `[(x - z)/√2, (x + z)/√2 * groundDepth - ...]`에 넣으면 `(+1/√2, -groundDepth/√2)` 곧 오른쪽 위(`ne`)가 된다.
   - 그러나 `turnedSkeleton`(`2fb7f9a9:projection.ts:95-106`)은 옆모습 깊이 축 `z`로 `side`를 다시 매긴다(`z > 0.5 ? 'near' : z < -0.5 ? 'far' : 'center'`). `yaw +90`으로 돌리면 양쪽 팔다리가 `z ≈ 0`이라 모두 `center`가 되고 앞쪽 발끝·코가 `far`가 된다.
   - 그 결과 `stickFigure.ts`의 네 곳이 `se` 전제로 망가진다: (1) `poseQuarterBiped`(`:214`)가 `side === 'near'` 다리를 못 찾아 `null`을 반환하거나, 강제 `se` 정면 팔 위치·아래오른쪽 무기(`:244-270`)를 만든다. (2) `aimQuarterWeapons`(`:177-188`)가 무기를 무조건 `se` 방향(`quarterWeaponDirection`)으로 돌린다. (3) `drawQuarterBody`(`:433-441`)가 `side === 'near'`를 전경으로 쓰고 `shapedBiped`에서 `arm: 2`를 `torso: 1` 앞에 고정해 뒷모습(`ne`)의 등 가림이 깨진다. `quarterCharacterReference`에 방향 분기(쿼터 깊이 `(x + z)/√2` 기준 `side`·정렬, `ne`에서 `se` 전용 보정 해제)가 필요하다.

2. **`5절` `held.gd` 좌표 계산이 대상 스프라이트의 `position`·`offset`·`centered`와 홀수 너비 뒤집기를 놓친다.**
   - 설계(`W19-3-design.md:153-154, 161`)는 `character.add_child(held)`로 캐릭터 원점에 붙인 뒤 `at - (frameWidth/2, frameHeight) - grip`으로 두고 정수 픽셀로 반올림한다고 적었다.
   - 실제 게임에서는 `$AnimatedSprite2D`에 `position`, `offset`, `centered`, `scale`이 걸려 있는 경우가 많다(예: 발이 프레임 바닥보다 2px 위에 있어 `position.y = -14`인 경우). `held`가 `character` 원점만 기준으로 잡으면 캐릭터 그림과 무기가 어긋난다.
   - 또한 `at`과 `grip`은 0부터 세는 정수 픽셀 인덱스라 좌우 뒤집기(`flip_h`) 시 정확한 반전은 `frameWidth - 1 - at.x`와 `size - 1 - grip.x`다(빼기에서 `-1`이 상쇄되어 `frameWidth - size - at.x + grip.x`가 되지만, 둘 중 하나라도 `w - x`로 쓰면 1px 틀어진다). 홀수 `frameWidth`(예: 31)에서 `frameWidth / 2.0`을 `roundi`하면 양수·음수 반올림 방향 때문에 뒤집기 전후로 1px 튈 수 있으므로, 대상 스프라이트의 실제 왼쪽 위 좌표(`sprite.position + sprite.offset - (Vector2(w, h)/2 if sprite.centered else ZERO)`)를 기준으로 잡아야 한다.

3. **`3절` 아래팔 각도로 무기 자세를 고르는 식에 원형 각도 정규화가 없고, 뼈 이름이 고정돼 있다.**
   - 설계(`W19-3-design.md:119`)는 `held 각도 + W["arm_near_lo"]의 각도`에 가장 가까운 무기 자세를 고른다고 적었다.
   - `tools/make/rig2d.py:144-174`의 `solve`가 돌려주는 `aw`는 기본 자세에서 돈 각도 변화량이 맞지만, `:172`의 `ang(reach - knee) - ang(end - mid)`는 `(-360, 360)` 범위로 나오며 `[-180, 180)`으로 정규화되지 않는다. `held + aw`를 단순 차(`abs`)로 비교하면 `+310°`(실제 `-50°`)가 `swing_b(-70°)` 대신 `raised(110°)`에 가깝다고 오판한다. 원형 각도 거리 `abs(((a - b + 180) % 360) - 180)`로 비교해야 한다.
   - 또한 아래팔 뼈 이름은 `"arm_near_lo"`로 고정하지 말고 `ik_ends`(`rig2d.py:256`)처럼 `rig["ik"]["arm_near"]["bones"][1]`에서 읽어야 한다. `tools/animate/rig_partrig.py:109, 125`가 관절 좌표를 반올림하고 변형 각도를 `tol=2.5°`로 묶어 그리므로 `rig2d.solve` 원시 좌표와 실제 렌더 주먹의 차이도 B0-c에서 확인해야 한다.

4. **`남는 위험`의 `installAnimation`과 19-2 관계 서술이 19-2 노트(`2fce6423`)와 어긋난다.**
   - 설계(`W19-3-design.md:327`)는 "`animation.ts:1264`가 맞는 범위 같은 다른 필드를 지우는데, 맞는 범위는 19-2의 피격 동작 저장과 함께 봅니다"라고 적었다.
   - 실제 19-2 노트(`W19-2-design.md:593-594, 694-710`)는 `installAnimation`(`app/src/main/assets/animation.ts:1264`)도 `hurtboxes`도 고치지 않는다(19-2d가 `output()`의 `human-check.json` 읽기만 고침).
   - 참고로 `animation.ts:1275`는 `{ ...raw, motions }`로 저장하므로 `asset.json` 최상위 필드(19-2의 `reactions`, 19-3의 `swapWeapon`·`directions`)는 그대로 보존된다. `motions[motion]`(`:1264-1265`)은 `targetFree`(:1243)와 `COPYFILE_EXCL`(:1271) 때문에 기존 PNG를 덮지는 않지만, 옛 항목이 남아 있거나 `19-3b`(`hand`)·`19-3f`(`of`, `dir`)가 함께 쓸 때 기존 필드를 보존하도록 병합해 쓰는 편이 안전하다.

5. **`4절` 장비 탭의 `pad={48}` 고정과 탭 표시 조건이 `SpritePlayer.tsx`·`AssetsTab.tsx`와 충돌한다.**
   - `app/src/renderer/assets/player/SpritePlayer.tsx:31`의 `scaleOptions`는 `(frameWidth + 2) * s <= room`으로 `pad = 1`을 가정한다. 설계(`W19-3-design.md:143`)대로 `pad`를 48로 바꾸면 32×32 캐릭터 캔버스가 128×128이 되는데도 옛 배율을 골라 무대를 크게 넘친다. 같은 파일의 `LightOverlay`(`:128`)도 `pad = 1` 좌표를 가정하고, 실제 크기 칸(`:140`)은 `pad = 0`이라 프레임 밖으로 나간 무기가 잘린다.
   - `app/src/renderer/assets/AssetsTab.tsx:613`은 옆 칸 탭 줄(`sideHead`)을 `normalMaps`가 참일 때만 렌더링한다. 노멀맵(`_n.png`)이 없는 게임에서는 「장비」 탭이 아예 보이지 않으므로 `normalMaps || showEquipment` 조건으로 바꿔야 한다.

6. **`2절`·`7절`의 새 마지막 단계(`06-poses`, `07-directions`)가 `registrationOutput.ts`의 등록 판정에 막힌다.**
   - `app/src/main/assets/registrationOutput.ts:13, 271`: `isStaticRegistrationStep`과 `outputContract`가 `id === KIND_POLICY[kind].finishStepId`(`item`은 `'05-item'`)를 요구하므로, `06-poses`로 끝나는 무기 아이템은 `종류와 마지막 제작 단계가 일치하지 않습니다: item, 06-poses` 오류로 등록되지 않는다.
   - `registrationOutput.ts:15`: `hasV2Registration`은 캐릭터에서 `step === '04-touch' || step === '06-parts'`만 참을 반환한다. `07-directions`로 끝나는 캐릭터는 `false`가 되어 옛 v1 등록 경로(`app/src/main/assets/transfer.ts:376`)로 빠진다.

7. **`6절` `proposeSkillBoxes`의 `{ item }` 입력이 기존 부위 검증과 리그 전제에 걸린다.**
   - `app/src/main/gym/skillBoxProposal.ts:108`은 `rig`가 있을 때 `attackId`가 `options.parts` 문자열 목록에 없으면 `'동작에 있는 부위를 골라 주세요.'` 예외를 던진다.
   - 또한 리드 결정 10(`W19-3-design.md:341`)에 따라 부위가 없는(`rig === null`) 캐릭터도 찍은 `hand`로 무기를 들 수 있으므로, `{ item }` 입력은 `rig` 존재 여부와 무관하게 `motion.hand`와 `<아이템>.poses.png`에서 직접 상자를 계산하게 분기해야 한다.

8. **`6절` 피해 보정의 실제 전달 경로에서 핵심 실행 파일 4곳이 빠졌다.**
   - 식 자체(`max(0, round(amount * multiply + add))`)는 JS `Math.max(0, Math.round(...))`(`app/src/shared/arenaCombat.ts:216, 231`)과 GDScript `maxi(0, roundi(...))`(`godot/addons/workbench_play/combat.gd:188-211`)가 음이 아닌 수와 IEEE-754 float64에서 일치하고, 뒤의 `blockPercent` 반올림도 같다.
   - 그러나 `19-3c`(`W19-3-design.md:178-179, 266`)는 `arenaCombat.ts`, `combatCases.ts`, `combat.gd`, `workbench_play.gd`만 적고 무기를 전달·실행하는 4개 파일을 빠뜨렸다: `app/src/shared/arena.ts`(`ArenaRules`, `simulateArena`), `app/src/main/gym/combat.ts`(`combatInput`, `fingerprint`, `cases` 생성), `tools/gym/arena_runtime.gd`(Workbench 기본 장면 실행기, `:33`), `godot/addons/workbench_play/check.gd`(내 게임 장면 실행기, `:38-44`). 이 넷을 고치지 않으면 앱 계산과 Godot 검사(기본·내 게임 모두)에 무기 피해 보정이 전달되지 않거나 서로 값이 어긋난다.

9. **코드 줄 번호 인용 2곳이 틀렸다 (`types.ts`, `rig_ops.py`).**
   - `W19-3-design.md:31`: 공격 상자 좌표 기준은 `app/src/shared/play/types.ts:173-174`가 아니라 **`types.ts:175-176`**이다(`:173-174`는 `activeEnd`, `hitFrame`).
   - `W19-3-design.md:121`: `rig_check`는 `tools/animate/clip_pkg/rig_ops.py:141`(`check_rig_plan`)이 아니라 **`rig_ops.py:38`**이다. (참고: 같은 줄의 `(추정)`인 모르는 키 거절 여부는 `tools/animate/motion_check.py:266`과 `tools/animate/clip_pkg/user_poses.py:59-91`을 확인한 결과 둘 다 `poses[].hand`를 무시하므로 거절하지 않는다.)

---

## 2. 빠진 것

1. **비대화형 Claude Code 도구 허용 목록(`tools/agent/run`, `launch.ts`)에 새 도구 2개 누락**
   - `19-3a`가 `tools/make/poses.py`, `19-3e`가 `tools/make/directions.py`를 추가하지만 두 묶음 목록(`W19-3-design.md:264, 268`) 모두 `tools/agent/run:24-30`(`PYTHON_TOOLS`)과 `app/src/main/agents/launch.ts:44`(`MAKE_TOOLS`)가 빠져 있다. 넣지 않으면 앱이 실행한 Claude Code가 두 명령을 부르는 즉시 종료 코드 126으로 거절된다.

2. **`19-3b`·`19-3f` 파일 목록에 `main/assets/scan.ts`와 `19-3b`의 `main/assets/layout.ts` 누락**
   - `19-3b`(`W19-3-design.md:265`)는 `shared/contracts/assets.ts`에 `hand`·`swapWeapon`을 넣지만 실제로 `asset.json`에서 읽어 `MotionView`·`CharacterView`에 채우는 `app/src/main/assets/layout.ts`와 `app/src/main/assets/scan.ts`가 목록에 없다.
   - `19-3f`(`:269`)도 `layout.ts`만 적고 `scan.ts`(`readMotion`, `getCharacter`)를 빠뜨렸다.

3. **`19-3b`·`19-3c` 파일 목록에 `app/src/shared/ipc.ts` 누락**
   - `19-3b`(`saveHand`, 장비 읽기·저장)와 `19-3c`(`saveItemCombat`)가 `main/assets/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`만 적고 채널 이름표 파일인 `app/src/shared/ipc.ts`를 빠뜨렸다(`W19-3-design.md:265-266`).

4. **`19-3c` 파일 목록에 `app/src/renderer/skills/SkillSheet.tsx` 누락**
   - 6절은 스킬 화면에 "들고 있는 무기: 곡괭이"(`W19-3-design.md:167`)와 "이 무기의 스킬 목록에 없음"(`:180`)을 보여 준다고 했지만 `19-3c` 파일 목록(`:266`)에는 `SkillSheet.tsx`가 빠져 있다.

5. **`3절` 부분 수정(`target_frames`), `hold.py` 빈 프레임(`{}`), `layer` 슬롯 조회 규칙 누락**
   - `tools/animate/clip_pkg/rig_ops.py:125-126`의 `pose_keys`는 `poses[].hand`를 비교하지 않아 부분 수정에서 선택 밖 프레임의 `hand`를 고쳐도 범위 검사에 걸리지 않는다.
   - `tools/animate/clip_pkg/hold.py:60, 98, 112-119`는 `move`도 `rows`도 없는 빈 프레임 `{}`(등록 원본 그대로, `tools/animate/RUNBOOK.md:101`)를 자주 쓰며 `move`가 하나도 없으면 `rig`를 읽지 않는다. `hand.py`가 빈 프레임과 `move`+`{}` 혼합 프레임에서 기준 그림 손 값을 쓰도록 명시해야 한다.
   - `layer` 판정(`W19-3-design.md:120`)은 `poses[].order`의 키가 **슬롯 이름**(`rig2d.py:225`)이므로 `rig["ik"]["arm_near"]["bones"][1]`이 속한 슬롯과 `torso` 슬롯의 정렬 순위를 비교한다고 못 박아야 한다.

6. **`2절` `06-poses`의 `validItemOutput` 확장, `FixType`, `STEP_INPUTS` 누락**
   - `app/src/main/assets/staticRegistration.ts:124-130`의 `validItemOutput`은 `size`와 `grip`만 검사한다. `06-poses` 완료 아이템 등록 시 `poseSet`과 `<아이템>.poses.png` 크기(`size*4 × size`) 검증 규칙이 빠져 있다.
   - 자세별 잡는 점 수정(`06-poses/grips.json`)은 `05-item`의 단일 `grip`(`app/src/shared/maker/steps.ts:8, 54`, `tools/make/status.py:488-495`)과 구조가 다르다. 새 `FixType`(예: `'poses'`) 추가와 `status.py`의 `fix_edits`·`STEP_INPUTS`(`06-poses` 입력 = `04-touch/base.png`, `item.json`) 규칙을 정해야 한다.

7. **`6절` 스킬 화면 「Godot 검사」에서 장착 무기가 `checks.json`·`fingerprint`에 미치는 영향 미정의**
   - 스킬 화면의 「Godot 검사」가 `.workbench/equipment.json`의 장착 무기를 자동 적용하면, 장비 칸에서 무기를 바꿀 때마다 기존 `checks.json`의 `damageTaken` 기대값이 틀어지고 `fingerprint`(`app/src/main/gym/combat.ts:86`)도 깨진다. 기본 스킬 검사를 맨손으로 돌릴지 무기를 포함할지(포함하면 `snapshotFiles`와 `fingerprint`에 `equipment.json`·`item.json` 추가) 정해야 한다.

8. **`5절` `held.gd`의 `Sprite2D` 지원·`poseSet` 없는 아이템·상대 경로 처리 누락**
   - `README.md:68` 선례는 `Sprite2D`와 `AnimatedSprite2D`를 모두 지원하는데 `held.gd`(`W19-3-design.md:154`)는 `AnimatedSprite2D`만 적혀 있다.
   - `set_item`에 `poseSet`이 없는 일반 아이템을 넘겼을 때의 동작(무기 숨김 + `push_warning`)과 `poseSet.sheet` 상대 경로 해석(`item_path.get_base_dir().path_join(sheet)`)을 명시해야 한다.

9. **`7절` `07-directions`의 `STEP_INPUTS` 분기와 3/4 탑다운 기준 그림 처리 누락**
   - `07-directions`는 부위 캐릭터(`06-parts/recompose.png`)와 그림만 캐릭터(`04-touch/base.png`)의 입력 파일이 다르므로 `tools/make/status.py:72-75`의 `STEP_INPUTS`를 고정 튜플로 넣을 수 없고 `input_files()`에서 분기해야 한다.
   - 위에서 보는 게임인데 기준 그림이 3/4일 때 `e`, `s`, `n` 세 방향을 모두 새로 그리면(리드 결정 5, `W19-3-design.md:197, 336`), `기준그림.png`(3/4)와 `기준그림-e.png`(옆모습)가 함께 존재한다. 이때 `directions.base`와 `e` 방향 동작 요청이 `기준그림.png`가 아닌 `기준그림-e.png`를 원본으로 쓰는지 규칙이 빠져 있다.

10. **`4절` 장비 칸이 `poseSet` 있는 등록 아이템 목록을 읽는 경로 누락**
    - 현재 `AssetPresentation`(`app/src/shared/contracts/assets.ts:47-51`)에는 `item` 종류가 없고, `CharacterRow`에도 아이템 `poseSet`·`combat` 정보가 없다. 장비 칸(`19-3b`)과 아이템 「전투」 카드(`19-3c`)가 등록 아이템의 `item.json`을 읽을 경로(`AssetPresentation` 확장 또는 전용 목록 IPC)를 정해야 한다.

11. **`6절` `ActorSprite.held`의 `flash`·잔상(`alpha`) 처리 누락**
    - `app/src/renderer/gym/effectsDraw.ts:32-46`의 `sprite()`는 `flash > 0`일 때 `OffscreenCanvas`에 캐릭터 프레임만 그려 틴트를 입힌다. 무기도 함께 번쩍이게 할지 캐릭터만 번쩍이게 할지, 그리고 `CombatReplay.tsx:173`·`ArenaReplay.tsx:233`·`effectsDraw.ts:92`의 잔상 호출에도 `held`를 넘길지 빠져 있다.

---

## 3. 겹침과 순서 꼬임

1. **S2 병렬 묶음 `19-3c`(codex-a)와 `19-3d`(codex-b)가 `SkillSheet.tsx`에서 충돌한다.**
   - `19-3c`는 스킬 화면에 장착 무기 줄과 스킬 목록 안내를 넣느라 `SkillSheet.tsx`를 고쳐야 한다(`W19-3-design.md:167, 180`).
   - `19-3d`는 「무기에서 제안」을 `AgentBoxProposal.tsx:57`에 붙이고 장착 무기 ID를 `AgentBoxProvider`로 넘겨야 하는데, `AgentBoxProvider`를 렌더링하는 파일이 `SkillSheet.tsx`다. 둘을 동시에 열면 같은 파일에서 충돌한다.

2. **S1 병렬 묶음 `19-3a`(codex-a)와 `19-3b`(codex-b)가 `shared/contracts/assets.ts`·`layout.ts`·`scan.ts`에서 충돌할 위험이 크다.**
   - `19-3a`가 `staticRegistration.ts`에서 `asset.json`에 `swapWeapon`과 `motions.기준그림.hand`를 쓰고 `item.json`에 `poseSet`을 기록하며, `19-3b`가 `shared/contracts/assets.ts`·`layout.ts`·`scan.ts`에서 같은 필드를 읽는다(`W19-3-design.md:264-265`).
   - `19-3a`의 선커밋(`shared/weapon.ts`, `:251`)에 `shared/contracts/assets.ts`의 새 필드(`swapWeapon`, `hand`, `ItemOutput`)와 `shared/ipc.ts`까지 같이 넣어 main에 올리지 않으면 두 묶음이 동시에 같은 계약 파일을 건드린다.

3. **S3 병렬 묶음 `19-3e`(codex-a)와 `19-3f`(codex-b)가 `shared/contracts/assets.ts`에서 충돌할 위험이 있다.**
   - `19-3e`는 `staticRegistration.ts`에서 `asset.json`에 `directions`와 `motions.기준그림-<방향>.{ of, dir }`을 쓰고(`W19-3-design.md:217, 302-303`), `19-3f`는 `shared/contracts/assets.ts`와 `main/assets/layout.ts`에 같은 타입을 추가한다(`:269`). S3도 시작 전에 `shared/contracts/assets.ts`의 `directions`·`of`·`dir` 타입만 먼저 main에 넣어야 충돌이 없다.

4. **`19-3d`의 "제안 입력 타입이 있는 shared 파일"을 구체 경로로 못 박아야 한다.**
   - `W19-3-design.md:267`의 "제안 입력 타입이 있는 shared 파일"은 실제 `app/src/shared/skillAgentTools.ts:13`(`SkillBoxProposalInput`)이다. `19-3c`와 겹치지 않으므로 경로를 명시해 두면 안전하다.

5. **`W19-3-design.md`의 19-2 참조 문구와 실제 19-2(`2fce6423`) 간 차이 정리 필요**
   - 리드 결정 11(`W19-3-design.md:342`)대로 19-3 전체가 19-2 병합 뒤에 시작하므로 병렬 충돌은 없다. 다만 19-2 최종본(`2fce6423`)에서 `19-2c`가 `stagePaint.ts`와 `SkillFields.tsx`를, `19-2a`가 `SkillSheet.tsx`·`PlayLibrary.tsx`를, `19-2d`가 `animation.ts`·`AnimationPanel.tsx`·`clip_pkg/review.py`·`status.py`를 모두 고치므로, 19-3 구현자는 착수 시 19-2 머지 후 main 기준으로 줄 번호를 다시 찾아야 한다.

6. **`19-3c`가 `check.gd`와 `tools/gym/arena_runtime.gd`를 고칠 때 `playAddonVersions.json` 갱신 누락 주의**
   - S1(`19-3b`) → S2(`19-3c`) → S3(`19-3f`) 순으로 단계마다 한 묶음만 애드온을 고치게 나눈 것은 맞다(`W19-3-design.md:249`). S2에서 `19-3c`가 `check.gd`까지 고치면 `check.gd`도 `playAddonVersions.json` 대상이므로 `npm run addon-versions`를 반드시 다시 돌려야 한다.

7. **`19-3a`와 `19-3e`의 `tools/agent/run`·`launch.ts` 수정은 S1·S3 직렬이라 안전하다.**
   - `19-3b`는 기존 `clip.py`의 하위 명령(`clip.py hand`)만 더하므로 `tools/agent/run`과 `launch.ts`를 건드리지 않아 `19-3a`와 겹치지 않는다.

---

## 4. 제안

1. **S1 선커밋(`shared/weapon.ts`)에 `shared/contracts/assets.ts`·`shared/ipc.ts` 계약을 함께 넣고, S2·S3도 시작 전에 얇은 계약 선커밋을 둔다.**
   - S1 선커밋에 `AssetManifest.swapWeapon`, `SheetLayout.hand`, `MotionView.hand`, `CharacterView.swapWeapon`, `ItemOutput`과 S1 IPC 채널 선언을 같이 넣으면 `19-3a`와 `19-3b`가 단 한 파일도 겹치지 않는다.
   - S2에서는 `AgentBoxProposal`이 장착 무기 ID를 자체적으로 읽게(또는 선커밋으로 `SkillSheet.tsx`에 `equippedItem` prop 자리만 먼저 열기) 하면 `19-3c`와 `19-3d`의 `SkillSheet.tsx` 충돌이 사라진다.
   - S3 선커밋에 `AssetManifest.directions`·`SheetLayout.{ of, dir }`를 먼저 넣으면 `19-3e`와 `19-3f`가 충돌하지 않는다.

2. **`5절` `held.gd`는 대상 스프라이트의 실제 왼쪽 위 좌표를 따라가게 만든다.**
   - `held.setup(sprite, asset_path, item_path)`에서 `sprite`의 `position`, `offset`, `centered`, `flip_h`, `scale`을 읽어 프레임 왼쪽 위를 계산하면(`Sprite2D`와 `AnimatedSprite2D` 모두 지원), 게임마다 스프라이트 오프셋이 달라도 무기가 정확히 주먹에 붙고 홀수 너비에서 1px 튐도 없어진다.

3. **`7절` `quarterCharacterReference`에 `facing: 'se' | 'ne'` 옵션을 추가한다.**
   - `ne`에서는 (1) `poseQuarterBiped`와 `aimQuarterWeapons`의 `se` 고정 보정을 끄고, (2) `side`를 쿼터 카메라 깊이 `(x + z)/√2`로 계산하며, (3) `drawQuarterBody`를 순수 깊이 정렬(`depth`)로 그리면 뒷모습(`ne`)의 등 가림과 팔다리·무기 방향이 자연스럽게 맞는다.

4. **`6절` 스킬 화면 「Godot 검사」는 기본 맨손으로 두고, 장착 무기 피해는 전투 실험·맵 전투(또는 선택 토글)에 적용한다.**
   - 기본 스킬 검사를 맨손으로 두면 장비 칸에서 무기를 바꿔 끼워도 기존 `checks.json` 기대값이 깨지지 않는다. 장착 무기 피해 검증은 「스킬·피격 실험」·「맵 전투」와 `tests/godot/combat.test.ts`에서 확실하게 검증하고, 스킬 화면 Godot 검사에는 필요할 때만 「장착 무기 포함」 토글을 두는 편이 예측 가능하다.

5. **`4절` 장비 탭의 무대 `pad`는 `SpritePlayer.tsx`의 `scaleOptions`·`LightOverlay`·`as-actual`에 함께 반영하고 크기를 합리적으로 제한한다.**
   - `scaleOptions`에 `frameWidth + pad * 2`를 넘겨 무대 넘침을 막고, 32×32 캐릭터에 `pad = 48`(캔버스 128×128, 4배 확대)이 과하게 여백을 만들지 않도록 캐릭터 크기에 맞춘 고정 여유(예: `Math.min(48, Math.max(24, Math.ceil(frameWidth * 0.75)))`)를 쓰면 흔들림 방지와 가독성을 둘 다 잡을 수 있다.

6. **`3절` `clip_pkg/hand.py`는 `rig["ik"]["arm_near"]["bones"][1]`과 원형 각도 거리를 쓰고, B0-c에서 `rig_partrig` 렌더와 1px 오차를 먼저 확인한다.**
   - `closest_pose`에 `abs(((a - b + 180) % 360) - 180)`를 적용하고, `hold.py`의 빈 프레임 `{}`과 부분 수정(`rig_ops.py:125-126` `pose_keys`)까지 포함해 `test_hand.py`로 고정하면 S1 구현이 매끄럽다.
