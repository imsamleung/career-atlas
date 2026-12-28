import { EditRecord } from './Editing.tsx'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronLeft, Download, FileText, LockKeyhole, Plus, X } from 'lucide-react'
import { cvPositions, months, reviewLabels, evidenceLabels, type Project } from '../../src/shared/model.ts'
import { claimById, compactTitle, conflict, fileText, request, useAtlas, type Panel } from './context.ts'
import {
  Badge,
  ClaimRows,
  ClaimTags,
  Code,
  CopyButton,
  DeliveryBadge,
  DetailLink,
  RecordRef,
  Notes,
  SkillTags,
} from './ui.tsx'
import { toggleClaim } from './choices.ts'
import { QuickSearch } from './Explorer.tsx'

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="detail-block">
      <h3>{label}</h3>
      {children}
    </section>
  )
}
function VerifySource({ id }: { id: string }) {
  const { data, inspect } = useAtlas()
  const row = data.pending.find((p) => p.id === id)
  if (!row) return null
  if (row.gaps.length)
    return (
      <Block label="先處理待確認事項">
        {row.gaps.map((code) => (
          <DetailLink
            key={code}
            name={code}
            sub={data.decisions.find((v) => v.code === code)?.description}
            onClick={() => inspect('source', code)}
          />
        ))}
      </Block>
    )
  if (data.positions.some((p) => p.key === id) || data.evidence.some((e) => e.id === id)) return null
  return <EditRecord key={id} initial={{ kind: 'confirm', id }} label="核對並確認紀錄" />
}
function JobDetail({ id }: { id: string }) {
  const { data, inspect } = useAtlas()
  const job = data.jobs.find((j) => j.id === id)!
  const projects = data.projects.filter((p) => p.roleIds.includes(id))
  const shared = data.claims.filter((c) => c.roleId === id && c.sourceId === job.employerId)
  return (
    <>
      <h2>{job.title}</h2>
      <p>
        {job.company} · {months(job)}
      </p>
      <RecordRef id={job.id} />
      <VerifySource id={job.employerId} />
      <div className="edit-actions">
        <EditRecord
          initial={{ kind: 'employer', id: job.employerId, title: job.company }}
          label="修改僱主名稱"
        />
        <EditRecord
          key={job.id}
          initial={{
            kind: 'role',
            id: job.id,
            title: job.originalTitle ?? job.title,
            start: job.start ?? '',
            end: job.end,
            ongoing: job.ongoing,
          }}
          label="編輯任職"
        />
      </div>
      <Block label="項目及本職位的分工">
        {projects.map((p) => (
          <DetailLink
            key={p.id}
            name={p.code + ' · ' + p.title}
            sub={data.claims
              .filter((c) => c.sourceId === p.id && c.roleId === id)
              .map((c) => c.id)
              .join('、')}
            onClick={() => inspect('project', p.id)}
          />
        ))}
        {shared.length > 0 && <ClaimRows items={shared} />}
      </Block>
      {!!job.skills.length && (
        <Block label="職位層面的技能">
          <SkillTags ids={job.skills} />
        </Block>
      )}
      <Block label="僱主任職紀錄">
        <Notes text={data.notes[job.employerId]} />
      </Block>
    </>
  )
}
function ProjectDetail({ project: p }: { project: Project }) {
  const { data, inspect } = useAtlas()
  const company = data.jobs.find((j) => j.employerId === p.employerId)!
  const evidence = data.evidence.filter((e) => e.subject === p.id)
  const claims = data.claims.filter((c) => c.sourceId === p.id)
  const [part, view] = useState('claims')
  return (
    <>
      <div className="detail-meta">
        <Code>{p.code}</Code>
        <DeliveryBadge state={p.delivery} />
        <Badge>{reviewLabels[p.status]}</Badge>
      </div>
      <h2>{p.title}</h2>
      <p>
        {[company.company, p.role, p.launch && (p.approximate ? '約 ' : '') + p.launch + ' 上線']
          .filter(Boolean)
          .join(' · ')}
      </p>
      <RecordRef id={p.id} />
      <VerifySource id={p.id} />
      <div className="segments tabs" aria-label="項目內容">
        {[
          ['claims', '原句 ' + claims.length],
          ['detail', '工作紀錄'],
          ['skills', '技能 ' + p.skills.length],
          ['evidence', '佐證'],
        ].map(([id, label]) => (
          <button key={id} aria-pressed={part === id} onClick={() => view(id)}>
            {label}
          </button>
        ))}
      </div>
      {part === 'claims' &&
        p.roleIds.map((rid) => {
          const job = data.jobs.find((j) => j.id === rid)!
          const rows = claims.filter((c) => c.roleId === rid)
          return (
            <Block key={rid} label={job.title}>
              <button className="inline-action" onClick={() => inspect('job', rid)}>
                {months(job)} · 查看任職
              </button>
              {rows.length ? <ClaimRows items={rows} /> : <p>尚未收錄原句</p>}
            </Block>
          )
        })}
      {part === 'detail' && <Notes text={data.notes[p.id]} />}
      {part === 'skills' && (
        <>
          <Block label="直接使用">
            <SkillTags ids={p.skills} />
          </Block>
          <Block label="背景技術 · 不列為個人實作">
            {p.background.length ? <SkillTags ids={p.background} /> : <p>未記錄背景技術</p>}
          </Block>
        </>
      )}
      {part === 'evidence' && (
        <>
          <Block label="成果與證據">
            {evidence.map((e) => (
              <DetailLink
                key={e.id}
                name={e.title}
                sub={evidenceLabels[e.level]}
                onClick={() => inspect('evidence', e.id)}
              />
            ))}
            {!evidence.length && <p>此項目未另建成果紀錄。</p>}
          </Block>
          {p.review && (
            <Block label="技術核對">
              <ReviewLink id={p.review} />
            </Block>
          )}
        </>
      )}
    </>
  )
}
function ReviewLink({ id }: { id: string }) {
  const { data, inspect } = useAtlas()
  const r = data.reviews.find((r) => r.id === id)
  return r ? (
    <DetailLink name={r.title} sub={id} onClick={() => inspect('notes', id)} />
  ) : (
    <RecordRef id={id} />
  )
}
function ClaimDetail({ id }: { id: string }) {
  const { data, choice, inspect, builder, setChoice, toast, capture, stale } = useAtlas()
  const claim = claimById(data, id)
  const job = data.jobs.find((j) => j.id === claim.roleId)
  const project = data.projects.find((p) => p.id === claim.sourceId)
  const used = choice.ids.includes(id)
  const conflicts = conflict(claim, choice)
  const evidence = data.evidence.filter((e) => e.claims.includes(id))
  const position = cvPositions(data).find((p) => p.key === choice.key)
  return (
    <>
      <div className="detail-meta">
        <Code>{id}</Code>
        <Badge>{reviewLabels[claim.status]}</Badge>
      </div>
      <blockquote lang="en">
        {claim.text}
        {!claim.blocked && !stale && <CopyButton text={claim.text} label="複製英文原句" />}
      </blockquote>
      {claim.blocked ? (
        <p className="warning">{claim.blocked}</p>
      ) : !position ? (
        <button className="btn primary" onClick={() => capture('position', [id])}>
          用這句建立求職方向
        </button>
      ) : (
        <div className="add-claim">
          <p>{compactTitle(position, data.positions)}</p>
          <div className="action-row">
            <button
              className="btn primary"
              onClick={() => {
                if (used) {
                  builder()
                  return
                }
                setChoice(toggleClaim(choice, claim))
                toast('已加入 ' + id)
              }}
            >
              {used ? <FileText size={15} /> : <Plus size={16} />}
              {used ? '查看已選履歷' : conflicts.length ? '替換 ' + conflicts.join('、') : '加入履歷'}
            </button>
          </div>
        </div>
      )}
      <Block label="任職與來源">
        {job && (
          <DetailLink
            name={job.title}
            sub={job.company + ' · ' + months(job)}
            onClick={() => inspect('job', job.id)}
          />
        )}
        {project && (
          <DetailLink
            name={project.title}
            sub={claim.title ?? ''}
            onClick={() => inspect('project', project.id)}
          />
        )}
        <RecordRef id={claim.id} />
        {!claim.measured && (
          <EditRecord
            key={claim.id}
            initial={{ kind: 'claim', id: claim.id, text: claim.text }}
            label="編輯原句"
          />
        )}
      </Block>
      <Block label="原句直接支持的技能">
        <SkillTags ids={claim.skills} />
      </Block>
      {!!claim.exclusive.length && (
        <Block label="同一主張只能擇一">
          <ClaimTags ids={claim.exclusive} />
        </Block>
      )}
      {!!evidence.length && (
        <Block label="證據">
          {evidence.map((e) => (
            <DetailLink
              key={e.id}
              name={e.title}
              sub={evidenceLabels[e.level]}
              onClick={() => inspect('evidence', e.id)}
            />
          ))}
        </Block>
      )}
      <Block label="採用方向">
        {data.positions.map((p) => {
          const use = p.primary.includes(id)
            ? '預選'
            : [...p.extra, ...p.alternatives].includes(id)
              ? '可選'
              : ''
          return use ? (
            <DetailLink
              key={p.key}
              name={compactTitle(p, data.positions)}
              tag={<Badge>{use}</Badge>}
              onClick={() => builder(p.key)}
            />
          ) : null
        })}
        {!data.positions.some((p) => [...p.primary, ...p.extra, ...p.alternatives].includes(id)) && (
          <p>尚未列入預設選材。</p>
        )}
      </Block>
    </>
  )
}

function SkillDetail({ id }: { id: string }) {
  const { data, inspect } = useAtlas()
  const skill = data.skills.find((s) => s.id === id)!
  const projects = data.projects.filter((p) => p.skills.includes(id))
  const context = data.projects.filter((p) => p.background.includes(id))
  const roles = data.jobs.filter((j) => j.skills.includes(id))
  const academics = data.academics.filter((a) => a.skills.includes(id) || a.background.includes(id))
  const claims = data.claims.filter((c) => c.skills.includes(id))
  return (
    <>
      <h2>{skill.name}</h2>
      <p>
        {skill.group} · {id}
      </p>
      {data.skillNotes[id] !== '—' && <Notes text={data.skillNotes[id]} />}
      <Block label="直接實作及任職">
        {projects.map((p) => (
          <DetailLink key={p.id} name={p.code + ' · ' + p.title} onClick={() => inspect('project', p.id)} />
        ))}
        {roles.map((j) => (
          <DetailLink key={j.id} name={j.title} sub={j.company} onClick={() => inspect('job', j.id)} />
        ))}
        {!projects.length && !roles.length && <p>暫無直接工作紀錄。</p>}
      </Block>
      {!!context.length && (
        <Block label="僅屬項目背景">
          {context.map((p) => (
            <DetailLink key={p.id} name={p.title} onClick={() => inspect('project', p.id)} />
          ))}
        </Block>
      )}
      {!!academics.length && (
        <Block label="學業項目">
          {academics.map((p) => (
            <DetailLink
              key={p.id}
              name={p.title}
              sub={p.skills.includes(id) ? '實作' : '背景'}
              onClick={() => inspect('notes', p.id)}
            />
          ))}
        </Block>
      )}
      <Block label={'支持這項技能的原句 · ' + claims.length}>
        {claims.length ? <ClaimRows items={claims} /> : <p>暫無對應原句，不會自動列入履歷。</p>}
      </Block>
    </>
  )
}

function EvidenceDetail({ id }: { id: string }) {
  const { data, inspect } = useAtlas()
  const item = data.evidence.find((e) => e.id === id)!
  const subject = [...data.projects, ...data.employers, ...data.academics].find((p) => p.id === item.subject)
  return (
    <>
      <div className="detail-meta">
        <Badge tone="amber">{evidenceLabels[item.level]}</Badge>
        <Badge>{reviewLabels[item.status]}</Badge>
      </div>
      <h2>{item.title}</h2>
      <p>
        審閱 {item.reviewed ?? '未記錄'} · 整項核實 {item.verified ?? '尚未完成'}
      </p>
      <RecordRef id={item.id} />
      {item.evidenceRef && (
        <p>
          證據來源 ·{' '}
          {[...data.sources, ...data.reviews].find((s) => s.id === item.evidenceRef)?.title ??
            item.evidenceRef}
        </p>
      )}
      {item.gaps.length ? (
        <VerifySource id={item.id} />
      ) : (
        <EditRecord
          key={item.id}
          label="審閱佐證"
          initial={{
            kind: 'evidence',
            id: item.id,
            level: item.level === 'needs-confirmation' ? 'pending-review' : item.level,
            reference:
              item.level === 'corroborated' || item.level === 'verified'
                ? (item.evidenceRef ?? undefined)
                : undefined,
          }}
        />
      )}
      {subject && (
        <DetailLink
          name={subject.title}
          onClick={() => inspect('code' in subject ? 'project' : 'notes', subject.id)}
        />
      )}
      {!!item.claims.length && (
        <Block label="引用原句">
          <ClaimTags ids={item.claims} />
        </Block>
      )}
      <Block label="依據及限制">
        <Notes text={item.details} />
      </Block>
      {item.review && <ReviewLink id={item.review} />}
    </>
  )
}
function SiteDetail({ id }: { id: string }) {
  const { data, inspect, toast, refresh } = useAtlas()
  const [preview, review] = useState<{
    digest: string
    eligible: boolean
    fields: { title: string; description: string; body: string; slug: string; featured: boolean }
  } | null>(null)
  const [checked, check] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  async function act(action: 'review' | 'revoke' | 'approve') {
    wait(true)
    warn('')
    try {
      const params = { stamp: data.stamp, id }
      if (action === 'review') {
        check(false)
        review(await request('cases/review', params))
      } else {
        if (action === 'approve' && (!checked || !preview?.eligible)) return
        await request('cases/approval', {
          ...params,
          digest: action === 'revoke' ? null : preview?.digest,
          confirmed: true,
        })
        if (await refresh())
          toast(action === 'approve' ? '已批准這份匿名案例。' : '已撤回批准，先前下載的檔案不受影響。')
      }
    } catch (e) {
      check(false)
      review(null)
      warn(e instanceof Error ? e.message : '未能更新狀態。')
    } finally {
      wait(false)
    }
  }
  const site = data.sites.find((s) => s.slug === id)!
  const source = data.projects.find((p) => p.id === site.project)!
  const allowed = site.ready
  return (
    <>
      <h2>{site.title}</h2>
      <RecordRef id={site.slug} />
      <Block label="公開前核對">
        <p>{site.ready ? '來源與批准內容一致' : '私人草稿只供本人查閱。'}</p>
        {site.issue && <p className="warning">{site.issue}</p>}
        <p>
          {site.reviewed
            ? '批准日期 ' + new Date(site.reviewed).toLocaleDateString('zh-HK', { timeZone: data.timezone })
            : '尚未經本人批准'}{' '}
          {site.gaps.join('、')}
        </p>
        {error && (
          <p className="entry-error" role="alert">
            {error}
          </p>
        )}
        {!allowed && !preview && (
          <button type="button" className="btn" disabled={busy} onClick={() => void act('review')}>
            核對匿名內容
          </button>
        )}
        {preview && (
          <div className="case-review">
            <strong>{preview.fields.title}</strong>
            <p>{preview.fields.description}</p>
            <p>{preview.fields.body}</p>
            <small>
              {preview.fields.slug}
              {preview.fields.featured ? ' · 精選' : ''}
            </small>
            {preview.eligible && (
              <>
                <label className="entry-check">
                  <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
                  我已核對匿名內容、來源及披露權限，同意開放這份案例的匯出。
                </label>
                <button
                  type="button"
                  disabled={busy || !checked}
                  className="btn primary"
                  onClick={() => void act('approve')}
                >
                  批准匿名案例
                </button>
              </>
            )}
          </div>
        )}
        {site.visibility === 'public' && (
          <button type="button" className="btn" disabled={busy} onClick={() => void act('revoke')}>
            撤回批准
          </button>
        )}
        <button
          disabled={!allowed || busy}
          className="btn primary"
          onClick={async () => {
            try {
              const content = await request('site/' + site.slug)
              fileText(site.slug + '.json', JSON.stringify(content, null, 2))
            } catch (e) {
              toast(e instanceof Error ? e.message : '無法匯出')
            }
          }}
        >
          {allowed ? <Download size={16} /> : <LockKeyhole size={16} />}
          {allowed ? '匯出已批准案例' : '尚未開放匯出'}
        </button>
      </Block>
      <Block label="來源項目">
        <DetailLink name={source.title} onClick={() => inspect('project', source.id)} />
      </Block>
      <Block label="依據">
        <ClaimTags ids={site.claims} />
      </Block>
    </>
  )
}

function SourceDetail({ id }: { id: string }) {
  const { data, inspect, go } = useAtlas()
  const issue = data.decisions.find((i) => i.code === id)
  if (issue)
    return (
      <>
        <h2>{issue.code} · 待確認</h2>
        <p>{issue.description}</p>
        <RecordRef id={id} />
        <EditRecord key={id} initial={{ kind: 'resolve', id, answer: '' }} label="記錄處理結果" />
        {data.profileGaps.includes(id) && <DetailLink name="個人檔" onClick={() => go('settings')} />}
        {data.sites
          .filter((s) => s.gaps.includes(id))
          .map((s) => (
            <DetailLink key={s.slug} name={s.title} onClick={() => inspect('website', s.slug)} />
          ))}
        {data.pending
          .filter((p) => p.gaps.includes(id))
          .map((p) => (
            <DetailLink key={p.id} name={p.title} onClick={() => inspect('source', p.id)} />
          ))}
      </>
    )
  const school = data.schools.find((s) => s.id === id)
  const employer = data.employers.find((e) => e.id === id)
  const doc = [
    ...data.schools,
    ...data.pending,
    ...data.employers,
    ...data.academics,
    ...data.reviews,
    ...data.guides,
  ].find((r) => r.id === id)
  if (!doc) return <p>未找到相應資料。</p>
  const evidence = data.evidence.find((e) => e.id === id)
  if (evidence) return <EvidenceDetail id={id} />
  const guide = data.guides.find((g) => g.id === id)
  return (
    <>
      <h2>{doc.title}</h2>
      <RecordRef id={doc.id} />
      {school && (
        <>
          <p>{school.row.qualification}</p>
          <p>{[school.start, school.end].filter(Boolean).join(' – ')}</p>
          <p>{[school.classification, school.cgpa].filter(Boolean).join(' · ')}</p>
          <EditRecord
            label="編輯學歷"
            initial={{
              kind: 'education',
              id: school.id,
              title: school.title,
              qualification: school.row.qualification,
              start: school.start,
              end: school.end,
              classification: school.classification,
              cgpa: school.cgpa,
            }}
          />
        </>
      )}
      {employer && (
        <EditRecord
          initial={{ kind: 'employer', id: employer.id, title: employer.title }}
          label="修改僱主名稱"
        />
      )}
      <VerifySource id={doc.id} />
      {'status' in doc && <Badge>{reviewLabels[doc.status]}</Badge>}
      {guide && guide.claims.length > 0 && (
        <Block label="面試例子與履歷原句">
          <ClaimTags ids={guide.claims} />
        </Block>
      )}
      {data.notes[id] && <Notes text={data.notes[id]} />}
      {data.jobs
        .filter((j) => j.employerId === id)
        .map((j) => (
          <DetailLink key={j.id} name={j.title} sub={months(j)} onClick={() => inspect('job', j.id)} />
        ))}
      {data.projects.some((p) => p.id === id) && (
        <DetailLink name="查看項目" onClick={() => inspect('project', id)} />
      )}
    </>
  )
}

const titles = {
  project: '項目詳情',
  job: '任職詳情',
  skill: '技能詳情',
  claim: '履歷原句',
  evidence: '證據詳情',
  notes: '來源紀錄',
  website: '網站案例',
  search: '搜尋工作經歷庫',
  source: '待覆核資料',
}
function content({ type, id }: Panel, projects: Project[]) {
  switch (type) {
    case 'source':
    case 'notes':
      return <SourceDetail id={id} />
    case 'project':
      return <ProjectDetail project={projects.find((p) => p.id === id)!} />
    case 'claim':
      return <ClaimDetail id={id} />
    case 'skill':
      return <SkillDetail id={id} />
    case 'job':
      return <JobDetail id={id} />
    case 'evidence':
      return <EvidenceDetail id={id} />
    case 'website':
      return <SiteDetail key={id} id={id} />
  }
}
export function Inspector({
  panel,
  canGoBack,
  back,
  close,
  notice,
}: {
  panel: Panel
  canGoBack: boolean
  back: () => void
  close: () => void
  notice: string
}) {
  const { data } = useAtlas()
  const ref = useRef<HTMLDialogElement>(null)
  const [term, change] = useState('')
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const dialog = ref.current!
    dialog.querySelector('.inspector-body')?.scrollTo(0, 0)
    const target =
      dialog.querySelector<HTMLElement>('[data-focus]') ?? dialog.querySelector<HTMLElement>('.close-panel')
    target?.focus()
  }, [panel])
  return (
    <dialog
      className={'inspector ' + (panel.type === 'search' ? 'search-dialog' : '')}
      ref={ref}
      aria-label={titles[panel.type]}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inspector-shell">
        <div className="inspector-header">
          {canGoBack && (
            <button className="icon" onClick={back} aria-label="返回上一層">
              <ChevronLeft size={20} />
            </button>
          )}
          <strong>{titles[panel.type]}</strong>
          <button className="icon close-panel" aria-label="關閉詳情" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="inspector-body" key={panel.type + panel.id}>
          {panel.type === 'search' ? (
            <QuickSearch term={term} change={change} />
          ) : (
            content(panel, data.projects)
          )}
          {canGoBack && (
            <button className="inline-action go-back" onClick={back}>
              <ArrowLeft size={14} />
              返回上一層
            </button>
          )}
        </div>
        {notice && (
          <div className="toast" role="status">
            {notice}
          </div>
        )}
      </div>
    </dialog>
  )
}
