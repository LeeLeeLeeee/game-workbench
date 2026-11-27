# 원본 게임의 재질 두 개 이전 (claude-a-4)

사용자가 승인했습니다(2026-11-27): 원본 게임의 `archive_floor`(먹물 서고)와 `mine_rock`(불씨 광부)의 옛 등록 기록을 새 기록으로 옮깁니다. 복사본에서 이미 확인한 일(`docs/game-cycles/verify-app-update.md` 'Wave 3 확인 > D1')을 원본에 한 번 하는 것입니다. 한국어로 기록합니다.

**이번에 원본에 하는 일은 '등록 기록 이전' 두 번뿐입니다.** 게임에 넣기, 제작 단계 확정, 후보 고르기, 그 밖의 에셋은 누르지 않습니다. 원본 파일을 손이나 스크립트로 고치지 않습니다.

## 순서

1. **백업**: 앱이 꺼진 상태에서 두 게임 폴더 전체를 `~/agent-lab/games/.wb-overnight/backup-originals-20261127/`에 `cp -R`로 복사합니다(`.git`, `.godot` 포함).
2. **이전 전 기록**: 두 게임 각각 `git status --short`와, `assets/`와 `art/make/archive_floor`(또는 `art/make/mine_rock`) 아래 모든 파일의 경로와 SHA-256 목록을 `.wb-overnight/w3/orig-before-<게임>.txt`로 남깁니다. `art/make/.aseprite-bridge/`와 `.animations/`는 목록에서 빼도 됩니다(앱이 켜질 때 바뀌는 작업 폴더).
3. **이전**: 분리 환경의 앱(잠금, 운전대는 지난번과 같음, 다시 빌드하지 않음)에서 원본 게임을 고르고 재질을 열어 등록 미리보기를 캡처한 뒤 '등록 기록 이전'을 한 번 누릅니다. 두 게임 모두. 누른 뒤 화면이 '게임에 넣은 에셋 보기'로 바뀌는지 캡처합니다.
4. **이전 뒤 비교**: 2번과 같은 목록을 다시 떠서 비교합니다. 통과 조건은 아래 셋입니다.
   - `assets/`에서 생긴 것은 두 재질 폴더의 `.workbench-registration` 하나씩뿐이고, 바뀌거나 사라진 파일은 0개.
   - `art/make/<재질>/`에서 생긴 것은 `registered-v2.json` 하나뿐이고, `registered.json`을 포함해 바뀐 파일은 0개.
   - `git status --short`에서 위 두 파일 말고 새로 생긴 변화가 없음. 앱의 등록 작업 일지 `.workbench/registration/`과 `.workbench/registration-locks/`는 설계 4절대로 생기지만, 고친 앱(main c8df8fb)은 그 안에 `.gitignore`를 두어 git status에 보이지 않아야 합니다(2026-11-27 리드가 고침).
5. **Godot**: 원본 게임을 지난번처럼 창으로 띄워 첫 화면이 전과 같은지 캡처합니다.

조건이 하나라도 어긋나면 더 누르지 말고 멈춰, 어긋난 파일 목록과 함께 보고합니다. 백업에서 되돌리지는 않습니다(되돌리기는 리드가 사용자와 정함).

## 남길 것

- `docs/game-cycles/verify-app-update.md` 끝에 'Wave 3 원본 이전' 절: 한 일, 전후 비교 결과, 캡처 경로(`caps/verify4-orig-*.png`).
- 앱을 닫고 잠금을 풉니다. 커밋은 하지 않습니다. 원본 게임 저장소에도 커밋하지 않습니다.
- 끝나면 `agent-team send claude-a-5`로 보고합니다.
