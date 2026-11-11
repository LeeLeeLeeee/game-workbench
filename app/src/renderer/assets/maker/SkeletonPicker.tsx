import { useEffect, useId, useMemo, useState } from 'react'
import { projectSide } from '../../../shared/maker/projection'
import type { Skeleton } from '../../../shared/maker/skeleton3d'
import { ASSET_NAME, type CharacterStart } from '../../../shared/maker/spec'
import { TEMPLATE_CARDS, generateSkeleton, templateById, type TemplateId } from '../../../shared/maker/templates'
import type { PresetView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import { SkeletonFacts, StickCanvas } from './StickCanvas'

type Choice = { kind: 'template'; id: TemplateId } | { kind: 'preset'; preset: PresetView }

function startOf(choice: Choice): CharacterStart {
  if (choice.kind === 'template') return { kind: 'template', template: choice.id }
  return { kind: 'preset', name: choice.preset.name }
}

function TemplateFigure({ skeleton, box, label }: { skeleton: Skeleton; box: number; label: string }) {
  const side = useMemo(() => projectSide(skeleton), [skeleton])
  return <StickCanvas skeleton={side} box={box} label={label} />
}

/** 뼈대 고르기: name + one of the 5 templates or a saved skeleton (내 뼈대). makerCreate writes spec.json. */
export function SkeletonPicker({ gameId, onCreated }: { gameId: string; onCreated: (char: string) => void }) {
  const [name, setName] = useState('')
  const [choice, setChoice] = useState<Choice>({ kind: 'template', id: 'small' })
  const [presets, setPresets] = useState<PresetView[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const nameId = useId()
  const nameNote = useId()

  useEffect(() => {
    let alive = true
    window.wb.makerPresets(gameId).then(
      (list) => {
        if (alive) setPresets(list)
      },
      (e: unknown) => {
        if (alive) setProblems([errorText(e)])
      }
    )
    return () => {
      alive = false
    }
  }, [gameId])

  const start = startOf(choice)
  const skeleton = useMemo(() => (choice.kind === 'template' ? generateSkeleton(choice.id) : choice.preset.skeleton), [choice])
  const side = useMemo(() => projectSide(skeleton), [skeleton])
  const pickedName = choice.kind === 'template' ? (templateById(choice.id)?.label ?? '') : choice.preset.label
  const nameOk = ASSET_NAME.test(name)

  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerCreate(gameId, name, { kind: 'character', start })
      if (result.ok) {
        onCreated(name)
        return
      }
      setProblems(result.problems.map((p) => p.message))
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="mk-bar">
        <p role="status">시작할 뼈대를 고르세요. 다음 화면에서 관절과 뼈를 자유롭게 고칩니다. 고른 뼈대: {pickedName}</p>
        <Button
          variant="primary"
          disabled={!nameOk || busy}
          disabledReason={nameOk ? null : '이름을 적으면 켜집니다'}
          onClick={() => void create()}
        >
          이 뼈대로 시작
          <Icon name="chevronRight" />
        </Button>
      </div>

      <div className="mk-field mk-name">
        <label htmlFor={nameId}>이름</label>
        <input
          id={nameId}
          className="input mono"
          value={name}
          placeholder="goblin_sword"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={nameNote}
          aria-invalid={name !== '' && !nameOk}
          onChange={(e) => {
            setName(e.target.value)
            setProblems([])
          }}
        />
        <span id={nameNote} className="caption">
          {name !== '' && !nameOk ? '영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 써서 2–32자로 짓습니다.' : `art/make/${name || '…'}/ 폴더에 만듭니다.`}
        </span>
      </div>
      {problems.length > 0 && (
        <div role="alert" className="mk-problems">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      <div className="mk-split">
        <section aria-label="기본 뼈대" className="mk-cards">
          {TEMPLATE_CARDS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="mk-card"
              aria-pressed={choice.kind === 'template' && choice.id === t.id}
              onClick={() => setChoice({ kind: 'template', id: t.id })}
            >
              <span className="mk-card-figure">
                <TemplateFigure skeleton={generateSkeleton(t.id)} box={120} label={`${t.label} 뼈대`} />
              </span>
              <span className="mk-card-name">{t.label}</span>
              <span className="caption">{t.line}</span>
            </button>
          ))}
        </section>

        <div className="side-stack">
          <section aria-label={`${pickedName} 뼈대로 정해지는 것`} className="panel">
            <div className="panel-head">
              <span className="eyebrow">{pickedName} 뼈대로 정해지는 것</span>
            </div>
            <p className="caption">다음 화면에서 관절과 뼈를 고칠 수 있습니다.</p>
            <SkeletonFacts skeleton={side} />
          </section>

          <section aria-label="내 뼈대" className="panel">
            <div className="panel-head">
              <span className="eyebrow">내 뼈대</span>
              <span className="caption">{presets.length}개</span>
            </div>
            {presets.length === 0 && <p className="caption">뼈대 편집 화면에서 ‘내 뼈대로 저장’하면 여기에 보입니다.</p>}
            {presets.map((p) => {
              const t = templateById(p.skeleton.from.template)
              const picked = choice.kind === 'preset' && choice.preset.name === p.name
              return (
                <div key={p.name} className="mk-preset">
                  <span className="thumb">{p.problems.length === 0 && <TemplateFigure skeleton={p.skeleton} box={40} label={`${p.label} 뼈대`} />}</span>
                  <span className="mk-preset-text">
                    <span>{p.label}</span>
                    <span className="caption">
                      {t?.label ?? p.skeleton.from.template}
                      {p.problems.length > 0 && ` · ${p.problems[0].message}`}
                    </span>
                  </span>
                  <Button pressed={picked} disabled={p.problems.length > 0} onClick={() => setChoice({ kind: 'preset', preset: p })}>
                    이 뼈대로
                  </Button>
                </div>
              )
            })}
          </section>
        </div>
      </div>
    </>
  )
}
