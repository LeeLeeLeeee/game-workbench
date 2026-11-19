import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { projectSide } from '../../../shared/maker/projection'
import { fail, type Result } from '../../../shared/maker/result'
import {
  BONE_GROUPS,
  BONE_SIDES,
  MAX_BONES,
  addBone,
  aimBone,
  applyPosePreset,
  applySavedPose,
  attachWeapon,
  bodySliders,
  detachWeapon,
  exactPosePreset,
  matchingPosePreset,
  mirrorChain,
  mirrorName,
  moveJoint,
  posePresetsFor,
  reachTo,
  removeBone,
  renameBone,
  resetPose,
  rotateBone,
  samePose,
  scaleGroup,
  scaleHeight,
  setBoneMeta,
  setParent,
  validateSkeleton,
  type BoneGroup,
  type BoneMeta,
  type BoneSide,
  type Skeleton
} from '../../../shared/maker/skeleton3d'
import type { PoseFile } from '../../../shared/maker/files'
import { templateById } from '../../../shared/maker/templates'
import { IDENTITY, eulerDegFromQuat, length, quatFromEulerDeg, sub, type Quat, type Vec3 } from '../../../shared/maker/vec3'
import type { CharacterMakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Icon } from '../../ui'
import { pushHistory, redoHistory, startHistory, treeRows, undoHistory, type EditMode, type History, type JointRef } from './helpers'
import { SkeletonViewport, type PreviewView } from './SkeletonViewport'
import { StickCanvas } from './StickCanvas'

const GROUP_LABELS: Record<BoneGroup, string> = {
  head: '머리',
  neck: '목',
  torso: '몸통',
  arm: '팔',
  leg: '다리',
  foot: '발',
  tail: '꼬리',
  weapon: '무기',
  other: '기타'
}
const SIDE_LABELS: Record<BoneSide, string> = { near: '가까운 쪽', center: '가운데', far: '먼 쪽' }
const AXES = ['x 앞', 'y 위', 'z 가까이']
/** architecture §3-5: plain axes, because which one twists depends on where the bone points. */
const TURNS = ['x 축', 'y 축', 'z 축']
/** 2D previews beside the 3D screen, top to bottom; 옆 is the side view image_gen gets. */
const PREVIEWS: PreviewView[] = ['front', 'side', 'back']
type PanelTab = 'bones' | 'bone' | 'body' | 'check'
const TABS: { id: PanelTab; label: string }[] = [
  { id: 'bones', label: '뼈 목록' },
  { id: 'bone', label: '선택한 뼈' },
  { id: 'body', label: '체형' },
  { id: 'check', label: '확인' }
]
/** Under the note row (measured): its 8px gap and the page's 40px bottom padding. */
const FOOT = 48
/** Said after a pose that is not the assembly pose. */
const NOT_ASSEMBLY = '조립 자세가 아니면 팔다리가 몸통과 겹쳐 05에서 부위를 나누기 어려울 수 있습니다.'
const round1 = (x: number): number => Math.round(x * 10) / 10
const said = (r: { problems: { message: string }[] }): string => r.problems.map((p) => p.message).join(' ')

interface NumFieldProps {
  label: string
  value: number
  step: number
  /** The label is read out only (the slider beside it shows it). */
  quiet?: boolean
  onCommit: (n: number) => void
}

/** A number that is applied on Enter or when the field loses focus (not on every key). */
function NumField({ label, value, step, quiet, onCommit }: NumFieldProps) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => {
    if (text === null) return
    setText(null)
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n) || n === value) return
    onCommit(n)
  }
  return (
    <div className="mk-num">
      {!quiet && <label htmlFor={id}>{label}</label>}
      <input
        id={id}
        className="input mono"
        type="number"
        step={step}
        aria-label={quiet ? label : undefined}
        value={text ?? String(value)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
    </div>
  )
}

/** The bone name, renamed on Enter or when the field loses focus. */
function NameField({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => {
    if (text === null) return
    setText(null)
    if (text !== value) onCommit(text)
  }
  return (
    <div className="mk-num">
      <label htmlFor={id}>이름</label>
      <input
        id={id}
        className="input mono"
        value={text ?? value}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
    </div>
  )
}

interface EditorProps {
  gameId: string
  view: CharacterMakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  /** The save line, held by DetailSettings so 만들기 시작 waits for it too; resolves to whether the last save went through. */
  saving: MutableRefObject<Promise<boolean>>
  onNext: () => void
}

/**
 * 뼈대 편집 (MakeTune.dc.html): every change goes through the skeleton3d edits and is saved (makerSaveSkeleton) when it
 * is let go. Drags and sliders show a draft first. 되돌리기/다시 keep the last skeletons in this screen only.
 */
export function SkeletonEditor({ gameId, view, onSaved, saving, onNext }: EditorProps) {
  const [history, setHistory] = useState<History<Skeleton>>(() => startHistory(view.spec.skeleton))
  const [draft, setDraft] = useState<Skeleton | null>(null)
  const draftRef = useRef<Skeleton | null>(null)
  const [mode, setMode] = useState<EditMode>('build')
  const [picked, setPicked] = useState<JointRef>({ bone: view.spec.skeleton.bones[0].name, end: 'head' })
  // 대칭 편집 is a 구조 tool: in 자세 a mirror turn about z is the same turn, so the far limb would land on the near one
  // and undo the assembly spread.
  const [mirror, setMirror] = useState(true)
  const symmetric = mode === 'build' && mirror
  const [pickingParent, setPickingParent] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [tab, setTab] = useState<PanelTab>('bone')
  const [flesh, setFlesh] = useState(true)
  const [axes, setAxes] = useState(false)
  const [presetMessage, setPresetMessage] = useState<string | null>(null)
  /** 내 자세 of this body; the name typed while saving one (null = not saving). */
  const [poses, setPoses] = useState<PoseFile[]>([])
  const [poseLabel, setPoseLabel] = useState<string | null>(null)
  /** The menu value last picked: kept while the pose is still exactly that (조립 자세 and 서 있기 are one pose on a lone root). */
  const [posePick, setPosePick] = useState<string | null>(null)
  /** Saves sent and not answered yet. */
  const pending = useRef(0)
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const editorRef = useRef<HTMLDivElement>(null)
  const footRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)
  const focusRow = useRef<string | null>(null)
  // Slider ranges are 50–200% of the values when the screen opened (architecture §3-3).
  const [opened] = useState(() => new Map(bodySliders(view.spec.skeleton).map((s) => [s.key, s.value])))

  const present = history.present
  const shown = draft ?? present
  const bone = shown.bones.find((b) => b.name === picked.bone) ?? shown.bones[0]
  const selected: JointRef = bone.name === picked.bone ? picked : { bone: bone.name, end: 'head' }
  const side = useMemo(() => projectSide(shown), [shown])
  const check = useMemo(() => validateSkeleton(shown), [shown])
  const ready = useMemo(() => validateSkeleton(present).notReady.length === 0, [present])
  const locked = view.locked
  const label = templateById(present.from.template)?.label ?? present.from.template
  const twin = mirrorName(bone.name)
  const hasTwin = twin !== null && shown.bones.some((b) => b.name === twin)
  const hasPose = Object.keys(shown.pose).length > 0
  const mirrored = bone.side === 'near' ? mirrorChain(present, bone.name) : null
  const armed = present.bones.find((b) => b.group === 'weapon')
  const weaponEdit = armed === undefined ? attachWeapon(present) : detachWeapon(present)
  const full = present.bones.length >= MAX_BONES
  const myPoses = useMemo(() => poses.filter((p) => p.body === present.body), [poses, present.body])
  // The menu names the pose only when it is exactly a 내 자세 or a preset, so picking that name again always re-applies
  // it; a pose near a preset (presetNow, what the 01 prompt calls it) shows as 직접 바꾼 자세 near that preset.
  const savedNow = useMemo(
    () =>
      myPoses.find((p) => {
        const r = applySavedPose(present, p.body, p.pose)
        return r.ok && samePose(r.value.pose, present.pose)
      }),
    [myPoses, present]
  )
  const exactPreset = useMemo(() => exactPosePreset(present), [present])
  const presetNow = useMemo(() => matchingPosePreset(present), [present])
  const nearLabel = posePresetsFor(present.body).find((p) => p.id === presetNow)?.label
  const pickStill = useMemo(() => {
    const [kind, id] = (posePick ?? '').split(':')
    if (kind !== 'preset') return false
    const card = posePresetsFor(present.body).find((p) => p.id === id)
    const r = card === undefined ? null : applyPosePreset(present, card.id)
    return r !== null && r.ok && samePose(r.value.pose, present.pose)
  }, [posePick, present])
  const poseValue =
    savedNow !== undefined
      ? `saved:${savedNow.name}`
      : pickStill && posePick !== null
        ? posePick
        : exactPreset !== null
          ? `preset:${exactPreset}`
          : ''
  const joined = shown.bones.filter((b) => b.partOf === bone.name).map((b) => b.name)
  const partTargets = shown.bones.filter((b) => b.partOf === null && b.name !== bone.name)

  // spec.json is the source once nothing is in flight: a refused save, or a change from outside, starts over from it.
  useEffect(() => {
    if (pending.current > 0 || draft !== null) return
    if (JSON.stringify(view.spec.skeleton) === JSON.stringify(present)) return
    setHistory(startHistory(view.spec.skeleton))
  }, [view.spec.skeleton, present, draft])

  useEffect(() => {
    let alive = true
    window.wb.makerPoses(gameId).then(
      (list) => {
        if (alive) setPoses(list)
      },
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [gameId])

  // After a delete the 삭제 button can turn off; the focus goes to the newly picked row instead of the page, or to the
  // open tab when the tree is in a hidden one.
  useEffect(() => {
    if (focusRow.current === null) return
    const row = rows.current.get(focusRow.current)
    if (tab === 'bones' && row !== undefined) row.focus()
    else tabsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    focusRow.current = null
  }, [picked, tab])

  // The 3D screen and tabs take the window height left under them and the note row: the bar and toolbar above change
  // height with their captions (a disabled button's reason), the note with its message, so the page never scrolls at 1440×960.
  useLayoutEffect(() => {
    const el = editorRef.current
    if (el === null) return
    const fit = (): void => {
      const top = el.getBoundingClientRect().top + window.scrollY
      const foot = (footRef.current?.offsetHeight ?? 36) + FOOT
      el.style.setProperty('--mk-work-h', `${Math.round(Math.min(900, Math.max(440, window.innerHeight - top - foot)))}px`)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })

  const save = (sk: Skeleton): void => {
    pending.current++
    saving.current = saving.current.then(async () => {
      let ok = false
      try {
        const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'character', skeleton: sk })
        ok = result.ok
        if (!result.ok) setNote(said(result))
      } catch (e) {
        setNote(errorText(e))
      }
      // Counted down before the re-read, so the effect above compares the view it brings.
      pending.current--
      await onSaved()
      return ok
    })
  }

  const keep = (sk: Skeleton, message: string | null): void => {
    setHistory((h) => pushHistory(h, sk))
    draftRef.current = null
    setDraft(null)
    setNote(message)
    setPresetMessage(null)
    save(sk)
  }

  /** A finished edit: kept (history + save), or its problems shown. */
  const apply = (result: Result<Skeleton>, message: string | null = null): boolean => {
    if (!result.ok) {
      setNote(said(result))
      return false
    }
    keep(result.value, message)
    return true
  }

  /** While dragging: shown, not kept. A refused step keeps the last good draft. */
  const preview = (result: Result<Skeleton>): void => {
    if (!result.ok) return
    draftRef.current = result.value
    setDraft(result.value)
  }

  const commitDraft = (): void => {
    if (draftRef.current !== null) keep(draftRef.current, null)
  }

  const undo = (): void => {
    const h = undoHistory(history)
    setHistory(h)
    setNote('한 단계 되돌렸습니다.')
    save(h.present)
  }

  const redo = (): void => {
    const h = redoHistory(history)
    setHistory(h)
    setNote('다시 적용했습니다.')
    save(h.present)
  }

  const add = (): void => {
    const result = addBone(present, bone.name)
    if (!result.ok) {
      setNote(said(result))
      return
    }
    const made = result.value.bones.find((b) => !present.bones.some((o) => o.name === b.name))
    if (made === undefined) return
    apply(result, `‘${made.name}’을 ‘${bone.name}’ 끝에 붙였습니다.`)
    setPicked({ bone: made.name, end: 'tail' })
  }

  const remove = (): void => {
    if (bone.parent === null) return
    if (apply(removeBone(present, bone.name), `‘${bone.name}’을 지웠습니다. 아래 뼈는 위 뼈에 다시 붙었습니다.`)) {
      focusRow.current = bone.parent
      setPicked({ bone: bone.parent, end: 'head' })
    }
  }

  /** 무기 붙이기 picks the weapon's tip; 무기 떼기 picks the nearest bone above the picked one that stays. Either ends 부모 바꾸기. */
  const toggleWeapon = (): void => {
    setPickingParent(false)
    if (armed === undefined) {
      if (apply(weaponEdit, '앞쪽 손에 무기를 붙였습니다. 3D와 옆 그림에서 파란 선이 무기입니다.')) setPicked({ bone: 'weapon', end: 'tail' })
      return
    }
    if (!apply(weaponEdit, '무기를 뗐습니다.') || !weaponEdit.ok) return
    const stays = new Set(weaponEdit.value.bones.map((b) => b.name))
    let keep = present.bones.find((b) => b.name === bone.name)
    while (keep !== undefined && !stays.has(keep.name)) keep = present.bones.find((b) => b.name === keep?.parent)
    if (keep !== undefined && keep.name !== bone.name) setPicked({ bone: keep.name, end: 'tail' })
  }

  /** A pick in the list or the 3D view: the new parent while 부모 바꾸기 is on, else the bone to edit. */
  const choose = (name: string, end: JointRef['end']): void => {
    if (!pickingParent) {
      setPicked({ bone: name, end })
      return
    }
    setPickingParent(false)
    apply(setParent(present, bone.name, name), `‘${bone.name}’의 부모를 ‘${name}’(으)로 바꿨습니다.`)
  }

  /** A turn in 자세 (null = none); the feet stay on the ground (the domain re-grounds every pose edit). */
  const turned = (name: string, q: Quat | null): Result<Skeleton> => (q === null ? resetPose(present, name) : rotateBone(present, name, q))

  /** A drag in 자세: the bone points at `to`, or (reach) its limb reaches there. */
  const aimed = (name: string, to: Vec3, reach: boolean): Result<Skeleton> => (reach ? reachTo(present, name, to) : aimBone(present, name, to))

  /** 살 두께 and 조각: the twin gets the same (its own side's bone to join) under 대칭 편집. */
  const metaBoth = (meta: (name: string) => BoneMeta): Result<Skeleton> => {
    const r = setBoneMeta(present, bone.name, meta(bone.name))
    return r.ok && symmetric && twin !== null && hasTwin ? setBoneMeta(r.value, twin, meta(twin)) : r
  }
  const joinPart = (target: string | null): Result<Skeleton> =>
    metaBoth((name) => {
      if (target === null || name === bone.name) return { partOf: target }
      const other = mirrorName(target)
      return { partOf: other !== null && present.bones.some((b) => b.name === other) ? other : target }
    })

  const rename = (name: string): void => {
    if (apply(renameBone(present, bone.name, name))) setPicked({ ...selected, bone: name })
  }

  /** px for a body slider → the factor against the kept skeleton. */
  const scaled = (key: string, px: number): Result<Skeleton> => {
    const now = bodySliders(present).find((s) => s.key === key)
    if (now === undefined || now.value <= 0) return fail([{ field: 'key', message: '잴 수 없는 체형 값입니다.' }])
    return key === 'height' ? scaleHeight(present, px / now.value) : scaleGroup(present, key, px / now.value)
  }

  /** 자세 모음 or 내 자세 from the menu: `preset:<id>` or `saved:<name>`. */
  const pickPose = (value: string): void => {
    setPosePick(value)
    const [kind, id] = value.split(':')
    if (kind === 'preset') {
      const card = posePresetsFor(present.body).find((p) => p.id === id)
      if (card === undefined) return
      const done =
        card.id === 'assembly'
          ? '조립 자세로 바꿨습니다. 옆에서 볼 때 팔꿈치와 무릎 아래는 몸통과 겹치지 않습니다.'
          : card.id === 'rest'
            ? `돌림 없이 서 있는 자세로 바꿨습니다. ${NOT_ASSEMBLY}`
            : `‘${card.label}’ 자세로 바꿨습니다. ${NOT_ASSEMBLY}`
      apply(applyPosePreset(present, card.id), done)
      return
    }
    const mine = myPoses.find((p) => p.name === id)
    if (mine !== undefined) apply(applySavedPose(present, mine.body, mine.pose), `내 자세 ‘${mine.label}’을 썼습니다. ${NOT_ASSEMBLY}`)
  }

  const savePose = async (): Promise<void> => {
    const label = (poseLabel ?? '').trim()
    try {
      const result = await window.wb.makerSavePose(gameId, { label, body: present.body, pose: present.pose })
      if (!result.ok) {
        setNote(said(result))
        return
      }
      setPoses(await window.wb.makerPoses(gameId))
      setPoseLabel(null)
      setNote(`내 자세에 ‘${label}’로 저장했습니다. 같은 종류 뼈대의 자세 메뉴에 보입니다.`)
    } catch (e) {
      setNote(errorText(e))
    }
  }

  const savePreset = async (): Promise<void> => {
    const name = `${label} · ${view.char}`
    try {
      const result = await window.wb.makerSavePreset(gameId, { name: view.char, label: name, skeleton: present })
      setPresetMessage(result.ok ? `내 뼈대에 ‘${name}’로 저장했습니다. 다음에 뼈대를 고를 때 보입니다.` : said(result))
    } catch (e) {
      setPresetMessage(errorText(e))
    }
  }

  const joint: Vec3 = selected.end === 'head' ? bone.head : bone.tail
  const turn = eulerDegFromQuat(shown.pose[bone.name] ?? IDENTITY)
  const parent = shown.bones.find((b) => b.name === bone.parent)
  const problems = [
    ...[...check.broken, ...check.notReady].map((p) => ({ mark: '고칠 것', text: p.message })),
    ...check.warnings.map((p) => ({ mark: '알림', text: p.message }))
  ]
  /** The 3D screen and its previews draw the same skeleton; only the 3D screen edits. */
  const viewport = {
    flesh,
    axes,
    skeleton: shown,
    mode,
    selected,
    readOnly: locked,
    drafting: draft !== null,
    onSelect: choose,
    onMoveJoint: (name: string, end: JointRef['end'], to: Vec3) => preview(moveJoint(present, name, end, to, symmetric)),
    onAim: (name: string, to: Vec3, reach: boolean) => preview(aimed(name, to, reach)),
    onRotate: (name: string, q: Quat) => preview(turned(name, q)),
    onCommit: commitDraft
  }
  const defaultNote =
    mode === 'build'
      ? `3D 화면에서 관절을 끌어 옮깁니다. 화살표 키는 1px씩, 빈 곳을 끌면 돕니다. 밝을수록 가까운 쪽. 오른쪽은 앞·옆·뒤 미리보기.${hasPose ? ' 구조에서는 서 있는 자세로 보입니다.' : ''}`
      : `뼈 끝을 끌면 뼈가 그쪽을 가리킵니다. 손이나 발목을 끌면 팔다리 전체가 따라옵니다(Shift: 아래 뼈만). 길이는 그대로입니다.${presetNow === 'assembly' ? '' : ` ${NOT_ASSEMBLY}`}`

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {locked
            ? '에이전트가 시작해서 뼈대를 바꿀 수 없습니다.'
            : view.stale
              ? view.job.hint
              : '관절을 옮기거나 뼈를 더해 뼈대를 맞추세요. 옆에서 본 모습이 그림 생성 기준이 됩니다.'}
        </p>
        <Button
          variant="primary"
          disabled={!ready}
          disabledReason={ready ? null : '확인에 고칠 것이 남아 있습니다'}
          onClick={() => {
            void saving.current.then(onNext)
          }}
        >
          닫기
        </Button>
      </div>

      <div role="toolbar" aria-label="뼈대 도구" className="mk-toolbar">
        <div role="group" aria-label="편집 방식" className="mk-segments">
          <Button
            variant="segment"
            pressed={mode === 'build'}
            onClick={() => {
              setMode('build')
              setPickingParent(false)
            }}
          >
            구조
          </Button>
          <Button
            variant="segment"
            pressed={mode === 'pose'}
            onClick={() => {
              setMode('pose')
              setPickingParent(false)
            }}
          >
            자세
          </Button>
        </div>
        <span aria-hidden="true" className="mk-toolbar-sep" />
        {mode === 'build' ? (
          <>
            <Button icon={<Icon name="plus" />} disabled={locked || full} disabledReason={full ? `뼈는 ${MAX_BONES}개까지입니다` : null} onClick={add}>
              뼈 추가
            </Button>
            <Button icon={<Icon name="trash" />} disabled={locked || bone.parent === null} onClick={remove}>
              삭제
            </Button>
            <Button
              icon={<Icon name="flip" />}
              disabled={locked || mirrored === null || !mirrored.ok}
              disabledReason={mirrored !== null && !mirrored.ok ? mirrored.problems[0].message : null}
              onClick={() => mirrored !== null && apply(mirrored, `‘${bone.name}’부터 먼 쪽으로 복사했습니다.`)}
            >
              좌우 복사
            </Button>
            <Button pressed={mirror} onClick={() => setMirror(!mirror)}>
              대칭 편집
            </Button>
          </>
        ) : (
          <>
            <select aria-label="자세 고르기" className="input mk-pose-pick" disabled={locked} value={poseValue} onChange={(e) => pickPose(e.target.value)}>
              {poseValue === '' && <option value="">{nearLabel === undefined ? '직접 바꾼 자세' : `직접 바꾼 자세 (${nearLabel}에 가까움)`}</option>}
              <optgroup label="자세 모음">
                {posePresetsFor(present.body).map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              {myPoses.length > 0 && (
                <optgroup label="내 자세">
                  {myPoses.map((p) => (
                    <option key={p.name} value={`saved:${p.name}`}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {poseLabel === null ? (
              <Button disabled={locked} onClick={() => setPoseLabel('')}>
                내 자세로 저장
              </Button>
            ) : (
              <form
                className="mk-pose-save"
                onSubmit={(e) => {
                  e.preventDefault()
                  void savePose()
                }}
              >
                <input
                  aria-label="자세 이름"
                  className="input"
                  value={poseLabel}
                  maxLength={40}
                  placeholder="자세 이름"
                  autoFocus
                  onChange={(e) => setPoseLabel(e.target.value)}
                />
                <Button type="submit" disabled={poseLabel.trim() === ''}>
                  저장
                </Button>
                <Button onClick={() => setPoseLabel(null)}>취소</Button>
              </form>
            )}
          </>
        )}
        <span aria-hidden="true" className="mk-toolbar-sep" />
        <Button
          disabled={locked || !weaponEdit.ok}
          disabledReason={weaponEdit.ok ? null : weaponEdit.problems[0].message}
          onClick={toggleWeapon}
        >
          {armed === undefined ? '무기 붙이기' : '무기 떼기'}
        </Button>
        <div className="mk-toolbar-end">
          <Button variant="icon" aria-label="되돌리기" disabled={locked || history.past.length === 0} onClick={undo}>
            <Icon name="undo" size={18} />
          </Button>
          <Button variant="icon" aria-label="다시" disabled={locked || history.future.length === 0} onClick={redo}>
            <Icon name="redo" size={18} />
          </Button>
        </div>
      </div>

      <div ref={editorRef} className="mk-editor">
        <section aria-label="3D 뼈대" className="mk-stage3d">
          <div className="mk-stage-row">
            <div className="mk-pane">
              <SkeletonViewport {...viewport} />
            </div>
            <div role="group" aria-label="2D 미리보기" className="mk-previews">
              {PREVIEWS.map((view) => (
                <div key={view} className="mk-pane">
                  <SkeletonViewport
                    {...viewport}
                    preview={view}
                    caption={view !== 'side' ? undefined : mode === 'build' && hasPose ? '서 있는 자세' : 'image_gen'}
                  />
                </div>
              ))}
            </div>
          </div>
          <div ref={footRef} className="mk-stage-foot">
            <p role="status" className="mk-note" data-told={note !== null} title={note ?? defaultNote}>
              {note ?? defaultNote}
            </p>
            <div role="group" aria-label="보이는 것" className="mk-segments mk-compact">
              <Button variant="segment" pressed={flesh} onClick={() => setFlesh(!flesh)}>
                살 보기
              </Button>
              <Button variant="segment" pressed={axes} onClick={() => setAxes(!axes)}>
                정밀 축
              </Button>
            </div>
          </div>
        </section>

        <div className="mk-inspector">
          <div ref={tabsRef} role="group" aria-label="오른쪽 칸" className="mk-segments mk-tabs">
            {TABS.map((t) => (
              <Button key={t.id} variant="segment" pressed={tab === t.id} onClick={() => setTab(t.id)}>
                {t.id === 'check' && problems.length > 0 ? `${t.label} ${problems.length}` : t.label}
              </Button>
            ))}
          </div>
          {pickingParent && <p className="mk-picking">새 부모로 쓸 뼈를 화면이나 뼈 목록에서 누르세요.</p>}

          <section aria-labelledby="mk-tree-h" className="mk-group-box mk-tab-panel" hidden={tab !== 'bones'}>
            <div className="mk-section-head">
              <h2 id="mk-tree-h" className="eyebrow">
                뼈 목록
              </h2>
              <span className="caption">{shown.bones.length}개</span>
            </div>
            <ul className="mk-tree">
              {treeRows(shown.bones).map(({ bone: b, depth }) => (
                <li key={b.name}>
                  <button
                    ref={(el) => {
                      if (el === null) rows.current.delete(b.name)
                      else rows.current.set(b.name, el)
                    }}
                    type="button"
                    className="mk-tree-row"
                    aria-pressed={b.name === bone.name}
                    style={{ paddingLeft: 10 + Math.min(depth, 8) * 12 }}
                    onClick={() => choose(b.name, 'head')}
                  >
                    <span aria-hidden="true" className="mk-dot" data-side={b.side} />
                    <span className="mono">{b.name}</span>
                    <span className="caption">
                      {GROUP_LABELS[b.group]} · {SIDE_LABELS[b.side]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <fieldset className="mk-fieldset mk-inspect mk-tab-panel" disabled={locked} aria-labelledby="mk-insp-h" hidden={tab !== 'bone'}>
            <div className="mk-section-head">
              <h2 id="mk-insp-h" className="eyebrow">
                선택한 뼈
              </h2>
              <span className="caption">
                길이 <span className="mono">{round1(length(sub(bone.tail, bone.head)))}px</span>
              </span>
            </div>
            {mode === 'build' ? (
              <>
                <NameField key={bone.name} value={bone.name} onCommit={rename} />
                <div className="mk-num">
                  <span className="caption">부모</span>
                  <div className="mk-parent">
                    {parent === undefined ? <span>없음 · 맨 위 뼈</span> : <span className="mono">{parent.name}</span>}
                    <Button pressed={pickingParent} disabled={parent === undefined} onClick={() => setPickingParent(!pickingParent)}>
                      {pickingParent ? '취소' : '부모 바꾸기'}
                    </Button>
                  </div>
                </div>
                <div className="mk-row2">
                  <div className="mk-num">
                    <label htmlFor="mk-bone-group">묶음</label>
                    <select
                      id="mk-bone-group"
                      className="input"
                      value={bone.group}
                      onChange={(e) => apply(setBoneMeta(present, bone.name, { group: e.target.value as BoneGroup }))}
                    >
                      {BONE_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {GROUP_LABELS[g]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mk-num">
                    <label htmlFor="mk-bone-side">쪽</label>
                    <select
                      id="mk-bone-side"
                      className="input"
                      value={bone.side}
                      onChange={(e) => apply(setBoneMeta(present, bone.name, { side: e.target.value as BoneSide }))}
                    >
                      {BONE_SIDES.map((s) => (
                        <option key={s} value={s}>
                          {SIDE_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className="mk-check">
                  <input
                    type="checkbox"
                    checked={bone.connected}
                    disabled={parent === undefined}
                    onChange={(e) => apply(setBoneMeta(present, bone.name, { connected: e.target.checked }))}
                  />
                  부모 끝에 붙이기
                </label>
                <div className="mk-row2">
                  <NumField
                    key={`${bone.name}-radius`}
                    label="살 두께 px"
                    value={round1(bone.radius)}
                    step={1}
                    onCommit={(n) => apply(metaBoth(() => ({ radius: n })))}
                  />
                  <div className="mk-num">
                    <label htmlFor="mk-bone-part">조각</label>
                    <select
                      id="mk-bone-part"
                      className="input"
                      value={bone.partOf ?? ''}
                      disabled={joined.length > 0}
                      onChange={(e) => apply(joinPart(e.target.value === '' ? null : e.target.value))}
                    >
                      <option value="">따로</option>
                      {partTargets.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}에 합침
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="caption">
                  {joined.length > 0 ? `이 조각에 함께 자르는 뼈: ${joined.join(', ')}. ` : ''}
                  살은 image_gen에 보내는 그림의 몸 두께입니다.{symmetric && hasTwin ? ` 대칭 편집: ‘${twin}’도 같이 바뀝니다.` : ''}
                </p>
                <fieldset className="mk-plain">
                  <legend className="caption">관절 위치 (px · 바닥 가운데가 0)</legend>
                  <div role="group" aria-label="고칠 관절" className="mk-segments">
                    <Button variant="segment" pressed={selected.end === 'head'} onClick={() => setPicked({ bone: bone.name, end: 'head' })}>
                      뼈 시작
                    </Button>
                    <Button variant="segment" pressed={selected.end === 'tail'} onClick={() => setPicked({ bone: bone.name, end: 'tail' })}>
                      뼈 끝
                    </Button>
                  </div>
                  <div className="mk-row3">
                    {AXES.map((axis, i) => (
                      <NumField
                        key={`${bone.name}-${selected.end}-${i}`}
                        label={axis}
                        value={joint[i]}
                        step={1}
                        onCommit={(n) => {
                          const to: Vec3 = [joint[0], joint[1], joint[2]]
                          to[i] = n
                          apply(moveJoint(present, bone.name, selected.end, to, symmetric))
                        }}
                      />
                    ))}
                  </div>
                  <p className="caption">
                    이 관절만 옮깁니다. 여기에 붙은 뼈 끝은 같이 움직이고 나머지 뼈는 그대로입니다.
                    {symmetric && hasTwin ? ` 대칭 편집: ‘${twin}’도 같이 움직입니다.` : ''}
                  </p>
                </fieldset>
              </>
            ) : (
              <>
                <p className="mono">{bone.name}</p>
                <fieldset className="mk-plain">
                  <legend className="caption">회전 (도 · 관절을 중심으로)</legend>
                  <div className="mk-row3">
                    {TURNS.map((axis, i) => (
                      <NumField
                        key={`${bone.name}-${i}`}
                        label={axis}
                        value={round1(turn[i])}
                        step={5}
                        onCommit={(n) => {
                          const degrees: Vec3 = [turn[0], turn[1], turn[2]]
                          degrees[i] = n
                          apply(turned(bone.name, quatFromEulerDeg(degrees)))
                        }}
                      />
                    ))}
                  </div>
                  <p className="caption">길이는 그대로이고 아래 뼈가 같이 돕니다. 이 자세가 그림 생성과 부위 나누기의 기준 자세입니다.</p>
                </fieldset>
                <Button disabled={shown.pose[bone.name] === undefined} onClick={() => apply(turned(bone.name, null))}>
                  이 뼈 돌림 없애기
                </Button>
              </>
            )}
          </fieldset>

          <fieldset className="mk-fieldset mk-body-panel mk-tab-panel" disabled={locked} aria-label="체형" hidden={tab !== 'body'}>
            {bodySliders(shown).map((s) => {
              // A slider that appears later (무기 붙이기) keeps the range it had when it appeared, not one that moves with it.
              if (!opened.has(s.key)) opened.set(s.key, s.value)
              const from = opened.get(s.key) ?? s.value
              return (
                <div key={s.key} className="mk-slider">
                  <label htmlFor={`mk-body-${s.key}`}>{s.label}</label>
                  <input
                    id={`mk-body-${s.key}`}
                    type="range"
                    min={Math.min(Math.max(1, Math.round(from * 0.5)), Math.round(s.value))}
                    max={Math.max(Math.round(from * 2), Math.round(s.value))}
                    step={1}
                    value={Math.round(s.value)}
                    aria-valuetext={`${round1(s.value)}px`}
                    onChange={(e) => preview(scaled(s.key, Number(e.target.value)))}
                    onPointerUp={commitDraft}
                    onKeyUp={commitDraft}
                    onBlur={commitDraft}
                  />
                  <NumField label={`${s.label} px`} quiet value={round1(s.value)} step={1} onCommit={(n) => apply(scaled(s.key, n))} />
                </div>
              )
            })}
            <p className="caption">
              지금 뼈대에 바로 적용됩니다. 키는 바닥 가운데를 기준으로 전체를 키우고, 살은 모든 뼈의 두께를 함께 바꾸고, 나머지는 그 묶음 뼈의 길이만 바꿉니다. 이어진 뼈는 따라 움직이고 발은 바닥에 그대로 둡니다.
            </p>
          </fieldset>

          <section aria-labelledby="mk-check-h" className="mk-group-box mk-tab-panel" hidden={tab !== 'check'}>
            <h2 id="mk-check-h" className="eyebrow">
              확인
            </h2>
            <ul className="mk-checks">
              {problems.length === 0 && (
                <li>
                  <span>고칠 것이 없습니다.</span>
                  <span className="caption">확인</span>
                </li>
              )}
              {problems.map((p) => (
                <li key={p.text}>
                  <span>{p.text}</span>
                  <span className="caption">{p.mark}</span>
                </li>
              ))}
            </ul>
            <div className="mk-side">
              <span className="eyebrow">image_gen에 보내는 그림</span>
              <StickCanvas skeleton={side} box={272} label={`옆에서 본 막대 인형. 캔버스 ${side.canvas[0]}×${side.canvas[1]}, 바닥 ${side.groundY}.`} />
              <p className="caption">
                옆 칸을 칸 크기 그대로 그린 것 · {side.canvas[0]}×{side.canvas[1]} · 바닥 {side.groundY}
              </p>
            </div>
            <p className="caption">
              보낼 때: skeleton.json (뼈 {side.bones.length} · 조각 {side.slots.length} · IK {Object.keys(side.ik).length} · 그리는 순서 뒤→앞)과 옆 그림 PNG. 자세는 굳혀서 보냅니다.
            </p>
            <div className="mk-actions">
              <Button onClick={() => void savePreset()}>내 뼈대로 저장</Button>
              {presetMessage && <p role="status">{presetMessage}</p>}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
