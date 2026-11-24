# 전투 도구 데이터 계약

[개선 계획](plan.md)의 S1~S5, E1~E5, G1~G5, A1~A4에 적용한다. [Fable 분석](analysis-fable.md)과 [Astra 분석](analysis-astra.md)을 바탕으로 앱과 Godot가 같은 입력을 어떻게 읽고 검사할지 정한다. 아래의 v2 형식과 도구는 구현 계약이다. 물결 1에서 실행하는 필드는 마지막 절에 적었다.

## 1. 저장 형식과 옛 기록

스킬과 이펙트의 ID는 폴더명과 같고 기존 `PLAY_ID` 규칙을 따른다. 프레임은 파일에서 0부터 세며, 시간은 정수 ms, 좌표와 크기는 월드 픽셀을 쓴다. 사각형은 `{x,y,width,height}`이고 폭과 높이는 양수다. 등록 동작의 `durations`를 우선 쓰고, 없으면 기존 `round(1000 / fps)` 규칙으로 계산한다. 참조를 해석하거나 입력을 검증할 때는 정확한 필드 경로와 오류를 돌려준다.

### `assets/skills/<id>/skill.json`

| 필드 | v2 계약 |
|---|---|
| `version, id, name, description, character, motion` | `version: 2`. `character`와 `motion`은 실제 등록 캐릭터와 동작을 가리킨다. |
| `combat.delivery` | 필수. `{kind:"melee"}`, `{kind:"dash"}`, `{kind:"projectile",speed,radius,lifetimeMs,pierce,origin?,bodyEffect?}`, `{kind:"area",radius,lifetimeMs,origin?}` 중 하나. 속도는 px/s. `origin`은 선택한 동작 기준점 이름이며 기본은 발밑(투사체) 또는 시전 시 조준점(장판)이다. `bodyEffect`는 공격 물체를 따라가는 이펙트 ID다. |
| `combat`의 나머지 값 | 기존 `hitstopTarget, stunMs, recoveryMs, knockMs, knockEase, knockDirection, reaction, flashColor, flashStrength`를 유지한다. `dashDistance > 0`과 `dashMs > 0`는 `dash`에서 필수다. `melee`는 전진을 추가하지 않는다. |
| `activeStart, activeEnd, hitFrame` | 양 끝을 포함하는 발동 구간과 대표 프레임. `0 ≤ activeStart ≤ hitFrame ≤ activeEnd < frameCount`. `hitFrame`은 대표 그림과 옛 연출 시간 해석에 쓰인다. |
| `hitboxes` | `[{id, from, to, group, box}]`. `id`는 스킬 내 고유 ID, `group`은 양의 정수. `from..to`는 양 끝 포함이며 발동 구간 안에 둔다. 프레임 하나의 상자는 `from == to`. `melee/dash`는 하나 이상, `projectile/area`는 빈 배열을 쓴다. 후자의 판정은 공격 물체의 원으로 기록한다. |
| `anchors` | 선택. `{"ground":[{frame, x, y}]}`처럼 이름별 키프레임을 오름차순으로 둔다. 키가 없는 프레임은 직전 값을 쓰고 첫 키 전에는 기본 발밑 `(0,0)`으로 읽는다. `ground`는 두 앞발이 닿는 바닥점처럼 캐릭터 발밑과 떨어진 점을 찍을 때 쓴다. |
| `motionEvents` | 물결 3. `[{id,frame,anchor?,name?}]`. 고유 ID(예: `foot_down`)는 시전당 해당 프레임에 들어갈 때 한 번 발생한다. 기준점을 쓸 때는 `anchors`의 이름을 가리킨다. 선택 `name`: 화면에 보이는 이름(1–24자). 판정·Godot는 `id`만 쓴다. 없으면 미리 정한 이름표(예: `foot_down` → 발이 바닥에 닿음), 그것도 없으면 `id`로 보인다. |
| `hits` | 물결 3. 생략하면 상자의 그룹 번호와 공통 `damage`를 사용한다. 명시하면 `[{group,damage?,fromAgeMs?,toAgeMs?}]`이며 그룹 번호는 고유하다. `melee/dash`에서는 상자가 참조하는 그룹별 피해만 재정의한다. `projectile/area`는 공격 물체의 수명 안에서 양의 길이의 `[fromAgeMs,toAgeMs)` 구간을 정한다. 생략 시 그룹 1이 수명 전체에 켜진다. 반복 피해에는 별도 번호를 쓴다. |
| `damage, cooldownMs, staging, effects, sounds` | 기존 공통 피해, 재사용 제한, 연출 기본값과 참조를 유지한다. `effects` 및 `sounds`의 `start/frame/hit` 중 v2 `hit`은 실제 명중이다. `sounds`가 빠진 저장 요청은 직전 정의를 유지하며, `[]`는 명시 삭제다. |
| `feedbacks` | 물결 3. `[{id, trigger, delayMs, kind, ...params}]`. `trigger`는 `{kind:"motion",id}` 또는 `{kind:"cast"\|"hit"\|"block"\|"kill"\|"miss"}`. 조각은 `effect`(이펙트 ID·attach·오프셋·배율), `sound`(소리 ID·볼륨), `hitstop`(대상·시간), `shake`(크기·시간), `flash`(대상·색·시간)를 쓴다. 지연은 0 이상이다. 해당 사건·종류에 조각을 추가하면 같은 역할의 기본 연출을 대체한다. 방어·사망 연출을 추가해도 HP 처리는 접촉 판정에서 한 번만 한다. |

`parseSkill`은 원본 버전과 전투 자료를 구분해 읽는다. v1 `hitbox`는 `activeStart..activeEnd` 전체에서 켜지는 그룹 1 상자 하나로 읽는다. 명시된 v1 `melee`는 `dashDistance > 0`이면 `dash`로, 0이면 `melee`로 읽는다. 명시된 `projectile/area`는 옛 물체 설정을 읽는다. `intervalMs/maxHits`를 쓰는 v1 원거리 공격은 구버전 실행에서 대상별 실제 직전 접촉부터 간격을 센다. 이를 v2로 저장할 때는 제작자가 새 타격 구간을 명시해야 한다. 시간표에 고정된 구간으로 자동 변환하면 늦게 들어온 대상의 결과가 달라진다.

공격 방식이 빠진 v1은 해석 결과의 `delivery: null`로 표시한다. 목록·자료 조회와 옛 연출 재생은 가능하다. 기존 시도나 맵 기록을 당시 설정으로 다시 열 때는 저장된 경로의 규칙을 쓰고, 기록에 없던 v1 맵 기본 투사체는 호환 재생에서만 쓴다. 새 판정 검사와 v2 저장은 명시한 방식이 필요하다. 기존 파일은 읽기나 검사 과정에서 저장하지 않는다. 예전 `at:"hit",when:"always"`는 `playTiming`의 대표 프레임 연출로 보존하고, v2로 옮길 때 그 시점을 보존하려면 `at:"frame",frame:hitFrame`으로 명시한다. 실제 충돌로 옮길지는 별도로 정한다.

스킬 저장과 시도 묶음 검증은 이펙트 참조를 `effects`, `feedbacks`, `bodyEffect`에서 모두 모으고 소리 ID도 검증한다. 이펙트 참조 그래프는 닫혀 있어야 한다. 실험의 `AttemptInput/AttemptResult` 봉투 버전과 채택 기준을 유지한다. v1·v2 정의를 그 봉투에 함께 읽는다. 기존 `inputHashSource`는 불러온 객체에서 `inputHash`를 뺀 뒤 정해진 순서로 직렬화한다. 해시를 먼저 확인하고 중첩 정의를 해석한다.

### 캐릭터 `asset.json`과 게임 시점

- 캐릭터 매니페스트는 `version: 1`에 필드를 더한다. `motions.<name>.hurtboxes: [{id,from,to,box}]`를 해당 동작·프레임의 맞는 상자로 읽는다. 맞는 상자의 좌표 기준은 그 캐릭터의 발밑이다. 여러 상자가 겹치면 합집합으로 취급한다. 필드가 있으면 켜진 상자만 사용하므로 `[]`나 구간 공백에서 접촉이 없다.
- 필드가 빠졌으면 호환 기본값을 기록에 남긴다. 옆보기는 기존 장면의 `hurtbox`(기본 `{x:-12,y:-30,width:24,height:30}`), 위보기는 발밑 중심의 16×16 상자를 쓴다. 뒤의 값은 기존 대상 반경 8을 새 상자로 옮기는 기본값이다. 몸 이동용 충돌 크기는 별도다. 동작이 바뀌면 그 동작의 상자를 다시 고르고, 옛 장면의 미등록 피격 동작은 등록된 대기 동작으로 읽는다.
- `<game>/.workbench/settings.json`의 `view: "side" | "top"`을 전투 좌표 기준으로 쓴다. 누락 시 `side`가 기본이다. 에셋 제작의 `CameraView`(`side/top-down/quarter`)는 제작 설정으로 유지한다. 검사·기록은 실행에 쓴 `view`를 스냅샷에 담는다.

### `assets/effects/<id>/effect.json`

v2는 `{version:2,id,name,description,layers:[...]}`다. 각 층은 고유 `id`, 기존 `style/params` 또는 `style:"sheet"/sheet`, `trigger`, `delayMs`, `attach?`, `follow: "world" | "anchor"`, `order`, `offsetX/offsetY`, `scale`을 가진다. `trigger`는 기본 `inherit`(호출한 사건) 또는 같은 시전의 동작/전투 사건 선택자다. 재생 호출보다 앞선 사건은 소급 실행하지 않는다. 사건과 층 ID로 중복 발생을 막되 다른 실제 접촉은 각각 재생한다. `order < 0`은 캐릭터 뒤, 0 이상은 앞이며 동률은 선언 순서다. 재료를 인라인으로 두어 중첩 이펙트 참조 없이 기존 종류를 조합할 수 있다.

- `curves?: {size?,opacity?}`의 각 곡선은 `[{t,value}]` 세 점이다. 정규화한 나이 `t`는 0부터 1까지 증가하며 양 끝을 포함한다. 점 사이는 선형 보간한다. `size`는 층의 기본 배율에 곱할 0 이상의 값이고 `opacity`는 정규화한 최종 불투명도다. 곡선이 없는 속성은 종류별 기존 함수를 쓴다. 고리의 기존 반지름은 ease-out, 알파는 이차 감쇠다.
- `colorRamp?: [{t,color}]`의 `color`는 `#rrggbb` 또는 `{palette:"game"|"attacker"|"target",index}`다. `t`는 정렬하고 양 끝을 포함하며, sRGB 채널별 선형 보간 후 픽셀을 만든다. 참조한 팔레트·슬롯은 해석 시 검증한다. 색 띠가 없는 층은 기존 색 규칙을 사용한다.
- v1은 원래 `style/params/sheet`를 가진 단일 층으로 읽는다. 새로운 색·곡선·추적 동작을 추정하지 않는다. `ring-1`은 수명 260ms, 반지름 2→22px, 두께 2px, 세로 비율 40%, 색 `#e8c45a`인 같은 고리로 읽힌다.
- 물결 3의 굽기는 층별로 한다. 이펙트 폴더 안에 `baked/<sourceHash>/<layerId>.png`와 `<layerId>.tres`를 남긴다. `baked` 기록에 해시·렌더러 버전·시드·해석한 팔레트·해상도와 층별 상대경로·셀 크기·프레임 수·`durations`·`anchor`를 저장한다. 첫 셀은 0ms, 각 셀은 자기 지속 시간만큼 재생한다. 모든 셀은 같은 크기와 기준점을 사용한다. `SpriteFrames`에서 상대 duration은 `durationMs × fps / 1000`이다. 사건 발생과 따라가기, 그리기 순서는 실행 때 층 정의를 읽는다. 입력 해시가 같은 굽기는 재사용하고, 새 굽기는 생성물을 모두 쓴 뒤 기록을 교체한다. 원본 `sheet.png`와 기존 산출물의 손수정을 보존한다. 실제 이동 이력이나 상대 색이 필요한 잔상·파편은 필요한 입력 스냅샷이 있을 때만 굽는다. 없으면 해당 층과 이유를 반환한다.

### 스킬 폴더 `checks.json`

`{version:1,cases:[...]}`를 스킬 폴더에 둔다. 각 사례의 `id`, `name`, `view`, `targetAsset`, `scene`, `expect`가 필요하다. `scene`은 검사용 `ArenaScene`으로 공격자·조준점·대상 목록(좌표·HP·저항·방어)·지형과 입력·실행 시간(ms)을 담는다. 스킬 ID는 폴더로 결정한다. 시드와 배치 생성에 사용한 스킬·동작 해시는 선택 메타데이터다. 제안이 낡았는지 알리는 데 쓰며 이후 편집한 스킬을 같은 기대값으로 검사할 수 있다.

`expect`는 필요한 조건만 명시한다. `targets: {<id>:{hpAfter?,damageTaken?,hitCount?,blockCount?,endX?,endY?,unchangedPosition?}}`, `events: [{kind,targetId?,group?,frame?,motionId?,count}]`, `wall?: {targetId,edgeX?,edgeY?}`를 쓴다. 대상 키는 장면 안의 대상이어야 한다. 위치 조건에는 공통 오차 0.15px를 적용하고, HP 변화·횟수·프레임 번호는 정확히 비교한다. 최소 하나의 기대 조건을 저장한다. 기대값은 제작자 의도이며, 검사 실행은 이를 재계산해 덮어쓰지 않는다. 파일이 없으면 기본 배치를 제안하고 이번 실행에만 사용하며, 사용자가 저장하면 이후 실행에서는 저장한 배치를 사용한다.

### Gym 사건 기록

전투 검사와 일반 gym 실행은 같은 사건 구조를 공유한다. 일반 gym의 새 `RunResult`는 `version: 2`이며 `series.events`를 추가하고 `series.values/presses`를 유지한다. v1은 사건 빈 배열과 기록 지원 여부를 함께 읽는다. 필드가 채워진 일반 gym 결과는 애드온에 사건을 보낸 게임에서만 나온다.

| 필드 | 계약 |
|---|---|
| `seq, timeMs, frame, animFrame, kind` | `seq`는 실행 내 증가하는 순서. 전투 검사의 `timeMs`는 시뮬레이션 ms, `frame`은 null이다. 일반 gym의 `frame`은 0부터 세는 물리 프레임이며 `timeMs`는 물리 프레임 0부터의 경과 시간을 반올림해 기록한다(기본 60Hz). `animFrame`은 공격자의 동작 프레임이며 없으면 null이다. `kind`는 `cast/spawn/motion/hit/block/invincible/kill/miss/wall/ready/feedback`. |
| `castId, skillId, attackerId, attackId, group, targetId` | 시전 번호는 실행 내에서 증가하고 공격 물체 ID는 수명이 끝날 때까지 유지된다. 직접 공격도 시전의 공격 물체 ID를 갖는다. 그룹과 대상은 접촉이나 해당 사건으로 범위가 좁혀질 때만 채운다. 동작 사건은 `motionId`를 덧붙인다. 대상 없는 사건의 대상 필드는 null이다. |
| `view, attackShape, hurtShape, contact, anchors` | 판정에 쓴 월드 도형은 `{kind:"rect",corners}`(꼭짓점 4개)나 `{kind:"circle",x,y,radius}`. 접촉 사건에는 선택된 공격·피격 도형 ID도 둔다. `contact`는 좌표, `anchors`는 사건 때의 `attacker/target/ground/projectile`과 이름 붙인 점이다. 해당하지 않는 값은 null이다. |
| `hpBefore, hpAfter, damage` | 실제 변화량 `damage = hpBefore - hpAfter`. 방어에서 일부만 줄거나 무적으로 0이 되는 것을 표현한다. 접촉·사망에 관련된 사실을 함께 확인할 수 있도록 `kill`은 원인 사건의 `seq`를 참조하고 HP를 또 차감하지 않는다. |
| `feedback, replaces, causeSeq` | `feedback` 사건은 실행한 조각과 원인 사건 번호(`causeSeq`)를 기록한다. HP와 판정 도형은 null이다. 명중·방어 사건의 `replaces`는 명중·방어 또는 해당 접촉에서 일어난 사망 조각이 대체한 기본 연출 종류다. |

`godot/addons/gym/gym.gd`는 현재 `_end_frame`에서 `gym_actor.gym_state()`의 값을 모아 판정하고 `_finish_run`에서 v1을 쓴다. 등록 함수 `record_combat_event(event)`를 추가하면 같은 물리 프레임에서 값·입력·사건을 연결할 수 있다. 물결 1의 전투 검사에는 위 필드 중 판정과 재생에 필요한 값을 기록하고, 일반 gym의 연결은 G2/G5에서 한다.

## 2. 판정과 사례 구성

### 좌표와 접촉

공격 상자와 맞는 상자는 항상 캐릭터의 발밑 또는 공격 물체의 원점에 놓는다. 옆보기에서는 월드 y가 아래로 증가하고 기존 기본 바닥은 y=146이다. 오른쪽을 보면 `x`, 왼쪽을 보면 `-x-width`를 상자의 왼쪽 변으로 쓰며 y는 그대로 더한다. 옆보기 이동·조준은 가로축에 제한한다. 위보기에서는 로컬 x가 앞 방향, 로컬 y가 오른쪽 옆 방향이다. 고정한 단위 조준 벡터 `f=(fx,fy)`와 `r=(-fy,fx)`로 로컬 꼭짓점 `(x,y)`를 `origin + f*x + r*y`로 옮긴다. 명시한 v2 y는 좌우 위치다. 높이로 그렸던 v1 사각형을 위보기로 열 때만 좌우 폭을 유지하고 `y=-height/2`로 맞춘다. 이 보정은 해석 결과와 검사 입력에 남긴다. 방향이 없는 첫 시전은 `(1,0)`을 쓴다. 대상 상자는 각 대상의 방향으로 변환한다. 고정 검사 대상은 장면에 방향을 명시하며 생략 시 공격자 쪽을 본다. 이동하지 않는 대상의 방향은 실행 내내 고정한다.

옆보기는 AABB 교차, 위보기는 회전 사각형을 분리축으로 검사한다. 원과 사각형은 사각형에 가장 가까운 점의 거리를 쓴다. 경계만 맞닿으면 빗나간다. 사각형끼리의 접촉점은 교차 다각형의 중심, 원 접촉은 사각형 위의 최근접점(원 중심이 안이면 원 중심)이다. 도형과 기준점은 HP·밀림 적용 전 좌표로 기록한다. 벽·프롭은 몸 이동을 제한한다. 투사체는 이동을 최대 2px씩 나눠 지형부터 확인한 뒤 같은 위치에서 대상을 검사한다. 직접 공격·장판에 별도의 가림 규칙을 적용하려면 게임 어댑터에서 명시한다.

### 시간, 피해, 재사용

1. 앱과 Godot의 새 검사 경로는 정수 ms의 1ms 판정 순서를 공유한다. 기존 맵의 8ms는 샘플·재생 단위로 둔다. 입력은 기록 시각부터 다음 입력 전까지 유지하고, 프레임 경계는 누적 시간이 만든 `[start,end)`다. 마지막 8ms 샘플 사이에 일어난 사건도 시각을 보존한다. 새 맵 재생과 격리 Godot 검사가 같은 순서로 움직임, 시전, 프레임 진입, 활성 도형, 접촉, 상태 반영을 처리한다. 기존 여섯 공통 사례는 독립 Godot 물리 프로브에서 계속 돈다.
2. 시전 때 방향과 공격물 ID를 정한다. `dash`는 첫 발동 프레임부터 공격자 동작 시간 `dashMs` 동안 `dashDistance`만큼 전진을 시도한다. 장판·투사체는 첫 발동 프레임에 생성한다. 이때 원점과 발사 방향을 결정한 뒤 장판은 고정하고 투사체만 전진시킨다. 프레임별 상자는 자신의 `from..to`와 발동 구간에 모두 들어올 때만 켜진다. 같은 프레임이 정지로 늘어나도 진입 사건은 한 번이다. 물체 수명은 태어난 뒤 월드 시간으로 잰다.
3. 한 시전에서 `(castId,group,targetId)`마다 한 번만 접촉을 처리한다. 같은 그룹의 여러 상자에 겹치면 선언 순서상 첫 상자와 피격 상자가 근거가 된다. 시전 번호·그룹 번호·상자 선언 순서·대상 ID 순서로 처리하여 여러 대상과 여러 타의 결과를 고정한다. 방어·무적 접촉도 그룹을 소비하고, 비관통 투사체는 첫 접촉에서 사라진다. 무적은 피해·경직·밀림을 주지 않는다. 방어 피해는 기존 반올림 규칙을 쓰고 HP는 0 아래로 내려가지 않는다. 사망한 대상은 이후 접촉 및 행동에서 제외한다.
4. 공격자와 피격자의 동작 시간은 각자의 타격 정지 동안 멈춘다. 공격자는 시전부터 재사용 제한(`cooldownMs`, 월드 시간)이 지났고 자기 동작과 회복을 끝내야 다시 시전할 수 있다. 같은 대상의 정지가 겹치면 더 늦은 종료 시각까지 멈춘다. 회복도 공격자 시간으로 센다. 다음 시전 간격은 연속 입력 시험에서 두 `cast`의 시각 차이다. 입력 없이도 잴 수 있는 최초 허용 시각은 `ready` 사건으로 남긴다. 피격자 행동 가능 시각은 살아 있는 경우 자기 정지·경직이 모두 끝난 시점이다. 지원하지 않는 게임은 null을 반환한다. `miss`는 시전의 마지막 판정 기회/물체 수명 종료 뒤 `hit/block`이 없을 때 한 번 기록한다. 무적 접촉은 별도 사건으로 남는다.

거미 `skill-2`의 4번 그림은 `[340,400)`, 5번은 `[400,620)`다. 기존 파일의 상자는 두 그림에서 켜진다. 대표 프레임은 5번이다. 동작 910ms와 회복 180ms로 인해 정지 없는 경우의 최초 재시전은 1090ms다. 공격자에 90ms 정지가 한 번 모두 적용되면 1180ms다. 900ms는 저장된 재사용 제한으로 기록한다.

### 이펙트 위치

`attach:"attacker"`와 `"target"`은 사건 시 각자의 발밑, `"contact"`는 실제 접촉점이다. `"ground"`는 사건에 명시한 기준점, 동작의 `ground`, 접촉점, 공격자 발밑 순으로 고른다. 옆보기에서는 바닥 y로 내리고 위보기에서는 그 바닥 좌표를 그대로 쓴다. `projectile`은 새 물체에 붙는 몸통·꼬리의 원점이다. 접촉 없는 사건에서 `target/contact`를 요청하면 실행하지 않고 진단을 남긴다. 오프셋에도 위의 좌표 변환을 적용한다. 기존 `flip`은 그림을 뒤집는 옵션이며 판정과 기준점은 그대로다. 층의 `follow:"world"`는 사건 때 좌표를 고정하고 `"anchor"`는 같은 대상의 현재 좌표를 따른다. 추적 중 대상이 사라지면 마지막 좌표를 사용한다. `ArenaReplay`의 현재 일괄 `event.y - 12`는 이 기준점 계산으로 바꾼다. Godot에서 구운 이펙트를 실제로 그리는 일은 G5다.

거미 고리를 새로 저작할 때는 5번 그림의 `foot_down`에 `ground`로 붙인다. 그러면 빈 바닥에도 한 번 재생된다. 명중 효과는 적과 접촉했을 때 별도로 발생한다. 이 연결은 물결 3의 동작 사건을 사용한다. 기존 거미와 고리 파일은 호환 예제로 보존한다.

### 내 스킬 검사와 공통 검사

각 사용자 스킬 사례는 같은 스킬·등록 동작·맞는 상자·시점으로 실행한다. 기본 배치는 설정된 공격 방식과 도형에서 기하학적으로 만든다. 도형 바깥으로 1px 옮겼다는 기준은 대상의 기준점이 아니라 맞는 상자 바깥 변까지 적용한다. 돌진은 지형에 닿기 전의 발동 중 이동 경로를 포함한다. 투사체는 수명 안에서 도달 가능한 경로와 벽, 장판은 조준점 중심과 반경을 사용한다. 다른 프레임이나 물체가 그 대상도 맞힐 수 있는지 배치를 만들 때 확인한다. 배치가 불가능하면 사유와 함께 `not-applicable`로 반환한다. 검사를 배치 제안기에 맞추어 통과시키도록 기대값을 만들지 않는다.

| 사례 | 입력과 기본 기대값 |
|---|---|
| 앞발 안 | 첫 유효 타격 도형 안에 기사 한 명. 한 그룹의 상자 두 개가 겹쳐도 그 그룹 피해는 한 번이다. 여러 그룹이 도달하면 저장한 그룹별 기대 횟수와 실제 피해를 확인한다. |
| 끝 밖 | 유효한 모든 판정 범위에서 맞는 상자까지 1px 이상 떨어뜨린다. HP와 위치가 같고 접촉이 없다. |
| 벽 앞 | 직접 공격·돌진·장판은 사정거리 안의 대상 뒤에 벽을 둔다. 피해 후 밀리는 몸이 벽을 넘지 않는지 본다. 기본 밀림이 0이면 이 벽 검사는 적용 불가다. 투사체는 경로상 대상 앞에 벽을 두고 벽 소멸 및 대상 HP 유지를 기대한다. |
| 빈 바닥 | 대상을 0명으로 두고 한 번 시전한다. 네 기본 배치는 첫 시전만 받도록 공격 입력을 1ms 후 해제하고 마지막 판정 기회까지 실행한다. 접촉이 없고 `miss`가 한 번이다. 이후 동작 사건을 정의한 스킬은 `foot_down` 등 저장한 사건이 한 번 발생했는지도 검사한다. |

Godot의 실제 결과를 `expect`와 직접 비교한다. 앱 계산과 Godot 비교는 독립적인 두 번째 결과로 둔다. HP·순서·그룹·사건 시각은 일치해야 하고 좌표에만 0.15px 오차를 허용한다. 각 결과에 `scope: "skill" | "common"`, `caseId`, 실제 `skillId`, 시점, 기대·실제·일치 여부, 입력과 로그 경로를 남긴다. 실행 중 스킬·기대값·동작·장면 자료 해시가 바뀌면 결과를 오래된 입력으로 표시한다. 옛 맵의 투사체·장판 가공 사례 2개는 내부 일치 검사 자료로만 사용한다.

공통 여섯 건은 고정 `probe-dash`로 실행하며 아래 조건을 따로 평가한다. 기존 코드에서 이 시험 스킬의 연출 일부를 사용자 스킬에서 가져오는 부분은 고정 상수로 옮긴다.

| 공통 사례 | 조건 |
|---|---|
| 거리 안 | 피해 10을 한 번 적용한다. |
| 거리 밖 | 피해와 밀림이 없다. |
| 벽 앞 | 피격자의 몸이 벽 앞에서 멈춘다. |
| 경직 | 경직 중 행동할 수 없고 끝나면 다시 행동한다. |
| 사망 | HP 0 이후 사망 상태가 유지된다. |
| 프롭 | 피격자의 몸이 프롭의 충돌면을 넘지 않는다. |

## 3. MCP 계약

모든 입력은 `gameId`를 포함한다. 실패는 기존 MCP 결과 형식에 사유와 필드 오류를 담고, Godot가 성공적으로 실행된 뒤 기대값이 틀리면 결과 자체의 판정을 실패로 반환한다. 파일 경로는 게임 폴더 기준 상대경로다. 기존 앱 편집 중 저장 충돌 검사, 게임별 실행 잠금, 시도 결과의 한 번 쓰기와 채택 절차를 공유한다.

| 이름 · 물결 | 추가 입력 | 출력 및 쓰기 |
|---|---|---|
| `save_skill` · 1, 3 확장 | `skill` v2 전체. 버전을 생략하면 v2로 검증하고, ID를 생략하면 새 ID를 만든다. | `{id,path,version,sha256,created,warnings}`. 방식별 필드, 실제 동작·프레임 범위와 그룹·기준점·사건·이펙트·소리 참조를 확인한다. `combat`까지 전달하고 v2에 빠진 방식을 거부한다. 저장은 한 번이다. |
| `save_effect` · 2 | `effect` v2 전체 | `{id,path,version,sha256,created,warnings}`. 층, 곡선, 팔레트 슬롯, 기존 시트 경로를 검증한다. 기존 PNG 가져오기 경로를 계속 지원한다. |
| `save_attempt_result` · 1 호환부터 | 기존 `experimentId,attemptId,summary,changes,bundle` | 기존 결과 경로·상태. 중첩 스킬과 이펙트의 버전·`combat`·소리를 전달하고 검증한다. 실험 봉투와 입력 해시 계산 규칙을 유지한다. |
| `bake_effect` · 3 | `effectId,seed,sampleMs,paletteContext?` | `{effectId,sourceHash,layers,warnings}`. 층별 PNG·`SpriteFrames`·피벗·프레임 시간을 반환하고 기록한다. 굽기에 필요한 문맥이 빠진 층은 사유를 돌려준다. |
| `propose_skill_cases` · 4 | `skillId,targetAsset,view?,intent?` | `{skillId,skillSha256,checks,notApplicable}`. 기본 네 사례와 선택한 의도를 깨뜨릴 후보를 제안한다. `checks.json`은 쓰지 않는다. |
| `save_skill_checks` · 4 | `skillId,checks,baseSha256?` | `{path,sha256,caseIds}`. 전달한 배치·조건을 검증해 저장한다. `baseSha256` 불일치는 편집 충돌로 반환한다. |
| `run_skill_cases` · 4 | `skillId,caseIds?,scope?,checks?,targetAsset?` | `{runId,dir,passed,results}`. 명시한 사례/저장된 사례/기본 사례 순으로 사용한다. 기본 사례를 만들 때는 `targetAsset`이 필요하다. 기본 범위는 `skill`이며 `common` 또는 `both`를 고를 수 있다. `checks`를 넘기면 현재 실행에만 사용한다. 결과마다 기대·실제·앱/Godot 일치 여부를 포함한다. |
| `save_input` · 4 | `item,seed,presses,baseInput?`, 필요 시 기존 `scenePlacement`에 해당하는 `placement` | `{item,input,path,sha256,fingerprint}`. 입력은 기존 `[action,start,endExclusive]` 형식의 0 기준 물리 프레임이다. 장면에 등록된 액션·프레임 범위와 겹침을 검사하고 같은 액션에서 끝나는 입력을 먼저 해제한다. 가지는 원본 입력 이름·해시를 기록하고 새 이름으로 저장한다. 녹화에서 온 옛 입력은 기존 `savedFrom`으로 읽는다. |
| `run_gym` · 4 | `item,input?` | `{runId,item,input,seed,frames,verdict,judgeFrame,reason,series,resultPath,inputSha256,fingerprint}`. 저장한 입력 한 개 또는 입력 없는 장면을 headless로 실행한다. 기존 일반 gym 서비스와 애드온을 사용한다. |
| `capture_gym_frames` · 4 | `item,runId,frames` | `{runId,frames:[{frame,path,sha256}],missing}`. 시드·입력 해시·장면 지문을 고정한 Godot 재생에서 지정한 물리 프레임의 그리기 결과를 받는다. 캡처 기능이나 재현에 필요한 입력이 없으면 사유를 반환한다. 기존 `capture_attempt`는 앱 무대 캡처다. |

기존 전투 검사 IPC를 물결 1의 실행 진입점으로 쓴다. A3 MCP의 사례 제안·실행은 같은 검증기와 실행기를 호출한다. 망친 사본은 해당 실행의 임시 묶음으로만 비교한다. S3/S5는 `cast/ready/hit`과 피격자 상태에서 계산 열을 만들고, 거리 × HP 반복은 동일한 검사 입력으로 실행한다. A1 리그 제안과 A2 그림 검토 결과는 위 상자·기준점·사례의 초안으로 넘긴다.

## 4. 물결 1 구현 순서와 영향

| 순서 | 파일과 함수 | 확인할 결과 |
|---|---|---|
| 1. 파일 읽기와 저장 | `app/src/shared/playAssets.ts`의 `parseSkill, skillIssues, newSkill, playTiming, preserveSkillSounds, bundleOf`. `shared/combat.ts`의 `combatSettingsProblems`와 `shared/arena.ts`의 `deliveryProblems/deliveryOf`. `shared/experiments.ts`의 `parseBundle/checkResult`, `main/assets/playAssets.ts`의 `createSkill/saveSkill`, `shared/mcpSchemas.ts`의 `skillBody/skillInput/TOOL_ARGS/TOOL_TEXT`와 `main/mcp/ops.ts`의 `skillProblems/save_skill/save_attempt_result` 처리기, `shared/mcpCatalog.ts`의 도움말. `tools/gym/gym.py`의 `check_bundle`도 중첩 정의를 보존한다. | 옛 스킬과 실험 묶음은 읽히고 스킬 원본 해시가 같다. 새 스킬은 방식을 명시해야 저장된다. 시도 묶음에서 `combat`이 사라지지 않는다. |
| 2. 동작 상자와 시점 전달 | `app/src/shared/types.ts`의 `GameSettings/AssetManifest/MotionView`, `main/workbench.ts`의 `normalizeSettings/readSettings/writeSettings`, `main/assets/layout.ts`의 `readAssetLayout`, `main/assets/scan.ts`의 동작 스캔과 `getCharacter`. 검사 입력을 받는 `main/gym/ipc.ts`에서 실제 게임 설정을 실행 스냅샷에 연결한다. | 저장한 게임 시점과 캐릭터별 맞는 상자가 검사 입력에 담긴다. 필드 누락과 빈 상자의 의미가 구분된다. |
| 3. 시간·판정·기준점 | `app/src/shared/combat.ts`의 `frameAt/overlaps/worldBox/simulateCombat/combatSample` 및 결과 타입, `shared/arena.ts`의 `createArena/stepArena/simulateArena/arenaProblems`. `tools/gym/arena_runtime.gd`의 `reset/step/recorded_input/check_cases`에 같은 판정과 시간 규칙을 옮긴다. `app/src/renderer/gym/ArenaReplay.tsx`의 재생 샘플·사건 순회에서 실제 기준점과 활성 도형을 사용한다. `app/src/renderer/gym/CombatReplay.tsx`의 `simulateCombat` 호출에도 같은 시점·동작 자료를 전달한다. | 4·5번 프레임 판정, 양방향 상자, 빈 장면, 여러 상자의 한 그룹, 바닥/접촉 기준점이 앱과 Godot에서 같은 뜻을 갖는다. |
| 4. 검사 구성과 저장 | `app/src/main/gym/combat.ts::runCombat`에서 사용자 스킬과 공통 프로브 입력·결과를 분리하고 `checks.json` 읽기와 기본 사례 생성을 연결한다. `main/gym/arena.ts::runArena`의 입력 생성·해시·판정 비교를 공유해 사용자의 Godot 프로젝트와 분리된 임시 프로젝트에서 새 사례를 실행한다. `tools/gym/arena_runtime.gd::_ready/check_cases`에서 검사 모드를 분리한다. `tools/gym/combat_probe.gd::run_probe/run_case`는 고정 여섯 건을 맡는다. | 검사에 실제 스킬 ID가 기록되고 저장된 기대값 결과와 앱/Godot 일치 결과를 따로 읽을 수 있다. 사용자 스킬마다 독립 입력과 보고서가 남는다. |

물결 1에는 공격 방식·상자·기준점·시점·기대값·판정 기록의 기반을 넣는다. 여러 상자의 그룹 중복 방지는 이때 구현한다. 저작한 `hits` 시간표와 동작 사건·연출 조각의 실행은 물결 3, 이펙트 층·곡선은 물결 2, 일반 게임에서 파일을 직접 읽는 어댑터와 새 검사 MCP는 물결 4다. 앞 물결에서 지원 전 필드를 받으면 검증 메시지로 알려 준다. 위 목록의 저장·스캔·설정·MCP·재생 전달부는 [기존 계획](plan.md)의 물결 1 기본 파일 범위 밖이다. 리드 확인 후 필요한 지점만 수정한다.

| 영향을 받는 기존 테스트 | 확인할 계약 |
|---|---|
| `app/tests/unit/{play-assets,skill-sounds,effects,experiments,workbench-mcp}.test.ts`, `app/tests/e2e/{skills,effects-lab,workbench-mcp}.spec.ts` | 버전 1 전용 기대, 기본 스킬 생성, 중첩 저장 스키마, 소리 보존, 시도 해시, 기존 효과의 대표 프레임. |
| `app/tests/unit/{combat,arena}.test.ts`, `app/tests/godot/{combat,arena}.test.ts`, `app/tests/e2e/{arena,combat-lab}.spec.ts` | 8ms 샘플 인덱스, 투사체 기본값, 과거 근접의 원 판정, 현재 검사 개수·이름, 벽·경직·사망·프롭, Godot 결과 좌표와 사건 순서. |
| `app/tests/unit/{assets,asset-metadata,workbench}.test.ts` | `asset.json` 매니페스트 보존, 동작 자료 전달, 설정 정규화의 필드 및 기본값. |

거미 스킬의 6px 전진을 돌진으로 유지할지, 4번 그림부터 공격이 유효한지, 예제 게임의 실전 시점을 옆보기와 위보기 중 무엇으로 둘지는 사용자가 결정한다. 명시 결정 전에는 기존 거미 파일을 보존하고, 새 설정의 누락값만 옆보기로 해석한다.
