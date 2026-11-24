import { useState } from 'react'
import { AdoptionDiagram, CombatTimingDiagram, Walkthrough, type WalkStep } from './GuideVisuals'

const TASKS = [
  { id: 'start', title: '처음 시험', hint: '스킬 선택 · 명중 확인' },
  { id: 'record', title: '직접 조작·맵', hint: '이동 · 발사 · 벽 만들기' },
  { id: 'hit', title: '피격·연타', hint: '방어 · 무적 · 반응' },
  { id: 'save', title: '비교·저장', hint: '에이전트에게 부탁 · 확정' },
  { id: 'godot', title: 'Godot에서 확인', hint: '별도 게임 창 · 기록 대조' }
] as const
type Task = (typeof TASKS)[number]['id']

const WALKS: Record<Task, { lead: string; steps: WalkStep[] }> = {
  start: {
    lead: '처음이라면 Sprite Lab의 용암 주술사로 시험하세요. 공격자·대상·스킬이 있는 장면부터 시작할 수 있습니다.',
    steps: [
      { title: '시험 화면 열기', screen: 'arena-start', action: '위 “스킬·이펙트” → “용암탄” 스킬 화면 → “맵에서 싸워 보기” → “맵 장면 자세히 고치기” → “맵 전투”를 누르세요.', result: '왼쪽은 공격 설정, 가운데는 전투 장면, 오른쪽은 맞는 대상의 조건입니다. 가이드 아래 번호를 누르면 그 부분을 크게 봅니다.' },
      { title: '용암탄 선택', screen: 'arena-start', action: '“용암탄 테스트”를 누르세요. 왼쪽 스킬과 대상 그림을 확인하세요.', result: '용암 주술사의 용암탄과 A·B·C 대상이 준비됩니다. 다른 게임에서는 자신의 스킬·대상 그림과 공격 방식을 직접 고르세요.' },
      { title: '맞았는지 확인', screen: 'arena-contact', action: '“기록 재생”을 누르고 투사체가 A에게 닿는 순간에 일시정지하세요. HP와 아래 접촉 기록을 함께 보세요.', result: '이 예제에서는 A의 HP가 60 → 48, 접촉이 1회가 됩니다. 화면의 이펙트뿐 아니라 HP와 “명중 −12” 기록으로 실제 판정을 확인하세요.' }
    ]
  },
  record: {
    lead: '키보드와 마우스로 직접 시험한 뒤, 같은 움직임을 다시 재생합니다. 맵을 고르는 것과 막히는 칸을 만드는 것은 별도입니다.',
    steps: [
      { title: '직접 움직이고 발사', screen: 'arena-record', action: '“직접 조작해 기록하기”을 누르세요. WASD·방향키로 이동하고, 장면 안에서 마우스로 조준한 뒤 Space로 발사하세요.', result: '이동·조준·발사가 기록됩니다. Space를 누르고 있으면 다시 공격할 수 있을 때 반복 발사합니다. 키가 안 먹으면 장면을 한 번 클릭하세요.' },
      { title: '기록 끝내고 재생', screen: 'arena-record', action: '“조작 끝내기 (기록 저장)” → “기록 재생”을 누르세요. “처음”으로 되돌리거나 아래 시간 막대를 움직여 문제 순간을 찾으세요.', result: '방금 조작한 경로와 공격을 다시 볼 수 있습니다. 최대 15초에 자동 종료되며, 다시 기록하면 현재 기록을 교체합니다. 오래 남기려면 “비교·저장” 안내로 이어가세요.' },
      { title: '벽에 막히는지 확인', screen: 'arena-terrain', action: '왼쪽 아래 “지형 칸 편집”을 켠 뒤, 발사 경로의 빈 칸을 클릭하세요. 편집을 끄고 처음부터 재생하세요.', result: '주황 테두리 칸이 이동과 투사체를 막습니다. HP가 줄지 않고 “투사체 · 지형에서 소멸”이 나오면 벽에 막힌 것입니다. 같은 칸을 다시 누르면 지워집니다.' }
    ]
  },
  hit: {
    lead: '같은 공격을 일반·방어·무적 대상에게 맞혀 차이를 보세요. 한 번에 한 설정만 바꾸면 원인을 파악하기 쉽습니다.',
    steps: [
      { title: '폭발과 연타 준비', screen: 'arena-hits', action: '“폭발 · 방어 · 다단히트”를 누르세요. 왼쪽의 판정 반경 48, 유지 시간 900ms, 대상당 최대 타수 3, 재타격 간격 240ms를 확인하세요.', result: '조준 위치에 생긴 폭발 범위 안에서 대상마다 최대 3번 접촉합니다. 반경은 닿는 범위, 유지 시간은 범위가 남는 시간, 재타격 간격은 같은 대상에게 다시 닿기까지의 시간입니다.' },
      { title: '방어와 무적 비교', screen: 'arena-hits', action: '오른쪽 B의 피해 감소를 75%, C의 무적 시간을 600ms로 맞추세요. 처음부터 재생하고 약 1100ms에서 멈추세요.', result: 'HP 60에서 A는 36, B는 54, C는 52가 됩니다. 프리셋의 C는 기본 1500ms이므로 이 예제를 따라 하려면 600으로 바꾸세요. 아래 그림에서 세 접촉의 차이를 확인하세요.' },
      { title: '맞는 반응 조정', screen: 'combat', action: '자세한 피격 동작은 “한 번 맞히기”으로 바꿔 확인하세요. 오른쪽의 경직·공격 회복·밀림과 왼쪽 아래 피격 동작 연결을 바꿔 재생하세요.', result: '타격 정지는 타격 순간의 멈춤, 경직은 맞은 뒤의 반응 시간, 회복은 공격 후의 대기입니다. 피격 동작이 “미연결”이면 원래 그림을 사용합니다.' }
    ]
  },
  save: {
    lead: '지금 장면을 실험으로 남기고, 에이전트에게 고칠 점을 부탁한 뒤 같은 조건에서 지금 값과 제안을 비교합니다. 부탁 → 실행 → 비교 → 확정(스킬에 바로 반영) 순서입니다.',
    steps: [
      { title: '현재 장면 저장', screen: 'arena-start', action: '시험 조건과 조작 기록을 만든 뒤 오른쪽 위 “실험으로 남기기”를 누르세요.', result: '스킬·대상·맵·장애물·조작 기록이 실험으로 저장되고, 그 스킬 화면이 열립니다.' },
      { title: '에이전트에게 부탁', screen: 'refine-request', action: '“에이전트와 다듬기”에 바라는 점을 적고 “요청”을 누르세요. 자동으로 이어서 실행이 꺼져 있으면 이어서 “실행”을 누르세요.', result: '예: “맞는 순간이 가볍다. 묵직하게.” 지금 값을 바탕으로 에이전트가 값을 고쳐 제안합니다. 자동으로 이어서 실행이 꺼져 있으면 “실행”을 누르기 전까지 시작하지 않습니다.' },
      { title: '같은 조건으로 비교', screen: 'refine-compare', action: '결과가 오면 위 “지금 값”과 “에이전트 제안”(또는 “번갈아 보기”)을 눌러 보세요. “바뀐 곳”에 달라진 값이 나옵니다.', result: '저장한 장면과 조작 기록으로 재생하므로 다시 조작할 필요가 없습니다. “맵에서 싸워 보기”에서도 같은 기록으로 봅니다.' },
      { title: '확정 또는 다시 요청', screen: 'refine-compare', action: '마음에 들면 “이 값으로 확정”(Enter)을 누르세요. 아니면 더 고칠 점을 적고 “다시 요청”(R), 필요 없으면 “제안 버리기”를 누르세요.', result: '확정하면 스킬 파일에 바로 반영됩니다. 이전 결과는 남아서 “결과 1을 지금 값과 비교”로 다시 볼 수 있습니다. 원래 스킬을 남기려면 먼저 “복제”하세요.' }
    ]
  },
  godot: {
    lead: '앱에서 만든 전투 장면을 Godot 창에서 시험합니다. 먼저 게임 설정의 ‘Godot 실행 파일’을 정하세요.',
    steps: [
      { title: '게임 창에서 조작', screen: 'arena-godot', action: '맵 전투 장면 아래로 내려 “Godot에서 직접 조작”을 누르세요. 열린 창에서 WASD·방향키, 마우스 조준, Space 발사, R 초기화를 사용하세요.', result: '지금 조건으로 Godot 창을 따로 엽니다. 내 게임 장면과는 상관없는 검사용 장면입니다. 창을 닫으면 Workbench로 돌아옵니다. 비교용 조작 기록은 앱의 “직접 조작해 기록하기”에서 만드세요.' },
      { title: '앱과 같은 판정인지 확인', screen: 'arena-godot', action: '앱에서 “Godot에서 기록 검사”를 누르세요. 결과에 “앱 ↔ Godot 재생 일치”와 세 검사 항목이 표시되는지 확인하세요.', result: '현재 기록, 벽 충돌, 방어·무적·다단히트의 HP·타수·접촉 시점·위치를 대조합니다. 실패하면 “검사 파일 보기”로 보고서를 열고 AI에게 전달하세요. 화면의 인상과 동작 품질은 직접 재생해 확인하세요.' }
    ]
  }
}

function ControlsDiagram() {
  return <figure className="guide-diagram"><svg viewBox="0 0 760 210" role="img" aria-label="직접 조작 기록을 시작하고 WASD로 이동, 마우스로 조준, Space로 발사한 뒤 기록을 끝내고 재생합니다.">
    <rect x="10" y="14" width="328" height="180" rx="10" className="guide-drawing-window" />
    <path d="M31 151H316M31 59H316M70 38V174M137 38V174M204 38V174M271 38V174" stroke="#343e46" />
    <circle cx="107" cy="109" r="15" fill="#91dfbd" /><text x="107" y="114" textAnchor="middle" fill="#102c22" fontSize="12">나</text>
    <path d="M126 105 244 78m-10-4 10 4-6 9" className="guide-arrow" strokeDasharray="5 4" />
    <circle cx="260" cy="74" r="15" fill="none" stroke="#ffb16b" strokeWidth="2" /><path d="M260 51V97M237 74H283" stroke="#ffb16b" />
    <text x="30" y="40" className="guide-svg-muted">장면을 클릭해 조작에 집중</text>
    <text x="30" y="178" className="guide-svg-muted">WASD / 방향키 · 이동</text>
    <text x="358" y="44" className="guide-svg-main">마우스 · 조준 위치</text>
    <text x="358" y="72" className="guide-svg-main">Space · 길게 눌러 반복 공격</text>
    <rect x="358" y="97" width="122" height="46" rx="7" fill="#2c433a" /><text x="419" y="125" textAnchor="middle" className="guide-svg-main">기록 시작</text>
    <path d="M485 120H502m-8-6 8 6-8 6M630 120H647m-8-6 8 6-8 6" className="guide-arrow" />
    <rect x="508" y="97" width="116" height="46" rx="7" className="guide-drawing-window" /><text x="566" y="125" textAnchor="middle" className="guide-svg-main">기록 끝내기</text>
    <rect x="653" y="97" width="96" height="46" rx="7" className="guide-drawing-window" /><text x="701" y="125" textAnchor="middle" className="guide-svg-main">재생</text>
    <text x="358" y="177" className="guide-svg-muted">다시 기록하면 교체 · 실험으로 남겨야 보관</text>
  </svg></figure>
}

function HitRulesDiagram() {
  const rows = [
    { y: 68, title: 'A · 일반', values: ['−8', '−8', '−8'], hp: 'HP 36', color: '#91dfbd' },
    { y: 121, title: 'B · 방어 75%', values: ['−2', '−2', '−2'], hp: 'HP 54', color: '#ffb16b' },
    { y: 174, title: 'C · 무적 600ms', values: ['무적 · 0', '무적 · 0', '−8'], hp: 'HP 52', color: '#c1aacd' }
  ]
  return <figure className="guide-diagram"><svg viewBox="0 0 760 240" role="img" aria-label="피해량 8로 280, 520, 760ms에 세 번 접촉하는 예입니다. HP 60에서 일반은 36, 75퍼센트 방어는 54, 시작 후 600ms 무적은 첫 두 번 피해 없이 세 번째에만 맞아 52가 됩니다. 무적 접촉도 타수를 사용합니다.">
    <text x="16" y="25" className="guide-svg-muted">예제 · 모두 HP 60, 피해량 8로 시작</text>
    {['280ms', '520ms', '760ms'].map((label, n) => <text key={label} x={262 + n * 156} y="49" textAnchor="middle" className="guide-svg-muted">{label}</text>)}
    {rows.map((row) => <g key={row.title}>
      <text x="16" y={row.y + 24} className="guide-svg-main">{row.title}</text>
      <path d={`M195 ${row.y + 18}H620`} stroke="#434c53" strokeWidth="2" />
      {row.values.map((value, n) => <g key={n}>
        <rect x={211 + n * 156} y={row.y} width="102" height="36" rx="7" fill="#20252a" stroke={row.color} />
        <text x={262 + n * 156} y={row.y + 23} textAnchor="middle" fill={row.color} fontSize="14">{value}</text>
      </g>)}
      <text x="658" y={row.y + 24} fill={row.color} fontSize="15">{row.hp}</text>
    </g>)}
    <text x="16" y="232" className="guide-svg-muted">접촉 3회 ≠ 피해 3회 · 무적 접촉도 최대 타수에 포함 · 무적 시간은 장면 시작부터</text>
  </svg></figure>
}

function FieldHelp() {
  return <details className="guide-details"><summary>공격·피격 설정의 뜻과 조절 순서</summary>
    <table className="guide-table"><tbody>
      <tr><th scope="row">공격 전달 방식</th><td>투사체는 날아가서 닿음, 범위 공격은 조준 위치에 영역 생성, 돌진 공격은 가까운 곳으로 이동해 접촉합니다.</td></tr>
      <tr><th scope="row">판정 반경 · 속도 · 유지 시간</th><td>먼저 반경으로 맞는 범위를 정하고, 투사체 속도로 날아가는 빠르기, 유지 시간으로 남아 있는 시간을 조절하세요. 속도는 투사체에 적용됩니다.</td></tr>
      <tr><th scope="row">최대 타수 · 재타격 간격</th><td>한 번 시전한 공격이 같은 대상에게 접촉할 수 있는 횟수와 그 사이 간격입니다. 더 많이 맞히려면 유지 시간도 충분해야 합니다. 새로 시전하면 타수는 다시 셉니다.</td></tr>
      <tr><th scope="row">투사체 관통</th><td>대상에 맞고도 지나갑니다. 지형·프롭의 벽은 통과하지 않습니다.</td></tr>
      <tr><th scope="row">재사용 시간 (ms)</th><td>다시 공격하기까지의 최소 대기입니다. 공격 동작과 회복이 더 길면 그 시간이 끝나야 다음 공격이 가능합니다. 1000ms = 1초입니다.</td></tr>
      <tr><th scope="row">피해량 · 방어 · 무적</th><td>방어는 피해를 비율로 줄이고, 무적은 정한 시간 동안 피해를 0으로 만듭니다. 무적 시간은 장면 시작부터 계산하며 맞은 뒤 시작하는 무적이 아닙니다.</td></tr>
      <tr><th scope="row">밀림 거리 · 대상 저항 (%)</th><td>밀림은 맞은 뒤 이동하는 양, 저항은 그 밀림을 줄이는 비율입니다. 저항은 피해량을 줄이지 않습니다.</td></tr>
      <tr><th scope="row">경직 · 타격 정지</th><td>맵 전투의 경직은 대상의 기본 동작을 잠시 멈춥니다. 타격 정지는 지정한 인물의 이동을 멈추지만 전투 시간과 투사체는 계속 진행합니다. 자세한 피격·사망 동작은 단일 접촉에서 연결하세요.</td></tr>
    </tbody></table>
  </details>
}

export function GymGuide() {
  const [task, setTask] = useState<Task>('start')
  const walk = WALKS[task]
  return <div className="guide-gym">
    <p className="guide-lead">공격을 맞혀 보고 → 마음에 안 드는 순간을 찾고 → 에이전트에게 부탁 → 지금 값과 제안 비교 → 확정합니다. 아래에서 지금 할 작업을 고르세요.</p>
    <nav className="guide-gym-tasks" aria-label="타격감 다듬기 작업">{TASKS.map((item, n) =>
      <button key={item.id} type="button" aria-pressed={task === item.id} onClick={() => setTask(item.id)}><b><span>{n + 1}</span>{item.title}</b><small>{item.hint}</small></button>
    )}</nav>
    <div className="guide-gym-task" key={task}>
      <p className="guide-lead">{walk.lead}</p>
      <Walkthrough steps={walk.steps} />
      {task === 'start' && <>
        <p className="caption">두 용암 프리셋은 Sprite Lab의 예제 스킬이 필요합니다. 누르면 대상 배치·장애물·현재 조작 기록이 초기화됩니다. 기록을 보관하려면 먼저 실험으로 남기세요. 여기 표시된 가이드 화면은 설명용이며 현재 게임을 바꾸지 않습니다.</p>
        <details className="guide-details"><summary>어느 시험 화면을 써야 하나요?</summary>
          <table className="guide-table"><tbody>
            <tr><th scope="row">스킬 화면 → 맵에서 싸워 보기 → 맵 장면 자세히 고치기</th><td>이동·조준·투사체·범위 공격과 여러 대상의 HP·방어·무적을 시험합니다.</td></tr>
            <tr><th scope="row">스킬 화면 → Godot에서 맞는지 검사 → 장면 자세히 고치기</th><td>한 통로에서 돌진·접촉·벽 충돌을 보고 피격·사망 동작과 경직·밀림을 자세히 연결합니다.</td></tr>
            <tr><th scope="row">스킬·이펙트 → 자유 실험</th><td>스킬 파일 없이 타격이 일어난다고 가정하고 이펙트 모양·타이밍·화면 효과를 A/B로 비교합니다. 실제 충돌 시험은 스킬 화면의 장면 자세히 고치기를 사용하세요.</td></tr>
            <tr><th scope="row">로직 검사</th><td>게임에 준비된 검사 장면과 입력을 Godot으로 실행합니다. 장면마다 “에이전트에게 고쳐 달라고 하기”로 로직 실험을 맡길 수 있습니다. 스킬 화면의 ‘Godot에서 맞는지 검사’와는 다른 것입니다.</td></tr>
          </tbody></table>
        </details>
      </>}
      {task === 'record' && <>
        <ControlsDiagram />
        <details className="guide-details"><summary>맵·프롭·대상을 배치하는 방법</summary>
          <table className="guide-table"><tbody>
            <tr><th scope="row">등록 맵</th><td>왼쪽 아래에서 고릅니다. 현재는 맵의 칸 색상을 평면 격자로 보여줍니다. 타일 그림·쿼터뷰를 그대로 재현하는 화면은 아닙니다. 막히는 칸은 지형 편집으로 지정하세요.</td></tr>
            <tr><th scope="row">충돌 프롭</th><td>등록한 프롭을 고르면 그림과 충돌 상자가 장면에 들어갑니다. 주황 테두리가 실제 충돌 영역입니다. 현재 프롭을 마우스로 옮기는 기능은 없습니다.</td></tr>
            <tr><th scope="row">지형 칸</th><td>편집을 켜고 빈 칸을 눌러 추가·제거합니다. 공격자·대상의 시작 위치에는 놓을 수 없습니다. “장애물 모두 지우기”는 지형 칸과 프롭 충돌 상자를 함께 지웁니다.</td></tr>
            <tr><th scope="row">대상 위치와 수</th><td>오른쪽 각 대상의 X·Y를 바꾸고 “대상 추가”로 최대 8명까지 늘립니다. 아래로 스크롤하면 공격자의 시작 위치와 재생 길이도 바꿀 수 있습니다. 좌표는 전투장 320×208 기준이며 에셋 그림 크기와 다릅니다.</td></tr>
          </tbody></table>
          <p>범위 공격은 조준한 위치에 바로 생성됩니다. 투사체처럼 벽까지 날아가며 막히는 방식이 아닙니다.</p>
        </details>
      </>}
      {task === 'hit' && <>
        <HitRulesDiagram />
        <FieldHelp />
        <details className="guide-details"><summary>한 번 맞히기에서 보는 타격 정지·경직·회복</summary>
          <CombatTimingDiagram />
          <p>이 그림은 단일 접촉의 시간 흐름입니다. 맵 전투에서는 타격 정지 중에도 전투 시간과 투사체가 계속 진행합니다.</p>
        </details>
      </>}
      {task === 'save' && <>
        <AdoptionDiagram />
        <div className="guide-checks" aria-label="저장과 반영의 차이"><span><b>현재 기록</b>임시 · 다시 기록하면 교체</span><span><b>실험 저장</b>조건·입력·이전 시도 보관</span><span><b>확정</b>고른 결과를 스킬 파일에 바로 적용</span></div>
        <details className="guide-details"><summary>실험을 다시 찾기 · 반영되는 범위</summary>
          <p>결정할 결과는 할 일에 올라오고, 스킬의 실험은 그 스킬 화면의 “에이전트와 다듬기”에 요청과 결과가 이어서 보입니다. 저장한 실험은 앱을 다시 열어도 남습니다. 게임 폴더의 gym/experiments 안에 저장합니다.</p>
          <p>스킬에 반영하면 공격 설정과 이펙트 연결을 저장합니다. 변경한 이펙트는 별도 에셋으로 만들어 공용 원본을 보존합니다. 실험용 대상 배치·HP·조작 기록을 본편에 적용하려면 별도의 게임 개발 작업이 필요합니다.</p>
          <p>쓰던 캐릭터 그림이나 프레임 시트가 바뀌어 확정이 막히면 화면의 이유를 확인하고 다시 요청하세요. 확정은 앱에서 직접 합니다.</p>
        </details>
      </>}
      {task === 'godot' && <details className="guide-details"><summary>Godot 창이 안 열리거나 검사에 실패한다면</summary>
        <p>게임 설정의 Godot 실행 경로와 현재 선택한 스킬·캐릭터를 확인하세요. 오류 문구와 “검사 파일 보기”의 보고서를 AI에게 함께 전달하면 어느 조건에서 달랐는지 확인할 수 있습니다.</p>
        <p>기록 검사는 수치와 판정을 대조합니다. 손·날개가 끊기는지, 공격의 준비·발동·회복이 자연스러운지는 재생 화면에서 따로 보세요. Godot 창에서 직접 조작한 입력을 앱 실험으로 가져오는 기능은 없습니다.</p>
      </details>}
      <details className="guide-details"><summary>로직 검사에서 버그 메모 남기기</summary>
        <p>위 “로직 검사”에서 장면을 고르고 “직접 해 보기” → “시도 n 저장”으로 입력을 남기세요. 이미 저장한 입력이나 입력 없는 장면은 바로 메모할 수 있습니다.</p>
        <p>입력 행의 “버그 메모” 또는 “버그 메모 추가” → “연결할 입력” → “기대했던 결과”·“실제로 일어난 일” → “메모 저장” 순서입니다. 메모를 고른 상태에서 아래 “에이전트에게 고쳐 달라고 하기”를 누르면 메모가 요청에 함께 갑니다. 자동으로 이어서 실행이 꺼져 있으면 “실행”을 누릅니다.</p>
        <p>할 일에서 결과를 검토한 뒤 로직 검사로 돌아와 R로 다시 검사하세요. 연결 입력의 최신 검사가 통과하면 “고침 확인”을 누를 수 있습니다. “고친 버그 다시 확인”은 확인한 메모들의 장면을 모아 저장 입력 전체를 검사합니다. “다시 실패”하면 “다시 열기”로 돌립니다.</p>
        <p>입력을 지워도 메모는 남습니다. “입력 연결 필요”·“입력이 없습니다”가 뜨면 먼저 입력을 연결하세요. 자동 판정 없는 장면은 고침 확인할 수 없습니다.</p>
      </details>
      <details className="guide-details"><summary>자주 막히는 상황과 다음 행동</summary>
        <div className="guide-troubles">
          <div><b>스킬이 목록에 없음</b><span>“스킬·이펙트 → 새 스킬”로 먼저 만들고, 위의 게임 선택도 확인하세요. 용암 프리셋은 Sprite Lab 예제 전용입니다.</span></div>
          <div><b>Space·방향키가 안 먹음</b><span>“직접 조작해 기록하기”을 누르고 장면을 클릭하세요. 숫자 입력 중이라면 키 입력이 그 칸에 들어갑니다.</span></div>
          <div><b>맞은 것 같은데 HP가 그대로</b><span>“공격·피격 영역 보기”로 범위를 보고 아래 접촉 기록을 확인하세요. 벽에서 소멸했는지, 무적인지, 해당 공격의 최대 타수를 이미 썼는지 구분하세요.</span></div>
          <div><b>밀림·반응이 예상과 다름</b><span>대상의 저항과 방어 상태부터 확인하세요. 자세한 피격 동작은 단일 접촉에서 연결하고 맵 전투의 경직과 구분하세요.</span></div>
          <div><b>에이전트 결과가 안 돌아옴</b><span>자동으로 이어서 실행이 꺼져 있으면 “요청” 뒤 “실행”을 누르거나 “직접 실행하기”의 지시를 AI에게 전달하세요. 다시 요청한 것도 실행해야 결과가 옵니다.</span></div>
          <div><b>확정했는데 스킬이 그대로</b><span>대상 스킬이 없는 실험은 “새 스킬로 저장”을 눌러야 합니다. 실험의 대상 배치까지 본편에 적용되지는 않습니다.</span></div>
        </div>
      </details>
    </div>
  </div>
}
