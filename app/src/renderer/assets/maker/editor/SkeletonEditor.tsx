import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { heldObjectHint } from '../../../../shared/maker/spec'
import { wantsParts } from '../../../../shared/maker/steps'
import { projectSide } from '../../../../shared/maker/projection'
import { groundJoints, moveJoint, pairsAgree, setParent, validateSkeleton, type CheckProblem } from '../../../../shared/maker/skeleton3d'
import { generateSkeletonAtHeight, templateById } from '../../../../shared/maker/templates'
import type { Quat, Vec3 } from '../../../../shared/maker/vec3'
import type { CharacterMakerView } from '../../../../shared/types'
import { errorText, isEditableTarget } from '../../../input'
import { Button } from '../../../ui'
import { boneColours, type ColourMode } from '../boneColours'
import { limbRadius, placeBone } from '../placeBone'
import { partLabel, type EditMode, type JointRef } from '../helpers'
import { createGlHub } from '../viewport/glHub'
import type { PreviewView, ViewId } from '../viewport/look'
import { SkeletonCanvas3D } from '../viewport/SkeletonCanvas3D'
import { SkeletonOrthoPreview } from '../viewport/SkeletonOrthoPreview'
import { BodySlidersTab } from './BodySlidersTab'
import { BoneInspector } from './BoneInspector'
import { BoneTree } from './BoneTree'
import { aimed, turned } from './edits'
import { usePoseMenu } from './PoseMenu'
import { SkeletonBar } from './SkeletonBar'
import { SkeletonToolbar } from './SkeletonToolbar'
import { said, useSkeletonHistory } from './useSkeletonHistory'
import { StageFoot } from './StageFoot'
import { useWorkHeight } from './useWorkHeight'
import { ValidationTab } from './ValidationTab'

/** 2D previews beside the 3D screen, top to bottom; 옆 is the side view image_gen gets. */
const PREVIEWS: PreviewView[] = ['front', 'side', 'back']
type PanelTab = 'bone' | 'body' | 'check'
const TABS: { id: PanelTab; label: string }[] = [
  { id: 'bone', label: '선택한 뼈' },
  { id: 'body', label: '체형' },
  { id: 'check', label: '고칠 것' }
]
/** Said after a pose that is not the assembly pose. */
const NOT_ASSEMBLY = '이 자세는 팔다리가 몸통과 겹쳐서, 나중에 부위를 나누기 어려울 수 있습니다.'

interface EditorProps {
  gameId: string
  view: CharacterMakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  /** The save line, held by DetailSettings so 만들기 시작 waits for it too; resolves to whether the last save went through. */
  saving: MutableRefObject<Promise<boolean>>
  onNext: () => void
  /** A new number above 0: 뼈대 고치기 starts at once, when it can (DetailSettings' change). */
  changeAsk?: number
  /** The bone to pick whenever `n` changes (DetailSettings' openBone): 구조, 선택한 뼈 open. */
  pickAsk?: { bone: string; n: number } | null
}

/**
 * 뼈대 편집 (MakeTune.dc.html): every change goes through the skeleton3d edits and is saved (makerSaveSkeleton) when it
 * is let go. Drags and sliders show a draft first. 되돌리기/다시 keep the last skeletons in this screen only.
 */
export function SkeletonEditor({ gameId, view, onSaved, saving, onNext, changeAsk = 0, pickAsk = null }: EditorProps) {
  const parts = wantsParts(view.spec)
  const partWarning = parts ? ` ${NOT_ASSEMBLY}` : ''
  const hist = useSkeletonHistory({ gameId, view, onSaved, saving, changeAsk })
  const { present, shown, locked, apply, setNote } = hist
  /** The editor's one WebGL renderer, for the 3D screen and its three previews. */
  const [gl] = useState(createGlHub)
  const [mode, setMode] = useState<EditMode>('build')
  const [picked, setPicked] = useState<JointRef>({ bone: view.spec.skeleton.bones[0].name, end: 'head' })
  // 대칭 편집 is a 구조 tool: in 자세 a mirror turn about z is the same turn, so the far limb would land on the near one
  // and undo the assembly spread.
  // Twins set differently from each other (a far leg moved by hand): 대칭 편집 starts off, or it bends them (2026-11-22).
  const [mirror, setMirror] = useState(() => pairsAgree(view.spec.skeleton))
  /** Said in the tool line until 대칭 편집 is pressed: why it started off. */
  const [mirrorOffSaid, setMirrorOffSaid] = useState(() => !pairsAgree(view.spec.skeleton))
  /** 아래 뼈도 같이: a joint drag moves the bones below it too. */
  const [branch, setBranch] = useState(false)
  const symmetric = mode === 'build' && mirror
  /** A preview pressed: the 3D screen turns to that side (n counts presses, so the same side again turns it back). */
  const [lookRequest, setLookRequest] = useState<{ view: PreviewView; n: number }>()
  /** The 3D screen's view, for the arrow keys' axes in the note (it starts at 3/4). */
  const [view3d, setView3d] = useState<ViewId>('tq')
  const [pickingParent, setPickingParent] = useState(false)
  const [tab, setTab] = useState<PanelTab>('body')
  const [flesh, setFlesh] = useState(true)
  const [axes, setAxes] = useState(false)
  /** 살 색: 가지별 (a hue per branch) or 뼈마다 (a hue per bone). */
  const [colourMode, setColourMode] = useState<ColourMode>('branch')
  /** 뼈 추가 놓기: null = off; from = the start clicked on a bone (its parent to be), shared by the 3D screen and the side preview. */
  /** chained: the start is the end of the bone just placed, so the next one takes its flesh. */
  const [placing, setPlacing] = useState<{ from: { parent: string; head: Vec3; chained?: boolean } | null } | null>(null)
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const editorRef = useRef<HTMLDivElement>(null)
  const footRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const focusRow = useRef<string | null>(null)

  const bone = shown.bones.find((b) => b.name === picked.bone) ?? shown.bones[0]
  const selected: JointRef = bone.name === picked.bone ? picked : { bone: bone.name, end: 'head' }
  const side = useMemo(() => projectSide(shown), [shown])
  const colours = useMemo(() => boneColours(shown.bones, colourMode), [shown.bones, colourMode])
  const check = useMemo(() => validateSkeleton(shown), [shown])
  const presentCheck = useMemo(() => validateSkeleton(present), [present])
  const poses = usePoseMenu(gameId, present, apply, setNote, partWarning)
  const hasPose = Object.keys(shown.pose).length > 0
  const showHeight = (): void => {
    setTab('body')
    requestAnimationFrame(() => {
      const control = editorRef.current?.querySelector<HTMLInputElement>('#mk-body-height')
      control?.scrollIntoView({ block: 'nearest' })
      control?.focus({ preventScroll: true })
    })
  }

  // A bone named elsewhere (새 에셋's 시작할 수 없습니다 list): picked to be fixed, once per press.
  const askedPick = useRef(0)
  useEffect(() => {
    if (pickAsk === null || pickAsk.n === askedPick.current) return
    askedPick.current = pickAsk.n
    if (!view.spec.skeleton.bones.some((b) => b.name === pickAsk.bone)) return
    setMode('build')
    setPlacing(null)
    setPicked({ bone: pickAsk.bone, end: 'head' })
    setTab('bone')
  }, [pickAsk, view.spec.skeleton])

  // After a delete the 삭제 button can turn off; the focus goes to the newly picked row instead of the page, or to the
  // open tab when the tree is in a hidden one.
  useEffect(() => {
    if (focusRow.current === null) return
    const row = rows.current.get(focusRow.current)
    if (row !== undefined) row.focus({ preventScroll: true })
    else tabsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    focusRow.current = null
  }, [picked, tab])

  useWorkHeight(editorRef, footRef)

  const undo = (): void => {
    // A chain of 뼈 추가 may go on from a bone the undo takes away: it starts again from a new start.
    setPlacing((p) => (p?.from ? { from: null } : p))
    hist.undo()
  }

  /**
   * The second click of 뼈 추가 놓기: the new bone from the start to here, one edit (one 되돌리기 takes it away). The next
   * one starts at its end (Esc ends), and 선택한 뼈 opens to set its 묶음 and 쪽.
   */
  const placeEnd = (tail: Vec3): void => {
    if (!placing?.from) return
    const { parent, head, chained } = placing.from
    const radius = chained ? present.bones.find((b) => b.name === parent)?.radius : limbRadius(present.bones)
    const result = placeBone(present, parent, head, tail, radius)
    if (!result.ok) {
      setNote(said(result))
      return
    }
    const made = result.value.name
    setPlacing({ from: { parent: made, head: tail, chained: true } })
    hist.keep(
      result.value.skeleton,
      `새 뼈 ‘${made}’을 ‘${partLabel(parent)}’에 붙였습니다. 몸 부분과 어느 쪽은 ‘${partLabel(parent)}’와 같게 두었고, ‘선택한 뼈’에서 바꿉니다. 이어서 누르면 다음 뼈가 이어지고 Esc로 끝냅니다.`
    )
    setPicked({ bone: made, end: 'tail' })
    setTab('bone')
  }

  // Cmd+Z / Shift+Cmd+Z (Ctrl on other systems) as the 되돌리기 / 다시 buttons; a text field keeps its own.
  // Registered once per mount; the handler reads this render's history through the ref.
  const undoKey = useRef<(e: globalThis.KeyboardEvent) => void>(() => undefined)
  undoKey.current = (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
    if (isEditableTarget(e.target)) return
    if (e.shiftKey ? !hist.canRedo : !hist.canUndo) return
    e.preventDefault()
    if (e.shiftKey) hist.redo()
    else undo()
  }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => undoKey.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Esc cancels 뼈 추가 놓기 wherever the focus is. Caught before the page (capture) and marked handled, so the
  // 자세히 정하기 panel around the editor does not also close on it.
  useEffect(() => {
    if (placing === null) return
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setPlacing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [placing])

  /** A pick in the list or the 3D view: the new parent while 부모 바꾸기 is on, else the bone to edit. */
  const choose = (name: string, end: JointRef['end']): void => {
    if (!pickingParent) {
      setPicked({ bone: name, end })
      return
    }
    setPickingParent(false)
    reparent(bone.name, name)
  }

  /** 부모 바꾸기, 뼈 목록 끌기 and the 부모 menu: one edit (one 되돌리기 takes it back). */
  const reparent = (name: string, parentName: string): boolean =>
    apply(setParent(present, name, parentName), `‘${partLabel(name)}’을 ‘${partLabel(parentName)}’에 매달았습니다(부모를 바꿨습니다).`)

  /** Under the side preview: what the picture AI gets (structure shows it standing when there is a pose). */
  const previewCaption = (v: PreviewView): string | undefined => {
    if (v !== 'side') return undefined
    return mode === 'build' && hasPose ? '서 있는 자세' : view.camera === 'quarter' ? '옆모습 확인' : '그림 AI에 보내는 그림'
  }
  /** What must be fixed before 만들기 시작 (the 고칠 것 line and tab); 알림 only shows in the tab. */
  const fixes: CheckProblem[] = [...check.broken, ...check.notReady]
  const problems = [
    ...[...check.broken, ...check.notReady].map((p: CheckProblem) => ({ mark: '고칠 것', problem: p })),
    ...check.warnings.map((p) => ({ mark: '알림', problem: p }))
  ]
  /** A bone named in 고칠 것: picked, with 선택한 뼈 open to fix it. */
  const goTo = (name: string): void => {
    setPicked({ bone: name, end: 'head' })
    setTab('bone')
  }
  const groundAll = (): void => {
    apply(groundJoints(present), '땅 아래 관절을 바닥(높이 0)에 붙였습니다. 되돌리기로 취소됩니다.')
  }
  const savePreset = async (): Promise<void> => {
    const label = templateById(present.from.template)?.label ?? present.from.template
    const name = `${label} · ${view.char}`
    try {
      const result = await window.wb.makerSavePreset(gameId, { name: view.char, label: name, skeleton: present })
      hist.setPresetMessage(result.ok ? `내 뼈대에 ‘${name}’로 저장했습니다. 다음에 뼈대를 고를 때 보입니다.` : said(result))
    } catch (e) {
      hist.setPresetMessage(errorText(e))
    }
  }

  /** The 3D screen and its previews draw the same skeleton; only the 3D screen edits. */
  const pane = {
    gl,
    flesh,
    axes,
    skeleton: shown,
    colours,
    placing: mode === 'build' && !locked ? placing : null,
    onPlaceStart: (parent: string, head: Vec3) => setPlacing({ from: { parent, head } }),
    onPlaceEnd: placeEnd,
    onPlaceCancel: () => setPlacing(null),
    mode,
    selected,
    drafting: hist.drafting
  }
  const defaultNote =
    mode === 'build'
      ? '관절을 끌어 옮깁니다. 마우스와 키 사용법은 ‘조작법’에 있습니다.'
      : `뼈 끝을 끌면 뼈가 그쪽을 가리킵니다. 손이나 발목을 끌면 팔다리 전체가 따라옵니다(Shift: 아래 뼈만). 길이는 그대로입니다.${poses.presetNow === 'assembly' ? '' : partWarning}`

  return (
    <>
      <SkeletonBar
        view={view}
        hist={hist}
        ready={presentCheck.notReady.length === 0}
        onRestart={() => {
          const fresh = generateSkeletonAtHeight(present.from.template, present.from.humanHeight)
          hist.keep(
            { ...fresh, from: present.from },
            `기본 뼈대 모양으로 다시 놓았습니다. 되돌리기(⌘Z)를 누르면 방금 뼈대로 돌아옵니다.${hist.change.changing ? ' 저장 전까지는 이 화면에서만 바뀝니다.' : ''}`
          )
        }}
        onClose={() => {
          void saving.current.then(onNext)
        }}
        fix={{ problems: fixes, open: () => setTab('check'), goTo, groundAll }}
      />
      <SkeletonToolbar
        weapon={view.spec.weapon}
        weaponHint={heldObjectHint(view.spec.criteria.description, view.spec.criteria.equipment)}
        hist={{ ...hist, undo }}
        pick={{
          bone,
          selected,
          shown: shown.bones,
          set: setPicked,
          focusAfter: (name) => {
            focusRow.current = name
            setPicked({ bone: name, end: 'head' })
          },
          stopPickingParent: () => setPickingParent(false)
        }}
        mode={mode}
        setMode={(m) => {
          setMode(m)
          setPickingParent(false)
          if (m === 'pose') setPlacing(null)
        }}
        placing={{ on: placing !== null, toggle: () => setPlacing(placing === null ? { from: null } : null) }}
        moving={{
          mirror,
          mirrorOffSaid,
          toggleMirror: () => {
            setMirror(!mirror)
            setMirrorOffSaid(false)
          },
          branch,
          toggleBranch: () => setBranch(!branch)
        }}
        poses={poses}
        height={{ value: side.height, show: showHeight }}
      />
      <div ref={editorRef} className="mk-editor">
        <section aria-label="3D 뼈대" className="mk-stage3d">
          <div className="mk-stage-row">
            <div className="mk-pane">
              <SkeletonCanvas3D
                {...pane}
                readOnly={locked}
                onSelect={choose}
                onMoveJoint={(name: string, end: JointRef['end'], to: Vec3) => {
                  hist.movingRef.current = `${name}:${end}`
                  hist.preview(moveJoint(present, name, end, to, symmetric && !branch, branch))
                }}
                onAim={(name: string, to: Vec3, reach: boolean) => {
                  hist.movingRef.current = `${name}:turn`
                  hist.preview(aimed(present, name, to, reach))
                }}
                onRotate={(name: string, q: Quat) => {
                  hist.movingRef.current = `${name}:turn`
                  hist.preview(turned(present, name, q))
                }}
                onCommit={hist.commitDraft}
                lookRequest={lookRequest}
                onViewChange={setView3d}
              />
            </div>
            <div role="group" aria-label="2D 미리보기" className="mk-previews">
              {PREVIEWS.map((v) => (
                <div key={v} className="mk-pane">
                  <SkeletonOrthoPreview
                    {...pane}
                    view={v}
                    caption={previewCaption(v)}
                    onPreviewClick={(at: PreviewView) => setLookRequest((r) => ({ view: at, n: (r?.n ?? 0) + 1 }))}
                  />
                </div>
              ))}
            </div>
          </div>
          <StageFoot
            ref={footRef}
            mode={mode}
            hasPose={hasPose}
            view3d={view3d}
            note={{ told: hist.note, fallback: defaultNote }}
            shows={{ flesh, axes, colourMode, setFlesh, setAxes, setColourMode }}
          />
        </section>

        <div className="mk-inspector">
          <BoneTree
            bones={shown.bones}
            kept={present.bones}
            picked={bone.name}
            colours={colours}
            mode={mode}
            locked={locked}
            pickingParent={pickingParent}
            onChoose={(name) => choose(name, 'head')}
            onDrop={(moving, target) => {
              setPickingParent(false)
              if (reparent(moving, target)) setPicked({ bone: moving, end: 'head' })
            }}
            rows={rows}
          />

          <div ref={tabsRef} role="group" aria-label="오른쪽 칸" className="mk-segments mk-tabs">
            {TABS.map((t) => (
              <Button key={t.id} variant="segment" pressed={tab === t.id} onClick={() => setTab(t.id)}>
                {t.id === 'check' && fixes.length > 0 ? `${t.label} ${fixes.length}` : t.label}
              </Button>
            ))}
          </div>

          <BoneInspector
            sk={{ present, shown, bone, selected }}
            flags={{ mode, locked, parts, hidden: tab !== 'bone', symmetric, branch, pickingParent }}
            act={{ apply, pick: setPicked, reparent, setPickingParent }}
          />
          <BodySlidersTab
            opened={view.spec.skeleton}
            present={present}
            shown={shown}
            locked={locked}
            hidden={tab !== 'body'}
            apply={apply}
            preview={hist.preview}
            commitDraft={hist.commitDraft}
          />
          <ValidationTab
            problems={problems}
            side={side}
            parts={parts}
            quarter={view.camera === 'quarter'}
            locked={locked}
            hidden={tab !== 'check'}
            goTo={goTo}
            groundAll={groundAll}
            preset={{ save: () => void savePreset(), message: hist.presetMessage }}
          />
        </div>
      </div>
    </>
  )
}
