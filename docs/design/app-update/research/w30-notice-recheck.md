# W30-3 안내 글 재확인 · 45046621

**고칠 것 1건. 칸 적용이나 부스러기 지우기 안내가 다음 06 시도에 다시 뜰 수 있습니다.** 준비 안내는 이제 기억하지 않습니다. 다시 자를 때는 `prepare`가 시도 번호를 먼저 올리고, 앱은 `finish`가 끝난 뒤에 칸 수 안내를 받습니다. 파일 변경을 먼저 읽어 화면이 4번에서 5번으로 넘어가면, 뒤늦게 도착한 안내가 `partNotice`에 남습니다. 이후 「다시 요청」을 실행해 6번이 되면 `6 > 4`가 참이라 지난 칸 수가 다시 뜹니다.

안내를 다시 자른 결과의 시도 번호에 묶어 그 번호에서만 보존해 주세요. 다른 작업의 안내를 표시할 때는 기억해 둔 부위 안내도 비워 주세요.

- 시도 번호 기록과 응답 순서 (`tools/make/decisions.py:704, 716`, `app/src/main/maker/partEdits.ts:137–168`)
- 파일 변경 시 다시 읽기 (`app/src/renderer/assets/home/AssetPage.tsx:23–37`, `app/src/renderer/todo/TodoTab.tsx:486–490`)
- 안내 보존과 새 안내 표시 (`app/src/renderer/assets/maker/Progress.tsx:458–462, 589–604, 716`)
