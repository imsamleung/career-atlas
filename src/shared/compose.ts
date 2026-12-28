import {
  cvPositions,
  defaults,
  jobReady,
  period,
  type Claim,
  type CvScope,
  type Format,
  type Packet,
  type ResumeData,
} from './model.ts'

export class SelectionError extends Error {}

// The web editor always sends an explicit scope. Omission preserves the two
// original CLI contracts for existing scripts, including their job coverage.
export function compose(data: ResumeData, kind: Format, key: string, custom?: string[], scope?: CvScope) {
  if (scope && kind !== 'cv') throw new SelectionError('請使用 CV 選材。')
  const pos = (scope ? cvPositions(data) : data.positions).find((p) => p.key === key)
  if (!pos) throw new SelectionError('請選擇有效的求職方向')
  if (pos.gaps.length) throw new SelectionError('此方向有未解決的待辦')
  const includedJobs = new Set(scope?.includeJobs)
  const omitted = new Set(scope?.omitSchools)
  if (
    scope &&
    (includedJobs.size !== scope.includeJobs.length ||
      omitted.size !== scope.omitSchools.length ||
      data.jobs.filter((j) => includedJobs.has(j.id)).length !== includedJobs.size ||
      data.schools.filter((s) => omitted.has(s.id)).length !== omitted.size)
  )
    throw new SelectionError('請核對本次列出的任職及學歷。')
  const warnings = new Set(data.warnings)
  const blockers = new Set(data.blockers)
  const education = data.schools
    .filter((school) => {
      if (omitted.has(school.id)) return false
      school.warnings.forEach((w) => warnings.add(w))
      school.blockers.forEach((w) => blockers.add(w))
      return true
    })
    .map((s) => s.row)
  if (blockers.size) throw new SelectionError([...blockers].join('、'))
  const ids = custom ?? (scope ? pos.primary : defaults(pos, kind))
  if (!ids.length) throw new SelectionError('請至少選擇一句履歷素材')
  if (new Set(ids).size !== ids.length) throw new SelectionError('同一句只可選取一次')
  const selected = ids.map((id) => {
    const claim = data.claims.find((c) => c.id === id)
    if (!claim) throw new SelectionError('找不到指定原句')
    if (claim.blocked || !claim.roleId || !data.jobs.some((job) => job.id === claim.roleId))
      throw new SelectionError(id + ' · ' + (claim.blocked ?? '職位歸屬未明'))
    const conflict = claim.exclusive.find((other) => ids.includes(other))
    if (conflict) throw new SelectionError(id + ' 和 ' + conflict + ' 須擇一使用')
    return claim
  })
  const experience: Packet['experience'] = []
  for (const job of data.jobs) {
    const rows = selected.filter((c) => c.roleId === job.id)
    if (!rows.length && (scope ? !includedJobs.has(job.id) : kind === 'resume')) continue
    if (!jobReady(job)) {
      throw new SelectionError(job.title + ' 的任職資料尚未確定')
    }
    if (job.source.status === 'needs-confirmation') warnings.add(job.source.title + ' 待本人覆核')
    const groups = new Map<string, Claim[]>()
    for (const row of rows) {
      if (row.status === 'needs-confirmation') warnings.add(row.id + ' 待本人覆核')
      for (const note of row.reviewNotes ?? []) warnings.add(note)
      const list = groups.get(row.sourceId) ?? []
      list.push(row)
      groups.set(row.sourceId, list)
    }
    const seen = new Set<string>()
    const projects = [...groups.values()].map((list) => {
      const title = list[0].title
      if (title) {
        const alias = title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
        if (seen.has(alias)) warnings.add(job.title + ' 有相同匿名標題，請按用途區分')
        seen.add(alias)
      }
      return { title, bullets: list.map((row) => row.text) }
    })
    experience.push({ title: job.title, employer: job.company, period: period(job), projects })
  }
  const included = new Set(selected.flatMap((c) => c.skills))
  const skillNames = new Map(data.skills.map((s) => [s.id, s.name]))
  const missing = pos.supports.filter((id) => !ids.includes(id))
  const packet: Packet = {
    name: data.name,
    summary: missing.length || pos.summaryPending ? null : (pos.summary ?? null),
    skills: pos.skills.filter((id) => included.has(id)).map((id) => skillNames.get(id)!),
    experience,
    education,
    languages: data.languages,
  }
  if (pos.summaryPending) warnings.add('簡介尚待覆核，已在成稿省略。')
  if (missing.length) warnings.add('簡介已省略，缺少 ' + missing.join('、'))
  return { packet, warnings: [...warnings], ids, missing }
}

export function markdown(p: Packet) {
  const lines = ['# ' + p.name]
  if (p.summary) lines.push('## Professional Summary', p.summary)
  if (p.skills.length) lines.push('## Skills', p.skills.join(' · '))
  lines.push('## Professional Experience')
  for (const job of p.experience) {
    lines.push('### ' + job.title + ' · ' + job.employer, job.period)
    for (const [index, item] of job.projects.entries()) {
      if (item.title) lines.push('**' + item.title + '**')
      else if (index) lines.push('**Other responsibilities**')
      lines.push(item.bullets.map((text) => '- ' + text).join('\n'))
    }
  }
  if (p.education.length) lines.push('## Education')
  for (const item of p.education) {
    lines.push('### ' + item.school, [item.qualification, item.period].filter(Boolean).join(' · '))
    if (item.results.length) lines.push(item.results.join(' · '))
    if (item.awards.length) lines.push(item.awards.map((text) => '- ' + text).join('\n'))
  }
  if (p.languages.length) lines.push('## Languages', p.languages.join(' · '))
  return lines.join('\n\n') + '\n'
}
