import { useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpen,
  Database,
  Download,
  FileJson,
  FolderOpen,
  LockKeyhole,
  PanelRightOpen,
  Upload,
} from 'lucide-react'
import {
  groupLabels,
  parseJson,
  maxExchangeBytes,
  type MergeGroup,
  type MergePreview,
} from '../../src/shared/transfer.ts'
import { fileText, request, useAtlas, useUnsavedChanges } from './context.ts'
import { Heading } from './ui.tsx'
import { WelcomeGuide } from './UsageGuide.tsx'
import { reviewLabels } from '../../src/shared/model.ts'
import type { Collection, ExchangeInput } from '../../src/core/schema.ts'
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
    parts.push('預選 ' + row.primary.join('、'))
    const suggestions = [...(row.extra ?? []), ...(row.alternatives ?? [])]
    if (suggestions.length) parts.push('方向建議 ' + suggestions.join('、'))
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
  const nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [initialZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const [zone, setZone] = useState(initialZone)
  useUnsavedChanges(!!name || zone !== initialZone)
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
        <a
          href={busy ? undefined : '/?demo'}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={busy || undefined}
          className="btn"
        >
          <PanelRightOpen size={16} />
          試用示範<span className="sr-only">（另開分頁）</span>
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
          <p>
            填寫姓名和時區，開始整理自己的工作經歷。想先看看成品？按「試用示範」，另開分頁用虛構資料試編一份英文履歷。
          </p>
          <WelcomeGuide importing={mode === 'import'} start={() => nameInput.current?.focus()} />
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
                  ref={nameInput}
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
export function Settings() {
  const { data, refresh, toast } = useAtlas()
  return (
    <>
      <Heading title="資料管理" description="管理個人檔、匯入經歷或備份整個工作區。" />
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
              <a href="/?demo" className="text-action" target="_blank" rel="noopener noreferrer">
                另開分頁試用示範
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
        </div>
      </div>
    </>
  )
}
