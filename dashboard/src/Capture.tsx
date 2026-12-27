import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  BriefcaseBusiness,
  CheckCircle2,
  Files,
  Globe,
  GraduationCap,
  Layers3,
  LockKeyhole,
  Quote,
  Save,
  Target,
  type LucideIcon,
} from 'lucide-react'
import type { Entry } from '../../src/core/intake.ts'
import { deliveryLabels, engagements, months, type Snapshot } from '../../src/shared/model.ts'
import { allowsParagraphs, textIssue } from '../../src/shared/entry.ts'
import { includes, request, useAtlas, type IntakeKind, type Page } from './context.ts'
import { FileRef, Heading, TextSearch } from './ui.tsx'
import './capture.css'

type Kind = IntakeKind
const options: Record<Kind, { title: string; description: string; icon: LucideIcon; page: Page }> = {
  job: {
    title: '任職',
    description: '記錄實際職銜與月份。升職、調職或再次入職時，沿用同一個僱主。',
    icon: BriefcaseBusiness,
    page: 'timeline',
  },
  project: {
    title: '工作項目',
    description: '私人名稱留在經歷庫。履歷只採用可披露的項目標題。',
    icon: Layers3,
    page: 'projects',
  },
  claim: {
    title: '履歷原句',
    description: '將一項具體貢獻連到實際職位。跨項目工作可直接歸入任職。',
    icon: Quote,
    page: 'builder',
  },
  skill: {
    title: '技能',
    description: '先查找同義名稱。新增技能後，在記錄工作時選取直接使用的技能。',
    icon: Files,
    page: 'skills',
  },
  education: {
    title: '學歷',
    description: '記錄學校及資歷。未確認的月份可以留空。',
    icon: GraduationCap,
    page: 'overview',
  },
  evidence: {
    title: '成果佐證',
    description: '說明可查證的事實、依據和限制。新佐證會保留為待核實。',
    icon: BookOpenCheck,
    page: 'evidence',
  },
  position: {
    title: '求職方向',
    description: '按希望呈現的順序選句。首選用於兩個版本，增補只加入完整 CV。',
    icon: Target,
    page: 'builder',
  },
  website: {
    title: '網站草稿',
    description: '只填可公開的匿名文字。儲存後仍須獨立審批。',
    icon: Globe,
    page: 'portfolio',
  },
}
type Tier = 'primary' | 'extra' | 'alternative'
type Result = { path: string; indexed: boolean; claimId?: string; key?: string }
type Preview = { path: string; summary: string[]; update: boolean; digest: string }
type Values = Record<string, string>
export interface CaptureDraft {
  values: Values
  skills: string[]
  selected: Record<string, Tier>
}
export function positionDraft(ids: string[]): CaptureDraft {
  return {
    values: {},
    skills: [],
    selected: Object.fromEntries(ids.map((id) => [id, 'primary' as const])),
  }
}

function suggest(field: string, kind: Kind, values: Values) {
  const source =
    kind === 'project'
      ? values.anonymous
      : kind === 'job' && field === 'company'
        ? values.employer
        : values.title
  const words =
    source
      ?.normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  if (field === 'code') {
    const initials = words
      .map((word) => word[0])
      .join('')
      .replace(/\d/g, '')
    const prefix = initials.length > 1 ? initials : words.join('').replace(/\d/g, '').slice(0, 2)
    return prefix.length >= 2 ? prefix.slice(0, 12).toUpperCase() : ''
  }
  return words.join('-').slice(0, 80).replace(/-$/, '')
}
const split = (text: string) =>
  text
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter(Boolean)
function formEntry(kind: Kind, v: Values, skills: string[], selected: Record<string, Tier>): Entry {
  const chosen = (tier: Tier) => Object.keys(selected).filter((id) => selected[id] === tier)
  const sentence = v.sentence?.trim() || undefined
  const code = v.code?.trim().toUpperCase() || undefined
  const title = v.title
  const key = v.key
  switch (kind) {
    case 'job':
      return {
        kind,
        company: v.existing || v.company,
        employer: v.existing ? undefined : v.employer,
        title,
        start: v.start,
        end: v.current ? null : v.end,
        close: v.existing && v.previousRole ? { role: v.previousRole, end: v.previousEnd } : undefined,
        engagement: (v.engagement as keyof typeof engagements) || undefined,
        code: sentence ? code : undefined,
        sentence,
        skills,
      }
    case 'claim':
      return {
        kind,
        role: v.role,
        project: v.project || undefined,
        code: v.project ? undefined : code,
        sentence: v.sentence,
        skills,
      }
    case 'project':
      return {
        kind,
        role: v.role,
        code: code ?? '',
        purpose: key,
        title,
        anonymous: v.anonymous,
        terms: split(v.terms || ''),
        delivery: (v.delivery as keyof typeof deliveryLabels) || undefined,
        start: v.start || undefined,
        end: v.end || undefined,
        responsibility: v.responsibility || undefined,
        contribution: v.contribution || undefined,
        sentence,
        skills,
      }
    case 'education':
      return {
        kind,
        key,
        title,
        qualification: v.qualification,
        start: v.start || undefined,
        end: v.end || undefined,
        classification: v.classification || undefined,
      }
    case 'skill':
      return { kind, key, name: title, group: v.group }
    case 'evidence':
      return { kind, key, title, claim: v.claim, note: v.note }
    case 'position':
      return {
        kind,
        key,
        title,
        primary: chosen('primary'),
        extra: chosen('extra'),
        alternatives: chosen('alternative'),
        summary: v.summary?.trim() || undefined,
      }
    case 'website':
      return {
        kind,
        key,
        title,
        project: v.project,
        claims: chosen('primary'),
        description: v.description,
        body: v.body,
      }
  }
}
export function NextStep() {
  const { data, capture } = useAtlas()
  const kind: Kind = !data.jobs.length ? 'job' : !data.claims.some((c) => !c.blocked) ? 'claim' : 'position'
  return (
    <section className="panel start-panel">
      <span className="mini-icon shade-0">
        <Target size={19} />
      </span>
      <div>
        <h2>準備第一份履歷</h2>
        <p>先記錄任職和一句可核實的成果，再選擇針對職缺的素材。學歷、技能和個人網站可按需要補充。</p>
        <ol>
          {['任職', '可用原句', '求職方向'].map((item, index) => (
            <li key={item} className={index < ['job', 'claim', 'position'].indexOf(kind) ? 'done' : ''}>
              {item}
            </li>
          ))}
        </ol>
      </div>
      <button className="btn primary" onClick={() => capture(kind)}>
        新增{options[kind].title}
        <ArrowRight size={15} />
      </button>
    </section>
  )
}

export function Capture({
  kind,
  initial,
  refresh,
  drafts,
  update,
}: {
  kind: Kind
  initial: string[]
  refresh: () => Promise<boolean>
  drafts: Partial<Record<Kind, CaptureDraft>>
  update: (value?: CaptureDraft) => void
}) {
  const { data, capture, go, builder } = useAtlas()
  const form: CaptureDraft = drafts[kind] ?? {
    values: { role: data.jobs[0]?.id ?? '', project: '', existing: '' },
    skills: [],
    selected: {},
  }
  const { values, skills, selected } = form
  const dirty = !!drafts[kind]
  const [discarding, askDiscard] = useState(false)
  const [query, setQuery] = useState('')
  // Never retain a write authorization across navigation or a fresh read.
  const [checked, setPreview] = useState<(Preview & { from: Snapshot }) | null>(null)
  const preview = checked?.from === data ? checked : null
  const [confirmed, confirm] = useState(false)
  const [receipt, setReceipt] = useState<Result | null>(null)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const meta = options[kind]
  const companies = [...new Map(data.jobs.map((j) => [j.employerId.slice('employer-'.length), j.company]))]
  const ongoing = data.jobs.filter((job) => job.employerId === 'employer-' + values.existing && job.ongoing)
  const projects = data.projects.filter((p) => kind === 'website' || p.roleIds.includes(values.role))
  const current = data.jobs.find((j) => j.id === values.role)
  const target = projects.find((p) => p.id === values.project)
  const code = values.code ?? ''
  const used =
    kind === 'project' &&
    (data.projects.some((p) => p.code === code) ||
      data.claims.some((c) => c.id.match(/^[A-Z]+/)?.[0] === code))
  const keyHelp = '小寫英數及連字號，用作穩定檔名。'
  const readyClaims = data.claims.filter(
    (c) => !c.blocked && c.roleId && (kind !== 'website' || c.sourceId === values.project),
  )
  const first = kind === 'job' || kind === 'project'
  const matching = (...parts: string[]) => includes(query, ...parts)
  const selectedIds = Object.keys(selected)

  function reset() {
    update()
    askDiscard(false)
    setPreview(null)
    setReceipt(null)
    setQuery('')
    confirm(false)
    warn('')
  }
  function set(name: string, value: string) {
    const changed = name === 'project' || name === 'role'
    update({
      ...form,
      values: {
        ...values,
        [name]: value,
        ...(name === 'role' ? { project: '' } : {}),
        ...(name === 'existing' ? { previousRole: '', previousEnd: '' } : {}),
        ...(name === 'previousRole' ? { previousEnd: '' } : {}),
      },
      ...(changed ? { selected: {}, skills: [] } : {}),
    })
    if (changed) setQuery('')
    askDiscard(false)
    warn('')
  }
  function field(
    name: string,
    label: string,
    placeholder = '',
    opts: { type?: string; hint?: string; optional?: boolean; wide?: boolean; pattern?: string } = {},
  ) {
    const area = opts.type === 'area'
    const issue = area && values[name] ? textIssue(name, values[name]) : undefined
    const hint = [opts.hint, area ? (allowsParagraphs(name) ? '可分段，限純文字。' : '只限單行。') : '']
      .filter(Boolean)
      .join(' ')
    const suggestion = opts.pattern && !values[name] ? suggest(name, kind, values) : ''
    const taken =
      name === 'code' &&
      (data.projects.some((p) => p.code === suggestion) ||
        data.claims.some((c) => c.id.match(/^[A-Z]+/)?.[0] === suggestion))
    const common = {
      id: 'entry-' + name,
      'aria-invalid': issue ? true : undefined,
      'aria-describedby': issue ? 'issue-' + name : hint ? 'hint-' + name : undefined,
      value: values[name] ?? '',
      onChange: (event: { target: { value: string } }) =>
        set(name, name === 'code' ? event.target.value.toUpperCase() : event.target.value),
      placeholder,
      required: !opts.optional,
      autoComplete: 'off',
      maxLength: opts.type === 'area' ? 800 : name === 'code' ? 12 : opts.pattern ? 80 : 140,
    }
    return (
      <div className={'entry-field' + (opts.wide ? ' wide' : '')}>
        <label htmlFor={common.id}>
          {label}
          {opts.optional && <span>選填</span>}
        </label>
        {opts.type === 'area' ? (
          <textarea {...common} rows={3} />
        ) : (
          <input {...common} type={opts.type ?? 'text'} pattern={opts.pattern} />
        )}
        {hint && <small id={'hint-' + name}>{hint}</small>}
        {issue && (
          <small className="entry-issue" role="alert" id={'issue-' + name}>
            {label} · {issue}
          </small>
        )}
        {suggestion && !taken && (
          <button type="button" className="entry-suggestion" onClick={() => set(name, suggestion)}>
            採用建議 · {suggestion}
          </button>
        )}
      </div>
    )
  }
  function select(name: string, label: string, choices: [string, string][], empty?: string) {
    return (
      <div className="entry-field">
        <label htmlFor={'entry-' + name}>{label}</label>
        <select
          id={'entry-' + name}
          value={values[name] ?? ''}
          onChange={(e) => set(name, e.target.value)}
          required={empty === undefined}
        >
          <option value="" disabled={empty === undefined}>
            {empty ?? '請選擇'}
          </option>
          {choices.map(([value, caption]) => (
            <option key={value} value={value}>
              {caption}
            </option>
          ))}
        </select>
      </div>
    )
  }
  const idField = (label: string, placeholder: string, name = 'key') =>
    field(name, label, placeholder, { hint: keyHelp, pattern: '[a-z0-9]+(?:-[a-z0-9]+)*' })
  const codeField = field('code', kind === 'project' ? '全庫唯一代號' : '原句前綴', '例如 OP', {
    pattern: '[A-Z]{2,12}',
    hint:
      kind === 'project'
        ? '2 至 12 個英文字母，項目改名後仍沿用。'
        : '2 至 12 個英文字母。同一僱主可沿用，數字由工具遞增。',
  })
  const roleField = select(
    'role',
    '任職',
    data.jobs.map((j) => [j.id, j.company + ' · ' + j.title + ' · ' + months(j)]),
  )
  const availableProjects = projects.map((p) => [p.id, p.code + ' · ' + p.title] as [string, string])
  const blocked: Kind | undefined =
    (kind === 'project' || kind === 'claim') && !data.jobs.length
      ? 'job'
      : (kind === 'position' && !readyClaims.length) || (kind === 'evidence' && !data.claims.length)
        ? data.jobs.length
          ? 'claim'
          : 'job'
        : kind === 'website' &&
            !data.projects.some((p) => data.claims.some((c) => !c.blocked && c.sourceId === p.id))
          ? data.projects.length
            ? 'claim'
            : data.jobs.length
              ? 'project'
              : 'job'
          : undefined

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || (preview && !confirmed)) return
    const invalid = event.currentTarget.querySelector<HTMLElement>('[aria-invalid=true]')
    if (invalid) {
      invalid.focus()
      return
    }
    warn('')
    wait(true)
    try {
      const entry = formEntry(kind, values, skills, selected)
      const params = { entry, stamp: data.stamp }
      if (!preview) {
        setPreview({ ...(await request<Preview>('records/preview', params)), from: data })
        confirm(false)
      } else {
        const saved = await request<Result>('records/save', {
          ...params,
          confirmed: true,
          digest: preview.digest,
        })
        setReceipt({ ...saved, key: values.key })
        setPreview(null)
        confirm(false)
        update()
        await refresh()
      }
      window.scrollTo(0, 0)
    } catch (e) {
      if (preview) {
        setPreview(null)
        confirm(false)
      }
      warn(e instanceof Error ? e.message : '未能處理這份紀錄。')
    } finally {
      wait(false)
    }
  }
  function choose(id: string, value: string) {
    const next = { ...selected }
    if (!value) delete next[id]
    else next[id] = value as Tier
    update({ ...form, selected: next })
  }
  function visit() {
    if (kind === 'position') builder(receipt?.key)
    else if (receipt?.claimId && !data.positions.length) capture('position', [receipt.claimId])
    else go(meta.page)
  }

  return (
    <>
      <Heading title="新增紀錄" description="只記下親身參與的工作。完成預覽並確認後，資料才會寫入本機。" />
      <div className="capture-grid">
        <section className="panel entry-kinds" aria-label="紀錄類型">
          {Object.entries(options).map(([k, { title, icon: Icon }]) => (
            <button
              key={k}
              aria-pressed={kind === k}
              disabled={busy}
              data-dirty={!!drafts[k as Kind]}
              onClick={() => capture(k as Kind)}
            >
              <Icon size={17} />
              {title}
            </button>
          ))}
        </section>
        {receipt ? (
          <section className="panel entry-sheet saved-entry" role="status">
            <CheckCircle2 size={32} />
            <h2>已儲存{meta.title}</h2>
            <p>
              {receipt.indexed
                ? '經歷索引已更新。'
                : '原始資料已保存。索引有其他變更，請先核對，再執行 npm run index。'}
            </p>
            <FileRef path={receipt.path} />
            <div className="action-row">
              <button className="btn primary" onClick={visit} disabled={busy}>
                {kind === 'position'
                  ? '預覽履歷'
                  : receipt.claimId && !data.positions.length
                    ? '建立求職方向'
                    : '查看紀錄'}
                <ArrowRight size={15} />
              </button>
              <button className="btn" disabled={busy} onClick={reset}>
                繼續新增
              </button>
            </div>
          </section>
        ) : kind === 'website' && data.siteIssue ? (
          <div className="panel entry-sheet" role="alert">
            請先修復網站案例再新增草稿。{data.siteIssue}
          </div>
        ) : blocked ? (
          <section className="panel entry-sheet">
            <h2>先新增{options[blocked].title}</h2>
            <p>
              {kind === 'website'
                ? '網站案例必須引用同一項目的可用原句。'
                : '此紀錄需要相關來源，建立後即可回來選取。'}
            </p>
            <button className="btn primary" onClick={() => capture(blocked)}>
              新增{options[blocked].title}
              <ArrowRight size={15} />
            </button>
          </section>
        ) : (
          <form className="panel entry-sheet" onSubmit={submit}>
            <div className="entry-head">
              <div>
                <h2>{preview ? '核對變更' : meta.title}</h2>
                <p>{preview ? '請確認目標檔案、任職歸屬和即將加入的內容。' : meta.description}</p>
              </div>
              <span className="entry-step">{preview ? '2 / 2' : '1 / 2'}</span>
            </div>
            {!preview && (
              <div className="draft-status">
                <span>
                  {discarding
                    ? '清除後無法還原。'
                    : (dirty ? '未儲存' : '分頁暫存') + ' · 重新整理或關閉後清除。'}
                </span>
                {discarding ? (
                  <>
                    <button type="button" className="btn" onClick={() => askDiscard(false)}>
                      保留
                    </button>
                    <button type="button" className="btn" disabled={busy} onClick={reset}>
                      確認清除
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn quiet"
                    disabled={busy || !dirty}
                    onClick={() => askDiscard(true)}
                  >
                    清除草稿
                  </button>
                )}
              </div>
            )}
            {initial.length > 0 && drafts[kind] && !preview && (
              <div className="draft-status">
                <span>已保留此方向的未儲存選句。</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => update({ ...form, selected: positionDraft(initial).selected })}
                >
                  改用帶入的 {initial.length} 句
                </button>
              </div>
            )}
            {preview ? (
              <div className="change-review">
                <div className="change-target">
                  <strong>{preview.update ? '更新現有檔案' : '建立新檔'}</strong>
                  <FileRef path={preview.path} />
                </div>
                <ul>
                  {preview.summary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <label className="entry-check">
                  <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
                  我已核對內容與歸屬，同意儲存到這份私人經歷庫。
                </label>
              </div>
            ) : (
              <fieldset disabled={busy} className="entry-fields">
                {kind === 'job' && (
                  <>
                    {!!companies.length &&
                      select(
                        'existing',
                        '僱主紀錄',
                        companies.map(([k, title]) => [k, title + ' · ' + k]),
                        '新增僱主',
                      )}
                    {!values.existing && (
                      <>
                        {field('employer', '僱主名稱', '履歷上使用的真實名稱')}
                        {idField('僱主鍵', '例如 north-studio', 'company')}
                      </>
                    )}
                    {field('title', '實際職銜', '例如 Community Coordinator')}
                    {select(
                      'engagement',
                      '合作形式',
                      Object.entries(engagements).map(([k, v]) => [k, v[1]]),
                      '一般任職',
                    )}
                    {values.engagement === 'self-employed' && (
                      <small className="wide">
                        自僱業務可沿用本人姓名。公開案例仍須隱去姓名、商號及客戶名稱。
                      </small>
                    )}
                    {field('start', '開始月份', '', { type: 'month' })}
                    {!values.current && field('end', '結束月份', '', { type: 'month' })}
                    <label className="entry-check wide">
                      <input
                        type="checkbox"
                        checked={!!values.current}
                        onChange={(e) => set('current', e.target.checked ? 'yes' : '')}
                      />
                      仍在職
                    </label>
                    {ongoing.length > 0 && (
                      <>
                        {select(
                          'previousRole',
                          '同一僱主的在職職位',
                          ongoing.map((j) => [j.id, '結束 ' + j.title + ' · ' + months(j)]),
                          '保留所有在職職位',
                        )}
                        {values.previousRole && field('previousEnd', '原職位結束月份', '', { type: 'month' })}
                        <small className="wide">如屬晉升或調職，可指定前職結束月份。兼任時保留原職位。</small>
                      </>
                    )}
                  </>
                )}
                {kind === 'project' && (
                  <>
                    {roleField}
                    {select('delivery', '交付狀態', Object.entries(deliveryLabels), '未記錄')}
                    {codeField}
                    {idField('用途鍵', '例如 member-events')}
                    {used && (
                      <p className="warning wide" role="alert">
                        這組代號已被使用，請另選一組。
                      </p>
                    )}
                    {field('title', '私人項目名稱', '內部查閱使用')}
                    {field('anonymous', '履歷項目標題', '例如 Community Events Programme')}
                    {field('terms', '不可披露的客戶名稱及別稱', '多個名稱可用逗號分隔', {
                      optional: true,
                      wide: true,
                      hint: '工具會檢查這些名稱，儲存前仍須自行核對匿名內容。',
                    })}
                    {field('start', '開始參與月份', '', { type: 'month', optional: true })}
                    {field('end', '結束參與月份', '', {
                      type: 'month',
                      optional: true,
                      hint: '只填本人實際參與的月份，未確定可留空。',
                    })}
                    {field('responsibility', '在項目中的角色', '例如 活動統籌', {
                      optional: true,
                      wide: true,
                    })}
                    {field(
                      'contribution',
                      '實際分工與成果',
                      '記下本人負責的部分、團隊的分工和已確認的結果。',
                      {
                        wide: true,
                        type: 'area',
                        optional: true,
                        hint: '供私人查閱。只有下方選定的履歷原句才會用於求職。',
                      },
                    )}
                    {current && code && values.key && (
                      <code className="draft-path wide">
                        03-projects/{current.employerId.slice(9)}/{code.toLowerCase()}-{values.key}.md
                      </code>
                    )}
                  </>
                )}
                {kind === 'claim' && (
                  <>
                    {roleField}
                    {select('project', '原句歸屬', availableProjects, '任職層面，不屬單一項目')}
                    {target && <small className="wide">原句代號將沿用 {target.code} 前綴。</small>}
                  </>
                )}
                {(first || kind === 'claim') && (
                  <>
                    {field(
                      'sentence',
                      first ? '第一句履歷素材' : '履歷原句',
                      '例如 Coordinated a weekend reading programme for local families.',
                      {
                        wide: true,
                        type: 'area',
                        optional: first,
                        hint: '描述行動、範圍和結果。請省略私人名稱、聯絡資料及未核實的數字。',
                      },
                    )}
                    {((kind === 'job' && values.sentence?.trim()) || (kind === 'claim' && !values.project)) &&
                      codeField}
                    {!!data.skills.length && (
                      <div className="entry-field wide">
                        <strong>直接使用的技能 · 已選 {skills.length}</strong>
                        <small>
                          只選這段經歷能支持的技能，項目背景會自動排除。新增原句時也會更新該項目或任職的直接技能。
                        </small>
                        {data.skills.length > 8 && (
                          <TextSearch label="篩選可選技能" value={query} onChange={setQuery} />
                        )}
                        <div className="entry-skills">
                          {data.skills
                            .filter(
                              (s) => !target?.background.includes(s.id) && matching(s.name, s.id, s.group),
                            )
                            .map((s) => (
                              <button
                                type="button"
                                key={s.id}
                                aria-pressed={skills.includes(s.id)}
                                onClick={() =>
                                  update({
                                    ...form,
                                    skills: skills.includes(s.id)
                                      ? skills.filter((id) => id !== s.id)
                                      : [...skills, s.id],
                                  })
                                }
                              >
                                {s.name}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                {kind === 'skill' && (
                  <>
                    {field('title', '技能名稱', '例如 Event planning')}
                    {idField('技能鍵', '例如 event-planning')}
                    <div className="entry-field wide">
                      <label htmlFor="skillGroup">分類</label>
                      <input
                        id="skillGroup"
                        required
                        list="existing-groups"
                        placeholder="輸入新分類或選取已有分類"
                        value={values.group ?? ''}
                        onChange={(e) => set('group', e.target.value)}
                      />
                      <datalist id="existing-groups">
                        {[...new Set(data.skills.map((s) => s.group))].map((g) => (
                          <option key={g} value={g} />
                        ))}
                      </datalist>
                    </div>
                  </>
                )}
                {kind === 'education' && (
                  <>
                    {field('title', '院校名稱', '')}
                    {idField('學歷鍵', '例如 city-college-diploma')}
                    {field('qualification', '學位或資格', '例如 Diploma in Design', { wide: true })}
                    {field('start', '入學月份', '', { type: 'month', optional: true })}
                    {field('end', '完成月份', '', { type: 'month', optional: true })}
                    {field('classification', '等級或榮譽', '例如 Distinction', {
                      optional: true,
                      wide: true,
                    })}
                  </>
                )}
                {kind === 'evidence' && (
                  <>
                    {field('title', '佐證名稱', '例如 活動出席紀錄')}
                    {idField('佐證鍵', '例如 attendance')}
                    <div className="wide">
                      {select(
                        'claim',
                        '對應原句',
                        data.claims.map((c) => [c.id, c.id + ' · ' + c.text]),
                      )}
                    </div>
                    {field(
                      'note',
                      '支持的範圍及限制',
                      '註明資料來源、本人與團隊的分工，以及不能從中推論的結果。',
                      { wide: true, type: 'area' },
                    )}
                  </>
                )}
                {kind === 'position' && (
                  <>
                    {field('title', '方向名稱', '例如 Programme Manager')}
                    {idField('方向鍵', '例如 programme-manager')}
                    {field('summary', '英文簡介', '簡介只可採用首選原句能支持的事實。', {
                      wide: true,
                      type: 'area',
                      optional: true,
                      hint: '如之後移除任何一條首選原句，將一併省略這段簡介。',
                    })}
                  </>
                )}
                {kind === 'website' && (
                  <>
                    <div className="wide">
                      {select(
                        'project',
                        '來源項目',
                        availableProjects.filter(([id]) =>
                          data.claims.some((c) => c.sourceId === id && !c.blocked),
                        ),
                      )}
                    </div>
                    {field('title', '匿名案例標題', '')}
                    {idField('網址代稱', '例如 reading-programme')}
                    {field('description', '單句摘要', '', { wide: true })}
                    {field('body', '匿名案例正文', '只填寫純文字。請勿包含僱主、客戶名稱或任何內部代號。', {
                      wide: true,
                      type: 'area',
                    })}
                  </>
                )}
                {(kind === 'position' || (kind === 'website' && values.project)) && (
                  <div className="entry-field wide">
                    <strong>選取原句 · 已選 {selectedIds.length}</strong>
                    {kind === 'position' && <small>選擇次序會成為預設次序。備選句可在履歷編輯器換入。</small>}
                    {selectedIds.length > 0 && (
                      <div className="entry-order">
                        {selectedIds.map((id) => (
                          <button
                            type="button"
                            key={id}
                            aria-label={'取消選取 ' + id}
                            onClick={() => choose(id, '')}
                          >
                            {id} ×
                          </button>
                        ))}
                      </div>
                    )}
                    <TextSearch label="搜尋可用原句" value={query} onChange={setQuery} />
                    <div className="entry-claims">
                      {readyClaims
                        .filter((c) => matching(c.id, c.text, c.title ?? '', ...c.skills))
                        .map((c) => (
                          <label key={c.id} className="entry-claim">
                            <span>
                              <strong>{c.id}</strong> {c.text}
                            </span>
                            {kind === 'website' ? (
                              <input
                                type="checkbox"
                                aria-label={'選用 ' + c.id}
                                checked={!!selected[c.id]}
                                onChange={(e) => choose(c.id, e.target.checked ? 'primary' : '')}
                              />
                            ) : (
                              <select
                                value={selected[c.id] ?? ''}
                                aria-label={c.id + ' 用途'}
                                onChange={(e) => choose(c.id, e.target.value)}
                              >
                                <option value="">未選用</option>
                                <option value="primary">首選</option>
                                <option value="extra">CV 增補</option>
                                <option value="alternative">備選</option>
                              </select>
                            )}
                          </label>
                        ))}
                    </div>
                  </div>
                )}
              </fieldset>
            )}
            {error && (
              <p className="entry-error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <span>
                <LockKeyhole size={14} />
                {data.location === 'demo' ? '示範資料，關閉後清除' : '私人經歷庫 · ' + data.vaultTag}
              </span>
              <div className="action-row">
                {preview && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      setPreview(null)
                      warn('')
                      confirm(false)
                    }}
                  >
                    返回編輯
                  </button>
                )}
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || used || (!!preview && !confirmed)}
                >
                  {preview ? (
                    <>
                      <Save size={16} />
                      儲存紀錄
                    </>
                  ) : (
                    <>
                      預覽變更
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </footer>
          </form>
        )}
      </div>
    </>
  )
}
