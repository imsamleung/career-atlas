import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  FileClock,
  FileStack,
  Globe,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  SquareArrowOutUpRight,
} from 'lucide-react'
import { deliveryLabels, evidenceLabels, reviewLabels, type Project } from '../../src/shared/model.ts'
import { includes, projectOrder, useAtlas, vaultCommand } from './context.ts'
import {
  Badge,
  Code,
  CopyButton,
  DeliveryBadge,
  DetailLink,
  Empty,
  Heading,
  Select,
  TextSearch,
} from './ui.tsx'

export function ProjectTable({ rows }: { rows?: Project[] }) {
  const { data, inspect } = useAtlas()
  const items = rows ?? projectOrder(data)
  if (!items.length) return <Empty>沒有符合條件的項目</Empty>
  return (
    <div className="project-list">
      <div className="project-row project-labels">
        <span>項目名稱</span>
        <span>僱主</span>
        <span>交付狀態</span>
        <span>技能</span>
        <span>原句</span>
        <span />
      </div>
      {items.map((p) => {
        const company = data.jobs.find((j) => j.employerId === p.employerId)?.company
        const skills = p.skills.map((key) => data.skills.find((s) => s.id === key)?.name ?? key)
        return (
          <button key={p.id} className="project-row" onClick={() => inspect('project', p.id)}>
            <span className="project-name">
              <Code>{p.code}</Code>
              <strong>{p.title}</strong>
            </span>
            <span className="project-employer">{company}</span>
            <span className="project-state">
              {p.status === 'draft' ? <Badge tone="amber">草稿</Badge> : <DeliveryBadge state={p.delivery} />}
            </span>
            <span className="inline-skills">
              {skills.slice(0, 2).map((name) => (
                <span key={name} title={name}>
                  {name.match(/\(([A-Z]{2,})\)$/)?.[1] ?? name}
                </span>
              ))}
              {skills.length > 2 && <small>+{skills.length - 2}</small>}
            </span>
            <span className="project-count">
              {data.claims.filter((c) => c.sourceId === p.id).length}
              <span> 句原句</span>
            </span>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </div>
  )
}

export function Projects() {
  const { data, capture } = useAtlas()
  const [query, search] = useState('')
  const [company, setCompany] = useState('')
  const [status, setStatus] = useState('')
  const [skill, setSkill] = useState('')
  const employers = new Map(data.jobs.map((j) => [j.employerId, j.company]))
  const skills = data.skills
    .filter((s) => data.projects.some((p) => p.skills.includes(s.id)))
    .sort((a, b) => a.name.localeCompare(b.name))
  const rows = projectOrder(data).filter(
    (p) =>
      (!company || p.employerId === company) &&
      (!status || (p.delivery ?? 'unknown') === status) &&
      (!skill || p.skills.includes(skill)) &&
      includes(
        query,
        p.title,
        p.anonymous,
        p.code,
        p.id,
        employers.get(p.employerId),
        data.notes[p.id],
        ...data.claims.filter((c) => c.sourceId === p.id).flatMap((c) => [c.id, c.text]),
        ...data.skills.filter((s) => p.skills.includes(s.id)).map((s) => s.name),
      ),
  )
  return (
    <>
      <Heading title="工作項目" description="依僱主、交付狀態和直接實作的技能篩選。">
        <button className="btn primary" onClick={() => capture('project')}>
          <Plus size={17} />
          新增項目
        </button>
      </Heading>
      <section className="panel">
        <div className="filters">
          <TextSearch label="搜尋項目、代號或工作內容" value={query} onChange={search} />
          <Select
            label="僱主"
            value={company}
            onChange={setCompany}
            options={[['', '所有僱主'], ...employers]}
          />
          <Select
            label="交付狀態"
            value={status}
            onChange={setStatus}
            options={[['', '所有狀態'], ...Object.entries(deliveryLabels), ['unknown', '未記錄']]}
          />
          <Select
            label="直接技能"
            value={skill}
            onChange={setSkill}
            options={[['', '所有直接技能'], ...skills.map((s) => [s.id, s.name] as [string, string])]}
          />
        </div>
        <div className="list-info">
          {rows.length} / {data.projects.length} 個項目
          {(query || company || status || skill) && (
            <button
              className="text-action"
              onClick={() => {
                search('')
                setCompany('')
                setStatus('')
                setSkill('')
              }}
            >
              清除篩選
            </button>
          )}
        </div>
        <ProjectTable rows={rows} />
      </section>
    </>
  )
}

// Native tab scrolling can leave a focused button behind either sticky header.
// Use the actual header sizes, including at high zoom or with long skill names.
function revealCell(target: Element | null) {
  if (!(target instanceof HTMLButtonElement)) return
  const wrap = target.closest('.matrix-wrap')
  if (!wrap) return
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return
    // Scroll the outer page past the app bar before adjusting the table's own sticky cells.
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const corner = wrap.querySelector('thead th')?.getBoundingClientRect()
    if (!corner) return
    const bounds = wrap.getBoundingClientRect()
    const button = target.getBoundingClientRect()
    if (!target.closest('th:first-child')) {
      if (button.left < corner.right + 3) wrap.scrollLeft += button.left - corner.right - 3
      else if (button.right > bounds.left + wrap.clientWidth - 3)
        wrap.scrollLeft += button.right - bounds.left - wrap.clientWidth + 3
    }
    if (!target.closest('thead')) {
      if (button.top < corner.bottom + 1) wrap.scrollTop += button.top - corner.bottom - 1
      else if (button.bottom > bounds.top + wrap.clientHeight - 18)
        wrap.scrollTop += button.bottom - bounds.top - wrap.clientHeight + 18
    }
  })
}

export function Skills() {
  const { data, inspect, capture } = useAtlas()
  useEffect(() => {
    const resize = () => revealCell(document.activeElement)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const [query, search] = useState('')
  const [group, setGroup] = useState('')
  const [filter, setFilter] = useState('')
  const projects = projectOrder(data)
  const rows = data.skills
    .filter((s) => {
      const work =
        projects.some((p) => p.skills.includes(s.id)) || data.jobs.some((j) => j.skills.includes(s.id))
      const context = projects.some((p) => p.background.includes(s.id))
      const academic = data.academics.some((p) => p.skills.includes(s.id) || p.background.includes(s.id))
      const matching =
        !filter ||
        (filter === 'work' && work) ||
        (filter === 'context' && context) ||
        (filter === 'academic' && academic) ||
        (filter === 'none' && !work && !context && !academic) ||
        (filter === 'claim' && data.claims.some((c) => c.skills.includes(s.id)))
      return matching && (!group || group === s.group) && includes(query, s.name, s.id, s.group)
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <Heading title="技能矩陣" description="點選技能或項目代號查看分工。背景技術不會列入個人實作。">
        <div className="action-row">
          <button className="btn primary" onClick={() => capture('skill')}>
            <Plus size={16} />
            新增技能
          </button>
          {data.guides.map((guide) => (
            <button
              key={guide.id}
              className="btn"
              title={guide.title}
              onClick={() => inspect('notes', guide.id)}
            >
              <BookOpen size={15} />
              {guide.title}
            </button>
          ))}
        </div>
      </Heading>
      <section className="panel">
        <div className="filters">
          <TextSearch value={query} onChange={search} label="搜尋技能或技能鍵" />
          <Select
            label="技能分類"
            value={group}
            onChange={setGroup}
            options={[
              ['', '全部分類'],
              ...[...new Set(data.skills.map((s) => s.group))].map((g) => [g, g] as [string, string]),
            ]}
          />
          <Select
            label="使用範圍"
            value={filter}
            onChange={setFilter}
            options={[
              ['', '所有範圍'],
              ['work', '直接實作'],
              ['context', '項目背景'],
              ['academic', '學業經驗'],
              ['claim', '有對應原句'],
              ['none', '尚未關聯'],
            ]}
          />
        </div>
        <div className="legend">
          <span>{rows.length} 項技能</span>
          <span>
            <i className="matrix-mark direct" />
            項目實作
          </span>
          <span>
            <i className="matrix-mark context" />
            項目背景
          </span>
          <span>數字為相關任職、學業項目及原句數量</span>
        </div>
        {rows.length ? (
          <div className="matrix-wrap" onFocusCapture={(event) => revealCell(event.target)}>
            <table className="matrix" aria-label="技能與項目實作、背景及原句數量">
              <thead>
                <tr>
                  <th>技能</th>
                  {projects.map((p) => (
                    <th key={p.id}>
                      <button title={p.title} onClick={() => inspect('project', p.id)}>
                        {p.code}
                      </button>
                    </th>
                  ))}
                  <th>任職</th>
                  <th>學業</th>
                  <th>原句</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      <button onClick={() => inspect('skill', s.id)}>
                        {s.name}
                        <ArrowUpRight size={13} />
                      </button>
                    </th>
                    {projects.map((p) => {
                      const direct = p.skills.includes(s.id),
                        background = p.background.includes(s.id)
                      const label = s.name + ' · ' + p.code + ' · ' + (direct ? '實作' : '背景')
                      return (
                        <td key={p.id} aria-label={direct || background ? undefined : '尚未關聯'}>
                          {direct || background ? (
                            <button aria-label={label} title={p.title} onClick={() => inspect('skill', s.id)}>
                              <i className={'matrix-mark ' + (direct ? 'direct' : 'context')} />
                            </button>
                          ) : (
                            <span className="matrix-null" aria-hidden="true">
                              ·
                            </span>
                          )}
                        </td>
                      )
                    })}
                    <td>{data.jobs.filter((j) => j.skills.includes(s.id)).length || '—'}</td>
                    <td>
                      {data.academics.filter((a) => a.skills.includes(s.id) || a.background.includes(s.id))
                        .length || '—'}
                    </td>
                    <td>{data.claims.filter((c) => c.skills.includes(s.id)).length || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>找不到相符的技能</Empty>
        )}
      </section>
    </>
  )
}

export function Evidence() {
  const { data, inspect, capture } = useAtlas()
  const [query, search] = useState('')
  const rows = data.evidence.filter((e) => includes(query, e.title, e.subject, e.details, ...e.claims))
  return (
    <>
      <Heading title="成果與證據" description="查閱數字的計算方式、個人分工和團隊交付範圍。">
        <button className="btn primary" onClick={() => capture('evidence')}>
          <Plus size={16} />
          新增佐證
        </button>
      </Heading>
      <section className="panel">
        <div className="panel-head">
          <h2>
            成果紀錄 <span className="count">{rows.length}</span>
          </h2>
          <TextSearch value={query} onChange={search} label="搜尋成果或原句代號" />
        </div>
        <div className="inner-links">
          {rows.map((e) => (
            <DetailLink
              key={e.id}
              name={e.title}
              sub={e.claims.length ? e.claims.join(' · ') : '未連結工作原句'}
              tag={
                <Badge tone={e.level === 'verified' ? 'green' : e.level === 'disputed' ? 'red' : 'amber'}>
                  {evidenceLabels[e.level]}
                </Badge>
              }
              onClick={() => inspect('evidence', e.id)}
            />
          ))}
          {!rows.length && <Empty>找不到相符的證據</Empty>}
        </div>
      </section>
      {!!data.reviews.length && (
        <section className="panel">
          <div className="panel-head">
            <h2>技術核對快照</h2>
            <FileStack size={19} />
          </div>
          <div className="inner-links">
            {data.reviews.map((r) => (
              <DetailLink key={r.id} name={r.title} sub={r.path} onClick={() => inspect('notes', r.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}
export function Portfolio() {
  const { data, inspect, capture, reload, busy } = useAtlas()
  const approved = data.sites.filter((p) => p.ready)
  return (
    <>
      <Heading title="網站案例" description="每個案例獨立審批。只可匯出已批准、來源一致的匿名內容。">
        <button className="btn primary" disabled={!!data.siteIssue} onClick={() => capture('website')}>
          <Plus size={16} />
          新增私人草稿
        </button>
      </Heading>
      {data.siteIssue ? (
        <div role="alert" className="alert review-choice">
          <span>網站案例暫停讀取及匯出。{data.siteIssue}。請修正檔案後重新檢查。履歷仍可使用。</span>
          <button className="btn" onClick={reload} disabled={busy}>
            重新檢查
          </button>
        </div>
      ) : (
        <section className="panel">
          <div className="panel-head">
            <h2>展示清單</h2>
            <span className="muted">
              {approved.length} / {data.sites.length} 可匯出
            </span>
          </div>
          <div className="inner-links sites">
            {!data.sites.length && <Empty>尚未建立網站案例。先在工作項目加入可匿名展示的原句。</Empty>}
            {data.sites.map((site) => (
              <button className="detail-link" key={site.slug} onClick={() => inspect('website', site.slug)}>
                <span className="mini-icon shade-0">
                  {site.ready ? <Globe size={18} /> : <LockKeyhole size={18} />}
                </span>
                <span>
                  {site.title}
                  <small>/projects/{site.slug}/</small>
                </span>
                <Badge dot tone={site.ready ? 'green' : site.visibility !== 'private' ? 'amber' : 'muted'}>
                  {site.visibility === 'public'
                    ? site.ready
                      ? '已批准'
                      : '暫停匯出'
                    : site.visibility === 'public-review'
                      ? '送審中'
                      : '私人草稿'}
                </Badge>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="panel guide">
        <h2>
          <ShieldCheck size={18} />
          公開前核對
        </h2>
        <ol>
          <li>核對原句及來源版本，移除可識別僱主和客戶的內容。</li>
          <li>在本機提交送審稿，由本人逐篇確認披露權限。</li>
          <li>已批准的個別案例可匯出 JSON。若來源或文案有修改，先撤回並重新審閱。</li>
        </ol>
        {data.hasSiteGuide && (
          <span className="path-line">
            09-website/README.md
            <CopyButton text="09-website/README.md" label="複製網站指南路徑" />
          </span>
        )}
      </section>
    </>
  )
}

export function Quality() {
  const { data, inspect, reload, busy } = useAtlas()
  const checks = data.health
  return (
    <>
      <Heading title="資料檢查" description="以下結果來自本次讀取。完整檢查另含私人聯絡檔和歷史選材。">
        <button className="btn" onClick={reload} disabled={busy}>
          <RefreshCw size={16} />
          重新檢查
        </button>
      </Heading>
      <div className="twocol">
        <section className="panel">
          <div className="panel-head">
            <h2>自動檢查</h2>
            <Badge tone={checks.every((c) => c.ok) ? 'green' : 'amber'}>
              {checks.filter((c) => c.ok).length} / {checks.length} 通過
            </Badge>
          </div>
          <div className="check-list">
            {checks.map((c) => (
              <div key={c.name}>
                {c.ok ? (
                  <CheckCircle2 className="good" size={18} aria-label="通過" />
                ) : (
                  <CircleAlert className="warning" size={18} aria-label="待處理" />
                )}
                <span>
                  <strong>{c.name}</strong>
                  <small>{c.info}</small>
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>待確認事項</h2>
            <FileClock size={18} />
          </div>
          <div className="inner-links">
            {data.decisions.map((d) => (
              <button className="detail-link" key={d.code} onClick={() => inspect('source', d.code)}>
                <Code>{d.code}</Code>
                <span>{d.description}</span>
                <ArrowRight size={15} />
              </button>
            ))}
            {!data.decisions.length && <Empty>沒有未決事項</Empty>}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>
            待覆核的紀錄 <span className="count">{data.pending.length}</span>
          </h2>
          <BookOpen size={18} />
        </div>
        <div className="inner-links">
          {data.pending.map((p) => (
            <DetailLink
              name={p.title}
              key={p.id}
              sub={p.path}
              tag={<Badge tone="amber">{reviewLabels[p.status]}</Badge>}
              onClick={() => inspect('source', p.id)}
            />
          ))}
          {!data.pending.length && <Empty>全部已覆核</Empty>}
        </div>
      </section>
      <section className="panel guide">
        <h2>
          <SquareArrowOutUpRight size={17} />
          本機維護指令
        </h2>
        <p>
          Career Vault v1 · {data.vaultTag}。
          {data.location === 'demo'
            ? '示範庫在關閉後清除，終端指令使用你所選的正式經歷庫。'
            : data.location === 'external'
              ? '目前由環境變數指定。請在終端機設定相同的 CAREER_VAULT。'
              : '目前使用本機已選擇的經歷庫。'}
          {!data.versioned &&
            ' 此副本沒有 Git 歷史，可查閱及預覽。歷史代號、版本清單及公開審批需完整 Git 歷史。'}
        </p>
        {data.location !== 'demo' && (
          <div className="tool-list">
            {[
              ['核對目前經歷庫及路徑', vaultCommand(data.location, 'npm run -s career -- where')],
              ['完整資料及索引', vaultCommand(data.location, 'npm run check')],
              ['重建索引', vaultCommand(data.location, 'npm run index')],
              ['重建 SQLite 查詢檔', vaultCommand(data.location, 'npm run sqlite')],
              ['任職及項目時間線', vaultCommand(data.location, 'npm run -s career -- timeline')],
              ['核對網站授權清單', vaultCommand(data.location, 'npm run -s career -- site')],
              ['已批准的網站 JSON', vaultCommand(data.location, 'npm run -s career -- site --bundle')],
            ].map(([name, command]) => (
              <div key={command}>
                <span>{name}</span>
                <code>{command}</code>
                <CopyButton text={command} label={'複製 ' + command} />
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
