/**
 * Workbench MCP (docs/design/gym-workbench/workbench-mcp-implementation.md): the one list of app-control tools.
 * The stdio server (src/mcp), the app's local bridge (main/mcp) and the in-app guide all read this; the README is
 * checked against it by a unit test. No zod here, so the renderer can import it cheaply.
 */

export const MCP_SERVER_NAME = 'workbench'
/** Written by the running app into its userData folder; holds the loopback port and a random token (mode 0600). */
export const DISCOVERY_FILE = 'workbench-mcp.json'
/** Built stdio server, relative to the app folder (`npm run build`). */
export const MCP_SCRIPT = 'out/main/mcp.js'

export type ToolGroup = '연결' | '에셋' | 'Gym 실험' | '앱 화면'

export interface ToolInfo {
  name: McpToolName
  group: ToolGroup
  title: string
  /** One line for the guide; the server's description adds formats and examples. */
  summary: string
  /** Only reads (no file or screen change). */
  readOnly: boolean
}

export const MCP_TOOLS = [
  { name: 'workbench_status', group: '연결', title: '연결 확인', summary: '앱 실행 여부, 등록 게임 ID, 지금 앱 화면을 봅니다.', readOnly: true },
  { name: 'list_characters', group: '에셋', title: '캐릭터·동작 조회', summary: '등록 캐릭터와 동작의 프레임 크기·수·시간·프레임 의도를 봅니다.', readOnly: true },
  { name: 'list_effects_skills', group: '에셋', title: '이펙트·스킬 조회', summary: '이펙트·스킬 정의와 소리 정보, 문제, 사용처를 봅니다.', readOnly: true },
  { name: 'save_effect', group: '에셋', title: '이펙트 만들기·저장', summary: '충격파 고리, 바닥 먼지, 반짝임·접촉 파편, 이동 잔상, 휘두르기 궤적, 충격선, 투사체 몸통·꼬리와 프레임 이미지 층을 저장합니다. PNG 시트는 앱에서 가져옵니다.', readOnly: false },
  { name: 'bake_effect', group: '에셋', title: 'Godot용 이펙트 굽기', summary: '저장한 이펙트 층의 PNG와 SpriteFrames를 만듭니다.', readOnly: false },
  { name: 'save_skill', group: '에셋', title: '스킬 만들기·저장', summary: '공격 방식과 프레임별 공격 상자를 명시한 v2 스킬을 저장합니다.', readOnly: false },
  { name: 'propose_skill_boxes', group: 'Gym 실험', title: '스킬 상자 제안', summary: '부위 리그에서 프레임별 공격 범위와 맞는 범위를 제안합니다.', readOnly: true },
  { name: 'propose_skill_cases', group: 'Gym 실험', title: '스킬 검사 제안', summary: '스킬의 배치와 기대값을 계산해 스킬 화면에 제안합니다.', readOnly: false },
  { name: 'save_skill_checks', group: 'Gym 실험', title: '스킬 검사 저장', summary: '제안하거나 작성한 배치와 기대값을 저장합니다.', readOnly: false },
  { name: 'run_skill_cases', group: 'Gym 실험', title: '스킬 검사 실행', summary: 'Godot 판정과 앱 계산을 비교하고 스킬 변형을 검출하는지 봅니다.', readOnly: false },
  { name: 'save_input', group: 'Gym 실험', title: '로직 검사 입력 저장', summary: '버튼과 프레임을 기록하거나 기존 입력에서 새 기록으로 갈라집니다.', readOnly: false },
  { name: 'run_gym', group: 'Gym 실험', title: '로직 검사 실행', summary: '저장한 입력이나 검사 장면을 Godot에서 실행합니다.', readOnly: false },
  { name: 'capture_gym_frames', group: 'Gym 실험', title: 'Godot 프레임 캡처', summary: '지정한 게임 프레임을 재현하고 PNG와 판정 값을 저장합니다.', readOnly: false },
  { name: 'list_experiments', group: 'Gym 실험', title: '실험 목록', summary: 'Gym 실험의 상태·시도 수·채택 버전을 봅니다.', readOnly: true },
  { name: 'get_experiment', group: 'Gym 실험', title: '실험 상세', summary: '시도별 요청·상태·피드백·결과 요약과 채택이 막힌 이유를 봅니다.', readOnly: true },
  { name: 'create_experiment', group: 'Gym 실험', title: '연출 실험 만들기', summary: '저장된 스킬과 피격자로 연출 실험을 만들고 첫 요청을 저장할 수 있습니다.', readOnly: false },
  { name: 'request_attempt', group: 'Gym 실험', title: '새 시도 요청', summary: '원하는 결과·문제·유지할 것을 적어 새 시도를 만듭니다. 이전 시도는 그대로 남습니다.', readOnly: false },
  { name: 'get_attempt', group: 'Gym 실험', title: '시도 상세', summary: '한 시도의 시작 묶음·조건·요청·피드백·결과를 봅니다.', readOnly: true },
  { name: 'mark_attempt', group: 'Gym 실험', title: '작업 중·실패 기록', summary: '시도를 작업 중 또는 실패(이유 포함)로 기록합니다.', readOnly: false },
  { name: 'save_attempt_result', group: 'Gym 실험', title: '시도 결과 저장', summary: '고친 스킬·이펙트 묶음을 검사한 뒤 그 시도의 결과로 한 번만 저장합니다.', readOnly: false },
  { name: 'add_feedback', group: 'Gym 실험', title: '시점 피드백', summary: '시도의 특정 애니 프레임·시간에 AI 검토 피드백을 남깁니다.', readOnly: false },
  { name: 'open_attempt', group: '앱 화면', title: '앱에서 시도 열기', summary: '앱의 Gym 실험 화면에 그 시도의 결과·시작 입력·다른 시도 결과를 띄웁니다.', readOnly: false },
  { name: 'control_playback', group: '앱 화면', title: '재생 제어', summary: '열려 있는 시도 무대를 재생·정지·반복·속도·시간·프레임으로 움직입니다.', readOnly: false },
  { name: 'capture_attempt', group: '앱 화면', title: '실제 화면 캡처', summary: '앱 무대(또는 창)를 지정 시간·프레임에 실제로 그린 PNG와 맥락을 받습니다.', readOnly: false }
] as const satisfies readonly (Omit<ToolInfo, 'name'> & { name: string })[]

export type McpToolName = (typeof MCP_TOOLS)[number]['name']
export const MCP_TOOL_NAMES: readonly McpToolName[] = MCP_TOOLS.map((tool) => tool.name)
export const isMcpToolName = (value: unknown): value is McpToolName => MCP_TOOL_NAMES.some((name) => name === value)

/** What this version does not do; the guide and the README say the same. */
export const MCP_NOT_SUPPORTED = [
  '채택·스킬 반영·에셋 등록: 앱에서 사용자가 합니다.',
  '새 캐릭터·애니메이션 그림 제작, PNG 프레임 시트 가져오기: 기존 제작 화면과 요청 전달을 씁니다.',
  '로직 검사 실험 요청은 로직 검사 화면에서 저장합니다.',
  '앱 안의 채팅·자체 AI 실행: 요청은 연결한 Codex·Claude 대화에 씁니다.'
] as const

/** Copyable requests for the connected Codex/Claude conversation. IDs come from the listing tools, not from here. */
export const EXAMPLE_REQUESTS = [
  { title: '연결과 목록 확인', text: 'Workbench 연결 상태를 확인하고, 등록된 게임과 그 게임의 캐릭터·이펙트·스킬 목록을 알려줘.' },
  { title: '새 충격파 이펙트', text: '먼저 이펙트 목록을 조회한 뒤, 주황색으로 짧고 강하게 퍼지는 충격파 고리 이펙트를 새로 만들어줘. 기존 이펙트는 고치지 마.' },
  { title: '스킬 만들기', text: '용암 슬라임의 attack 동작으로 내려찍기 스킬을 만들어줘. 맞는 프레임은 동작의 프레임 의도를 보고 정하고, 맞는 순간 충격파, 맞았을 때 파편, 착지 프레임에 바닥 먼지를 붙여줘.' },
  { title: '타격감 개선 시도', text: '용암 슬라임 공격을 더 묵직하게 만들어줘. 캐릭터 그림과 모션은 유지하고 맞는 순간 충격파와 피격 반응만 조절해서 새 Gym 시도를 만들고 결과를 저장해줘. 시작·맞기 직전·맞는 순간·정지 직후·끝을 캡처해서 보고, 앱에 그 시도를 열어 전후를 비교할 수 있게 해줘.' },
  { title: '시점 피드백 반영', text: '방금 시도의 애니 6 캡처를 다시 보고, 먼지가 늦게 나오면 그 시점에 피드백을 남긴 뒤 그 피드백으로 새 시도를 만들어 고쳐줘.' }
] as const
