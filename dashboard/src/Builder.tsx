import { useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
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
import { claimById, conflict, fileText, includes, request, useAtlas } from './context.ts'
import { Badge, Code, CopyButton, Empty, Heading, Notes, Select, TextSearch } from './ui.tsx'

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

type Output = 'markdown' | 'json' | 'manifest'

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
        aria-label={(chosen ? '移除 ' : '加入 ') + claim.id}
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

export function Builder() {
  const { data, choice, selectVersion, toast, capture } = useAtlas()
  const [query, search] = useState('')
  const [filter, setFilter] = useState('chosen')
  const [menu, showMenu] = useState(false)
  const [exporting, wait] = useState(false)
  const [problem, warn] = useState('')
  const [mobile, showMobile] = useState<'edit' | 'paper'>('edit')
  const p = data.positions.find((p) => p.key === choice.key)!
  const { draft, error } = preview(data, choice)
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
  async function save(output: Output | 'print') {
    if (!draft || exporting) return
    wait(true)
    warn('')
    showMenu(false)
    try {
      const file = await request<{ filename: string; text: string }>('export', {
        ...choice,
        stamp: data.stamp,
        output: output === 'print' ? 'json' : output,
      })
      if (output === 'print') {
        if (JSON.stringify(JSON.parse(file.text)) !== JSON.stringify(draft.packet))
          throw new Error('資料已改變，請重新載入。')
        window.print()
      } else {
        fileText(file.filename, file.text)
        toast(output === 'manifest' ? '清單已下載，核對後可存入經歷庫的 08-cv/' : '履歷草稿已下載')
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : '未能下載')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <Heading title="履歷編輯器" description="勾選英文原句，按實際任期分組。聯絡資料在定稿時另加。">
        <div className="action-row">
          <button className="btn print-btn" disabled={!draft || exporting} onClick={() => void save('print')}>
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
              disabled={!draft || exporting}
              onClick={() => showMenu(!menu)}
            >
              <Download size={16} />
              匯出
              <ChevronDown size={14} />
            </button>
            {menu && (
              <div className="download-menu">
                <button onClick={() => void save('markdown')}>英文履歷 · Markdown</button>
                <button onClick={() => void save('json')}>排版資料 · JSON</button>
                <button disabled={!data.versioned} onClick={() => void save('manifest')}>
                  {data.versioned ? '私人選材清單' : '選材清單需 Git 歷史'}
                </button>
              </div>
            )}
          </div>
        </div>
      </Heading>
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
          options={data.positions.map((p) => [p.key, p.title])}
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
              disabled={!choice.ids.length}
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
              <Notes text={data.notes['position-' + p.key]} />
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
        <section className="preview">
          <div className="preview-bar">
            <strong>英文預覽</strong>
            {draft && (
              <>
                <span>
                  {draft.packet.experience.length} 段任職 · {draft.packet.skills.length} 項技能
                </span>
                <CopyButton text={markdown(draft.packet)} label="複製 Markdown" />
              </>
            )}
          </div>
          {draft && draft.warnings.length > 0 && (
            <details className="review-note" open={draft.missing.length > 0}>
              <summary>
                定稿前核對 · {draft.warnings.length} 項{draft.missing.length > 0 ? ' · 已省略簡介' : ''}
              </summary>
              {draft.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </details>
          )}
          {draft ? (
            <Paper packet={draft.packet} />
          ) : (
            <div className="panel">
              <Empty>{error}</Empty>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
