# W30-2 재확인 · f47e32ce

**06 할 일과 에셋 머리글이 여전히 달라질 수 있습니다.** 할 일은 현재 단계가 06 실패일 때 `readPartReview()`를 호출합니다. 머리글도 같은 `partEditOf()`와 `step.canFix`를 쓰지만, 05처럼 다른 단계 탭을 열면 `usePartReview()`가 `null`을 돌려줍니다. 이때 고칠 수 있는 06 실패의 할 일은 「내 차례」인데 머리글은 「멈춤」입니다. 06을 열어 둔 채 Aseprite에서 저장해도 문제입니다. 부위 `.aseprite` 저장은 감시 대상이 아니고, 머리글이 쓰는 검사 결과의 갱신 기준에도 파일 해시가 없습니다. 앱이 다음에 할 일을 읽을 때는 바뀐 파일을 검사하지만 머리글은 이전 판단을 유지할 수 있습니다. 머리글의 06 수정 가능 여부는 보고 있는 탭과 별개로 읽고, 외부 저장이나 창에 돌아올 때 다시 읽도록 해 주세요. (`app/src/main/maker/agentTarget.ts:174`, `app/src/renderer/assets/maker/Progress.tsx:442`, `app/src/renderer/assets/maker/Progress.tsx:450`, `app/src/renderer/assets/maker/PartReview.tsx:124`, `app/src/main/watch.ts:164`)

01과 04는 부위를 나누지 않는 캐릭터의 겹침을 각각 후보 제외와 결함 기록의 사유에서 뺐습니다. 부위로 움직이는 캐릭터의 조립 자세에는 기존 기준이 남아 있습니다. (`tools/make/steps/01-design.md:9`, `tools/make/steps/01-design.md:54`, `tools/make/steps/04-touch.md:34`)
