# 05-tileset · 타일셋 마무리: 조립·이웃 검사 (✅ 마무리 확정)

공통 절차는 `tools/make/RUNBOOK.md`를 따릅니다. 앱에서 픽셀 그림을 확정한 뒤 실행합니다. 입력은 `04-touch/base.png`뿐이며 확정한 `04-touch/base.*`는 바꾸지 않습니다.

## 이어받는 것

마무리 다시 요청·타일 `fix`는 지난 단계와 루트 `tiles.png`·`lower.png`·`tileset.json`·`tiles.aseprite`를 보관하고, 작업 PNG 둘·보정 기록과 `edits.json`을 이어받습니다. 새 `fix`는 `{tiles: [0, …], source: "app"}`으로 표시를 바꾸며 `fixes`는 이번 표시만 담습니다. 이유만 적은 다시 요청은 지난 표시를 지웁니다.

## 순서

1. `prepare`가 이번 `fixes`에 타일 표시를 돌려주면 3으로 바로 갑니다. 중단된 마무리를 이어갈 때는 `05-tileset/edits.json`에 표시가 남아 있으면 3으로 갑니다. 처음 마무리하거나 표시 없이 다시 요청한 경우에는 `python3 tools/make/tileset.py D`를 실행한 뒤 2와 4~6을 읽습니다. start/finish는 스크립트가 합니다. 처음 마무리할 때 참조 섬의 각 마스크가 처음 나오는 위치에서 타일을 자르고, 모든 공유 경계 픽셀을 union-find로 묶어 각 집합의 최다 RGBA 팔레트 색으로 맞춥니다(동률은 처음 나온 색). 경계만 바꾸며 오름차순·8열 시트로 조립합니다. TS/Python은 `app/src/shared/maker/tilesetRules.json` 한 표를 읽습니다. 16장은 네 꼭짓점 비트, 47장은 직교 이웃 없는 대각선을 지운 여덟 이웃 비트입니다. 쿼터뷰 타일 크기는 짝수만 허용합니다.
2. 루트 `tiles.png`·`lower.png`·`tileset.json`·`tiles.aseprite`, 작업 `05-tileset/tiles.png`·`lower.png`, 검토 `05-tileset/review/island.png`를 만듭니다. 보정 수·좌표·이전/이후 색은 `05-tileset/harmonize.json`과 메타데이터 `harmonized`에, 바뀐 칸은 `review/harmonized.png`에 남깁니다. 16장의 아래 그림은 실행마다 현재 작업 0번에서 다시 만들며 47장의 0번은 고립된 위 재질이므로 별도 `lower.png`를 유지합니다. 메타데이터의 `tiles`는 인덱스·마스크·시트 좌표·견본 위치, `godot`은 연결 이름·용도·레이어 이동을 담습니다. **16장은 반 칸 이동한 별도 레이어의 dual-grid이며 Godot 기본 칸별 지형 칠하기로 만들 수 없습니다. 칸별 지형 칠하기는 47장을 고릅니다.** 정확한 연결표는 `docs/character-maker-architecture.md` 4-8절을 따릅니다. `.tres`는 만들지 않습니다.
3. `05-tileset/edits.json`에 표시된 타일만 고칩니다. 먼저 `tools/agent/run python3 tools/make/tileset_edit.py D --read 3`처럼 표시된 인덱스를 넣어 현재 색을 읽습니다. 인덱스는 0부터이며 앱의 4번 타일은 인덱스 3입니다. 16장의 아래 바탕은 인덱스 0, 47장의 아래 바탕은 −1입니다. 에이전트의 파일 쓰기 도구로 `D/05-tileset/tile-patches.json`에 바꿀 칸을 적습니다.

   ```json
   {"patches": [{"tile": 3, "x": 2, "y": 4, "before": "#44382d", "after": "#675443"}]}
   ```

   좌표는 타일 왼쪽 위의 `(0, 0)`부터 셉니다. 읽은 색이 `.`인 투명 칸은 칠할 수 없고, 새 색은 제작 팔레트에서 고릅니다. `tools/agent/run python3 tools/make/tileset_edit.py D`를 실행하면 작업 PNG에 반영한 뒤 4~5번 검사를 돌립니다. 같은 패치를 다시 실행해도 이미 적용한 칸은 현재 색을 유지합니다. 기존 그림은 다시 자르거나 자동 경계 보정하지 않으므로 손질로 생긴 이웃 차이도 검사에 나타납니다. 사람은 표시된 타일만 Aseprite에서 고쳐 작업 PNG로 내보낸 뒤 `tileset.py`를 다시 실행할 수 있습니다. 도구가 없어 작업을 멈추면 `tools/agent/run python3 tools/make/status.py finish D 05-tileset failed --cause tool --message '실패한 도구와 이유'`로 기록합니다.
4. 실제로 붙을 수 있는 오른쪽·아래쪽 이웃을 모두 정확히 검사합니다(16장 128쌍, 47장 392쌍, 아래 바탕 포함). 사각은 맞닿는 끝줄 RGBA, 마름모는 배치 홀짝에 따른 겹침·계단의 인접 픽셀 쌍을 비교합니다. 하나라도 다르면 `mismatches`에 두 타일·방향·다른 픽셀 쌍 수를 기록합니다. `masks`는 두 재질의 색으로 꼭짓점·변의 위/아래 분류를 검사하여 단색·틀린 경계를 막습니다. 검토 섬에서 붉은 경계와 켜고 끌 수 있는 보정 표시·바뀐 칸 수를 보고 자세히의 전체 목록도 확인합니다.
5. `confirmedPicture`·`fits`·`alpha`·`palette`·`masks`·`neighbours`·`aseprite`를 검사하며, **이웃만 실패하면** 사용자가 앱에서 1–200자 짧은 이유를 적어 확정할 수 있습니다. 다른 실패는 확정을 막습니다. 04 견본의 크기·색·불투명이 틀리면 픽셀 그림 재요청, 작업 시트·저장 실패면 마무리 재요청입니다. 검사 실패 시 종료 코드는 1입니다. Aseprite만 실패하면 저장 문제를 안내하며 타일 표시를 요구하지 않습니다. 저장 검사의 통과·실패 문구도 다릅니다.
6. 사용자에게 섬/타일 모음에서 타일·47장의 아래 바탕을 클릭·방향키와 Enter/Space로 표시해 다시 요청하거나 마무리를 확정하라고 안내하고 멈춥니다. 마지막 확인 지점이므로 확정하면 앱이 게임에 넣습니다. 에이전트가 사유를 대신 쓰거나 확정하지 않습니다.
