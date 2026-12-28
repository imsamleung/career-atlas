import { normalized, ensure, roleIds, projectTitle, collectionNames, type Project } from './schema.ts'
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
function detail(db: Library, doc: Project) {
  const lines = [
    `${doc.code} · ${doc.title} · ${doc.id}`,
    db.employers.get(doc.employer_id)!.title +
      ' · ' +
      reviewLabels[doc.status] +
      ' · ' +
      deliveryLabel(doc.delivery_status),
  ]
  for (const rid of roleIds(doc)) {
    const ids = db
      .forWork(doc)
      .filter((c) => c.role.id === rid)
      .map((c) => c.id)
    lines.push([title(db.roles.get(rid)!), ids.join('、')].filter(Boolean).join(' · '))
  }
  if (doc.review_id) lines.push('技術核對　' + doc.review_id)
  for (const item of db.data.evidence)
    if (item.subject_id === doc.id) lines.push(db.evidenceLevel(item) + ' · ' + item.id)
  for (const item of db.data.cases) if (item.project_id === doc.id) lines.push('網站案例 · ' + item.id)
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
        source.type === 'project' ? source.code + ' · ' + projectTitle(source, job.id) : '跨項目工作'
      lines.push('- ' + [label, ids.join('、')].filter(Boolean).join(' · '))
    }
  }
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
      c.role.employer.title + ' · ' + title(c.role),
      c.work.title + ' · ' + c.work.id + ' · ' + reviewLabels[c.work.status],
      '直接技能　' + (c.skills.map((s) => db.skills.get(s)!.name).join('、') || '未標註'),
      '來源　' + [c.work.source, ...c.work.answer_ids].filter(Boolean).join(' · '),
    ]
    if (c.work.type === 'project') lines.push('交付　' + deliveryLabel(c.work.delivery_status))
    for (const a of db.evidence(id)) lines.push('佐證　' + db.evidenceLevel(a) + ' · ' + a.id)
    if (c.work.type === 'project' && c.work.review_id) lines.push('技術核對　' + c.work.review_id)
    if (db.blocked(id)) lines.push('不可選用　' + db.blocked(id))
    for (const group of c.work.exclusive_groups)
      if (group.includes(id)) lines.push('擇一　' + group.join('、'))
    for (const [name, p] of db.positions) {
      const label = p.primary.includes(id)
        ? '首選'
        : p.extra.includes(id)
          ? '增補'
          : p.alternatives.includes(id)
            ? '備選'
            : ''
      if (label) lines.push(label + '　' + name)
    }
    return lines.join('\n')
  }
  const hits: string[] = []
  const decision = db.decisions.get(id)
  if (decision) {
    hits.push(id + ' · ' + decision.description + ' · ' + decision.state)
    for (const category of collectionNames)
      for (const item of db.data[category]) {
        if ('gaps' in item && [...item.answer_ids, ...item.gaps].includes(id))
          hits.push(item.id + ' · ' + item.title)
      }
  }
  const project = db.projects.get(id) ?? db.projectsById.get(key)
  if (project) hits.push(...detail(db, project))
  for (const skill of db.skills.values()) {
    if (skill.id !== key && normalized(skill.name) !== key) continue
    hits.push(skill.name + ' · ' + skill.id)
    for (const r of db.jobs)
      if (r.skill_ids.includes(skill.id)) hits.push('職位　' + title(r) + ' · ' + r.employer.id)
    for (const p of [...db.projects.values(), ...db.data.academics]) {
      const practical = 'type' in p
      if ((practical ? db.projectSkills(p) : p.skill_ids).includes(skill.id))
        hits.push((practical ? '實作' : '學業') + '　' + p.title + ' · ' + p.id)
      if (p.context_skill_ids.includes(skill.id)) hits.push('背景　' + p.title + ' · ' + p.id)
    }
    for (const row of db.claims.values())
      if (row.skills.includes(skill.id)) hits.push(row.id + '  ' + row.text)
  }
  if (!hits.length) {
    for (const category of collectionNames)
      for (const d of db.data[category]) {
        if (!('title' in d)) continue
        const fields = [d.id, d.title]
        if ('notes' in d) fields.push(d.notes)
        if ('employer_id' in d) fields.push(d.employer_id)
        if ('code' in d) fields.push(d.code, d.cv_title, ...d.role_ids)
        if ('subject_id' in d) fields.push(d.subject_id)
        if ('project_id' in d) fields.push(d.project_id, d.description, d.body)
        if ('education_id' in d) fields.push(d.education_id)
        if ('summary' in d && d.summary) fields.push(d.summary)
        if (fields.some((s) => normalized(s).includes(key))) hits.push([category, d.id, d.title].join(' · '))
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
    ['首選', p.primary],
    ['補充建議（舊版 cv 會納入）', p.extra],
    ['按職缺替換', p.alternatives],
  ] as const
  for (const [label, ids] of groups) {
    if (!ids.length) continue
    lines.push('', '## ' + label, '')
    for (const id of ids) {
      const claim = db.claims.get(id)!
      lines.push(
        `- **${id}** ${claim.text}`,
        `  - ${claim.role.title} · ${claim.work.id} · ${db.blocked(id) ?? reviewLabels[claim.work.status]}`,
      )
    }
  }
  return lines.join('\n')
}
