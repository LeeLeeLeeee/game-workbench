# 2차 개선안 코드 확인

[개선안](improvements.md)의 A–H를 [불편함 기록](friction.md)과 현재 앱 코드(`a471a744`)에 대조했다. 코드에 경로가 있어도 기록과 같은 입력에서 해결되는지 알 수 없는 경우는 **일부**로 표시했다. **S**는 한 화면이나 한 기능, **M**은 같은 작업 흐름의 여러 화면과 기존 처리 경로, **L**은 제작·저장·내보내기 중 여러 흐름이나 파일 형식까지 바뀌는 규모다.

## A. 실패한 그림과 다음 행동 · L

- **수정 위치.** 에셋 제작의 디자인·픽셀·손질 화면은 `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/maker/TilesetOutput.tsx`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx`, `app/src/renderer/assets/maker/progress/StepDetails.tsx`를 본다. 동작 실패는 `app/src/renderer/assets/AnimationPanel.tsx`와 `app/src/main/assets/animation.ts`에서 별도로 다룬다. 재요청은 `app/src/shared/maker/stages.ts`의 `failureRoute`와 `failureRedoStep`, 승인과 벽 손질은 `app/src/main/maker/usecases.ts`와 `app/src/main/maker/ipc.ts`에 있다.
- **재사용과 공통화.** 캐릭터의 「그래도 이걸로」는 그림 판단으로 제외된 특정 후보와 승인 이유를 확인한다. 벽의 「이대로 손질로 넘기기」는 해당 시도의 픽셀 결과에 필요한 검사가 끝났는지 확인한 뒤 벽 전용 손질을 실행한다. 두 화면에서 결과, 제외 이유, 선택을 보여 주는 부분은 공유할 수 있다. 승인 조건과 다음 단계는 결과 종류마다 다르다. 그림 판단은 사람이 넘길 수 있게 하되, 파일 손상이나 규격 불일치처럼 다음 단계가 결과를 읽을 수 없는 실패는 해당 단계에서 고쳐야 한다. F22의 투명한 하늘은 타일셋이 표현할 수 있는 빈 영역인지 검사에서 먼저 구분할 문제다.
- **규모와 선행.** A1은 실패 결과를 읽는 경로와 단계별 승인 처리가 필요해 L, A2는 진단별 재시도와 실행 결과까지 다뤄 L이다. A1은 먼저 진행할 수 있다. A2의 색 보정은 D의 팔레트, 크기를 바꿔 다시 픽셀화하는 경로는 C와 공유한다. 같은 단계·같은 진단의 두 번째 실패에서 모델을 한 번만 올리려면 현재 전역 모델 설정을 바꾸지 않고 해당 실행에만 재시도 설정을 넘겨야 한다. 재작업 없이 끝난 실행의 판정은 B에서 맡는다.
- **현재 상태.** F40은 실패 진단이 다른 단계를 가리킬 때 그 단계로 이동하고 고칠 점 입력에 초점을 주는 단추가 있다. F13·F18·F22는 **일부**다. 단계에서 읽을 수 있는 후보와 결과는 이미 보여 주지만 실패한 타일셋·동작 결과를 모두 노출하는 경로는 없다. 검사 요약은 `app/src/renderer/assets/maker/helpers.ts`에서 검사 목록으로 만들며 단계 실패 여부를 직접 받지 않는다. F23도 **일부**다. 캐릭터 픽셀 실패 뒤 다른 디자인 후보를 고를 수 있다. F27은 제작 화면 머리의 「실행」은 실패 때 숨긴다. 이전 실행이 남으면 오른쪽 실행 패널이 자체 단추를 그릴 수 있고, 실행 결과도 실제 재작업 유무를 항상 구분하지 못한다. F16·F17·F20·F42의 공통 승인, 색 보정 재시도, 실패별 모델 전환은 남아 있다.

## B. 실행과 대기 상태 · M

- **수정 위치.** 상단 집계는 `app/src/renderer/App.tsx`, 할 일 목록은 `app/src/renderer/todo/TodoTab.tsx`, 오른쪽 실행 칸은 `app/src/renderer/ui/AgentHandoff.tsx`와 `app/src/renderer/assets/maker/Progress.tsx`다. 목록에 표시할 상태는 `app/src/main/todo.ts`와 `app/src/main/maker/agentTarget.ts`, 실행 순서와 결과는 `app/src/main/agents/orchestrator.ts`와 `app/src/main/agents/runner.ts`에서 만든다.
- **재사용과 공통화.** 자동 실행과 여러 건을 한꺼번에 보내는 수동 실행은 이미 같은 대기열과 동시 실행 한도를 쓴다. 한 건의 수동 실행도 그 경로로 보내고, 게임 안 순서와 전체 순서를 같은 대기열에서 계산해 각각 표시할 수 있다. 기존 실행 기록의 작업 진전(`advanced`)과 단계 상태를 이용해, 종료 코드가 0이어도 아무 작업이 없었던 경우를 구분할 수 있다. 화면마다 맡은 역할이 달라 공통 배지 하나보다 공통 상태를 받아 각 화면에 표시하는 편이 맞다.
- **규모와 선행.** M. 실행기와 대기열이 있으므로 단건 접수, 사용자 확정 직후의 순서, 상태 표시를 같은 흐름에서 고치면 된다. 선행 묶음은 없다. A2는 B가 제공하는 실행 결과를 사용한다. 작은 프롭의 확인 횟수는 제작 단계 정책에서 별도로 정할 일이다.
- **현재 상태.** F14는 이 게임 건수와 전체 대기 순서를 각각 계산한다. 두 범위를 함께 표시하지는 않는다. F19는 **일부**다. 오른쪽에 실행 중 상태가 있고 여러 건 수동 실행도 대기열을 쓰지만, 단건 시작은 동시 실행 한도를 검사하는 대기 경로를 거치지 않는다. F29는 대기 취소가 있고 확정 후 자동으로 다음 실행을 넣는다. 이때 큐의 뒤에 붙으므로 확정 직후 먼저 처리하는 동작은 남아 있다.

## C. 캐릭터 크기 · L

- **수정 위치.** 새 캐릭터 키 비교는 `app/src/renderer/assets/home/KindSettings.tsx`의 `CharacterSizeComparison`, 확정 화면은 `app/src/renderer/assets/maker/Progress.tsx`와 `app/src/renderer/assets/maker/FinalOutput.tsx`, 방 배치는 `app/src/renderer/assets/maker/RoomPlacementPanel.tsx`와 `app/src/renderer/assets/maker/RoomEditor.tsx`다. 등록 크기와 재제작은 `app/src/shared/contracts/assets.ts`, `app/src/main/assets/registrationOutput.ts`, `app/src/main/maker/characterEditTransaction.ts`와 `app/src/main/maker/skeletonChangeFiles.ts`를 본다.
- **재사용과 공통화.** 기존 키 비교는 등록 캐릭터와 새 뼈대를 같은 배율과 칸 눈금으로 그린다. 발을 맞추는 계산은 확정·방 화면에서 재사용할 수 있고, 확정 화면 바닥은 방 미리보기의 `app/src/renderer/gym/mapPreviewScene.ts`에서 얻은 실제 바닥을 쓸 수 있다. 비교 화면을 공유해도 다시 픽셀화하고 기준 그림과 기존 동작의 관계를 처리하는 작업은 별도다. 화면 확대율, 제작 원본 크기, 게임에서의 캐릭터 기준 크기를 각각 다뤄야 한다.
- **규모와 선행.** L. 등록된 원본과 동작 시트의 프레임 규격을 보존하면서 전 화면과 게임에 같은 기준을 내보내야 한다. 기준 크기는 등록 에셋의 `asset.json`을 한 곳으로 삼고 F의 안내문은 그 값을 읽는 방식을 권한다. 기존 방의 캐릭터 배치 배율은 과거 배치를 유지하도록 읽고, 새 배치는 에셋의 기준 크기를 사용하게 한다. 프롭의 개별 배율은 방에 저장하는 구조를 쓸 수 있다. D는 칸 크기와 표시 배율의 기본값에 필요하지만 기존 키 비교를 확정 화면으로 옮기는 일은 먼저 할 수 있다.
- **현재 상태.** F12의 주문 시 비교는 **이미 있다**. 템플릿을 바꾸면 뼈대 키가 표시되고 같은 게임 등록 캐릭터를 골라 비교할 수 있다. 등록 후 크기 변경과 재픽셀화는 남았다. F26은 단색 바탕 전환까지 있다. F36은 방 배율 선택과 기준보다 큰 캐릭터 안내까지 있으나 캐릭터 공통 크기는 없다. F46의 방 사이 일관성은 게임에서도 읽을 공통값이 있어야 해결된다.

## D. 처음 고르는 게임 설정 · L

- **수정 위치.** 게임 설정과 시작 화면은 `app/src/renderer/settings/SettingsDialog.tsx`와 `app/src/renderer/start/StartScreen.tsx`, 게임 추가와 설정 저장은 `app/src/main/config.ts`와 `app/src/main/workbench.ts`에 있다. 제작 기본값과 요청은 `app/src/main/maker/ipc.ts`, `app/src/shared/maker/spec.ts`, `app/src/shared/maker/requests.ts`를 본다. 팔레트는 `app/src/main/maker/palette.ts`와 에셋 제작·관리 화면, 애드온은 `app/src/renderer/gym/PlayConnection.tsx`, `app/src/renderer/gym/PlayAddonUpdate.tsx`, `app/src/main/gym/playAddon.ts`를 본다.
- **재사용과 공통화.** 장르별 설정 한 벌로 기존 전투 시점·제작 시점과 맵 시점, 칸 크기, 기준 키, 내부 화면 크기와 정수 배율을 함께 채울 수 있다. 화면에서 고르는 방식은 하나로 만들되 제작 요청과 게임 연결 쪽에서 동일한 설정을 읽어야 한다. 애드온은 기존 설치와 백업 경로를 Godot 게임 추가 흐름에서 재사용할 수 있다. 첫 확정 디자인에서 색을 뽑고 팔레트를 바꿔 다시 굽는 일은 확정·재제작 경로의 작업이다. 기존 게임의 사용자 지정 팔레트와 이미 만든 결과를 덮어쓰지 않도록 적용 시점도 정해야 한다.
- **규모와 선행.** L. 설정 저장과 기존 게임 읽기, 제작 프롬프트, 자동 설치, 팔레트 재제작에 걸친다. 선행 묶음은 없다. C·A2는 칸 크기와 팔레트를, E·G는 맵 시점을, F는 게임 실행에 쓸 화면 크기와 배율을 받아 간다. 우선 설정값과 읽는 경로만 정하면 각 묶음이 나머지 작업과 병행할 수 있다.
- **현재 상태.** F1·F3은 **일부**다. 시점의 관계를 설명하는 문구와 템플릿·등록 캐릭터 기준 키는 있지만 설정은 따로 고른다. F2는 설치 상태와 안내가 있으나 게임 추가 시 자동 설치하는 방식은 없다. F9는 에셋 주문에서 보는 방향을 바꿀 수 있지만 탑다운 슈터에 맞는 장르 기본값은 없다. F30은 방 요청에 선택한 시점이 이미 들어간다. 옆모습을 정측면 단면으로 유도하는 지시와 장르 기본값은 남았다. F4·F11에는 기존 팔레트 만들기·선택·미리보기와 픽셀 전후 비교가 있다. 첫 확정 그림에서 자동 추출하거나 등록본을 다시 픽셀화하는 경로는 확인되지 않았다. F45의 내부 화면 크기와 정수 배율은 게임 제작 설정에 없다.

## E. 주문과 배치 때 필요한 안내 · L

- **수정 위치.** 캐릭터 주문은 `app/src/renderer/assets/home/NewAsset.tsx`, `app/src/renderer/assets/home/KindSettings.tsx`, `app/src/renderer/assets/maker/SkeletonFields.tsx`다. 뼈대와 제작 요청은 `app/src/shared/maker/templates.ts`, `app/src/shared/maker/requests.ts`, `app/src/shared/maker/skeleton3d.ts`를 본다. 동작 주문은 `app/src/renderer/assets/AnimationPanel.tsx`와 `app/src/shared/animation.ts`, 제작 순서 안내는 `app/src/renderer/start/StartScreen.tsx`, `app/src/renderer/todo/TodoTab.tsx`, `app/src/renderer/assets/play/SkillNewStage.tsx`다. 땅과 발 위치는 `app/src/renderer/assets/maker/RoomEditor.tsx` 및 `app/src/shared/maker/map.ts`에 있다.
- **재사용과 공통화.** 안내 문구를 그리는 부분은 공유할 수 있다. 다리 수는 뼈대와 디자인 검사에서, 무기는 주문 옵션과 뼈대 생성에서, 방향은 동작 요청과 기존 시트에서 판단해야 한다. 옆모습 방의 땅 기본값은 칸 색상표를 만들 때 정하고, 캐릭터가 바닥에 붙는 동작은 배치와 드래그에서 적용한다. 색 하나가 바닥과 하늘에 함께 쓰였거나 착지면이 모호한 경우에는 자동으로 방 전체를 막지 않아야 한다.
- **규모와 선행.** L. 주문 경고만 추가하는 것은 S지만, 묶음 전체는 뼈대·동작·방 배치의 기본 동작까지 바꾼다. A의 후보 승인 방식은 F7의 검사 예외에 활용할 수 있다. D의 제작·맵 시점과 G의 지형 기본값을 F43에 공유한다. 제작 순서 안내와 쏘기·던지기 동작 선택은 독립적으로 진행할 수 있다.
- **현재 상태.** F7은 캐릭터 후보를 수동 승인할 수 있으나 거미 다리 수 검사를 주문에서 조절하는 경로는 없다. F10은 관절·부위 제작 안내까지만 있다. F21은 방식을 고르라는 안내가 이미 있고 쏘기·던지기 프리셋은 없다. F25는 타일셋을 고르지 않아도 방을 만들 수 있다고 안내한다. 스킬 생성은 캐릭터와 동작을 고르는 흐름이지만 최초 제작 순서 전체를 보여 주지는 않는다. F33은 설명의 무기 낱말을 읽어 「따로 나눔」을 기본으로 선택한다. 이 선택이 그림에 맞는 손 위치에 무기 뼈를 자동으로 추가하는 데까지 이어지지는 않는다. F34는 빠진 방향과 기준 방향 뒤집기 안내가 이미 있다. 방향마다 자동으로 동작을 요청하는 기능은 없다. F43은 방 편집에서 발판이 없다고 알리고 통행과 발밑을 고칠 수 있다. 칸 색상표 단계의 땅 기본값과 발밑 자동 맞춤은 남았다.

## F. 앱과 게임 연결 · L

- **수정 위치.** 「게임에 넣기」와 등록 목록은 `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/AssetLibrary.tsx`, `app/src/main/assets/scan.ts`, `app/src/main/assets/registrationOutput.ts`다. 방의 아이템·꼬리표·출구는 `app/src/renderer/assets/maker/RoomEditor.tsx`, `app/src/renderer/assets/maker/RoomPlacementPanel.tsx`, `app/src/main/maker/roomResources.ts`, `app/src/shared/maker/map.ts`를 본다. 이펙트 굽기와 투사체는 `app/src/renderer/skills/EffectBakeCard.tsx`, `app/src/main/assets/effectBake.ts`, `app/src/renderer/assets/play/SkillFields.tsx`, `app/src/renderer/skills/LookCard.tsx`, `app/src/shared/combat.ts`다.
- **재사용과 공통화.** 등록 목록·동작·`map.json`·`workbench-skills.json`을 읽어 연결 안내문을 만들 수 있다. 스킬의 「게임에서 부르는 이름」은 `app/src/main/assets/skillNames.ts`에 이미 저장 경로가 있다. 방 형식 호환 안내(`app/src/shared/maker/mapCompatibility.ts`, `app/src/renderer/guide/GuideDialog.tsx`)와 작업 지시 복사(`app/src/renderer/ui/AgentHandoff.tsx`)도 활용할 수 있다. 역할 하나를 저장하면 꼬리표 기본값과 안내문에 같이 쓸 수 있다. 아이템 배치, 방 순서와 문별 목적지 저장, 빈 굽기 판정, 지속되는 투사체 그림은 각각의 편집·내보내기 경로에 구현해야 한다. 등록된 방의 생성 순서와 각 문의 목적지는 별개 값이고, 등록된 동작 목록만으로 외부 게임이 어떤 이름을 읽는지 알 수는 없다.
- **규모와 선행.** L. 현재 제작 폴더와 등록 폴더가 이름을 경로로 사용하므로 종류 간 동명 허용은 입력 검사만 바꿔서는 되지 않는다. H의 자동 ID 생성과 함께 정하되 기존 참조를 보존해야 한다. C가 맡는 에셋 기준 크기는 같은 `asset.json`에서 읽고 연결 정보에는 복제하지 않는다. D의 시점·화면 설정과 G의 확장된 방 속성도 같은 안내문이 읽을 수 있게 한다. 기존 필드로 만드는 복사 안내는 C·D·G의 구현 전에도 가능하다.
- **현재 상태.** F15는 등록 ID, 방의 캐릭터 배치·꼬리표·출구, 스킬 별칭에 쓸 데이터가 이미 있다. 역할 저장, 방 순서·문별 목적지, 한 번에 복사할 연결문은 남았다. F24는 종류 간 공유 이름과 영어 ID 제약이 남았다. F28은 동작 주문에 「게임에서 쓰는 이름」과 기본 이름이 이미 있다(`app/src/renderer/assets/AnimationPanel.tsx`). 게임 코드에서 실제로 읽는 이름과 필요한데 빠진 동작을 대조하는 기능은 없다. F31은 **일부**다. 실행 중 정하는 색 때문에 건너뛴 층과 구운 층을 이미 구분해 표시한다. 결과 미리보기와 구운 층이 없거나 전부 투명할 때의 안내는 없다. F35는 `player`와 `spawn`, 직접 입력까지, F38은 형식 안내와 도움말까지 있다. F37의 아이템 배치와 F41의 날아가는 동안 그릴 그림을 지정하는 칸은 남았다.

## G. 방 디자인과 게임 바닥 · L

- **수정 위치.** 타일셋 주문은 `app/src/renderer/assets/home/KindSettings.tsx` 및 `app/src/renderer/assets/maker/TilesetSetup.tsx`, 칸 색상표는 `app/src/renderer/assets/maker/MapOutput.tsx`, 확정 뒤 편집은 `app/src/renderer/assets/maker/RoomEditor.tsx`와 `app/src/renderer/assets/maker/RoomPictures.tsx`다. 방 지형·그림을 저장하고 그리는 쪽은 `app/src/shared/maker/map.ts`, `app/src/main/maker/mapAssetSources.ts`, `app/src/main/maker/roomMaterialRevisions.ts`, `app/src/main/maker/roomEditor.ts`, `app/src/renderer/gym/mapPreviewScene.ts`를 본다.
- **재사용과 공통화.** 방 편집에는 지형 이름·통행·그리기 여부를 정하는 UI, 타일셋 연결, 뒤·앞 그림 레이어가 있다. 칸 색상표에서 이 기능의 일부를 앞당겨 쓸 수 있다. `app/src/renderer/assets/maker/PixelComparison.tsx`의 분할선은 디자인과 최종 방을 같은 좌표에 놓은 뒤 재사용할 수 있다. 하지만 칸 색상표의 초안 저장과 확정 방 저장은 경로가 다르다. 칸별 통행과 연결된 재질, 승인한 디자인의 배경 복사와 `map-ground.png`·방 데이터 내보내기를 함께 잇고, 기존 방 파일도 읽어야 한다.
- **규모와 선행.** L. 색상표 UI를 정리하는 것 외에 지형과 그림을 확정 전부터 저장하고 게임에서도 쓸 수 있게 해야 한다. F43과 같은 규칙으로 지형 이름·통행 기본값을 정하고, D의 장르·시점을 F8의 추천과 옆모습 배경 기본값에 쓴다. 기존 방 시점으로도 F44의 배경 사용과 비교를 먼저 만들 수 있다. F47의 재제작은 배경을 그대로 연결한 결과에서 그림체 차이가 남는 것을 확인한 뒤 판단한다.
- **현재 상태.** F8은 16·47장 선택과 옆모습에서 47장을 골랐을 때의 안내까지 있다. F32는 **일부**다. 방 편집에서 지형 이름과 통행을 고칠 수 있지만 확정 전 색상표에는 이름·통행 추천이 없다. F39는 **일부**다. 타일셋을 주문 때 고르거나 확정 뒤 연결할 수 있다. 등록 재질을 원하는 지형에 직접 붙이는 조작은 없다. F44는 그림을 파일로 가져와 뒤에 놓을 수 있고 다른 제작 화면에 분할 비교가 있다. 방에서 승인한 디자인을 바로 배경으로 삼고 최종 결과와 밀어 비교하는 경로는 없다. F47은 방을 주문할 때 기존 에셋을 그림체 참조로 붙일 수 있으나 확정한 방과 캐릭터를 맞춰 다시 그리는 단계는 없다.

## H. 이름·후보 경고·에이전트 설정 · M

- **수정 위치.** 에셋 이름 입력은 `app/src/renderer/assets/home/NewAsset.tsx`와 ID 검사 `app/src/shared/maker/spec.ts`, 후보 경고는 `app/src/renderer/assets/maker/progress/CandidateReview.tsx`와 `app/src/renderer/assets/maker/progress/StepDetails.tsx`, AI 설정은 `app/src/renderer/settings/AgentSettingsFields.tsx`와 `app/src/renderer/settings/SettingsDialog.tsx`다.
- **재사용과 공통화.** 등록 목록이 이미 한국어 표시 이름을 쓸 수 있으므로 기존 `displayName`을 첫 입력으로 쓰고 저장할 때 ID를 만들 수 있다. 개발자용 검사 상세를 접는 방식은 후보와 설정 양쪽에서 재사용할 수 있다. 여러 후보에서 공통으로 발생한 경고를 한 번만 보여 주는 집계, ID 충돌 처리, 설정 구역 접기는 각각 구현해야 한다. 후보마다 실제로 진행을 막은 이유는 각 카드에 남겨야 한다.
- **규모와 선행.** M. 세 입구의 수정은 각각 작다. 단건·일괄 주문에서 같은 ID 생성 규칙을 쓰고 기존 등록 참조를 지켜야 하므로 한 화면 변경으로 끝나지 않는다. 자동 ID와 종류별 동명 허용은 F와 함께 규칙을 정한다. 후보를 간단히 표시하는 일과 AI 설정 접기는 먼저 할 수 있다. A·E가 쓰는 검사 결과 의미는 유지할 수 있다.
- **현재 상태.** F5는 **일부**다. 한국어 표시 이름은 저장하지만 영어 파일 ID를 따로 적어야 한다. F6은 일부 검사 상세를 접을 수 있으나 후보가 공유하는 경고를 합치지 않는다. F48은 공통 기본 도구를 고르는 항목이 이미 있고 계정·실행 파일·모델·effort도 함께 노출된다.

## 구현 순서를 정할 때

- A1, G의 기존 방 그림 활용, F의 현재 등록값 복사는 서로 기다릴 필요가 없다. G의 지형 추천과 E의 옆모습 땅 기본값은 한 곳에서 정한다.
- 공통값을 추가할 때는 D에서 게임 시점·칸·화면 설정, C에서 등록 에셋 크기, F에서 등록 역할과 방 연결을 맡는다. A2는 D의 팔레트와 B의 실행 결과를 재시도에 쓰고, F는 D의 게임 설정과 C의 에셋 크기를 안내문에 담는다.
- 목록 밖의 첫 실행 가져오기는 `app/src/main/gym/runner.ts`와 `app/src/main/infra/godotRunner.ts`에 이미 있다. 앱의 검사 실행은 `.godot`이 없을 때 가져오기를 먼저 수행한다. 외부에서 게임을 직접 켜는 경로까지 적용되는지는 이 코드로 확인할 수 없다.
