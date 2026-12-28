import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, CheckCircle2, ChevronDown, LockKeyhole, Save, Target } from 'lucide-react'
import { preset, scopeOf, toggleClaim } from './choices.ts'
import type { Entry } from '../../src/core/intake.ts'
import { deliveryLabels, engagements, months, type CvScope, type Snapshot } from '../../src/shared/model.ts'
import { allowsParagraphs, textIssue } from '../../src/shared/entry.ts'
import {
  canUseInPosition,
  exampleSentence,
  includes,
  nextResumeStep,
  request,
  resumeSteps,
  useAtlas,
  type IntakeKind,
} from './context.ts'
import { RecordRef, Heading, TextSearch } from './ui.tsx'
import './capture.css'

type Kind = IntakeKind
const options: Record<Kind, { title: string; description: string }> = {
  job: {
    title: resumeSteps.job.title,
    description: '記錄實際職銜與月份。升職、調職或再次入職時，沿用同一個僱主。',
  },
  project: {
    title: '工作項目',
    description: '私人名稱留在工作區。履歷只採用可披露的項目標題。',
  },
  claim: {
    title: resumeSteps.claim.title,
    description: '將一項具體貢獻連到實際職位。跨項目工作可直接歸入任職。',
  },
  skill: {
    title: '技能',
    description: '先查找同義名稱。新增技能後，在記錄工作時選取直接使用的技能。',
  },
  education: {
    title: '學歷',
    description: '記錄學校及資歷。未確認的月份可以留空。',
  },
  evidence: {
    title: '成果佐證',
    description: '說明可查證的事實、依據和限制。新佐證會保留為待核實。',
  },
  position: {
    title: resumeSteps.position.title,
    description: '為常用選句命名。任職及學歷選項只在本分頁沿用，如要保留整份成稿請保存版本。',
  },
  website: {
    title: '網站草稿',
    description: '只填可公開的匿名文字。儲存後仍須獨立審批。',
  },
}
type Tier = 'primary' | 'alternative'
type Result = { id: string; claimId?: string; scope?: CvScope }
type Preview = { id: string; summary: string[]; update: boolean; digest: string }
type Values = Record<string, string>
export interface CaptureDraft {
  values: Values
  skills: string[]
  selected: Record<string, Tier>
  scope?: CvScope
}
export function positionDraft(ids: string[], scope?: CvScope): CaptureDraft {
  return {
    scope,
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
  const key = v.key || undefined
  switch (kind) {
    case 'job':
      return {
        kind,
        company: v.existing || v.company || undefined,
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
        code,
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
        extra: [],
        alternatives: chosen('alternative'),
        summary: v.summary?.trim() || undefined,
      }
    case 'website':
      return {
        kind,
        key: v.key,
        title,
        project: v.project,
        claims: chosen('primary'),
        description: v.description,
        body: v.body,
      }
  }
}
export function NextStep() {
  const { data, capture, builder } = useAtlas()
  const kind = nextResumeStep(data)
  return (
    <section className="panel start-panel">
      <span className="mini-icon shade-0">
        <Target size={19} />
      </span>
      <div>
        <h2>準備第一份履歷</h2>
        <p>{resumeSteps[kind].tip}</p>
        <ol>
          {(['job', 'claim', 'position'] as const).map((step, index, steps) => (
            <li
              key={step}
              aria-current={kind === step ? 'step' : undefined}
              className={index < steps.indexOf(kind) ? 'done' : ''}
            >
              {step === 'position' ? '預覽 CV' : options[step].title}
            </li>
          ))}
        </ol>
      </div>
      <button
        className="btn primary"
        onClick={() => (kind === 'position' ? builder(undefined, true) : capture(kind))}
      >
        {kind === 'position' ? '預覽履歷' : '新增' + options[kind].title}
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
  const { data, capture, inspect, builder, choice, setChoice } = useAtlas()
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
  const stepTitle = useRef<HTMLHeadingElement>(null)
  const issue = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (error) issue.current?.focus()
    else stepTitle.current?.focus({ preventScroll: true })
  }, [preview, receipt, error])
  const meta = options[kind]
  const companies = data.employers
  const ongoing = data.jobs.filter((job) => job.employerId === values.existing && job.ongoing)
  const projects = data.projects.filter((p) => kind === 'website' || p.roleIds.includes(values.role))
  const target = projects.find((p) => p.id === values.project)
  const code = values.code ?? ''
  const used =
    kind === 'project' &&
    !!code &&
    (data.projects.some((p) => p.code === code) ||
      data.claims.some((c) => c.id.match(/^[A-Z]+/)?.[0] === code))
  const keyHelp =
    kind === 'website' ? '使用小寫英數及連字號。' : '留空會自動產生。自訂時使用小寫英數及連字號。'
  const readyClaims = data.claims.filter(
    (c) => canUseInPosition(c) && (kind !== 'website' || c.sourceId === values.project),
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
          {opts.optional && <span className="opt-label">選填</span>}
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
    field(name, label, placeholder, {
      hint: keyHelp,
      optional: kind !== 'website',
      pattern: '[a-z0-9]+(?:-[a-z0-9]+)*',
    })
  const codeField = field('code', kind === 'project' ? '全庫唯一代號' : '原句前綴', '例如 OP', {
    optional: true,
    pattern: '[A-Z]{2,12}',
    hint:
      kind === 'project'
        ? '留空自動產生，或指定 2 至 12 個英文字母。'
        : '可留空。同一僱主可沿用，數字自動遞增。',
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
        setReceipt({ ...saved, scope: form.scope })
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
  const receivedClaim = receipt?.claimId ? data.claims.find((c) => c.id === receipt.claimId) : undefined
  function visit() {
    if (!receipt) return
    if (kind === 'position') {
      const p = data.positions.find((p) => p.key === receipt.id)
      if (!p || !receipt.scope) return builder(receipt.id, true)
      const covered = new Set(data.claims.filter((c) => p.primary.includes(c.id)).map((c) => c.roleId))
      setChoice({
        ...preset(p),
        omitSchools: receipt.scope.omitSchools,
        includeJobs: receipt.scope.includeJobs.filter((id) => !covered.has(id)),
      })
      return builder(undefined, true)
    }
    if (receivedClaim && !receivedClaim.blocked) {
      if (!choice.ids.includes(receivedClaim.id)) setChoice(toggleClaim(choice, receivedClaim))
      return builder(undefined, true)
    }
    if (kind === 'job' && !receipt.claimId && !data.claims.length) return capture('claim')
    inspect(kind === 'education' ? 'notes' : kind, receipt.id)
  }

  return (
    <>
      <Heading title="新增紀錄">
        <div className="select entry-kinds">
          <select
            aria-label="紀錄類型"
            value={kind}
            disabled={busy}
            onChange={(e) => capture(e.target.value as Kind)}
          >
            {Object.entries(options).map(([k, o]) => (
              <option key={k} value={k}>
                {o.title}
                {drafts[k as Kind] ? ' · 草稿' : ''}
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </div>
      </Heading>
      <div className="capture-grid">
        {receipt ? (
          <section className="panel entry-sheet saved-entry" role="status">
            <CheckCircle2 size={32} />
            <h2 tabIndex={-1} ref={stepTitle}>
              已儲存{meta.title}
            </h2>
            <p>
              已儲存至目前的工作區。
              {receivedClaim &&
                !receivedClaim.blocked &&
                (data.positions.length
                  ? '可把新原句加入「' +
                    data.positions.find((p) => p.key === choice.key)?.title +
                    '」的本次選句。方向預設不會改動。'
                  : '已可預覽 CV。想重用選句時再建立求職方向。')}
              {!data.positions.length &&
                kind === 'job' &&
                !receipt.claimId &&
                '下一步，在「新增紀錄」選「履歷原句」，為這段任職補上一句英文成果。'}
            </p>
            <details>
              <summary>查看紀錄代號</summary>
              <RecordRef id={receipt.id} />
            </details>
            <div className="action-row">
              <button className="btn primary" onClick={visit} disabled={busy}>
                {kind === 'position'
                  ? '預覽履歷'
                  : receivedClaim && !receivedClaim.blocked
                    ? data.positions.length
                      ? '加入目前 CV 並預覽'
                      : '預覽履歷'
                    : kind === 'job' && !receipt.claimId && !data.claims.length
                      ? '新增履歷原句'
                      : '查看紀錄'}
                <ArrowRight size={15} />
              </button>
              {receivedClaim && !receivedClaim.blocked && !!data.positions.length && (
                <button className="btn" disabled={busy} onClick={() => inspect('claim', receivedClaim.id)}>
                  查看原句
                </button>
              )}
              <button className="btn" disabled={busy} onClick={reset}>
                繼續新增
              </button>
            </div>
          </section>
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
          <form
            className="panel entry-sheet"
            onSubmit={submit}
            onInvalidCapture={(e) => {
              const details = (e.target as HTMLElement).closest('details')
              if (details) details.open = true
            }}
          >
            <div className="entry-head">
              <div>
                {preview && (
                  <h2 tabIndex={-1} ref={stepTitle}>
                    核對變更
                  </h2>
                )}
                <p>
                  {preview
                    ? '請確認紀錄、任職歸屬和即將加入的內容。'
                    : kind === 'job' && !data.jobs.length
                      ? '一段任職和一句英文即可預覽 CV。'
                      : meta.description}
                </p>
              </div>
              <span className="entry-step">{preview ? '2 / 2' : '1 / 2'}</span>
            </div>
            {initial.length > 0 && drafts[kind] && !preview && (
              <div className="draft-status">
                <span>已保留此方向的未儲存選句。</span>
                <button
                  type="button"
                  className="btn"
                  onClick={() => update({ ...form, ...positionDraft(initial, scopeOf(choice)) })}
                >
                  改用帶入的 {initial.length} 句
                </button>
              </div>
            )}
            {preview ? (
              <div className="change-review">
                <div className="change-target">
                  <strong>{preview.update ? '更新現有紀錄' : '新增紀錄'}</strong>
                  <RecordRef id={preview.id} />
                </div>
                <ul>
                  {preview.summary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <label className="entry-check">
                  <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
                  {data.location === 'demo'
                    ? '我已核對內容與歸屬，同意暫存於示範工作區。'
                    : '我已核對內容與歸屬，同意儲存到這份私人工作區。'}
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
                        companies.map(({ id, title }) => [id, title + ' · ' + id]),
                        '新增僱主',
                      )}
                    {!values.existing && <>{field('employer', '僱主名稱', '履歷上使用的真實名稱')}</>}
                    {field('title', '實際職銜', '例如 Outreach Coordinator')}
                    <div className="entry-months wide">
                      {field('start', '開始月份', '', { type: 'month' })}
                      {!values.current && field('end', '結束月份', '', { type: 'month' })}
                    </div>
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
                    {field('sentence', first ? '第一句履歷素材' : '履歷原句', '例如 ' + exampleSentence, {
                      wide: true,
                      type: 'area',
                      optional: first,
                      hint: '描述行動、範圍和結果。請省略私人名稱、聯絡資料及未核實的數字。',
                    })}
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
                    {field('summary', '英文簡介', '簡介只可採用預選原句能支持的事實。', {
                      wide: true,
                      type: 'area',
                      optional: true,
                      hint: '如之後移除任何一條預選原句，將一併省略這段簡介。',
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
                    {kind === 'position' && (
                      <small>至少預選一句。備選原句只作建議，之後可在「我的 CV」加入。</small>
                    )}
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
                                <option value="primary">預選</option>
                                <option value="alternative">備選</option>
                              </select>
                            )}
                          </label>
                        ))}
                    </div>
                  </div>
                )}
                {kind !== 'website' && !(kind === 'claim' && values.project) && (
                  <details className="advanced-fields wide">
                    <summary>{kind === 'job' ? '合作形式及自訂代號' : '自訂代號'}（選填）</summary>
                    <div className="entry-fields">
                      {kind === 'job' && (
                        <>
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

                          {!values.existing && idField('僱主代號', '例如 north-studio', 'company')}
                        </>
                      )}
                      {(kind === 'project' ||
                        (kind === 'job' && values.sentence?.trim()) ||
                        kind === 'claim') &&
                        codeField}
                      {kind === 'position' && idField('方向代號', '例如 programme-manager')}
                      {kind === 'skill' && idField('技能代號', '例如 event-planning')}
                      {kind === 'education' && idField('學歷代號', '例如 city-college-diploma')}
                      {kind === 'evidence' && idField('佐證代號', '例如 attendance')}
                    </div>
                  </details>
                )}
              </fieldset>
            )}
            {error && (
              <p className="entry-error" role="alert" tabIndex={-1} ref={issue}>
                {error}
              </p>
            )}
            <footer>
              <span>
                <LockKeyhole size={14} />
                {data.location === 'demo' ? '示範資料，服務結束後清除' : '私人工作區'}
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
            {!preview && dirty && (
              <div className="draft-status">
                <span>{discarding ? '清除後無法還原。' : '未儲存 · 重新整理或關閉後清除。'}</span>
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
                    disabled={busy}
                    onClick={() => askDiscard(true)}
                  >
                    清除草稿
                  </button>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </>
  )
}
