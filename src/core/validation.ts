import type { Library } from './library.ts'
import { validatePage } from './disclosure.ts'
import { distinct, ensure, roleIds, slug, stem, type Doc } from './schema.ts'
import { localTarget } from './reader.ts'

export function validatePeriod(record: { start_date: string | null; end_date: string | null }, path: string) {
  const { start_date: start, end_date: end } = record
  ensure(!start || !end || end >= start.slice(0, end.length), `${path} 起訖日期倒置`)
}
export function validateProject(db: Library, p: Doc<'project'>) {
  const path = p.path
  const roles = roleIds(p).map((id) => db.roles.get(id))
  ensure(distinct(roles) && roles.every((r) => r?.employer.id === p.employer_id), `${path} 僱主與職位不符`)
  const prefix = `03-projects/${p.employer_id.slice('employer-'.length)}/${p.code.toLowerCase()}-`
  ensure(
    path.startsWith(prefix) && slug.test(path.slice(prefix.length, -3)),
    `${path} 應放在 ${prefix}<用途>.md`,
  )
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
  if (p.core_phase) validatePeriod(p.core_phase, path)
  const start = roles.map((r) => r!.start_date)
  const end = roles.map((r) => r!.end_date)
  for (const date of [p.start_date, p.end_date, p.core_phase?.start_date, p.core_phase?.end_date]) {
    if (!date) continue
    ensure(!start.every(Boolean) || date.slice(0, 7) >= start.sort()[0]!.slice(0, 7), `${path} 參與早於任期`)
    ensure(!end.every(Boolean) || date.slice(0, 7) <= end.sort().at(-1)!.slice(0, 7), `${path} 參與晚於任期`)
  }
}

function validateReview(db: Library, record: Doc<'achievement' | 'project'>) {
  const [ref, anchor] = record.git_review!.split('#')
  const review = db.record(ref, 'git-review')
  if (record.type === 'achievement' && db.records.get(record.evidence_ref ?? '')?.type === 'git-review') {
    ensure(ref === record.evidence_ref, `${record.path} 證據與核對版本不同`)
  }
  const subject = record.type === 'achievement' ? db.records.get(record.subject_id) : record
  const parts = review.body.split(`<a id="${anchor}"></a>`)
  const links = [...(parts[1] ?? '').split('<a id=')[0].matchAll(/\]\(([^)]+)\)/g)]
  ensure(
    subject && parts.length === 2 && links.some((m) => localTarget(review.path, m[1]).path === subject.path),
    `${record.path} 核對段落與項目不符`,
  )
  db.reviews.set(record.id, review.path + '#' + anchor)
}
function validateEvidence(db: Library, d: Doc<'achievement'>) {
  const owner = db.records.get(d.subject_id)
  ensure(
    owner && ['project', 'employer', 'education', 'academic-project'].includes(owner.type),
    `${d.path} 找不到所屬紀錄`,
  )
  const key =
    owner.type === 'project'
      ? owner.code.toLowerCase()
      : owner.type === 'academic-project'
        ? owner.education_id.slice(10)
        : stem(owner.path)
  ensure(stem(d.path).startsWith(key + '-'), `${d.path} 檔名應以 ${key}- 開頭`)
  ensure(
    d.bullet_ids.every((id) => db.claims.get(id)?.work === owner),
    `${d.path} 原句與證據歸屬不符`,
  )
  ensure((d.evidence_status === 'verified') === !!d.verified_on, `${d.path} 核實狀態與日期不符`)
  if (d.evidence_ref || ['verified', 'corroborated'].includes(d.evidence_status)) {
    ensure(
      !['verified', 'corroborated'].includes(d.evidence_status) || d.evidence_ref !== 'owner',
      `${d.path} 本人陳述不足以用作獨立佐證`,
    )
    ensure(
      d.evidence_ref &&
        (db.register.sources.includes(d.evidence_ref) ||
          db.records.get(d.evidence_ref)?.type === 'git-review'),
      `${d.path} 缺少有效證據來源`,
    )
  }
  ensure(d.evidence_status !== 'disputed' || d.gaps.length > 0, `${d.path} 爭議須有未決事項`)
  if (d.measurement) {
    ensure(
      d.bullet_ids.includes(d.measurement.bullet_id) &&
        d.evidence_status === 'verified' &&
        d.status === 'user-confirmed' &&
        !d.gaps.length,
      `${d.path} 量度值必須對應已核實及確認的原句`,
    )
  }
}
function validatePosition(db: Library, d: Doc<'positioning'>) {
  db.safe(d.title, d.path)
  const base = [...d.bullet_ids, ...d.cv_extra_ids]
  const all = [...base, ...d.alternative_bullet_ids]
  ensure(
    d.bullet_ids.length && distinct(all) && all.every((id) => db.claims.has(id)),
    `${d.path} 原句缺漏、重複或不存在`,
  )
  const mentioned = d.body.match(/\b[A-Z]+\d+\b/g) ?? []
  ensure(
    mentioned.every((id) => !db.claims.has(id) || all.includes(id)),
    `${d.path} 正文含未列入選材的原句`,
  )
  ensure(
    !!d.summary === !!d.summary_ids.length && d.summary_ids.every((id) => d.bullet_ids.includes(id)),
    `${d.path} 英文簡介須有首選原句支持`,
  )
  if (d.summary) db.safe(d.summary, d.path)
  const allowed = new Set<string>()
  for (const id of all) {
    const claim = db.claims.get(id)!
    for (const key of claim.role?.skill_ids ?? []) allowed.add(key)
    if (claim.work.type === 'project') for (const key of claim.work.skill_ids) allowed.add(key)
    if (base.includes(id))
      for (const group of claim.work.exclusive_groups) {
        ensure(group.filter((x) => base.includes(x)).length < 2, `${d.path} 原句須擇一 · ${group.join('、')}`)
      }
  }
  ensure(
    d.skill_ids.every((id) => allowed.has(id)),
    `${d.path} 候選技能沒有直接工作依據`,
  )
}

export function validateDetails(db: Library, doc: Doc) {
  const path = doc.path
  const sources = db.register.sources
  const needsSource = doc.status !== 'draft' && !['cv-version', 'website-project'].includes(doc.type)
  ensure(doc.source ? sources.includes(doc.source) : !needsSource, `${path} 須有已登記來源`)
  ensure(
    doc.additional_sources.every((id) => sources.includes(id)),
    `${path} 附加來源未登記`,
  )
  ensure(
    doc.gaps.every((id) => db.register.open.includes(id)) &&
      doc.answer_ids.every((id) => db.register.decisions.includes(id)),
    `${path} 未知待辦或答覆代號`,
  )
  if ('skill_ids' in doc)
    db.checkSkills([...doc.skill_ids, ...('context_skill_ids' in doc ? doc.context_skill_ids : [])], path)
  if ('start_date' in doc) validatePeriod(doc, path)
  if ('git_review' in doc && doc.git_review && db.scope !== 'work') validateReview(db, doc)
  const prefix = doc.type === 'positioning' ? 'position' : doc.type
  if (['employer', 'education', 'position'].includes(prefix))
    ensure(doc.id === prefix + '-' + stem(path), `${path} 檔名與 ID 不符`)
  switch (doc.type) {
    case 'contact':
      ensure(
        doc.id === 'contact' || doc.id.startsWith('contact-'),
        `${path} 聯絡檔 ID 必須為 contact 或以 contact- 開始`,
      )
      ensure(
        doc.profile_id === db.one('profile').id && doc.preferred_fields.every((field) => doc[field]),
        `${path} 聯絡偏好或所屬人不符`,
      )
      break
    case 'education':
      db.safe(doc.title, path)
      db.safe(doc.qualification, path)
      if (doc.classification) db.safe(doc.classification, path)
      for (const id of doc.cv_award_ids) {
        const a = db.record(id, 'achievement')
        const project = db.record(a.subject_id, 'academic-project')
        ensure(
          project.education_id === doc.id && a.event_name && a.recipient_type && a.award_year,
          `${path} 獎項所屬課程或歸屬不符`,
        )
        for (const field of [a.title, a.event_name, project.title]) db.safe(field, path)
      }
      break
    case 'academic-project':
      ensure(
        stem(path).startsWith(stem(db.record(doc.education_id, 'education').path) + '-'),
        `${path} 學業項目命名須包含學歷鍵`,
      )
      break
    case 'achievement':
      validateEvidence(db, doc)
      break
    case 'git-review':
      ensure(stem(path).startsWith(doc.reviewed_on + '-'), `${path} 審閱日期與檔名不符`)
      break
    case 'positioning':
      validatePosition(db, doc)
      break
    case 'navigation':
      ensure(distinct(doc.routes.map((r) => r.path)), `${path} 網站路徑重複`)
      break
    case 'website-project':
      validatePage(db, doc)
      break
    case 'cv-version': {
      const name = stem(path)
      const start = `${doc.position_id.replace(/^position-/, '')}-${doc.format}-${doc.selected_on}-`
      ensure(
        name.startsWith(start) &&
          /^v(?:0[1-9]|[1-9]\d+)$/.test(name.slice(start.length)) &&
          doc.id === 'version-' + name,
        `${path} 履歷版本命名與欄位不符`,
      )
      db.history.edition(doc)
    }
  }
}
