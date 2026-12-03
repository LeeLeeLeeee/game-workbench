# Wave 19-3 · 무기와 아이템, 캐릭터 방향 세트

2026-12-03 · 설계 claude-b(리드)의 하위 에이전트. 결정은 `guide-feedback/decisions.md` 2절(무기와 아이템), 3절의 「무기와 전투」, 5절(캐릭터 방향 세트)을 따르고, 이 노트는 "어떻게"만 정합니다. 대응표(결정 11, 게임 코드가 부르는 이름과 스킬 파일을 잇는 표)와 자유 실험의 「값 저장」(결정 3)은 `W19-2-design.md`가 정하며, 이 노트는 19-3이 그 둘에 붙는 자리만 적습니다. 19-2 노트는 작성 중이며, 이 노트는 그 초안의 이름을 따릅니다. 대응표는 게임 폴더 맨 위의 `workbench-skills.json`(열쇠 = 게임에서 부르는 이름, 19-2 2-1절), 자유 실험 저장은 `gym/lab/<id>.json`이고 19-3용 `equip?: { attacker?: string }` 자리가 예약돼 있습니다(19-2 3-5절). 확인한 사실은 `파일:줄`로, 확인하지 못한 것은 "추정"으로 표시합니다.

**세 단계로 나눕니다. S1은 바꿔 끼우는 무기가 캐릭터 페이지의 장비 칸과 Godot에서 손에 붙어 움직이는 데까지입니다. S2는 그 무기를 실험·스킬 화면, 칼 베기 경로, 공격 범위 제안, 피해 계산에 잇습니다. S3는 게임 시점별 방향 세트입니다. S1 구현 전에 그림 AI가 같은 무기를 네 자세로 고르게 그리는지(B0-a), 무기 없이 쥔 손을 그리는지(B0-b), 손 위치를 리그에서 정확히 뽑는지(B0-c)를 먼저 봅니다.**

## 지금 흐름

**무기 부위와 「무기 붙이기」**
- 부위 규격은 무기 부위에 `held`, `raised`, `swing_a`, `swing_b` 네 모양을 두고 "각도마다 모양 하나"라고만 적습니다(`docs/part-sprite-spec.md:89`). 각도 값은 어디에도 없습니다(`swing_a`는 이 문서에만 나옴). 같은 문서는 "칼을 돌리지 않습니다"(109줄)와 회전 금지(2-5절)를 정합니다. 반면 부위 리그 동작은 부위를 RotSprite로 한 번 돌린 모양을 변형으로 씁니다(`tools/animate/rig_partrig.py:10`).
- 「무기 붙이기」는 관절 도구줄의 `<details className="mk-more mk-advanced-tools">` 안에 있습니다(`app/src/renderer/assets/maker/editor/SkeletonToolbar.tsx:120`, 단추 194줄). 누르면 `attachWeapon`이 가까운 손에 `weapon` 뼈를 −30도로 붙입니다(`app/src/shared/maker/skeleton3d.ts:858`, `WEAPON_DEG` 670줄).
- 심지(`wick_hero`)는 무기 뼈 없이 만들어 곡괭이가 `arm_near_lo` 부위에 같이 들어갔습니다(`guide-feedback/C-assets-anim.md` 2절, `rig.json`에 weapon 뼈 없음). 같은 문제가 `followups.md:43`에도 있습니다.
- 설명 글을 보고 경고하는 선례는 `viewConflict`입니다(`app/src/shared/maker/spec.ts:224-233`, 화면 `NewAsset.tsx:968`). 「장비」 줄(`CriteriaForm.tsx:140`)은 01 프롬프트의 `Equipment:`로 들어갑니다(`requests.ts:207-209`).
- 제작 규칙은 "장비를 바꿔 낄 캐릭터는 장비를 뺀 같은 그림도 받아 둡니다"라고 정합니다(`docs/asset-rules.md:18`).

**아이템**
- 아이템 설정은 `{ size, held }`뿐이고(`app/src/shared/maker/files.ts:114-117`), 크기는 16, 24, 32, 48입니다(`kinds.ts:6`). 단계는 01–04 뒤 `05-item`입니다(`app/src/shared/rules/workflowRules.json:5`).
- `05-item`은 `item.json { size, grip }`을 씁니다(`requests.ts:517`, `tools/make/item.py`). 등록 검사는 size와 grip만 보므로 다른 필드를 더해도 통과합니다(`app/src/main/assets/staticRegistration.ts:124-130`). 등록 파일은 PNG, `item.json`, `.aseprite`입니다(`registrationOutput.ts:273-276`).
- grip은 제작 코드 밖에서 아무도 읽지 않습니다. 앱 화면, 전투, Godot 애드온 모두 같습니다(`C-assets-anim.md` 2절, grep으로 다시 확인).

**동작과 손**
- 부위 리그 동작(`rigbuild`)은 `rig-plan.json`의 자세(`rot`, `world`, `move`, `ik`, `attach`, `order`, `rig_ops.py:108`)를 `rig2d.solve`로 풀어 프레임을 그립니다(`rig_partrig.py:108`, `rig_ops.py:192-250`). `solve`가 돌려주는 각도는 기본 자세에서 돈 양입니다(`tools/make/rig2d.py:144`, `draw`의 "turned by deg" 177줄). 팔 IK 끝, 곧 손목 자리는 `ik_ends`가 줍니다(`rig2d.py:252`).
- 등록된 부위 캐릭터 5개(심지, `examples/sprite-lab`의 rock_golem, test, mouse, bat_cave)에서 리그 캔버스와 동작 프레임 크기가 같습니다. 그래서 리그 좌표가 곧 프레임 픽셀 좌표입니다. 두 발 캐릭터만 `arm_near` IK 사슬이 있고, 네 발 캐릭터(test, mouse)와 bat_cave에는 없습니다.
- `hold` 갈래는 등록된 그림을 조금씩 옮겨 프레임을 만듭니다. 부위 이동(`move`)은 리그 부위를 정수 칸만큼 옮기고, 줄 이동(`rows`)은 그림의 가로줄 묶음(위 행부터 아래 행까지)을 `dy`만큼 위아래로 옮깁니다(`clip_pkg/hold.py:27-35`, 39-125줄).
- 검토가 쓰는 `result.json`(`clip_pkg/review.py:418-422`)과 등록(`installAnimation`, `app/src/main/assets/animation.ts:1250-1275`)에는 손 정보가 없습니다. 등록은 동작 항목을 `{frameWidth, frameHeight, frameCount, durations, loop}`로 새로 써서 그 밖의 필드를 버립니다(1264-1265줄). 맞는 범위는 `saveHurtboxes`가 다른 필드를 지키며 따로 저장합니다(`main/assets/hurtboxes.ts:14-65`).

**캐릭터 페이지와 전투 화면**
- 캐릭터 페이지(`AssetSheet`, `AssetsTab.tsx:188`)의 옆 칸은 「검사·색」과 「빛」 두 탭입니다(218줄, 612-615줄). 무대는 `SpriteStage`(`player/SpritePlayer.tsx:35`)이고 `FrameCanvas`에 `pad={1}`을 줍니다(126줄). `FrameCanvas`는 `pad`만큼 캔버스를 넓힐 수 있습니다(`renderer/assets/sprite.tsx:100-103`).
- 실험과 스킬 재생은 `ActorSprite { bitmap, frameWidth, frameHeight }`를 `sprite()`로 그립니다(`renderer/gym/effectsDraw.ts:4-8`, 28줄).
- 피해는 `damageForGroup`(`app/src/shared/arenaCombat.ts:57`)과 Godot `combat.gd:188-211`이 스킬 값만으로 정합니다.
- 스킬의 공격 상자는 "공격자 프레임 아래 가운데" 기준 좌표입니다(`app/src/shared/play/types.ts:173-174`).
- 경로에는 `weaponTip` 예시(뜻 "무기 끝이 지나는 길", 기준 `actorFeet`)가 있습니다(`app/src/shared/paths.ts:10`). 시간 있는 경로는 `{x, y, tMs}` 점 목록입니다(25-45줄). 저장은 `savePath`, 칼 베기 내보내기는 `exportPathEffect`입니다(`shared/contracts/api.ts:396`, 399줄). 「새 경로로 칼 베기」(`AssetLibrary.tsx:69`)는 빈 경로에서 시작하며, `PathEditor`에는 처음 경로를 넘기는 속성이 없습니다(`renderer/assets/play/PathEditor.tsx:193`).
- 「부위에서 제안」은 등록된 리그의 부위로 공격 상자를 제안합니다(`main/gym/skillBoxProposal.ts:36`, 102줄, `renderer/skills/AgentBoxProposal.tsx:57`). 무기 끝(`weapon-tips.json`)은 무기 부위가 있는 리그에서만 읽습니다(`main/assets/animationAttachments.ts:34-47`).

**Godot**
- `workbench_play.gd`는 `configure(attacker, skill_path, character_asset, options)`로 시작합니다(41줄). 캐릭터 노드의 원점은 발밑입니다(`godot/addons/workbench_play/README.md:3`). 쿼터뷰 실루엣이 `Sprite2D`나 `AnimatedSprite2D`의 그림, 프레임, 뒤집기를 매 프레임 따라가는 것이 붙여 그리기의 선례입니다(README 68줄).

**방향**
- 8방향 참고 그림과 프롬프트는 2026-11-17에 뺐습니다(`docs/character-maker-architecture.md:5`). 옛 코드는 커밋 `2fb7f9a9`에 있습니다. `DIRECTIONS`(8개, yaw 값, `requests.ts:49-58`), `directionSide = projectSide(turnedSkeleton(...))`(64줄), `directionPrompt`(222-237줄), `turnedSkeleton`(`projection.ts:95`)입니다.
- 기준 그림은 늘 오른쪽을 봅니다. 옆모습이면 정옆, 3/4이면 보는 사람 쪽으로 45도 돈 모습입니다(`requests.ts:244-245`). 쿼터뷰 참고 투영은 `(x−z)/√2`라서 기준 그림이 오른쪽 아래(SE)를 봅니다(`stickFigure.ts:322`).
- 관절과 부위는 옆모습에서만 만듭니다(`NewAsset.tsx:401`, 957-958줄).

**19-1, 19-2와 겹치는 곳**
- 19-1b가 `CharacterView.weaponPart`(등록된 리그에 무기 부위가 있는지, 이 노트의 `weapon: 'part'` 캐릭터에서 참)를 더하고(`plan-wave19.md:124`) `NewAsset.tsx`, `AssetsTab.tsx`, `AnimationPanel.tsx`, `shared/animation.ts`, `main/assets/animation.ts`, `shared/contracts/assets.ts`, `CombatLab.tsx`, `ExperimentSheet.tsx`를 고칩니다(142줄).
- 19-2 초안의 묶음 표(6절)는 `shared/contracts/assets.ts`, `shared/contracts/api.ts`, `preload/index.ts`, `main/assets/animation.ts`, `shared/animation.ts`, `AnimationPanel.tsx`, `clip_pkg/review.py`, `tools/make/status.py`, 두 RUNBOOK, `PlayLibrary.tsx`, `ExperimentSheet.tsx`, 애드온 파일을 고칩니다. 자유 실험의 무기 그림은 19-2c 뒤에 `EffectsLab.tsx`와 `StageView.tsx`에 더하라고 적었습니다(19-2 3-5절).
- 애드온 파일(`godot/addons/workbench_play/*`, README 포함)을 고치면 판 목록을 `npm run addon-versions`로 다시 만들어야 합니다(`app/package.json:16`, `main/gym/playAddonVersions.json`).
- 그래서 19-3은 19-1과 19-2가 모두 main에 들어간 뒤 시작합니다.

## 고를 것

### 1. 무기를 어떻게 둘까, 「무기 붙이기」를 언제 꺼낼까

캐릭터 요청에 무기 방식 하나를 둡니다. `spec.json`의 `weapon`이고, 값은 셋입니다.

- `none`: 무기 없음.
- `part`: 그림에 그린 무기를 06-parts가 무기 부위로 나눕니다. 무기를 바꾸지 않는 몬스터 등이 씁니다.
- `item`: 바꿔 끼우는 무기입니다. 01 그림에서 무기를 빼고 가까운 손을 빈 주먹으로 그립니다(`asset-rules.md:18`). 동작은 프레임마다 손 정보를 남깁니다(3절).

필드가 없는 옛 요청은 무기 방식을 고르지 않은 요청으로 보고, 그림과 단계는 `none`처럼 다룹니다(관절 단계의 제안만 아래 조건대로 낱말로 정함). `item`은 팔이 있는 두 발 뼈대에서만 고를 수 있습니다. 부위가 없는 캐릭터도 고를 수 있고, 그때 손 정보는 찍어서 채웁니다(3절, 리드가 정할 것 10).

| 안 | 비용과 위험 |
| --- | --- |
| 설명에 든 물건이 있으면 앱이 무기 뼈를 바로 붙임 | 사용자는 할 일이 없습니다. 반면 "곡괭이 모양 귀걸이"처럼 손에 들지 않는 물건에도 뼈가 붙고, 무엇이 바뀌었는지 보이지 않습니다. |
| **새 에셋 화면에서 무기 방식을 묻고, 물건 낱말이 있으면 「그림에 붙은 무기」를 미리 고름. 관절 단계에서는 무기 뼈가 없으면 「무기 붙이기」를 도구줄 밖에 꺼냄** | 낱말 목록을 관리해야 합니다. 대신 사용자가 이유를 한 줄로 보고 바꿀 수 있고, 심지 같은 경우를 두 번 막습니다. |
| 「무기 붙이기」를 늘 밖에 꺼냄 | 고치기는 가장 쉽습니다. 무기 없는 캐릭터에도 단추가 늘 보이고, 바꿔 끼우는 무기와 구분이 안 됩니다. |

두 번째 안을 권합니다. 조건은 다음과 같습니다.

- `heldObjectHint(description, equipment)`를 `shared/maker/spec.ts`에 둡니다. 설명과 「장비」 줄에서 손에 드는 물건 낱말을 찾아 처음 찾은 낱말을 돌려줍니다. 낱말은 칼, 검, 대검, 단검, 도끼, 곡괭이, 창, 활, 석궁, 지팡이, 마법봉, 망치, 철퇴, 몽둥이, 방패, 총, 낫, 삽과 `weaponPattern`(`animationAttachments.ts:34`)의 영어 낱말에 pickaxe, sickle, shovel, wand, crossbow를 더한 것입니다.
- 새 에셋 화면(캐릭터): 「무기」 라디오(없음 / 그림에 붙은 무기 / 바꿔 끼우는 무기)를 늘 보여 줍니다. 사용자가 라디오를 건드리지 않았고 낱말이 있으면 「그림에 붙은 무기」를 미리 고르고 "설명에 ‘곡괭이’가 있어 무기를 따로 나눕니다" 한 줄을 보여 줍니다. 확정을 막지 않습니다.
- 관절 단계: 뼈대에 `weapon` 뼈가 없고, 다음 둘 중 하나이면 「무기 붙이기」를 「키 확인」 옆에 꺼냅니다(`SkeletonToolbar.tsx:204`). (가) `weapon`이 `part`, (나) `weapon` 필드가 없는 옛 요청인데 낱말이 있음. 그 아래에 "무기 뼈가 없어 곡괭이가 팔 부위에 섞입니다" 한 줄을 둡니다. 무기 뼈가 생기면 「무기 떼기」는 지금처럼 「더 보기」 안에 둡니다.
- `item`은 무기 뼈를 붙이지 않습니다. 그림 없는 무기 뼈(소켓 뼈)를 두고 그 뼈 각도로 무기 자세를 고르는 안도 있지만, 빈 부위가 06-parts와 partrig에서 어떻게 처리되는지 확인하지 않아 미룹니다(추정 위험). 손 위치와 각도는 팔에서 얻습니다(3절).

### 2. 바꿔 끼우는 무기의 네 자세 그림

| 안 | 비용과 위험 |
| --- | --- |
| **그림 AI가 네 자세를 한 장에 그림. 참고는 확정 아이콘(04에서 확정한 아이템 그림 `04-touch/base.png`)과 앱이 그린 자세 참고 그림** | 요청 한 번입니다. 네 칸이 같은 물건으로 보일지는 모릅니다(B0-a). |
| 확정 그림을 RotSprite로 네 각도로 돌린 초안을 손질 | 모양은 같게 나옵니다. 선 두께가 변하므로(`part-sprite-spec.md` 2-5절) 손질이 많을 수 있습니다. 부위 리그가 부위를 돌리는 방식(`rig_partrig.py:10`)과 같습니다. |
| 자세마다 따로 요청 | 네 번 요청하고, 칸끼리 달라질 위험이 가장 큽니다. |

첫 안을 권하고, B0-a에서 떨어지면 둘째 안으로 갑니다. 둘째 안은 결정 2의 "픽셀 그림은 돌리지 않는다" 규칙을 게임 중 회전 금지로 읽을 때만 맞으므로 리드가 정합니다(리드가 정할 것 1).

**제작 단계.** 무기 아이템은 `05-item` 뒤에 새 단계 `06-poses`를 둡니다. 아이템 설정에 `madeFor`(이 무기를 들 캐릭터 이름)를 더합니다. 확인 화면과 다른 모델 검사가 그 캐릭터 손에 무기를 붙인 그림으로 길이가 맞는지 보기 때문입니다. `madeFor`가 있는 아이템이 무기 아이템이고, `workflowRules.json`의 새 대안 목록 `weaponItemSteps`(01–04, `05-item`, `06-poses`)를 씁니다. 캐릭터의 `pictureSteps`와 같은 방식입니다(`tools/make/status.py:51-54`). 아이템의 `finishStepId`(`kinds.ts:57`)는 단계 목록에서 종류를 알아내는 데 쓰이므로(`job.ts:135-136`) 그대로 둡니다. 대신 등록 출력은 캐릭터처럼 단계 id(`06-poses`)로 따로 나눕니다(`registrationOutput.ts:260-270`의 캐릭터 분기와 같은 꼴).

**자세 각도(제안값).** 규격에 값이 없으므로 이 노트가 정합니다. 각도는 `rig2d.ang`과 같이 오른쪽(바라보는 쪽)이 0, 반시계가 +, 화면 위가 +90입니다(`rig2d.py:84-85`).

| 자세 | 각도 | 뜻 |
| --- | --- | --- |
| `held` | −30 | 앞쪽 아래로 든 기본. `WEAPON_DEG`와 같음(`skeleton3d.ts:670`) |
| `raised` | 110 | 머리 위 뒤로 치켜듦 |
| `swing_a` | 20 | 내리치는 중간, 앞쪽 위 |
| `swing_b` | −70 | 내리친 끝, 앞쪽 아래 |

**요청과 검사.**
1. 앱이 `06-poses/poses-ref.png`를 씁니다. 아이템 크기 칸 네 개에 잡는 점(`grip`, 손이 쥐는 픽셀)과 그 자세 각도의 선을 그립니다. 선 길이는 확정 그림에서 잡는 점부터 가장 먼 불투명 칸까지의 거리입니다.
2. 에이전트가 그림 AI에 Image 1 = `poses-ref.png`, Image 2 = 확정 아이콘(`04-touch/base.png`를 확대)을 보내 `06-poses/sheet-v1.png`를 받습니다. 프롬프트, 참고, 원본 기록은 RUNBOOK대로 남깁니다.
3. `python3 tools/make/poses.py <에셋 폴더> --sheet sheet-v1`이 네 칸을 잘라 아이템 크기와 팔레트로 되돌리고(02, 03과 같은 함수), 좌표 눈금을 넣은 `06-poses/review/cells.png`를 씁니다. 에이전트는 이 그림을 보고 자세마다 잡는 점과 끝 점을 `06-poses/poses.json`에 적은 뒤 `poses.py`를 다시 돌립니다. 두 번째 실행이 잡는 점을 기준으로 칸을 맞추고 아래 검사를 합니다. 앱에서 옮긴 잡는 점은 `06-poses/grips.json`에 들어가 `poses.json`보다 먼저 쓰입니다(지금 `05-item/grip.json`과 같은 방식).
4. 자동 검사: 팔레트 밖 색 0개, 칸마다 1px 여백, 잡는 점이 불투명 칸 위, 잡는 점에서 끝 점까지 길이가 기준 길이와 1px 안, 끝 점의 각도가 자세 각도와 10도 안, 외곽선 기준(`docs/asset-rules.md` 7절).
5. 다른 모델 검사(`poses.py --look`): 아이템 이름과 자세 이름만 알고 네 칸과 확정 아이콘을 봅니다. 같은 물건인지, 칸마다 이름대로 향하는지 답합니다(RUNBOOK 판단 원칙과 같은 방식).
6. `needs_review`로 멈춥니다. 확인 화면은 네 칸을 1배와 4배, 밝고 어두운 바탕에 잡는 점과 끝 점 표시와 함께 보여 줍니다. `madeFor` 캐릭터의 기준 그림에 손 정보가 있으면 그 손에 `held`를 붙인 그림도 보여 줍니다. 잡는 점은 자세마다 옮겨 다시 요청할 수 있습니다(지금 `grip` 수정과 같은 길, `steps.ts:54`).

결과는 `<아이템>.poses.png`(가로로 `held`, `raised`, `swing_a`, `swing_b` 네 칸), `<아이템>-poses.aseprite`(네 프레임), `item.json`의 `poseSet` 필드입니다(형식 표 참고). 기존 `grip`은 아이콘의 잡는 점으로 남고, 손에 붙일 때는 자세별 `grip`을 씁니다.

### 3. 프레임마다 손 정보

손 정보는 `asset.json`의 `motions.<동작>.hand`에 둡니다. 프레임마다 손 위치(`at`, 프레임 왼쪽 위 기준 정수 픽셀, 무기의 잡는 점이 놓일 자리), 쓸 자세(`pose`), 몸 앞인지 뒤인지(`layer`)를 적습니다. 무기를 보이지 않는 프레임은 `null`입니다. 결정 3이 피격·쓰러짐 동작을 `asset.json`에 두기로 한 것과 같은 자리라서 앱, 실험, Godot이 같은 값을 씁니다. 아래에서 "무기 자세"는 `held` 같은 네 자세, "프레임 자세"는 `rig-plan.json`의 `poses[]` 한 항목, "기본 자세"는 리그를 처음 세운 자세입니다.

| 안 | 비용과 위험 |
| --- | --- |
| **`asset.json`의 동작 항목 안** | 동작과 함께 등록되고 함께 사라집니다. 등록이 동작 항목을 새로 쓰므로(`animation.ts:1264`) 등록 코드가 손 정보를 함께 써야 합니다. |
| 등록 폴더에 동작마다 `<동작>.hand.json` 파일 | 등록 코드를 덜 고칩니다. 파일이 늘고 게임이 읽을 곳이 둘이 됩니다. |
| 리그 동작만 자동, PNG 동작은 없음 | 가장 쉽습니다. 부위가 없는 캐릭터(쿼터뷰 전부)는 무기를 바꿔 낄 수 없게 됩니다. |

첫 안을 권합니다. 동작을 만드는 동안에는 작업 폴더의 `hand.json`(등록 전 임시 기록, 형식은 `frames`와 같음)에 두고, 등록 때 `asset.json`으로 옮깁니다. 손 정보는 어디서 오느냐에 따라 셋으로 채웁니다(`source`).

- **`rig`(rigbuild, 자동).** `_rig_build`가 프레임을 만든 뒤 새 `clip_pkg/hand.py`가 프레임 자세마다 `W = rig2d.solve(...)`를 풉니다.
  - `at` = `ik_ends(rig, W)["arm_near"]`를 반올림한 값.
  - 무기 각도 = `held` 각도 + `W["arm_near_lo"]`의 각도. 기본 자세에서 무기를 `held`로 쥔다고 보고 아래팔이 돈 만큼 같이 돕니다. `pose`는 이 각도에 가장 가까운 무기 자세입니다.
  - `layer`: 그 프레임의 그리는 순서(`poses[].order`, 없으면 리그 슬롯 순서)에서 가까운 팔이 몸통보다 나중에(위에) 그려지면 `front`, 먼저 그려지면 `back`.
  - 프레임 자세에 `hand: {pose, layer}` 또는 `hand: null`을 적으면 자동값 대신 씁니다. 이 키는 그림을 바꾸지 않으므로 프레임을 다시 그리는 조건(`rig_ops.py:178-179`)에 넣지 않습니다. `rig_check`(`rig_ops.py:141`)가 모르는 키를 거르는지는 확인하지 않았습니다(추정, 구현 때 확인).
- **`hold`(자동).** `move` 프레임은 `rig`와 같이 풉니다. `rows` 프레임은 기준 그림의 손 위치에, 손이 있는 행을 포함한 줄 묶음의 `dy`를 더합니다. 무기 자세와 앞뒤는 기준 그림 값을 씁니다.
- **`marked`(그림 AI로 그린 `draw` 갈래, 손으로 고친 동작).** 에이전트가 `clip.py hand <작업> --set <프레임> <x> <y> <자세> <front|back>`으로 적습니다. 모든 갈래에서 `clip.py hand <작업>`은 `hand-check.png`를 그립니다. 프레임마다 십자와 고른 무기(없으면 자세 각도의 막대)를 겹친 그림이고, 에이전트는 이것을 보고 고칩니다.

손 정보를 남기는 동작은 바꿔 끼우는 무기 캐릭터(요청의 `weapon: 'item'`, 등록본의 `swapWeapon: true`)의 새 동작 요청입니다. 요청에 `hand: true`가 기본으로 들어가고, 사용자는 "이 동작은 무기를 들지 않음"으로 끌 수 있습니다(예: 쓰러짐). `hand: true`인데 `hand.json`이 없거나 프레임 수가 다르면 검토가 남은 문제로 적어 초안 판정이 됩니다. 등록은 막지 않습니다(리드가 정할 것 8). `review.py`는 `result.json`에 `handSha256`을 남기고, `installAnimation`은 해시가 맞을 때만 `hand.json`을 동작 항목에 씁니다. 부분 수정은 고치지 않은 프레임의 손 정보를 그대로 둡니다.

**기준 그림의 손.** 부위 캐릭터는 등록 때 `rig.json`의 `ik.arm_near.end`를 그대로 씁니다(기본 자세라 풀 필요 없음, 심지는 `[42, 44]`). `pose`는 `held`, `layer`는 `front`입니다. 부위가 없는 캐릭터는 장비 칸에서 사용자가 찍습니다. `hold`의 `rows` 프레임은 이 값에서 시작합니다. 기준 그림은 `asset.json`에서 `기준그림`이라는 이름의 한 프레임 동작이므로, 이 손 정보는 `motions.기준그림.hand`에 들어갑니다.

### 4. 장비 칸

| 안 | 비용과 위험 |
| --- | --- |
| **캐릭터 페이지 옆 칸에 「장비」 탭** | 「검사·색」, 「빛」과 같은 줄이라 위치를 찾기 쉽습니다. 무대 크기를 손에 든 무기만큼 넓혀야 합니다. |
| 무대 아래 줄에 무기 고르기 | 탭을 늘리지 않습니다. 손 위치 고치기 같은 편집을 둘 자리가 없습니다. |
| 별도 화면 | 넓게 쓸 수 있습니다. 동작 재생과 비교를 다시 만들어야 합니다. |

첫 안을 권합니다.

- **보이는 조건.** `asset.json`에 `swapWeapon: true`가 있는 캐릭터(부위가 없어도 됨), 또는 손 정보가 있는 동작이 하나라도 있는 캐릭터에만 「장비」 탭이 보입니다.
- **내용.** 들 무기 고르기(등록된 아이템 중 `item.json`에 `poseSet`이 있는 것, "없음" 포함), 지금 프레임의 손 정보를 글로("3번 프레임: 휘두르기 A, 몸 앞" / "손 정보 없음"), 동작의 손 정보 수("손 정보 6/6"), 「손 위치 고치기」를 둡니다.
- **고치기.** 무대를 누르면 지금 프레임의 `at`이 바뀌고, 자세와 앞뒤는 칩으로 고릅니다. 「앞 프레임과 같게」와 「저장」을 둡니다. 저장은 새 `main/assets/hand.ts`의 `saveHand`가 등록 잠금 안에서 `motions.<동작>.hand`만 바꿉니다(`hurtboxes.ts:14-65`와 같은 방식). 사용자가 고친 프레임이 있으면 `source`는 `marked`가 됩니다.
- **그리기.** `SpriteStage`에 `held` 속성을 더하고, `FrameCanvas`가 같은 캔버스에 아이템 칸을 그립니다. `back`은 프레임보다 먼저, `front`는 나중에 그리고, 위치는 `at − 자세.grip`입니다. 캐릭터 페이지는 오른쪽 보기만 보여 주므로 뒤집기는 없습니다.
- **화면이 움직이지 않게.** 「장비」 탭이 보이는 캐릭터는 무대 `pad`를 늘 48(가장 큰 아이템 크기)로 둡니다. 무기를 고르거나 바꿀 때, 프레임과 자세가 바뀔 때 무대 크기가 같습니다. 글 줄은 높이를 고정합니다. 다른 캐릭터는 지금처럼 `pad={1}`입니다.
- **고른 무기 저장.** 게임 폴더의 `.workbench/equipment.json`에 `{version: 1, held: {<캐릭터>: <아이템>}}`으로 씁니다. 실험과 스킬 화면이 같은 값을 읽습니다. 결정 3이 「값 저장」을 게임 폴더 파일로 정한 것과 같은 방향입니다. 게임이 시작할 때 들 무기는 게임 코드가 정합니다(리드가 정할 것 7).

### 5. Godot에서 붙이기

새 파일 `godot/addons/workbench_play/held.gd`에 둡니다. `assets.gd`는 19-2b가 고치므로(19-2 초안 6절) 손대지 않고 `Assets.read`만 부릅니다.

```gdscript
const Held = preload("res://addons/workbench_play/held.gd")
var held := Held.new()
character.add_child(held)
held.setup($AnimatedSprite2D, "res://assets/characters/hero/asset.json", "res://assets/items/pickaxe/item.json")
held.set_item("res://assets/items/sword/item.json")  # 게임 중 바꾸기, "" 이면 뺌
held.motions = {"swing": "attack"}  # 게임 애니메이션 이름 → 동작 이름, 없으면 같은 이름
```

- `held`는 `_process`마다 따라갈 스프라이트의 `animation`, `frame`, `flip_h`를 읽습니다. 실루엣이 스프라이트를 따라가는 방식과 같습니다(README 68줄).
- 그 프레임의 손 정보가 `null`이거나 동작에 `hand`가 없으면 무기를 숨깁니다.
- 무기는 `centered = false`인 `Sprite2D`이고, `region_rect`는 자세 칸입니다. 위치는 프레임 아래 가운데를 원점으로 한 `at − (frameWidth/2, frameHeight) − 자세.grip`입니다. 스킬 공격 상자와 같은 기준이고(`types.ts:173-174`), 캐릭터 노드 원점이 발밑이라는 README 3줄과 맞습니다. 뒤집으면 `at.x`와 잡는 점을 좌우로 바꾸고 무기도 `flip_h`합니다. 좌표는 정수 픽셀로 반올림합니다.
- `layer`가 `back`이면 `show_behind_parent = true`, `front`이면 `false`입니다.
- 시험은 `app/tests/godot/held.test.ts`(새 파일)입니다. 짝수와 홀수 프레임 너비, 뒤집기, `null` 프레임, 무기 바꾸기를 봅니다.

### 6. 무기와 전투 (S2)

**그림.** `ActorSprite`에 `held?: { bitmap, poseSet, hand }`를 더하고 `sprite()`가 프레임마다 무기를 같은 규칙으로 그립니다(뒤집기 포함). 호출하는 곳은 `stagePaint.ts:106`, `playDraw.ts:94`, `CombatReplay.tsx:158`, `ArenaReplay.tsx:212`이고, 자유 실험은 `EffectsLab.tsx`와 `StageView.tsx`입니다(19-2 3-5절). 스킬과 피격 실험은 `.workbench/equipment.json`의 무기를 쓰고, 공격자 이름 옆에 "들고 있는 무기: 곡괭이"를 글로 보여 줍니다. 바꾸는 곳은 장비 칸 하나입니다. 자유 실험은 저장한 실험의 `equip.attacker`가 있으면 그 무기를, 없으면 장비 칸의 무기를 쓰고, 「값 저장」 때 그때 든 무기를 `equip.attacker`에 적습니다.

**무기 끝의 길.** 새 `shared/tipTrack.ts`가 프레임마다 끝 점을 계산합니다. 식은 `at + (자세.tip − 자세.grip)`이고 뒤집으면 좌우를 바꿉니다. 결과는 `actorFeet` 기준의 시간 있는 경로(`paths.ts:25-45`)가 됩니다. 점은 프레임 아래 가운데 기준이고, `tMs`는 그 프레임이 시작하는 시각(앞 프레임 `durations`의 합)입니다. 손 정보가 `null`인 프레임은 건너뜁니다.
- 스킬 화면의 칼 베기 자리(`EffectSheet.tsx`, `PlayLibrary.tsx`)에 「무기 끝 길로 칼 베기」를 둡니다. 누르면 `savePath`로 경로를 저장하고(이름 "<아이템> <동작> 끝", `preset: 'weaponTip'`, `backdrop.characterId`) 그 경로로 `PathEditor`를 엽니다.
- `PathEditor`는 `initialPath?: PathRef`를 받습니다. 그 뒤 손보기와 `exportPathEffect`는 지금과 같습니다.
- 무기 부위(`part`) 캐릭터의 끝 길을 칼 베기와 범위 제안에 잇는 일은 이번에 하지 않습니다. 새 동작 요청의 경로 첨부(`AnimationPath.tsx:175`)는 이미 무기 부위의 끝을 보여 줍니다.

**공격 범위 제안.** `proposeSkillBoxes`(`skillBoxProposal.ts:102`)의 입력 `attackPart`에 `{ item: <아이템> }`을 더합니다. 공격 구간(`activeStart`–`activeEnd`)의 프레임마다 손에 붙인 무기 칸의 불투명 픽셀을 감싸는 상자를 프레임 아래 가운데 기준으로 만들어 제안합니다. 무기를 든 캐릭터면 「부위에서 제안」 옆에 「무기에서 제안」을 둡니다(`AgentBoxProposal.tsx:57`). 새 IPC는 만들지 않고 기존 제안 호출의 입력 타입만 넓힙니다.

**수치.** `item.json`에 `combat: { damage: { add, multiply }, skills: [...] }`를 둡니다.
- 최종 피해 = `max(0, round(스킬 피해 × multiply + add))`. 스킬 피해는 지금 값(`damageForGroup`, `combat.gd:189-194`의 `amount`)이고, 막기 비율 같은 뒤 계산은 그대로입니다. 예: 스킬 10, multiply 1.5, add 2 → round(10 × 1.5 + 2) = 17.
- 앱: `arenaCombat.ts`와 `main/gym/combatCases.ts`가 무기를 받으면 이 식을 씁니다.
- Godot: `configure`의 `options.item`(item.json 경로)을 읽어 `combat.gd`가 같은 식을 씁니다.
- `skills`는 19-2 대응표의 "게임에서 부르는 이름" 목록입니다. 스킬 화면은 지금 스킬이 목록에 없으면 "이 무기의 스킬 목록에 없음"을 보여 주고, 실험은 그래도 돌립니다(자유 실험은 실험용이라는 결정 3). 애드온은 막지 않고, README에 게임 코드가 `combat.skills`를 확인하라고 적습니다(리드가 정할 것 9).
- 아이템 페이지(`AssetSheet`의 아이템) 옆 칸에 「전투」 카드를 두고 add, multiply, 스킬 목록을 고칩니다. 새 `main/assets/itemCombat.ts`의 `saveItemCombat`이 등록 잠금 안에서 `item.json`의 `combat`만 바꿉니다.

**19-2와 붙는 자리.**
- 대응표(`workbench-skills.json`): 아이템의 스킬 목록 고르기는 이 표의 열쇠만 보여 줍니다. 표를 읽는 함수는 19-2가 만든 것을 씁니다(19-2 초안의 새 `main/assets/skillNames.ts`).
- 자유 실험 저장(`gym/lab/<id>.json`): 19-2가 예약한 `equip.attacker`(아이템 이름)를 19-3c가 화면에서 채웁니다. 새 필드는 만들지 않습니다.

### 7. 방향 세트 (S3)

| 게임 시점 | 기준 그림 | 새로 그릴 방향 | 뒤집어 얻는 방향 |
| --- | --- | --- | --- |
| 옆모습 | `e` 오른쪽 | 없음(단계 없음) | `w` |
| 위에서 보기 | `e` 오른쪽(옆모습) | `s` 앞모습, `n` 뒷모습 | `w` |
| 쿼터뷰 | `se` 오른쪽 아래(3/4) | `ne` 오른쪽 위 | `sw`, `nw` |

**쿼터뷰는 대각선 넷을 두 장과 뒤집기로 만듭니다.** 기준 그림이 이미 `se`를 보고(`requests.ts:245`, `stickFigure.ts:322`), 2:1 마름모 칸에서 캐릭터는 칸 모서리를 따라 네 대각선으로 움직입니다. 그래서 대각선 넷이면 칸 이동이 모두 덮이고, 뒤집기로 그릴 그림과 동작 일이 반으로 줍니다. 대신 뒤집으면 무기를 든 손이 바뀝니다(`sw`, `nw`에서 왼손). 네 장을 다 그리면 손이 유지되지만 동작 일이 두 배이고, 8방향은 자유 이동 게임에만 필요합니다(리드가 정할 것 4).

**위에서 보는 게임의 3/4 기준 그림.** 기준 그림이 `se`라 표의 어느 방향과도 맞지 않습니다. 이때는 `e`, `s`, `n` 세 장을 모두 새로 그리고 기준 그림은 대표 그림으로만 둘 것을 권합니다(리드가 정할 것 5).

**제작 단계 `07-directions`.** 기준 그림을 확정한 뒤 마지막 제작 단계로 둡니다. 부위 캐릭터는 06-parts 뒤, 아닌 캐릭터는 04-touch 뒤입니다. 단계 번호는 이름표일 뿐이라 04 다음에 07이 와도 됩니다. `workflowRules.json`에 `partsDirectionSteps`, `pictureDirectionSteps` 대안을 더하고, `requestSteps(spec)`가 `spec.parts`와 `spec.directions`로 고릅니다(`steps.ts:182`, `status.py:51-54`).
- **참고 그림.** 앱이 `07-directions/ref-<방향>.png`를 씁니다. 옛 코드를 되살려 고칩니다.
  - `turnedSkeleton`(`2fb7f9a9:projection.ts:95`)은 그대로 씁니다.
  - 옆모습과 위에서 보기는 `projectSide(turnedSkeleton(...))`(옛 `directionSide`)로 그립니다. yaw는 옛 `DIRECTIONS` 값 그대로 `s` −90, `n` 90입니다.
  - 쿼터뷰는 돌린 뼈대를 `quarterCharacterReference`로 그립니다. 옛 yaw는 옆 투영 기준이라 쓰지 않습니다. 쿼터 투영에서는 돌리지 않은 뼈대가 이미 `se`를 보므로, `ne`는 뼈대를 yaw +90 돌린 것이라고 봅니다(추정, `(x−z)/√2`에서 −z가 오른쪽 위). 단위 시험으로 확인합니다.
- **프롬프트.** 옛 `directionPrompt`(`2fb7f9a9:requests.ts:222-237`)를 고쳐 씁니다.
  - Image 2는 01 디자인이 아니라 확정한 기준 그림입니다.
  - 팔레트는 기준 그림의 실제 색으로 묶습니다.
  - 발 줄과 키는 기준 그림에서 잽니다.
  - 지금 `artStylePrompt`에는 `'direction'` 인자가 없으므로 다시 더합니다.
- **에이전트.** 방향마다 그림 AI로 받은 뒤 `python3 tools/make/directions.py <에셋 폴더> <방향> --from <후보>`를 돌립니다.
  - 처리: 기준 그림의 격자와 팔레트로 되돌리고, 발을 기준 그림의 땅 줄에 맞춥니다.
  - 자동 검사: 키가 기준과 1px 안, 팔레트 밖 색 0개, 외곽선 기준(`asset-rules.md` 7절).
  - 다른 모델 검사(`--look`): 기준 그림, 결과, 방향 이름만 받고 같은 캐릭터인지(얼굴, 눈 색, 옷, 장비, 키), 그 방향을 보는지 답합니다.
  - 손질은 04와 같은 `patches.json` 방식으로 합니다.
  - 결과: `07-directions/<방향>.png`, `.aseprite`, 기준과 방향을 같은 배율로 나란히 놓은 `review/directions.png`.
  - `needs_review`로 멈추고 사용자가 앱에서 확정합니다.
- **관절과 부위.** 방향마다 만들지 않습니다. 관절과 부위는 옆모습에서만 되고(`NewAsset.tsx:958`), 앞뒤 모습은 팔다리가 몸과 겹칩니다. 다른 방향의 동작은 리그가 없으므로 PNG 갈래(`hold`의 `rows`, `draw`)로 만듭니다. RUNBOOK이 리그 없는 캐릭터에 허용하는 길입니다(리드가 정할 것 6).
- **등록.** `기준그림-<방향>.png`를 함께 등록합니다. `asset.json`에는 동작 `기준그림-<방향>`(`frameCount: 1`, `of: "기준그림"`, `dir`)과 최상위 `directions`를 씁니다.

**동작이 방향만큼 느는 것을 보여 주기.**
- 동작 목록은 `of`로 묶습니다. "walk" 줄에 "방향 2/3: 오른쪽, 아래 · 위 없음"을 글로 보여 주고 「위 방향 요청」 단추를 둡니다. 단추는 19-1b가 만드는 동작 바로가기(E11, 동작 이름을 채운 새 동작 요청 화면을 여는 길)에 방향을 더해 씁니다.
- 새 동작 요청은 한 번에 한 방향입니다. 방향 고르기의 기본은 아직 없는 첫 방향입니다. 같은 동작의 다른 방향을 요청하면 프레임 수와 `durations`를 `of` 동작에서 가져오고, 검토는 수가 다르면 경고합니다.
- 방향 동작의 원본 그림은 `기준그림-<방향>`입니다. 기준 그림을 이름으로 알아보는 곳(`animation.ts:763`)을 `of === '기준그림'`까지 넓힙니다.

**Godot.** 새 `directions.gd`의 `pick(asset: Dictionary, motion: String, facing: Vector2) -> Dictionary`가 `{motion, flip}`을 돌려줍니다. 위에서 보기는 `facing`에 가장 가까운 `e`, `s`, `n`, `w`를, 쿼터뷰는 화면 대각선 넷을 고릅니다. 그 방향 동작이 없으면 기준 동작과 좌우 뒤집기로 돌아가고 `push_warning`을 한 번 냅니다.

### 8. 단계 나누기

| 단계 | 끝났다고 보는 때 |
| --- | --- |
| **S1 최소** | 무기 방식과 제안, 무기 아이템 `06-poses`, 손 정보(rig, hold 자동과 찍기), 장비 칸, Godot `held.gd`. 복사본에서 곡괭이 아이템과 `item` 캐릭터를 만들고, 장비 칸에서 공격 동작을 재생하면 곡괭이가 손에 붙어 움직입니다. Godot 시험 장면에서도 같은 프레임에 같은 자리입니다. |
| S2 전투 | 실험과 스킬 화면의 무기 그림, 무기 끝 길에서 칼 베기, 무기에서 범위 제안, 피해 보정과 스킬 목록. |
| S3 방향 | `07-directions`, 방향별 동작 요청과 목록, Godot `directions.gd`. |

이번에 하지 않는 것: 방향마다 관절과 부위, 무기 부위 캐릭터의 끝 길을 실험에 잇기, 손가락이 손잡이를 덮게 그리기, 네 발 캐릭터의 무기, 8방향.

## 실험 (구현 전)

리드가 `~/agent-lab/games/.wb-overnight/` 아래 복사본에서 돌리고, 결과는 `notes/W19-3-B0.md`(`notes/W18-B0.md`와 같은 형식)에 남깁니다. B0-a, B0-b, B0-c는 S1 전에, B-dir은 S3 전에 합니다.

| 실험 | 재료와 방법 | 통과 기준 | 떨어지면 |
| --- | --- | --- | --- |
| **B0-a 무기 네 자세** (그림 AI) | 불씨 광부 복사본에서 곡괭이 아이템(32px, 손에 듦)을 04-touch까지 만듭니다. 2절의 세 안을 안 A(자세 참고 그림과 확정 아이콘으로 한 장, 3회), 안 B(확정 그림을 RotSprite로 네 각도 돌린 뒤 손질, 1회), 안 C(자세마다 따로, 3회)로 비교합니다. 잴 것: (1) 다른 모델이 네 칸을 같은 물건으로 보고 자세 이름대로 향한다고 하는지, (2) 길이 차이가 1px 안인지, (3) 팔레트 밖 색 0개인지, (4) 외곽선 기준 통과인지, 그리고 B의 손질 칸 수 ÷ 불투명 칸 수와 리드가 4배로 본 인상. | 안 A가 3회 중 2회 이상 (1)–(4)를 모두 통과하면 안 A로 갑니다. | B의 손질이 불투명 칸의 15% 이하면 B를 쓰되 리드가 정할 것 1을 먼저 정합니다. 둘 다 안 되면 C 결과를 놓고 리드가 정합니다. |
| **B0-b 빈 주먹 캐릭터** (그림 AI) | 심지 설명에서 곡괭이를 뺀 새 캐릭터(`weapon: 'item'`, 부위 있음)를 요청합니다. 01 프롬프트에 "hands empty; the near hand closed in a fist as if gripping a handle"을 넣어 3회 받고, 하나를 06-parts까지 만듭니다. | 그림만 본 다른 모델이 3회 중 2회 이상 "가까운 손이 비었고 쥔 모양"이라고 답합니다. 06-parts에서 주먹이 `arm_near_lo`에 들어갑니다. B0-a의 `held`를 기준 그림의 손(`ik.arm_near.end`)에 붙인 그림을 다른 모델이 "손에 쥐었다"고 봅니다. | 01에서 막대를 쥐게 그리고 04에서 막대만 지우는 길을 리드가 고릅니다(추정 대안, 시험 안 함). |
| **B0-c 리그에서 손 뽑기** (그림 생성 없음) | 복사본의 심지와 rock_golem으로 공격 동작을 `rigplan`, `rigbuild`까지 만들고(그림 AI 안 씀), 시험 스크립트로 3절 계산을 돌려 `hand-check.png`를 그립니다. | 모든 프레임에서 손 점이 보이는 주먹 칸과 1px 안입니다. 고른 자세가 계획 의도와 맞는지 리드가 봅니다. `hand` 키를 넣은 계획이 `rigbuild`와 계획 검사를 그대로 통과합니다. | 아래팔 각도를 더하는 대신 그림 없는 무기 뼈(소켓 뼈)를 두는 안(1절 마지막 항목에서 미룬 안)을 다시 봅니다. |
| **B-dir 방향 그림** (그림 AI) | 위에서 보는 게임 복사본의 옆모습 캐릭터 하나로 `s`와 `n`을, 쿼터뷰 복사본의 캐릭터 하나로 `ne`를, 기준 그림과 돌린 뼈대 참고로 방향마다 3회 받습니다. | 기준 그림, 결과, 방향 이름만 받은 다른 모델이 방향마다 3회 중 2회 이상 "같은 캐릭터, 맞는 방향"이라고 답합니다. 키가 1px 안, 팔레트 밖 색 0개입니다. | 방향 단계는 미루고 리드가 프롬프트나 참고 그림을 바꿀지 정합니다. |

## 구현 묶음과 통과 조건

순서: 19-1과 19-2 병합 → **19-3a와 19-3b 동시**(S1) → **19-3c와 19-3d 동시**(S2) → **19-3e와 19-3f 동시**(S3). 묶음마다 main에서 새 브랜치를 만들고 `plan-wave19.md`의 공통 규칙을 따릅니다. 애드온 파일은 단계마다 한 묶음만 고치고(19-3b, 19-3c, 19-3f), 고친 묶음이 `npm run addon-versions`로 판 목록을 다시 만듭니다.

형식 파일 하나는 먼저 나눕니다. **`app/src/shared/weapon.ts`(새 파일)는 19-3a의 첫 커밋에만 담고, 리드가 바로 main에 넣습니다.** 내용은 무기 자세 이름과 각도, `item.json`의 `poseSet`과 `combat` 타입과 검사, `asset.json`의 `hand` 타입과 검사, 가장 가까운 자세 고르기, 리그 기본 자세에서 손 읽기입니다. 19-3b는 그 main에서 시작하고 이 파일을 읽기만 합니다. 바꿀 일이 생기면 리드에게 알립니다.

| 묶음 | 담당 | 할 일 | 통과 조건 |
| --- | --- | --- | --- |
| **19-3a · 무기 만들기** | codex-a | 무기 방식과 물건 낱말 제안, 「무기 붙이기」 꺼내기, `06-poses` 단계(참고 그림, `poses.py`, 확인 화면, 자세별 잡는 점 수정), 아이템 등록, 캐릭터 등록에서 `asset.json`의 `swapWeapon`과 기준 그림 손 쓰기. | "곡괭이를 든 광부" 설명이면 「그림에 붙은 무기」가 미리 골라지고 이유가 한 줄 보입니다. 관절 단계에서 무기 뼈가 없으면 「무기 붙이기」가 도구줄에 보입니다. `madeFor`가 있는 아이템의 단계 목록이 01–04, `05-item`, `06-poses`이고 `status.py`가 받아들입니다. 시험 그림으로 돌린 `poses.py`가 2절 검사를 하고 `item.json`의 `poseSet`을 씁니다. 등록본에 `<아이템>.poses.png`가 들어가고, `poseSet`이 없는 옛 아이템도 그대로 등록됩니다. |
| **19-3b · 손 정보와 장비 칸** | codex-b | `clip_pkg/hand.py`(rig, hold 자동, `clip.py hand` 찍기, `hand-check.png`), 검토의 `handSha256`, 등록의 `hand` 쓰기, 요청의 `hand` 켜고 끄기, `saveHand`, `.workbench/equipment.json`, 장비 칸, Godot `held.gd`와 README. | 시험용 리그 자세 3개에서 손 점이 `ik_ends` 값과 같고, 계획의 `hand`가 자동값을 이깁니다. `rows` 프레임은 기준 손에 `dy`가 더해집니다. 등록 뒤 `asset.json`에 `hand`가 남고, 해시가 다르면 쓰지 않습니다. 장비 칸에서 무기를 고르거나 프레임을 넘기거나 손 위치를 고쳐도 무대 상자의 위치와 크기가 같습니다(E2E에서 잼). Godot 시험에서 짝수와 홀수 너비, 뒤집기, `null` 프레임의 무기 자리가 앱 계산과 같습니다. |
| **19-3c · 전투 그림과 수치** | codex-a | `ActorSprite.held`와 호출하는 곳, 실험과 스킬 화면의 무기 줄, 피해 보정(앱 두 곳과 `combat.gd`, `configure`의 `options.item`), 아이템 「전투」 카드와 `saveItemCombat`, 자유 실험의 `equip.attacker` 채우기. | 스킬, 피격, 자유 실험 재생에서 공격자가 무기를 들고 뒤집기까지 맞습니다. 자유 실험을 저장하고 다시 열면 같은 무기입니다. 스킬 10, multiply 1.5, add 2이면 앱과 Godot 모두 17이고, add −20이면 0입니다. 무기가 없으면 지금 결과와 같습니다. 대응표에 없는 스킬이면 안내 한 줄이 보이고 실험은 돌아갑니다. |
| **19-3d · 무기 끝 길과 범위 제안** | codex-b | `shared/tipTrack.ts`, 「무기 끝 길로 칼 베기」, `PathEditor`의 `initialPath`, `proposeSkillBoxes`의 `{item}`, 「무기에서 제안」. | 손 정보 6프레임 동작에서 끝 길이 `tMs` 0부터 늘어나는 시간 있는 경로로 저장되고, 경로 검사(`paths.ts:39-45`)를 통과합니다. `null` 프레임은 빠집니다. 같은 동작의 무기 제안 상자가 공격 구간 프레임마다 무기 픽셀을 모두 덮습니다. |
| **19-3e · 방향 만들기** | codex-a | 방향 설정, `07-directions` 단계(참고 그림, 프롬프트, `directions.py`, 확인 화면), 등록의 `기준그림-<방향>`과 `directions`. | 위에서 보는 게임의 옆모습 캐릭터는 단계에 `07-directions`가 붙고 `s`, `n` 참고 그림이 나옵니다. 쿼터뷰 `ne` 참고 그림은 오른쪽 위를 봅니다(단위 시험). 옆모습 게임에는 단계가 붙지 않습니다. 시험 그림으로 돌린 `directions.py`가 키, 팔레트, 외곽선을 검사합니다. 등록본 `asset.json`에 `directions`와 방향별 기준 그림 동작이 있습니다. |
| **19-3f · 방향별 동작** | codex-b | 요청의 `direction`, 방향 원본 그림, 등록의 `of`와 `dir`, 동작 목록 묶기와 「○ 방향 요청」, Godot `directions.gd`. | `s` 방향 요청은 `기준그림-s`를 원본으로 쓰고 프레임 수와 시간을 `of`에서 가져옵니다. 목록에 "방향 2/3"이 글로 보입니다. Godot `pick`이 위에서 보기 네 방향과 쿼터 네 대각선에서 맞는 동작과 뒤집기를 고르고, 없는 방향은 기준 동작으로 돌아갑니다. |

**묶음별 파일.** 목록에 없는 파일이 상대 묶음과 겹치면 고치지 말고 리드에게 알립니다.

- **19-3a:** 새 `shared/weapon.ts`(첫 커밋), `shared/maker/spec.ts`, `shared/maker/files.ts`, `shared/rules/workflowRules.json`, `shared/maker/steps.ts`, `shared/maker/requests.ts`(아이템 `06-poses` 작업 글, `item` 캐릭터의 빈 주먹 줄), 새 `shared/maker/weaponPoses.ts`(참고 그림 데이터), `tools/make/status.py`, 새 `tools/make/poses.py`, 새 `tools/make/steps/06-poses.md`, `tools/make/RUNBOOK.md`(단계 목록 한 줄), `renderer/assets/home/NewAsset.tsx`, `renderer/assets/maker/ItemSetup.tsx`, `renderer/assets/maker/editor/SkeletonToolbar.tsx`, 새 `renderer/assets/maker/PosesOutput.tsx`와 `FinalOutput.tsx` 연결, 참고 그림을 쓰는 `main/maker/` 파일, `main/assets/registrationOutput.ts`, `main/assets/staticRegistration.ts`. 시험: `maker-spec`, `maker-items`, `maker-requests`, `maker-stages`, `maker-files`, `maker-imports`, `character-registration` 단위 시험, 새 `tools/make/tests/test_poses.py`, `test_status.py`, `test_item.py`, E2E `maker.spec.ts`의 새 에셋 무기 줄.
- **19-3b:** 새 `tools/animate/clip_pkg/hand.py`, `clip_pkg/rig_ops.py`, `clip_pkg/hold.py`, `clip_pkg/review.py`, `clip_pkg/cli.py`, `tools/animate/RUNBOOK.md`(손 정보 한 단락), `shared/animation.ts`, `main/assets/animation.ts`, 새 `main/assets/hand.ts`, 새 `main/assets/equipment.ts`, `main/assets/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`, `shared/contracts/assets.ts`, `renderer/assets/AssetsTab.tsx`, 새 `renderer/assets/equipment/EquipmentPanel.tsx`, `renderer/assets/player/SpritePlayer.tsx`, `renderer/assets/sprite.tsx`, `renderer/assets/AnimationPanel.tsx`(손 정보 끄기 한 줄), 새 `godot/addons/workbench_play/held.gd`, `godot/addons/workbench_play/README.md`, `main/gym/playAddonVersions.json`. 시험: 새 `tools/animate/test_hand.py`, `test_clip.py`, 새 `app/tests/unit/hand.test.ts`, `animation.test.ts`, 새 `equipment.test.ts`, 새 `app/tests/godot/held.test.ts`, 새 E2E `equipment.spec.ts`.
- **19-3c:** `renderer/gym/effectsDraw.ts`, `stagePaint.ts`, `playDraw.ts`, `CombatReplay.tsx`, `ArenaReplay.tsx`, `CombatLab.tsx`, `EffectsLab.tsx`, `StageView.tsx`, `renderer/skills/ExperimentSheet.tsx`, `shared/arenaCombat.ts`, `main/gym/combatCases.ts`, `godot/addons/workbench_play/combat.gd`, `workbench_play.gd`, README의 전투 단락, `main/gym/playAddonVersions.json`, 새 `renderer/assets/equipment/ItemCombatCard.tsx`, `AssetsTab.tsx`(카드 연결만), 새 `main/assets/itemCombat.ts`, `main/assets/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts`. 시험: `arena.test.ts`, `app/tests/godot/combat.test.ts`, 새 `item-combat.test.ts`, E2E `combat-lab.spec.ts`.
- **19-3d:** 새 `shared/tipTrack.ts`, `main/gym/skillBoxProposal.ts`, `renderer/skills/AgentBoxProposal.tsx`, `renderer/assets/play/PathEditor.tsx`, `renderer/skills/EffectSheet.tsx`, `renderer/assets/play/PlayLibrary.tsx`, 제안 입력 타입이 있는 shared 파일. IPC 파일은 고치지 않습니다. 시험: 새 `tip-track.test.ts`, `paths.test.ts`, 제안 단위 시험, E2E `skills.spec.ts`.
- **19-3e:** 새 `shared/maker/directions.ts`, `shared/maker/projection.ts`(`turnedSkeleton`), `shared/maker/stickFigure.ts`(돌린 뼈대의 쿼터 투영), `shared/maker/files.ts`, `shared/maker/steps.ts`, `shared/rules/workflowRules.json`, `shared/maker/requests.ts`, `tools/make/status.py`, 새 `tools/make/directions.py`, 새 `tools/make/steps/07-directions.md`, `renderer/assets/home/NewAsset.tsx`(방향 세트 켜기), 새 `renderer/assets/maker/DirectionsOutput.tsx`, 참고 그림을 쓰는 `main/maker/` 파일, `main/assets/registrationOutput.ts`, `main/assets/staticRegistration.ts`. 시험: `maker-projection`, `maker-requests`, `maker-stages`, `maker-quarter-characters`, `maker-imports`, `character-registration`, `test_status.py`, 새 `tools/make/tests/test_directions.py`.
- **19-3f:** `shared/animation.ts`, `main/assets/animation.ts`, `main/assets/layout.ts`, `shared/contracts/assets.ts`, `renderer/assets/AnimationPanel.tsx`, `renderer/assets/AssetsTab.tsx`(동작 목록), `tools/animate/clip_pkg/request.py`, 새 `godot/addons/workbench_play/directions.gd`, README의 방향 단락, `main/gym/playAddonVersions.json`. 시험: `animation.test.ts`, `asset-scan.test.ts`, `test_clip.py`, 새 `app/tests/godot/directions.test.ts`, E2E `animation.spec.ts`.

19-3a와 19-3e는 `NewAsset.tsx`, `requests.ts`, `steps.ts`, `staticRegistration.ts`를, 19-3b와 19-3f는 `animation.ts`와 `AnimationPanel.tsx`를 같이 씁니다. 하지만 서로 다른 단계(S1, S3)라 동시에 열리지 않습니다.

## 데이터 형식

| 파일 | 필드 | 형식 | 쓰는 곳 → 읽는 곳 | 묶음 |
| --- | --- | --- | --- | --- |
| `art/make/<캐릭터>/spec.json` | `weapon` | `'none' \| 'part' \| 'item'`. 없으면 고르지 않은 옛 요청(1절) | 새 에셋 화면 → 요청 글, 관절 도구줄, 등록 | 19-3a |
| `art/make/<아이템>/spec.json` | `item.madeFor` | 캐릭터 이름. 있으면 무기 아이템 | 아이템 설정 → 단계 목록, `poses.py` | 19-3a |
| `shared/rules/workflowRules.json` | `weaponItemSteps` | `["01-design", …, "05-item", "06-poses"]` | → `steps.ts`, `status.py` | 19-3a |
| `art/make/<아이템>/06-poses/poses-ref.png` | | 네 칸, 잡는 점과 각도 선 | 앱 → 그림 AI | 19-3a |
| `06-poses/sheet-v<N>.png`와 `.prompt.txt`, `.json` | | 그림 AI 원본과 기록(RUNBOOK) | 에이전트 → `poses.py` | 19-3a |
| `06-poses/poses.json` | `poses.<자세>.grip`, `.tip` | `[x, y]` 정수, 칸 안 | 에이전트 → `poses.py` | 19-3a |
| `06-poses/grips.json` | `poses.<자세>` | `[x, y]` | 앱의 잡는 점 수정 → `poses.py`(우선 적용) | 19-3a |
| `<아이템>.poses.png`, `<아이템>-poses.aseprite` | | 가로 네 칸(`held`, `raised`, `swing_a`, `swing_b`), 칸 = 아이템 크기 | `poses.py` → 등록, 앱, Godot | 19-3a |
| `item.json` | `poseSet` | `{ version: 1, sheet, poses: { held: { cell: 0, grip: [x, y], tip: [x, y], angle: -30 }, raised: {…}, swing_a: {…}, swing_b: {…} }, madeFor }` | `poses.py` → 장비 칸, 전투, Godot | 19-3a |
| `item.json` | `combat` | `{ damage: { add: number, multiply: number }, skills: string[] }`, 없으면 add 0, multiply 1, 스킬 제한 없음 | 아이템 「전투」 카드 → 피해 계산, 스킬 화면 | 19-3c |
| `<캐릭터>/asset.json` | `swapWeapon` | `true`일 때만 씀(요청의 `weapon: 'item'`) | 등록 → 장비 칸 | 19-3a |
| `<캐릭터>/asset.json` | `motions.<동작>.hand` | `{ version: 1, source: 'rig' \| 'hold' \| 'marked', frames: ({ at: [x, y], pose, layer: 'front' \| 'back' } \| null)[] }`, 길이 = `frameCount` | 등록, `saveHand` → 장비 칸, 전투, `held.gd`, 끝 길 | 19-3a(기준 그림), 19-3b |
| 동작 작업 폴더 `hand.json` | `source`, `frames` | 위와 같음(등록 전 임시 기록) | `clip.py` → 검토, 등록 | 19-3b |
| 동작 작업 폴더 `hand-check.png` | | 손 십자와 무기를 겹친 프레임 | `clip.py hand` → 에이전트 | 19-3b |
| 동작 작업 폴더 `result.json` | `handSha256` | 문자열 | `review.py` → 등록 | 19-3b |
| 동작 작업 폴더 `request.json` | `hand` | `boolean` | 앱 → `clip.py` | 19-3b |
| 동작 작업 폴더 `rig-plan.json` | `poses[].hand` | `{ pose, layer } \| null` | 에이전트 → `hand.py` | 19-3b |
| `<게임>/.workbench/equipment.json` | `held` | `{ version: 1, held: { <캐릭터>: <아이템> } }` | 장비 칸 → 실험, 스킬 화면 | 19-3b |
| `<게임>/gym/lab/<id>.json`(19-2 형식) | `equip.attacker` | 아이템 이름, 19-2가 예약 | 자유 실험 「값 저장」 → 자유 실험 | 19-3c |
| `<게임>/workbench-skills.json`(19-2 형식) | 열쇠 | 게임에서 부르는 이름 | 19-2 → `item.json`의 `combat.skills` 고르기 | 읽기만 |
| 경로(`paths.ts`, 기존 형식) | | `kind: 'timed'`, `preset: 'weaponTip'`, `anchor: 'actorFeet'` | 끝 길 → `PathEditor`, `exportPathEffect` | 19-3d |
| `art/make/<캐릭터>/spec.json` | `directions` | `{ set: 'top-down' \| 'quarter' }`, 없으면 방향 단계 없음 | 새 에셋 화면 → 단계 목록 | 19-3e |
| `shared/rules/workflowRules.json` | `partsDirectionSteps`, `pictureDirectionSteps` | 기존 목록 끝에 `"07-directions"` | → `steps.ts`, `status.py` | 19-3e |
| `art/make/<캐릭터>/07-directions/` | `ref-<방향>.png`, `<방향>.png`, `<방향>.aseprite`, `review/` | | 앱, `directions.py` → 확인 화면, 등록 | 19-3e |
| 등록 폴더 | `기준그림-<방향>.png` | 기준 그림과 같은 크기 | 등록 → 동작 원본, 게임 | 19-3e |
| `<캐릭터>/asset.json` | `directions` | `{ set, base: 'e' \| 'se', drawn: string[], flip: { w: 'e' } }` 꼴 | 등록 → 동작 목록, `directions.gd` | 19-3e |
| `<캐릭터>/asset.json` | `motions.<동작>.of`, `.dir` | 기준 동작 이름, 방향 id. 기준 방향 동작에는 없음 | 등록 → 동작 목록, `directions.gd` | 19-3e(기준 그림 동작), 19-3f |
| 동작 작업 폴더 `request.json` | `direction` | 방향 id | 앱 → `clip.py` | 19-3f |
| Godot | `held.gd`, `directions.gd`, `configure`의 `options.item` | 5절, 7절, 6절 | 게임 코드 → 애드온 | 19-3b, 19-3f, 19-3c |

## 리드가 정할 것

1. **자세 그림 만드는 법.** B0-a에서 그림 AI 안이 떨어지면 RotSprite 초안과 손질을 허용할지 정합니다. 결정 2의 "픽셀 그림은 돌리지 않는다"를 게임 중 회전 금지로 읽으면 허용됩니다. 부위 리그는 이미 그렇게 만듭니다(`rig_partrig.py:10`).
2. **네 자세 각도.** 제안값 −30, 110, 20, −70을 B0-a 뒤 확정합니다.
3. **방향 단계의 자리.** 등록 전 마지막 제작 단계(권함, 기존 요청, 확정, 등록 장치를 씀)와 등록 뒤 별도 작업 중에서 정합니다.
4. **쿼터뷰 방향 수.** 두 장과 뒤집기(권함), 네 장(무기 든 손 유지), 8방향 중에서 정합니다.
5. **위에서 보는 게임의 3/4 기준 그림.** 세 방향을 모두 새로 그릴지(권함), 옆모습 기준만 방향 세트를 열지 정합니다.
6. **방향마다 관절과 부위.** 이번에는 만들지 않을지(권함) 정합니다.
7. **들 무기 저장.** 앱 미리보기용 `.workbench/equipment.json`(권함)과 게임이 읽는 `asset.json` 기본 무기 중에서 정합니다.
8. **손 정보가 없는 동작.** 초안 판정만 할지(권함), 등록을 막을지 정합니다.
9. **스킬 목록 강제.** 정보로만 둘지(권함), 애드온이 목록에 없는 스킬을 막을지 정합니다.
10. **부위 없는 캐릭터의 무기 바꿔 끼우기.** 쿼터뷰처럼 부위가 없는 캐릭터도 손으로 찍은 손 정보로 허용할지(권함), 부위 캐릭터만 허용할지 정합니다.
11. **19-2와의 순서.** 19-3 전체를 19-2 병합 뒤에 시작할지(권함) 정합니다. 19-2 초안의 19-2-0(계약)과 19-2d(사람이 볼 것)가 S1과 같은 파일(`contracts`, `animation.ts`, `review.py`, `status.py`, RUNBOOK)을 고칩니다. 앞당기려면 그 두 묶음이 main에 들어간 뒤 S1을 19-2a, 19-2b, 19-2c와 나란히 돌릴 수 있지만, 애드온 파일은 19-2b와 19-3b가 같이 고치므로 `held.gd`와 README를 19-2b 뒤로 미뤄야 합니다.

## 남는 위험

- `front` 무기는 프레임 전체 위에 그려 주먹을 덮습니다. B0-b의 다른 모델 검사에서 어색하면 손가락 덮개를 다음 일로 남깁니다.
- 위에서 보기와 쿼터뷰의 다른 방향에도 옆모습 네 자세를 그대로 씁니다. 앞모습이나 뒷모습에서 무기 각도가 어색할 수 있습니다(추정).
- 방향을 켜면 동작 일이 방향 수만큼 늡니다(위에서 보기 3배, 쿼터뷰 2배). 동작 목록의 "방향 2/3" 글과 바로가기로 빠진 방향을 보이게 하는 것까지가 이번 범위입니다.
- 리그 캔버스와 프레임 크기가 같다는 것은 등록된 캐릭터 5개에서만 확인했습니다. `hand.py`는 크기가 다르면 멈추고 이유를 남깁니다.
- 등록이 동작 항목을 새로 쓰는 동작(`animation.ts:1264`)은 맞는 범위 같은 다른 필드를 지웁니다. 19-3b는 손 정보만 지키고, 맞는 범위는 19-2의 피격 동작 저장과 함께 봅니다.
- 이미 등록된 동작에는 손 정보가 없습니다. 장비 칸에서 찍는 것 말고 일괄 채우기는 두지 않습니다.

## 리드 결정 (2026-12-03, claude-b)

1. **자세 그림은 그림 AI 안(A)으로 시작합니다.** B0-a에서 A가 떨어져도 RotSprite 초안(B)은 리드가 정하지 않습니다. "픽셀 그림은 돌리지 않는다"는 사용자가 그대로 두기로 한 규칙(결정 2)이라, B0-a 결과 그림을 들고 사용자에게 묻습니다.
2. **네 자세 각도는 제안값(−30, 110, 20, −70)으로 시작**하고 B0-a 결과를 본 뒤 확정합니다.
3. **방향 단계는 등록 전 마지막 제작 단계**(`07-directions`)로 둡니다.
4. **쿼터뷰는 두 장(`se`, `ne`)과 좌우 뒤집기**로 만듭니다. 결정 5의 "반대쪽은 좌우 뒤집기"와 같은 방식입니다. 뒤집으면 무기 든 손이 바뀌는 것은 남는 위험에 둡니다.
5. **위에서 보는 게임인데 기준 그림이 3/4이면 `e`, `s`, `n`을 모두 새로 그립니다.**
6. **방향마다 관절과 부위는 이번에 만들지 않습니다.**
7. **들 무기는 `.workbench/equipment.json`(앱 미리보기용)에 둡니다.** 게임에서 처음 들 무기는 게임 코드가 정합니다.
8. **손 정보가 없는 동작은 초안 판정만 하고 등록은 막지 않습니다.**
9. **아이템의 스킬 목록은 정보로만 둡니다.** 애드온은 막지 않습니다.
10. **부위가 없는 캐릭터도 찍은 손 정보로 무기를 바꿔 끼울 수 있게 합니다.**
11. **19-3은 19-2가 모두 main에 들어간 뒤 시작합니다.** 앞당기지 않습니다.
12. **구현 전 실험(B0-a, B0-b, B0-c)은 19-2 구현과 나란히 돌립니다.** 원본은 고치지 않고 `~/agent-lab/games/.wb-overnight/` 아래 사본으로 합니다. 누가 돌릴지는 19-2를 나눠 줄 때 리드가 정합니다. B-dir은 S2가 끝난 뒤 합니다.

## agy 검증 반영 (2026-12-03, 리드)

agy 검토(`reviews/W19-3-agy.md`: 틀린 곳 9, 빠진 것 11, 겹침 7, 제안 6)를 받아 리드가 정했습니다. **이 절이 앞 절과 다르면 이 절을 따릅니다.** 19-3은 19-2가 합쳐진 main에서 시작하므로, 구현자는 시작할 때 줄 번호를 그 main에서 다시 찾습니다.

### 손 정보 계산 (19-3b, B0-c)

- **각도 비교:** 가장 가까운 무기 자세는 원형 거리 `abs(((a - b + 180) % 360) - 180)`로 고릅니다. `rig2d.solve`의 각도는 `[-180, 180)`로 정규화돼 있지 않습니다(`rig2d.py:172`).
- **뼈와 슬롯 이름:** 아래팔은 `"arm_near_lo"`로 고정하지 않고 `rig["ik"]["arm_near"]["bones"][1]`에서 읽습니다. `layer`는 그 뼈가 속한 슬롯과 몸통 슬롯의 그리는 순서(`poses[].order`의 키는 슬롯 이름)로 정합니다.
- **렌더와의 차이:** `rig_partrig`는 관절 좌표를 반올림하고 각도를 2.5° 단위로 묶어 그립니다. B0-c에서 `solve` 값과 실제로 그려진 주먹의 차이가 1px 안인지 먼저 봅니다.
- **`hold`의 빈 프레임:** `move`도 `rows`도 없는 프레임(`{}`, 등록 원본 그대로)은 기준 그림의 손을 씁니다.
- **부분 수정:** `rig_ops.py`의 `pose_keys` 비교에 `hand`를 넣어, 고르지 않은 프레임의 `hand`를 바꾸면 범위 검사에 걸리게 합니다.
- `rig_check`는 `rig_ops.py:38`이고, `poses[].hand`는 계획 검사가 무시하므로 거절되지 않습니다(`motion_check.py:266`, `user_poses.py:59-91`).

### 등록과 저장

- **새 마지막 단계 등록:** `registrationOutput.ts`의 `isStaticRegistrationStep`과 `outputContract`가 무기 아이템의 `06-poses`를, `hasV2Registration`이 캐릭터의 `07-directions`를 받게 합니다. 지금은 둘 다 거절되거나 옛 등록 경로로 빠집니다.
- **아이템 등록 검사:** `validItemOutput`이 `poseSet`과 `<아이템>.poses.png` 크기(`size × 4` × `size`)를 검사합니다. 자세별 잡는 점 고치기는 새 `FixType` `'poses'`이고, `status.py`의 `fix_edits`와 `STEP_INPUTS`(`06-poses` 입력: `04-touch/base.png`, `item.json`)에 넣습니다.
- **`07-directions`의 입력:** 부위 캐릭터는 `06-parts/recompose.png`, 아닌 캐릭터는 `04-touch/base.png`라 `STEP_INPUTS` 고정값이 아니라 `input_files()`에서 나눕니다.
- **동작 등록:** `installAnimation`이 동작 항목을 쓸 때 `hand`(19-3b)와 `of`, `dir`(19-3f)을 함께 씁니다. 그 밖의 옛 필드는 지금처럼 새로 씁니다. 앞 절 '남는 위험'의 "맞는 범위는 19-2와 함께 본다"는 틀린 문장입니다. 19-2는 이 함수를 고치지 않습니다.
- **위에서 보는 게임의 3/4 기준 그림:** `e`, `s`, `n`을 새로 그리면 `directions.base`는 `e`이고, `e` 방향 동작은 `기준그림-e.png`를 원본으로 씁니다. `기준그림.png`(3/4)는 대표 그림으로만 남습니다.

### 장비 칸과 Godot (19-3b)

- **무대 여백:** `pad`는 고를 때 바뀌지 않는 값으로, 게임에 등록된 무기 아이템(`poseSet` 있음) 중 가장 큰 크기입니다(없으면 16). `SpritePlayer.tsx`의 `scaleOptions`는 `frameWidth + pad * 2`로 배율을 고르고, `LightOverlay`와 실제 크기 칸도 같은 `pad`를 씁니다.
- **탭 표시:** 옆 칸 탭 줄(`AssetsTab.tsx`의 `sideHead`)은 `normalMaps || 장비 탭이 보이는 캐릭터`일 때 그립니다. 노멀맵이 없는 게임에서도 「장비」가 보여야 합니다.
- **무기 아이템 목록:** 새 IPC `weaponItems(gameId)`가 `poseSet`이 있는 등록 아이템의 이름, 크기, `poseSet`, `combat`을 돌려줍니다. 장비 칸, 아이템 「전투」 카드(19-3c), 「무기에서 제안」(19-3d)이 같이 씁니다.
- **`held.gd` 좌표:** 따라갈 스프라이트(`Sprite2D`와 `AnimatedSprite2D` 둘 다)의 실제 왼쪽 위를 기준으로 합니다: `position`, `offset`, `centered`, `scale`, `flip_h`를 읽습니다. 뒤집을 때 x는 `frameWidth - size - at.x + grip.x`입니다(0부터 세는 칸이라 `-1`이 서로 지워짐). `poseSet`이 없는 아이템을 받으면 무기를 숨기고 `push_warning`을 한 번 냅니다. `poseSet.sheet`는 `item.json` 폴더 기준 상대 경로로 풉니다.

### 전투 (19-3c, 19-3d)

- **피해 보정이 지나가는 곳:** 19-3c 파일 목록에 `shared/arena.ts`(`ArenaRules`, `simulateArena`), `main/gym/combat.ts`(`combatInput`, `fingerprint`, 검사 상황 만들기), `tools/gym/arena_runtime.gd`, `godot/addons/workbench_play/check.gd`를 더합니다. `check.gd`를 고치면 `npm run addon-versions`를 다시 돌립니다.
- **스킬 화면의 Godot 검사는 맨손 기준입니다.** 장비 칸에서 무기를 바꿔도 저장된 `checks.json` 기대값이 깨지지 않게 하려는 것입니다. 화면에는 "검사는 맨손 기준입니다" 한 줄을 둡니다. 무기 피해 보정은 스킬·피격 실험과 Godot 단위 시험(`tests/godot/combat.test.ts`)에서 확인합니다.
- **번쩍임과 잔상:** 무기는 캐릭터 그림의 일부로 다룹니다. 맞았을 때 번쩍임(`flash`)과 잔상 그리기에도 같이 들어갑니다.
- **「무기에서 제안」:** `proposeSkillBoxes`의 `{ item }` 입력은 리그 유무와 부위 목록 검사(`skillBoxProposal.ts:108`)와 상관없이 `motion.hand`와 `<아이템>.poses.png`로 상자를 계산하는 따로 된 갈래입니다. 입력 타입은 `shared/skillAgentTools.ts`의 `SkillBoxProposalInput`입니다. `AgentBoxProposal`이 장착 무기를 `weaponItems`와 장비 기록에서 직접 읽으므로 19-3d는 `SkillSheet.tsx`를 고치지 않습니다(19-3c만 고침).
- 19-3c 파일 목록에 `renderer/skills/SkillSheet.tsx`와 `shared/ipc.ts`를 더합니다.

### 방향 (19-3e)

- **쿼터뷰 `ne` 참고 그림:** yaw +90 부호는 맞습니다. 다만 `turnedSkeleton`은 옆 투영 깊이로 `side`를 매겨, 돌린 뼈대를 그대로 넘기면 `poseQuarterBiped`, `aimQuarterWeapons`, `drawQuarterBody`의 `se` 전제가 깨집니다. `quarterCharacterReference`에 `facing: 'se' | 'ne'`을 두고, `ne`에서는 `side`를 쿼터 깊이 `(x + z)/√2`로 매기고, `se` 전용 보정을 끄고, 깊이 순서로 그립니다. 단위 시험으로 `ne` 그림의 등 가림과 팔다리 방향을 확인합니다.

### 묶음과 파일

- **먼저 넣는 계약 커밋을 단계마다 둡니다.** S1은 `shared/weapon.ts`에 더해 `shared/contracts/assets.ts`(`swapWeapon`, `hand`, 아이템 `poseSet`과 `combat` 타입), `shared/ipc.ts`, `shared/contracts/api.ts`, `preload/index.ts`의 S1 IPC 선언(`saveHand`, 장비 기록 읽기·쓰기, `weaponItems`)을 19-3a 첫 커밋에 담고 리드가 바로 main에 넣습니다. S2는 `saveItemCombat` 선언, S3는 `directions`, `of`, `dir` 타입을 같은 방식으로 먼저 넣습니다.
- **명령 허용:** 새 도구 `tools/make/poses.py`(19-3a)와 `tools/make/directions.py`(19-3e)를 `tools/agent/run`의 `PYTHON_TOOLS`와 `main/agents/launch.ts`의 `MAKE_TOOLS`에 넣습니다. 넣지 않으면 앱이 띄운 Claude Code가 종료 코드 126으로 거절됩니다.
- **파일 목록에 더할 것:** 19-3b에 `main/assets/layout.ts`, `main/assets/scan.ts`, `shared/ipc.ts`. 19-3f에 `main/assets/scan.ts`.
- 줄 번호 바로잡기: 공격 상자 좌표 기준은 `shared/play/types.ts:175-176`입니다.

## B0 실험 뒤 리드 결정 (2026-12-03)

결과는 `notes/W19-3-B0.md`입니다.

1. **자세 그림은 안 C(자세마다 따로 그림)로 만듭니다.** 안 A(한 장에 네 칸)는 세 번 중 두 번이 배경과 칸 테두리 때문에 32px 변환에서 멈췄고, 안 C는 세 번 모두 변환됐습니다. 요청은 네 번이 되지만 사람이 막히는 일이 적습니다. RotSprite 안(B)은 쓰지 않습니다.
2. **`06-poses`에 손질을 넣습니다.** 변환 뒤 에이전트가 04와 같은 `patches.json` 방식으로 외곽선 끊김과 길이를 고치고, 그 뒤에 2절 자동 검사를 합니다. 길이 기준은 칸 사이와 아이콘 대비 모두 2px 안으로 넓힙니다(32px 곡괭이에서 1px은 그림 AI 결과가 한 번도 맞추지 못함).
3. **네 자세 각도는 제안값(−30, 110, 20, −70)으로 확정합니다.** 실제로 그린 각도가 16칸 중 14칸에서 10° 안이었습니다.
4. **손 정보의 자동 자세는 시작값입니다(B0-c).** 치켜드는 프레임은 자동값이 틀리므로, 에이전트가 `hand-check.png`를 보고 계획의 `poses[].hand`로 고칩니다. `tools/animate/RUNBOOK.md` 손 정보 단락에 적습니다.
5. **B0-b(빈 주먹 캐릭터)는 통과했습니다.** 그림 AI가 빈 쥔 손을 3/3 그렸고, 주먹이 `arm_near_lo`에 들어갔으며, `held`를 붙인 그림을 다른 모델이 쥔 것으로 읽었습니다. 손가락 덮개는 만들지 않습니다(`W19-3-B0.md` B0-b 리드 판단).

## B-dir 뒤 리드 결정 (2026-12-03, claude-b)

근거: `W19-3-B0.md`의 B-dir, 북쪽 재시도, 북쪽 일반 표시 확인.

1. **방향 참고 그림에는 돌린 뼈대와 함께 방향 화살표와 방향 글자(예: 「NORTH / REAR VIEW」)를 넣습니다.** 처음 북쪽 뼈대는 남쪽 뼈대와 사실상 같아 0/3이었고, 화살표와 글자만 더하니 3/3이었습니다. 프롬프트의 "guide marks를 그리지 않는다" 줄에 화살표와 글자도 넣습니다.
2. **방향 프롬프트에는 그 방향에서 보이는 특징과 가려지는 특징을 캐릭터마다 글로 적습니다.** 앱은 방향마다 고정 문장을 넣고, 캐릭터별 특징은 에이전트가 기준 그림과 설명을 보고 `07-directions` 지침에 따라 씁니다. 앞모습 특징을 "유지하라"고 나열하면 뒷모습이 앞모습으로 그려집니다.
3. **무기를 든 쪽을 프롬프트에 적습니다.** 일반 표시 확인의 세 장 중 두 장은 곡괭이를 화면 왼쪽에, 한 장은 오른쪽에 들었습니다. 앱이 돌린 뼈대의 가까운 팔이 화면 어느 쪽인지로 문장을 만듭니다. 다른 모델 검사(`--look`)의 질문에도 무기 든 쪽을 더합니다.
4. **19-3e는 codex-b, 19-3f는 codex-a가 맡습니다.** B-dir을 돌린 codex-b가 방향 참고 그림과 프롬프트를 만듭니다. codex-a는 19-3c 뒤 19-3f를 합니다.
5. **19-3e는 S2와 나란히 시작합니다.** 19-3e의 파일은 19-3c, 19-3d와 겹치지 않고 19-3a와 겹칩니다. 그래서 바탕은 main에 app/w19-3a와 app/w19-3b를 합친 것이고, 첫 커밋은 S3 계약(`directions`, `of`, `dir` 타입)입니다. 리드는 19-3a와 19-3b가 main에 들어간 뒤 그 계약을 넣습니다. 19-3f는 19-3c 병합 뒤 시작합니다(애드온 README와 `playAddonVersions.json`이 겹침).
