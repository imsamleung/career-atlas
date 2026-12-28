import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ChevronRight,
  Command,
  Database,
  LockKeyhole,
  Menu,
  PanelLeft,
  RefreshCw,
  Plus,
  Settings2,
  BriefcaseBusiness,
  Search,
  X,
} from 'lucide-react'
import { cvPositions, type Snapshot } from '../../src/shared/model.ts'
import { changed, preset, reconcile, scopeOf, type Choice } from './choices.ts'
import {
  AtlasContext,
  pages,
  workPages,
  toolsPages,
  type Revision,
  useAtlas,
  personBadge,
  useUnsavedChanges,
  request,
  type IntakeKind,
  type Page,
  type Panel,
  type PanelType,
} from './context.ts'
import { Overview, Timeline, Education, Claims } from './Overview.tsx'
import { Projects, Skills, Evidence, Portfolio, Quality } from './Catalog.tsx'
import { Inspector } from './Inspector.tsx'
import { Capture, NextStep, positionDraft, type CaptureDraft } from './Capture.tsx'
import { EditDialog } from './Editing.tsx'
import { Versions } from './Versions.tsx'
import { Heading } from './ui.tsx'
import { Welcome, Settings } from './Workspace.tsx'
import { Builder } from './Builder.tsx'
import { WorkspaceGuide } from './UsageGuide.tsx'
import logo from './atlas.svg'
import './style.css'
import './builder.css'
import './workspace.css'
import './guide.css'
import './layout.css'

function locationPage(): Page {
  const key = window.location.hash.slice(1)
  return Object.hasOwn(pages, key) ? (key as Page) : 'overview'
}
function workspaceLabel(data: Snapshot) {
  return data.location === 'demo' ? '示範工作區' : '私人工作區'
}
function section(page: Page): Page {
  if (workPages.some((p) => p === page)) return 'timeline'
  if (toolsPages.some((p) => p === page)) return 'settings'
  return page
}
function SectionLinks({ page }: { page: Page }) {
  const { go } = useAtlas()
  const root = section(page)
  const links = root === 'timeline' ? workPages : root === 'settings' ? toolsPages : null
  if (!links) return null
  return (
    <nav
      aria-label={root === 'timeline' ? '工作經歷' : '工作區工具'}
      className={'section-links ' + root + '-links'}
    >
      {links.map((id) => {
        const { name, icon: Icon } = pages[id]
        return (
          <button key={id} aria-current={id === page ? 'page' : undefined} onClick={() => go(id)}>
            <Icon size={16} />
            {id === 'settings' ? '資料管理' : name}
          </button>
        )
      })}
    </nav>
  )
}
function Navigation({ page, close }: { page: Page; close: () => void }) {
  const { data, go, capture } = useAtlas()
  const buttons = [
    ['overview', pages.overview.icon, '首頁'],
    ['timeline', BriefcaseBusiness, '工作經歷'],
    ['builder', pages.builder.icon, '我的 CV'],
    ['versions', pages.versions.icon, '版本紀錄'],
  ] as const
  const active = section(page)
  return (
    <>
      <div className="brand">
        <img src={logo} width="34" height="34" alt="" />
        Career Atlas
        <button className="mobile icon" onClick={close} aria-label="關閉選單">
          <X size={18} />
        </button>
      </div>
      <button className="btn add-button" onClick={() => capture(data.jobs.length ? 'claim' : 'job')}>
        <Plus size={16} />
        新增紀錄
      </button>
      <nav aria-label="主選單" className="nav-group primary-nav">
        {buttons.map(([id, Icon, name]) => (
          <button key={id} onClick={() => go(id)} aria-current={id === active ? 'page' : undefined}>
            <Icon size={18} />
            {name}
            {id === 'versions' && !!data.versions.length && (
              <span aria-hidden="true">{data.versions.length}</span>
            )}
          </button>
        ))}
      </nav>
      <div className="nav-group settings-nav">
        <button aria-current={active === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
          <Settings2 size={18} />
          工作區設定
          {data.health.some((c) => c.ok === false) && <i className="problem" aria-label="資料待處理" />}
        </button>
      </div>
      <div className="nav-foot">
        <div className="user-badge">{personBadge(data.name)}</div>
        <div>
          <strong>{data.name}</strong>
          <small>
            <LockKeyhole size={11} /> {workspaceLabel(data)}
          </small>
        </div>
      </div>
    </>
  )
}
function App() {
  const [setup, setSetup] = useState<string | null>(null)
  const [data, setData] = useState<Snapshot | null>(null)
  // The most recent selection comes first. Drafts stay in this tab's memory only.
  const [drafts, setDrafts] = useState<Choice[]>([])
  const [lastRead, setLastRead] = useState('')
  const [stale, pauseOutput] = useState('')
  const [preview, showPreview] = useState(false)
  const [editing, edit] = useState<Revision | null>(null)
  const choice = drafts[0]
  const [page, setPage] = useState<Page>(locationPage)
  const [input, setInput] = useState<{ kind: IntakeKind; ids: string[] }>({ kind: 'job', ids: [] })
  const [forms, setForms] = useState<Partial<Record<IntakeKind, CaptureDraft>>>({})
  const pending = useUnsavedChanges(
    !!editing || Object.keys(forms).length > 0 || drafts.some((d) => !d.saved && changed(d)),
  )
  const currentWorkspace = useRef('')
  const latestRead = useRef(0)
  const [stack, setStack] = useState<Panel[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const menu = useRef<HTMLDialogElement>(null)
  const timeout = useRef(0)
  const toast = useCallback((text: string) => {
    setNotice(text)
    window.clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setNotice(''), 2800)
  }, [])
  const reload = useCallback(async () => {
    const read = ++latestRead.current
    setBusy(true)
    try {
      const next = await request<Snapshot | { setup: true; stamp: string }>('data')
      if (latestRead.current !== read) return false
      if (
        currentWorkspace.current &&
        ('setup' in next || next.workspaceId !== currentWorkspace.current) &&
        pending.current
      ) {
        if (
          !window.confirm(
            '本機服務已切換工作區。載入新工作區會清除本分頁尚未儲存的內容。要捨棄草稿並繼續嗎？',
          )
        ) {
          pauseOutput('本機工作區已切換。請先回到原工作區再重新載入。')
          return false
        }
      }
      if ('setup' in next) {
        currentWorkspace.current = ''
        setSetup(next.stamp)
        setData(null)
        setForms({})
        setDrafts([])
        setStack([])
        setError('')
        return true
      }
      setSetup(null)
      const workspaceId = next.workspaceId
      const switched = currentWorkspace.current !== workspaceId
      currentWorkspace.current = workspaceId
      if (switched) {
        setInput({ kind: 'job', ids: [] })
        setForms({})
        showPreview(false)
      }
      setDrafts((previous) => reconcile(switched ? [] : previous, next))
      pauseOutput('')
      setStack([])
      setError('')
      setLastRead(new Date().toLocaleString('zh-HK', { timeZone: next.timezone }))
      setData(next)
      return true
    } catch (e) {
      if (latestRead.current !== read) return false
      setError(
        e instanceof TypeError
          ? '未能連接本機服務，請確認 Career Atlas 仍在運行。'
          : e instanceof Error
            ? e.message
            : '讀取失敗',
      )
      return false
    } finally {
      if (latestRead.current === read) setBusy(false)
    }
  }, [pending])
  useEffect(() => {
    void reload()
  }, [reload])
  const inspect = useCallback((type: PanelType, id = '') => {
    setStack((s) => [...s.filter((p) => !(type === p.type && id === p.id)).slice(-9), { type, id }])
  }, [])
  function go(target: Page, paper = false) {
    showPreview(paper)
    menu.current?.close()
    setStack([])
    window.location.hash = target
    setPage(target)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const navigate = () => {
      if (editing) {
        window.history.replaceState(null, '', '#' + page)
        return
      }
      if (locationPage() !== page) showPreview(false)
      setPage(locationPage())
      setStack([])
      window.scrollTo(0, 0)
    }
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (document.querySelector('dialog[open]:not(.nav-dialog)')) return
        menu.current?.close()
        inspect('search')
      }
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', keys)
    }
  }, [inspect, editing, page])
  useEffect(() => {
    document.title = (setup ? '開始使用' : pages[page].name) + ' · Career Atlas'
  }, [page, setup])
  if (setup && !error)
    return (
      <Welcome
        stamp={setup}
        refresh={async () => {
          const ok = await reload()
          if (ok) go('overview')
          return ok
        }}
      />
    )
  if (!data || !choice || error)
    return (
      <main className="load-state">
        <img alt="" width="44" src={logo} />
        <h1>{error ? '資料庫需要檢查' : '正在開啟本機工作區'}</h1>
        {error ? (
          <>
            <p role="alert">
              <AlertCircle size={17} />
              {error}
            </p>
            <button className="btn primary" disabled={busy} onClick={reload}>
              重新載入
            </button>
          </>
        ) : (
          <p>正在核對來源與選句</p>
        )}
      </main>
    )
  const positions = cvPositions(data)
  const setChoice = (next: Choice) => {
    setDrafts((prev) => [{ ...next, saved: undefined }, ...prev.filter((d) => d.key !== next.key)])
  }
  const selectVersion = (key: string, reset = false) => {
    const p = positions.find((p) => p.key === key)
    if (!p) return
    setDrafts((prev) => [
      (!reset && prev.find((d) => d.key === key)) || preset(p),
      ...prev.filter((d) => d.key !== key),
    ])
  }
  const builder = (key?: string, paper = false) => {
    if (key) selectVersion(key)
    go('builder', paper)
  }
  const navigation = <Navigation page={page} close={() => menu.current?.close()} />
  const readAgain = () => {
    void reload().then((ok) => {
      if (ok) toast('已從' + workspaceLabel(data) + '重新載入')
    })
  }
  const screens = {
    overview: <Overview />,
    timeline: <Timeline />,
    projects: <Projects />,
    claims: <Claims />,
    education: <Education />,
    versions: <Versions />,
    skills: <Skills />,
    evidence: <Evidence />,
    builder: positions.length ? (
      <Builder key={data.stamp} showPaper={preview} onPaper={showPreview} />
    ) : (
      <>
        <Heading title="我的 CV" />
        <NextStep />
      </>
    ),
    capture: (
      <Capture
        kind={input.kind}
        initial={input.ids}
        key={input.kind + data.workspaceId}
        refresh={reload}
        drafts={forms}
        update={(value) => {
          setForms((old) => {
            if (!value && old[input.kind] !== forms[input.kind]) return old
            const next = { ...old }
            if (value) next[input.kind] = value
            else delete next[input.kind]
            return next
          })
          setInput((previous) =>
            previous === input && previous.ids.length ? { kind: input.kind, ids: [] } : previous,
          )
        }}
      />
    ),
    portfolio: <Portfolio />,
    quality: <Quality lastRead={lastRead} />,
    settings: <Settings key={data.stamp} />,
  }
  return (
    <AtlasContext.Provider
      value={{
        data,
        choice,
        stale,
        pauseOutput,
        setChoice,
        selectVersion,
        edit,
        editing: !!editing,
        saved: (edition) => {
          setData((prev) =>
            prev && prev.workspaceId === data.workspaceId
              ? { ...prev, versions: [edition, ...prev.versions.filter((v) => v.id !== edition.id)] }
              : prev,
          )
          setDrafts((prev) =>
            prev.map((d) => (d === choice ? { ...d, saved: { id: edition.id, stamp: data.stamp } } : d)),
          )
        },
        builder,
        capture: (kind, ids = []) => {
          // A selection brought in from the builder is already a draft, even
          // before the first keystroke. Never overwrite one in progress.
          if (kind === 'position' && ids.length && !forms.position) {
            setForms((old) => ({ ...old, position: positionDraft(ids, scopeOf(choice)) }))
            setInput({ kind, ids: [] })
          } else setInput({ kind, ids })
          go('capture')
        },
        go,
        inspect,
        toast,
        busy,
        refresh: reload,
        reload: readAgain,
      }}
    >
      <div className={'workspace' + (collapsed ? ' collapsed' : '')}>
        <aside className="sidebar">{navigation}</aside>
        <dialog
          className="nav-dialog"
          ref={menu}
          aria-label="工作區選單"
          onClick={(e) => {
            if (e.target === menu.current) menu.current.close()
          }}
        >
          <div className="nav-mobile">{navigation}</div>
        </dialog>
        <div className="work-body">
          <header className="topbar">
            <button
              className="icon desktop"
              aria-label={collapsed ? '展開側欄' : '收起側欄'}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft size={18} />
            </button>
            <button className="icon mobile" aria-label="開啟選單" onClick={() => menu.current?.showModal()}>
              <Menu size={21} />
            </button>
            <span className="header-division" />
            <div className="crumb">
              <span>{workspaceLabel(data)}</span>
              <ChevronRight size={14} />
              <strong>{pages[page].name}</strong>
            </div>
            <div className="header-actions">
              <button className="global-search" onClick={() => inspect('search')} aria-label="搜尋全部紀錄">
                <Search size={16} />
                <span>搜尋項目、技能、原句</span>
                <kbd>
                  <Command size={11} /> K
                </kbd>
              </button>
              <WorkspaceGuide key={page} page={page} kind={input.kind} />
              <button
                className="icon"
                aria-label="重新讀取資料"
                title={'從' + workspaceLabel(data) + '重新讀取 · 上次讀取 ' + lastRead}
                disabled={busy}
                onClick={readAgain}
              >
                <RefreshCw size={17} className={busy ? 'spin' : ''} />
              </button>
              <span className="header-division" />
              <button className="local-status" onClick={() => go('settings')}>
                <Database size={15} />
                {data.location === 'demo' ? '示範庫 · 不保留' : '本機工作區'}
                <i className={data.health.every((c) => c.ok !== false) ? 'ok' : 'problem'} />
              </button>
            </div>
          </header>
          {data.location === 'demo' && (
            <div className="demo-bar">
              示範模式 · 資料只保留到服務結束。
              {window.location.search === '?demo' && <a href="/">返回私人工作區</a>}
            </div>
          )}
          <main className={'main ' + page}>
            {page !== 'builder' && stale && (
              <div className="alert review-choice" role="alert">
                <span>{stale}</span>
                <button className="btn" disabled={busy} onClick={reload}>
                  重新載入並核對
                </button>
              </div>
            )}
            <SectionLinks page={page} />
            {screens[page]}
          </main>
        </div>
      </div>
      {!!stack.length && (
        <Inspector
          panel={stack.at(-1)!}
          canGoBack={stack.length > 1}
          back={() => setStack((prev) => prev.slice(0, -1))}
          close={() => setStack([])}
          notice={notice}
        />
      )}
      {editing && <EditDialog {...editing} close={() => edit(null)} />}
      {!stack.length && notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </AtlasContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
