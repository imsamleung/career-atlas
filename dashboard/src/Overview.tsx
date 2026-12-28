import {
  ArrowUpRight,
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarDays,
  ChevronRight,
  FilePenLine,
  Layers3,
  Quote,
  Workflow,
} from 'lucide-react'
import { months, type Job } from '../../src/shared/model.ts'
import { compactTitle, companyIndex, roleTitle, useAtlas, type Page } from './context.ts'
import { Action, Badge, Code, DetailLink, Heading, ClaimRows } from './ui.tsx'
import { NextStep } from './Capture.tsx'
import { ProjectTable } from './Catalog.tsx'

const monthIndex = (value: string) => {
  const [year, month] = value.split('-').map(Number)
  return year * 12 + month - 1
}
function ranges(jobs: Job[]) {
  const now = new Date()
  const current = now.getFullYear() * 12 + now.getMonth()
  const dates = jobs.flatMap((j) => [j.start, j.end].filter((d): d is string => !!d)).map(monthIndex)
  const first = Math.floor(Math.min(current, ...dates) / 12)
  const last = Math.floor(Math.max(current, ...dates) / 12)
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const length = years.length * 12
  function style(job: Job) {
    const start = job.start ? monthIndex(job.start) : null
    const end = job.ongoing ? current : job.end ? monthIndex(job.end) : null
    if (start === null || end === null || end < start) return null
    return {
      left: (100 * (start - first * 12)) / length + '%',
      width: (100 * (end - start + 1)) / length + '%',
    }
  }
  return { years, style }
}

export function TimelineChart({ expanded = false }: { expanded?: boolean }) {
  const { data, go, inspect } = useAtlas()
  const { years, style } = ranges(data.jobs)
  const axis = (limit: number) => {
    const interval = Math.ceil(years.length / limit)
    return years.map((year, i) => <span key={year}>{i % interval === 0 ? year : ''}</span>)
  }
  return (
    <section className={'panel timeline-panel' + (expanded ? ' expanded' : '')}>
      <div className="panel-head">
        <h2>{expanded ? '任職月份' : '任職時間線'}</h2>
        {expanded ? (
          <span className="muted">
            {new Set(data.jobs.map((j) => j.employerId)).size} 間僱主 · {data.jobs.length} 段任職
          </span>
        ) : (
          <Action onClick={() => go('timeline')}>查看詳情</Action>
        )}
      </div>
      <div className="timeline-chart">
        <div className="tl-axis">
          <span>職位 / 僱主</span>
          <div>{axis(8)}</div>
          <div>{axis(4)}</div>
        </div>
        {data.jobs.map((job) => {
          const range = style(job)
          const hue = companyIndex(data, job.employerId) % 4
          return (
            <button
              key={job.id}
              className={'tl-row company-' + hue}
              onClick={() => inspect('job', job.id)}
              aria-label={job.title + ' · ' + job.company + ' · ' + months(job)}
            >
              <span className="tl-label">
                <strong>{roleTitle(job)}</strong>
                <small>
                  {job.company}
                  {expanded && ' · ' + months(job)}
                </small>
                <span className="phone-period">{months(job)}</span>
              </span>
              <span className="tl-track" style={{ backgroundSize: 100 / years.length + '% 100%' }}>
                {range ? (
                  <span style={range} className={'tl-span' + (job.ongoing ? ' ongoing' : '')}>
                    {job.ongoing && <i />}
                  </span>
                ) : (
                  <span className="muted">任期待確認</span>
                )}
                <span className="tl-float">{months(job)}</span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
export function Overview() {
  const { data, go, builder, inspect, capture } = useAtlas()
  const stats = [
    { label: '工作項目', value: data.projects.length, icon: BriefcaseBusiness, page: 'projects' },
    { label: '技能與工具', value: data.skills.length, icon: Workflow, page: 'skills' },
    { label: '履歷原句', value: data.claims.length, icon: Quote, page: 'builder' },
    { label: '成果與證據', value: data.evidence.length, icon: BookOpenCheck, page: 'evidence' },
  ] as const
  const jobs = data.jobs
  const newest = jobs.find((j) => j.ongoing)
  if (!jobs.length)
    return (
      <>
        <Heading title="職涯總覽" description="從一段任職開始，逐步整理你的經歷。" />
        <NextStep />
        <div className="overview-bottom">
          <section className="panel">
            <div className="panel-head">
              <h2>先整理基本資料</h2>
            </div>
            <div className="inner-links">
              <DetailLink
                name={data.skills.length ? '查閱技能' : '新增技能'}
                sub={data.skills.length ? data.skills.length + ' 項技能' : '工作所用的方法、工具或專業能力'}
                onClick={() => (data.skills.length ? go('skills') : capture('skill'))}
              />
              {data.education.map((e, i) => (
                <div key={i} className="education-item">
                  <strong>{e.school}</strong>
                  <small>{e.qualification}</small>
                </div>
              ))}
              <DetailLink
                name="新增學歷"
                sub="院校、修讀期間及取得的學位或資格"
                onClick={() => capture('education')}
              />
            </div>
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>如何寫一條履歷原句</h2>
            </div>
            <div className="starter-example">
              <p>先寫本人採取的行動，再交代對象和結果。只加入可以證實的數字。</p>
              <blockquote>
                Coordinated weekend workshops with local artists for first-time visitors.
              </blockquote>
              <small>寫法示例，沒有加入你的工作區。</small>
            </div>
          </section>
        </div>
      </>
    )
  return (
    <>
      <Heading
        title="職涯總覽"
        description={newest ? newest.title + ' · ' + newest.company : '工作經歷與履歷取材'}
      >
        <button
          className="btn primary"
          onClick={() => (data.positions.length ? builder() : capture(data.jobs.length ? 'claim' : 'job'))}
        >
          <FilePenLine size={16} />
          {data.positions.length ? '建立履歷' : data.jobs.length ? '新增原句' : '新增任職'}
        </button>
      </Heading>
      {!data.positions.length && <NextStep />}
      <div className="stats panel">
        {stats.map(({ label, value, icon: Icon, page }, i) => (
          <button
            className="stat"
            key={label}
            onClick={() => {
              if (page !== 'builder') go(page as Page)
              else if (data.positions.length) builder(undefined, true)
              else capture(data.claims.length ? 'position' : 'claim')
            }}
          >
            <span className={'stat-icon shade-' + i}>
              <Icon size={21} />
            </span>
            <span>
              <small>{label}</small>
              <strong>{value}</strong>
            </span>
            <ArrowUpRight className="stat-arrow" size={15} />
          </button>
        ))}
      </div>
      {!!data.jobs.length && (
        <div className="overview-grid">
          <TimelineChart />
          <section className="panel positions-panel">
            <div className="panel-head">
              <h2>{data.positions.length ? '求職方向' : '履歷原句'}</h2>
              {data.positions.length ? (
                <span className="muted">首選句數</span>
              ) : (
                <Action onClick={() => capture('claim')}>新增原句</Action>
              )}
            </div>
            <div className="positions">
              {!data.positions.length &&
                (data.claims.length ? (
                  <ClaimRows items={data.claims.slice(0, 4)} />
                ) : (
                  <p className="starter-example">記錄一件由你完成的工作，標明所屬任職或項目。</p>
                ))}
              {data.positions.map((p, i) => {
                return (
                  <button key={p.key} onClick={() => builder(p.key)} title={compactTitle(p, data.positions)}>
                    <span className={'mini-icon shade-' + (i % 4)}>
                      <FilePenLine size={16} />
                    </span>
                    <strong>{compactTitle(p, data.positions)}</strong>
                    <span className="position-count">{p.primary.length}</span>
                    <ChevronRight size={15} />
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      )}
      {!!data.projects.length && (
        <section className="panel">
          <div className="panel-head">
            <h2>
              工作項目 <span className="count">{data.projects.length}</span>
            </h2>
            <Action onClick={() => go('projects')}>所有項目</Action>
          </div>
          <ProjectTable />
        </section>
      )}
      <div className="overview-bottom">
        <section className="panel">
          <div className="panel-head">
            <h2>學歷與學業項目</h2>
            <Action onClick={() => capture('education')}>新增學歷</Action>
          </div>
          {!data.education.length && (
            <p className="starter-example">可補充院校、學位及取得的資格。未填寫時，履歷會略過學歷欄。</p>
          )}
          {data.education.map((e, i) => (
            <div className="education-item" key={i}>
              <strong>{e.school}</strong>
              <small>{[e.qualification, e.period].filter(Boolean).join(' · ')}</small>
            </div>
          ))}
          <div className="tags education-links">
            {data.academics.map((a) => (
              <button key={a.id} onClick={() => inspect('notes', a.id)}>
                {a.title}
                <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>待處理</h2>
            <Action onClick={() => go('quality')}>資料檢查</Action>
          </div>
          <div className="inner-links">
            <DetailLink
              name="待本人覆核的紀錄"
              sub="分開處理事實、證據與披露權限"
              tag={<Badge tone="amber">{data.pending.length}</Badge>}
              onClick={() => go('quality')}
            />
            <DetailLink
              name="待審或暫停匯出的網站案例"
              sub="核對來源版本及披露權限"
              tag={<Badge>{data.sites.filter((p) => !p.ready).length}</Badge>}
              onClick={() => go('portfolio')}
            />
          </div>
        </section>
      </div>
    </>
  )
}

export function Timeline() {
  const { data, inspect, capture } = useAtlas()
  return (
    <>
      <Heading title="任職時間線" description="月份按實際任期排列。跨職位項目按各階段的原句分配。">
        <button className="btn primary" onClick={() => capture('job')}>
          新增任職
        </button>
      </Heading>
      {data.jobs.length ? <TimelineChart expanded /> : <NextStep />}
      <section className="panel role-list">
        {data.jobs.map((job) => {
          const work = data.projects.filter((p) => p.roleIds.includes(job.id))
          return (
            <article key={job.id} className={'company-' + (companyIndex(data, job.employerId) % 4)}>
              <div className="role-dates">
                <CalendarDays size={15} />
                {months(job)}
              </div>
              <div>
                <button className="link-heading" onClick={() => inspect('job', job.id)}>
                  {roleTitle(job)} <ArrowUpRight size={15} />
                </button>
                <p>{job.company}</p>
                <div className="role-work">
                  {work.map((p) => (
                    <button key={p.id} onClick={() => inspect('project', p.id)}>
                      <Code>{p.code}</Code>
                      {p.title}
                    </button>
                  ))}
                  {data.claims.some((c) => c.roleId === job.id && c.sourceId === job.employerId) && (
                    <button onClick={() => inspect('job', job.id)}>
                      <Layers3 size={14} />
                      跨項目工作
                    </button>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </section>
    </>
  )
}
