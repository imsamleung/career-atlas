import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Database,
  Download,
  FileJson,
  FolderOpen,
  History,
  LockKeyhole,
  PanelRightOpen,
  RefreshCw,
  Upload,
  X,
  ChevronRight,
} from 'lucide-react'
import {
  groupLabels,
  parseJson,
  maxExchangeBytes,
  type MergeGroup,
  type MergePreview,
} from '../../src/shared/transfer.ts'
import { fileText, request, useAtlas } from './context.ts'
import { Heading } from './ui.tsx'
import { reviewLabels, type SavedEdition } from '../../src/shared/model.ts'
import type { Collection, ExchangeInput } from '../../src/core/schema.ts'
import { Paper } from './Builder.tsx'
import { EditRecord, Zone } from './Editing.tsx'
import logo from './atlas.svg'

type Start = { stamp: string; refresh: () => Promise<boolean> }
function errorMessage(e: unknown) {
  return e instanceof TypeError
    ? '連線中斷，請重新載入檢查結果。'
    : e instanceof Error
      ? e.message
      : '未能處理資料。'
}
type Incoming = NonNullable<ExchangeInput[Collection]>[number]
function describeIncoming(row: Incoming) {
  const label =
    'title' in row ? row.title : 'name' in row ? row.name : 'text' in row ? row.text : row.description
  const parts = [row.id, label]
  if ('role_id' in row) parts.push('歸屬 ' + row.work_id + ' / ' + row.role_id)
  if ('employer_id' in row) parts.push('僱主 ' + row.employer_id)
  if ('ongoing' in row)
    parts.push((row.start_date ?? '日期未填') + ' – ' + (row.ongoing ? '至今' : (row.end_date ?? '未填')))
  if ('primary' in row) {
    parts.push('首選 ' + row.primary.join('、'))
    if (row.extra?.length) parts.push('增補 ' + row.extra.join('、'))
  }
  if ('subject_id' in row) parts.push('對象 ' + row.subject_id)
  if ('source' in row && row.source) parts.push('來源 ' + row.source)
  if ('status' in row && row.status) parts.push(reviewLabels[row.status])
  return parts.join(' · ')
}
function IncomingRecords({ group, document }: { group: MergeGroup; document: ExchangeInput }) {
  // Only the selected file is shown. The server never echoes existing private
  // values to explain a conflict. Render full fields on explicit request only.
  const [reveal, setReveal] = useState(false)
  if (!group.added.length && !group.conflicts.length) return null
  const newIds = new Set(group.added)
  const lines =
    group.group === 'profile'
      ? group.added.map((name) =>
          [
            '新增',
            name,
            document.profile!.timezone,
            reviewLabels[document.profile!.status ?? 'needs-confirmation'],
          ].join(' · '),
        )
      : document[group.group]!.filter((r) => newIds.has(r.id)).map(describeIncoming)
  return (
    <>
      {!!lines.length && <p className="incoming-records">{lines.join('\n')}</p>}
      <details className="incoming-json" onToggle={(event) => setReveal(event.currentTarget.open)}>
        <summary>查看來源欄位（可能含私人內容）</summary>
        {reveal && <pre>{JSON.stringify(document[group.group], null, 2)}</pre>}
      </details>
    </>
  )
}
function Transfer({
  stamp,
  refresh,
  onCommit,
  demo,
}: Start & { onCommit?: (committing: boolean) => void; demo?: boolean }) {
  const [pending, setPending] = useState<{
    name: string
    document: ExchangeInput
    preview: MergePreview
  } | null>(null)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [confirmed, confirm] = useState(false)
  const preview = pending?.preview
  async function load(file: File) {
    if (busy) return
    wait(true)
    warn('')
    confirm(false)
    setPending(null)
    try {
      if (file.size > maxExchangeBytes) throw new Error('檔案超過 8 MiB，請精簡後重試。')
      let text
      try {
        text = new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer())
      } catch {
        throw new Error('檔案無法讀取，請選擇 UTF-8 編碼的 JSON。')
      }
      const document = parseJson(text)
      const preview = await request<MergePreview>('exchange/preview', { stamp, document })
      setPending({ name: file.name, document: document as ExchangeInput, preview })
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  async function example(kind: 'example' | 'schema') {
    wait(true)
    warn('')
    try {
      const data = await request('exchange/' + kind)
      fileText(
        kind === 'example' ? 'example.atlas.json' : 'atlas-v1.schema.json',
        JSON.stringify(data, null, 2) + '\n',
      )
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  async function apply() {
    if (!pending || !pending.preview.digest || busy || !confirmed || !pending.preview.added) return
    onCommit?.(true)
    wait(true)
    warn('')
    try {
      await request('exchange/merge', {
        stamp,
        document: pending.document,
        digest: pending.preview.digest,
        confirmed: true,
      })
      setPending(null)
      await refresh()
    } catch (e) {
      confirm(false)
      warn(errorMessage(e))
    } finally {
      onCommit?.(false)
      wait(false)
    }
  }
  return (
    <div className="transfer">
      {demo && <p className="warning">示範服務結束後，匯入內容會清除。請只使用虛構資料。</p>}
      <p>所有來源都使用 Atlas JSON v1。先在來源端轉換，再選擇檔案核對。匯入只會新增資料。</p>
      <div className="transfer-links">
        <button type="button" className="text-action" onClick={() => void example('example')} disabled={busy}>
          <FileJson size={15} />
          下載範例
        </button>
        <button type="button" className="text-action" onClick={() => void example('schema')} disabled={busy}>
          <BookOpen size={15} />
          下載 JSON Schema
        </button>
      </div>
      <label className="file-picker">
        <Upload size={20} />
        <span>{pending ? pending.name : '選擇 Atlas JSON 檔案'}</span>
        <small>{pending ? '按此更換檔案' : 'UTF-8 · 上限 8 MiB'}</small>
        <input
          type="file"
          disabled={busy}
          aria-label="選擇 Atlas JSON 檔案"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void load(f)
          }}
        />
      </label>
      {busy && <p role="status">正在核對資料…</p>}
      {preview && (
        <div className="merge-preview">
          <h3>核對匯入內容</h3>
          <p role="status">
            新增 {preview.added} 項 · 相同 {preview.identical} 項 · 衝突 {preview.conflicts} 項
          </p>
          <div className="merge-details">
            {preview.groups.map((g) => (
              <details key={g.group} open={g.conflicts.length > 0}>
                <summary>
                  {groupLabels[g.group]} · {g.added.length} 新增
                  {g.identical.length > 0 ? ' · ' + g.identical.length + ' 相同' : ''}
                  {g.conflicts.length > 0 ? ' · ' + g.conflicts.length + ' 衝突' : ''}
                </summary>
                {g.differences.map((d) => (
                  <p key={d.id} className="warning">
                    衝突 · {d.id} · {d.fields.join('、')}
                  </p>
                ))}
                {pending && <IncomingRecords group={g} document={pending.document} />}
                {g.identical.length > 0 && <p>略過 · {g.identical.join('、')}</p>}
              </details>
            ))}
          </div>
          {preview.warnings.map((s, i) => (
            <p key={i} className="warning">
              {s}
            </p>
          ))}
          {preview.conflicts > 0 ? (
            <p role="alert" className="warning">
              相同代號的內容不同，整批未寫入。請先修正來源。已有個人檔時可省略 profile。
            </p>
          ) : !preview.added ? (
            <p>所有項目都已存在，毋須重複匯入。</p>
          ) : (
            <label className="entry-check">
              <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
              我已核對資料、來源及核實狀態，同意加入此工作區。
            </label>
          )}
          <div className="action-row">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setPending(null)
                confirm(false)
                warn('')
              }}
            >
              取消
            </button>
            {preview.added > 0 && !preview.conflicts && (
              <button className="btn primary" disabled={busy || !confirmed} onClick={() => void apply()}>
                確認匯入 {preview.added} 項
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <p className="entry-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function Welcome({ stamp, refresh }: Start) {
  const [mode, setMode] = useState<'create' | 'import'>('create')
  const [name, setName] = useState('')
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  async function start(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    wait(true)
    warn('')
    try {
      await request('workspace', { name: name.trim(), zone, stamp })
      await refresh()
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <main className="welcome">
      <header>
        <div className="brand">
          <img src={logo} alt="" width="36" height="36" />
          Career Atlas
        </div>
        <a href={busy ? undefined : '/?demo'} aria-disabled={busy || undefined} className="btn">
          <PanelRightOpen size={16} />
          試用示範
        </a>
      </header>
      <div className="welcome-content">
        <section className="welcome-note">
          <div className="local-label">
            <LockKeyhole size={15} />
            本機私人工作區
          </div>
          <h1>
            整理你的經歷，
            <br />
            <span>寫出下一份履歷。</span>
          </h1>
          <p>記下一段任職和具體成果，按求職方向挑選原句。每次寫履歷，都能回頭核對當時的工作與證據。</p>
          <div className="route-art" aria-hidden="true">
            <svg viewBox="0 0 430 94" fill="none">
              <path
                d="M2 57h51c34 0 35-36 70-36h52c43 0 38 49 84 49h49c33 0 44-39 78-39h42"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
              {[
                [36, 57],
                [151, 21],
                [276, 70],
                [402, 31],
              ].map(([x, y], i) => (
                <g key={x}>
                  <circle cx={x} cy={y} r="16" fill="white" stroke="currentColor" />
                  <circle cx={x} cy={y} r="6" fill={i === 3 ? '#0f816d' : '#5754d8'} />
                </g>
              ))}
            </svg>
          </div>
        </section>
        <section className="panel welcome-form" aria-label="開始使用">
          <div className="mode-choice">
            <button aria-pressed={mode === 'create'} disabled={busy} onClick={() => setMode('create')}>
              建立工作區
            </button>
            <button aria-pressed={mode === 'import'} disabled={busy} onClick={() => setMode('import')}>
              從檔案匯入
            </button>
          </div>
          {mode === 'create' ? (
            <form className="workspace-form" onSubmit={start}>
              <h2>建立個人檔</h2>
              <label>
                履歷顯示名稱
                <input
                  required
                  maxLength={140}
                  autoComplete="off"
                  placeholder="輸入履歷使用的姓名"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <Zone value={zone} change={setZone} />
              <p className="storage-note">
                <Database size={16} />
                資料儲存在這部電腦，無需帳戶。工作區未加密，請使用受信任的個人帳戶。
              </p>
              {error && (
                <p className="entry-error" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="btn primary" disabled={busy || !name.trim() || !zone}>
                {busy ? '正在建立…' : '建立並開始'}
                <ArrowRight size={16} />
              </button>
            </form>
          ) : (
            <>
              <h2>從現有資料開始</h2>
              <Transfer stamp={stamp} refresh={refresh} onCommit={wait} />
            </>
          )}
        </section>
      </div>
    </main>
  )
}

function PrivateExport() {
  const { data } = useAtlas()
  const [confirmed, confirm] = useState(false)
  const [message, show] = useState('')
  const [busy, wait] = useState(false)
  async function save() {
    wait(true)
    show('')
    try {
      const content = await request('exchange/export', { stamp: data.stamp, confirmed: true })
      fileText(
        'career-atlas-' + new Date().toISOString().slice(0, 10) + '.atlas.json',
        JSON.stringify(content),
      )
      show('已產生私人資料檔，請妥善保管。')
      confirm(false)
    } catch (e) {
      show(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel settings-card">
      <h2>
        <LockKeyhole size={18} />
        匯出工作區資料
      </h2>
      <p>
        Atlas JSON
        包括姓名、僱主、原句、私人筆記和佐證。這份檔案可供另一個工作區匯入，不包括履歷歷史版本或公開授權。
      </p>
      <label className="entry-check">
        <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
        我會把未加密的私人資料存放在安全位置。
      </label>
      <button type="button" className="btn" disabled={busy || !confirmed} onClick={() => void save()}>
        <Download size={16} />
        匯出私人 JSON
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
function Backup() {
  const { data } = useAtlas()
  const [path, show] = useState('')
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  async function save() {
    wait(true)
    warn('')
    show('')
    try {
      const result = await request<{ path: string }>('backup', { stamp: data.stamp, confirmed: true })
      show(result.path)
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel settings-card">
      <h2>
        <Database size={18} />
        本機備份
      </h2>
      <p>備份包括私人資料和已保存的履歷版本，未經加密。還原時會建立新工作區，所有網站案例需重新批准。</p>
      <button type="button" className="btn" disabled={busy} onClick={() => void save()}>
        {busy ? '正在核對…' : '建立本機備份'}
      </button>
      {path && (
        <p role="status">
          已建立並核對備份。請另存一份至安全位置。<code className="backup-path">{path}</code>
        </p>
      )}
      {error && (
        <p role="alert" className="entry-error">
          {error}
        </p>
      )}
    </section>
  )
}
type VersionFile = { filename: string; text: string }
function VersionReader({ file, close }: { file: VersionFile; close: () => void }) {
  const { data } = useAtlas()
  const ref = useRef<HTMLDialogElement>(null)
  const [value] = useState<SavedEdition>(() => JSON.parse(file.text).edition)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="version-reader"
      ref={ref}
      aria-label="已保存的私人版本"
      onClose={close}
      onClick={(event) => {
        if (event.target === ref.current) ref.current.close()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="version-head">
        <div>
          <h2>
            {value.title} · {value.format === 'cv' ? 'CV' : 'Résumé'}
          </h2>
          <small>
            {new Date(value.created).toLocaleString('zh-HK', { timeZone: data.timezone })} · Atlas{' '}
            {value.engine}
          </small>
        </div>
        <button className="icon" aria-label="關閉已保存版本" onClick={() => ref.current?.close()}>
          <X size={19} />
        </button>
      </div>
      <div className="version-scroll">
        <p>這是當時保存的私人紀錄，未套用後來的修訂。再次申請職位前，請在編輯器核對最新資料。</p>
        <details>
          <summary>當時選用的 {value.count} 句</summary>
          <p>{value.ids.join('、')}</p>
        </details>
        <Paper packet={value.packet} />
        <button className="btn" type="button" onClick={() => fileText(file.filename, file.text)}>
          <Download size={16} />
          下載私人版本
        </button>
      </div>
    </dialog>
  )
}
export function Settings() {
  const { data, refresh, toast, reload, busy } = useAtlas()
  const openedBy = useRef<HTMLButtonElement>(null)
  const [version, present] = useState<VersionFile | null>(null)
  const [opening, openingVersion] = useState('')
  async function openVersion(id: string) {
    openingVersion(id)
    try {
      present(await request<VersionFile>('versions/open', { stamp: data.stamp, id }))
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      openingVersion('')
    }
  }
  return (
    <>
      <Heading title="資料管理" description="管理個人資料、匯入來源和已保存的履歷版本。">
        <button className="btn" onClick={reload} disabled={busy}>
          <RefreshCw size={16} />
          重新載入
        </button>
      </Heading>
      <div className="settings-grid">
        <div>
          <section className="panel settings-card">
            <h2>
              <Database size={18} />
              {data.name}
            </h2>
            <p>
              {data.location === 'demo' ? '暫存示範' : '本機工作區'} · {data.recordCount} 項資料 · 修訂{' '}
              {data.revision}
            </p>
            <p>
              {data.timezone} · {data.workspaceId.slice(0, 8)}
            </p>
            {data.profileStatus !== 'user-confirmed' && <p>個人檔待確認，請編輯並核對資料。</p>}
            {!!data.profileGaps.length && <p>請在「資料檢查」處理 {data.profileGaps.join('、')}。</p>}
            <EditRecord
              initial={{
                kind: 'profile',
                name: data.name,
                timezone: data.timezone,
                languages: data.profileLanguages,
                defaultPosition: data.defaultPosition,
              }}
              label="編輯個人檔"
            />
            {data.location === 'local' && (
              <a href="/?demo" className="text-action">
                開啟獨立示範
                <ArrowRight size={15} />
              </a>
            )}
          </section>
          <section className="panel settings-card">
            <h2>
              <FolderOpen size={18} />
              匯入資料
            </h2>
            <Transfer
              stamp={data.stamp}
              demo={data.location === 'demo'}
              refresh={async () => {
                const ok = await refresh()
                if (ok) toast('已匯入工作區，原有資料保持不變。')
                return ok
              }}
            />
          </section>
        </div>
        <div>
          <PrivateExport />
          {data.location === 'local' && <Backup />}
          <section className="panel settings-card">
            <h2>
              <History size={18} />
              已保存的履歷版本
            </h2>
            <p>選擇版本查看當時的成稿和選句。日後修訂不會改動這些私人紀錄。</p>
            {version && (
              <VersionReader
                file={version}
                close={() => {
                  present(null)
                  openedBy.current?.focus()
                }}
              />
            )}
            {!data.versions.length && (
              <p className="storage-note">
                <Check size={16} />
                在履歷編輯器開啟「匯出」，選擇「{data.location === 'demo' ? '暫存示範版本' : '保存私人版本'}
                」。
              </p>
            )}
            {data.versions.map((v) => (
              <button
                className="saved-version"
                disabled={!!opening}
                onClick={(event) => {
                  openedBy.current = event.currentTarget
                  void openVersion(v.id)
                }}
                key={v.id}
              >
                <span>
                  <strong>
                    {v.title} · {v.format === 'cv' ? 'CV' : 'Résumé'}
                  </strong>
                  <small>
                    {new Date(v.created).toLocaleString('zh-HK', { timeZone: data.timezone })} · {v.count} 句
                  </small>
                </span>
                {opening === v.id ? <span role="status">讀取中…</span> : <ChevronRight size={17} />}
              </button>
            ))}
          </section>
        </div>
      </div>
    </>
  )
}
