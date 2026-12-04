# Wave 26 poteto-mode 검수: `tools/`

기준 판은 `main 8cf990a1`입니다. 목표는 `tools/` 아래 생산 코드에서 사용자가 겪을 버그와 데이터 손실 위험, 동작을 유지한 채 구조를 줄일 수 있는 리팩터링, 지울 수 있는 죽은 코드를 추려 우선순위를 매기는 것입니다. `tools/` 생산 코드(Python·Lua·Shell, `examples/`·`node_modules`·시험 파일 제외)는 측정치 기준 115파일, 26,489줄입니다. `tools/gym`은 우선순위를 낮춰 300줄 단일 파일의 중복 JSON 쓰기만 공용 정리 항목에 포함했습니다.

## 적용한 원칙과 바꾼 판단

이 세션에서 읽은 pstack 원칙 중 아래 7개가 실제 분류와 순위를 바꿨습니다.

- **`principle-make-operations-idempotent`**: `status.py`의 `apply_decisions`와 `touch.py`/`poses.py`/`directions.py`의 `--reflect-aseprite`, `partrig/tools.py`의 `t_accept`가 중간 실패나 중단 때 복구 불가능한 반쪽 상태를 남기는 문제를 단순 스타일 지적이 아니라 「꼭 고칠 것」 1~3순위로 올렸습니다.
- **`principle-fix-root-causes`**: `partrig/partrig/bridge.py`의 `except Exception`과 동적 폴백이 실제 임포트 오류를 `E_CHECKS_UNAVAILABLE`로 가리는 구조를 숨겨진 결함 원인으로 보고, 얇은 가드 추가 대신 동적 탐색층 삭제를 제안했습니다.
- **`principle-model-the-domain`**: `status.py`(1,273줄)와 `pixel.py`(1,220줄)를 단순 파일 쪼개기로 제안하지 않고, 흩어진 `if fix == ...`와 `if kind == ...` 분기를 종류별 핸들러 테이블(`FIX_HANDLERS`, `KindConverter`)로 접는 code judo로 잡았습니다.
- **`principle-minimize-reader-load`**: `map.py:run`(252줄, 중첩 함수 6개, `nonlocal`과 클로저 변수 15개 이상)과 `motion_check.py:check_plan`(170줄, 75분기)의 핵심 비용을 길이가 아니라 숨은 공유 상태로 보고, 순수 함수 추출을 우선했습니다.
- **`principle-boundary-discipline`**: `anim.py`에서 `t_pixels`·`t_copy`가 잠금 경계 밖에서 `_lua`와 `_edit_scope`를 호출하는 경로를 경계 위반 버그로 분류했습니다.
- **`principle-subtract-before-you-add` · `principle-laziness-protocol`**: `partrig/partrig/rig_build.py:build`(252줄)는 호출자가 1곳이고 위에서 아래로 읽히는 선형 코드여서 상위 리팩터링 목록에서 뺐습니다. 반대로 `tools/partrig/scripts/*`와 `colour/ramp_remap.py`·`remap.lua`는 새 구조를 짜기 전에 먼저 지워야 할 죽은 코드 최상위로 올렸습니다.
- **`principle-type-system-discipline`**: `gen.sh`가 실행 뒤 이름에서 `-v<정수>`를 파싱하다 실패하는 문제를 입력 경계에서 형식을 먼저 검증하는 방향으로 바꿨습니다.

---

## 1. 꼭 고칠 것 (상위 6건)

### 1. `apply_decisions`가 `status.json` 저장 전에 디스크 보관을 먼저 끝내 실패 시 에셋이 교착되거나 보관본이 덮임
- **파일:줄**: `tools/make/status.py:697-908, 1033-1037`
- **문제**: `apply_decisions`는 `pending` 결정 목록을 돌면서 `archive()`로 실제 단계 폴더를 `_attempt-N/`으로 옮기고(865줄) carry JSON과 이미지(895줄, 비원자 `write_bytes`)를 씁니다. 그런데 `status.json` 저장은 루프 전체가 끝난 뒤 `prepare_loaded`(1037줄)에서 한 번만 실행됩니다. 두 번째 결정이나 뒤 단계에서 `Stop`·`MarkupError`·`OSError`가 나면(742, 748, 752, 758, 851, 1034줄) 첫 결정의 폴더 이동은 디스크에 남은 채 `status.json`은 저장되지 않습니다. 다음 `prepare`에서 같은 결정을 다시 돌리면 캐릭터·맵은 `check_archive_targets`(398~399줄)에 걸려 영구 멈춤이 되고, 나머지 종류는 `shutil.move`(468줄)가 `_attempt-N/`의 이전 보관본을 덮습니다.
- **제안하는 모양(code judo)**: `apply_decisions` 앞단에서 `pending` 결정의 `confirm`/`redo`/`fix` 사전 검증을 먼저 끝내고, 각 결정을 적용한 직후 `save(d, status, now)`로 결정 단위를 커밋합니다. 895줄의 `image_path.write_bytes(image)`도 임시 파일 + `os.replace`로 바꿉니다.
- **줄어드는 것**: 측정치 기준 비원자 이미지 쓰기 1곳 제거, 미저장 실패 경로 6곳의 반쪽 디스크 상태 제거. 추정 코드 증감은 약 +15줄입니다.
- **동작 위험**: 동작 변경(중단·복수 결정 실패 시 복구 가능성 확보). 정상 단일 결정 흐름은 바뀌지 않습니다.
- **기댈 시험**: `tools/make/tests/test_status.py`(31개), `tools/make/tests/test_stages.py`(23개), `tools/make/tests/test_map.py`(80개). 중단 뒤 재실행 pin 시험 2개 추가 필요.
- **크기**: M

### 2. Aseprite 반영(`--reflect-aseprite`)이 `patches.json`을 먼저 덮어써 중간 실패 시 재반영이 영구 거절됨
- **파일:줄**: `tools/make/touch.py:591-640`, `tools/make/poses.py:305-309`, `tools/make/directions.py:377-381`
- **문제**: 세 스크립트 모두 내보낸 픽셀 차이를 `patches.json`에 먼저 쓴 뒤(touch 592줄, poses 308줄, directions 380줄) 이어서 `base.png`/`poses.png`/`touch.json`/`export.json`/`status.json`을 갱신합니다. `touch.py:592`와 `637` 사이에서 예외나 종료가 나면 `patches.json` 해시만 앞서가고 `touch.json`은 옛 해시로 남습니다. 다음 반영 때 `reflection_basis`(542줄)가 `record["patches"] != hashes["patches"]`로 영구 거절합니다(`poses.py:288`, `directions.py:361`도 같은 불일치 발생).
- **제안하는 모양(code judo)**: `tools/animate/clip_pkg/restore.py:40-62`의 `_replace_all`처럼 스테이징 폴더에서 `patches.json`, PNG, 메타 JSON을 모두 만든 뒤 한 번에 교체하고 실패 시 롤백하는 공용 커밋 헬퍼를 `tools/make/reflect.py`에 둬 세 스크립트가 함께 씁니다.
- **줄어드는 것**: 측정치 기준 3개 파일의 중복 반영 커밋 구간 약 95줄을 공용 헬퍼 약 45줄로 축소(추정 -50줄, 반쪽 실패 상태 3건 제거).
- **동작 위험**: 동작 변경(중간 실패 시 기존 검토 파일 보존). 정상 반영 결과는 동일합니다.
- **기댈 시험**: `tools/make/tests/test_touch.py`(13개), `tools/make/tests/test_poses.py`(8개), `tools/make/tests/test_directions.py`(8개).
- **크기**: M

### 3. `partrig` `t_accept`가 `.aseprite`와 `.colors.json`을 롤백 없이 순차 교체하고 `.accept.tmp`를 남김
- **파일:줄**: `tools/partrig/partrig/tools.py:428-435`
- **문제**: `for src, dst in ((cand.file, c.file), (cand.colors, c.colors))` 루프에서 `.aseprite`를 먼저 교체한 뒤 `.colors.json`을 복사·교체합니다. 두 번째 파일 복사나 교체가 실패하면 새 `.aseprite`와 옛 `colors.json`이 짝이 어긋난 채 남고, `try/finally`가 없어 `.accept.tmp` 임시 파일도 남습니다.
- **제안하는 모양(code judo)**: 두 파일의 임시 복사를 교체 전에 모두 끝내고 `try/finally`로 임시 파일을 지웁니다. 첫 번째 원본은 하드링크로 백업해 두 번째 `os.replace`가 실패하면 첫 번째 파일을 되돌립니다.
- **줄어드는 것**: 측정치 기준 비원자 쌍 교체 1곳과 임시 파일 누수 1곳 제거(추정 +12줄).
- **동작 위험**: 동작 변경(교체 실패 시 롤백 보장). 성공 시 결과는 동일합니다.
- **기댈 시험**: `tools/partrig/tests/test_core_flow.py`(7개), `tools/partrig/tests/test_core_edits.py`(21개).
- **크기**: S

### 4. `anim_*` MCP 도구의 잠금 누락과 `os.replace` 후 사후 내보내기 실패 시 이력·로그 불일치
- **파일:줄**: `tools/partrig/partrig/anim.py:214-232, 261-267, 287-314, 345-359`
- **문제**: `t_pixels`(214~232줄)는 `_locked(path)` 없이 `_lua`를 두 번 호출해 동시 편집 중 찢어진 프레임을 읽을 수 있습니다. `t_copy`(288, 300줄)도 잠금 밖에서 `_edit_scope`와 `_lua`를 호출한 뒤 `_edit` 안에서 `_edit_scope`를 다시 호출합니다(`ScopeConflict` 시 잠금 없이 `status.json`을 씀). 또 `_edit`(261~267줄)과 `t_undo`(351~357줄)는 `os.replace`와 백업 삭제(352줄) 뒤에 `aseprite.export_all_frames`를 부르므로, 비교 그림 내보내기가 타임아웃되면 디스크 파일은 바뀌고 백업은 지워졌는데 호출자는 실패 응답을 받고 `log.jsonl`에도 기록되지 않습니다.
- **제안하는 모양(code judo)**: `t_pixels`와 `t_copy` 전체를 `_locked(path)` 안으로 넣고 중복 `_edit_scope` 호출을 없앱니다. `_edit`는 `os.replace` 전에 `out`을 내보내 비교 그림을 만들거나, `os.replace` 직후 `_log`를 먼저 쓰고 비교 그림 실패는 경고로 돌립니다. `t_undo`도 `export_all_frames` 전 백업 삭제 순서를 바꾸고 로그를 먼저 남깁니다.
- **줄어드는 것**: 측정치 기준 잠금 누락 3곳과 중복 `_edit_scope` 1곳 제거(추정 코드 증감 0줄, 경합·불일치 경로 4건 제거).
- **동작 위험**: 동작 변경(동시 접근 직렬화, 파일 교체 뒤 커밋된 `sha256` 반환 보장).
- **기댈 시험**: `tools/partrig/tests/test_core_anim.py`(7개).
- **크기**: S

### 5. JSON 원자 쓰기의 고정 `.tmp` 이름 충돌과 예외 시 임시 파일 누수
- **파일:줄**: `tools/partrig/partrig/store.py:58-64`, `tools/make/status.py:242-249`, `tools/animate/clip_pkg/request.py:22-32`, `tools/gym/gym.py:39-44`
- **문제**: `partrig/store.py:60`은 `path.name + ".tmp"` 고정 이름으로 임시 파일을 써 잠금 없는 경로나 동시 호출에서 서로 임시 파일을 덮을 수 있고, 예외 시 `.tmp` 파일이 남습니다. `status.py:245`도 `try/finally` 정리가 없어 실패 시 `.<name>.<pid>.tmp`가 남습니다. 반면 `clip_pkg/request.py:22-32`는 `NamedTemporaryFile`과 `finally: unlink`로 안전하게 작성돼 있습니다.
- **제안하는 모양(code judo)**: `tools/_common/`에 `write_json_atomic(path, data, *, dump=...)` 1개를 두고 네 모듈이 같은 함수를 씁니다.
- **줄어드는 것**: 측정치 기준 중복 `write_json*` 4곳(43줄)을 공용 1곳(약 15줄)으로 통합(-28줄, 임시 파일 누수 2곳 제거).
- **동작 위험**: 동작 유지(기록되는 JSON 바이트 동일, 실패 시 잔여 파일만 제거).
- **기댈 시험**: `tools/make/tests/test_status.py`(31개), `tools/animate/test_clip.py`(37개), `tools/partrig/tests/test_core_layout.py`(4개), `tools/gym/test_gym.py`(6개).
- **크기**: S

### 6. `gen.sh`가 `-v<숫자>`가 없는 파일명에서 메타 JSON 기록 중 `ValueError`로 깨짐
- **파일:줄**: `tools/make/gen.sh:147, 151-155`
- **문제**: 151~152줄이 `asset, _, ver = name.rpartition('-v')` 뒤 바로 `int(ver)`을 부릅니다. `-v<정수>` 접미사가 없는 이름을 넘기면 이미지 생성이 끝난 뒤 파이썬이 `ValueError`로 끝나 `<name>.json`이 쓰이지 않습니다. 147줄의 `codexSource` 추출 정규식도 `/Users/[^ ]*`로 고정돼 공백 경로를 놓칩니다.
- **제안하는 모양(code judo)**: 스크립트 시작부 인자 검사에서 `-v<정수>` 형식을 확인해 생성 전에 즉시 거절하거나(RUNBOOK 4절 계약 일치), 기록부에서 숫자가 없으면 `version: None`으로 안전하게 처리합니다.
- **줄어드는 것**: 측정치 기준 사후 크래시 경로 1건 제거(추정 +3줄).
- **동작 위험**: 동작 변경(잘못된 파일명 조기 거절 또는 기록 누락 방지).
- **기댈 시험**: `tools/make/tests/test_gen_refs.py`(10개).
- **크기**: S

---

## 2. 리팩터링 (상위 8건, 동작 유지)

### 1. 1,273줄 거대 파일 `status.py` 분해와 종류별 `fix`·`carry` 분기 테이블화
- **파일:줄**: `tools/make/status.py:1-1273` (`apply_decisions` 697~908줄 212줄·75분기, `fix_edits` 496~586줄 91줄·30분기, `archive` 403~474줄 72줄)
- **문제**: 요청 검증(`load`), 스케치·낙서 검증, 8개 에셋 종류의 수정 검증(`fix_edits`), 보관(`archive`), 결정 적용(`apply_decisions`), 다음 단계 안내(`next_step`), CLI(`main`)가 한 파일 1,273줄에 몰려 있습니다. `apply_decisions` 안에 `prop` 조명 이월(818~857줄, 40줄), `tileset` PNG 유지, `map` 복구, `poses` 복사, `joints`/`cells` 처리가 `if fix == ...` 사슬로 섞여 새 에셋 규칙마다 분기가 계속 늘어납니다.
- **제안하는 모양(code judo)**: `status.py`를 `status_pkg/`(또는 `status_store.py`·`status_decisions.py`·`status_fixes.py`)로 나누고, 종류별 `validate_fix`·`carry_before_archive`·`apply_fix`를 `FIX_HANDLERS: dict[str, FixHandler]` 테이블로 등록해 `fix_edits`와 `apply_decisions`의 8갈래 `if fix == ...`를 테이블 조회 1줄로 접습니다. `status.py`는 기존 import·CLI 계약을 유지하는 얇은 진입점으로 둡니다.
- **줄어드는 것**: 측정치 기준 `status.py` 1,273줄 → 진입점 약 200줄 + 모듈 3개(모두 400줄 미만). 추정 `apply_decisions` 212줄·75분기 → 약 70줄·20분기(-55분기), `fix_edits` 91줄·30분기 → 약 25줄·6분기(-24분기).
- **동작 위험**: 동작 유지(`status.json` 바이트와 CLI JSON 출력 동일).
- **기댈 시험**: `tools/make/tests/test_status.py`(31개), `tools/make/tests/test_stages.py`(23개), `tools/make/tests/test_prop.py`(30개), `tools/make/tests/test_map.py`(80개), `tools/make/tests/test_tileset.py`(50개), `tools/make/tests/test_contract.py`(14개).
- **크기**: L

### 2. 1,220줄 `pixel.py` 분해와 `convert`/`run`의 반복 `if kind` 분기 제거
- **파일:줄**: `tools/make/pixel.py:1-1220` (`convert` 836~952줄 117줄·41분기, `run` 1004~1119줄 116줄·34분기, 타일셋 마름모 보정 699~834줄·955~986줄)
- **문제**: 범용 격자 복원(88~223줄), 팔레트·리샘플(228~550줄), 타일셋 전용 마름모 보정·후처리 저장(699~834, 955~986줄), 맵 색상표 실행(1028~1067줄), CLI가 한 파일 1,220줄에 섞여 있습니다. `KIND_PIXELS` 디스패치 표가 이미 있는데도 `convert`와 `run` 곳곳에 `if tileset`, `if material`, `if character`, `if kind == "wall"`, `if kind == "map"` 분기가 20회 넘게 흩어져 있습니다.
- **제안하는 모양(code judo)**: 타일셋 격자·마름모 보정·후처리 저장(약 200줄)을 `tileset_geometry.py`(또는 `kinds/tileset_pixel.py`)로, 순수 격자 복원·팔레트 변환(약 200줄)을 `pixel_grid.py`로 뺍니다. `convert`의 종류별 차이는 `KindConverter` 전략 딕셔너리 1개로 통합합니다.
- **줄어드는 것**: 측정치 기준 `pixel.py` 1,220줄 → 약 450줄(분리 모듈 각 300줄 미만). 추정 `convert`·`run`의 반복 종류 분기 약 25개 → 전략 6개로 축소.
- **동작 위험**: 동작 유지(`grid.json`·`preview.json`·`pixel.png` 동일).
- **기댈 시험**: `tools/make/tests/test_pixel.py`(30개), `tools/make/tests/test_tileset.py`(50개), `tools/make/tests/test_wall.py`(13개), `tools/make/tests/test_material.py`(4개), `tools/make/tests/test_map.py`(80개).
- **크기**: L

### 3. 4개로 나뉜 Aseprite 실행기 통합 및 `aseprite_io.py` 반복 패턴 축소
- **파일:줄**: `tools/_common/aseprite_runner.py:1-94`, `tools/make/aseprite_io.py:1-314`, `tools/partrig/partrig/aseprite.py:1-114`, `tools/partrig/colour/aseprite_run.py:1-101`
- **문제**: `_common/aseprite_runner.py`를 추출해 두고도 바이너리 탐색, 타임아웃, stderr 꼬리 자르기, Lua `in.json`/`out.json` 전달이 `make/aseprite_io.py`, `partrig/partrig/aseprite.py`, `partrig/colour/aseprite_run.py` 3곳에 따로 구현돼 있습니다. 특히 `partrig/partrig/aseprite.py`와 `partrig/colour/aseprite_run.py`는 같은 `tools/partrig` 안에서 서로 다른 `_scrub` 정규식과 재시도 규칙을 유지합니다. `make/aseprite_io.py` 안의 6개 함수(`build_layers`, `export`, `build_animation`, `patch_frames`, `restore_frames`, `build_rig`)도 `remote = request(...)` / `TemporaryDirectory` / `copy_atomic` 뼈대를 6번 복사합니다.
- **제안하는 모양(code judo)**: `tools/partrig/colour/aseprite_run.py`를 지우고 `partrig/partrig/aseprite.py`의 실행기 1개로 합칩니다(`colour`가 쓰는 `export_frames`만 이동). `make/aseprite_io.py`의 브리지/로컬 분기는 `_run_script_job(file, op, lua_script, fill_bridge, build_local, install)` 헬퍼 1개로 접습니다.
- **줄어드는 것**: 측정치 기준 `colour/aseprite_run.py` 101줄 삭제 + `make/aseprite_io.py` 보일러플레이트 추정 -70줄(합계 약 -170줄, 실행기 개념 4개 → 2개).
- **동작 위험**: 동작 유지(`colour`의 `AsepriteError` 예외 타입은 얇은 어댑터로 유지하거나 호출부와 테스트를 `ToolError`로 동시 이관).
- **기댈 시험**: `tools/make/tests/test_aseprite_io.py`(8개), `tools/partrig/tests/test_colour_aseprite.py`(5개), `tools/partrig/tests/test_checks_aseprite.py`(5개), `tools/partrig/tests/test_core_anim.py`(7개).
- **크기**: M

### 4. `clip_pkg/restore.py`의 컷 되돌리기당 Aseprite 5회 실행을 3회로 축소
- **파일:줄**: `tools/animate/clip_pkg/restore.py:91-126`, `tools/animate/clip_pkg/review.py:434-445`, `tools/animate/clip_pkg/scope.py:109-121`
- **문제**: `restore_cut`은 ① `restore_frames`(1회), ② `export_animation(candidate)`(2회), ③ `export_animation(saved)`(3회)를 돌린 직후, `_review_export`(124줄)가 내부에서 ④ `export_animation(candidate)`(4회)와 `verify_outside`의 ⑤ `export_animation(saved)`(5회)를 같은 파일에 대해 그대로 다시 실행합니다.
- **제안하는 모양(code judo)**: `_review_export`와 `verify_outside`가 이미 내보낸 `(sheet, data)`와 `(before_ms, before_images)`를 선택 인자로 받아 재사용하게 합니다.
- **줄어드는 것**: 측정치 기준 중복 Aseprite 호출 2회 제거(5회 → 3회, 체감 대기 시간 약 40% 단축 추정), 중복 `split_export` 검증 약 -15줄.
- **동작 위험**: 동작 유지(동일 `candidate`·`saved` 바이트 재사용, 설치 직전 해시 검증은 유지).
- **기댈 시험**: `tools/animate/test_clip.py`(37개).
- **크기**: S

### 5. `map.py:run`(252줄·67분기)의 중첩 클로저 6개와 검증·렌더링·저장 분리
- **파일:줄**: `tools/make/map.py:429-680` (중첩 `build` 525~651줄 127줄·36분기)
- **문제**: `run`(252줄) 안에 중첩 함수 6개(`result_bytes`, `stop_for_result`, `check_result`, `read`, `save_work`, `build`)가 `nonlocal original_layout`과 바깥 지역변수 15개 이상을 클로저로 공유합니다. `build` 하나가 프롭·지형 머지, 바닥 렌더, 벽·출구·높이 계산, 방 그림 포맷·크기 검증(593~612줄), `materialRevisions` 해시, 미리보기 합성을 모두 떠안고 있습니다.
- **제안하는 모양(code judo)**: 방 그림 검증(`validate_pictures`), 결과 파일 변경 가드(`ResultGuard`), 순수 배치 조립(`assemble_room`)을 최상위 함수로 빼 `nonlocal`과 암묵적 클로저 상태를 제거합니다.
- **줄어드는 것**: 측정치 기준 `run` 252줄·67분기 → 오케스트레이션 약 75줄·15분기 + 순수 함수 3개(암묵적 공유 변수 15개 이상 → 명시적 매개변수).
- **동작 위험**: 동작 유지(`map.json`, `map-ground.png`, `map-preview.png` 출력 동일).
- **기댈 시험**: `tools/make/tests/test_map.py`(80개), `tools/make/tests/test_map_height.py`(4개).
- **크기**: M

### 6. `motion_check.py`(949줄)의 170줄 단일 검사 루프를 규칙별 순수 함수로 분리
- **파일:줄**: `tools/animate/motion_check.py:390-560` (`check_plan` 170줄·75분기), `716-832` (`check_drawn` 116줄·50분기)
- **문제**: 14개 물리·품질 규칙(도달, 지면, 접지, 무게중심, 포물선, 앞뒤 순서, 가시성, 팔다리, 떨림, 외곽선 결함 등)이 두 거대 함수 안에서 지역변수(`prev`, `contacts`, `centres`, `air`)와 `fails`/`warns`/`alerts` 리스트를 직접 변경합니다. 한 규칙만 확인하거나 고칠 때도 170줄 전체의 상태 흐름을 머리에 올려야 합니다.
- **제안하는 모양(code judo)**: 프레임별 공통 측정치를 한 번 계산해 `FrameMetrics` 구조체에 담고, 각 규칙을 `(plan, metrics) -> list[Finding]` 순수 함수로 분리해 `PLAN_RULES`·`DRAWN_RULES` 순서대로 실행합니다. 필요하면 계획 규칙(`motion_check.py`)과 그림 규칙(`motion_drawn.py`)을 파일 둘로 나눕니다.
- **줄어드는 것**: 측정치 기준 최대 함수 170줄·75분기 → 규칙별 15~30줄 순수 함수(분기 최대 약 12 이하), 파일당 500줄 미만.
- **동작 위험**: 동작 유지(`check.json`과 `feedback.md` 순서는 `PLAN_RULES` 등록 순으로 고정).
- **기댈 시험**: `tools/animate/test_rigmotion.py`(8개), `tools/animate/test_clip.py`(37개). 규칙별 경계 pin이 약하므로 분리 전 `check.json` 스냅샷 pin을 먼저 추가해야 합니다.
- **크기**: M

### 7. `partrig/partrig/bridge.py`(116줄)의 초기 병렬 개발용 동적 탐색·리플렉션 층 제거
- **파일:줄**: `tools/partrig/partrig/bridge.py:23-83`
- **문제**: `checks`와 `colour` 패키지가 이미 같은 저장소에 고정돼 있는데도, 과거 미구현 상태를 가정한 주석(38줄)과 함께 후보 모듈명 3~4개를 `importlib.import_module`로 순회하고(75, 81줄), `inspect.signature`로 키워드 인자를 동적 필터링하며(53~58줄), `except Exception`(38줄)으로 실제 임포트 버그까지 `E_CHECKS_UNAVAILABLE`로 삼킵니다.
- **제안하는 모양(code judo)**: `PARTRIG_CHECKS=off` 테스트 훅만 남기고 `_find`, `_call`, `except Exception`을 지워 `checks.rig_check.run`과 `colour.color_check.run`을 직접 호출합니다.
- **줄어드는 것**: 측정치 기준 `bridge.py` 116줄 → 추정 약 50줄(-66줄), 동적 리플렉션·광범위 예외 삼킴 제거.
- **동작 위험**: 동작 유지(`PARTRIG_CHECKS=off` 계약 유지). 다만 향후 실제 임포트 오류가 `E_CHECKS_UNAVAILABLE`로 숨지 않고 바로 드러납니다(의도된 개선).
- **기댈 시험**: `tools/partrig/tests/test_core_review.py`(8개), `tools/partrig/tests/test_core_flow.py`(7개), `tools/partrig/tests/test_checks.py`(28개).
- **크기**: S

### 8. 중복된 `reflection_basis` 3곳 통합과 21개 파일의 `sys.path` 조작 정리
- **파일:줄**: `tools/make/touch.py:522-546`, `tools/make/poses.py:248-271`, `tools/make/directions.py:328-348`, 그리고 `sys.path` 조작 21개 파일(`tools/make`, `tools/animate`, `tools/partrig`)
- **문제**: 세 스크립트의 `reflection_basis`가 `status.load` → 검토 상태·시도·미처리 결정 확인 → 심볼릭 링크 거부 → 해시 비교의 같은 검증 뼈대를 복제합니다. 또한 생산 파이썬 21개 파일이 각자 `sys.path.insert`/`append`로 형제 디렉터리를 붙여 모듈 경로가 실행 위치에 의존합니다.
- **제안하는 모양(code judo)**: `reflection_basis`의 공통 상태·입력·심볼릭 링크 검증을 `tools/make/reflect.py`로 끌어올려 3곳을 10줄 내외로 줄입니다. `sys.path`는 `tools/_common/`의 경로 등록 헬퍼 1곳(또는 `PYTHONPATH=tools` 규약)으로 통일합니다.
- **줄어드는 것**: 측정치 기준 `reflection_basis` 3곳 65줄 → 추정 -35줄, `sys.path` 중복 21곳 → 1곳.
- **동작 위험**: 동작 유지(`app/src`의 `execFile('python3', ...)` 호출과 `tools/make/steps/*.md` 단독 CLI 실행 호환 확인 필요).
- **기댈 시험**: `tools/make/tests/test_touch.py`(13개), `tools/make/tests/test_poses.py`(8개), `tools/make/tests/test_directions.py`(8개), `tools/make/tests/test_contract.py`(14개).
- **크기**: M

---

## 3. 죽은 코드 (상위 6건)

### 1. 미사용 초기 시드 스크립트 `tools/partrig/scripts/seed_ref.py`·`seed_rows.py`
- **파일:줄**: `tools/partrig/scripts/seed_ref.py:1-92`, `tools/partrig/scripts/seed_rows.py:1-72`
- **문제**: `app/`, `tools/`, `godot/`, `docs/` 전체에서 코드·시험·문서 참조가 모두 0건입니다. 초기 partrig 수작업 시드용 일회성 스크립트(64×64, 3×3 워크시트 하드코딩)가 그대로 남아 있습니다.
- **제안하는 모양(code judo)**: `tools/partrig/scripts/` 디렉터리 삭제.
- **줄어드는 것**: 측정치 기준 -164줄, 파일 2개.
- **동작 위험**: 없음.
- **기댈 시험**: `tools/partrig/tests/` 전체(118개).
- **크기**: S

### 2. 구 `palette_remap` 중복 구현 `tools/partrig/colour/ramp_remap.py`·`remap.lua`
- **파일:줄**: `tools/partrig/colour/ramp_remap.py:1-44`, `tools/partrig/colour/lua/remap.lua:1-52`, `tools/partrig/colour/__init__.py:16-19`
- **문제**: 생산 코드 호출자가 0건입니다. 실제 MCP `palette_remap`은 `partrig/plan.py:737`(`plan_palette_remap`)과 `lua/apply_ops.lua`가 맡고 있으며, `ramp_remap.py`·`remap.lua`는 `colour/__init__.py` 재수출과 `test_colour.py`·`test_colour_aseprite.py`의 전용 테스트만 남았습니다.
- **제안하는 모양(code judo)**: `ramp_remap.py`, `lua/remap.lua`, `colour/__init__.py`의 `remap`/`remap_plan` export와 해당 테스트 블록을 함께 삭제합니다.
- **줄어드는 것**: 측정치 기준 생산 코드 -96줄(파일 2개) + export 3줄.
- **동작 위험**: 없음(MCP 도구와 CLI 표면 변화 없음).
- **기댈 시험**: `tools/partrig/tests/test_colour.py`(18개), `tools/partrig/tests/test_colour_aseprite.py`(5개), `tools/partrig/tests/test_core_edits.py`(21개).
- **크기**: S

### 3. 생산 호출자 0건인 구 독립 CLI `tools/animate/rigmotion.py`
- **파일:줄**: `tools/animate/rigmotion.py:1-89`
- **문제**: `app/src`, `tools/animate/clip_pkg`, `tools/make` 어디에서도 호출하지 않습니다. 등록 에셋 애니메이션 제작은 `clip.py rigplan`/`rigbuild`/`rigoutline`으로 이관됐고(`AGENTS.md`, `tools/animate/RUNBOOK.md`), `rigmotion.py`는 `PART_RIG.md` 옛 문서에만 남아 있습니다.
- **제안하는 모양(code judo)**: `PART_RIG.md`의 옛 명령을 정리하고 `rigmotion.py`를 삭제합니다(`test_rigmotion.py`는 `rig_partrig`과 `motion_check`를 직접 부르므로 그대로 유지 가능).
- **줄어드는 것**: 측정치 기준 -89줄, 파일 1개.
- **동작 위험**: 동작 변경 가능(사람이 `PART_RIG.md` 옛 명령을 터미널에서 직접 부르는 경우에만 영향).
- **기댈 시험**: `tools/animate/test_rigmotion.py`(8개), `tools/animate/test_clip.py`(37개).
- **크기**: S

### 4. 생산 패키지 안에 섞인 시험 전용 코드 `tools/partrig/checks/testkit/`
- **파일:줄**: `tools/partrig/checks/testkit/fixture.py:1-422`, `tools/partrig/checks/testkit/make_fixture.lua:1-124`, `tools/partrig/checks/testkit/__init__.py:1`
- **문제**: 생산 코드 호출자가 0건이고 `tools/partrig/tests/test_{checks,checks_aseprite,colour}.py` 3개만 임포트합니다. 시험 전용 픽스처 생성기가 생산 패키지(`checks/`) 안에 있어 생산 트리 크기와 경계가 흐려집니다.
- **제안하는 모양(code judo)**: 삭제하지 않고 `tools/partrig/tests/testkit/`으로 옮겨 테스트 임포트 3곳만 갱신합니다.
- **줄어드는 것**: 측정치 기준 생산 트리에서 -547줄(파일 3개 이동, 저장소 전체 줄 수는 동일).
- **동작 위험**: 없음.
- **기댈 시험**: `tools/partrig/tests/test_checks.py`(28개), `test_checks_aseprite.py`(5개), `test_colour.py`(18개).
- **크기**: S

### 5. 고아 함수와 미사용 임포트 (`best_of`, `tile_bytes`, `math`, `N8`)
- **파일:줄**: `tools/make/pixel.py:53, 180-181`, `tools/partrig/partrig/rig_build.py:391-394`, `tools/animate/motion_check.py:74`
- **문제**: 저장소 전체(생산·시험 모두)에서 호출이 0건입니다. `pixel.py:180` `best_of`는 `detect_grid`가 `trials.sort`로 바뀐 뒤 남은 잔재이고, `rig_build.py:391` `tile_bytes`, `motion_check.py:74` `import math`, `pixel.py:53` `N8`도 전혀 쓰이지 않습니다.
- **제안하는 모양(code judo)**: 두 함수와 두 임포트를 바로 삭제합니다.
- **줄어드는 것**: 측정치 기준 -8줄, 미사용 심볼 4개.
- **동작 위험**: 없음.
- **기댈 시험**: `tools/make/tests/test_pixel.py`(30개), `tools/partrig/tests/test_core_rig.py`(6개), `tools/animate/test_rigmotion.py`(8개).
- **크기**: S

### 6. 패키지 분리 뒤 남은 테스트 호환 재수출 층 (`clip.py`, `split.py`, `model_review.py:8`)
- **파일:줄**: `tools/animate/clip.py:1-15`, `tools/make/split.py:65-76`, `tools/make/model_review.py:8`
- **문제**: `clip.py`와 `split.py`는 `clip_pkg/`·`split_pkg/` 분리 뒤에도 46개 심볼과 `subprocess`·`datetime`을 재수출하는 얇은 파사드로 남았습니다. 생산 코드에서 `clip.py`를 모듈로 임포트하는 곳은 0곳이고(`test_clip.py` 등 테스트 4개만 참조), `split.py`는 `bench_parts.py` 1곳과 테스트 6개만 참조합니다. `model_review.py:8`의 `validate_review_answer`도 `test_model_review.py:11, 17`만 참조하는 미사용 재수출입니다.
- **제안하는 모양(code judo)**: 테스트(`test_clip.py`, `test_stages.py`, `test_model_review.py` 등)와 `bench_parts.py`가 `clip_pkg.*`·`split_pkg.*`·`_common.vlm_review`를 직접 임포트하게 옮긴 뒤, `clip.py`와 `split.py`는 `main(__doc__)`만 호출하는 진입점으로 줄입니다.
- **줄어드는 것**: 측정치 기준 재수출 47개 심볼과 얇은 위임층 1단계 제거(약 -20줄).
- **동작 위험**: 없음(CLI 명령 `python3 tools/animate/clip.py ...`, `python3 tools/make/split.py ...`은 그대로). 단 테스트의 `monkeypatch.setattr(split.subprocess, ...)`와 `patch.object(clip.subprocess, ...)`를 실제 사용 모듈로 함께 옮겨야 합니다.
- **기댈 시험**: `tools/animate/test_clip.py`(37개), `tools/make/tests/test_stages.py`(23개), `tools/make/tests/test_bench_parts.py`(3개), `tools/make/tests/test_model_review.py`(5개).
- **크기**: S
