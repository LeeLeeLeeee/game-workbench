# W6 e2e · 부위 시험 실패 조사(maker.spec.ts:1845)

조사: claude-a-4, 2026-11-30, 30분.

## 결론

지금은 재현되지 않습니다. 리드가 준 재현 폴더(`753f437a…/scratchpad/pre-c/app`, 0bcbc2f)에서 같은 명령으로 네 번 돌렸고, 네 번 모두 43건이 통과했습니다. 문제의 시험은 1.9–2.4초에 끝났습니다. 시험 자료(examples/sprite-lab), Python, 앱 사용자 데이터, 동시에 띄운 다른 Workbench는 원인이 아닙니다. 아래 표가 근거입니다.

실패는 리드의 16:28–16:30 두 실행에만 있습니다. 같은 세션의 12:04 실행(`main-b2-check.log`)은 이 시험을 통과했습니다. 같은 때 남은 다른 실패도 같은 모양이라, 그 시각의 기계 상태가 일시적으로 앱을 늦추거나 막았을 가능성이 가장 큽니다(추정, 확인하지 못함).

## 실행한 것

모두 `WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/maker.spec.ts --max-failures=1`, `pre-c/app` 또는 같은 커밋을 푼 제 폴더에서, claude-b 계정 셸로 돌렸습니다.

| # | 조건 | 결과 | 1845줄 시험 |
|---|---|---|---|
| 1 | `pre-c/app` 그대로 | 43 통과 (2.0분) | 통과 |
| 2 | 1과 같음, 시험마다 시간 표시 | 43 통과 (1.9분) | 1.9초 |
| 3 | 확인용 Workbench(`.wb-overnight`, 다른 사용자 데이터)를 띄운 채로 | 43 통과 (1.9분) | 2.4초 |
| 4 | 0bcbc2f를 새로 풀고, `examples/sprite-lab`만 메인 worktree의 작업 사본(수정 84, 삭제 28, 추적 안 함 25, 11-26 `art/make/.aseprite-bridge/host.json` 포함)으로 바꿈 | 43 통과 (2.1분) | 통과 |

시험 하나만(`-g "rotation failures"`) 돌리면 `skeleton.json`이 없다는 ENOENT로 실패합니다. 앞 시험들이 이 파일을 만들기 때문이라 원인과 관계없습니다. 메인 worktree `app/test-results`에 남은 같은 이름의 실패 기록(16:26)이 이 경우입니다.

## 원인 후보를 지운 근거

- **examples/sprite-lab 자료.** git archive 사본(1–3)과 메인 worktree 작업 사본(4) 모두 통과했습니다. 시험은 `beforeAll`에서 이 폴더를 임시 폴더로 복사해 씁니다(`maker.spec.ts:455`).
- **Python.** 확정 뒤 앱은 `finishMake`(`src/main/maker/finish.ts:19`)에서 `python3 tools/make/status.py prepare`를 부르고, 실패하면 등록하지 않습니다. python3는 앱의 PATH 다음에 로그인 셸 PATH를 붙여 찾습니다(`agents/executable.ts:98`, 로그인 셸 조회는 5초 제한). 리드 세션 프로세스의 PATH도 제 셸과 같이 `~/.pyenv/shims`가 Homebrew보다 앞입니다(`ps -E`로 확인). 같은 python3(3.13.5)로 1–4가 통과했습니다.
- **앱 사용자 데이터.** 시험은 임시 폴더에 자기 `config.json`을 만들고 `WB_USER_DATA`로 넘깁니다(`maker.spec.ts:447`, `458–465`). 셸의 `WB_*` 변수는 비어 있고, claude-b 설정에 샌드박스나 `env`가 없습니다.
- **동시에 띄운 다른 Workbench.** 리드의 실패 시각에 제 확인용 앱이 떠 있었지만, 같은 앱을 띄운 채로 돌린 3도 통과했습니다. Aseprite 다리 파일(`host.json`)은 그림 파일 위 폴더에서만 찾으므로(`tools/_common/aseprite_runner.py:39`) 다른 게임 폴더의 앱과 섞이지 않습니다.

## 리드 실행에서 본 것

- `753f437a…/scratchpad/maker-cmp.log`(16:30): 0bcbc2f는 `[16/43]` 1845줄에서 실패하고 17건이 실행되지 않음. 합친 코드(A+C+main)는 15건 통과 뒤 실패.
- 같은 폴더 `pre-c/app/test-results`(16:29)에 다른 실패가 하나 더 있습니다. 프롭 마무리 시험이 `status.json`을 바꾼 뒤 단계 버튼이 "내 차례"가 되기를 20초 기다렸지만, 화면은 계속 "3 마무리"였습니다. 1845줄 실패도 확정 결정은 저장됐는데(앞의 poll 통과) 그 뒤 등록 폴더가 20초 안에 생기지 않은 것입니다. 두 실패 모두 코드 경로는 다르지만, 앱이 디스크 변화나 확정 뒤 처리에 20초 안에 반응하지 않았다는 점이 같습니다.
- 12:04 `main-b2-check.log`에서는 같은 시험(당시 1844줄, `[29/65]`)이 실패 표시 없이 다음 시험으로 넘어갔습니다.

## 다음에 할 것

- 지금 다시 돌려 통과하는지 봅니다. 위 표로는 통과가 예상됩니다.
- 다시 실패하면 `--trace=retain-on-failure`를 붙여 실패 순간의 화면을 남겨 주세요. 등록이 실패했다면 화면에 "제작 기록을 정리하지 못해 게임에 넣지 않았습니다: …"가 뜹니다. 함께 `ulimit -n`과 그 시각의 부하(`uptime`, 동시에 돌던 시험과 Godot)를 남기면, 파일 감시나 프로세스 실행이 막혔는지 가릴 수 있습니다.
