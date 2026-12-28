import { z } from 'zod'
import { reviewActions, reviseReview, localDay } from './review.ts'
import { fingerprint } from './fingerprint.ts'
import { Library } from './library.ts'
import {
  collections,
  DataError,
  ensure,
  slug,
  bulletPattern,
  line,
  normalized,
  timezone,
  profileSchema,
} from './schema.ts'

const key = z.string().max(120).regex(slug)
export const editSchema = z.discriminatedUnion('kind', [
  ...reviewActions,
  z.strictObject({ kind: z.literal('employer'), id: key, title: line.max(140) }),
  z.strictObject({
    kind: z.literal('education'),
    id: key,
    title: line.max(140),
    qualification: line,
    start: collections.education.shape.start_date.removeDefault(),
    end: collections.education.shape.end_date.removeDefault(),
    classification: line.nullable(),
    cgpa: collections.education.shape.cgpa.nonoptional(),
  }),
  z.strictObject({
    kind: z.literal('profile'),
    name: line.max(140),
    timezone,
    languages: profileSchema.shape.languages.removeDefault(),
    defaultPosition: key.nullable(),
  }),
  z.strictObject({
    kind: z.literal('role'),
    id: key,
    title: line.max(140),
    start: line,
    end: line.nullable(),
    ongoing: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('claim'),
    id: z.string().regex(bulletPattern),
    text: line.regex(/^[^{}]+$/),
  }),
  z.strictObject({ kind: z.literal('position'), id: key, title: line.max(140), summary: line.optional() }),
])
export type Edit = z.output<typeof editSchema>
export function prepareEdit(db: Library, stamp: string, input: unknown) {
  const parsed = editSchema.safeParse(input)
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path.includes('cgpa')))
      throw new DataError('CGPA 請填寫成績及滿分，例如 3.8 / 4，或留空。')
    throw new DataError('請核對所選紀錄、文字及日期格式。')
  }
  const e = parsed.data
  const draft = structuredClone(db.data)
  const summary: string[] = []
  if (e.kind === 'employer') {
    const company = draft.employers.find((c) => c.id === e.id)
    ensure(company, '找不到僱主。')
    ensure(company.title !== e.title, '內容沒有變動。')
    ensure(
      !draft.employers.some((c) => c.id !== e.id && normalized(c.title) === normalized(e.title)),
      '已有同名僱主。請核對名稱，改名不會合併兩間僱主。',
    )
    const roles = draft.roles.filter((r) => r.employer_id === e.id)
    summary.push(
      '僱主名稱 · ' + company.title + ' → ' + e.title,
      '同一僱主的 ' + roles.length + ' 段任職會一併更新。',
      ...roles.map(
        (r) =>
          r.title +
          ' · ' +
          (r.start_date ?? '未記錄') +
          ' – ' +
          (r.ongoing ? '至今' : (r.end_date ?? '未記錄')),
      ),
    )
    company.title = e.title
  } else if (e.kind === 'education') {
    const row = draft.education.find((s) => s.id === e.id)
    ensure(row, '找不到此學歷。')
    const changes = [
      ['院校', row.title, e.title],
      ['學歷或資格', row.qualification, e.qualification],
      ['開始日期', row.start_date, e.start],
      ['結束日期', row.end_date, e.end],
      ['等級', row.classification, e.classification],
      ['CGPA', row.cgpa, e.cgpa],
    ].filter(([, a, b]) => (a ?? null) !== (b ?? null))
    ensure(changes.length, '內容沒有變動。')
    summary.push(
      ...changes.map(([name, a, b]) => name + ' · ' + (a || '未填寫') + ' → ' + (b || '未填寫')),
      '相關學業項目及獎項會保留，已保存的履歷版本不會改動。',
    )
    Object.assign(row, {
      title: e.title,
      qualification: e.qualification,
      start_date: e.start,
      end_date: e.end,
      classification: e.classification,
      cgpa: e.cgpa ?? null,
    })
  } else if (e.kind === 'profile') {
    draft.profile = {
      ...draft.profile,
      name: e.name,
      timezone: e.timezone,
      languages: e.languages,
      default_position: e.defaultPosition,
      status: 'user-confirmed',
      confirmed_on: localDay(e.timezone),
    }
    summary.push(
      e.name,
      e.timezone,
      ...e.languages.map((l) => l.name + ' · ' + l.level),
      '預設方向 · ' + (e.defaultPosition ?? '第一個可用方向'),
    )
  } else if (e.kind === 'role') {
    const row = draft.roles.find((r) => r.id === e.id)
    ensure(row, '找不到任職。')
    ensure(e.ongoing ? !e.end : !!e.end, '請核對是否在職及結束月份。')
    ensure(
      row.title !== e.title ||
        row.start_date !== e.start ||
        row.end_date !== e.end ||
        row.ongoing !== e.ongoing,
      '內容沒有變動。',
    )
    summary.push(row.title + ' → ' + e.title, e.start + ' – ' + (e.end ?? '至今'))
    Object.assign(row, { title: e.title, start_date: e.start, end_date: e.end, ongoing: e.ongoing })
  } else if (e.kind === 'claim') {
    const row = draft.claims.find((r) => r.id === e.id)
    ensure(row, '找不到原句。')
    ensure(!/[{}]/.test(row.text), '此句含量度值，請另建原句並保留原來的核實紀錄。')
    ensure(row.text !== e.text, '內容沒有變動。')
    summary.push('原句 · ' + row.text, '修訂 · ' + e.text)
    row.text = e.text
    for (const v of draft.evidence.filter((v) => v.claim_ids.includes(e.id))) {
      if (v.evidence_status === 'verified' || v.evidence_status === 'corroborated') {
        v.evidence_status = 'pending-review'
        v.status = 'needs-confirmation'
        v.confirmed_on = null
        v.verified_on = null
        summary.push(v.title + ' 將改為待審閱，舊核實不適用於新文字。')
      }
    }
  } else if (e.kind === 'position') {
    const row = draft.positions.find((p) => p.id === e.id)
    ensure(row, '找不到求職方向。')
    summary.push(row.title + ' → ' + e.title, e.summary ?? '不使用英文簡介')
    row.title = e.title
    row.summary_ids = e.summary ? (row.summary === e.summary ? row.summary_ids : row.primary) : []
    row.summary = e.summary
    if (e.summary) summary.push('簡介依據 · ' + row.summary_ids.join('、'))
    row.status = 'user-confirmed'
    row.confirmed_on = localDay(draft.profile.timezone)
  } else summary.push(...reviseReview(db, draft, e))
  if (e.kind === 'role' || e.kind === 'claim' || e.kind === 'employer') {
    const affected = new Set(
      e.kind === 'claim'
        ? [e.id]
        : draft.claims
            .filter((c) =>
              e.kind === 'role' ? c.role_id === e.id : db.roles.get(c.role_id)?.employer_id === e.id,
            )
            .map((c) => c.id),
    )
    const positions: string[] = []
    for (const p of draft.positions) {
      if ([...p.primary, ...p.extra, ...p.alternatives].some((id) => affected.has(id)))
        positions.push(p.title)
      if (!p.summary_ids.some((id) => affected.has(id))) continue
      if (p.status === 'user-confirmed') p.status = 'needs-confirmation'
      p.confirmed_on = null
      summary.push(p.title + ' 的英文簡介將暫停使用，請在「我的 CV」核對。')
    }
    if (positions.length) summary.push('相關求職方向 · ' + positions.join('、'))
    if (e.kind === 'role') summary.push('選用此任職的 CV 會使用新的任職資料。')
    summary.push('已保存的履歷版本會保留原文。')
  }
  const candidate = new Library(draft)
  if (e.kind === 'evidence' && e.level === 'verified') {
    const m = candidate.data.evidence.find((r) => r.id === e.id)?.measurement
    const issue = m && candidate.measurementIssues.get(m.claim_id)
    ensure(!issue, issue ?? '量度值未能核實。')
  }
  ensure(fingerprint(db.data) !== fingerprint(candidate.data), '內容沒有變動。')
  return { candidate, preview: { summary, digest: fingerprint(['edit', stamp, candidate.data]) } }
}
