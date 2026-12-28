import type { Library } from './library.ts'
import { validateCase } from './disclosure.ts'
import { distinct, ensure, roleIds, normalized, type Entity, type Project } from './schema.ts'
export function validatePeriod(record: { start_date: string | null; end_date: string | null }, path: string) {
  const { start_date: start, end_date: end } = record
  ensure(!start || !end || end >= start.slice(0, end.length), `${path} 起訖日期倒置`)
}

type Period = { start_date: string | null; end_date: string | null }
// A month denotes any day of that month. Unknown bounds stay open. Work in
// UTC days so adjacent calendar months join even across DST and leap years.
function day(value: string | null, upper: boolean) {
  if (!value) return upper ? Infinity : -Infinity
  const date = new Date(value + (value.length === 7 ? '-01' : '') + 'T00:00:00Z')
  if (upper && value.length === 7) date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getTime() / 86400000
}
export function overlaps(a: Period, b: Period) {
  return (
    day(a.start_date, false) <= day(b.end_date, true) && day(b.start_date, false) <= day(a.end_date, true)
  )
}
function checkParticipation(project: Project, jobs: Period[]) {
  const ranges = jobs
    .map((r) => ({ start: day(r.start_date, false), end: day(r.end_date, true) }))
    .sort((a, b) => a.start - b.start)
  const windows: typeof ranges = []
  for (const range of ranges) {
    const last = windows.at(-1)
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end)
    else windows.push(range)
  }
  const path = project.id
  for (const phase of [project, project.core_phase]) {
    if (!phase) continue
    validatePeriod(phase, path)
    const dates = [phase.start_date, phase.end_date].filter((d): d is string => !!d)
    for (const date of dates) {
      ensure(day(date, true) >= windows[0].start, `${path} 參與早於任期`)
      ensure(day(date, false) <= windows.at(-1)!.end, `${path} 參與晚於任期`)
    }
    ensure(
      windows.some((w) => dates.every((date) => day(date, true) >= w.start && day(date, false) <= w.end)),
      `${path} 參與日期落在或跨越任期空檔，請核對分工與日期`,
    )
  }
  ensure(
    jobs.every((job) => overlaps(job, project)),
    `${path} 參與日期與所屬職位沒有重疊，請核對原句歸屬`,
  )
  const core = project.core_phase
  if (core)
    ensure(
      [core.start_date, core.end_date].every(
        (date) =>
          !date ||
          (day(date, true) >= day(project.start_date, false) &&
            day(date, false) <= day(project.end_date, true)),
      ),
      `${path} 核心階段超出參與日期`,
    )
}
export function validateProject(db: Library, p: Project) {
  const path = p.id
  const roles = roleIds(p).map((id) => db.roles.get(id))
  ensure(distinct(roles) && roles.every((r) => r?.employer.id === p.employer_id), `${path} 僱主與職位不符`)
  db.safe(p.cv_title, path)
  for (const [role, title] of Object.entries(p.cv_titles_by_role)) {
    ensure(roleIds(p).includes(role), `${path} 匿名標題職位歸屬錯誤`)
    db.safe(title, path)
  }
  ensure(
    !(p.launch_date && p.approximate_launch_month) &&
      (!(p.launch_date || p.approximate_launch_month) || p.delivery_status === 'fully-launched'),
    `${path} 上線狀態與日期不符`,
  )
  checkParticipation(
    p,
    roles.map((r) => r!),
  )
}

function validateEvidence(db: Library, d: Entity<'evidence'>) {
  const owner = db.work.get(d.subject_id)
  ensure(
    owner ||
      db.data.academics.some((p) => p.id === d.subject_id) ||
      db.data.education.some((p) => p.id === d.subject_id),
    d.id + ' 找不到所屬紀錄',
  )
  ensure(
    d.claim_ids.every((id) => owner && db.claims.get(id)?.work === owner),
    d.id + ' 原句與證據歸屬不符',
  )
  ensure((d.evidence_status === 'verified') === !!d.verified_on, d.id + ' 核實狀態與日期不符')
  const verified = ['verified', 'corroborated'].includes(d.evidence_status)
  if (d.evidence_ref || verified) {
    const review = db.data.reviews.find((r) => r.id === d.evidence_ref)
    ensure(d.evidence_ref && (review || db.sources.has(d.evidence_ref)), d.id + ' 缺少有效證據來源')
    ensure(!verified || d.evidence_ref !== 'owner', d.id + ' 本人陳述不足以用作獨立佐證')
    if (review) {
      ensure(review.subject_ids.includes(d.subject_id), d.id + ' 核對紀錄與證據歸屬不符')
      ensure(
        !verified || (review.status === 'user-confirmed' && !review.gaps.length),
        d.id + ' 核對報告尚未確認或有待辦',
      )
    }
  }
  ensure(d.evidence_status !== 'disputed' || d.gaps.length > 0, d.id + ' 爭議須有未決事項')
  if (d.measurement)
    ensure(d.claim_ids.includes(d.measurement.claim_id), d.id + ' 量度值必須對應證據列出的原句')
}
function validatePosition(db: Library, d: Entity<'positions'>) {
  db.safe(d.title, d.id)
  const base = [...d.primary, ...d.extra]
  const all = [...base, ...d.alternatives]
  ensure(distinct(all) && all.every((id) => db.claims.has(id)), d.id + ' 原句重複或不存在')
  ensure(
    !!d.summary === !!d.summary_ids.length && d.summary_ids.every((id) => d.primary.includes(id)),
    d.id + ' 英文簡介須有預選原句支持',
  )
  if (d.summary) db.safe(d.summary, d.id)
  const allowed = new Set<string>()
  for (const id of all) {
    const claim = db.claims.get(id)!
    for (const key of claim.role.skill_ids) allowed.add(key)
    if (claim.work.type === 'project') for (const key of claim.work.skill_ids) allowed.add(key)
    if (base.includes(id))
      for (const group of claim.work.exclusive_groups)
        ensure(group.filter((x) => base.includes(x)).length < 2, d.id + ' 原句須擇一 · ' + group.join('、'))
  }
  ensure(
    d.skill_ids.every((id) => allowed.has(id)),
    d.id + ' 候選技能沒有直接工作依據',
  )
}
export function validateDetails(db: Library) {
  const d = db.data
  const profile = d.profile
  for (const question of d.decisions)
    ensure(
      !question.resolution || question.state === 'resolved',
      question.id + ' 未決事項不可同時填寫處理結果',
    )
  ensure(
    !profile.default_position || db.positions.has(profile.default_position),
    'profile.default_position 未能對應現有方向',
  )
  db.safe(profile.name, '姓名', 'profile')
  ensure(distinct(profile.languages.map((l) => normalized(l.name))), '語言重複')
  for (const l of profile.languages) db.safe(l.name + ' ' + l.level, '語言')
  for (const doc of [
    { ...profile, id: '個人檔' },
    ...d.employers,
    ...d.projects,
    ...d.education,
    ...d.academics,
    ...d.evidence,
    ...d.positions,
    ...d.reviews,
    ...d.guides,
  ]) {
    ensure(
      db.sources.has(doc.source) &&
        doc.additional_sources.every((s) => db.sources.has(s)) &&
        !doc.additional_sources.includes(doc.source),
      doc.id + ' 來源未登記或重複',
    )
    ensure(
      doc.gaps.every((id) => db.decisions.get(id)?.state === 'open') &&
        doc.answer_ids.every((id) => db.decisions.get(id)?.state === 'resolved'),
      doc.id + ' 請分開未決事項及已確認答覆',
    )
    if ('skill_ids' in doc)
      db.checkSkills([...doc.skill_ids, ...('context_skill_ids' in doc ? doc.context_skill_ids : [])], doc.id)
    if ('start_date' in doc) validatePeriod(doc, doc.id)
  }
  for (const review of d.reviews) {
    ensure(
      review.subject_ids.every(
        (id) =>
          db.work.has(id) || d.academics.some((a) => a.id === id) || d.education.some((e) => e.id === id),
      ),
      review.id + ' 核對對象不存在',
    )
  }
  for (const project of d.projects) {
    if (project.review_id)
      ensure(
        d.reviews.some((r) => r.id === project.review_id && r.subject_ids.includes(project.id)),
        project.id + ' 核對紀錄未涵蓋此項目',
      )
  }
  for (const award of d.evidence) validateEvidence(db, award)
  for (const school of d.education) {
    for (const field of [school.title, school.qualification, school.classification])
      if (field) db.safe(field, school.id)
    for (const id of school.cv_award_ids) {
      const award = d.evidence.find((a) => a.id === id)
      const project = d.academics.find((p) => p.id === award?.subject_id)
      ensure(
        award &&
          project?.education_id === school.id &&
          award.event_name &&
          award.award_year &&
          award.recipient_type,
        school.id + ' 獎項所屬課程或歸屬不符',
      )
      for (const field of [award.title, award.event_name, project.title]) db.safe(field, school.id)
    }
  }
  for (const subject of d.academics)
    ensure(
      d.education.some((e) => e.id === subject.education_id),
      subject.id + ' 學歷不存在',
    )
  for (const guide of d.guides)
    ensure(
      guide.claim_ids.every((id) => db.claims.has(id)),
      guide.id + ' 引用的原句不存在',
    )
  for (const position of d.positions) validatePosition(db, position)
  for (const item of d.cases) validateCase(db, item)
}
