import { byRecent, type Library } from './library.ts'
import { roleIds, type Doc } from './schema.ts'
import {
  period,
  shortDate,
  evidenceLabels,
  engagementSuffix,
  type Reference,
  type ResumeData,
} from '../shared/model.ts'

export function reference({ id, title, path, status, gaps }: Doc): Reference {
  return { id, title, path, status, gaps }
}

// The application data set is reusable by the CLI and the private browser. Only
// compose() creates the narrower packet that is suitable for a job application.
export function resumeData(db: Library): ResumeData {
  const profile = db.one('profile')
  const warnings = new Set<string>(),
    blockers = new Set<string>()
  const review = (doc: Doc) => {
    if (doc.status === 'draft' || doc.gaps.length) blockers.add(doc.path + ' 資料尚未確定')
    if (doc.status === 'needs-confirmation') warnings.add(doc.path + ' 待本人覆核')
  }
  review(profile)
  const education = db
    .of('education')
    .sort(byRecent)
    .map((school) => {
      review(school)
      const awards = school.cv_award_ids.map((id) => {
        const award = db.record(id, 'achievement')
        const project = db.record(award.subject_id, 'academic-project')
        review(award)
        review(project)
        if (!['verified', 'corroborated'].includes(award.evidence_status))
          blockers.add(award.path + ' 獎項證據待核')
        const year = award.award_year!
        const name = award.event_name!
        const event = name.includes(year) ? name : name + ' ' + year
        return `${award.title} (${award.recipient_type}) for ${project.title} at the ${event}.`
      })
      const { start_date: start, end_date: end } = school
      return {
        school: school.title,
        qualification: school.qualification,
        period:
          start && end
            ? period({ start, end, ongoing: false })
            : end
              ? shortDate(end)
              : start
                ? 'Started ' + shortDate(start)
                : null,
        results: [
          school.classification,
          school.cgpa ? 'CGPA ' + school.cgpa.replaceAll(' ', '') : null,
        ].filter((v): v is string => !!v),
        awards,
      }
    })
  return {
    name: profile.title,
    languages: db.languages.map(([name, level]) => `${name} (${level.toLowerCase()})`),
    jobs: db.jobs.map((r) => ({
      id: r.id,
      title: r.title + engagementSuffix(r.engagement),
      company: r.employer.title,
      employerId: r.employer.id,
      source: reference(r.employer),
      start: r.start_date,
      end: r.end_date,
      ongoing: r.ongoing === true,
      skills: r.skill_ids,
    })),
    projects: [...db.projects.values()].map((p) => ({
      ...reference(p),
      code: p.code,
      anonymous: p.cv_title,
      roleIds: roleIds(p),
      employerId: p.employer_id,
      delivery: p.delivery_status,
      start: p.start_date,
      end: p.end_date,
      launch: p.launch_date ?? p.approximate_launch_month ?? null,
      approximate: !!p.approximate_launch_month,
      skills: db.projectSkills(p),
      background: p.context_skill_ids,
      review: db.reviews.get(p.id),
      role: p.project_role ?? null,
    })),
    skills: [...db.skills.values()].map(({ id, name, group }) => ({ id, name, group })),
    claims: [...db.claims.values()].map(({ id, text, work, role, skills }) => ({
      id,
      text,
      skills,
      sourceId: work.id,
      roleId: role?.id ?? null,
      title: work.type === 'project' ? (work.cv_titles_by_role[role?.id ?? ''] ?? work.cv_title) : null,
      status: work.status,
      path: work.path,
      blocked: db.blocked(id),
      reviewNotes: db.evidence(id).flatMap((e) => {
        if (e.status !== 'user-confirmed') return [e.path + ' 待本人覆核']
        const level = db.evidenceLevel(e)
        if (['pending-review', 'needs-confirmation'].includes(level))
          return [e.path + ' ' + evidenceLabels[level]]
        return []
      }),
      exclusive: [
        ...new Set(
          work.exclusive_groups
            .filter((g) => g.includes(id))
            .flat()
            .filter((x) => x !== id),
        ),
      ],
    })),
    positions: [...db.positions].map(([key, p]) => ({
      key,
      title: p.title,
      primary: p.bullet_ids,
      extra: p.cv_extra_ids,
      alternatives: p.alternative_bullet_ids,
      skills: p.skill_ids,
      summary: p.summary,
      supports: p.summary_ids,
      gaps: p.gaps,
    })),
    education,
    warnings: [...warnings],
    blockers: [...blockers],
  }
}
