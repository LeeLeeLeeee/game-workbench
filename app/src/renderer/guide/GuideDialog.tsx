import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { McpInfo } from '../../shared/types'
import { EXAMPLE_REQUESTS, MCP_NOT_SUPPORTED, MCP_SERVER_NAME, MCP_TOOLS } from '../../shared/mcpCatalog'
import { Button, Icon } from '../ui'
import { ConnectionDiagram, HandoffDiagram, Screen, SkillDiagram, Walkthrough } from './GuideVisuals'
import { GymGuide } from './GymGuide'
import './guide.css'

const TOPICS = [
  { id: 'start', label: '화면 둘러보기' },
  { id: 'make', label: '그림 만들기' },
  { id: 'motion', label: '동작 확인·추가' },
  { id: 'skill', label: '이펙트와 스킬' },
  { id: 'gym', label: 'Gym에서 개선하기' },
  { id: 'ai', label: 'AI와 연결하기' },
  { id: 'help', label: '막혔을 때' }
] as const
type TopicId = (typeof TOPICS)[number]['id']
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
  if (!info) return <p role="status">{problem || '연결 정보를 읽는 중…'}</p>
  const name = client === 'claude' ? 'Claude Code' : 'Codex'
  return <>
    <p className="guide-lead">AI 대화에서 “충격파 만들어줘”, “이 시도를 열어줘”라고 요청하면 앱에 반영됩니다. 처음 한 번 MCP 연결이 필요합니다.</p>
    <ConnectionDiagram />
    <Section title="1. 사용할 AI를 고르고, 연결 명령을 터미널에서 실행">
      <div className="guide-choice" role="group" aria-label="연결할 AI">
        <button type="button" aria-pressed={client === 'claude'} onClick={() => setClient('claude')}>Claude Code</button>
        <button type="button" aria-pressed={client === 'codex'} onClick={() => setClient('codex')}>Codex</button>
      </div>
      <Copyable key={client} label={`${name} 연결 명령`} text={info.commands[client]} />
      <p className="caption">{name} 사용자 설정에 서버 “{MCP_SERVER_NAME}”를 추가합니다. 앱을 켜 둔 채 실행하고, AI에서 서버 목록을 다시 불러오세요.</p>
    </Section>
    <Section title="2. AI 대화에 붙여 넣고 연결 확인">
      <Copyable label={EXAMPLE_REQUESTS[0].title} text={EXAMPLE_REQUESTS[0].text} prose />
      <div className="guide-status" aria-label="실제 연결 상태">
        <span className="guide-status-dot" data-ready={info.bridge.state === 'listening'} />
        <div><b>{info.bridge.state === 'listening' ? '앱은 요청 받을 준비됨' : info.bridge.state === 'failed' ? '앱 연결 시작 실패' : '앱 연결 준비 중'}</b>
          <span>{info.lastCall ? `${time(info.lastCall.at)} · ${info.lastCall.tool} · ${info.lastCall.ok ? '성공' : '실패 — AI에게 이유 전달됨'}` : 'AI 호출 기록이 아직 없습니다. 위 요청이 도착해야 실제 연결을 확인할 수 있습니다.'}</span>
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
    <details className="guide-details"><summary>AI가 제어할 수 있는 범위 · 도구 {MCP_TOOLS.length}개</summary>
      <table className="guide-table"><tbody>{MCP_TOOLS.map((tool) => <tr key={tool.name}><th scope="row">{tool.title}<small className="mono">{tool.name}</small></th><td>{tool.summary}</td></tr>)}</tbody></table>
      <ul className="guide-list">{MCP_NOT_SUPPORTED.map((item) => <li key={item}>{item}</li>)}</ul>
    </details>
  </>
}

export function GuideDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [topic, setTopic] = useState<TopicId>('start')
  const [info, setInfo] = useState<McpInfo | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal() }, [])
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
      <p className="guide-lead">상단에서 게임을 고르고 에셋 카드를 여세요. 화면 아래 번호를 누르면 그 부분을 확대해서 볼 수 있습니다.</p>
      <Screen name="library" description="에셋 라이브러리의 게임 선택, 새 에셋 버튼, 종류 필터와 에셋 카드 위치" />
      <div className="guide-routes" aria-label="하고 싶은 작업">
        <button type="button" onClick={() => setTopic('make')}><b>새 그림 만들기</b><span>새 에셋 → 종류 선택 → 제작</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('motion')}><b>동작 확인·추가</b><span>캐릭터 카드 → 동작 · 프레임 의도</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('skill')}><b>이펙트·공격 조합</b><span>이펙트 저장 → 스킬에 연결</span><span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => setTopic('gym')}><b>타격감 개선·비교</b><span>Gym → 실험 → 피드백 · 채택</span><span aria-hidden="true">→</span></button>
      </div>
      <p className="caption">게임이 없다면 상단 ‘게임’ 옆 + 버튼으로 게임 폴더를 추가하세요. 이 가이드의 화면은 예제 데이터이며 현재 게임을 바꾸지 않습니다.</p>
    </>,
    make: <>
      <p className="guide-lead">예: 초록 망토 기사를 만들기. 단계 버튼을 누르며 실제 화면을 따라가세요.</p>
      <Walkthrough steps={[
        { title: '종류 고르기', screen: 'kinds', action: '에셋 → 새 에셋 → 캐릭터를 누르세요.', result: '캐릭터의 이름과 기본 뼈대를 정하는 화면이 열립니다.' },
        { title: '몸의 기준', screen: 'setup', action: '이름·기본 뼈대를 정하고 “이 뼈대로 시작”을 누르세요.', result: '이 캐릭터의 제작 기준을 정할 수 있습니다. 아이템·배경 종류에는 캐릭터 뼈대가 없습니다.' },
        { title: '그림체·요청', screen: 'criteria', action: '설명·팔레트·그림체를 고른 뒤 “요청 만들기” → “요청 저장”을 누르세요.', result: '에이전트에게 전달할 요청이 저장됩니다. 아직 그림을 만드는 중은 아닙니다.' },
        { title: 'AI에 전달', screen: 'handoff', action: '“작업 지시 복사”를 눌러 Codex·Claude 대화에 붙여 넣고 실행을 요청하세요.', result: '작업 뒤 “제작 보기”에서 후보와 결과를 직접 확인합니다. 터미널을 쓰면 해당 AI 명령을 복사하세요.' }
      ]} />
      <Section title="앱 밖에서는 이렇게 이어집니다"><HandoffDiagram /></Section>
      <p className="caption">디자인 후보·픽셀 그림·부위 같은 확인 지점에서 직접 확정하고, ‘실행하기’의 지시를 다시 전달합니다. 마지막 확인과 등록까지 마치면 등록 에셋 카드에서 사용합니다.</p>
    </>,
    motion: <>
      <p className="guide-lead">재생만 보지 말고, 각 프레임이 하려는 동작과 기준 그림이 맞는지 함께 보세요.</p>
      <Walkthrough steps={[
        { title: '프레임 살펴보기', screen: 'character', action: '캐릭터 카드 → 왼쪽 동작 → 아래 프레임을 고르세요.', result: '현재 프레임의 의도와 다음 변화, 기준 그림을 비교할 수 있습니다. 재생·정지를 번갈아 보세요.' },
        { title: '새 동작 요청', screen: 'animation', action: '“애니메이션 만들기”에서 기준 동작·프레임을 고르고 만들 동작을 요청하세요.', result: '이 캐릭터를 기준으로 새 동작을 만드는 지시가 준비됩니다. 지시를 AI에 전달하고, 결과를 재생 검토한 뒤 등록하세요.' }
      ]} />
      <div className="guide-checks"><span><b>기준 그림</b> 얼굴·손·몸의 특징 유지</span><span><b>프레임 의도</b> 준비 → 행동 → 회복 연결</span><span><b>재생</b> 끊김·누락·반복 연결 확인</span></div>
      <p className="caption">그림을 직접 손보려면 ‘Aseprite로 열기’를 사용하세요. 새 동작을 검토하는 동안 등록 원본과 기존 동작은 보존합니다.</p>
    </>,
    skill: <>
      <p className="guide-lead">이펙트는 재사용할 모양, 스킬은 그 모양을 공격의 어느 순간에 붙일지 정하는 조합입니다.</p>
      <Walkthrough steps={[
        { title: '이펙트 저장', screen: 'effect', action: '새 에셋 → 이펙트에서 종류를 고르고, 색·크기·시간을 조절해 저장하세요.', result: '충격파·먼지·반짝임·잔상 등을 여러 스킬에서 다시 쓸 수 있습니다. PNG 프레임 시트도 가져올 수 있습니다.' },
        { title: '스킬에 연결', screen: 'skill', action: '새 에셋 → 스킬에서 캐릭터·동작을 고르고, 맞는 프레임과 이펙트 참조를 정해 저장하세요.', result: '공격 동작의 어느 시점·위치에 이펙트가 나올지 정해집니다. “Gym에서 시험”으로 이동하세요.' },
        { title: '공격자·피격자', screen: 'free', action: '스킬과 피격자를 고르고 정지·흔들림 등을 바꿔 A/B로 재생하세요.', result: '공격자·동작·맞는 프레임은 스킬에서 읽습니다. 과정을 남기려면 “이 조건으로 Gym 실험 만들기”를 누르세요.' }
      ]} />
      <Section title="저장한 것들은 이렇게 연결됩니다"><SkillDiagram /></Section>
      <p className="caption">같은 이펙트를 여러 스킬이 참조할 수 있습니다. 공용 이펙트를 고칠 때는 사용처를 확인하세요.</p>
    </>,
    gym: <GymGuide />,
    ai: <Connection info={info} problem={problem} />,
    help: <>
      <p className="guide-lead">지금 보이는 상태에서 다음 버튼을 찾으세요.</p>
      <div className="guide-troubles">
        <div><b>게임·에셋이 안 보임</b><span>상단 ‘게임’ 선택을 확인하고, 옆 + 버튼으로 게임 폴더를 추가하세요. 종류·검색 필터도 확인하세요.</span></div>
        <div><b>요청을 저장했는데 그대로임</b><span>‘작업 지시 복사’ → Codex·Claude 대화에 붙여 넣고 실행 요청. 저장·복사만으로 작업이 시작되지는 않습니다.</span></div>
        <div><b>그림 확인 뒤 다음 단계가 안 감</b><span>앱에서 결과를 확정한 뒤 ‘실행하기’의 새 지시를 복사해 AI에게 이어서 실행해 달라고 하세요.</span></div>
        <div><b>실험 채택·반영이 안 됨</b><span>버튼 옆에 표시된 이유를 확인하세요. 기준 캐릭터나 시트가 바뀌었다면 새 시도를 만드세요. 채택과 스킬 반영은 별도입니다.</span></div>
        <div><b>AI가 화면을 못 열거나 저장을 거절함</b><span>저장하지 않은 편집은 먼저 저장하고, 게임 설정 같은 열린 창은 닫은 뒤 다시 요청하세요.</span></div>
        <div><b>AI 연결이 안 됨</b><span>앱을 켜 두고 ‘AI와 연결하기’에서 연결 상태·빌드·확인 명령을 확인하세요.</span><button type="button" onClick={() => setTopic('ai')}>연결 안내로 →</button></div>
      </div>
      <details className="guide-details"><summary>작업 오류 · 기록 위치 · 보존 규칙</summary>
        <p>오류여도 파일이 이미 바뀌었을 수 있습니다. AI에게 시도 상태와 결과가 저장됐는지 먼저 조회하도록 요청하세요. 저장된 결과를 고치려면 새 시도를 만듭니다.</p>
        <dl className="guide-dl"><dt>이펙트</dt><dd className="mono">assets/effects/&lt;id&gt;/</dd><dt>스킬</dt><dd className="mono">assets/skills/&lt;id&gt;/</dd><dt>Gym 실험</dt><dd className="mono">gym/experiments/&lt;id&gt;/</dd></dl>
        <p>모두 게임 폴더 안에 있습니다. 이전 시도는 덮어쓰지 않습니다. AI 앱 제어는 등록 캐릭터의 그림·Aseprite 원본을 바꾸지 않으며, 채택·스킬 반영·등록은 사용자가 앱에서 합니다.</p>
      </details>
    </>
  }
  const title = TOPICS.find((item) => item.id === topic)?.label
  return <dialog ref={ref} className="guide" aria-labelledby={`${id}-title`} onClose={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <div className="guide-head"><div><div className="eyebrow">Workbench · 화면으로 따라 하기</div><h2 id={`${id}-title`} className="h-section">사용자 가이드</h2></div>
      <Button variant="icon" aria-label="가이드 닫기" icon={<Icon name="close" size={18} />} onClick={() => ref.current?.close()} /></div>
    <div className="guide-body"><nav className="guide-toc" aria-label="가이드 목차">
      {TOPICS.map((item, n) => <button key={item.id} type="button" className="guide-topic" aria-current={topic === item.id ? 'true' : undefined} onClick={() => setTopic(item.id)}><span className="guide-num">{n + 1}</span>{item.label}</button>)}
      <span className="guide-toc-hint">번호를 누르면 화면 확대<br />단계 버튼으로 앞뒤 이동</span>
    </nav>
      <article key={topic} className="guide-content" aria-label={title}><h3 className="guide-topic-title">{title}</h3>{content[topic]}</article>
    </div>
  </dialog>
}
