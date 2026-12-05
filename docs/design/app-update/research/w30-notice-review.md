# W30-3 안내 글 리뷰 · d4f2fcb1

**고칠 것 1건. 지난 부위 안내가 다음 06 시도에 다시 뜹니다.** 자동 실행을 끈 상태에서 06의 부위 편집을 준비하면 「이 시도를 고칠 수 있게 준비했습니다.」가 뜹니다. 준비는 시도 번호를 바꾸지 않아 `partNotice`에 이 글이 남습니다. 같은 06에서 「다시 요청」을 저장하고 수동으로 실행하면, 시도 번호가 바뀔 때 초기화 코드가 지난 준비 안내를 꺼내 새 요청의 안내를 덮습니다. 부위 안내를 표시 상태와 함께 관리하고, 칸 적용이나 지우기로 다시 자른 결과에 해당하는 시도에서만 안내를 보존해 주세요. 근거는 `app/src/renderer/assets/maker/Progress.tsx:458–461, 584–601, 698–740`, `app/src/renderer/assets/maker/progress/usePartEdit.ts:208–232`, `app/src/main/maker/partEdits.ts:70–79`, `tools/make/decisions.py:704`입니다.
