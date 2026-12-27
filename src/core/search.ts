import { normalized, ensure, roleIds, type Doc } from './schema.ts'
import type { Library } from './library.ts'
import { deliveryLabel, period, reviewLabels } from '../shared/model.ts'

function title(job: Library['jobs'][number]) {
  return [
    job.title,
    job.engagement,
    period({ start: job.start_date, end: job.end_date, ongoing: !!job.ongoing }),
  ]
    .filter(Boolean)
    .join(' · ')
}
function detail(db: Library, doc: Doc<'project'>) {
  const lines = [
    `${doc.code} · ${doc.title} · ${doc.id}`,
    doc.path,
    db.record(doc.employer_id, 'employer').title +
      ' · ' +
      reviewLabels[doc.status] +
      ' · ' +
      deliveryLabel(doc.delivery_status),
  ]
  for (const rid of roleIds(doc)) {
    const ids = db
      .forWork(doc)
      .filter((c) => c.role?.id === rid)
      .map((c) => c.id)
    lines.push([title(db.roles.get(rid)!), ids.join('、')].filter(Boolean).join(' · '))
  }
  const review = db.reviews.get(doc.id)
  if (review) lines.push('技術核對　' + review)
  for (const record of db.records.values()) {
    if (record.type === 'achievement' && record.subject_id === doc.id)
      lines.push(db.evidenceLevel(record) + ' · ' + record.path)
    if (record.type === 'website-project' && record.source_project_id === doc.id)
      lines.push(record.visibility + ' · ' + record.path)
  }
  return lines
}
export function timeline(db: Library) {
  const lines = ['# 任職時間線', '', '> 日期屬任期。項目標題已匿名。']
  for (const job of db.jobs) {
    lines.push('', '## ' + job.employer.title + ' · ' + title(job), '')
    for (const source of db.forRole(job)) {
      const ids = db
        .forWork(source)
        .filter((c) => c.role === job)
        .map((c) => c.id)
      const label =
        source.type === 'project'
          ? source.code + ' · ' + (source.cv_titles_by_role[job.id] ?? source.cv_title)
          : '跨項目工作'
      lines.push('- ' + [label, ids.join('、')].filter(Boolean).join(' · '))
    }
  }
  for (const c of db.claims.values()) if (!c.role) lines.push('- 待確認職位 · ' + c.id)
  return lines.join('\n')
}
export function find(db: Library, query: string) {
  const key = normalized(query)
  ensure(key, '請提供代號、技能或關鍵字')
  const id = key.toUpperCase()
  const c = db.claims.get(id)
  if (c) {
    const lines = [
      id + '  ' + c.text,
      c.role ? c.role.employer.title + ' · ' + title(c.role) : '待確認職位',
      c.work.title + ' · ' + c.work.path + '#cv-bullets · ' + reviewLabels[c.work.status],
      '直接技能　' + (c.skills.map((s) => db.skills.get(s)!.name).join('、') || '未標註'),
      '來源　' + [c.work.source, c.work.source_lines, ...c.work.answer_ids].filter(Boolean).join(' · '),
    ]
    if (c.work.type === 'project') lines.push('交付　' + deliveryLabel(c.work.delivery_status))
    for (const a of db.evidence(id)) lines.push('佐證　' + db.evidenceLevel(a) + ' · ' + a.path)
    if (db.reviews.has(c.work.id)) lines.push('技術核對　' + db.reviews.get(c.work.id))
    if (db.blocked(id)) lines.push('不可選用　' + db.blocked(id))
    for (const group of c.work.exclusive_groups)
      if (group.includes(id)) lines.push('擇一　' + group.join('、'))
    for (const [name, p] of db.positions) {
      const label = p.bullet_ids.includes(id)
        ? '首選'
        : p.cv_extra_ids.includes(id)
          ? '增補'
          : p.alternative_bullet_ids.includes(id)
            ? '備選'
            : ''
      if (label) lines.push(label + '　' + name)
    }
    return lines.join('\n')
  }
  const hits: string[] = []
  if (db.register.decisions.includes(id)) {
    hits.push('00-governance/decisions.md#' + key)
    for (const doc of db.records.values())
      if ([...doc.answer_ids, ...doc.gaps].includes(id)) hits.push(doc.path)
  }
  const project = db.projects.get(id)
  if (project) hits.push(...detail(db, project))
  for (const skill of db.skills.values()) {
    if (skill.id !== key && normalized(skill.name) !== key) continue
    hits.push(skill.name + ' · ' + skill.id)
    for (const r of db.jobs)
      if (r.skill_ids.includes(skill.id)) hits.push('職位　' + title(r) + ' · ' + r.employer.path)
    for (const p of [...db.projects.values(), ...db.of('academic-project')]) {
      if ((p.type === 'project' ? db.projectSkills(p) : p.skill_ids).includes(skill.id))
        hits.push((p.type === 'project' ? '實作' : '學業') + '　' + p.title + ' · ' + p.path)
      if (p.context_skill_ids.includes(skill.id)) hits.push('背景　' + p.title + ' · ' + p.path)
    }
    for (const row of db.claims.values())
      if (row.skills.includes(skill.id)) hits.push(row.id + '  ' + row.text)
  }
  if (!hits.length) {
    for (const d of db.records.values()) {
      const fields = [d.id, d.path, d.title, d.body]
      if (d.type === 'project') fields.push(d.employer_id, d.cv_title, ...roleIds(d))
      if (d.type === 'employer') fields.push(...roleIds(d), ...d.roles.map((r) => r.title))
      if (d.type === 'achievement') fields.push(d.subject_id)
      if (d.type === 'website-project') fields.push(d.source_project_id)
      if (d.type === 'academic-project') fields.push(d.education_id)
      if (d.type === 'positioning' && d.summary) fields.push(d.summary)
      if (fields.some((s) => normalized(s).includes(key)))
        hits.push([d.type === 'project' ? d.code : null, d.title, d.path].filter(Boolean).join(' · '))
    }
    for (const row of db.claims.values())
      if (normalized(row.text).includes(key)) hits.push(row.id + '  ' + row.text)
  }
  ensure(hits.length, '沒有相符紀錄')
  return hits.join('\n')
}

export function preview(db: Library, key: string) {
  const p = db.positions.get(key)
  ensure(p, '請選擇方向 · ' + [...db.positions.keys()].join('、'))
  const lines = ['# ' + p.title + ' · 私人選材']
  if (p.summary) lines.push('', '## 簡介依據 · ' + p.summary_ids.join('、'), '', p.summary)
  const groups = [
    ['首選', p.bullet_ids],
    ['完整 CV 增補', p.cv_extra_ids],
    ['按職缺替換', p.alternative_bullet_ids],
  ] as const
  for (const [label, ids] of groups) {
    if (!ids.length) continue
    lines.push('', '## ' + label, '')
    for (const id of ids) {
      const claim = db.claims.get(id)!
      lines.push(
        `- **${id}** ${claim.text}`,
        `  - ${claim.role?.title ?? '職位未確認'} · ${claim.work.path} · ${db.blocked(id) ?? reviewLabels[claim.work.status]}`,
      )
    }
  }
  return lines.join('\n')
}
