# 밤샘 앱 띄우는 법 (claude-a-2, 2026-11-26 23:36 실제로 써 본 명령)

앱 코드는 건드리지 않습니다. Playwright로 앱을 띄워 두고, 짧은 JS를 보내 화면을 누르는 운전대를 씁니다. 파일은 `~/agent-lab/games/.wb-overnight/driver/`에 있습니다.

## 띄우기와 닫기

```sh
cd ~/agent-lab/games/.wb-overnight/driver
WB_OWNER=<팀원 ID> nohup node wb-driver.mjs > driver.log 2>&1 & disown   # 보통 Bash 호출로. run_in_background는 쓰지 않음(아래)
ps -o pid,ppid,command -p $(pgrep -f wb-driver.mjs)       # PPID 1 확인
grep ready driver.log                                       # "ready port=47321 ..."가 나오면 준비됨
./wb.sh 'return await page.title()'                         # JS 몸통을 보냄. 쓸 수 있는 이름: app, page, ctx
./wb.sh --close                                             # 앱을 닫고 잠금을 풂
```

- `wb-driver.mjs`가 띄우기 전에 `mkdir ~/agent-lab/games/.wb-overnight/app.lock`을 합니다. 실패하면(다른 팀원이 쓰는 중) 종료 코드 2로 바로 끝납니다. 성공하면 `owner.txt`에 ID와 시각을 적고, 앱이 닫히거나 프로세스가 끝나면 잠금을 지웁니다.
- 앱 실행: `_electron.launch({ cwd: game-workbench/app, args: ['.'], env: { WB_USER_DATA: ~/agent-lab/games/.wb-overnight/user-data } })`, 창 내용 크기 1440×960.
- `wb.sh`는 `curl`로 `127.0.0.1:47321/run`에 보냅니다. 답은 `{"ok": true, "value": …}` 또는 `{"ok": false, "error": …}`. 오래 걸리는 동작은 `WB_TIMEOUT=200 ./wb.sh …`.
- `ctx.shot(경로, 옵션)`: 화면 캡처(css 배율). `ctx.text(선택자)`: 글자 읽기. `ctx.stubDialog([경로])`: 다음 한 번의 macOS 파일·폴더 선택 창 대신 그 경로를 돌려줌(아래 S0).

## 자주 쓴 조작

```js
// 게임 바꾸기
await page.getByRole("combobox",{name:"게임"}).click(); await page.getByRole("option",{name:/먹물 서고/}).click()
// 메뉴 (할 일 버튼 이름에는 숫자 배지가 붙음)
await page.getByRole("button",{name:/^할 일/}).first().click()
await page.getByRole("button",{name:"에셋",exact:true}).last().click()
// 새 에셋
await page.getByRole("button",{name:"새 에셋"}).first().click()
await page.getByRole("group",{name:"에셋 종류"}).getByRole("button",{name:"재질"}).click()
await page.getByLabel("이름",{exact:true}).fill("…"); await page.getByLabel("설명",{exact:true}).fill("…")
await page.getByRole("button",{name:"만들기 시작"}).click()   // 요청 저장만. 자동 실행이 꺼져 있어 에이전트는 뜨지 않음
// 후보 고르기 (할 일 화면에서 항목을 누른 뒤)
await page.getByRole("button",{name:"원래 그림",exact:true}).click()   // 기본은 실루엣
await page.getByRole("button",{name:/후보 1로 진행/}).click()
// 다시 요청
await page.getByPlaceholder("예: 칼날을 조금 더 길게").fill("이유"); await page.getByRole("button",{name:/다시 요청/}).last().click()
```

## 지금 설정 (전용 config.json)

- 게임 둘: 먹물 서고 `~/agent-lab/games/ink-archive`(전투 시점 위보기, 제작 시점 쿼터뷰·32px), 불씨 광부 `~/agent-lab/games/ember-miner`(옆보기, 옆모습·32px). 에셋 폴더 `assets/characters`, 게임 팔레트 `palettes/game.gpl`(게임마다 24색).
- 에이전트: 기본 Claude Code, 실행 파일 claude-b 런처, 계정 claude-b, `autoContinue: false`, `notify: false`.

## S0: 게임 추가

Playwright로 "게임 폴더 추가"를 누르면 macOS의 "열기" 창이 뜹니다. 이 창은 앱 밖 시스템 창이라 Playwright로 고를 수 없습니다. cua-driver로 경로를 입력해 봤지만 이 창의 접근성 트리와 캡처를 얻지 못해 "열기"를 누르지 못했습니다(앱을 닫아 창을 치움). 그래서 `ctx.stubDialog`로 선택 창이 돌려줄 경로만 바꾸고 나머지(추가, 게임 설정 열림, 저장)는 앱 화면으로 했습니다.

## 앱을 닫지 않고 넘기기 (2026-11-27)

- 앱을 끄면 앱이 띄운 에이전트가 모두 멈춥니다(`app/src/main/agents/ipc.ts`의 before-quit). 그래서 차례를 넘길 때 앱을 닫지 않고 `app.lock/owner.txt`만 받는 사람으로 바꿉니다. 받는 사람은 같은 `wb.sh`를 쓰고, `--close`는 앱 안에 에이전트가 없을 때(`pgrep -fl "claude -p|codex exec"`가 빌 때)만 합니다.
- 운전대는 대화에 매이지 않게 `nohup … & disown`으로 띄워 부모가 launchd(ppid 1)가 되게 합니다. Claude Code의 `run_in_background`로 띄우면 부모가 그 대화의 claude 프로세스라 대화를 비울 때 앱과 앱 안의 에이전트가 함께 꺼질 수 있습니다. 00:19부터 이렇게 떠 있습니다(pid는 `owner.txt`).
