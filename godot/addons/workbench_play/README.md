# Workbench Play 연결

`addons/workbench_play`를 게임 프로젝트에 넣고 공격자마다 `workbench_play.gd` 노드를 하나 둡니다. 씬에서 노드의 `terrain_mask`를 벽과 프롭의 충돌 레이어에 맞춥니다. 캐릭터 노드의 원점은 발밑에 두고, JSON의 좌표와 Godot 월드 좌표는 픽셀 단위를 맞춥니다. 내보내기 프리셋의 리소스 필터에는 `*.json`을 추가합니다.

## 공격 시작과 피격 처리

```gdscript
const WorkbenchPlay = preload("res://addons/workbench_play/workbench_play.gd")

func bind_combat(attacker: Node2D, sprite: Node2D, target: Node2D, hp: int,
        skill_path: String, attacker_asset: String, target_asset: String,
        options: Dictionary, target_options: Dictionary):
    var play := WorkbenchPlay.new()
    add_child(play)
    options = options.duplicate()
    options["sprite"] = sprite
    if not play.configure(attacker, skill_path, attacker_asset, options):
        play.queue_free()
        return null
    if not play.add_target("A", target, target_asset, hp, target_options):
        play.queue_free()
        return null
    play.hit_received.connect(_on_combat_hit)
    play.attack_frame.connect(_on_attack_frame)
    return play
```

`configure`에 저장한 v2 `skill.json`과 공격자 `asset.json`의 `res://` 경로를 넘깁니다. `options`의 `view`는 `side` 또는 `top`입니다. `fps`는 동작에 프레임별 시간이 없을 때 사용합니다. 옆보기 바닥 높이는 `floorY`로 지정할 수 있습니다. `hurtbox`는 캐릭터의 맞는 범위가 비어 있을 때 쓰는 사각형입니다.

이펙트의 붙는 위치가 **무기 끝**이면 실제 캐릭터를 그리는 `Sprite2D` 또는 `AnimatedSprite2D`를 `options.sprite`에 넘깁니다. 공격자 노드 자체가 스프라이트면 그 노드를 사용합니다. 스프라이트가 없으면 공격자 위치에 붙이고 이유를 한 번 기록합니다. 끝 좌표는 해당 공격 컷에서 읽으므로 `attack_frame`을 받기 전에도 올바른 컷을 씁니다. 끝이 없는 컷은 같은 공격에서 앞서 찾은 끝을 따르고, 동작이 끝난 뒤 남은 이펙트는 마지막 세계 좌표에 머뭅니다.

Godot은 `asset.json`의 리그를 읽고 스프라이트의 컷 수나 크기가 동작 자료와 다르면 공격자 위치에 붙입니다. PNG 해시는 Workbench에서 확인하며 Godot 실행 중에는 다시 계산하지 않습니다.

무기를 든 상태로 공격하려면 `options.item`에 등록된 무기의 `item.json` 경로(예: `res://assets/items/pickaxe/item.json`)를 넘깁니다. 타격 그룹의 피해에 `max(0, round(피해 × multiply + add))`를 적용한 뒤 방어를 계산합니다. 무기 경로나 피해 보정 값이 없으면 스킬의 피해를 씁니다. 무기별 스킬을 제한하려면 게임 코드에서 `combat.skills`의 게임 이름을 확인하세요. 앱의 Godot 자동 검사는 맨손 피해로 실행합니다.

- 공격 입력에서 `play.cast(aim_global_position)`을 부릅니다. `attack_frame(motion, frame, facing)`을 게임 애니메이터에 이어 0부터 세는 프레임을 표시합니다. 공격이나 타격 정지 중에는 `play.can_act()`가 `false`입니다.
- 피격자를 `add_target`으로 등록합니다. 각 캐릭터의 `asset.json`에서 동작별 맞는 범위를 읽습니다. 기본 동작은 `motion`, 프레임 속도는 `fps` 또는 동작별 `motionFps`, 가벼운 피격·강한 피격·쓰러짐·사망 동작은 캐릭터의 `asset.json`에서 `reactions`의 `light`, `heavy`, `down`, `death`를 읽습니다. `options.reactions`에 같은 항목을 넘기면 해당 동작을 바꾸고, `null`을 넘기면 그 동작 연결을 끕니다. 게임이 피격자의 동작과 프레임을 직접 바꿀 때는 `target_pose(id, motion, frame, facing)`을 호출합니다.
- `hit_received(target, event)`를 받으면 피격자의 게임 HP를 `event.hpAfter`로 갱신합니다. `event.kind`로 `hit`, `block`, `invincible`을 구분합니다. 회복처럼 외부에서 HP를 바꿀 때는 `set_target_hp(id, hp)`도 호출합니다. `can_act(id)`가 `false`인 동안에는 그 캐릭터의 이동 입력과 AI 행동을 멈춥니다. 밀림은 애드온이 적용합니다. 캐릭터를 씬에서 제거할 때는 `remove_target(id)`를 호출합니다.
- 스킬에 상태(불, 얼음, 독, 감전)가 있으면 맞은 피격자에게 걸립니다. 이름을 붙여 여러 스킬이 함께 쓰는 상태는 게임 폴더의 `workbench-statuses.json`에서 읽습니다. 상태에 `effect`가 있으면 그 이펙트의 층을 몸 뒤와 앞에서 되풀이해 틀고 몸을 `effect.colour` 색으로 바꿉니다(`STATUS_API` 2부터). 이보다 옛 애드온은 `effect`를 지나치고 시간, 움직임, 피해, 몸 색만 `kind`대로 적용합니다. 피격자의 그림에 상태를 그리려면 `add_target`의 `target_options.sprite`에 원점이 발에 있는 `Sprite2D`나 `AnimatedSprite2D`를 넘깁니다. 보스와 주인공은 `stopLimited: true`를 넘기면 한 번에 2초까지만 멈추고, 물건처럼 상태가 걸리지 않아야 하면 `false`를 돌려주는 함수를 `takesStatus`에 넘깁니다. `combat_event`에는 `status`(걸림), `status-damage`(초당 피해), `status-end`(끝)가 들어오며, `status-damage`를 받으면 게임 HP를 `event.hpAfter`로 갱신합니다.
- 한 캐릭터를 여러 `workbench_play`가 때리거나 그 캐릭터도 공격하면 `status.gd`의 `new_body()`로 만든 상태 하나를 `target_options.status`와 `hold_status(body)`에 함께 넘깁니다. 이때 시간은 게임이 매 물리 프레임에 한 번 `status.gd`의 `step`으로 넘깁니다. 본보기는 `side_fight.gd`의 `_step_statuses`입니다.

공격 상자는 `Area2D`로 현재 공격 프레임을 따라갑니다. 직접 때림, 돌진, 투사체, 장판은 맵 검사와 같은 판정 코드로 맞는 범위·방어·공격 그룹을 처리합니다. `combat_event`를 연결하면 전투 기록을 받을 수 있습니다. `draw_judgment`를 켜면 공격·피격 범위와 접촉점이 무채색으로 그려집니다.

`sounds`에 적은 소리는 `res://assets/sounds/<id>/sound.json`의 `file`에서 읽습니다. 이펙트 화면의 **Godot용 시트 굽기**로 만든 층은 해당 이펙트의 `baked/latest.json`에 지정된 SpriteFrames를 재생합니다. 효과가 시작하는 사건, 지연, 기준점과 따라가기, 그리기 순서는 저장한 층 정의를 따릅니다. 원본을 바꾸면 다시 구우세요. 쓸 굽기가 없으면 `구운 이펙트 없음`을 기록합니다. 기존 `effect_requested` 신호는 호출 위치와 사건을 계속 보냅니다.

이펙트 화면에서 시트 층의 표시 방식을 **매끄러움**(`sheet.display`가 `"smooth"`)으로 정하고 **Godot용 시트 굽기**를 다시 하면, 게임은 그 층을 선형 필터와 밉맵으로 그리고, 크기는 그림 px ÷ `sheet.resolution`입니다. 필드가 없으면 지금처럼 최근접 필터로 그림 1px을 게임 1px에 그립니다. 게임 화면이 `viewport` 늘이기라면 매끄러운 층도 게임 해상도로 그려지므로 세부는 게임 1px까지 보이고, 반투명 가장자리는 그대로 남습니다. 표시 방식을 바꾸기 전에 구운 기록에는 이 정보가 없으므로 다시 구워야 게임에 반영됩니다. 매끄러운 층이 있는 굽기는 `rendererVersion` 2로 기록되며, 이 기능이 없는 애드온은 그 굽기를 쓰지 않고 `구운 이펙트 없음`을 남깁니다.

이름을 붙인 동작 사건은 `combat_event`에 `kind: "motion"`과 `motionId`로 들어옵니다. 연출 조각은 실행할 때 `kind: "feedback"`으로 오며 `feedback`에 조각의 설정, `causeSeq`에 원인 사건 번호가 들어갑니다. 애드온은 타격 정지·소리·구운 이펙트·흔들림·번쩍임을 적용합니다. 게임이 이 신호로 자기 연출을 낸다면, `hit`이나 `block`의 `replaces`에 해당 종류가 있을 때 기본 연출을 건너뜁니다.

## 화면 흔들림과 번쩍임

스킬에 저장한 흔들림, 번쩍임, 화면 번쩍임은 `screen_feel.gd`가 앱의 미리 보기와 같은 시각, 같은 크기로 보여 줍니다.

- **흔들림:** 카메라는 그대로 두고 그려진 방을 게임 1px 단위로 옮깁니다. 방 끝에서는 가장자리 그림을 거울처럼 비춰 빈 곳이 보이지 않습니다. `CanvasLayer`의 `layer`가 1 이상인 HUD는 흔들리지 않습니다. 여러 스킬이 함께 흔들면 가장 센 것을 따릅니다.
- **번쩍임:** 스킬에 저장한 번쩍임이 있으면 방의 붉은 깜빡임 대신 그 색과 세기로 번쩍입니다. 마지막으로 보인 번쩍임이 시작되고 334ms 안에 온 번쩍임은 건너뛰어 1초에 세 번을 넘지 않습니다. 몸마다, 화면 전체로 따로 셉니다.
- **줄이기:** 게임을 하는 사람이 F2를 누르면 「화면 흔들림과 번쩍임 줄이기」가 켜지고 꺼집니다. 켜면 흔들림과 화면 번쩍임이 나오지 않고 몸 번쩍임은 절반 세기입니다. 값은 `user://workbench_play.cfg`에 남습니다. 입력 맵에 F2를 쓰는 게임에서는 F2가 듣지 않으므로, 게임의 설정 화면에서 `preload("res://addons/workbench_play/screen_feel.gd").set_less(true)`를 부릅니다.
- **직접 연출하는 게임:** `combat_event`로 흔들림과 번쩍임을 이미 만든 게임은 노드의 `plays_feel`을 끕니다. 트리에 넣기 전에 끄세요. 켜 두면 두 번 나옵니다.

게임을 내보낼 때 동적으로 읽는 `assets/effects`의 PNG와 SpriteFrames도 내보낼 리소스에 포함합니다. 이 기능이 추가되기 전에 설치한 애드온을 갱신할 때는 게임에서 손본 코드를 보존할 수 있도록 두 버전을 비교해 합칩니다.

## 게임 행동 이름으로 스킬 찾기

스킬 화면의 **게임에서 부르는 이름**에 등록한 이름은 게임 폴더의 `workbench-skills.json`에 저장됩니다. 공격을 설정할 때 `Assets.skill_path`에 이름을 넘겨 스킬 경로를 읽습니다.

```gdscript
const Assets = preload("res://addons/workbench_play/assets.gd")

func configure_attack(play, hero, hero_asset, options):
    var path := Assets.skill_path("hero_attack_red")
    return not path.is_empty() and play.configure(hero, path, hero_asset, options)
```

이름이 없거나 경로가 잘못됐으면 빈 문자열을 돌려줍니다. 내보내기 프리셋의 `*.json` 필터에는 `workbench-skills.json`과 스킬 파일도 포함됩니다.

## 옆모습 방 「해 보기」의 싸움

방 미리 보기 장면(`room_preview.gd`)은 옆모습 방에서 `side_fight.gd`로 싸움을 붙입니다. 이 파일은 `map.gd`, `room_preview.gd`와 함께 방 장면 폴더에 복사되고, 싸움 자체는 게임에 넣은 이 애드온의 `workbench_play.gd`를 씁니다. 애드온이 없으면 싸우지 않고 안내 줄에 이유를 적습니다.

- **스킬 고르기**: 캐릭터마다 `assets/skills/*/skill.json` 가운데 `character`가 그 캐릭터인 v2 스킬을 찾습니다. 「게임에서 씀」(`workbench-skills.json`에 게임 이름이 있는 것)을 먼저, 그다음은 스킬 ID의 자연 순서(`skill-2`가 `skill-10`보다 앞)로 첫 스킬을 씁니다. 보스는 날려서 맞히는 스킬(`projectile`)이 따로 있으면 그것도 듭니다. 때리는 상자가 없는 돌진(구르기)은 저절로 고르지 않습니다. 스킬이 없는 캐릭터는 공격하지 않습니다. 적은 스킬이 없어도 맞고 쓰러집니다.
- **주인공**: Z를 누르면 바라보는 쪽으로 스킬을 씁니다. 안내 줄 첫 줄에 「Z 공격」이 붙습니다. 맞으면 번쩍이고 체력이 줄며, 다 줄면 쓰러집니다(아래 「주인공 체력과 다시 시작」).
- **적**(태그 `enemy`, `boss`): 자기 자리에서 좌우 2칸 안을 오가고, 벽이나 바닥 끝에서 돌아섭니다. 주인공이 거의 같은 높이에서 5칸 안에 오면 다가가 공격하고, 공격 뒤 잠깐 쉽니다. 보스는 주인공이 5칸보다 멀고 12칸 안이면 날리는 스킬을 씁니다. 날아갈 길이 벽에 막혀 있으면 쏘지 않고 하던 대로 오갑니다(모든 시점에서 같음). 알아채는 거리 밖에서 맞으면 주인공을 알아채고 8초 동안 쫓아갑니다. 그 안에 주인공이 알아채는 거리에 들어오면 1초 뒤부터는 평소처럼 멀어질 때 놓칩니다(모든 시점에서 같음). 맞아서 멈춘 동안(`can_act`)은 움직이지 않습니다. 적과 보스도 주인공처럼 `side_body.gd`로 떨어지고 바닥에 서며(키 입력은 받지 않음), 바닥에 선 동안만 걷고 공격합니다. 날리는 스킬의 탄은 방의 「막힘」 칸이나 방 밖에 닿으면 사라집니다(`workbench_play.gd`의 `shot_test`). 체력(적 3, 보스 10), 빠르기, 알아채는 거리의 기본 수치는 `character_settings.gd`에, 나머지는 `side_fight.gd` 맨 위에 모여 있습니다.
- 적끼리 0.75칸보다 가까워지면 주인공에게서 먼 쪽이 물러나 뒤에 섭니다(모든 시점에서 같음). 벽이나 바닥 끝 너머로는 밀리지 않고, 공격 중이거나 맞아서 멈춘 적은 제자리에 있습니다.
- 살아 있는 적은 그룹 `workbench_enemy`에 있고, 체력이 0이 되면 바로 그룹에서 빠지고 공격과 판정을 멈춥니다. 쓰러지는 그림이 있으면 끝까지 보여 준 뒤, 없으면 곧바로 잠깐 흐려지다 사라집니다(`queue_free`). 적 머리 위에 작은 체력 막대가 보입니다.
- 적에게 걷기·맞음·쓰러짐 그림이 하나라도 있으면 주인공처럼 `character_motion.gd`가 그림을 고릅니다(아래 「캐릭터 동작을 게임 상태에 잇기」의 이름). 옆모습 적은 「걷기」를 먼저 쓰고, 없을 때 「뛰기」를 씁니다. 맞는 그림이 있으면 번쩍이지 않습니다. 셋 다 없는 적은 놓은 그림 그대로 움직이고, 맞으면 번쩍입니다.
- 공격하는 동안은 캐릭터 폴더의 `<동작 이름>.png` 시트로 그림을 바꿔 무기 끝 이펙트가 그 컷을 따라가게 하고, 공격이 끝나면 놓은 그림으로 돌아갑니다.

## 캐릭터별 게임 설정

앱이 게임 폴더에 쓰는 `workbench-characters.json`을 `character_settings.gd`가 읽습니다. 방을 열 때 한 번 읽고 모든 시점에서 씁니다. 값은 모두 선택이고, 없거나 잘못된 값은 기본 수치로 움직입니다.

- 체력(`hp`), 걷는 빠르기(`speed`), 알아채는 거리(`sight`): 방의 `map.json`에서 놓은 적에 `override`가 있으면 그 값을 먼저 씁니다. 빠르기를 정한 적은 돌아다닐 때 그 60%로 걷습니다.
- 상태마다 쓸 동작(`motions`): `idle`, `move`, `jump`, `land`, `hit`, `defeat`. 그 동작이 캐릭터에 없으면 게임 설정의 이름, 기본 이름 순서로 찾습니다.
- 키마다 스킬(`keys`): 적힌 키만 씁니다. 빈 목록이면 누르는 공격이 없습니다. 재사용 대기는 스킬마다 따로 세고, 몸은 한 번에 한 스킬만 합니다. 지워졌거나 다른 캐릭터의 스킬이면 그 키만 비웁니다.
- 누르지 않아도 나가는 스킬(`auto`): 재사용 대기가 끝날 때마다 보는 쪽으로 나갑니다. 키로 쓰는 스킬과 나란히 돌고, 그림은 키로 쓴 스킬을 먼저 보여 줍니다. 쓰러지거나 맞아서 멈춘 동안은 쉽니다.
- 거리별 공격(`attacks`)과 보스 단계(`phases`): 지금 거리에 닿는 첫 공격을 씁니다. 닿는 것이 없으면 걸어서 다가갑니다. 남은 체력이 단계의 경계 이하가 되면 그 단계의 목록으로 바뀝니다. 날리는 공격은 벽에 막혀 있으면 쏘지 않고 다가갑니다. 빈 목록이면 공격하지 않습니다.
- 나는 적(`fly`): 옆에서 보는 방에서 놓은 높이를 지키며 좌우로 돌아다닙니다. 주인공을 알아채면 곧장 날아와 같은 높이에서 공격하고, 놓치면 놓은 자리로 돌아갑니다. 벽과 천장에 막히고, 쓰러지면 바닥으로 떨어집니다. 다른 시점에서는 걷는 적과 같습니다.
- 닿으면 다치는 적(`touch`): 옆에서 보는 방에서 이 적의 맞는 범위가 주인공의 맞는 범위와 겹치면 체력이 1 줄어듭니다. 맞은 뒤 1초 동안은 다시 다치지 않습니다. 공격 스킬이 없으면 주인공을 쫓지 않고 하던 대로 오갑니다. 스킬의 `combat.safe` 구간에는 다치지 않습니다. 다른 시점에서는 쓰지 않습니다.
- 탑뷰·쿼터뷰·옆뷰에서 적과 보스의 뱀 이동은 `trail.enabled`로 켭니다. 적이 지나온 길을 몸통과 꼬리가 따라갑니다. `count`는 머리와 꼬리를 뺀 몸통 수(3~15)이고, 생략하면 에셋의 값을 씁니다. 탑뷰에서 급하게 돌아서다 멈추면 머리가 최대 0.25초 동안 마저 돕니다.
- 뱀은 머리만 맞습니다. `trail.box`는 원본 머리 그림의 중심을 기준으로 한 픽셀 좌표 `[왼쪽, 위, 오른쪽, 아래]`입니다. 생략하면 투명 여백까지 포함한 머리 그림 전체가 범위입니다. 몸통과 꼬리는 맞지 않습니다.
- 다리가 2, 4, 6, 8개인 적은 `kind: "walk"`가 든 에셋을 설치하고 `trail.enabled`를 켭니다. `trail.stride`는 원본 그림 기준 한 걸음의 보폭(1~256px)입니다. 생략하면 에셋의 값을 씁니다. 다리를 두 무리로 나눠 번갈아 내딛고 벽을 피해 디딜 곳을 찾습니다. 발을 옮기는 동안에도 발끝이 벽 모서리를 가로지르지 않도록 위치를 조정합니다. `trail.walkBox`는 몸통 중심을 기준으로 합니다. 뱀과 보행을 서로 바꿔도 각 방식에서 맞춘 범위는 따로 보존됩니다.
- 다리가 6개나 8개면 같은 무리 안에서도 발을 조금씩 다른 시점에 내딛습니다. 탑뷰용 다리를 옆뷰에서 쓰면 방향을 바꿀 때 발이 덜 밀리도록 같은 무리의 발이 함께 움직입니다. 탑뷰에서는 몸이 좌우로 움직이고, 쿼터뷰와 옆뷰에서는 걸음에 맞춰 몸이 오르내립니다. 이 움직임은 그림에만 적용됩니다. 이동 경로와 피격 범위는 그대로입니다.
- 쿼터뷰와 옆뷰는 `map.gd`의 `TRAIL_VIEWS_API`가 1 이상인 애드온이 필요합니다. 쿼터뷰에서는 바닥의 이동 거리를 기준으로 보폭을 계산하고, 피격 범위도 바닥에서 계산합니다. 옆뷰에서는 발밑에서 머리나 몸통 중심까지의 높이만큼 범위를 올리고 왼쪽을 보면 좌우로 뒤집습니다.
- 두 방식 모두 일반 동작 그림과 동작별 피격 범위를 쓰지 않습니다. 피격 범위와 그림자는 회전하지 않습니다. 무기와 붙인 손은 머리나 몸통을 따라 돕니다. 손이 따로 공격하러 나갈 때는 바로 섭니다. 높은 벽에 가려지면 머리나 몸통의 위치가 비쳐 보입니다.
- 발밑 그림자(`shadow`): 켠 캐릭터의 그림 뒤에 납작한 그림자를 그립니다(`character_shadow.gd`). 크기는 처음 그림에서 발 쪽 4분의 1에 칠해진 너비를 따릅니다. 옆에서 보는 방에서는 뛰거나 날아도 바로 아래 바닥에 남습니다.
- 스킬의 `combat.safe`와 `combat.guard`: 동작의 그 구간 동안 시전한 쪽이 상대의 모든 공격에 맞지 않거나(`safe`), 보고 있는 앞에서 온 공격을 막습니다(`guard`). 주인공과 적 모두 같고, 동작이 끝나면 함께 끝납니다.
- 옆에서 보는 방에서 돌진하거나 밀리다가 벽에 닿으면 벽 앞에서 멈춥니다.
- 위에서 보는 방과 쿼터뷰 방에서 주인공이 방 위쪽 끝에 서면, 머리가 잘리지 않을 만큼만 카메라가 위로 올라갑니다. 설정이 없는 게임도 같습니다.
- Z를 눌러 열쇠 문이나 스위치 문이 열리면, 그 누름에는 스킬을 쓰지 않습니다. 설정이 없는 게임도 같습니다.

직접 짠 게임에서는 `CharacterSettings.read_file()`로 같은 값을 읽고, `CharacterMotion.setup`에 `{"motions": 설정.motions}`를 넘깁니다.

## 위에서 보는 방과 쿼터뷰 방 「해 보기」의 싸움

위에서 보는 방과 쿼터뷰 방은 `top_fight.gd`로 싸움을 붙입니다(W62b). 이 파일도 방 장면 폴더에 복사되고, 스킬 고르기·체력·쓰러뜨림·체력 막대·공격 그림은 옆모습과 같습니다(`side_fight.gd`를 이어받음). 다른 점은 움직임과 조준입니다.

- **주인공**: 화살표로 걷던 쪽을 바라보고, Z를 누르면 그쪽(대각선 포함)으로 스킬을 씁니다. 방향별 그림이 있으면 걷던 방향의 그림을 고릅니다. 안내 줄 첫 줄에 「Z 공격」이 붙습니다(높이가 있는 방에서도 첫 줄). 주인공에게 공격 스킬이 없는데 적이 있으면 그 자리에 「주인공에게 공격 스킬이 없어 적을 잡을 수 없습니다」가 붙습니다.
- **투사체**: 걸으면서 쏴도 쏘는 순간 주인공이 선 자리에서 시전 때 바라본 쪽으로 날아갑니다.
- **주인공 체력**: 적에게 맞으면 「해 보기의 주인공 체력과 다시 시작」 절의 하트가 줄고, 쓰러지면 방 처음에서 다시 시작합니다. 쓰러져 있는 동안 적은 공격하지 않고 제자리를 오갑니다.
- **적**: 중력 없이 자기 자리에서 앞뒤 2칸을 오갑니다(위에서 보는 방은 좌우, 쿼터뷰 방은 칸 줄을 따라 비스듬히). 주인공이 5칸 안에 오면 어느 방향이든 다가가 공격합니다. 다가가는 길은 `map.gd`의 `next_step`을 따르고, 막힌 칸 앞에서는 멈춥니다. 보스의 날리는 스킬은 12칸 안에서 씁니다.
- 거리(보는 거리, 오가는 거리)는 칸으로 셉니다. 쿼터뷰 방의 마름모 칸도 한 칸으로 셉니다. 공격이 닿는 거리는 판정과 같은 방 픽셀입니다.
- 판정은 `workbench_play.gd`의 `view: "top"`입니다. 맞는 상자와 때리는 상자는 바라보는 쪽으로 돕니다. 옆모습용 스킬은 때리는 상자가 발 위에 있어(키트의 「추 내려치기」는 y −40~−12) 그대로 돌리면 상대 옆으로 빗나가므로, `top_fight.gd`는 발 위에만 있는 상자를 바라보는 쪽 정면 가운데로 옮겨 씁니다(앞으로 닿는 거리는 그대로). 발밑 높이를 지나는 상자는 위에서 보는 게임용으로 보고 그대로 씁니다.
- 「적을 다 잡으면」 문은 모든 시점에서 적이 남아 있는 동안 닫혀 지나갈 수 없습니다(`map.gd`의 `set_exit_blocked`).

## 앱에 전투 장면 등록

앱이 고른 `.tscn`의 루트 스크립트에 다음 함수를 둡니다. 함수 안에서 배치와 검사에 쓸 캐릭터를 준비하고, 위에서 게임에 연결한 `bind_combat`과 같은 경로로 Workbench Play를 설정합니다. 반환하는 노드는 선택한 씬의 자식이어야 합니다.

```gdscript
func workbench_combat_case(case: Dictionary, skill_path: String,
        attacker_asset: String, target_asset: String):
    # 이 게임의 전투 캐릭터와 지형을 case.scene에 맞춰 배치합니다.
    # 이 게임의 설정 함수로 잇고 Workbench Play 노드를 반환합니다.
    return set_up_battle_for_check(case, skill_path, attacker_asset, target_asset)
```

`case.scene`에는 공격자와 피격자의 위치, 조준점, 벽·프롭, 시작 HP와 방어 설정이 들어옵니다. `case.view`, `case.rules.floorY`, `case.rules.hurtbox`, `case.attackerFps`를 `configure`에 넘기고, `case.targetFps`는 피격자의 `motionFps`에, `case.reactions`는 `reactions`에 넘깁니다. 검사 중 앱이 입력과 시계를 담당하므로 장면의 일반 조작과 AI는 잠시 끕니다.

스킬 화면에서 **Godot에서 맞는지 검사 → 실행할 곳 → 내 게임의 전투 장면**을 고릅니다. 실행 애드온을 넣고 **이미 이은 장면 고르기**에서 이 장면을 선택합니다. 스킬 검사가 한 번 통과하면 앱에서 연결됨으로 표시합니다.

## 캐릭터 손에 무기 붙이기

`held.gd` 노드를 캐릭터에 붙이고, 따라갈 스프라이트와 등록된 캐릭터·무기 파일을 넘깁니다.

```gdscript
const Held = preload("res://addons/workbench_play/held.gd")

func equip_weapon(sprite: AnimatedSprite2D):
    var held := Held.new()
    add_child(held)
    held.motions = {"swing": "attack"}
    held.setup(sprite, "res://assets/characters/hero/asset.json",
        "res://assets/characters/pickaxe/item.json")
    return held
```

`AnimatedSprite2D`는 재생 중인 애니메이션과 프레임을 따라갑니다. `motions`는 게임 애니메이션 이름을 `asset.json`의 동작 이름에 연결합니다. 이름이 같으면 비워 둡니다. `Sprite2D`도 쓸 수 있습니다. 기본 동작은 `기준그림`이고, 시트의 `frame`으로 손 정보를 찾아갑니다. 다른 동작의 시트를 쓰면 `held.motions["기준그림"]`에 동작 이름을 넣습니다.

`held.set_item(item_path)`로 무기를 바꾸고 `held.set_item("")`으로 뺍니다. 시작할 때 들 무기는 게임 코드가 고릅니다. 손 정보가 비어 있는 프레임에서는 무기가 숨겨집니다. 내보낼 때 무기의 `item.json`과 그 옆의 자세 시트 PNG를 포함합니다.

스프라이트의 너비나 높이가 홀수면 `centered = false`로 두거나 왼쪽 위 모서리가 정수 픽셀 좌표에 오도록 배치하세요.

## 보는 방향에 맞춰 동작 재생

`directions.gd`의 `pick`에 읽어 둔 `asset.json`, 기준 동작 이름, 화면 좌표의 방향 벡터를 넘깁니다. 위에서 보는 게임은 상하좌우, 쿼터뷰 게임은 대각선 네 방향 중 가까운 쪽을 고릅니다. `SpriteFrames`에는 등록 이름으로 동작을 넣습니다.

```gdscript
const Directions = preload("res://addons/workbench_play/directions.gd")

func play_facing(asset: Dictionary, motion: String, facing: Vector2) -> void:
	var choice := Directions.pick(asset, motion, facing)
	$AnimatedSprite2D.flip_h = choice.flip
	$AnimatedSprite2D.play(choice.motion)
```

해당 방향 동작을 먼저 찾습니다. 없으면 `directions.flip`의 원본 방향, 탑뷰라면 동·서의 반대쪽 동작을 찾아 좌우로 뒤집습니다. 기준 동작까지 돌아가면 왼쪽을 향할 때 뒤집습니다. 같은 에셋·동작·방향의 누락 경고는 한 번만 냅니다. 방향 벡터가 0이면 기준 동작을 뒤집기 없이 씁니다.

`pick`은 선택한 동작의 `partRig.groundY` 또는 `directionGroundY`를 `groundY`로 돌려줍니다. 두 값이 있으면 리그 값을 쓰며, 뒤집어도 같은 값입니다. 동작 항목을 이미 읽었다면 `Directions.ground_y(entry)`로 같은 값을 얻을 수 있습니다. 두 값이 모두 없으면 `null`을 돌려줍니다. 발밑이 노드의 원점이고 `centered = false`인 스프라이트를 세울 때는 `offset.y = -float(choice.get("groundY", frame_height))`로 발 줄을 원점에 맞춥니다.

방 편집기와 Godot은 방에서 정한 발 기준점, 리그 바닥선, 방향 바닥선, 등록된 발 기준점 순으로 적용합니다. 옆모습 전투에서 공격·피격 상자의 선택 필드 `box.groundY`는 상자를 그릴 때 쓴 발 줄입니다. Godot은 이 줄과 현재 그림의 발 줄 차이만큼 상자를 옮깁니다. 필드가 없는 상자는 등록 당시 발 기준을 사용합니다.

## 캐릭터 동작을 게임 상태에 잇기

게임 설정 → 게임 → 자세히에서 걷기·쏘기·맞음·쓰러짐 동작 이름을 정합니다. 기본 이름은 「걷기」, 「쏘기」, 「맞음」, 「쓰러짐」입니다. 맞음과 쓰러짐을 기본 이름으로 두었는데 그 동작이 없으면 aixel의 기본 동작 이름인 「맞기」와 「쓰러지기」를 찾습니다. 방 「해 보기」는 세 시점 모두 주인공과 적에게 이 설정을 적용합니다. 동작은 방향 그림과 반전을 따릅니다. 멈추면 기준 그림으로 돌아가며, 옆모습 방은 「대기」와 「뛰기」도 재생합니다. 옆모습에서 뛰어오르면 「점프」를, 발판에서 걸어 떨어지면 「떨어지기」를, 바닥에 닿으면 「착지」를 한 번 보여 줍니다. 「점프」나 「떨어지기」가 없으면 「뛰기」를, 「착지」가 없으면 곧바로 서거나 걷는 그림을 씁니다. 공중에서 맞으면 맞는 그림이 먼저이고, 그사이 바닥에 닿아도 「착지」는 나오지 않습니다. 스킬이 고른 공격 그림이 있으면 그 그림을 먼저 씁니다.

직접 짠 게임에서는 필요한 캐릭터에 `CharacterMotion` 노드를 붙입니다. `Sprite2D`에 기준 그림을 표시하고 오프셋을 발밑에 맞춘 뒤 `setup`에 넘깁니다. 옆모습이면 `{"side": true}`, 기준 그림의 등록 이름이 다르면 `{"baseMotion": "idle"}` 옵션을 넘깁니다. 칸이 기준 그림보다 넓은 동작은 좌우로 똑같이 넓힌 것으로 보고, 늘어난 폭의 절반만큼 발 기준점을 옮겨 몸을 제자리에 그립니다.

```gdscript
const CharacterMotion = preload("res://addons/workbench_play/character_motion.gd")
var picture_motion := CharacterMotion.new()

func _ready() -> void:
	add_child(picture_motion)
	picture_motion.setup($Sprite2D, "res://assets/characters/hero/asset.json")

func show_movement(moved: Vector2) -> void:
	picture_motion.report_state("idle" if moved == Vector2.ZERO else "move", moved)

func show_shot(aim: Vector2) -> void:
	picture_motion.report_state("attack", aim)

func show_damage(defeated: bool) -> void:
	picture_motion.report_state("defeat" if defeated else "hit")
```

이동을 처리한 뒤 매 프레임 `idle`, `move` 또는 `jump`를 알립니다. 공격·피격·패배는 게임이 그 상태에 들어갈 때 한 번 알립니다. 방향을 생략하면 마지막으로 보던 방향을 씁니다. `hit`이나 `defeat`가 `false`를 돌려주면 게임이 기존 깜박임이나 흐려짐을 적용할 수 있습니다. 투사체 발사, 무적 시간, 쓰러짐 판단, 다음 화면은 게임 코드가 처리합니다.

스킬의 공격 그림과 컷을 따르려면 `attack_frame` 신호의 인수로 `report_state("attack", facing, motion, frame)`을 호출하고, 공격이 끝났을 때 `finish_attack()`을 호출합니다. 피격 중에도 이펙트가 공격 그림의 무기 끝을 따라가려면 `WorkbenchPlay.configure` 옵션에 `"attackPose": picture_motion.attack_pose`를 넘깁니다. 내보내기에는 게임 폴더의 `workbench-character-motions.json`과 캐릭터의 PNG·`asset.json`을 포함합니다.

### 걸은 거리와 떨어지는 속도로 컷 넘기기

동작의 `asset.json` 항목에 `strides`가 있으면 걷기와 뛰기의 컷을 시간이 아니라 걸은 거리로 넘깁니다(`stride.gd`). `strides`는 컷마다 몸이 나아가는 거리이고 단위는 그림의 px입니다. 게임이 그리는 배율을 곱해 셉니다. `strides`가 없는 동작은 전과 같이 `durations`로 넘깁니다.

- 스스로 걸어서 옮긴 거리만 셉니다. 맞아서 밀린 거리와 공중에서 간 거리는 넣지 않고, 적끼리 자리를 벌리며 걸은 거리는 넣습니다. 느려지면 컷도 간 거리만큼 느려집니다. 겨눈 채 뒷걸음질하면 컷이 거꾸로 넘어갑니다.
- 새로 출발하거나, 방향을 바꾸거나, 착지하면 첫 컷부터 시작합니다. 벽에 막혀 0.1초 동안 나아가지 못하면 서 있는 그림을 보여 줍니다.
- 주인공은 0.08초에 걸쳐 제 속도가 되고 0.06초에 걸쳐 멈춥니다. 반대로 돌 때는 먼저 멈춥니다. 공중에서는 바로 바뀝니다. 적은 가속하지 않습니다.
- 「점프」에 `grounded`가 있으면 뜬 컷(`false`)을 오르내리는 속도로 고릅니다. 「떨어지기」가 없으면 발판에서 떨어질 때도 이 「점프」를 가장 높은 컷부터 씁니다. 마지막 컷이 바닥에 닿는 컷이면 선 채로 내려왔을 때만 그 컷의 시간만큼 보여 줍니다. 「착지」 동작이 있으면 그 동작을 씁니다.

직접 짠 게임에서는 `report_state` 다음에 이번에 걸은 거리(앞으로 가면 양수, 방의 px)를 `walked(거리)`로 알립니다. 공중에서는 아래로 가는 속도와 뛰는 순간의 빠르기를 `in_air(속도, 빠르기)`로 알립니다. `strides`가 있는 캐릭터에 `walked`를 부르지 않으면 걷는 동안 서 있는 그림이 나옵니다.

동작의 `asset.json` 항목에 `sounds`가 있으면 그 컷에 들어설 때 소리가 한 번 납니다(`sound_box.gd`). 항목은 `{"cut": 0, "sound": "소리 ID", "volume": 60}`이고 `cut`은 0부터 셉니다. 벽에 막혀 제자리일 때는 나지 않습니다. `character_motion.gd`의 `setup` 옵션에 `"enemy": true`를 주면 화면 안에 있을 때만 나고, 적끼리는 0.1초에 하나만 납니다.

방의 `map.json`에 `music`(`{"sound": "소리 ID", "volume": 40}`)이 있으면 방에 들어갈 때 틀고, 다음 방의 음악이 같으면 이어서 틉니다. 다르면 0.5초 동안 바꿉니다(`room_music.gd`).

`ambience`는 빗소리나 기계 소리 같은 환경음입니다. 형식과 방을 옮길 때의 동작은 `music`과 같고, 음악과 따로 반복하므로 둘을 함께 틀 수 있습니다.

`pickupSound`(형식은 `music`과 같음)는 주인공이 방에서 무언가를 주울 때마다 한 번 납니다. 방에 놓은 아이템과 열쇠, 상자나 적이 남긴 것, 문 보상이 모두 해당합니다. 장식으로 놓은 아이템과 이미 주운 아이템, 바닥에 내려놓았다가 다시 드는 무기는 소리가 나지 않습니다. 같은 순간에 여러 개를 주우면 한 번만 납니다.

환경음이나 줍는 소리의 파일을 읽지 못하면 출력 창에 `소리 없음 · <소리 ID>`를 남기고 소리 없이 진행합니다.

## 맵 로더

`map.gd`의 `open(방 폴더, 옵션)`에 `map.json`이 있는 폴더를 넘깁니다. 모든 위치는 바닥 PNG의 왼쪽 위가 원점인 방 좌표입니다. 옵션 `collision_layer`는 Godot 레이어 번호(기본 1), `side_boundaries`는 옆모습 방의 좌우 벽을 켜는 값(기본 false)입니다. 1판에는 바닥과 통행 정보가 없으므로 경고를 남기고 `cell_at`과 `cell_center`를 제공합니다.

옛 맵의 `shadowPalette`와 `wallShades`, 벽 세트의 `shade.png`는 읽을 때 건너뜁니다. 벽 그림에 칠해진 면 색과 방 조명은 그대로 보입니다.

옆모습 방의 한쪽 통과 발판은 칸 전체가 기본 두께입니다. `platform_thickness`를 넘기면 칸 윗면부터 지정한 픽셀만큼 충돌을 만듭니다. `ledges()`는 발판으로 시작하는 구간에 같은 두께를 씁니다. 값은 1px부터 한 칸 높이까지의 범위로 맞춥니다. 불씨 광부의 기존 발판을 옮길 때는 `platform_thickness: 9`를 사용합니다.

방 편집에서 놓은 배경과 전경 그림(`map.json`의 `pictures`, 2판과 3판)은 로더가 그립니다. 뒤 그림(`back`)은 바닥과 벽 바로 뒤, 밖 바닥과 게임이 직접 그린 배경보다 앞에 놓입니다. 앞 그림(`front`)은 방의 모든 것보다 앞에 놓입니다. 같은 층 안에서는 `order`가 작은 그림이 뒤입니다. 그림에는 충돌, 그림자, 프롭 광원이 없고 카메라 범위(`camera_bounds`)도 넓히지 않습니다. 방 밝기는 받습니다. 뒤 그림의 `parallax`가 1보다 작으면 카메라를 따라 덜 움직입니다. 카메라 화면 왼쪽 위가 방 원점일 때 그림이 `at`에 있고, 화면에서는 카메라가 움직인 거리의 `parallax`배만큼 움직입니다. 쓸 수 없는 그림은 건너뛰고 `problems`에 이유를 남기며, 방은 그대로 엽니다. 앱은 게임에 깔린 `map.gd`의 `PICTURE_API`로 그림을 지원하는지 확인합니다.

방 밝기(`brightness`, 10–100%)와 빛을 내는 프롭(prop.json의 `light`)은 쿼터뷰 방과 옆모습 방에서 그립니다. 쿼터뷰 방의 빛은 바닥에 누운 납작한 타원이고, 옆모습 방의 빛은 원입니다.

통행 칸 `!`는 「위험」 칸입니다. `pass_at`은 걸을 수 있는 칸(`walk`)으로 돌려주고, `hazard_at(cell)`이 `true`입니다. 방 확인 장면은 주인공이 닿으면 처음 자리로 돌려보냅니다. 옆모습 방에서 통행이 「막힘」인 소품은 그림이 차지하는 칸 위로 올라간 줄(소품의 「위쪽 여유」)까지 막습니다. 그림 높이는 방에서 정한 「배치 배율」을 곱해 셉니다. 출구 칸은 그대로 둡니다.

소품의 `facing`이 `left`이면(방 편집기의 「보는 쪽: 왼쪽」) 로더가 x 배율을 음수로 두어 기준점을 축으로 좌우를 뒤집습니다. 레이어와 빛도 함께 뒤집힙니다.

새 aixel 캐릭터 묶음은 발밑 그림자를 굽지 않습니다. 옛 캐릭터의 `asset.json`에 있는 `bakedShadow: true`는 그림에 발밑 그림자가 이미 들어 있다는 뜻입니다. Workbench는 가져올 때 이 표식으로 그림자가 있는 그림과 없는 그림이 섞이지 않게 합니다. 그림자를 굽지 않은 묶음을 받으면 그림과 발 줄을 교체하고 표식을 지웁니다.

`add_actor`는 옛 게임이 넘기던 네 번째 인수를 계속 받습니다. 방 그림자를 그리지 않으므로 이 인수는 효과가 없습니다.

`add_actor(노드, order)`로 발밑이 원점인 인물을 방에 넣습니다. `spot(tag)`는 첫 자리, `spots(tag)`는 모든 자리를 배치 순서로 읽습니다. `pass_at(cell)`은 방 밖에서 `block`을 돌려줍니다. 옆모습의 `ledges()`와 `ledge_at(발밑)`은 구간의 윗면 왼쪽 끝과 너비가 담긴 `Rect2`를 돌려줍니다.

쿼터뷰 방에서는 `add_actor`로 넣은 인물이 벽에 가려지면 가려진 부분을 옅은 하늘색 실루엣으로 그 벽 위에 겹쳐 그립니다. 인물보다 앞에 그려진 벽 조각의 불투명 픽셀 위에만 그리므로 프롭, 문틀, 다른 인물 뒤에서는 생기지 않고, 빛이나 인물 색과 관계없습니다. 인물이 `Sprite2D`나 `AnimatedSprite2D`이거나 그런 자식 노드(코드로 나중에 붙인 것 포함)를 가질 때 그 그림, 프레임, 뒤집기를 매 프레임 따라갑니다. 인물은 `set_meta("workbench_silhouette", false)`로 빼고, 방 전체는 옵션 `silhouettes: false`로 끕니다.

쿼터뷰 방은 방 밖에도 바닥을 이어 그립니다. 방의 바탕 지형(칸 수가 가장 많은 걷는 지형) 칸 가운데 여덟 이웃도 같은 지형인 칸을 골라, 같은 2:1 격자로 바닥 그림과 화면 한 장만큼 더 깝니다. 밝기는 방 가장자리에서 58%로 시작해 멀어질수록 줄고(0.08 + 0.5·e^(−d/3)을 0–10칸 표로 적어 보간), 10칸 밖은 약 10%입니다. 그런 칸이 없거나 칸 너비가 4의 배수가 아니면 예전처럼 바닥 그림 전체를 42% 밝기로 둘레 여덟 방향에 붙입니다. 앱은 `OUTSIDE_API`로 이 규칙을 지원하는지 확인합니다. 옵션 `outside_floor_copies: true`(확인 장면은 `room_preview.gd`의 같은 이름 내보내기 값)는 새 규칙을 쓸 수 있는 방에서도 예전 사본 8장을 그립니다. 카메라 범위(`camera_bounds`)는 아래로 한 칸 크기의 0.75배(32px 칸이면 24px) 늘어 앞쪽 낮은 벽 밖 바닥이 조금 보입니다. 옵션 `outside_floor: false`로 끕니다.

쿼터뷰 방의 `map.json`에 `brightness`(10–100, %)가 있으면 로더가 그 밝기의 `CanvasModulate`를 방에 둡니다. 없거나 100이면 두지 않습니다. 소품의 `prop.json`에 `light`(`color`, `radius`, 그림 안의 `at`)가 있으면 그 소품마다(출구 문틀이면 지금 보이는 문틀만, 문을 여닫을 때 바꿈) `PointLight2D`를 만들어 바닥, 벽, 인물을 위아래로 납작한 타원(세로 0.6배)으로 밝힙니다. 앱의 방 편집 무대는 같은 식으로 계산합니다. 게임이 따로 `CanvasModulate`를 두면 로더의 것과 겹치므로 둘 중 하나만 씁니다.

`exit_at(발밑)`은 그 칸의 출구 ID를 돌려줍니다. 게임에서 문까지 거리를 재면 `exit_spot(id)`의 위치를 씁니다. 문이 열릴 때 `set_exit_open(id, true)`로 문틀을 바꿉니다. 출구 ID가 없으면 `exit_at`은 빈 문자열, `exit_spot`은 `Vector2.ZERO`입니다. 꼬리표가 없을 때 `spot`도 `Vector2.ZERO`입니다.

## 옆모습 방에서 주인공 움직이기

`side_body.gd`는 옆모습 방(`view`가 `side`)에서 캐릭터 하나를 키보드로 움직입니다. ← →로 걷고, 서 있을 때 Space나 ↑를 누르면 뜁니다. 「막힘」 칸은 옆, 위, 아래 어느 쪽으로도 지나가지 못하고, 뛰다가 머리를 부딪치면 그대로 떨어집니다. 「발판」 칸은 아래에서 뛰어 지나가고 위에 섭니다. 방 아래로 떨어지거나 「위험」 칸에 닿으면 처음 자리(출구로 들어왔으면 그 출구 앞)로 돌아옵니다. 방의 왼쪽과 오른쪽 밖은 벽, 위와 아래 밖은 빈 곳으로 칩니다.

```gdscript
const SideBody = preload("res://addons/workbench_play/side_body.gd")

func control_hero(room, hero: Sprite2D, asset_file: String) -> void:
	var body := SideBody.new()
	add_child(body)
	body.setup(room, hero, hero, asset_file)
```

`setup`에는 `map.gd`로 연 방, 발밑이 위치인 노드, 그 노드의 `Sprite2D`, `map.json`의 `actorAssets` 그림 경로를 넘깁니다. 그림은 걷는 쪽으로 뒤집습니다(옆모습 그림은 오른쪽을 본다고 봅니다). 그림이 시트에서 잘라 쓰는 `Sprite2D`(`region_enabled`)이고 그림 옆 `asset.json`에 칸 높이가 같고 너비가 같거나 좌우로 똑같이 넓힌 「대기」, 「뛰기」(없으면 「걷기」)가 있으면 서 있을 때와 움직일 때 그 동작을 재생합니다. 게임이 공격 같은 다른 동작을 재생하는 동안에는 `animate`를 `false`로 둡니다. `player_input`을 `false`로 두면 키를 읽지 않고, 게임이 `step(delta, 방향, 점프)`를 직접 부릅니다(`side_fight.gd`가 적을 이렇게 움직입니다).

조정 값은 `speed`(초당 픽셀), `jump_cells`(뛰는 높이, 칸), `rise_seconds`(꼭대기까지 걸리는 초), `box_cells`(부딪치는 상자의 너비와 높이, 칸)입니다. 상자 높이는 기본 0.9칸이라 방의 한 칸 높이 문으로 들어갑니다. 지금 상태는 `facing`(1 오른쪽, -1 왼쪽), `on_floor`, `velocity`로 읽습니다. 방 확인 장면(`room_preview.gd`)은 옆모습 방에서 이 노드로 주인공을 움직이고, 창을 채우는 정수 배율 카메라로 주인공을 따라가며, 방 밖은 보여 주지 않습니다.

## 방을 출구로 잇기

옆모습 방, 위에서 보는 방, 쿼터뷰 방 모두 방 편집기의 「출구」에서 「이어지는 방」과 「도착할 출구」를 고릅니다. 「이어지는 방」만 골라도 저장되고(`link`에 `exit`가 없음), 그 방에 나중에 출구를 놓으면 그 출구와 저절로 짝이 맞습니다. 도착할 출구가 없는 동안 해 보기에서는 「도착할 출구를 아직 고르지 않았습니다」라고 알려 줍니다. 고른 도착할 출구에 이음이 없으면 저장할 때 돌아오는 이음도 생깁니다. 기존 이음은 유지됩니다. 「열리는 때」를 「적을 다 잡으면」으로 고른 문은 Godot에서 `workbench_enemy` 그룹에 적이 남아 있는 동안 통과할 수 없습니다. 모든 시점에서 고를 수 있습니다. 이어진 방에 들어가면 도착한 출구에서 방 안쪽으로 한 칸 들어선 자리에 섭니다. 위험 칸에 닿으면 돌아가는 자리는 `map.gd`의 `safe_spot`이 고릅니다: 도착하거나 시작한 자리가 위험 칸이면 방의 시작 자리로, 그것도 위험 칸이면 가장 가까운 안전한 바닥으로 돌아갑니다. 게임에 깔린 전투 애드온에 `shot_test`가 없으면(옛 판) 옆모습 방의 탄은 예전처럼 벽을 지나갑니다.

잠긴 문 칸까지의 최단 거리가 발밑에서 반 칸 이내면, 줍기와 같은 칸 좌표(쿼터뷰도 마름모를 펼친 좌표)로 재서 출구 안내 줄에 「남은 적 N」·「열쇠 필요」·「스위치 필요」를 표시합니다. 마지막 적을 잡아 문이 열리면 「문이 열렸습니다」를 2초 표시합니다. 문 이름이 길면 줄을 바꾸고, 방 연결 오류는 문 안내 아래에 표시합니다. 주인공이 쓰러지면 문 안내를 지웁니다.

「스위치를 누르면」으로 고른 문은 「스위치」 칸에서 방에 놓은 소품 하나를 고릅니다. `map.json` 출구의 `switch`가 그 소품의 `order`(없으면 소품 목록 순서)입니다. 해 보기에서 주인공이 그 소품 앞에서 ↑나 Z를 누르면 `room_objects.gd`가 `room_links.gd`의 `open_exit(id)`로 문을 엽니다. 스위치를 아직 고르지 않았거나 고른 소품이 방에 없으면 문을 열어 두고 안내 줄에 적습니다. 해 보기 글은 편집기가 붙인 출구 이름(`exit_1`)을 「문」으로, 직접 지은 이름은 「「west」 문」처럼 씁니다(`room_links.gd`의 `door_name`).

두 방을 저장하고 각각 「게임에 넣기」를 누릅니다. Godot에서 `generated/rooms/<방>/published.tscn`을 게임 장면으로 사용할 수 있습니다. 내보낼 때는 이어진 방의 장면과 등록된 에셋을 포함합니다. 프롭 등에서 쓰는 JSON도 함께 넣으려면 내보내기 설정의 리소스 포함 필터에 `*.json`을 넣습니다.

화면 배율을 사용하는 방은 게임과 하트를 480×270 SubViewport에 그리고, 문과 조작 안내는 창 해상도로 그립니다. 방에 표시할 노드와 스크립트는 별도의 Godot 장면으로 만든 뒤 방 루트의 `Game Content` 속성에 지정합니다. 방을 열면 그 장면이 게임 SubViewport 안에서 시작합니다. 창 쪽 스크립트에서 마우스나 터치 위치를 게임 좌표로 바꿀 때는 방 루트의 `screen_to_game(window_position)`을 호출합니다. 이 함수는 창 여백, 정수 배율, 게임 카메라를 모두 반영합니다.

이미 만든 게임에서 「화면 배율 맞추기」를 누르면 생성된 방 장면과 기본 실행 코드인지 확인합니다. 방 장면에 더한 노드나 스크립트, 직접 고친 실행 코드가 있으면 앱에서 파일 경로와 적용을 막은 이유를 보여 줍니다. 쿼터뷰의 `Fixed`와 `Follow 1×`는 1배를 유지합니다. `Auto`는 방 경계가 2배로 기준 화면 안에 들어갈 때만 2배로 표시합니다. 탑뷰는 1배입니다.


## 「해 보기」에서 줍기

역할이 「아이템」(`item`)이나 「보물」(`treasure`)인 캐릭터와, 방 편집기의 「아이템」 칸에서 놓은 그림(`map.json`의 `items`, 그림 경로는 `itemAssets`)은 주인공 발밑 점이 놓인 점에서 반 칸 이내로 들어오면 사라집니다. 32px 타일에서는 같은 축의 이웃 칸 중심(32px)에서 두 중심 사이의 중간점(16px)까지 다가가야 합니다. 쿼터뷰는 화면에 투영하기 전의 칸 좌표로 재고, 옆뷰는 높이 차도 거리에 넣습니다. 그림 크기와 투명 여백은 거리에 영향을 주지 않습니다. 열쇠에도 같은 규칙을 쓰고, 안내 줄 아래에 「주운 것 1/3」처럼 셉니다. 이 일은 `room_objects.gd`가 맡고, 이 파일도 방 장면 폴더에 복사됩니다.

아이템 그림 옆의 `item.json`에 `animation`이 있으면 바닥에 놓인 동안 컷을 재생합니다. 예: `{"sheet": "torch.animation.png", "frameCount": 3, "durations": [100, 150, 100], "loop": true}`. 시트는 아이콘과 같은 크기의 칸을 가로 한 줄에 넣은 PNG이고, `durations`는 컷마다의 ms입니다. `loop`가 `false`이면 마지막 컷에 멈춥니다. 상자나 적에게서 나온 아이템, 내려놓은 무기, 문 위의 보상 그림도 같습니다. 값이나 시트가 맞지 않으면 경고를 남기고 아이콘을 보입니다. 게임을 내보낼 때 아이템의 `item.json`과 움직임 시트 PNG를 포함합니다.

`items[]` 항목에 `"pickup": false`가 있으면 장식입니다. 주인공이 지나가도 남고 「주운 것」 수에 들어가지 않습니다. `"still": true`이면 컷을 재생하지 않고 아이콘을 보입니다. 두 값은 따로 정하며, 없으면 줍고 움직입니다.

## 「해 보기」의 무기와 탄약

아이템 화면에서 스킬을 무기에 끌어 놓으면 앱이 게임 폴더의 `workbench-weapons.json`에 씁니다. 방을 열 때 `weapons.gd`가 읽습니다. 파일이 없거나 여기에 이름이 없는 아이템은 지금처럼 주워서 세기만 합니다.

```json
{ "version": 1, "weapons": { "pistol": { "skill": "shoot", "magazine": 6, "reserve": 24, "reloadMs": 900 }, "sword": { "skill": "slash" } } }
```

`skill`은 그 무기를 든 주인공이 Z로 쓰는 스킬입니다. 스킬이 없거나 다른 캐릭터의 것이면 Z는 캐릭터의 원래 공격입니다. `magazine`이 없으면 탄을 세지 않고, `reserve`가 없으면 예비탄이 끝없습니다. 탄창이 비면 저절로 장전하고 R로 미리 장전합니다.

빈손이면 닿기만 해도 듭니다. 이미 무기를 들었으면 멈춰 서서 ↑를 눌러 바꿉니다. 위에서 본 방에서는 ↑가 걷기이기도 해서 0.25초 안에 떼어야 바꿉니다. 앞의 무기는 남은 탄과 함께 그 자리에 놓이고 방을 나가면 사라집니다. 같은 무기에 닿으면 예비탄이 늘어납니다. 스위치, 상자, 열쇠로 여는 문은 무기보다 먼저 ↑를 받고, 말하는 인물은 Z로 말을 겁니다.

지금 든 무기와 남은 탄은 한 판 동안 문을 지나도 이어지며, 시작할 때 드는 무기(`workbench-characters.json`의 `weapon`)를 바꾸지 않습니다. 쓰러져 모닥불에서 다시 시작하면 든 무기는 그대로이고 탄이 다시 찹니다.

## 「해 보기」의 주인공 체력과 다시 시작

주인공이 있는 방이면 시점과 상관없이 `room_preview.gd`가 `player_life.gd` 노드(`life`)를 하나 만듭니다. 화면 오른쪽 위에 체력 하트가 보입니다(정하지 않으면 5칸, 12칸이 넘으면 하트 하나와 숫자). 하트와 안내 글은 `project.godot`의 화면 크기에 480×270이 가로세로로 몇 번 들어가는지에 맞춰 커집니다(1920×1080이면 4배). 창만 키운 것은 세지 않습니다. 맞으면 하트가 줄고 1초 동안은 다시 맞아도 줄지 않습니다. 맞는 그림이 없으면 주인공이 깜빡입니다. 0이 되면 쓰러집니다. 쓰러지는 그림이 있으면 한 번 재생하고 마지막 컷에 멈추며, 없으면 흐려진 채 멈춥니다. 예전 방에서 쓰던 `die`, `death`도 기본 쓰러짐 이름을 쓸 때 찾습니다. 안내 줄에 「쓰러졌습니다 · R 키를 누르거나 잠시 기다리면 방 처음에서 다시 시작합니다」가 나오고, R을 누르거나 2.5초가 지나면 방 장면을 새로 열어 방에 처음 들어온 때로 돌아갑니다. 시작 방이면 처음 자리에, 출구로 들어왔으면 그 출구에 서고, 적·체력·주운 것·스위치·문도 처음 상태입니다. 쓰러지지 않고 문을 지나 다른 방으로 가면 남은 체력이 이어집니다(`workbench_room_arrival`의 `run.hp`, 도착한 방의 최대 체력까지). 수치는 `player_life.gd` 맨 위에 모여 있습니다.

앱이 켠 게임(실행 인자 `-- --workbench-live`)에는 `live_game.gd`가 「이 방 처음부터」 단추와 F5를 둡니다. 누르면 `skill.json`, `asset.json`, `item.json`과 `workbench-skills.json`, `workbench-characters.json`, `workbench-weapons.json`, `workbench-statuses.json`을 다시 읽고, 이 방에 들어온 순간의 체력, 무기, 열쇠로 방을 새로 엽니다. 하나라도 읽지 못하면 까닭을 보이고 모두 앞의 값으로 엽니다. 누르기 전에는 문을 지나거나 쓰러져도 새 값을 읽지 않습니다. 그림은 게임을 다시 켜야 바뀝니다. 입력 맵에 F5를 쓰는 게임에서는 단추만 있습니다. 지금 쓰는 값은 `.workbench/live.json`에 적습니다. 다르게 켠 게임과 내보낸 게임에는 단추도 키도 이 파일도 없습니다.

게임의 끝은 `map.json`이 정합니다. 출구에 `"end": true`가 있으면 그 문으로 나갈 때, 적이나 보스의 `actors[]` 항목에 `"end": true`가 있으면 그 적이 쓰러지는 동작을 마친 뒤 `room_end.gd` 노드(`ending`)가 끝 화면을 띄웁니다. 갈 방이 정해진 문의 `end`는 쓰지 않습니다. 끝 화면의 「처음부터 다시」는 게임이 시작된 방을 처음 상태로 엽니다. 큰 글은 `workbench-screen.json`의 `"end": {"text": "…"}`(40자까지)이고, 없으면 「끝까지 왔습니다」입니다.

`workbench-screen.json`의 `ui`와 `font`는 게임 화면을 그린 그림과 도트 글꼴로 바꿉니다. 둘 다 없으면 화면은 예전 모습 그대로입니다. `ui`는 자리마다 쓸 그림을 적습니다. 예를 들어 `"ui": {"health": {"set": "basic", "part": "bar"}}`는 `assets/ui/basic/asset.json`의 막대로 체력을 그립니다. 자리는 `health`, `boss`(막대), `minimap`, `end`(창이나 대화 상자), `talk`(대화 상자나 창), `again`(단추)입니다. `font`는 `{"id": "neodgm", "sizes": {"damage": 2}}`처럼 `assets/fonts/<id>/font.json`의 글꼴과, 글자 종류(`text`, `damage`, `talk`, `end`)마다 처음 크기의 몇 배로 쓸지(1–4)를 적습니다. 배수를 적지 않으면 예전 글자 크기에 가까운 정수 배를 씁니다. 도트 글꼴을 쓰면 대사는 띄어쓰기에서만 줄을 바꿉니다. 그리는 코드는 `ui_look.gd`입니다. 게임을 내보내도 글꼴 조건 글이 남도록 `font.json`에도 조건 글 전문을 넣습니다.

방에 목표를 두면 문이나 적 없이도 게임이 끝납니다. 예: `"goal": {"item": "gear", "count": 3, "area": [23, 12, 6, 2], "prop": 7, "sound": "tick"}`. 주인공이 이번 판에 `item`을 `count`개 이상 줍고 발이 `area`(칸 단위 왼쪽, 위, 너비, 높이) 안에 있으면 `room_end.gd`가 성공으로 봅니다. 옆에서 보는 방에서 바닥에 선 주인공의 발은 바닥 칸이 아니라 바로 위 칸에 있습니다. 열쇠로 놓은 아이템은 세지 않습니다. 안내 줄 아래에 「태엽 1/3」이 나오고, 모자란 채로 범위에 들어가면 「태엽 2개가 더 필요합니다」가 나옵니다. 이름은 아이템 폴더의 `asset.json`에 있는 `displayName`입니다.

성공하면 게임을 멈추고 `prop`의 동작과 `sound`를 함께 한 번 재생한 뒤, 둘 다 끝나면 끝 화면을 띄웁니다. 둘 다 없어도 됩니다. `prop`은 스위치처럼 소품의 `order`(없으면 소품 목록 순서)입니다. 동작은 `prop.json`의 `animation`이며 형식은 아이템과 같고 `loop`는 `false`여야 합니다. 시트의 한 칸은 소품 그림과 크기가 같습니다. 소품은 평소에 정지 그림으로 있습니다. 레이어로 그린 소품은 쓸 수 없습니다. 반복으로 등록한 소리도 한 번만 재생합니다. 동작이나 소리를 읽지 못하면 방을 열 때 안내 줄에 적고 그것을 빼고 진행합니다.

`goal`에 `collectedSound`(`{"sound": "소리 ID", "volume": 60}`)를 두면 목표 개수를 처음 채우는 순간 `pickupSound` 대신 이 소리가 납니다. 없거나 읽지 못하면 `pickupSound`가 납니다. 개수를 채운 자리에서 바로 성공하고 `goal.sound`가 있으면 성공 소리만 나며, 성공할 때 아직 나고 있던 줍는 소리는 끊습니다.

끝 화면을 직접 만들려면 방 장면의 `ending.ended` 신호를 받아 `ending.screen.hide()`로 기본 화면을 감추고, 다시 시작할 때 `ending.start_over()`를 부릅니다. 이때 게임이 멈춰 있으므로 직접 만든 화면의 `process_mode`는 `PROCESS_MODE_ALWAYS`로 둡니다.

싸움이 주인공을 맞히면 그 피해를 넘깁니다. 위에서 보는 방이나 쿼터뷰 방의 싸움도 같은 방법으로 잇습니다.

```gdscript
# host는 room_preview.gd. 주인공을 맞힌 workbench_play.gd의 hit_received에서:
func _on_player_hit(_target: Node2D, event: Dictionary) -> void:
    var life = host.get("life")
    if life != null and life.hit(int(event.get("damage", 0))):
        pass # 이번 맞음으로 체력이 줄었을 때만 true: 번쩍임 같은 연출을 여기서
```

- `hit(damage) -> bool`: 맞음 하나. 쓰러진 뒤나 맞은 직후 1초 동안은 `false`이고 체력이 그대로입니다. `damage`는 `hpBefore − hpAfter`(`event.damage`)입니다. 주인공의 판정용 체력은 크게 두고(`side_fight.gd`의 `PLAYER_HP`), 실제 체력은 이 노드가 셉니다.
- `fell` 신호: 체력이 0이 되는 순간 한 번 옵니다. `down`은 쓰러진 동안 `true`이며, 그동안 주인공 공격과 적의 공격을 멈춥니다(`side_fight.gd`). 위에서 보는 방의 걷기는 `room_preview.gd`가 멈춥니다.
- `hp`, `max_hp`로 지금 체력을 읽습니다.
