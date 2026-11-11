# Gym 실험 작업: 초안 · 기사 내려치기와 용암 슬라임 · 시도 1

저장소: /Users/iyeonghyeon/agent-lab/game-workbench
게임: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab
시도 폴더: /Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1
종류: 연출 실험 · 대상: 스킬 draft_knight_lunge

먼저 저장소의 `tools/gym/RUNBOOK.md`를 읽고 따르세요. 이 파일과 `input.json`이 이번 작업의 전부입니다.

## 요청
- 원하는 결과: 기사의 준비 잔상 → 애니 4 내려치기 접촉 → 짧은 타격 정지·번쩍임 → 접촉 파편과 밀림이 한 번에 읽히게 한다.
- 현재 문제: 첫 초안이다. 기본 접촉 프레임 3은 검을 든 준비 자세여서 4로 조정했다. 실제 돌진 이동과 Godot 충돌·피해는 이 미리보기에서 검증하지 않는다.
- 유지할 부분: 기존 knight attack 6프레임과 용암 슬라임 idle, 잔상·파편의 회청색과 주황색, 정지 70ms·밀림 8px·번쩍임 90ms를 유지한다. 환경 4종은 요청 단계다.

## 순서
1. `python3 tools/gym/gym.py start '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1'`
2. `input.json`의 `staging.bundle`(스킬+이펙트 정의)을 `/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1/work/bundle.json`으로 복사해 요청에 맞게 고칩니다. 캐릭터·동작과 유지할 부분은 바꾸지 않습니다. 형식은 docs/design/gym-workbench/effect-skill-assets-implementation.md를 따릅니다.
3. `python3 tools/gym/gym.py check '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1' --bundle '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1/work/bundle.json'`로 형식과 참조를 확인합니다.
4. `python3 tools/gym/gym.py result '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1' --bundle '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/gym/experiments/exp-1/attempts/a1/work/bundle.json' --summary '바꾼 점 한 줄' --change '5:맞는 프레임의 변화' ...`

## 지킬 것
- `assets/`의 이펙트·스킬·캐릭터 파일과 Godot 장면을 수정하지 않습니다. 결과는 이 시도 폴더에만 저장합니다.
- 실패하면 `python3 tools/gym/gym.py fail <시도 폴더> --reason '이유'`로 남깁니다.
- 결과를 저장하면 멈추고 사용자에게 앱에서 재생·검토하라고 알립니다. experiment.json을 쓰거나 채택하지 않습니다.
