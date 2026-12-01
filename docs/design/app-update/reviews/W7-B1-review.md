P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 B1 인물을 땅 좌표 뿌리와 그림으로 나눔 · 애드온 `app/w7-b` 83f6877e, 게임 복사본 `w7` 6d2b7b7 · 노트 `notes/W7-B1.md`. 기준은 `plan-wave7.md` B1입니다.

끝 기준 둘을 직접 확인했습니다. 리드가 특히 물은 것, 곧 인물 뿌리(`Node2D`)에서 그림(`body`, `AnimatedSprite2D`)으로 넘기지 않은 속성 때문에 오류 없이 동작만 멈추는 곳은 찾지 못했습니다. 아래에 무엇을 어디까지 찾았는지 적습니다.

## 넘기지 않은 속성으로 조용히 멈추는 곳

B1 전에는 인물이 `AnimatedSprite2D` 자체였습니다. 이제 뿌리는 `Node2D`이고, `actor.gd`가 `sprite_frames`, `animation`, `frame`, `flip_h`, `play()`, `pause()`, `is_playing()`만 `body`로 넘깁니다. 넘기지 않은 그림 쪽 속성은 그림에 닿지 않습니다. `actor.offset = …`처럼 직접 쓰면 GDScript가 실행 중 오류를 내지만, `actor.get("offset")`, `actor.set(…)`, `"offset" in actor`, `actor is AnimatedSprite2D`처럼 묻는 꼴은 `null`이나 `false`를 돌려줄 뿐 오류가 없습니다. 그래서 이런 곳은 조용히 동작만 멈춥니다. 6d2b7b7 전체를 아래 검색어로 찾아 확인했습니다.

- **검색어:** `AnimatedSprite2D`에만 있는 속성, 메서드, 신호. `offset`, `centered`, `flip_v`, `speed_scale`, `frame_progress`, `play_backwards`, `set_frame_and_progress`, `stop()`, `animation_finished`, `frame_changed`, `animation_looped`. 뿌리에 걸면 그림에 효과가 없는 `self_modulate`, `material`도 찾았습니다. 묻는 꼴인 `is AnimatedSprite2D`, `is Sprite2D`, `.get("`, `has_method`, `in`도 찾았습니다.
- **검색한 곳:** 게임 `scripts/`(`combat.gd`, `librarian.gd`, `archive.gd`, `app_case.gd` 등 전부), `gym/`(`blob_warning.gd`, `workbench_arena/`), `tests/`, `addons/gym/`, `addons/workbench_play/`의 `workbench_play.gd`, `combat.gd`, `check.gd`, `judgment_draw.gd`, `assets.gd`, `baked_effects.gd`.

결과는 이렇습니다.

| 곳 | 인물에 하는 일 | 판정 |
|---|---|---|
| `combat.gd` | `sprite_frames.has_animation`, `play_motion`, `pause`, `frame`, `flip_h`, `modulate`(맞음, 경고 깜빡임), `position`, `queue_free` | 모두 넘기는 이름이거나 뿌리에 걸어도 같은 것입니다. `modulate`는 자식에 곱해집니다. 보스 2단계 색은 B1이 `body.self_modulate`로 옮겼습니다(303행) |
| 애드온 `workbench_play.gd` `attack_frame` | 게임이 이 신호를 받아 `caster.play_motion`, `pause`, `frame`을 씀(`combat.gd` 245–248행) | 넘기는 이름입니다. 애드온은 인물 노드의 `global_position`만 읽고 씁니다(밀려남). 그림 속성은 건드리지 않습니다 |
| `librarian.gd`(주인공) | `actor.gd`를 이어받아 자기 `position`, `flip_h`, `play_motion`, `step_motion` | 넘기는 이름입니다. 그림 쪽 이름을 직접 쓰는 곳은 없습니다 |
| `app_case.gd` | 앱의 "Godot에서 맞는지 검사"가 쓰는 따로 세운 전투 | 인물을 `actor.gd`가 아닌 빈 `Node2D`로 만들므로 B1과 상관없습니다 |
| `gym/blob_warning.gd` | `archive.combat.enemies`의 `warn`, `archive.hp` | 그림 속성을 읽지 않습니다 |
| `gym/workbench_arena/` | 자체 그리기(`draw_texture_rect_region`) | 게임 인물을 쓰지 않습니다 |
| `addons/gym/gym.gd` | `gym_actor` 무리의 `gym_state()` | 게임 인물은 이 무리에 없습니다 |
| `tests/checks.gd` 98행 | `hero.sprite_frames`, `hero.animation` | 넘기는 이름입니다 |
| `tests/hero_glow_check.gd` | 빛 번짐 머티리얼 | B1이 `body.material`로 옮겼습니다 |
| `.tscn` 장면 | `actor.gd`나 `librarian.gd`를 `AnimatedSprite2D` 노드에 붙인 장면 | 없습니다. 인물은 `archive.gd`, `combat.gd`에서 `new()`로만 만듭니다 |

애드온 쪽 그림 다루기도 봤습니다. `room.gd` `_home`은 로더 방에서 `add_actor(인물, -1, 인물.body)`로 넣습니다(`actor.get("body")`가 `Node2D`일 때만). 로더의 `_lift`는 넘겨받은 `body`의 `position`과 `offset`만 바꿉니다. 83f6877e 뒤로 애드온 로더는, 게임이 `add_actor` 뒤에 그림의 `offset`이나 `position`을 바꾸면 그 값을 높이를 더하기 전의 새 기준으로 삼습니다. 바뀌었는지는 로더가 지난 프레임에 쓴 값과 지금 값을 비교해 압니다. 높이가 0인 칸에서는 로더가 쓰는 값과 게임 값이 같으므로 기준이 흔들리지 않습니다.

## 목표 대조

| B1 끝 기준 | 결과 |
|---|---|
| 평지 2판 방에서 나누기 전후 같은 프레임이 픽셀까지 같음 | 됨. 창 모드 `smoke`(시드 1234)를 B0(f3eac10)과 B1(6d2b7b7) 복사본에서 각각 돌려 저장 화면 19장을 비교했고, 19장 모두 같았습니다. `loop` 22장은 노트의 비교를 따랐고 다시 돌리지 않았습니다 |
| 동작을 바꿔도 발이 바닥에 붙음 | 됨. `mechanics`의 `check_feet`가 주인공과 첫 방 적의 모든 동작에서 그림 아래 끝과 발밑을 비교하고 통과합니다. 높은 칸 위의 동작 바꾸기는 애드온 시험이 보고, 게임 안 3판 방은 B2에서 봅니다 |

**시험.** `room-height.spec.ts`의 새 시험 "a picture whose offset or position the game changes …"는 `map.gd`만 83f6877e 직전 커밋으로 되돌리면 실패하고, 83f6877e에서 통과합니다. TypeScript는 바뀌지 않아 `any` 규칙은 해당 없습니다.

## 확인한 동작

- 게임: 복사본 `w7`을 임시 폴더로 복사해 6d2b7b7로 꺼냈고, 복사본은 고치지 않았습니다. Godot 4.7.
  - 헤드리스 `move`, `loop`, `smoke`, `boot`가 모두 `ok: true`, `tests/mechanics.gd`는 `failed: []`, 스크립트 오류 0.
  - `loop`의 종료 때 누수 오류 5줄은 B0 리뷰 P3-1과 같고, B1에서 새로 생긴 것은 아닙니다.
  - 창 모드 `smoke --shots` 19장을 B0과 비교했고, 모두 같았습니다.
  - 창 모드 `tests/hero_glow_check.gd`는 "PASS hero idle carries the app glow material"을 냈습니다.
- 앱(83f6877e, 임시 복제본):
  - E2E `room-height`, `room-light`, `room-shadow`, `room-silhouette` 26개 통과.
  - vitest `play-addon` 26개 통과, `npm run typecheck` 오류 0.
