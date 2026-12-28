import { z } from 'zod'
import { deliveryLabels, engagements } from '../shared/model.ts'
import { textIssue } from '../shared/entry.ts'
import { fingerprint } from './fingerprint.ts'
import { Library } from './library.ts'
import { overlaps } from './validation.ts'

import {
  DataError,
  ensure,
  normalized,
  slug,
  codePattern,
  bulletPattern,
  roleIds,
  distinct,
  type Work,
  type Dataset,
  type Entity,
  collections,
} from './schema.ts'

const key = z.string().max(120).regex(slug)
const entryText = (field: string) =>
  z
    .string()
    .min(1)
    .max(800)
    .refine((s) => !textIssue(field, s) && !!s.trim())
    .transform((s) => s.replace(/\r\n?/g, '\n').trim())
const text = entryText('sentence')
const title = z
  .string()
  .trim()
  .min(1)
  .max(140)
  .regex(/^[^\r\n|<>[\]\x60]+$/)
const code = z.string().max(12).regex(codePattern)
const month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
const skillIds = z.array(key).max(30).refine(distinct).default([])
const ids = z.array(z.string().regex(bulletPattern)).max(80).refine(distinct)
const first = { sentence: text.optional(), skills: skillIds }

// No caller can supply a path, a raw document, a verification flag or a public permission.
export const entrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('job'),
    company: key.optional(),
    employer: title.optional(),
    title,
    start: month,
    end: month.nullable(),
    close: z.strictObject({ role: key, end: month }).optional(),
    engagement: z.enum(Object.keys(engagements) as (keyof typeof engagements)[]).optional(),
    code: code.optional(),
    ...first,
  }),
  z.strictObject({
    kind: z.literal('project'),
    role: key,
    code: code.optional(),
    title,
    anonymous: title,
    terms: z.array(title).max(24).default([]),
    delivery: z.enum(Object.keys(deliveryLabels) as (keyof typeof deliveryLabels)[]).optional(),
    start: month.optional(),
    end: month.optional(),
    responsibility: title.optional(),
    contribution: entryText('contribution').optional(),
    ...first,
  }),
  z.strictObject({
    kind: z.literal('claim'),
    role: key,
    project: key.optional(),
    code: code.optional(),
    sentence: text,
    skills: skillIds,
  }),
  z.strictObject({ kind: z.literal('skill'), key: key.optional(), name: title, group: title }),
  z.strictObject({
    kind: z.literal('education'),
    key: key.optional(),
    title,
    qualification: title,
    start: month.optional(),
    end: month.optional(),
    classification: title.optional(),
  }),
  z.strictObject({
    kind: z.literal('evidence'),
    key: key.optional(),
    title,
    claim: z.string().regex(bulletPattern),
    note: entryText('note'),
  }),
  z.strictObject({
    kind: z.literal('position'),
    key: key.optional(),
    title,
    primary: ids,
    extra: ids.default([]),
    alternatives: ids.default([]),
    summary: entryText('summary').optional(),
  }),
  z.strictObject({
    kind: z.literal('website'),
    key,
    title,
    project: key,
    claims: ids,
    description: entryText('description'),
    body: entryText('body'),
  }),
])
export type Entry = z.input<typeof entrySchema>
type Accepted = z.output<typeof entrySchema>

export function parseEntry(input: unknown): Accepted {
  const result = entrySchema.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0]?.path[0]
    const labels: Record<string, string> = {
      code: '原句前綴或項目代號',
      company: '僱主鍵',
      employer: '僱主名稱',
      key: '紀錄代號',
      title: '名稱或職銜',
      role: '任職',
      start: '開始月份',
      end: '結束月份',
      close: '原職位及結束月份',
      note: '支持的範圍及限制',
      contribution: '實際分工與成果',
      sentence: '履歷原句',
      summary: '英文簡介',
      body: '匿名案例正文',
      description: '單句摘要',
      primary: '首選原句',
      claims: '對應原句',
      anonymous: '履歷項目標題',
      group: '技能分類',
      name: '技能名稱',
      qualification: '學位或資格',
    }
    const name = typeof field === 'string' && Object.hasOwn(labels, field) ? labels[field] : '輸入欄位'
    const value =
      typeof field === 'string' && input && typeof input === 'object'
        ? (input as Record<string, unknown>)[field]
        : undefined
    const issue = typeof field === 'string' && typeof value === 'string' ? textIssue(field, value) : ''
    throw new DataError('請核對' + name + '。' + (issue || '檢查必填內容、月份及代號的格式。'))
  }
  return result.data
}

interface Change {
  id: string
  summary: string[]
  update?: boolean
  claimId?: string
}
function suggestedKey(name: string, fallback: string) {
  return (
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 60)
      .replace(/^-|-$/g, '') || fallback
  )
}
export function freshId(base: string, used: string[], explicit?: string) {
  if (explicit) {
    ensure(!used.includes(explicit), '此代號已被使用，請沿用現有紀錄或選擇其他代號。')
    return explicit
  }
  const key = base.slice(0, 107).replace(/-$/, '')
  const reserved = new Set(used)
  let id = key
  for (let n = 2; reserved.has(id); n++) id = key + '-' + n
  return id
}
function recordIds(d: Dataset) {
  return [
    ...d.roles,
    ...d.employers,
    ...d.projects,
    ...d.positions,
    ...d.education,
    ...d.academics,
    ...d.guides,
    ...d.reviews,
    ...d.evidence,
  ].map((e) => e.id)
}
function prefixFor(db: Library, work: Work | undefined, code: string | undefined, title: string) {
  if (work?.type === 'project') return work.code
  const owners = new Map([...db.claims.values()].map((c) => [c.id.match(/^[A-Z]+/)![0], c.work.id]))
  const used = (value: string) =>
    db.projects.has(value) || (owners.has(value) && owners.get(value) !== work?.id)
  if (code) {
    ensure(!used(code), '此代號或原句前綴已經屬於另一份紀錄。')
    return code
  }
  if (work) {
    const current = [...owners].find(([, id]) => id === work.id)
    if (current) return current[0]
  }
  const words = title.toUpperCase().match(/[A-Z]+/g) ?? []
  const base = (words.length > 1 ? words.map((s) => s[0]).join('') : (words[0] ?? '')).slice(0, 8)
  const stem = base.length > 1 ? base : 'AT'
  let value = stem
  for (let n = 0; used(value); n++) {
    const suffix = n
      .toString(26)
      .split('')
      .map((c) => String.fromCharCode(65 + Number.parseInt(c, 26)))
      .join('')
    value = stem + suffix
  }
  return value
}
function claim(
  db: Library,
  d: Dataset,
  workId: string,
  roleId: string,
  prefix: string,
  text: string,
  skills: string[],
) {
  const ids = [...db.claims.keys()].filter((id) => id.match(/^[A-Z]+/)![0] === prefix)
  const last = ids.reduce((n, id) => Math.max(n, Number(id.slice(prefix.length))), 0)
  const id = prefix + (last + 1)
  ensure(bulletPattern.test(id), '原句編號已用盡，請使用其他前綴。')
  d.claims.push({ id, text, work_id: workId, role_id: roleId, skill_ids: skills })
  return id
}
function skillSummary(db: Library, keys: string[]) {
  return keys.length ? ['直接使用 · ' + keys.map((id) => db.skills.get(id)?.name ?? id).join('、')] : []
}
function attribute(item: Entity<'employers'> | Entity<'projects'>) {
  if (item.source !== 'owner' && !item.additional_sources.includes('owner'))
    item.additional_sources.push('owner')
}
function job(db: Library, d: Dataset, e: Extract<Accepted, { kind: 'job' }>): Change {
  const existing = !e.employer && e.company ? db.employers.get(e.company) : undefined
  ensure(existing || e.employer, '請選擇現有僱主或輸入僱主名稱。')
  const summary: string[] = []
  const company = existing?.title ?? e.employer!
  if (!existing)
    ensure(
      !d.employers.some((c) => normalized(c.title) === normalized(company)),
      '已有同名僱主，請先從清單選取。',
    )
  const employerId =
    existing?.id ?? freshId('employer-' + suggestedKey(company, 'work'), recordIds(d), e.company)
  if (!existing)
    d.employers.push(
      collections.employers.parse({ id: employerId, title: company, status: 'user-confirmed' }),
    )
  else attribute(d.employers.find((c) => c.id === employerId)!)
  const roleId = freshId('role-' + employerId, recordIds(d))
  ensure(!e.end || e.start <= e.end, '任職結束月份早於開始月份。')
  const role: Entity<'roles'> = {
    id: roleId,
    employer_id: employerId,
    title: e.title,
    start_date: e.start,
    end_date: e.end,
    ongoing: !e.end,
    engagement: e.engagement,
    skill_ids: e.skills,
  }
  if (e.close) {
    const previous = d.roles.find((r) => r.id === e.close?.role)
    ensure(
      previous && previous.employer_id === existing?.id && previous.ongoing,
      '只可結束同一僱主的在職職位。',
    )
    ensure(
      !previous.start_date || e.close.end >= previous.start_date.slice(0, 7),
      '原職位結束月份早於開始月份。',
    )
    previous.end_date = e.close.end
    previous.ongoing = false
    summary.push('結束原職位 · ' + previous.title + ' · ' + e.close.end)
  }
  for (const r of d.roles.filter((r) => r.employer_id === employerId)) {
    if (overlaps(role, r))
      summary.push(
        '任期重疊 · ' +
          r.title +
          '（' +
          (r.start_date ?? '未提供') +
          ' – ' +
          (r.end_date ?? '至今') +
          '），請確認是兼任或交接。',
      )
  }
  d.roles.push(role)
  const claimId = e.sentence
    ? claim(db, d, employerId, roleId, prefixFor(db, existing, e.code, e.title), e.sentence, e.skills)
    : undefined
  return {
    id: roleId,
    claimId,
    update: !!existing,
    summary: [
      company,
      e.title + (e.engagement ? ' · ' + engagements[e.engagement][1] : ''),
      e.start + ' – ' + (e.end ?? '至今'),
      ...summary,
      ...skillSummary(db, e.skills),
      ...(claimId ? [claimId + ' · ' + e.sentence] : []),
    ],
  }
}

function build(db: Library, d: Dataset, e: Accepted): Change {
  const idFor = (type: string, name: string, id?: string) =>
    freshId((type ? type + '-' : '') + suggestedKey(name, 'item'), recordIds(d), id)
  switch (e.kind) {
    case 'job':
      return job(db, d, e)
    case 'skill': {
      const id = freshId(
        suggestedKey(e.name, 'skill'),
        d.skills.map((s) => s.id),
        e.key,
      )
      d.skills.push({ id, name: e.name, group: e.group, note: '' })
      return { id, summary: [e.name, e.group] }
    }
    case 'project': {
      const role = db.roles.get(e.role)
      ensure(role, '請選擇項目所屬職位。')
      const code = prefixFor(db, undefined, e.code, e.anonymous)
      const id = idFor('project', code)
      d.projects.push(
        collections.projects.parse({
          id,
          code,
          title: e.title,
          employer_id: role.employer.id,
          role_ids: [e.role],
          cv_title: e.anonymous,
          private_terms: e.terms,
          start_date: e.start,
          end_date: e.end,
          project_role: e.responsibility,
          skill_ids: e.skills,
          delivery_status: e.delivery,
          notes: e.contribution,
          status: 'user-confirmed',
        }),
      )
      const claimId = e.sentence ? claim(db, d, id, e.role, code, e.sentence, e.skills) : undefined
      return {
        id,
        claimId,
        summary: [
          e.title,
          role.employer.title + ' · ' + role.title,
          code + ' · ' + (e.delivery ? deliveryLabels[e.delivery] : '未記錄交付狀態'),
          '履歷標題 · ' + e.anonymous,
          ...(e.start || e.end ? ['參與 · ' + (e.start ?? '未記錄') + ' – ' + (e.end ?? '未記錄')] : []),
          ...[e.responsibility, e.contribution].filter((v): v is string => !!v),
          ...(e.terms.length ? ['私人用語 · ' + e.terms.join('、')] : []),
          ...skillSummary(db, e.skills),
          ...(claimId ? [claimId + ' · ' + e.sentence] : []),
        ],
      }
    }
    case 'claim': {
      const role = db.roles.get(e.role)
      ensure(role, '請選擇原句所屬任職。')
      const work = e.project ? db.projectsById.get(e.project) : role.employer
      ensure(work && roleIds(work).includes(role.id), '此項目與選取的任職不符。')
      const target =
        work.type === 'project'
          ? d.projects.find((p) => p.id === work.id)!
          : d.roles.find((r) => r.id === role.id)!
      if ('context_skill_ids' in target)
        ensure(
          !e.skills.some((v) => target.context_skill_ids.includes(v)),
          '背景技能不可用作本人的直接能力。',
        )
      attribute(
        work.type === 'project'
          ? d.projects.find((p) => p.id === work.id)!
          : d.employers.find((c) => c.id === work.id)!,
      )
      target.skill_ids = [...new Set([...target.skill_ids, ...e.skills])]
      const id = claim(db, d, work.id, role.id, prefixFor(db, work, e.code, role.title), e.sentence, e.skills)
      return {
        id,
        claimId: id,
        summary: [role.title + ' · ' + work.title, e.sentence, ...skillSummary(db, e.skills)],
      }
    }
    case 'position': {
      ensure(e.primary.length, '請至少選一句首選原句。')
      const selected = [...e.primary, ...e.extra, ...e.alternatives]
      ensure(
        selected.every((id) => db.claims.has(id) && !db.blocked(id)),
        '選材有未就緒的原句。',
      )
      const id = idFor('', e.title, e.key)
      const skills = [...new Set(selected.flatMap((id) => db.claims.get(id)!.skills))]
      d.positions.push(
        collections.positions.parse({
          id,
          title: e.title,
          primary: e.primary,
          extra: e.extra,
          alternatives: e.alternatives,
          skill_ids: skills,
          summary: e.summary,
          summary_ids: e.summary ? e.primary : [],
          status: 'user-confirmed',
        }),
      )
      return {
        id,
        summary: [
          e.title,
          ...(e.summary ? [e.summary] : []),
          '首選 · ' + e.primary.join('、'),
          ...(e.extra.length ? ['CV 增補 · ' + e.extra.join('、')] : []),
          ...(e.alternatives.length ? ['備選 · ' + e.alternatives.join('、')] : []),
        ],
      }
    }
    case 'education': {
      const id = idFor('education', e.title, e.key)
      d.education.push(
        collections.education.parse({
          id,
          title: e.title,
          qualification: e.qualification,
          start_date: e.start,
          end_date: e.end,
          classification: e.classification,
          status: 'user-confirmed',
        }),
      )
      return {
        id,
        summary: [
          e.title,
          e.qualification,
          ...[e.start, e.end, e.classification].filter((v): v is string => !!v),
        ],
      }
    }
    case 'evidence': {
      const selected = db.claims.get(e.claim)
      ensure(selected, '請選擇有效原句。')
      const id = idFor('evidence', e.title, e.key)
      d.evidence.push(
        collections.evidence.parse({
          id,
          title: e.title,
          subject_id: selected.work.id,
          claim_ids: [selected.id],
          status: 'user-confirmed',
          notes: e.note,
        }),
      )
      return { id, summary: [e.title, selected.id + ' · ' + selected.text, e.note, '尚未獨立核實'] }
    }
    case 'website': {
      const project = db.projectsById.get(e.project)
      ensure(
        project &&
          e.claims.length &&
          e.claims.every((id) => db.claims.get(id)?.work === project && !db.blocked(id)),
        '請選擇同一項目下可用的原句。',
      )
      const id = freshId(
        e.key,
        d.cases.map((c) => c.id),
        e.key,
      )
      d.cases.push({
        id,
        project_id: project.id,
        title: e.title,
        description: e.description,
        body: e.body,
        featured: false,
        claim_ids: e.claims,
      })
      return {
        id,
        summary: [
          e.title,
          project.code + ' · ' + e.claims.join('、'),
          e.description,
          e.body,
          '私人草稿 · 未授權公開',
        ],
      }
    }
  }
}

export function prepare(db: Library, stamp: string, input: unknown) {
  const draft = structuredClone(db.data)
  const change = build(db, draft, parseEntry(input))
  const candidate = new Library(draft)
  for (const [key, claim] of db.claims) {
    const next = candidate.claims.get(key)
    ensure(
      next && claim.text === next.text && claim.work.id === next.work.id && claim.role.id === next.role.id,
      '現有原句的內容或職位歸屬會改變，已停止儲存。',
    )
  }
  const digest = fingerprint(['entry', stamp, candidate.data])
  return { candidate, preview: { ...change, update: !!change.update, digest } }
}
