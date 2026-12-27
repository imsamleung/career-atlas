import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { deliveryLabels, engagements } from '../shared/model.ts'
import { textIssue } from '../shared/entry.ts'
import { createIndex } from './index.ts'
import { Library } from './library.ts'
import { overlaps } from './validation.ts'
import { read, type Candidate } from './reader.ts'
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
  type Doc,
} from './schema.ts'
import { availableCode, markdown, saveIndex } from './writing.ts'

const key = z.string().max(80).regex(slug)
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
    company: key,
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
    code,
    purpose: key,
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
  z.strictObject({ kind: z.literal('skill'), key, name: title, group: title }),
  z.strictObject({
    kind: z.literal('education'),
    key,
    title,
    qualification: title,
    start: month.optional(),
    end: month.optional(),
    classification: title.optional(),
  }),
  z.strictObject({
    kind: z.literal('evidence'),
    key,
    title,
    claim: z.string().regex(bulletPattern),
    note: entryText('note'),
  }),
  z.strictObject({
    kind: z.literal('position'),
    key,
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
type Change = Candidate & { previous?: string; summary: string[] }

export function parseEntry(input: unknown): Accepted {
  const result = entrySchema.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0]?.path[0]
    const labels: Record<string, string> = {
      code: '原句前綴或項目代號',
      company: '僱主鍵',
      employer: '僱主名稱',
      key: '檔名鍵',
      purpose: '用途鍵',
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
    throw new DataError('請核對' + name + '。' + (issue || '檢查必填內容、月份及鍵的格式。'))
  }
  return result.data
}

function fresh(
  path: string,
  type: string,
  id: string,
  title: string,
  fields: Record<string, unknown>,
  summary: string[],
  body = '',
): Change {
  const content = markdown(
    {
      id,
      type,
      title,
      status: type === 'website-project' || type === 'positioning' ? 'draft' : 'user-confirmed',
      visibility: 'private',
      source: 'owner',
      ...fields,
    },
    '# ' + title + '\n\n' + body,
  )
  return { path, text: content, summary: [title, ...summary] }
}
function bullet(id: string, sentence: string, skills: string[]) {
  return `| **${id}** | ${sentence} | ${skills.join(', ') || '—'} |`
}
function appendClaim(body: string, row: string) {
  const header = /^## CV bullets[ \t]*$/m.exec(body)
  if (!header)
    return (
      body.trimEnd() + '\n\n## CV bullets\n\n| ID | Sentence | Skills |\n| --- | --- | --- |\n' + row + '\n'
    )
  const start = header.index + header[0].length
  const rows = /^\s*(?:\|[^\n]*\|\s*?\n)+/.exec(body.slice(start) + '\n')
  ensure(rows, '原句表格式有誤，請核對 CV bullets。')
  const end = Math.min(body.length, start + rows[0].length)
  return body.slice(0, end).trimEnd() + '\n' + row + '\n' + body.slice(end)
}

// Only edit the requested YAML nodes. The body and any manual comments remain in the same document.
function updateRecord(
  db: Library,
  work: Work | Doc<'skill-catalog'>,
  summary: string[],
  update: (header: ReturnType<typeof parseDocument>, body: string) => string,
): Change {
  const previous = read(db.root, work.path)
  const raw = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n([\s\S]*)$/.exec(previous.replace(/\r\n/g, '\n'))
  ensure(raw, '無法解析原檔')
  const header = parseDocument(raw[1])
  const before = header.toString({ lineWidth: 0 })
  if (!work.source) header.set('source', 'owner')
  else if (work.source !== 'owner' && !work.additional_sources.includes('owner')) {
    header.set('additional_sources', [...work.additional_sources, 'owner'])
    summary.push('附加來源 · 本人陳述')
  }
  const body = update(header, raw[2])
  const after = header.toString({ lineWidth: 0 })
  const text =
    (after === before
      ? previous.replace(/\r\n/g, '\n').slice(0, raw[0].length - raw[2].length)
      : '---\n' + after + '---\n') + body
  return {
    path: work.path,
    previous,
    text: previous.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text,
    summary,
  }
}
function skillSummary(db: Library, keys: string[]) {
  return keys.length ? ['直接使用 · ' + keys.map((id) => db.skills.get(id)?.name ?? id).join('、')] : []
}
function ensureUniqueClaim(db: Library, work: Work, sentence: string) {
  ensure(
    !db.forWork(work).some((c) => normalized(c.text) === normalized(sentence)),
    '這份紀錄已有相同原句，請沿用原有代號。',
  )
}

function prefixFor(db: Library, work: Work | undefined, prefix: string | undefined) {
  if (work?.type === 'project') return work.code
  ensure(prefix, '請填寫原句代號的英文字母前綴。')
  const rows = [...db.claims.values()].filter((c) => c.id.match(/^[A-Z]+/)?.[0] === prefix)
  if (!rows.length) availableCode(db, prefix)
  else ensure(work && rows.every((c) => c.work.id === work.id), '此原句前綴已經屬於另一份紀錄。')
  return prefix
}
function recordJob(db: Library, entry: Extract<Accepted, { kind: 'job' }>) {
  const employerId = 'employer-' + entry.company
  const existing = db.of('employer').find((item) => item.id === employerId)
  ensure(
    existing ? !entry.employer : entry.employer,
    existing ? '僱主鍵已存在，請選擇原有僱主或更改鍵。' : '請輸入僱主名稱。',
  )
  ensure(!entry.end || entry.start <= entry.end, '任職結束月份早於開始月份。')
  const previous = entry.close && db.roles.get(entry.close.role)
  if (entry.close) {
    ensure(previous?.employer === existing && previous?.ongoing, '只可結束同一僱主的在職職位。')
    ensure(
      !previous.start_date || entry.close.end >= previous.start_date.slice(0, 7),
      '原職位結束月份早於開始月份。',
    )
  }
  ensure(
    !existing?.roles.some(
      (r) =>
        normalized(r.title) === normalized(entry.title) &&
        (r.engagement ?? null) === (entry.engagement ?? null) &&
        r.start_date?.slice(0, 7) === entry.start &&
        (r.end_date?.slice(0, 7) ?? null) === entry.end &&
        !!r.ongoing === !entry.end,
    ),
    '同一僱主已有相同職稱、任期及聘用形式，請沿用原有職位。',
  )
  const stem = 'role-' + entry.company + '-'
  let ordinal = (existing?.roles.length ?? 0) + 1
  while (db.roles.has(stem + String(ordinal).padStart(2, '0'))) ordinal++
  const roleId = stem + String(ordinal).padStart(2, '0')
  if (entry.sentence && existing) ensureUniqueClaim(db, existing, entry.sentence)
  const role = {
    id: roleId,
    title: entry.title,
    start_date: entry.start,
    end_date: entry.end,
    ongoing: entry.end === null,
    engagement: entry.engagement,
    skill_ids: entry.skills,
  }
  const id = entry.sentence
    ? db.history.nextClaim(prefixFor(db, existing, entry.code), [...db.claims.keys()])
    : null
  const row = id && entry.sentence ? bullet(id, entry.sentence, entry.skills) : null
  const summary = [
    entry.title + (entry.engagement ? ' · ' + engagements[entry.engagement][1] : ''),
    entry.start + ' – ' + (entry.end ?? '至今'),
    roleId,
    ...skillSummary(db, entry.skills),
    ...(row ? [row] : []),
  ]
  if (!existing)
    return fresh(
      '02-employment/' + entry.company + '.md',
      'employer',
      employerId,
      entry.employer!,
      { private_terms: [], roles: [role] },
      summary,
      row ? appendClaim('', row) : '',
    )
  if (previous && entry.close) summary.push(`結束原職位 · ${previous.title} · ${entry.close.end}`)
  for (const other of existing.roles) {
    const period = other.id === entry.close?.role ? { ...other, end_date: entry.close.end } : other
    if (overlaps(role, period))
      summary.push(
        `任期重疊 · ${other.title}（${other.start_date ?? '未提供'} – ${period.end_date ?? '至今'}），請確認是兼任或交接。`,
      )
  }
  return updateRecord(db, existing, [existing.title, ...summary], (header, body) => {
    if (entry.close) {
      const index = existing.roles.findIndex((r) => r.id === entry.close!.role)
      header.setIn(['roles', index, 'end_date'], entry.close.end)
      header.setIn(['roles', index, 'ongoing'], false)
    }
    // Adding a second role must never detach the original role's implicit claims.
    const refs = { ...existing.bullet_role_ids }
    if (existing.roles.length === 1) for (const c of db.forWork(existing)) refs[c.id] = existing.roles[0].id
    if (id) refs[id] = roleId
    header.addIn(['roles'], role)
    if (Object.keys(refs).length) header.set('bullet_role_ids', refs)
    return row ? appendClaim(body, row) : body
  })
}

function recordClaim(db: Library, entry: Extract<Accepted, { kind: 'claim' }>) {
  const job = db.roles.get(entry.role)
  ensure(job, '請選擇原句所屬的任職。')
  const work = entry.project ? db.record(entry.project, 'project') : job.employer
  ensure(roleIds(work).includes(job.id), '此項目與選取的任職不符。')
  ensureUniqueClaim(db, work, entry.sentence)
  const prefix = prefixFor(db, work, entry.code)
  const id = db.history.nextClaim(prefix, [...db.claims.keys()])
  const row = bullet(id, entry.sentence, entry.skills)
  return updateRecord(
    db,
    work,
    [job.title + ' · ' + work.title, row, ...skillSummary(db, entry.skills)],
    (header, body) => {
      if (
        (work.type === 'project' && work.role_id !== job.id) ||
        (work.type === 'employer' && work.roles.length > 1)
      )
        header.set('bullet_role_ids', { ...work.bullet_role_ids, [id]: job.id })
      if (work.type === 'project') {
        ensure(
          !entry.skills.some((s) => work.context_skill_ids.includes(s)),
          '背景技能不可用作本人的直接能力。',
        )
        const more = entry.skills.filter((s) => !work.skill_ids.includes(s))
        if (more.length) header.set('skill_ids', [...work.skill_ids, ...more])
      } else {
        const more = entry.skills.filter((s) => !job.skill_ids.includes(s))
        if (more.length)
          header.setIn(
            ['roles', work.roles.findIndex((r) => r.id === job.id), 'skill_ids'],
            [...job.skill_ids, ...more],
          )
      }
      return appendClaim(body, row)
    },
  )
}

function recordSkill(db: Library, entry: Extract<Accepted, { kind: 'skill' }>): Change {
  const path = '04-skills/catalog.md'
  ensure(
    !db.skills.has(entry.key) &&
      ![...db.skills.values()].some((s) => normalized(s.name) === normalized(entry.name)),
    '此技能名稱或技能鍵已存在，請沿用原有技能。',
  )
  db.safe(entry.name, '技能名稱')
  db.safe(entry.group, '技能分類')
  db.safe(entry.key.replaceAll('-', ' '), '技能鍵')
  const catalog = db.of('skill-catalog')[0]
  const row = '| `' + entry.key + '` | ' + entry.name + ' | — |'
  const group = '## ' + entry.group
  const section = group + '\n\n| ID | Name | Notes |\n| --- | --- | --- |\n' + row + '\n'
  const summary = [entry.name + ' · ' + entry.group, entry.key]
  if (!catalog) return fresh(path, 'skill-catalog', 'catalog', 'Skills', {}, summary, section)
  return updateRecord(db, catalog, summary, (_header, body) => {
    const lines = body.split('\n')
    const start = lines.indexOf(group)
    if (start === -1) lines.push('', section)
    else {
      const end = lines.findIndex((s, i) => i > start && s.startsWith('## '))
      let pos = end < 0 ? lines.length : end
      while (pos > start && !lines[pos - 1]?.startsWith('|')) pos--
      ensure(pos > start, '該分類沒有技能表，請先在 Markdown 核對。')
      lines.splice(pos, 0, row)
    }
    return lines.join('\n')
  })
}
function build(db: Library, e: Accepted): Change {
  switch (e.kind) {
    case 'job':
      return recordJob(db, e)
    case 'skill':
      return recordSkill(db, e)
    case 'claim':
      return recordClaim(db, e)
    case 'project': {
      const role = db.roles.get(e.role)
      ensure(role, '請選擇項目所屬職位。')
      const id = availableCode(db, e.code)
      const file = `03-projects/${role.employer.id.slice('employer-'.length)}/${e.code.toLowerCase()}-${e.purpose}.md`
      const row = e.sentence ? bullet(e.code + '1', e.sentence, e.skills) : null
      const notes = e.contribution ? '## Contribution\n\n' + e.contribution : ''
      return fresh(
        file,
        'project',
        id,
        e.title,
        {
          code: e.code,
          employer_id: role.employer.id,
          role_id: e.role,
          cv_title: e.anonymous,
          private_terms: e.terms,
          start_date: e.start ?? null,
          end_date: e.end ?? null,
          project_role: e.responsibility ?? null,
          skill_ids: e.skills,
          delivery_status: e.delivery ?? null,
        },
        [
          role.employer.title + ' · ' + role.title,
          e.code + ' · ' + (e.delivery ? deliveryLabels[e.delivery] : '未記錄交付狀態'),
          '履歷標題 · ' + e.anonymous,
          ...(e.start || e.end ? ['參與 · ' + (e.start ?? '未記錄') + ' – ' + (e.end ?? '未記錄')] : []),
          ...[e.responsibility, e.contribution].filter((v): v is string => !!v),
          ...(e.terms.length ? ['私人用語 · ' + e.terms.join('、')] : []),
          ...skillSummary(db, e.skills),
          ...(row ? [row] : []),
        ],
        row ? appendClaim(notes, row) : notes,
      )
    }
    case 'position': {
      ensure(e.primary.length, '請至少選一句首選原句。')
      const used = [...e.primary, ...e.extra, ...e.alternatives]
      ensure(
        used.every((id) => db.claims.has(id) && !db.blocked(id)),
        '選材有未就緒的原句。',
      )
      const skills = [...new Set(used.flatMap((id) => db.claims.get(id)!.skills))]
      return fresh(
        '07-positioning/' + e.key + '.md',
        'positioning',
        'position-' + e.key,
        e.title,
        {
          skill_ids: skills,
          bullet_ids: e.primary,
          cv_extra_ids: e.extra,
          alternative_bullet_ids: e.alternatives,
          ...(e.summary ? { summary: e.summary, summary_ids: e.primary } : {}),
        },
        [
          ...(e.summary ? [e.summary] : []),
          '首選 · ' + e.primary.join('、'),
          ...(e.extra.length ? ['CV 增補 · ' + e.extra.join('、')] : []),
          ...(e.alternatives.length ? ['備選 · ' + e.alternatives.join('、')] : []),
        ],
      )
    }
    case 'education':
      return fresh(
        '05-education/' + e.key + '.md',
        'education',
        'education-' + e.key,
        e.title,
        {
          qualification: e.qualification,
          start_date: e.start ?? null,
          end_date: e.end ?? null,
          classification: e.classification ?? null,
        },
        [e.qualification, ...[e.start, e.end, e.classification].filter((s): s is string => !!s)],
      )
    case 'evidence': {
      const claim = db.claims.get(e.claim)
      ensure(claim, '請選擇有效原句。')
      const source = claim.work
      const prefix =
        source.type === 'project' ? source.code.toLowerCase() : source.id.slice('employer-'.length)
      const file = prefix + '-' + e.key
      return fresh(
        '06-evidence/' + file + '.md',
        'achievement',
        'evidence-' + file,
        e.title,
        { subject_id: source.id, bullet_ids: [claim.id], evidence_status: 'needs-confirmation' },
        [claim.id + ' · ' + claim.text, e.note, '尚未獨立核實'],
        e.note,
      )
    }
    case 'website': {
      const project = db.record(e.project, 'project')
      ensure(
        e.claims.length && e.claims.every((id) => db.claims.get(id)?.work === project && !db.blocked(id)),
        '請選擇同一項目下可用的原句。',
      )
      return fresh(
        '09-website/' + e.key + '.md',
        'website-project',
        'web-' + e.key,
        e.title,
        {
          source_project_id: project.id,
          source_revision: null,
          bullet_ids: e.claims,
          slug: e.key,
          description: e.description,
          featured: false,
          reviewed_revision: null,
          reviewed_on: null,
        },
        [project.code + ' · ' + e.claims.join('、'), e.description, e.body, '私人草稿 · 未授權公開'],
        e.body,
      )
    }
  }
}

export function prepare(db: Library, input: unknown) {
  ensure(db.scope === 'dashboard', '新增紀錄須經私人工作區驗證。')
  const entry = parseEntry(input)
  if (entry.kind === 'website') ensure(!db.siteIssue, db.siteIssue ?? '請先修復網站案例')
  const edit = build(db, entry)
  const target = join(db.root, edit.path)
  if (edit.previous === undefined)
    ensure(!lstatSync(target, { throwIfNoEntry: false }), '相同檔案已存在，請沿用原有資料或改用其他鍵。')
  const candidate = new Library(db.root, 'dashboard', edit)
  ensure(db.siteIssue || !candidate.siteIssue, candidate.siteIssue ?? '網站案例未通過核對')
  for (const [key, claim] of db.claims) {
    const next = candidate.claims.get(key)
    ensure(
      next && claim.text === next.text && claim.work.id === next.work.id && claim.role?.id === next.role?.id,
      '現有原句的內容或職位歸屬會改變，已停止儲存。',
    )
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([db.vault.id, edit.path, edit.previous, edit.text]))
    .digest('hex')
  const preview = { path: edit.path, summary: edit.summary, update: edit.previous !== undefined, digest }
  return { preview, edit, candidate }
}

// The client receives only a summary and digest. Always derive and check the file again on save.
export function saveEntry(db: Library, input: unknown, expected: string) {
  const { preview, edit, candidate } = prepare(db, input)
  ensure(expected === preview.digest, '內容或來源已變更，請重新預覽。')
  const target = join(db.root, edit.path)
  const dir = dirname(target)
  const index = join(db.root, 'INDEX.md')
  const canRefresh =
    !db.siteIssue &&
    !candidate.siteIssue &&
    (!existsSync(index) || read(db.root, 'INDEX.md').replace(/\r\n/g, '\n') === createIndex(db))
  const temp = join(dir, '.atlas-' + randomUUID() + '.tmp')
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    ensure(lstatSync(dir).isDirectory(), '來源目錄有變動。')
    if (edit.previous === undefined) {
      writeFileSync(target, edit.text, { flag: 'wx', mode: 0o600 })
    } else {
      writeFileSync(temp, edit.text, { flag: 'wx', mode: 0o600 })
      try {
        ensure(read(db.root, edit.path) === edit.previous, '檔案已被修改，請重新預覽。')
        renameSync(temp, target)
      } finally {
        if (existsSync(temp)) unlinkSync(temp)
      }
    }
  } catch (error) {
    if (error instanceof DataError) throw error
    throw new DataError('無法儲存，請核對檔案權限及目前的紀錄。')
  }
  let indexed = false
  if (canRefresh) {
    try {
      saveIndex(candidate)
      indexed = true
    } catch {
      /* The new source is already safely stored. Report index repair separately. */
    }
  }
  const claimId = [...candidate.claims.keys()].find((id) => !db.claims.has(id))
  return { path: edit.path, indexed, claimId }
}
