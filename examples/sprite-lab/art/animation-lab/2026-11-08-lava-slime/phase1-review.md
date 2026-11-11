# 용암 슬라임 phase 1 — 디자인 기준 그림 (검토 대기)

**지금 볼 그림:** `phase1-candidates.png`(이 폴더, 키 높이를 맞춘 v1 | v2, 위 밝은 배경·아래 어두운 배경).
**권장: v2.** 선택·확정은 매니저 몫이라 결정은 쓰지 않았고, 01 디자인 단계는 `needs_review`(후보 2장)에서 멈춰 있습니다.

| 항목 | 값 |
|---|---|
| 에셋 키 | `slime_lava` (기존 키 없음, 아무것도 덮지 않음). 표시 이름 `용암 슬라임` |
| 폴더 | `/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/slime_lava` |
| 설정 시트 | `01-design/design-v1.png`, `design-v2.png` (+ `.prompt.txt`, `.json`, `.codex.log`) |
| 본체 크롭 | `design-v1.main.png`(box 70 146 844 620), `design-v2.main.png`(box 80 100 830 689) + `.main.json`(원본·좌표·해시) |
| 생성 | `tools/make/gen.sh` 두 번, 50초·51초. 코드로 그린 그림 없음 |
| 시각 | 첫 실행 19:04:53 → 체크포인트 19:16:54 (12분 1초, 그중 약 5분 30초는 계약 문서 읽기) |

## 만든 것
- 앱의 실제 유스케이스(`createAsset → saveSkeleton → saveCriteria → sendToAgent → renameMake`)를 파일 저장소에 대해 부르는 작업 폴더 스크립트 `create-make-slime-lava.test.ts`(vitest)로 만들었습니다. 앱 소스는 건드리지 않았습니다.
- 뼈대: 뼈 하나 `body`(group head, 키 48, 살 반지름 24). 사람 뼈대 아님. 앱이 계산한 캔버스 **72×64**, ground_y 62, 기준 x 36. 시작 뒤에는 바꿀 수 없습니다.
- 기준: 격자 72×64, 팔레트 11색(새 파일 `palettes/lava-slime.gpl`: 외곽선과 돌껍질 회색 3단은 크리처 코호트 값 그대로, 용암 7단은 새 값), 빛 왼쪽 위, 외곽선 darkest, 스타일 classic-rpg.
- 요청문 편차 1건: 앱이 만든 설정 시트 문장에 "손·발 확대도"가 있어 팔다리 없는 몸과 모순되므로 `design-v1.prompt.txt`에서 그 문구만 "얼굴(눈 둘)·재질 명암 덩어리·색 견본, 손발 확대도 없음"으로 바꿨습니다(`design-v1.prompt-edit.txt`). `requests/01-design.md`는 원본 그대로입니다.
- v2는 v1 프롬프트에 `CHANGE FROM THE LAST TRY` 한 줄을 더하고 v1 본체 크롭을 Image 2로 붙였습니다(`design-v2.json`의 `references`).

## 후보 비교
| | v1 | v2 |
|---|---|---|
| 본체 크기(원본 px) | 797×571, 가로:세로 1.40 | 780×639, 1.22 |
| 원본 격자(검출) | 블록 12.28px ≈ 64.9×46.5칸 | 블록 16.56px ≈ 47.1×38.6칸 |
| 키 48px로 맞출 때 | 가로 ≈67px, 확대 ×1.03 | 가로 ≈59px, 확대 ×1.24 |
| 72px 캔버스 좌우 여유 | 약 2~3px | 약 6~7px |
| 돌껍질 | 4(큰 3 + 옆구리 작은 조각) | 3(왕관·등·앞 이마) |

## 보이는 장점 (v2)
- 한 덩어리로 이어진 팔다리 없는 돔, 납작한 바닥, 떨어진 입자·글자·표시 없음.
- 숯빛 돌껍질 세 장이 어두운 외곽선으로 잘 구분돼 차가운 면 대 따뜻한 몸이 밝은·어두운 배경 모두에서 읽힙니다.
- 굵게 이어진 Y자 노란 균열과 아래쪽 가운데 빛나는 핵. 얇고 지저분한 균열 없음.
- 연노랑 큰 눈 둘과 검은 눈동자, 어두운 붉은 얼굴 띠로 1배에서 또렷합니다. 먼 쪽 눈이 앞 윤곽에서 블록 약 2개 안쪽으로 들어왔습니다.
- 설정 시트의 확대도(눈, 용암 명암, 돌껍질, 11색 견본)가 본체와 모순되지 않고 본체에 닿지 않습니다.

## 결함·위험
- 여전히 가로가 깁니다(1.22:1). 키 48px에서 가로 약 59px라 72px 캔버스에는 착지 스쿼시와 **앞으로 몸통 박기** 여유가 좁습니다(위쪽 여유 14px). 동작 단계에서 확인해야 합니다.
- 원본 격자가 굵어(몸 약 47×39칸) 02에서 약 1.24배 최근접 확대가 필요합니다. 픽셀 폭이 고르지 않을 수 있어 04에서 정리해야 합니다.
- 등 쪽(왼쪽) 돌껍질이 크고 바닥까지 내려와 껍데기처럼 보입니다. 용암은 앞쪽·아래쪽에서 주로 읽힙니다(회색 약 16%, 용암색 약 53%).
- 먼 쪽 눈이 아직 앞 윤곽에 가까워 리샘플 뒤 외곽선과 붙을 수 있습니다.
- 그림 알파가 255가 아니라 약 253이고 스프라이트 밖에 옅은 점들이 있습니다(02가 128 기준으로 이진화). 본체의 팔레트 준수는 아직 재지 않았습니다.
- v1은 격자가 고와 확대가 거의 없지만(×1.03) 1.40:1이라 캔버스 여유가 2~3px뿐이고, 옆구리 작은 조각이 붙은 돌 파편처럼 읽히며 앞 눈이 윤곽에 거의 닿습니다.
- 검토는 단일 에이전트의 자체 검토입니다(독립 검토자 없음).

## 하지 않은 것
- 선택·확정 결정 기록(매니저 몫), 02 이후 단계, 애니메이션.
- 새 팔레트는 게임 비교 팔레트(`palettes/sprite-lab.gpl`, 설정은 건드리지 않음)와 다릅니다. 등록하면 "기준 밖 색"으로 표시되는 것이 의도입니다.

## 다음 명령
시스템 `python3`에는 numpy가 없어 `status.py` 외에는 pyenv 3.11.8을 씁니다. Aseprite 왕복 검사는 이미 통과했습니다(19:11:10, `route: workbench`).

```sh
cd /Users/iyeonghyeon/agent-lab/game-workbench
PY=/Users/iyeonghyeon/.pyenv/versions/3.11.8/bin/python
D=/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/make/slime_lava
# 1) 매니저의 선택을 앱의 후보 고르기와 같은 유스케이스로 기록 (v1이면 경로만 바꿉니다)
(cd app && PICK=01-design/design-v2.main.png npx vitest run --config ../examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime/vitest.create.config.js pick-design)
# 2) 결정 처리 → 01 완료, 다음 02-pixel
python3 tools/make/status.py prepare "$D"
# 3) 02·03 (스크립트가 start/finish를 직접 함). 04 전에 02-pixel/candidate-*-4x.png, resample.json을 봅니다
$PY tools/make/pixel.py "$D" && $PY tools/make/clean.py "$D"
# 4) 04 손질
python3 tools/make/status.py prepare "$D"; python3 tools/make/status.py start "$D" 04-touch; $PY tools/make/touch.py "$D"
```

이후는 RUNBOOK 그대로입니다. 04 확정(매니저) → 05-joints·06-parts(뼈 하나) → 등록(앱 계약) → `tools/animate/RUNBOOK.md`로 idle·walk·attack 각 8프레임.
