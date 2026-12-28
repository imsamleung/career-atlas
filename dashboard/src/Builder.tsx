import { canonical } from '../../src/shared/canonical.ts'
import { EditRecord } from './Editing.tsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Printer,
  RotateCcw,
  Save,
  Settings2,
  X,
} from 'lucide-react'
import { compose, markdown } from '../../src/shared/compose.ts'
import { cvPositions, type SavedEdition } from '../../src/shared/model.ts'
import { compactTitle, fileText, request, RequestError, useAtlas, useUnsavedChanges } from './context.ts'
import { changed, preset, scopeOf } from './choices.ts'
import { Empty, Heading, Modal, Notes, Select } from './ui.tsx'
import { Paper } from './Paper.tsx'
import { Chooser, NotIncluded } from './Chooser.tsx'
import { VersionList } from './Versions.tsx'

type Output = 'markdown' | 'json' | 'version'

// Set the title before handing off to Chrome (filename) and for native
// browser print events (PDF metadata). Either path may end in cancellation.
function useApplicationPrint() {
  const previous = useRef<string | null>(null)
  const begin = useCallback(() => {
    previous.current ??= document.title
    document.title = 'CV'
  }, [])
  const restore = useCallback(() => {
    if (previous.current === null) return
    document.title = previous.current
    previous.current = null
  }, [])
  useLayoutEffect(() => {
    window.addEventListener('beforeprint', begin)
    window.addEventListener('afterprint', restore)
    return () => {
      window.removeEventListener('beforeprint', begin)
      window.removeEventListener('afterprint', restore)
      restore()
    }
  }, [begin, restore])
  return () => {
    begin()
    try {
      window.print()
    } finally {
      restore()
    }
  }
}

function preview(data: ReturnType<typeof useAtlas>['data'], choice: ReturnType<typeof useAtlas>['choice']) {
  try {
    return { draft: compose(data, 'cv', choice.key, choice.ids, choice) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '請檢查選材' }
  }
}

// WebKit needs user activation when write() starts. Its promised data only
// resolves after validation. A stale response never supplies clipboard text.
async function copyChecked(text: Promise<string>) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const contents = text.then((value) => new Blob([value], { type: 'text/plain' }))
    const write = async () => navigator.clipboard.write([new ClipboardItem({ 'text/plain': contents })])
    // A permissions error can arrive before the server detects stale data.
    // Always surface the validation result first, even if the OS refused a copy.
    const [source, saved] = await Promise.allSettled([contents, write()])
    if (source.status === 'rejected') throw source.reason
    if (saved.status === 'rejected') throw saved.reason
  } else {
    const value = await text
    await navigator.clipboard.writeText(value)
  }
}

export function Builder({ showPaper, onPaper }: { showPaper: boolean; onPaper: (value: boolean) => void }) {
  const {
    data,
    choice,
    setChoice,
    selectVersion,
    toast,
    capture,
    stale,
    pauseOutput,
    reload,
    busy,
    editing,
    saved,
    go,
  } = useAtlas()
  const [menu, showMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuRoot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    // Touch selection in WebKit does not always focus a button. A blur event
    // alone can leave the menu open or remove an item just before its click.
    const outside = (e: Event) => {
      if (e.target instanceof Node && !menuRoot.current?.contains(e.target)) showMenu(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        showMenu(false)
        menuButton.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('focusin', outside)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('focusin', outside)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  const [naming, nameVersion] = useState(false)
  const [reset, askReset] = useState(false)
  const [label, setLabel] = useState('')
  const [exporting, wait] = useState(false)
  useUnsavedChanges(naming && !!label.trim())
  const [problem, warn] = useState('')
  const mobile = showPaper ? 'paper' : 'edit'
  const positions = cvPositions(data)
  const p = positions.find((p) => p.key === choice.key)!
  const { draft, error } = preview(data, choice)
  const printApplication = useApplicationPrint()
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    // Navigation, a reload, or any edit cancels a pending handoff, including
    // switching away and back to the same target before the response arrives.
    return () => active.current?.abort()
  }, [choice, data, busy, editing])
  const staleAlert = useRef<HTMLDivElement>(null)
  const outputAlert = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (stale) staleAlert.current?.focus()
    else if (problem) outputAlert.current?.focus()
  }, [stale, problem])
  const locked = !draft || exporting || busy || !!stale || !!choice.review || editing
  function switchTo(key: string, reset = false) {
    selectVersion(key, reset)
    warn('')
    setLabel('')
    askReset(false)
  }
  async function save(output: Output | 'print' | 'copy') {
    if (!draft || locked || active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    wait(true)
    warn('')
    showMenu(false)
    try {
      const kind = output === 'print' ? 'json' : output === 'copy' ? 'markdown' : output
      const validated = request<{ filename: string; text: string }>(
        'export',
        {
          key: choice.key,
          format: 'cv',
          scope: scopeOf(choice),
          label: output === 'version' ? label.trim() || undefined : undefined,
          ids: choice.ids,
          stamp: data.stamp,
          output: kind,
        },
        signal,
      ).then((file) => {
        signal.throwIfAborted()
        if (
          (kind === 'json' && file.text !== JSON.stringify(draft.packet, null, 2) + '\n') ||
          (kind === 'markdown' && file.text !== markdown(draft.packet))
        )
          throw new RequestError('成稿與預覽有差異，請重新載入後核對選句。')
        return file
      })
      if (output === 'copy') {
        await copyChecked(validated.then((file) => file.text))
        if (!signal.aborted) toast('已複製到剪貼簿')
      } else {
        const file = await validated
        if (signal.aborted) return
        if (output === 'print') printApplication()
        else if (output === 'version') {
          const version: SavedEdition = JSON.parse(file.text).edition
          if (
            version.source !== data.stamp ||
            version.key !== choice.key ||
            JSON.stringify(version.ids) !== JSON.stringify(choice.ids) ||
            canonical(version.packet) !== canonical(draft.packet)
          ) {
            pauseOutput('版本與預覽不符，請重新載入後核對。')
            return
          }
          saved({
            id: version.id,
            key: version.key,
            created: version.created,
            format: version.format,
            title: version.title,
            count: version.count,
            engine: version.engine,
          })
          setLabel('')
          toast(
            data.location === 'demo'
              ? '版本已暫存，示範服務結束後清除。'
              : '已保存私人版本。可在「版本紀錄」重看。',
          )
        } else {
          fileText(file.filename, file.text)
          toast('已送出履歷草稿下載要求')
        }
      }
    } catch (e) {
      if (signal.aborted) return
      if (
        e instanceof RequestError &&
        (output !== 'version' || /重新載入|資料已更新|工作區已變更/.test(e.message))
      )
        pauseOutput(e.message)
      else if (output === 'copy') warn('未能複製，請檢查本機連線及剪貼簿權限，或下載 Markdown。')
      else warn(e instanceof Error ? e.message : '未能匯出，請重試。')
    } finally {
      nameVersion(false)
      active.current = null
      wait(false)
    }
  }
  return (
    <>
      <Heading title="我的 CV">
        <div className="action-row cv-actions">
          <button
            className="btn print-btn"
            aria-describedby="print-tip"
            disabled={locked}
            onClick={() => void save('print')}
          >
            <Printer size={15} />
            列印 / PDF
          </button>
          <div className="menu-wrap" ref={menuRoot}>
            <button
              className="btn"
              ref={menuButton}
              aria-expanded={menu && !locked}
              disabled={locked}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                showMenu(!menu)
              }}
            >
              <Download size={15} />
              匯出
              <ChevronDown size={14} />
            </button>
            {menu && !locked && (
              <div className="download-menu">
                <button onClick={() => void save('markdown')}>英文履歷 · Markdown</button>
                <button onClick={() => void save('json')}>排版資料 · JSON</button>
              </div>
            )}
          </div>
          <button
            className="btn primary save-version"
            disabled={locked}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              nameVersion(true)
            }}
          >
            <Save size={15} />
            {data.location === 'demo' ? '暫存示範版本' : '保存版本'}
          </button>
        </div>
      </Heading>
      {naming && draft && (
        <Modal
          title="保存版本"
          dismiss={() => {
            if (!exporting) nameVersion(false)
          }}
        >
          <form
            className="workspace-form"
            onSubmit={(e) => {
              e.preventDefault()
              void save('version')
            }}
          >
            <h2>{data.location === 'demo' ? '暫存示範版本' : '保存私人版本'}</h2>
            <p>
              {p.title} · {draft.packet.experience.length} 段任職 · {choice.ids.length} 句 ·{' '}
              {draft.packet.education.length} 項學歷
            </p>
            {choice.saved && <small>已保存相同選材，確認會另存一份版本。</small>}
            {!!draft.warnings.length && <p className="warning">{draft.warnings.join('、')}</p>}
            <label>
              版本名稱（選填）
              <input
                maxLength={100}
                autoComplete="off"
                disabled={exporting}
                placeholder={p.title}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <NotIncluded position={p} />
            <small>
              {data.location === 'demo'
                ? '示範內容只會保留至服務結束。'
                : '保存目前預覽和選句至「版本紀錄」，不會下載檔案。'}
            </small>
            <div className="action-row">
              <button type="button" className="btn" disabled={exporting} onClick={() => nameVersion(false)}>
                取消
              </button>
              <button className="btn primary" disabled={locked}>
                {exporting ? '保存中…' : '確認保存'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {reset && (
        <Modal title="還原預設" dismiss={() => askReset(false)}>
          <h2>還原預設選句？</h2>
          <p>本分頁目前的選句、任職及學歷選項會重設。已保存的版本不會改動。</p>
          <div className="action-row">
            <button className="btn" onClick={() => askReset(false)}>
              取消
            </button>
            <button className="btn primary" onClick={() => switchTo(choice.key, true)}>
              確認還原
            </button>
          </div>
        </Modal>
      )}
      <div className="build-options">
        {data.positions.length > 0 ? (
          <>
            <Select
              label="求職方向"
              value={p.key}
              onChange={(key) => switchTo(key)}
              options={data.positions.map((pos) => [pos.key, compactTitle(pos, data.positions)])}
            />
            <EditRecord
              key={p.key}
              initial={{ kind: 'position', id: p.key, title: p.title, summary: p.summary }}
              label="編輯方向與簡介"
            />
          </>
        ) : null}
        <button
          className="text-action save-selection"
          disabled={!draft || !!choice.review || !!stale || exporting}
          onClick={() => capture('position', choice.ids)}
        >
          {data.positions.length ? '另存為求職方向' : '為選句命名或加入簡介'}
        </button>
        {changed(choice) && (
          <button className="btn quiet reset" onClick={() => askReset(true)}>
            <RotateCcw size={14} />
            還原預設
          </button>
        )}
      </div>
      {choice.saved && (
        <div className="saved-notice">
          <CheckCircle2 size={16} /> {data.location === 'demo' ? '已暫存示範版本' : '已保存私人版本'}
          <VersionList savedId={choice.saved.id} />
        </div>
      )}
      {stale && (
        <div ref={staleAlert} tabIndex={-1} className="alert review-choice" role="alert">
          <span>{stale} 已暫停複製、列印及下載。</span>
          <button className="btn" disabled={busy} onClick={reload}>
            重新載入並核對
          </button>
        </div>
      )}
      {choice.review && (
        <div className="alert review-choice" role="alert">
          <span>
            {choice.review.previousTarget
              ? `原方向 ${choice.review.previousTarget} 已移除，請核對現有方向。`
              : '方向預設或可用素材已更新，請核對選句後再匯出。'}
            {!!choice.review.missing.length && ` 已移除失效項目 · ${choice.review.missing.join('、')}`}
          </span>
          <button
            className="btn"
            onClick={() => setChoice({ ...preset(p), ids: choice.ids, ...scopeOf(choice) })}
          >
            保留目前選句
          </button>
          <button className="btn" onClick={() => switchTo(choice.key, true)}>
            使用新預設
          </button>
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {draft && draft.warnings.length > 0 && (
        <details className="review-note" open={draft.missing.length > 0}>
          <summary aria-live="polite">
            定稿前核對 · {draft.warnings.length} 項{draft.missing.length > 0 ? ' · 已省略簡介' : ''}
          </summary>
          {draft.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      {problem && (
        <div ref={outputAlert} tabIndex={-1} role="alert" className="alert">
          <AlertCircle size={16} />
          <span>{problem}</span>
          <button className="icon" onClick={() => warn('')} aria-label="關閉提示">
            <X size={15} />
          </button>
        </div>
      )}
      <div className="segments mobile-build">
        <button
          aria-pressed={mobile === 'edit'}
          onClick={() => {
            onPaper(false)
            window.scrollTo(0, 0)
          }}
        >
          <Settings2 size={15} />
          選句
        </button>
        <button
          aria-pressed={mobile === 'paper'}
          onClick={() => {
            onPaper(true)
            window.scrollTo(0, 0)
          }}
        >
          <FileText size={15} />
          預覽
        </button>
      </div>
      <div className={'build-grid view-' + mobile}>
        <Chooser key={choice.key} position={p} />
        <section className={'preview' + (stale || choice.review || editing ? ' suspended' : '')}>
          <div className="preview-bar">
            <strong>英文預覽</strong>
            {draft && (
              <>
                <span>
                  {draft.packet.experience.length} 段任職 · {draft.packet.skills.length} 項技能
                </span>
                <button
                  type="button"
                  className="icon"
                  title="複製 Markdown"
                  aria-label="複製 Markdown"
                  disabled={locked}
                  onClick={() => void save('copy')}
                >
                  <Copy size={15} />
                </button>
              </>
            )}
          </div>
          {draft ? (
            <Paper packet={draft.packet} />
          ) : (
            <div className="panel">
              <Empty>請先處理上方的選材提示。</Empty>
            </div>
          )}
          <p id="print-tip">定稿時另加聯絡資料。列印時請核對頁數並關閉「頁首及頁尾」。</p>
          <div className="preview-context">
            <button className="text-action" onClick={() => go('timeline')}>
              修改工作經歷
            </button>
            <button className="text-action" onClick={() => go('education')}>
              修改學歷
            </button>
            <button className="text-action" onClick={() => go('settings')}>
              修改個人檔
            </button>
          </div>
          {!!data.notes[p.key] && (
            <details className="source-notes">
              <summary>方向筆記</summary>
              <Notes text={data.notes[p.key]} />
            </details>
          )}
        </section>
      </div>
    </>
  )
}
