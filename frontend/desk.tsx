import { useState, useRef, useEffect, useMemo } from 'react'
import {
  type Project,
  type Viewer,
  type Line,
  type Draft,
  type Atlas,
  type Book,
  makeLine,
  setChoice,
  normalizeGroups,
} from '../core/schema'
import { calculate } from '../core/pricing'
import { audit } from '../core/review'
import { post } from './client'
export type Modal =
  | 'project'
  | 'import'
  | 'add'
  | 'line'
  | 'books'
  | 'history'
  | 'scripts'
  | 'account'
  | 'budget'
  | 'export'
  | 'command'
  | 'session'
  | 'resolve'
  | 'compare'
  | 'help'
  | 'model'
  | 'settings'
  | 'grant'
  | 'events'
  | 'remove'
  | 'text'
  | 'approval'
  | 'new'
  | 'merge'
  | 'clarify'
type Board = 'map' | 'quote' | 'audit'
type Init = { project: Project; viewer: Viewer; atlas: Atlas }
export type Preview = {
  lines: Line[]
  ids: string[]
  excluded: { id: string; reason: string }[]
  title: string
  note: string
}
export function useDesk(start: Init) {
  const { atlas } = start
  const [p, setP] = useState(start.project),
    [viewer, setViewer] = useState(start.viewer)
  const [board, setBoard] = useState<Board>(
      start.project.files.some((f) => f.kind === 'docx') ? 'quote' : 'map',
    ),
    [modal, setModal] = useState<Modal | null>(null)
  const [selected, setSelected] = useState(''),
    [popup, setPopup] = useState(''),
    [model, setModel] = useState('')
  const [banner, setBanner] = useState(''),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [failed, setFailed] = useState('')
  const [draftLine, setDraftLine] = useState<Line | null>(null),
    [which, setWhich] = useState('')
  const [quick, setQuick] = useState(''),
    [preview, setPreview] = useState<Preview | null>(null),
    [drawer, setDrawer] = useState(false)
  const [undoTo, setUndo] = useState(0),
    [jump, setJump] = useState<{ id: string; at: number } | null>(null)
  const canEdit = viewer.role === 'sales'
  const running = useRef(Promise.resolve()),
    current = useRef(p),
    front = useRef(p),
    pending = useRef(0),
    failure = useRef(''),
    loading = useRef(false),
    flashTimer = useRef(0)
  const calc = useMemo(() => calculate(p.draft, p.book, atlas, p.sources, p.grants), [p, atlas])
  const issues = useMemo(() => audit(p.draft, p.book, atlas, p.sources, p.grants, p.decisions), [p, atlas])
  const openIssues = issues.filter((f) => !f.resolved)
  const line = p.draft.lines.find((l) => l.id === selected)
  const q = line ? calc.byId[line.id] : null
  function toast(message: string) {
    setBanner(message)
    clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setBanner(''), 3700)
  }
  function assign(v: Project) {
    front.current = v
    setP(v)
    sessionStorage.setItem('active-project', v.id)
  }
  function select(k: string, locate = false) {
    setSelected(k)
    setPopup('')
    if (locate) setJump({ id: k, at: Date.now() })
    if (k) setDrawer(true)
  }
  function open(name: Modal, k?: string) {
    setWhich(k || '')
    setModal(name)
    setPopup('')
  }
  function close() {
    setModal(null)
    setDraftLine(null)
    setWhich('')
  }
  function tab(b: Board) {
    setBoard(b)
    setPopup('')
    setPreview(null)
    setDrawer(false)
  }
  function edit(k: string) {
    select(k)
    open('line', k)
  }
  function add(params: Partial<Line> = {}) {
    setDraftLine(makeLine({ a: '410100', b: '', ...params }))
    open('add')
  }
  function onError(e: any) {
    toast(e.message || '请求失败，请刷新后重试')
  }
  function update(transform: (d: Draft) => Draft, label: string, book?: Book) {
    if (!canEdit || busy || failure.current) {
      toast(failure.current || '当前角色只读')
      return
    }
    const old = front.current,
      draft = transform(old.draft)
    setPreview(null)
    const next = { ...old, draft, book: book || old.book, stage: 'draft' as const }
    try {
      calculate(draft, next.book, atlas, next.sources, next.grants)
    } catch {
      toast('金额超出计算范围，请检查输入')
      return
    }
    assign(next)
    setSaving(true)
    pending.current++
    running.current = running.current.then(async () => {
      if (failure.current) {
        pending.current--
        return
      }
      try {
        const prev = current.current
        const result = await post<Project>('save', { id: prev.id, rev: prev.rev, draft, label })
        current.current = result
        setUndo(prev.rev)
        if (pending.current === 1) assign(result)
      } catch (e: any) {
        failure.current = e.message
        setFailed(e.message)
      } finally {
        pending.current--
        if (!pending.current) setSaving(false)
      }
    })
  }
  function updateLines(lines: Line[], label: string) {
    update((d) => ({ ...d, lines: normalizeGroups(lines) }), label)
  }
  function patch(k: string, fields: Partial<Line>, label = '调整线路') {
    update((d) => ({ ...d, lines: d.lines.map((l) => (l.id === k ? { ...l, ...fields } : l)) }), label)
  }
  function pick(l: Line) {
    updateLines(setChoice(p.draft.lines, l), '选择比选档位')
    select(l.id)
  }
  function remove(l: Line) {
    updateLines(
      p.draft.lines.filter((r) => r.id !== l.id),
      '删除线路',
    )
    select('')
    close()
    toast('已移除，可撤销')
  }
  async function flush() {
    await running.current
    if (failure.current) throw Error(failure.current)
    const v = current.current
    return { id: v.id, rev: v.rev }
  }
  async function index() {
    const v = await post<Viewer>('index')
    setViewer(v)
    return v
  }
  async function run<T>(fn: () => Promise<T>, allowFail = false) {
    if (loading.current) return
    loading.current = true
    setBusy(true)
    try {
      if (!allowFail) await flush()
      return await fn()
    } catch (e) {
      onError(e)
    } finally {
      loading.current = false
      setBusy(false)
    }
  }
  function apply(v: Project, undo = false) {
    const old = current.current
    setUndo(undo && old.id === v.id ? old.rev : 0)
    current.current = v
    assign(v)
    setPreview(null)
    setQuick('')
    setFailed('')
    failure.current = ''
    if (old.id !== v.id) {
      select('')
      tab(v.files.some((f) => f.kind === 'docx') ? 'quote' : 'map')
    } else if (selected && !v.draft.lines.some((l) => l.id === selected)) select('')
    close()
    void index().catch(() => {})
  }
  function action(op: string, values: object = {}, message = '已保存', undo = false) {
    return run(async () => {
      const ref = await flush()
      const v = await post<Project>(op, { ...ref, ...values })
      apply(v, undo)
      toast(message)
      return v
    })
  }
  function reload() {
    void run(async () => {
      const v = await post<Project>('read', { id: current.current.id })
      apply(v)
      toast('已载入最新版本')
    }, true)
  }
  function undo() {
    if (undoTo) void action('restore', { target: undoTo }, '已还原到 V' + undoTo + ' 的内容')
  }
  function openProject(k: string) {
    void run(async () => apply(await post<Project>('read', { id: k })))
  }
  function review(action: string, reason = '', which = '') {
    return actionRequest(action, reason, which)
  }
  function actionRequest(kind: string, reason: string, which: string) {
    return action(
      'review',
      { action: kind, reason, which },
      (
        {
          grant: '特价授权已登记',
          decide: '裁决已记录，已复检',
          approve: '当前版本已模拟核准',
          submit: '已提交，请由审批员核准',
          reject: '已退回销售',
        } as Record<string, string>
      )[kind],
    )
  }
  function previewLines(v: Preview) {
    if (p.id !== front.current.id || p.rev !== front.current.rev || pending.current || failure.current) {
      toast('草稿刚刚发生变化，请重新预览')
      return
    }
    tab('map')
    close()
    setSelected('')
    setPreview(v)
  }
  function confirmPreview() {
    if (!preview) return
    updateLines(preview.lines, preview.title)
    setPreview(null)
    setQuick('')
    toast('已一次应用 ' + preview.ids.length + ' 条调整')
  }
  function share() {
    if (busy || saving || failed) {
      toast('请先等待本机保存完成')
      return
    }
    if (p.stage !== 'approved') {
      open('export')
      return
    }
    const w = window.open('about:blank', '_blank')
    if (!w) {
      toast('请允许本机工作台弹出客户窗口')
      return
    }
    w.opener = null
    // A new same-origin window inherits a copy of sessionStorage until explicitly cleared.
    w.sessionStorage.clear()
    void run(async () => {
      try {
        const info = await post('share', await flush())
        w.location.replace('/customer.html#' + info.token)
      } catch (e) {
        w.close()
        throw e
      }
    })
  }
  useEffect(() => {
    const fn = (ev: BeforeUnloadEvent) => {
      if (pending.current || failure.current) {
        ev.preventDefault()
        ev.returnValue = true
      }
    }
    window.addEventListener('beforeunload', fn)
    return () => window.removeEventListener('beforeunload', fn)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modal) {
          close()
        } else if (preview) setPreview(null)
        else if (popup) setPopup('')
        else {
          select('')
          setDrawer(false)
        }
      }
      if ((e.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]')) return
      if (e.ctrlKey && e.key === 'z' && !modal) {
        e.preventDefault()
        undo()
      }
      if (e.ctrlKey && e.key === 'k') {
        e.preventDefault()
        document.getElementById('smart-input')?.focus()
      }
      if (e.key === '/' && !modal) {
        e.preventDefault()
        document.getElementById('place-search')?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  return {
    p,
    viewer,
    atlas,
    calc,
    issues,
    openIssues,
    line,
    q,
    board,
    modal,
    selected,
    popup,
    model,
    banner,
    busy,
    saving,
    failed,
    draftLine,
    which,
    quick,
    preview,
    drawer,
    undoTo,
    jump,
    canEdit,
    setViewer,
    setBoard,
    setPopup,
    setSelected,
    setQuick,
    setPreview,
    setDrawer,
    setModel,
    setWhich,
    setDraftLine,
    toast,
    select,
    open,
    close,
    tab,
    edit,
    add,
    update,
    updateLines,
    patch,
    pick,
    remove,
    flush,
    index,
    run,
    apply,
    action,
    reload,
    undo,
    openProject,
    review,
    previewLines,
    confirmPreview,
    share,
    onError,
  }
}
export type Desk = ReturnType<typeof useDesk>
