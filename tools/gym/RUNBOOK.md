# Gym 실험 시도 작업

> 스킬 판정과 게임 검증은 이 지침을 따릅니다. 기존 발행 동작의 부위 리그는 판정 상자 제안에 쓸 수 있습니다. aixel에서 가져온 새 동작에는 이 제안에 필요한 기존 부위 리그 자료가 없습니다.

앱의 Gym `실험`에서 사용자가 요청을 저장하면 시도 폴더가 생깁니다. 이 문서는 그 시도를 맡은 에이전트(Codex/Claude)의 절차입니다. 저장소 루트에서 실행하고, 앱이 준 시도 폴더의 절대 경로를 씁니다.

```text
<game>/gym/experiments/<실험 id>/experiment.json          앱 소유: 이름·피드백·판정·채택 (읽기만)
<game>/gym/experiments/<실험 id>/attempts/<aN>/request.md  이번 작업 지시
                                            input.json   요청·피드백·시작 묶음·입력 해시 (고치지 않음)
                                            agent.json   이 도구가 씀: working / failed / done
                                            result.json  이 도구가 씀: 결과
                                            work/        자유 작업 공간
```

앱의 “실행”은 같은 지시로 `claude -p`(권한 `dontAsk`)나 `codex exec --json`을 비대화형으로 띄웁니다(2026-11-14). 질문할 사람이 없으므로 할 수 없으면 `fail`로 이유를 남기고 멈춥니다. Claude Code는 시도 폴더(로직 검사는 게임 폴더) 쓰기와 `tools/agent/run python3 tools/gym/gym.py …`만 허용됩니다.

## 순서

1. `python3 tools/gym/gym.py show '<시도 폴더>'`로 요청·피드백을 확인하고 `request.md`를 읽습니다.
2. `python3 tools/gym/gym.py start '<시도 폴더>'`
3. 작업
   - **연출 실험**: `input.json`의 `staging.bundle`(스킬 + 이펙트 정의, 형식은 `docs/design/gym-workbench/effect-skill-assets-implementation.md`)을 `work/bundle.json`으로 복사해 고칩니다. 캐릭터·동작과 `유지할 부분`은 바꾸지 않습니다. 타이밍(`at`, `frame`), 조건(`when`), 붙는 위치(`attach`·오프셋), 연출 값(`staging`), 이펙트 매개변수를 요청에 맞게 고칩니다. 피드백이 가리킨 프레임·구간을 먼저 고칩니다. `assets/`의 실제 이펙트·스킬 파일은 고치지 않습니다(반영은 사용자가 앱에서 합니다). `python3 tools/gym/gym.py check '<시도 폴더>' --bundle '<시도 폴더>/work/bundle.json'`
   - **로직 검사**: `request.md`가 지정한 `gym/<장면>.tscn`과 필요한 게임 스크립트만 고칩니다. `.workbench/`의 입력·실행 기록을 지우거나 고치지 않습니다. 판정은 사용자가 앱의 로직 검사에서 Godot로 실행해 확인합니다. 설명을 실행 결과처럼 쓰지 않습니다.
4. 결과 저장
   - 연출: `python3 tools/gym/gym.py result '<시도 폴더>' --bundle '<시도 폴더>/work/bundle.json' --summary '한 줄 요약' --change '5:맞는 프레임에 고리를 짧고 진하게' --change '준비 구간 먼지 제거'`
   - 로직: `python3 tools/gym/gym.py result '<시도 폴더>' --summary '한 줄 요약' --file 'gym/wall_jump.gd' --file 'actors/hero.gd'`
   - `--change`의 앞 숫자는 1부터 세는 애니 프레임입니다. 숫자가 없으면 전체 변경입니다.
5. 멈춥니다. 사용자에게 앱의 Gym 실험에서 재생·검토하라고 알립니다.

결과가 저장된 시도에는 `start`·`fail`·`result`를 다시 쓸 수 없습니다. 수정하려면 앱에서 새 시도를 만듭니다. 재생 그림과 캐릭터의 프레임·시간 설정(`asset.json`)이 나중에 바뀌면 기존 결과의 채택을 막습니다.

할 수 없으면 `python3 tools/gym/gym.py fail '<시도 폴더>' --reason '이유'`를 남기고 멈춥니다.

Workbench MCP(`tools/workbench-mcp/README.md`)가 연결돼 있으면 같은 단계를 `mark_attempt`·`save_attempt_result` 도구로 할 수 있습니다. 그 도구도 앱의 검사를 거친 뒤 이 `gym.py`를 같은 인수로 실행하므로 결과 형식과 덮어쓰기 금지는 같습니다.

## 소리와 버그 메모 연결 보존

- `bundle.skill.sounds`는 선택 필드입니다. 기존 연결을 유지하려면 그대로 두거나 생략하고, 모두 뺄 때만 `sounds: []`를 씁니다. 참조는 `sound` ID, `at`·`frame`·`when`·`volume`이며 프레임은 0부터입니다. 소리 원본·이름·반복 설정을 수정하거나 새 오디오를 만들지 않습니다. 소리 JSON·원본 해시는 기존 `files`에 함께 기록됩니다.
- 로직 시도의 `logic.bug`가 있으면 `request.md`의 메모 ID·장면·저장 입력·기존 실행 경로를 확인합니다. `gym/bugs`·`gym/inputs`·실행 기록을 고치거나 복사하지 않습니다. 메모의 고침 확인은 사용자가 로직 검사를 다시 실행한 뒤 앱에서 합니다.

## 로직 실패 실행 확인

- `request.md`와 `input.json`의 선택 필드 `logic.run`에서 고른 실패 실행의 ID와 게임 상대 경로를 확인합니다. 입력 없이 검사했다면 `inputPath`가 `null`입니다. 버그 메모를 함께 맡긴 시도에는 기존 `logic.bug`도 있습니다.
- `resultPath`의 실행 JSON에서 0부터 센 `failedFrame`, 확인 키별 `expected`와 `actual`을 비교합니다. 새 장면은 `GymJudge.expect_values_within`으로 비교 연산이나 포함 범위(`min`, `max`)를 선언할 수 있습니다. 판정 시 게임이 값을 내지 않은 키의 실제값은 `null`입니다. 기존 `expect_within` 결과는 장면의 기대 동작과 `reason.values`를 봅니다.
- `snapshotPath`가 있으면 결과에서 한 프레임 앞의 그림입니다. 그림은 사용자가 앱의 결과에서 버튼을 눌렀을 때 생깁니다. 경로가 없으면 수치·실행 기록으로 조사합니다. 입력·실행·그림은 읽기만 하고, 고친 뒤 앱에서 다시 검사해 확인합니다.

## 스킬·피격 화면에서 만든 시도

`input.json`의 `staging.conditions.combat`가 있으면 실제 영역 겹침을 사용하는 스킬·피격 실험입니다. `combat.arena`가 없으면 기존 단일 접촉, 있으면 맵 전투입니다. 위 연출 실험과 같은 `work/bundle.json` → `check` → `result` 절차를 사용합니다.

- 거리·HP·저항·벽·맵·프롭·피격 동작 연결은 고정 비교 조건입니다. `conditions`와 등록 에셋 파일은 바꾸지 않습니다.
- 돌진·정지 대상·경직·공격 회복·밀림 시간·감속·번쩍임 색과 강도는 `bundle.skill.combat`입니다. 피해·재사용·유효 구간·공격 영역은 스킬 필드, 정지·번쩍임 시간과 밀림 거리는 `skill.staging`입니다. 유효 프레임 값은 파일에서 0부터, 화면에서는 1부터 셉니다.
- 접촉 시점을 강제로 맞추지 않습니다. 유효 구간에 공격 영역과 피격 영역이 실제 겹칠 때만 피해와 맞음 이펙트가 발생합니다. 원래 캐릭터·동작은 유지하고 요청한 설정만 고칩니다.
- 앱은 같은 장면에서 입력과 결과를 A/B 재생합니다. 입력 그림·설정이 변경되면 다시 요청해야 합니다. 없는 피격 동작을 새로 만든 것처럼 보고하지 않습니다.
- `check`는 형식·참조 검사입니다. 앱의 ‘Godot에서 판정 검사’는 독립 물리 장면 검사이며 게임 본편 통합과 다릅니다. 실행하지 않은 판정 검사를 통과했다고 쓰지 않습니다.

화면 사용법과 구현 범위: `docs/design/gym-workbench/combat-lab-implementation.md`.

## 하지 않는 것

- `experiment.json`을 쓰거나 채택·판정을 기록하지 않습니다. 이 도구에는 채택 명령이 없습니다.
- 다른 시도 폴더에 결과를 쓰지 않습니다. 결과에는 실험·시도·입력 해시가 들어가며 앱은 맞지 않는 결과를 그 시도의 것으로 보이지 않습니다.
- 등록 캐릭터 그림, 이펙트 시트, Aseprite 원본을 다시 만들거나 덮어쓰지 않습니다.
- 새 Godot 실행 기록을 꾸며 쓰지 않습니다.


## 맵 전투·원거리 시도

- `conditions.combat.arena`의 위치·대상·방어·무적 시간·장애물·조작 입력은 고정 비교 조건이다. 변경하지 않는다.
- `skill.combat.delivery`의 `kind`는 `projectile`·`area`·`melee`다. 속도·수명·반경·관통·타격 간격·대상별 최대 타수와 피해·쿨다운을 요청 범위에서 고친다. 시전마다 타수를 새로 세며 방어·무적 접촉도 한 타를 소비한다.
- 결과는 같은 입력 기록으로 A/B 재생한다. 별도 입력을 녹화하여 결과가 좋아진 것처럼 보고하지 않는다.
- 앱의 **Godot에서 직접 조작**은 게임 폴더의 `gym/workbench_arena/arena.tscn`을 준비한다. **Godot에서 기록 검사**는 앱과 Godot의 고정 간격 판정 결과를 대조하며 물리 서버 검사나 게임 본편 통합을 뜻하지 않는다.
- 실행별 `.workbench/arena-runs/<id>/`에는 입력·그림·코드 복사본·해시·로그·검사 결과가 남는다. 보존하고 실패 시 해당 로그를 먼저 본다.
- 등록 맵의 칸 색상표를 평면으로 표시하며 막힌 지형은 Gym에서 설정한다. 원본 맵·타일·프롭 파일을 수정하지 않는다.

## 내 게임 전투 잇기

1. 시도의 `request.md`를 읽고 `python3 tools/gym/gym.py start <시도 폴더>`로 시작합니다. 검사에 쓸 스킬과 피격자는 `input.json`의 `wiring.skill`과 `wiring.target`에 있습니다.
2. 게임의 전투 장면과 스크립트를 실행 애드온에 연결합니다. 기존 조작과 AI를 유지하고 검사 중에는 그 조작과 AI를 끕니다. `addons/`, `assets/`, `.workbench/`, `gym/`은 고치지 않습니다.
3. `python3 tools/gym/gym.py result <시도 폴더> --summary '바꾼 점' --file '바꾼 파일' --scene '장면.tscn'`으로 결과를 저장합니다. 파일과 장면은 게임 폴더 기준 경로로 적습니다.
4. 결과를 저장하면 사용자 검토에서 멈춥니다. 앱은 에이전트가 정상 종료한 뒤 장면을 열고 지정된 스킬과 피격자로 검사합니다. 실험의 [다시 검사]로 같은 결과를 검사할 수 있습니다.
