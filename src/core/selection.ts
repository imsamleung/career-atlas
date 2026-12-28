import { byRecent, type Library } from './library.ts'
import { projectTitle, roleIds, type Profile } from './schema.ts'
import {
  period,
  shortDate,
  evidenceLabels,
  engagementSuffix,
  type Reference,
  type ResumeData,
  type School,
} from '../shared/model.ts'

export function reference({ id, title, status, gaps }: Reference): Reference {
  return { id, title, status, gaps }
}

function requirements(doc: Pick<Profile, 'status' | 'gaps'> & { id?: string }) {
  const warnings = new Set<string>(),
    blockers = new Set<string>()
  const review = (item: typeof doc) => {
    if (item.status === 'draft' || item.gaps.length) blockers.add((item.id ?? '個人檔') + ' 資料尚未確定')
    if (item.status === 'needs-confirmation') warnings.add((item.id ?? '個人檔') + ' 待本人覆核')
  }
  review(doc)
  return { review, blockers, result: () => ({ warnings: [...warnings], blockers: [...blockers] }) }
}

// The application data set is reusable by the CLI and the private browser. Only
// compose() creates the narrower packet that is suitable for a job application.
export function resumeData(db: Library): ResumeData {
  const profile = db.data.profile
  const schools: School[] = [...db.data.education].sort(byRecent).map((school) => {
    const { review, blockers, result } = requirements(school)
    const awards = school.cv_award_ids.map((id) => {
      const award = db.data.evidence.find((d) => d.id === id)!
      const project = db.data.academics.find((p) => p.id === award.subject_id)!
      review(award)
      review(project)
      if (!['verified', 'corroborated'].includes(db.evidenceLevel(award)))
        blockers.add(award.id + ' 獎項證據待核')
      const year = award.award_year!
      const name = award.event_name!
      const event = name.includes(year) ? name : name + ' ' + year
      return `${award.title} (${award.recipient_type}) for ${project.title} at the ${event}.`
    })
    const { start_date: start, end_date: end } = school
    return {
      ...reference(school),
      start,
      end,
      classification: school.classification ?? null,
      cgpa: school.cgpa ?? null,
      ...result(),
      row: {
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
      },
    }
  })
  return {
    name: profile.name,
    languages: profile.languages.map(({ name, level }) => `${name} (${level.toLowerCase()})`),
    jobs: db.jobs.map((r) => ({
      id: r.id,
      originalTitle: r.title,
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
      review: p.review_id ?? undefined,
      role: p.project_role ?? null,
    })),
    skills: [...db.skills.values()].map(({ id, name, group }) => ({ id, name, group })),
    claims: [...db.claims.values()].map(({ id, text, work, role, skills }) => ({
      id,
      text,
      skills,
      sourceId: work.id,
      roleId: role?.id ?? null,
      title: work.type === 'project' ? projectTitle(work, role.id) : null,
      status: work.status,
      blocked: db.blocked(id),
      measured: db.evidence(id).some((e) => e.measurement?.claim_id === id),
      reviewNotes: db.evidence(id).flatMap((e) => {
        if (e.status !== 'user-confirmed') return [e.id + ' 待本人覆核']
        const level = db.evidenceLevel(e)
        if (['pending-review', 'needs-confirmation'].includes(level))
          return [e.id + ' ' + evidenceLabels[level]]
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
      primary: p.primary,
      extra: p.extra,
      alternatives: p.alternatives,
      skills: p.skill_ids,
      summary: p.summary,
      summaryPending: !!p.summary && p.status !== 'user-confirmed',
      supports: p.summary_ids,
      gaps: p.gaps,
    })),
    schools,
    ...requirements(profile).result(),
  }
}
