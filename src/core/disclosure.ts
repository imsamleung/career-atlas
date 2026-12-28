import { normalized, ensure, type Employer, type Project, type Entity } from './schema.ts'
import { fingerprint } from './fingerprint.ts'
import type { Library } from './library.ts'

function nameMatch(text: string, term: string) {
  if (!/^[\x20-\x7E]+$/.test(term)) return text.includes(term)
  const quoted = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${quoted}(?![a-z0-9])`).test(text)
}

// This is a conservative check for common contact formats, not a substitute for review.
export function hasContact(input: string) {
  const text = normalized(input).replace(/\b(?:asp|vb|ado)\.net(?=\s|[,.]?(?:\s|$))/g, 'framework')
  if (
    /(?:\w+:\/\/|www\.|\b(?:mailto|tel):|@|\b[\p{L}0-9-]+\.(?:com|hk|org|net|io|dev|edu|gov|co|me|ca|uk|au|sg|de|fr|in|jp|cn|tw|app|info)\b)/iu.test(
      text,
    )
  )
    return true
  const withoutDates = text.replace(/\b[12]\d{3}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?\b/g, ' ')
  return /(?:^|[^\p{L}\d])(?:\+\s*)?\(?(?:\d[\s().-]*){7,14}\d(?!\d)/u.test(withoutDates)
}

type DisplayField = 'employer' | 'profile' | 'display' | { measurement: string }
// These checks supplement manual review. Only explicit output fields pass through here.
export function guardText(companies: Employer[], projects: Project[]) {
  const clients = projects.flatMap((p) => p.private_terms).map(normalized)
  const aliases = companies.flatMap((c) => c.private_terms).map(normalized)
  const titles = companies.map((c) => normalized(c.title))
  const terms = [...new Set([...clients, ...aliases, ...titles])]
  return (text: string, label: string, field: DisplayField = 'display') => {
    const raw = normalized(text.replace(/[\u200b\u00ad\u2060\ufeff]/g, ''))
    const measure = typeof field === 'object' ? field.measurement : undefined
    const value = measure ? raw.replace('{{measurement}}', measure) : raw
    // A verified decimal can have more than seven digits. Keep the phone
    // heuristic for adjacent numbers without treating that decimal as a phone.
    const contact =
      measure && measure.replace(/\D/g, '').length > 7
        ? raw.replace('{{measurement}}', measure.replace(/\D/g, '').slice(0, 7))
        : value
    // A sole trader may use their own name. This exception never applies to
    // aliases, clients, other employers, sentences or public cases.
    const blocked =
      field === 'employer'
        ? clients
        : field === 'profile'
          ? [
              ...clients,
              ...aliases,
              ...titles.filter(
                (title, i) =>
                  title !== value || !companies[i].roles.some((role) => role.engagement === 'self-employed'),
              ),
            ]
          : terms
    const forbidden = /[<>]|\]\(|\d+\s*%/
    ensure(
      value &&
        !hasContact(contact) &&
        !forbidden.test(raw) &&
        !blocked.some((term) => nameMatch(value, term)),
      `${label} 含須檢查的名稱、聯絡資料、連結或百分比`,
    )
  }
}

// Portability never carries approval. Only these five fields can leave a case.
export function siteFields(item: Entity<'cases'>) {
  return {
    slug: item.id,
    title: item.title,
    description: item.description,
    featured: item.featured,
    body: item.body,
  }
}
export function validateCase(db: Library, item: Entity<'cases'>) {
  const project = db.projectsById.get(item.project_id)
  ensure(
    project && item.claim_ids.every((id) => db.claims.get(id)?.work === project),
    item.id + ' 案例引用的原句不屬於指定項目',
  )
  const display = siteFields(item)
  ensure(display.body.trim(), item.id + ' 案例缺少正文')
  const joined = display.body.replace(/[ \t]*[\r\n\u2028\u2029]+[ \t]*/g, '')
  const name = normalized(db.data.profile.name)
  for (const text of new Set([display.slug, display.title, display.description, display.body, joined])) {
    for (const field of [text, text.replaceAll('-', ' ')]) {
      db.safe(field, item.id)
      ensure(
        !nameMatch(normalized(field), name) &&
          !/[/#`]|\*\*|\b[A-Z]{2,}\d+\b|\b(?:project|role|employer|evidence)-/.test(field),
        item.id + ' 只可保留匿名展示文字',
      )
    }
  }
}

export function caseProof(db: Library, id: string) {
  const item = db.data.cases.find((c) => c.id === id)
  ensure(item, '找不到網站案例。')
  const project = db.projectsById.get(item.project_id)!
  const employer = db.employers.get(project.employer_id)!
  const claims = item.claim_ids.map((key) => db.claims.get(key)!)
  const evidence = item.claim_ids.flatMap((key) => db.evidence(key))
  const references = new Set([project.review_id, ...evidence.map((row) => row.evidence_ref)])
  const reviews = db.data.reviews.filter((review) => references.has(review.id))
  const documents = [project, employer, ...evidence, ...reviews]
  const answers = new Set(documents.flatMap((doc) => doc.answer_ids))
  const sources = new Set([
    ...references,
    ...documents.flatMap((doc) => [doc.source, ...doc.additional_sources]),
  ])
  const digest = fingerprint([
    db.data.profile.name,
    item,
    project,
    { ...employer, roles: employer.roles.filter((role) => project.role_ids.includes(role.id)) },
    claims.map((c) => [c.id, c.role.id, c.text, c.skills, db.blocked(c.id)]),
    evidence,
    reviews,
    db.data.sources.filter((s) => sources.has(s.id)),
    db.data.decisions.filter((q) => answers.has(q.id)),
  ])
  const eligible =
    project.status === 'user-confirmed' &&
    employer.status === 'user-confirmed' &&
    !project.gaps.length &&
    !employer.gaps.length &&
    item.claim_ids.every((key) => !db.blocked(key))
  return { digest, eligible, fields: siteFields(item) }
}
type Permission = { id: string; digest: string; approved: string }
export function invalidApprovals(db: Library, approvals: Permission[]) {
  return approvals
    .filter((a) => {
      const proof = caseProof(db, a.id)
      return !proof.eligible || a.digest !== proof.digest
    })
    .map((a) => a.id)
}
export function release(db: Library, approvals: Permission[], id: string) {
  const approved = approvals.find((a) => a.id === id)
  ensure(approved, '案例尚未獲本人批准。')
  const proof = caseProof(db, id)
  ensure(proof.eligible && proof.digest === approved.digest, '案例內容或來源有變，請重新審批。')
  return proof.fields
}
export function siteBundle(db: Library, approvals: Permission[]) {
  return { version: 1 as const, projects: approvals.map((a) => release(db, approvals, a.id)) }
}
