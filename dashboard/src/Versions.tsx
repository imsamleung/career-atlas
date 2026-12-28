import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, CopyPlus, Download, FileText, X } from 'lucide-react'
import type { Edition, SavedEdition } from '../../src/shared/model.ts'
import { compactTitle, fileText, includes, request, useAtlas } from './context.ts'
import { fromEdition } from './choices.ts'
import { Empty, Heading, TextSearch } from './ui.tsx'
import { Paper } from './Paper.tsx'

type VersionFile = { filename: string; text: string }
function VersionReader({ file, close }: { file: VersionFile; close: () => void }) {
  const { data, choice, setChoice, builder, stale, toast, busy } = useAtlas()
  const ref = useRef<HTMLDialogElement>(null)
  const [value] = useState<SavedEdition>(() => JSON.parse(file.text).edition)
  const [review, setReview] = useState(false)
  const number = data.versions.length - data.versions.findIndex((v) => v.id === value.id)
  const next = fromEdition(data, value, choice.key)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  function toggle(review: boolean) {
    setReview(review)
    ref.current?.scrollTo(0, 0)
    ref.current?.querySelector('.version-scroll')?.scrollTo(0, 0)
    requestAnimationFrame(() => ref.current?.querySelector('h2')?.focus({ preventScroll: true }))
  }
  return (
    <dialog
      className="version-reader"
      ref={ref}
      aria-label="已保存的私人版本"
      onCancel={(e) => {
        e.preventDefault()
        if (review) toggle(false)
        else close()
      }}
      onClick={(event) => {
        if (event.target === ref.current) close()
      }}
    >
      <div className="version-head">
        <div>
          <h2 tabIndex={-1}>{review ? '核對新稿' : value.title}</h2>
          <small>
            #{number} · {new Date(value.created).toLocaleString('zh-HK', { timeZone: data.timezone })} · Atlas{' '}
            {value.engine}
          </small>
        </div>
        <button className="icon" aria-label="關閉已保存版本" onClick={close}>
          <X size={19} />
        </button>
      </div>
      <div className="version-scroll">
        {review && next ? (
          <>
            <p role="status">
              {next.identical
                ? '目前的來源可重現原稿內容。'
                : '來源已有變更，請核對以下項目。' + next.differences.join('、') + '。'}
            </p>
            <p>
              {next.choice.key !== value.key ? '原稿的方向已不可用，已按目前的方向預覽。' : ''}套用後會取代「
              {compactTitle(next.target, data.positions)}」在本分頁的選材。舊版本維持不變。
            </p>
            {next.warnings.length > 0 && <p className="version-issue">{next.warnings.join('、')}</p>}
            <Paper packet={next.packet} />
          </>
        ) : (
          <>
            <p>這是當時保存的私人紀錄，未套用後來的修訂。再次申請前請核對最新資料。</p>
            <details>
              <summary>當時選用的 {value.count} 句</summary>
              <p>{value.ids.join('、')}</p>
            </details>
            <Paper packet={value.packet} />
            {(!next || stale) && (
              <p className="version-issue">
                目前無法安全沿用這些選句。請在「我的 CV」重新核對方向、原句、任職及學歷。
              </p>
            )}
          </>
        )}
      </div>
      <div className="version-actions action-row">
        {review && next ? (
          <>
            <button className="btn" onClick={() => toggle(false)}>
              返回原稿
            </button>
            <button
              className="btn primary"
              disabled={busy || !!stale}
              onClick={() => {
                setChoice(next.choice)
                close()
                builder(undefined, true)
                toast('已帶入選材，請核對後另存版本。')
              }}
            >
              套用至我的 CV
            </button>
          </>
        ) : (
          <>
            <button className="btn" type="button" onClick={() => fileText(file.filename, file.text)}>
              <Download size={16} />
              下載私人版本 JSON
            </button>
            {next && !stale && (
              <button className="btn primary" disabled={busy} onClick={() => toggle(true)}>
                <CopyPlus size={16} />
                以此建立新稿
              </button>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}

export function VersionList({
  limit,
  query = '',
  savedId,
}: {
  limit?: number
  query?: string
  savedId?: string
}) {
  const { data, toast, go } = useAtlas()
  const [version, present] = useState<VersionFile | null>(null)
  const [opening, openingVersion] = useState('')
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => active.current?.abort(), [data])
  async function openVersion(id: string) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    openingVersion(id)
    try {
      const file = await request<VersionFile>('versions/open', { stamp: data.stamp, id }, controller.signal)
      if (!controller.signal.aborted) present(file)
    } catch (e) {
      if (!controller.signal.aborted) toast(e instanceof Error ? e.message : '未能讀取版本，請重新讀取資料。')
    } finally {
      active.current = null
      openingVersion('')
    }
  }
  const when = (v: Edition) => new Date(v.created).toLocaleString('zh-HK', { timeZone: data.timezone })
  const list = data.versions
    .map((v, i) => ({ v, number: data.versions.length - i }))
    .filter(({ v, number }) => {
      if (savedId) return v.id === savedId
      if (!query) return true
      if (/^#\d+$/.test(query.trim())) return query.trim() === '#' + number
      return includes(query, v.title, v.key, when(v))
    })
    .slice(0, limit)
  return (
    <>
      {version && <VersionReader file={version} close={() => present(null)} />}
      {!list.length && !savedId && (
        <div className="no-versions">
          {query ? (
            <Empty>找不到相符版本，請用名稱、日期或編號（例如 #1）搜尋。</Empty>
          ) : (
            <>
              <p>尚未保存版本。選好履歷內容後，按「保存版本」就可在這裡重看。</p>
              <button className="text-action" onClick={() => go('builder')}>
                前往我的 CV <ChevronRight size={15} />
              </button>
            </>
          )}
        </div>
      )}
      {list.map(({ v, number }) => (
        <button
          key={v.id}
          className={savedId ? 'text-action' : 'saved-version'}
          aria-disabled={!!opening}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            void openVersion(v.id)
          }}
        >
          {savedId ? (
            '查看此版本'
          ) : (
            <>
              <span className="version-number">#{number}</span>
              <span className="version-description">
                <strong>
                  {v.title}
                  {v.format === 'resume' ? ' · Résumé' : ''}
                </strong>
                <small>
                  {when(v)} · {v.count} 句
                </small>
              </span>
            </>
          )}
          {opening === v.id ? <span role="status">讀取中…</span> : <ChevronRight size={17} />}
        </button>
      ))}
    </>
  )
}

export function Versions() {
  const { data, builder } = useAtlas()
  const [query, search] = useState('')
  return (
    <>
      <Heading
        title="版本紀錄"
        description={
          data.location === 'demo'
            ? '示範版本會在服務結束時清除。'
            : '重看每次申請的內容和選句。修改工作經歷不會改寫已保存的版本。'
        }
      >
        <button className="btn primary" onClick={() => builder()}>
          <FileText size={16} />
          我的 CV
        </button>
      </Heading>
      <section className="panel version-list">
        <div className="panel-head">
          <h2>
            已保存的履歷版本 <span className="count">{data.versions.length}</span>
          </h2>
          {data.versions.length > 0 && (
            <TextSearch label="搜尋名稱、日期或 #編號" value={query} onChange={search} />
          )}
        </div>
        <VersionList query={query} />
      </section>
      <p className="muted">這裡保存的是成稿內容和選句。若要保留實際交付的版面及頁碼，請另外儲存 PDF。</p>
    </>
  )
}
