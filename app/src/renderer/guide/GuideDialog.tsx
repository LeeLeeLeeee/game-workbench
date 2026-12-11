import { useEffect, useState, type ReactNode } from 'react'
import type { McpInfo } from '../../shared/types'
import { EXAMPLE_REQUESTS, MCP_NOT_SUPPORTED, MCP_SERVER_NAME, MCP_TOOLS } from '../../shared/mcpCatalog'
import { Button, FloatingPanel, Spinner } from '../ui'
import { ConnectionDiagram, Screen, SkillDiagram, Walkthrough } from './GuideVisuals'
import { GymGuide } from './GymGuide'
import { TOPICS, type TopicId } from './guideTopics'
import './guide.css'

const time = (iso: string): string => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Copyable({ label, text, prose = false }: { label: string; text: string; prose?: boolean }) {
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('')
  const copy = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setCopied('ok') }
    catch { setCopied('fail') }
  }
  return <div className="guide-copy">
    <div className="guide-copy-head"><span className="fx-lbl">{label}</span>
      <Button onClick={() => void copy()} aria-label={`${label} 복사`}>복사</Button>
      <span className="caption" role="status">{copied === 'ok' ? '복사했습니다' : copied === 'fail' ? '직접 선택해 복사하세요.' : ''}</span></div>
    <pre className={prose ? 'guide-code guide-prose' : 'guide-code'}>{text}</pre>
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="guide-section"><h4>{title}</h4>{children}</section>
}

function Connection({ info, problem }: { info: McpInfo | null; problem: string }) {
  const [client, setClient] = useState<'claude' | 'codex'>('claude')
  const [example, setExample] = useState(0)
  if (!info) return <p role="status">{problem || <><Spinner />연결 정보를 읽는 중…</>}</p>
  const name = client === 'claude' ? 'Claude Code' : 'Codex'
  return <>
    <p className="guide-lead">AI 대화에서 “충격파 만들어줘”, “이 결과를 열어줘”라고 요청하면 앱에 반영됩니다. 처음 한 번 AI와 이 앱을 연결해야 합니다(MCP 연결).</p>
    <ConnectionDiagram />
    <Section title="1. 사용할 AI를 고르고, 연결 명령을 터미널에서 실행">
      <div className="guide-choice" role="group" aria-label="연결할 AI">
        <button type="button" aria-pressed={client === 'claude'} onClick={() => setClient('claude')}>Claude Code</button>
        <button type="button" aria-pressed={client === 'codex'} onClick={() => setClient('codex')}>Codex</button>
      </div>
      <Copyable key={client} label={`${name} 연결 명령`} text={info.commands[client]} />
      <p className="caption">이 명령은 {name}에 이 앱을 “{MCP_SERVER_NAME}”라는 이름으로 연결해 둡니다. 앱을 켜 둔 채 실행하세요.</p>
    </Section>
    <Section title="2. AI 대화에 붙여 넣고 연결 확인">
      <Copyable label={EXAMPLE_REQUESTS[0].title} text={EXAMPLE_REQUESTS[0].text} prose />
      <div className="guide-status" aria-label="실제 연결 상태">
        <span className="guide-status-dot" data-ready={info.bridge.state === 'listening'} />
        <div><b>{info.bridge.state === 'listening' ? '앱은 요청 받을 준비됨' : info.bridge.state === 'failed' ? '앱 연결 시작 실패' : '앱 연결 준비 중'}</b>
          <span>{info.lastCall ? `${time(info.lastCall.at)} · ${info.lastCall.tool} · ${info.lastCall.ok ? '성공' : '실패 · 이유는 AI 대화에 나옵니다'}` : 'AI 호출 기록이 아직 없습니다. 위 요청이 도착해야 실제 연결을 확인할 수 있습니다.'}</span>
          {info.bridge.problem && <span>{info.bridge.problem}</span>}</div>
      </div>
    </Section>
    <Section title="3. 해 보고 싶은 요청 복사">
      <label className="guide-example"><span>예시 요청</span><select className="input" aria-label="예시 요청" value={example} onChange={(event) => setExample(Number(event.target.value))}>
        {EXAMPLE_REQUESTS.slice(1).map((item, n) => <option key={item.title} value={n}>{item.title}</option>)}
      </select></label>
      <Copyable key={example} label={EXAMPLE_REQUESTS[example + 1].title} text={EXAMPLE_REQUESTS[example + 1].text} prose />
    </Section>
    <details className="guide-details"><summary>연결이 안 될 때 · 빌드와 확인 명령</summary>
      <p>앱이 켜져 있는지 확인하세요. 코드나 폴더 위치가 바뀌었다면 빌드하고 연결 명령을 다시 실행합니다.</p>
      <p>{info.server.built ? 'MCP 서버 파일 있음' : 'MCP 서버 파일 없음 — 먼저 아래 빌드 실행'}</p>
      <Copyable label="터미널에서 앱 실행" text={info.commands.start} />
      <Copyable label="빌드" text={info.commands.build} />
      <Copyable label={`${name} 확인`} text={client === 'claude' ? info.commands.claudeCheck : info.commands.codexCheck} />
      <p className="caption">같은 이름이 이미 있으면 claude mcp remove workbench 또는 codex mcp remove workbench 후 다시 연결하세요.</p>
      <dl className="guide-dl"><dt>서버 파일</dt><dd className="guide-path mono">{info.server.script}</dd><dt>앱 연결 정보</dt><dd className="guide-path mono">{info.discoveryFile}</dd></dl>
      <p className="caption">연결 명령의 --user-data가 이 연결 정보 파일의 폴더와 같아야 합니다. 앱 재시작 시 AI가 새 연결 정보를 읽습니다.</p>
    </details>
    <details className="guide-details"><summary>AI가 이 앱에서 할 수 있는 일 · {MCP_TOOLS.length}가지</summary>
      <table className="guide-table"><tbody>{MCP_TOOLS.map((tool) => <tr key={tool.name}><th scope="row">{tool.title}<small className="mono">{tool.name}</small></th><td>{tool.summary}</td></tr>)}</tbody></table>
      <ul className="guide-list">{MCP_NOT_SUPPORTED.map((item) => <li key={item}>{item}</li>)}</ul>
    </details>
  </>
}

/**
 * The guide floats over the app (2026-11-17), so its steps can be followed on the real screen. Its own keys stay in it
 * (isolateKeys): the screen's shortcuts never see them.
 */
export function GuideDialog({ onClose, request = { topic: 'start' } }: {
  onClose: () => void
  /** Where to open; a new request (전체 가이드 열기 again, maybe from another screen) moves an open guide there. */
  request?: { topic: TopicId }
}) {
  const [topic, setTopic] = useState<TopicId>(request.topic)
  useEffect(() => setTopic(request.topic), [request])
  const [info, setInfo] = useState<McpInfo | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let alive = true
    const load = (): void => {
      window.wb.getMcpInfo().then((next) => { if (alive) { setInfo(next); setProblem('') } }, (error: unknown) => { if (alive) setProblem(error instanceof Error ? error.message : String(error)) })
    }
    load()
    const timer = window.setInterval(load, 2000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  const content: Record<TopicId, ReactNode> = {
    start: <>
      <p className="guide-lead">위 메뉴는 할 일 · 에셋 · 방 · 스킬·이펙트 · 로직 검사 · 정리입니다. 게임을 고르고 에셋 카드를 여세요. 화면 아래 번호를 누르면 그 부분을 크게 봅니다.</p>
      <Screen name="library" description="위 메뉴, 게임 선택과 에셋 카드 위치" />
      <div className="guide-routes" aria-label="하고 싶은 작업">
        <button type="button" onClick={() => setTopic('make')}><b>aixel에서 그림 만들기</b><span>aixel에서 게임에 보내기 → 에셋 → aixel에서 가져오기</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('motion')}><b>동작 확인·추가</b><span>에셋 → 캐릭터 카드 → 동작 · 프레임이 하는 일</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('skill')}><b>이펙트·공격 조합</b><span>스킬·이펙트 → 새 이펙트 → 새 스킬</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('gym')}><b>타격감 다듬기</b><span>스킬 화면 → 에이전트와 다듬기 → 확정</span><span aria-hidden="true">→</span></button>
      </div>
      <p className="caption">게임이 없다면 상단 ‘게임’ 옆 + 버튼으로 게임 폴더를 추가하세요. 이 가이드의 화면은 예제 데이터이며 현재 게임을 바꾸지 않습니다.</p>
    </>,
    make: <>
      <p className="guide-lead">캐릭터, 동작, 아이템과 방에 넣을 재료는 aixel에서 만듭니다. aixel에서 그림을 확정하고 게임에 보낸 뒤, 이 앱에서 가져오세요.</p>
      <Walkthrough steps={[
        { title: '게임에 가져오기', screen: 'aixel-import', action: '게임을 고르고 에셋 화면의 “aixel에서 가져오기”를 누르세요. 처음에는 “라이브러리 고르기”로 aixel 폴더를 연결합니다.', result: '라이브러리에서 에셋을 고르면 설치할 판과 게임에서 바뀔 값이 보입니다. 같은 에셋의 다음 판은 기존 등록 위치에 적용됩니다.' }
      ]} />
    </>,
    room: <>
      <p className="guide-lead">“방”에서 이름, 크기와 재료를 고르고 새 방을 만드세요. 밑그림과 디자인을 확인한 뒤 배치를 고쳐 방을 등록할 수 있습니다.</p>
      <Screen name="room-new" description="방 목록의 새 방 설정" />
      <p>등록한 방을 게임에서 열려면 Godot의 방 장면을 연결하세요.</p>
      <ol>
        <li>Gym을 이미 켰다면 2번부터 진행하세요. 로직 검사 → 게임과 연결에서 검사 애드온 파일이 없으면 ‘검사 애드온 넣기’를 누르세요. ‘Godot 편집기 열기’를 누르고, 프로젝트 설정 → 플러그인에서 Gym을 켜세요. 앱으로 돌아와 ‘다시 확인’을 누르세요.</li>
        <li>로직 검사의 ‘게임과 연결’에서 ‘실행 애드온 넣기’를 눌러 <code>addons/workbench_play</code>를 게임에 넣으세요.</li>
        <li>Godot에서 방 장면의 <code>Node2D</code>에 <code>addons/workbench_play/map.gd</code>를 연결하세요. 게임 코드에서 <code>open()</code>을 부를 때 <code>map.json</code>이 있는 방 폴더를 넘기세요. 게임의 이동 코드가 방의 통행 규칙이나 충돌을 사용하도록 이으세요.</li>
        <li>실제 게임에서 방을 열어 벽·빛·통행을 확인하세요. 확인한 방 형식만 게임 폴더의 <code>workbench-map.json</code>에 표시하세요. 맵 2판과 3판을 모두 확인했다면 <code>{'{"version":1,"maps":[2,3]}'}</code>을 적으세요.</li>
      </ol>
    </>,
    motion: <>
      <p className="guide-lead">재생만 보지 말고, 각 프레임이 하려는 동작과 기준 그림이 맞는지 함께 보세요.</p>
      <Walkthrough steps={[
        { title: '프레임 살펴보기', screen: 'character', action: '에셋 → 캐릭터 카드 → 왼쪽 동작 → 아래 프레임을 고르세요.', result: '현재 프레임의 의도와 다음 변화, 기준 그림을 비교할 수 있습니다. 재생·정지를 번갈아 보세요.' }
      ]} />
      <div className="guide-checks"><span><b>기준 그림</b> 얼굴·손·몸의 특징 유지</span><span><b>프레임이 하는 일</b> 준비 → 행동 → 회복 연결</span><span><b>재생</b> 끊김·누락·반복 연결 확인</span></div>
      <p className="caption">그림을 고치거나 동작을 추가하려면 카드에 적힌 aixel 에셋 ID로 aixel에서 여세요. 아직 aixel로 옮기지 않은 캐릭터는 먼저 이전하세요.</p>
    </>,
    skill: <>
      <p className="guide-lead">이펙트는 재사용할 모양, 스킬은 그 모양을 공격의 어느 순간에 붙일지 정하는 조합입니다.</p>
      <Walkthrough steps={[
        { title: '이펙트 만들기', screen: 'effect', action: '“스킬·이펙트” → “새 이펙트”에서 시작 모양을 고르고 “이펙트 만들기”를 누르세요.', result: '이펙트 화면이 열립니다. 값을 바꾸면 바로 저장되고, 여러 스킬에서 다시 씁니다. PNG 프레임 시트도 가져올 수 있습니다. 이펙트의 Aseprite 원본이 있으면 이펙트 화면에서 열 수 있습니다.' },
        { title: '스킬에 연결', screen: 'skill', action: '“새 스킬”에서 캐릭터·동작을 고르고 “스킬 만들기”를 누르세요. “모든 값 펼치기”에서 맞는 프레임을 고르고 “이펙트 붙이기”로 이펙트를 붙이세요.', result: '공격 동작의 어느 순간·위치에 이펙트가 나올지 정해집니다.' },
        { title: '맞혀 보기', screen: 'skill-preview', action: '스킬 화면 위의 “앱에서 미리 보기”로 공격자와 피격자를 재생하세요. “맵에서 싸워 보기”는 맵에서 대상에게 쏴 봅니다.', result: '타격 정지·밀림·피해량은 “값 직접 고치기”에서 바로 바꿉니다. 에이전트에게 맡기려면 “에이전트와 다듬기”에 적으세요.' }
      ]} />
      <Section title="저장한 것들은 이렇게 연결됩니다"><SkillDiagram /></Section>
      <p className="caption">이펙트 하나를 여러 스킬에 붙일 수 있습니다. 이펙트를 고치면 그것을 쓰는 스킬이 모두 바뀌니, 이펙트 화면에서 그 이펙트를 쓰는 스킬을 먼저 보세요.</p>
      <Section title="소리 가져와 붙이기">
        <p>“에셋” → “소리 가져오기”에서 WAV·OGG를 고르세요. 소리 화면에서 파형·길이·앞 무음·최대 크기를 보고 “재생”으로 들어 봅니다. 이름과 “반복 재생”을 바꾼 뒤 “저장”하세요.</p>
        <p>스킬의 “값 직접 고치기” → “모든 값 펼치기” → “추가할 소리”를 고르고 “소리 붙이기”를 누르세요. 처음에는 “맞는 순간 / 맞았을 때”입니다. “앱에서 미리 보기”의 “붙인 소리 듣기”를 켜고 재생하세요. 게임과 연결한 스킬은 게임에서 쓸 때도 붙인 소리가 함께 납니다. 새로 가져온 소리가 게임에서 들리지 않으면 Godot 에디터로 게임을 한 번 열어 가져오기를 마치세요.</p>
      </Section>
    </>,
    gym: <GymGuide />,
    ai: <Connection info={info} problem={problem} />,
    help: <>
      <p className="guide-lead">지금 보이는 상태에서 다음 버튼을 찾으세요.</p>
      <div className="guide-troubles">
        <div><b>게임·에셋이 안 보임</b><span>상단 ‘게임’ 선택을 확인하고, 옆 + 버튼으로 게임 폴더를 추가하세요. 종류·검색 필터도 확인하세요.</span></div>
        <div><b>요청을 저장했는데 그대로임</b><span>자동으로 이어서 실행이 꺼져 있으면 저장·복사만으로는 시작되지 않습니다. “실행”을 누르거나, ‘직접 실행하기’의 작업 지시를 Codex·Claude 대화에 붙여 넣고 실행 요청.</span></div>
        <div><b>방 디자인 확인 뒤 다음 단계가 안 감</b><span>방 화면에서 디자인을 고르세요. 자동으로 이어서 실행이 꺼져 있으면 “실행”을 누르거나 ‘직접 실행하기’의 지시를 복사하세요.</span></div>
        <div><b>스킬 확정이 안 됨</b><span>“이 값으로 확정” 옆에 나온 이유를 확인하세요. 쓰던 그림이 바뀌었다면 다시 요청하세요. 확정하면 스킬 파일에 바로 반영됩니다.</span></div>
        <div><b>AI가 화면을 못 열거나 저장을 거절함</b><span>저장하지 않은 편집은 먼저 저장하고, 게임 설정 같은 열린 창은 닫은 뒤 다시 요청하세요.</span></div>
        <div><b>AI 연결이 안 됨</b><span>앱을 켜 두고 ‘AI와 연결하기’에서 연결 상태·빌드·확인 명령을 확인하세요.</span><button type="button" onClick={() => setTopic('ai')}>연결 안내로 →</button></div>
      </div>
      <details className="guide-details"><summary>작업 오류 · 기록 위치 · 보존 규칙</summary>
        <p>AI가 오류라고 해도 파일은 이미 바뀌었을 수 있습니다. AI에게 “결과가 저장됐는지 확인해 줘”라고 먼저 물어보세요. 저장된 결과를 고치려면 다시 요청합니다.</p>
        <dl className="guide-dl"><dt>이펙트</dt><dd className="mono">assets/effects/&lt;id&gt;/</dd><dt>소리</dt><dd className="mono">assets/sounds/&lt;id&gt;/</dd><dt>스킬</dt><dd className="mono">assets/skills/&lt;id&gt;/</dd><dt>버그 메모</dt><dd className="mono">gym/bugs/&lt;id&gt;.json</dd><dt>Gym 실험</dt><dd className="mono">gym/experiments/&lt;id&gt;/</dd></dl>
        <p>모두 게임 폴더 안에 있습니다. 이전 결과는 덮어쓰지 않습니다. AI는 이 앱을 통해 게임에 넣은 캐릭터의 그림과 Aseprite 파일을 바꾸지 못합니다. 확정과 ‘게임에 넣기’는 내가 앱에서 합니다.</p>
      </details>
    </>
  }
  const title = TOPICS.find((item) => item.id === topic)?.label
  return <FloatingPanel id="user-guide" title="사용자 가이드" onClose={onClose} isolateKeys autoFocus className="guide" minWidth={420} minHeight={320}
    size={{ width: Math.min(880, window.innerWidth - 48), height: Math.min(640, window.innerHeight - 80) }}>
    <div className="guide-body"><nav className="guide-toc" aria-label="가이드 목차">
      {TOPICS.map((item, n) => <button key={item.id} type="button" className="guide-topic" aria-current={topic === item.id ? 'true' : undefined} onClick={() => setTopic(item.id)}><span className="guide-num">{n + 1}</span>{item.label}</button>)}
      <span className="guide-toc-hint">번호를 누르면 화면 확대<br />단계 버튼으로 앞뒤 이동</span>
    </nav>
      <article key={topic} className="guide-content" aria-label={title}><h3 className="guide-topic-title">{title}</h3>{content[topic]}</article>
    </div>
  </FloatingPanel>
}
