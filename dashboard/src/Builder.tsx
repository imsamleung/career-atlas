import { EditRecord } from './Editing.tsx'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Info,
  Printer,
  RotateCcw,
  Settings2,
  X,
} from 'lucide-react'
import { compose, markdown } from '../../src/shared/compose.ts'
import { type Claim, type Format, type Packet } from '../../src/shared/model.ts'
import {
  claimById,
  compactTitle,
  conflict,
  fileText,
  includes,
  request,
  RequestError,
  useAtlas,
} from './context.ts'
import { preset } from './choices.ts'
import { Badge, Code, Empty, Heading, Notes, Select, TextSearch } from './ui.tsx'

export function Paper({ packet: p }: { packet: Packet }) {
  return (
    <article className="paper" lang="en" aria-label="英文履歷預覽">
      <h1>{p.name}</h1>
      {p.summary && (
        <section>
          <h2>Professional Summary</h2>
          <p>{p.summary}</p>
        </section>
      )}
      {p.skills.length > 0 && (
        <section>
          <h2>Skills</h2>
          <p>{p.skills.join(' · ')}</p>
        </section>
      )}
      <section>
        <h2>Professional Experience</h2>
        {p.experience.map((job, index) => (
          <div key={index} className="paper-job">
            <div className="paper-heading">
              <h3>{job.title}</h3>
              <time>{job.period}</time>
            </div>
            <p className="paper-company">{job.employer}</p>
            {job.projects.map((project, i) => (
              <div key={i} className="paper-project">
                {(project.title || i > 0) && <h4>{project.title ?? 'Other responsibilities'}</h4>}
                <ul>
                  {project.bullets.map((bullet, i) => (
                    <li key={i}>{bullet}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </section>
      {!!p.education.length && (
        <section>
          <h2>Education</h2>
          {p.education.map((school, index) => (
            <div className="paper-school" key={index}>
              <div className="paper-heading">
                <h3>{school.school}</h3>
                <time>{school.period}</time>
              </div>
              <p>{school.qualification}</p>
              {!!school.results.length && <p>{school.results.join(' · ')}</p>}
              {!!school.awards.length && (
                <ul>
                  {school.awards.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}
      {!!p.languages.length && (
        <section>
          <h2>Languages</h2>
          <p>{p.languages.join(' · ')}</p>
        </section>
      )}
    </article>
  )
}

type Output = 'markdown' | 'json' | 'version'

// Set the title before handing off to Chrome (filename) and for native
// browser print events (PDF metadata). Either path may end in cancellation.
function useApplicationPrint(format: Format) {
  const previous = useRef<string | null>(null)
  const begin = useCallback(() => {
    previous.current ??= document.title
    document.title = format === 'cv' ? 'CV' : 'Resume'
  }, [format])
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

function ChoiceRow({ claim, reason }: { claim: Claim; reason: string }) {
  const { choice, setChoice, inspect, data } = useAtlas()
  const chosen = choice.ids.includes(claim.id)
  const others = conflict(claim, choice)
  const job = data.jobs.find((j) => j.id === claim.roleId)
  const toggle = () => {
    if (claim.blocked && !chosen) return
    if (chosen) setChoice({ ...choice, ids: choice.ids.filter((id) => id !== claim.id) })
    else setChoice({ ...choice, ids: [...choice.ids.filter((id) => !others.includes(id)), claim.id] })
  }
  const index = choice.ids.indexOf(claim.id)
  const move = (delta: number) => {
    const ids = [...choice.ids]
    ids.splice(index, 1)
    ids.splice(index + delta, 0, claim.id)
    setChoice({ ...choice, ids })
  }
  return (
    <div className={'choice-row' + (chosen ? ' chosen' : '')}>
      <div className="choice-meta">
        <button className="choice-id" onClick={() => inspect('claim', claim.id)} title="追溯原句">
          <Code>{claim.id}</Code>
          <Info size={13} />
        </button>
        <span>{reason}</span>
        {chosen && (
          <div className="move">
            <button
              className="icon compact"
              onClick={() => move(-1)}
              disabled={index === 0}
              aria-label={'提高優先次序 ' + claim.id}
            >
              <ArrowUp size={13} />
            </button>
            <button
              className="icon compact"
              onClick={() => move(1)}
              disabled={index === choice.ids.length - 1}
              aria-label={'降低優先次序 ' + claim.id}
            >
              <ArrowDown size={13} />
            </button>
          </div>
        )}
      </div>
      <button
        className="choice-toggle"
        aria-pressed={chosen}
        aria-label={(chosen ? '移除 ' : '加入 ') + claim.id + ' · ' + claim.text}
        disabled={!!claim.blocked && !chosen}
        onClick={toggle}
      >
        <span className="checkbox">{chosen && <Check size={13} strokeWidth={3} />}</span>
        <span lang="en">{claim.text}</span>
      </button>
      <small>{job?.title ?? '職位待確認'}</small>
      {(claim.blocked || others.length > 0) && (
        <small className="warning">{claim.blocked ?? '選取後會替換 ' + others.join('、')}</small>
      )}
    </div>
  )
}

function preview(data: ReturnType<typeof useAtlas>['data'], choice: ReturnType<typeof useAtlas>['choice']) {
  try {
    return { draft: compose(data, choice.format, choice.key, choice.ids) }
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

export function Builder({ all }: { all: boolean }) {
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
    refresh,
    busy,
  } = useAtlas()
  const [query, search] = useState('')
  const [filter, setFilter] = useState(all ? 'all' : 'chosen')
  const [menu, showMenu] = useState(false)
  const [exporting, wait] = useState(false)
  const [problem, warn] = useState('')
  const [mobile, showMobile] = useState<'edit' | 'paper'>('edit')
  const p = data.positions.find((p) => p.key === choice.key)!
  const { draft, error } = preview(data, choice)
  const printApplication = useApplicationPrint(choice.format)
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    // Navigation, a reload, or any edit cancels a pending handoff, including
    // switching away and back to the same target before the response arrives.
    return () => active.current?.abort()
  }, [choice, data, busy])
  const locked = !draft || exporting || busy || !!stale || !!choice.review
  const switchTo = (key: string, format: Format, reset = false) => {
    selectVersion(key, format, reset)
    search('')
    setFilter('chosen')
    warn('')
  }
  const suggested = [...p.primary, ...p.extra, ...p.alternatives]
  const reason = (id: string) =>
    p.primary.includes(id)
      ? '首選'
      : p.extra.includes(id)
        ? '長版增補'
        : p.alternatives.includes(id)
          ? '備選'
          : '自訂'
  const pool =
    filter === 'chosen' ? choice.ids : filter === 'suggested' ? suggested : data.claims.map((c) => c.id)
  const options = pool
    .map((id) => claimById(data, id))
    .filter((c) =>
      includes(
        query,
        c.id,
        c.text,
        c.title,
        ...c.skills,
        data.projects.find((p) => p.id === c.sourceId)?.title,
      ),
    )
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
          format: choice.format,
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
          if (await refresh())
            toast(
              data.location === 'demo'
                ? '版本已暫存，示範服務結束後清除。'
                : '已保存私人版本。可在「資料管理」查閱或下載。',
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
      active.current = null
      wait(false)
    }
  }
  return (
    <>
      <Heading
        title="履歷編輯器"
        description={
          <>
            按任期整理英文原句，定稿時另加聯絡資料。
            <span id="print-tip">若列印預覽出現網址，請關閉「頁首及頁尾」。</span>
          </>
        }
      >
        <div className="action-row">
          <button
            className="btn print-btn"
            aria-describedby="print-tip"
            disabled={locked}
            onClick={() => void save('print')}
          >
            <Printer size={15} />
            列印 / PDF
          </button>
          <div
            className="menu-wrap"
            onKeyDown={(e) => {
              if (e.key === 'Escape') showMenu(false)
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) showMenu(false)
            }}
          >
            <button
              className="btn primary"
              aria-expanded={menu}
              disabled={locked}
              onClick={() => showMenu(!menu)}
            >
              <Download size={16} />
              匯出
              <ChevronDown size={14} />
            </button>
            {menu && !locked && (
              <div className="download-menu">
                <button onClick={() => void save('markdown')}>英文履歷 · Markdown</button>
                <button onClick={() => void save('json')}>排版資料 · JSON</button>
                <button onClick={() => void save('version')}>
                  {data.location === 'demo' ? '暫存示範版本' : '保存私人版本'}
                </button>
              </div>
            )}
          </div>
        </div>
      </Heading>
      {stale && (
        <div className="alert review-choice" role="alert">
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
            {!!choice.review.missing.length && ` 已移除失效原句 · ${choice.review.missing.join('、')}`}
          </span>
          <button className="btn" onClick={() => setChoice({ ...preset(p, choice.format), ids: choice.ids })}>
            保留目前選句
          </button>
          <button className="btn" onClick={() => switchTo(choice.key, choice.format, true)}>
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
        <div role="alert" className="alert">
          <AlertCircle size={16} />
          <span>{problem}</span>
          <button className="icon" onClick={() => warn('')} aria-label="關閉提示">
            <X size={15} />
          </button>
        </div>
      )}
      <div className="panel build-options">
        <Select
          label="求職方向"
          value={p.key}
          onChange={(key) => switchTo(key, choice.format)}
          options={data.positions.map((p) => [p.key, compactTitle(p, data.positions)])}
        />
        <div className="segments">
          {(['resume', 'cv'] as Format[]).map((format) => (
            <button
              key={format}
              aria-pressed={choice.format === format}
              onClick={() => {
                if (format !== choice.format) switchTo(choice.key, format)
              }}
            >
              {format === 'cv' ? '完整 CV' : '精簡 résumé'}
            </button>
          ))}
        </div>
        <button className="btn quiet reset" onClick={() => switchTo(choice.key, choice.format, true)}>
          <RotateCcw size={14} />
          還原預設
        </button>
      </div>
      <div className="position-edit">
        <EditRecord
          key={p.key}
          initial={{ kind: 'position', id: p.key, title: p.title, summary: p.summary }}
          label="編輯方向與簡介"
        />
      </div>
      <div className="segments mobile-build">
        <button aria-pressed={mobile === 'edit'} onClick={() => showMobile('edit')}>
          <Settings2 size={15} />
          選句
        </button>
        <button aria-pressed={mobile === 'paper'} onClick={() => showMobile('paper')}>
          <FileText size={15} />
          預覽
        </button>
      </div>
      <div className={'build-grid view-' + mobile}>
        <section className="panel chooser">
          <div className="panel-head">
            <h2>選材原句</h2>
            <Badge tone="blue">已選 {choice.ids.length} 句</Badge>
          </div>
          <div className="chooser-tools">
            <div className="segments">
              {[
                ['chosen', '已選'],
                ['suggested', '方向建議'],
                ['all', '全部原句'],
              ].map(([key, label]) => (
                <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            <button
              className="btn save-selection"
              disabled={!choice.ids.length || !!choice.review || !!stale}
              onClick={() => capture('position', choice.ids)}
            >
              將目前選句另存為求職方向
            </button>
            <TextSearch value={query} onChange={search} label="搜尋此清單" />
            <details>
              <summary>選材建議與排序</summary>
              <p>
                箭嘴調整原句的優先次序。成稿依任期排列，再按項目分組。可切換方向及版本比較，關閉或重新整理分頁前請匯出選材。
              </p>
              <Notes text={data.notes[p.key]} />
            </details>
          </div>
          <div className="pick-list">
            {options.map((c) => (
              <ChoiceRow key={c.id} claim={c} reason={reason(c.id)} />
            ))}
            {!options.length && (
              <Empty>
                {filter === 'chosen' && !query ? '請從方向建議或全部原句加入素材' : '找不到相符原句'}
              </Empty>
            )}
          </div>
        </section>
        <section className={'preview' + (stale || choice.review ? ' suspended' : '')}>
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
        </section>
      </div>
    </>
  )
}
