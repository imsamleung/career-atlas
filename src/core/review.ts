import { z } from 'zod'
import { decisionId, ensure, line, normalized, slug, type Dataset } from './schema.ts'
import { freshId } from './intake.ts'
import { evidenceLabels } from '../shared/model.ts'
import type { Library } from './library.ts'

const id = z.string().max(120).regex(slug)
export const reviewActions = [
  z.strictObject({ kind: z.literal('resolve'), id: decisionId, answer: line }),
  z.strictObject({ kind: z.literal('confirm'), id }),
  z.strictObject({
    kind: z.literal('evidence'),
    id,
    level: z.enum(['pending-review', 'corroborated', 'verified', 'disputed']),
    reference: id.optional(),
    newSource: line.max(140).optional(),
    issue: line.optional(),
  }),
] as const
type Action = z.output<(typeof reviewActions)[number]>

export function localDay(zone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function reviseReview(db: Library, d: Dataset, e: Action) {
  const today = localDay(d.profile.timezone)
  const summary: string[] = []
  const material = [...d.employers, ...d.projects, ...d.education, ...d.academics, ...d.guides, ...d.reviews]
  if (e.kind === 'resolve') {
    const decision = d.decisions.find((item) => item.id === e.id)
    ensure(decision?.state === 'open', '未找到這項待確認事項。')
    decision.state = 'resolved'
    decision.resolution = e.answer
    summary.push(decision.description, '處理結果 · ' + e.answer)
    for (const row of [d.profile, ...material, ...d.positions, ...d.evidence]) {
      if (!row.gaps.includes(e.id)) continue
      row.gaps = row.gaps.filter((id) => id !== e.id)
      row.answer_ids.push(e.id)
      summary.push('移除待辦 · ' + ('title' in row ? row.title : '個人檔'))
      if ('evidence_status' in row && row.evidence_status === 'disputed' && !row.gaps.length) {
        row.evidence_status = 'pending-review'
        row.status = 'needs-confirmation'
        row.confirmed_on = null
        summary.push('爭議解除，佐證改為待審閱，核實需另行處理。')
      }
    }
    return summary
  }
  if (e.kind === 'confirm') {
    const row = material.find((item) => item.id === e.id)
    ensure(row && row.status !== 'user-confirmed', '找不到需要本人核對的紀錄。')
    ensure(!row.gaps.length, '請先處理此紀錄的待確認事項。')
    summary.push(row.title, '資料來源 · ' + [row.source, ...row.additional_sources].join('、'))
    const project = db.projectsById.get(row.id)
    if (project) summary.push('履歷標題 · ' + project.cv_title, ...Object.values(project.cv_titles_by_role))
    if ('qualification' in row)
      summary.push(row.qualification, ...[row.classification, row.cgpa].filter((v): v is string => !!v))
    if ('start_date' in row)
      summary.push('日期 · ' + [row.start_date ?? '未記錄', row.end_date ?? '未記錄'].join(' – '))
    if ('subject_ids' in row) summary.push('核對對象 · ' + row.subject_ids.join('、'))
    for (const role of d.roles.filter((role) => role.employer_id === row.id))
      summary.push(
        role.title +
          ' · ' +
          (role.start_date ?? '未記錄') +
          ' – ' +
          (role.end_date ?? (role.ongoing ? '至今' : '未記錄')),
      )
    for (const c of db.claims.values()) if (c.work.id === row.id) summary.push(c.id + ' · ' + c.text)
    row.status = 'user-confirmed'
    row.confirmed_on = today
    summary.push('本人確認以上資料，日期為 ' + today + '。佐證和公開批准會分開處理。')
    return summary
  }
  const row = d.evidence.find((item) => item.id === e.id)
  ensure(row, '找不到佐證紀錄。')
  ensure(!row.gaps.length, '請先處理佐證的待確認事項。')
  const supported = e.level === 'corroborated' || e.level === 'verified'
  ensure((e.level === 'disputed') === !!e.issue, '請為爭議填寫待核對事項。')
  ensure(
    supported ? !!e.reference !== !!e.newSource : !e.reference && !e.newSource,
    '請選擇一項獨立證據來源。',
  )
  summary.push(
    row.title,
    evidenceLabels[db.evidenceLevel(row)] + ' → ' + evidenceLabels[e.level],
    '審閱日期 · ' + today,
  )
  row.reviewed_on = today
  row.verified_on = e.level === 'verified' ? today : null
  row.evidence_status = e.level
  row.status = supported ? 'user-confirmed' : 'needs-confirmation'
  row.confirmed_on = supported ? today : null
  if (e.issue) {
    let n = 1
    while (db.decisions.has('H' + n)) n++
    const id = 'H' + n
    d.decisions.push({ id, description: e.issue, state: 'open' })
    row.gaps.push(id)
    summary.push('新增待辦 · ' + id + ' · ' + e.issue, '相關原句和網站案例將暫停匯出。')
  }
  if (supported) {
    const ref = e.newSource
      ? freshId('source', ['owner', ...d.sources.map((s) => s.id), ...d.reviews.map((r) => r.id)])
      : e.reference!
    if (e.newSource) {
      ensure(
        !d.sources.some((s) => normalized(s.title) === normalized(e.newSource!)),
        '已有同名來源，請從清單選取。',
      )
      d.sources.push({ id: ref, title: e.newSource })
    }
    const source = [...d.sources, ...d.reviews].find((s) => s.id === ref)
    ensure(source, '請提供獨立的證據來源，不能只用本人陳述。')
    row.evidence_ref = ref
    summary.push('核對依據 · ' + source.title + ' · ' + ref)
  }
  if (row.measurement) {
    const m = row.measurement
    if (e.level === 'verified') {
      const claim = d.claims.find((c) => c.id === m.claim_id)!
      m.verified_sentence = claim.text.replace('{{measurement}}', m.value)
      summary.push('量度口徑 · ' + m.basis, '請逐字核實 · ' + m.verified_sentence)
    } else summary.push('量度值會暫停使用，直至重新核實。')
  }
  for (const id of row.claim_ids) {
    if (row.measurement?.claim_id !== id) summary.push(id + ' · ' + db.claims.get(id)!.text)
  }
  if (supported) summary.push('請確認你已閱讀證據，並核對其範圍和限制。')
  return summary
}
