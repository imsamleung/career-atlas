import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  FilePenLine,
  FileText,
  Layers3,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import { cvPositions, months, type Job } from '../../src/shared/model.ts'
import {
  compactTitle,
  companyIndex,
  exampleSentence,
  includes,
  pendingTotal,
  roleTitle,
  useAtlas,
} from './context.ts'
import { Action, Badge, Code, DetailLink, Empty, Heading, ClaimRows, Select, TextSearch } from './ui.tsx'
import { NextStep } from './Capture.tsx'
import { VersionList } from './Versions.tsx'
import { changed, selectedGroups } from './choices.ts'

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
  const jobs = expanded ? data.jobs : data.jobs.slice(0, 4)
  const { years, style } = ranges(jobs)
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
        {jobs.map((job) => {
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
function Tasks() {
  const { data, go } = useAtlas()
  const checks = data.health.filter((h) => h.ok === false)
  const total = pendingTotal(data)
  return (
    <section className="panel home-tasks">
      <div className="panel-head">
        <h2>待處理</h2>
        <ShieldCheck size={19} />
      </div>
      <div className="inner-links">
        <DetailLink
          name="待本人覆核的紀錄"
          sub={total ? '核對個人檔及經歷' : '目前沒有待覆核紀錄'}
          tag={<Badge tone={total ? 'amber' : 'green'}>{total}</Badge>}
          onClick={() => go('quality')}
        />
        <DetailLink
          name="資料檢查"
          sub={checks.length ? checks[0].name : data.decisions.length ? '有未決事項' : '查看檢查結果'}
          tag={
            <Badge tone={checks.length || data.decisions.length ? 'amber' : 'green'}>
              {checks.length
                ? checks.length + ' 項需處理'
                : data.decisions.length
                  ? data.decisions.length + ' 項待辦'
                  : '正常'}
            </Badge>
          }
          onClick={() => go('quality')}
        />
      </div>
    </section>
  )
}
export function Overview() {
  const { data, choice, go, builder, capture, stale } = useAtlas()
  const p = cvPositions(data).find((p) => p.key === choice.key)
  const jobs = selectedGroups(data, choice).length
  return (
    <>
      <Heading
        title={p ? '我的工作區' : '開始整理工作經歷'}
        description={p ? undefined : '寫下你做過的工作，一段任職和一句英文就能開始。'}
      >
        {p && (
          <button className="btn" onClick={() => capture('job')}>
            <Plus size={16} />
            新增任職
          </button>
        )}
      </Heading>
      {!p ? (
        <>
          <NextStep />
          <div className="home-grid">
            <section className="panel example-card">
              <h2>第一句可以怎樣寫？</h2>
              <p>先寫你採取的行動，再交代對象和成果。只加入能查證的數字。</p>
              <blockquote lang="en">{exampleSentence}</blockquote>
              <small>寫法示例，沒有加入你的工作區。</small>
            </section>
            {data.jobs.length ? (
              <TimelineChart />
            ) : (
              <section className="panel">
                <div className="panel-head">
                  <h2>已有資料？</h2>
                </div>
                <div className="inner-links">
                  <DetailLink
                    name="從檔案匯入"
                    sub="選擇 Atlas JSON v1，先核對再加入。"
                    onClick={() => go('settings')}
                  />
                  <DetailLink
                    name={data.schools.length ? '查看學歷' : '新增學歷'}
                    sub="記下院校和取得的資格"
                    onClick={() => (data.schools.length ? go('education') : capture('education'))}
                  />
                </div>
              </section>
            )}
          </div>
          {(pendingTotal(data) > 0 ||
            data.decisions.length > 0 ||
            data.health.some((h) => h.ok === false)) && <Tasks />}
        </>
      ) : (
        <>
          <div className="home-grid home-lead">
            <section className="cv-card">
              <div className="cv-card-copy">
                <span className="cv-eyebrow">
                  <FileText size={16} />
                  {data.positions.length ? '我的 CV' : '第一份英文履歷'}
                </span>
                <h2>{compactTitle(p, data.positions)}</h2>
                <p>
                  {jobs} 段任職 · 已選 {choice.ids.length} 句 ·{' '}
                  {stale || choice.review
                    ? '請核對選材'
                    : choice.saved
                      ? '已保存版本'
                      : changed(choice)
                        ? '本分頁草稿'
                        : '預設選句'}
                </p>
                <div className="action-row">
                  <button className="btn primary" onClick={() => builder()}>
                    <FilePenLine size={16} />
                    {changed(choice) ? '繼續編輯' : '編輯 CV'}
                  </button>
                  <button className="btn preview-cv" onClick={() => builder(undefined, true)}>
                    預覽履歷 <ArrowRight size={15} />
                  </button>
                </div>
              </div>
              <div className="cv-visual" aria-hidden="true">
                <div className="mini-page">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </section>
            <Tasks />
          </div>
          <div className="home-grid">
            <TimelineChart />
            <section className="panel version-list">
              <div className="panel-head">
                <h2>最近版本</h2>
                <Action onClick={() => go('versions')}>所有版本</Action>
              </div>
              <VersionList limit={3} />
            </section>
          </div>
          <section className="panel direction-list">
            <div className="panel-head">
              <h2>求職方向</h2>
              <button className="text-action" onClick={() => capture('position', choice.ids)}>
                <Plus size={15} />
                另存目前選句
              </button>
            </div>
            {data.positions.length ? (
              <div className="direction-grid">
                {data.positions.map((pos) => (
                  <button key={pos.key} onClick={() => builder(pos.key)}>
                    <strong>{compactTitle(pos, data.positions)}</strong>
                    <span>{pos.primary.length} 句預選</span>
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
            ) : (
              <p>想重用同一組選句時，可以按目標職位另存方向。</p>
            )}
          </section>
        </>
      )}
    </>
  )
}

export function Education() {
  const { data, capture, inspect } = useAtlas()
  return (
    <>
      <Heading title="學歷" description="選擇院校可修改課程、日期與成績。學業項目及獎項會保留。">
        <button className="btn primary" onClick={() => capture('education')}>
          <Plus size={16} />
          新增學歷
        </button>
      </Heading>
      <section className="panel education-list">
        <div className="inner-links">
          {data.schools.map(({ id, row: e }) => (
            <DetailLink
              key={id}
              name={e.school}
              sub={[e.qualification, e.period].filter(Boolean).join(' · ')}
              onClick={() => inspect('notes', id)}
            />
          ))}
          {!data.schools.length && <Empty>尚未填寫學歷，CV 會略過此部分。</Empty>}
        </div>
        {!!data.academics.length && (
          <>
            <div className="panel-head">
              <h2>學業項目</h2>
            </div>
            <div className="inner-links">
              {data.academics.map((a) => (
                <DetailLink key={a.id} name={a.title} onClick={() => inspect('notes', a.id)} />
              ))}
            </div>
          </>
        )}
      </section>
    </>
  )
}

export function Claims() {
  const { data, capture } = useAtlas()
  const [query, search] = useState('')
  const [role, filter] = useState('')
  const rows = data.claims.filter(
    (c) => (!role || c.roleId === role) && includes(query, c.text, c.title, c.id, ...c.skills),
  )
  return (
    <>
      <Heading title="履歷原句" description="按任職查看寫過的成果。選擇原句可修改、追溯來源或用於 CV。">
        <button className="btn primary" onClick={() => capture('claim')}>
          <Plus size={16} />
          新增原句
        </button>
      </Heading>
      <section className="panel claim-library">
        <div className="filters">
          <TextSearch label="搜尋原句或技能" value={query} onChange={search} />
          <Select
            label="篩選任職"
            options={[
              ['', '全部任職'],
              ...data.jobs.map((j) => [j.id, j.title + ' · ' + j.company] as [string, string]),
            ]}
            value={role}
            onChange={filter}
          />
        </div>
        {!rows.length && (
          <Empty>{query || role ? '找不到符合條件的原句' : '先寫一句可直接用在 CV 的英文成果。'}</Empty>
        )}
        {data.jobs.map((j) => {
          const items = rows.filter((c) => c.roleId === j.id)
          return items.length ? (
            <section key={j.id}>
              <h2>
                {roleTitle(j)} · {j.company}
              </h2>
              <ClaimRows items={items} />
            </section>
          ) : null
        })}
      </section>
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
